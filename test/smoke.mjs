// Smoke test: boots the server on a random port with a temp JSON DB,
// exercises the full API surface, exits non-zero on any failure.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const tmp = mkdtempSync(path.join(tmpdir(), 'phoenix-test-'));

const results = [];
function check(name, ok, extra = '') {
  results.push([name, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
}

async function api(method, path, { body, token, uid } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers['x-auth-token'] = token;
  if (uid) headers['x-user-id'] = uid;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const server = spawn('node', ['server/index.js'], {
  cwd: path.join(__dirname, '..'),
  env: { ...process.env, PORT: String(PORT), PHOENIX_DATA_DIR: tmp, DATABASE_URL: '' },
  stdio: 'pipe',
});

let serverErr = '';
server.stderr.on('data', (d) => (serverErr += d));

// wait for health
let up = false;
for (let i = 0; i < 50; i++) {
  try {
    const r = await fetch(BASE + '/api/health');
    if (r.ok) { up = true; break; }
  } catch {}
  await new Promise((r) => setTimeout(r, 200));
}
check('server boots', up, serverErr.slice(0, 200));

if (up) {
  // static shell
  const html = await fetch(BASE + '/');
  check('PWA index served', html.status === 200);

  // auth: signup
  const su = await api('POST', '/api/auth/signup', {
    body: { email: 'smoke@test.dev', password: 'secret1', displayName: 'Smoke', goal: 'quit', dailySpend: 100 },
  });
  check('signup', su.status === 200 && !!su.data.token, su.data.error || '');
  const token = su.data.token;

  // duplicate email rejected
  const dup = await api('POST', '/api/auth/signup', {
    body: { email: 'smoke@test.dev', password: 'secret1' },
  });
  check('duplicate email rejected', dup.status === 409);

  // bad login rejected
  const bad = await api('POST', '/api/auth/login', {
    body: { email: 'smoke@test.dev', password: 'nope' },
  });
  check('bad login rejected', bad.status === 401);

  // good login
  const li = await api('POST', '/api/auth/login', {
    body: { email: 'smoke@test.dev', password: 'secret1' },
  });
  check('login', li.status === 200 && !!li.data.token);
  const sessionToken = li.data.token || token;

  // unauthenticated rejected
  const noauth = await api('GET', '/api/stats');
  check('unauthenticated rejected', noauth.status === 401);

  // check-in
  const ci = await api('POST', '/api/checkins', {
    token: sessionToken,
    body: { sober: true, craving: 3, mood: "Good", note: "smoke" },
  });
  check('check-in upsert', ci.status === 200 && ci.data.sober === true);

  // stats
  const st = await api('GET', '/api/stats', { token: sessionToken });
  check('stats', st.status === 200 && st.data.streak === 1 && st.data.soberDays === 1);

  // journal
  const j = await api('POST', '/api/journal', { token: sessionToken, body: { title: 't', body: 'hello' } });
  check('journal create', j.status === 200 && !!j.data.id);
  const jl = await api('GET', '/api/journal', { token: sessionToken });
  check('journal list', jl.status === 200 && jl.data.length === 1);

  // achievements
  const ac = await api('GET', '/api/achievements', { token: sessionToken });
  check('achievements', ac.status === 200 && ac.data.badges.length === 18 && ac.data.earned.includes('first-step'));

  // resources
  const rs = await api('GET', '/api/resources');
  check('resources', rs.status === 200 && rs.data.some((r) => r.phone === '1192'));

  // logout
  const lo = await api('POST', '/api/auth/logout', { token: sessionToken });
  check('logout', lo.status === 200);
  const after = await api('GET', '/api/stats', { token: sessionToken });
  check('token invalid after logout', after.status === 401);
}

server.kill();
rmSync(tmp, { recursive: true, force: true });

const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
