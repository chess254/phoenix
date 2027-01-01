import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getDb, mutate, initDb, todayKey, uid } from './db.js';
import { computeAchievements, ACHIEVEMENTS } from './achievements.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// --- helpers ---------------------------------------------------------------

async function requireUser(req, res) {
  const token = req.get('x-auth-token');
  const legacyId = req.get('x-user-id');
  const db = await getDb();
  if (token) {
    const found = Object.values(db.users).find((u) => u.token === token);
    if (found) return found.id;
  }
  // legacy anonymous ids only work for accounts without email/password
  if (legacyId) {
    const u = db.users[legacyId];
    if (u && !u.email) return legacyId;
  }
  res.status(401).json({ error: 'Missing or invalid credentials' });
  return null;
}

// --- password hashing (scrypt, no deps) -------------------------------------

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}

function computeStats(user, checkins) {
  const days = Object.values(checkins)
    .filter((c) => c.userId === user.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  const soberDays = days.filter((c) => c.sober).length;
  const totalDrinks = days.reduce((s, c) => s + (c.drinks || 0), 0);
  const start = user.startDate || (days[0] && days[0].date) || todayKey();

  // current streak of consecutive sober days ending today/yesterday
  let streak = 0;
  const soberSet = new Set(days.filter((c) => c.sober).map((c) => c.date));
  const cursor = new Date();
  if (!soberSet.has(todayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (soberSet.has(todayKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  const daysSinceStart = Math.max(
    1,
    Math.round((Date.now() - new Date(start + 'T00:00:00Z')) / 86400000) + 1
  );
  const drinksPerDay = (totalDrinks / days.length).toFixed(1);
  const moneySaved =
    user.dailySpend && user.goal === 'quit'
      ? soberSet.size * user.dailySpend
      : 0;

  return {
    soberDays,
    totalDrinks,
    streak,
    daysSinceStart,
    drinksPerDay: days.length ? drinksPerDay : '0.0',
    moneySaved,
    goal: user.goal,
    startDate: start,
  };
}

// --- rate limit for auth endpoints (in-memory, per IP) ------------------------

const authAttempts = new Map();
const AUTH_WINDOW_MS = 60_000;
const AUTH_MAX = 10;

function authLimiter(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = authAttempts.get(ip) || { count: 0, reset: now + AUTH_WINDOW_MS };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + AUTH_WINDOW_MS; }
  entry.count++;
  authAttempts.set(ip, entry);
  if (entry.count > AUTH_MAX) {
    return res.status(429).json({ error: 'Too many attempts — try again in a minute' });
  }
  next();
}

// --- auth --------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicProfile(u) {
  const { passwordHash, ...rest } = u;
  return rest;
}

app.post('/api/auth/signup', authLimiter, async (req, res) => {
  const { email, password, displayName = '', goal = 'quit', dailySpend = 0 } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(cleanEmail)) return res.status(400).json({ error: 'Valid email required' });
  if (!password || String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  if (!['quit', 'reduce'].includes(goal)) {
    return res.status(400).json({ error: 'goal must be "quit" or "reduce"' });
  }
  const db = await getDb();
  if (Object.values(db.users).some((u) => u.email === cleanEmail)) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const id = uid();
  const token = uid();
  const profile = await mutate((d) => {
    d.users[id] = {
      id,
      email: cleanEmail,
      passwordHash: hashPassword(String(password)),
      token,
      goal,
      dailySpend: Number(dailySpend) || 0,
      displayName: String(displayName).slice(0, 60),
      startDate: todayKey(),
      createdAt: new Date().toISOString(),
    };
    return d.users[id];
  });
  res.json(publicProfile(profile));
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const db = await getDb();
  const user = Object.values(db.users).find((u) => u.email === cleanEmail);
  if (!user || !verifyPassword(String(password || ''), user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  const token = uid();
  await mutate((d) => {
    d.users[user.id].token = token;
  });
  res.json(publicProfile({ ...user, token }));
});

app.post('/api/auth/logout', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  await mutate((db) => {
    delete db.users[id].token;
  });
  res.json({ ok: true });
});

// --- anonymous profile (legacy) ----------------------------------------------

app.post('/api/profile', async (req, res) => {
  const { goal = 'quit', dailySpend, displayName } = req.body || {};
  if (!['quit', 'reduce'].includes(goal)) {
    return res.status(400).json({ error: 'goal must be "quit" or "reduce"' });
  }
  const id = uid();
  const profile = await mutate((db) => {
    db.users[id] = {
      id,
      goal,
      dailySpend: Number(dailySpend) || 0,
      displayName: displayName || '',
      startDate: todayKey(),
      createdAt: new Date().toISOString(),
    };
    return db.users[id];
  });
  res.json(profile);
});

app.get('/api/profile', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const user = (await getDb()).users[id];
  if (!user) return res.status(404).json({ error: 'Unknown user' });
  res.json(publicProfile(user));
});

// --- check-ins --------------------------------------------------------------

app.post('/api/checkins', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const { date, sober, drinks = 0, craving = 0, mood = '', note = '' } = req.body || {};
  const key = date || todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  }
  const entry = await mutate((db) => {
    if (!db.users[id]) return null;
    const cid = `${id}:${key}`;
    db.checkins[cid] = {
      id: cid,
      userId: id,
      date: key,
      sober: !!sober,
      drinks: Math.max(0, Math.min(100, Number(drinks) || 0)),
      craving: Math.max(0, Math.min(10, Number(craving) || 0)),
      mood: String(mood).slice(0, 60),
      note: String(note).slice(0, 2000),
      updatedAt: new Date().toISOString(),
    };
    return db.checkins[cid];
  });
  if (!entry) return res.status(404).json({ error: 'Unknown user' });
  res.json(entry);
});

app.get('/api/checkins', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const days = Object.values((await getDb()).checkins)
    .filter((c) => c.userId === id)
    .sort((a, b) => b.date.localeCompare(a.date));
  res.json(days);
});

app.get('/api/stats', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const db = await getDb();
  const user = db.users[id];
  if (!user) return res.status(404).json({ error: 'Unknown user' });
  res.json(computeStats(user, db.checkins));
});

// --- journal ---------------------------------------------------------------

app.post('/api/journal', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const { title = '', body = '', mood = '' } = req.body || {};
  if (!body.trim()) return res.status(400).json({ error: 'body required' });
  const entry = await mutate((db) => {
    if (!db.users[id]) return null;
    const jid = uid();
    db.journal[jid] = {
      id: jid,
      userId: id,
      title: String(title).slice(0, 120),
      body: String(body).slice(0, 10000),
      mood: String(mood).slice(0, 60),
      createdAt: new Date().toISOString(),
    };
    return db.journal[jid];
  });
  if (!entry) return res.status(404).json({ error: 'Unknown user' });
  res.json(entry);
});

app.get('/api/journal', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const entries = Object.values((await getDb()).journal)
    .filter((j) => j.userId === id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(entries);
});

// --- achievements / gamification --------------------------------------------

app.get('/api/achievements', async (req, res) => {
  const id = await requireUser(req, res);
  if (!id) return;
  const db = await getDb();
  const user = db.users[id];
  if (!user) return res.status(404).json({ error: 'Unknown user' });
  const { earned, xp } = computeAchievements(user, db.checkins, db.journal);
  res.json({
    xp,
    earned,
    badges: ACHIEVEMENTS.map((a) => ({
      id: a.id,
      name: a.name,
      desc: a.desc,
      icon: a.icon,
      earned: earned.includes(a.id),
    })),
  });
});

// --- resources (static directory, same for everyone) ------------------------

const RESOURCES = [
  {
    name: 'NACADA Kenya',
    type: 'Government / Treatment referrals',
    url: 'https://www.nacada.go.ke/',
    phone: '1192',
    note: '24/7 toll-free helpline for counseling and accredited treatment center referrals across Kenya.',
    local: true,
  },
  {
    name: 'Alcoholics Anonymous Kenya',
    type: 'Peer support (12-step)',
    url: 'https://aa-kenya.or.ke/',
    note: 'Free meetings in Nairobi and other towns, plus online/Zoom options and recovery literature.',
    local: true,
  },
  {
    name: 'SMART Recovery',
    type: 'Peer support (science-based)',
    url: 'https://www.smartrecovery.org/',
    note: 'Non-12-step mutual support with free online meetings and practical coping tools.',
    local: false,
  },
  {
    name: 'NIAAA Alcohol Treatment Navigator',
    type: 'Treatment directory',
    url: 'https://alcoholtreatment.niaaa.nih.gov/',
    note: 'Research-backed guide to levels of care — from self-help to medical detox.',
    local: false,
  },
  {
    name: 'Drinkaware',
    type: 'Education & self-checks',
    url: 'https://www.drinkaware.co.uk/',
    note: 'Guides, unit calculators, and podcasts for understanding your drinking.',
    local: false,
  },
];

app.get('/api/resources', (_req, res) => {
  res.json(RESOURCES);
});

// --- health ------------------------------------------------------------------

app.get('/api/health', (_req, res) => res.json({ ok: true }));

await initDb();
app.listen(PORT, () => {
  console.log(`phoenix listening on http://localhost:${PORT} (${DATABASE_URL ? 'postgres' : 'json-file'})`);
});
