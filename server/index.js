import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, mutate, todayKey, uid } from './db.js';
import { computeAchievements, ACHIEVEMENTS } from './achievements.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// --- helpers ---------------------------------------------------------------

function userId(req) {
  return req.get('x-user-id');
}

function requireUser(req, res) {
  const id = userId(req);
  if (!id) {
    res.status(401).json({ error: 'Missing X-User-Id' });
    return null;
  }
  return id;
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

// --- auth-lite: anonymous profile ------------------------------------------

app.post('/api/profile', (req, res) => {
  const { goal = 'quit', dailySpend, displayName } = req.body || {};
  if (!['quit', 'reduce'].includes(goal)) {
    return res.status(400).json({ error: 'goal must be "quit" or "reduce"' });
  }
  const id = uid();
  const profile = mutate((db) => {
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

app.get('/api/profile', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const user = getDb().users[id];
  if (!user) return res.status(404).json({ error: 'Unknown user' });
  res.json(user);
});

// --- check-ins --------------------------------------------------------------

app.post('/api/checkins', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const { date, sober, drinks = 0, craving = 0, mood = '', note = '' } = req.body || {};
  const key = date || todayKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
  }
  const entry = mutate((db) => {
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

app.get('/api/checkins', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const days = Object.values(getDb().checkins)
    .filter((c) => c.userId === id)
    .sort((a, b) => b.date.localeCompare(a.date));
  res.json(days);
});

app.get('/api/stats', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const db = getDb();
  const user = db.users[id];
  if (!user) return res.status(404).json({ error: 'Unknown user' });
  res.json(computeStats(user, db.checkins));
});

// --- journal ---------------------------------------------------------------

app.post('/api/journal', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const { title = '', body = '', mood = '' } = req.body || {};
  if (!body.trim()) return res.status(400).json({ error: 'body required' });
  const entry = mutate((db) => {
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

app.get('/api/journal', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const entries = Object.values(getDb().journal)
    .filter((j) => j.userId === id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(entries);
});

// --- achievements / gamification --------------------------------------------

app.get('/api/achievements', (req, res) => {
  const id = requireUser(req, res);
  if (!id) return;
  const db = getDb();
  const user = db.users[id];
  if (!user) return res.status(404).json({ error: 'Unknown user' });
  const { stats, earned, xp } = computeAchievements(user, db.checkins, db.journal);
  res.json({
    xp,
    earned,
    badges: ACHIEVEMENTS.map((a) => ({
      ...a,
      earned: earned.includes(a.id),
      test: undefined,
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

app.listen(PORT, () => {
  console.log(`phoenix listening on http://localhost:${PORT}`);
});
