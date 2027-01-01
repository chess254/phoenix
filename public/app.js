const $app = document.getElementById('app');
const $tabbar = document.getElementById('tabbar');

const store = {
  get userId() { return localStorage.getItem('phoenix_uid'); },
  set userId(v) { localStorage.setItem('phoenix_uid', v); },
  get token() { return localStorage.getItem('phoenix_token'); },
  set token(v) { localStorage.setItem('phoenix_token', v); },
  get profile() { return JSON.parse(localStorage.getItem('phoenix_profile') || 'null'); },
  set profile(v) { localStorage.setItem('phoenix_profile', JSON.stringify(v)); },
  clear() {
    ['phoenix_uid', 'phoenix_token', 'phoenix_profile'].forEach((k) => localStorage.removeItem(k));
  },
};

let state = { tab: 'today', stats: null, checkins: [], journal: [], resources: [], achievements: null };

async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (store.token) headers['x-auth-token'] = store.token;
  else if (store.userId) headers['x-user-id'] = store.userId;
  const res = await fetch(path, { ...opts, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

// ---------- sailing weather stage & masthead ----------

function sailingStage(modeLabel, statusText, condition = 'calm', streakTier = 'base') {
  return `
    <div class="sailing-stage sea-${condition} sea-${streakTier}" aria-hidden="true">
      <div class="sailing-caption">
        <span>${esc(statusText)}</span>
        <span class="badge-local">${esc(modeLabel)}</span>
      </div>
      <div class="sailing-bubble sb1"></div>
      <div class="sailing-bubble sb2"></div>
      <div class="sailing-bubble sb3"></div>
      <svg class="sailing-boat" viewBox="0 0 120 90">
        <polygon points="56,8 56,58 94,58" fill="var(--accent)" />
        <polygon points="52,18 52,58 24,58" fill="var(--text)" opacity="0.88" />
        <rect x="54" y="6" width="3" height="56" fill="var(--muted)" />
        <path d="M16 62 L104 62 L92 78 L28 78 Z" fill="var(--surface)" stroke="var(--border)" />
      </svg>
      <div class="sailing-wave sailing-wave--back"></div>
      <div class="sailing-wave sailing-wave--front"></div>
    </div>`;
}

function masthead(subtitle) {
  return `
    <div class="masthead">
      <div class="logo">⛵</div>
      <div class="titles">
        <div class="brand">Phoenix</div>
        <div class="tagline">${subtitle}</div>
      </div>
      ${state.stats?.streak > 0 ? `<span class="badge">⛵ ${state.stats.streak} day${state.stats.streak === 1 ? '' : 's'}</span>` : ''}
      ${(store.token || store.userId) ? `<button class="theme-toggle signout-toggle" id="signOutBtn" aria-label="Sign out" title="Sign out">⎋</button>` : ''}
      <button class="theme-toggle" id="themeToggle" aria-label="Toggle dark mode">${
        document.documentElement.dataset.theme === 'dark' ? '☀️' : '🌙'
      }</button>
    </div>`;
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const btn = document.getElementById('themeToggle');
  if (btn) btn.textContent = theme === 'dark' ? '☀️' : '🌙';
}

function initTheme() {
  const saved = localStorage.getItem('phoenix_theme');
  const theme =
    saved ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  applyTheme(theme);
}

// ---------- auth ----------

function renderAuth() {
  $tabbar.classList.add('hidden');
  let mode = 'login';
  let goal = 'quit';

  function paint() {
    $app.innerHTML = masthead('Your voyage starts here') + `
      <div class="card">
        <div class="auth-tabs">
          <button class="auth-tab ${mode === 'login' ? 'active' : ''}" data-mode="login">Sign in</button>
          <button class="auth-tab ${mode === 'signup' ? 'active' : ''}" data-mode="signup">Create account</button>
        </div>
        <div id="authError" class="auth-error hidden"></div>
        ${mode === 'signup' ? `
          <label for="aName">Nickname</label>
          <input id="aName" type="text" placeholder="What should we call you?" autocomplete="nickname" />
          <p class="field-label">What's your goal?</p>
          <div class="big-choice-row">
            <button type="button" class="big-choice ${goal === 'quit' ? 'selected' : ''}" data-goal="quit">
              <span class="bc-icon">✓</span><span class="bc-text">Quit completely</span>
            </button>
            <button type="button" class="big-choice ${goal === 'reduce' ? 'selected' : ''}" data-goal="reduce">
              <span class="bc-icon">📉</span><span class="bc-text">Drink less</span>
            </button>
          </div>
          <label for="aSpend">Daily alcohol spend (KES, optional)</label>
          <input id="aSpend" type="number" min="0" placeholder="e.g. 500" />
        ` : ''}
        <label for="aEmail">Email</label>
        <input id="aEmail" type="email" placeholder="you@example.com" autocomplete="email" />
        <label for="aPass">Password</label>
        <input id="aPass" type="password" placeholder="${mode === 'signup' ? 'At least 6 characters' : 'Your password'}" autocomplete="${mode === 'signup' ? 'new-password' : 'current-password'}" />
        <button class="btn btn-primary" id="authSubmit">${mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </div>
      <div class="card disclaimer">
        <strong>Your data, your account.</strong> Check-ins, streaks, and journal entries are private to your login.
        If you drink heavily or daily, talk to a doctor or call <strong>NACADA: 1192</strong> before quitting abruptly.
      </div>`;

    document.querySelectorAll('.auth-tab').forEach((t) => {
      t.onclick = () => { mode = t.dataset.mode; paint(); };
    });
    document.querySelectorAll('[data-goal]').forEach((g) => {
      g.onclick = () => {
        goal = g.dataset.goal;
        document.querySelectorAll('[data-goal]').forEach((c) => c.classList.remove('selected'));
        g.classList.add('selected');
      };
    });
    if (mode === 'signup') document.querySelector('[data-goal="quit"]').classList.add('selected');

    document.getElementById('authSubmit').onclick = async () => {
      const err = document.getElementById('authError');
      const btn = document.getElementById('authSubmit');
      err.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = mode === 'login' ? 'Signing in…' : 'Creating account…';
      const payload = {
        email: document.getElementById('aEmail').value,
        password: document.getElementById('aPass').value,
      };
      if (mode === 'signup') {
        payload.displayName = document.getElementById('aName').value;
        payload.goal = goal;
        payload.dailySpend = +document.getElementById('aSpend').value || 0;
      }
      try {
        const profile = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify(payload) });
        store.token = profile.token;
        store.userId = profile.id;
        store.profile = profile;
        boot();
      } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = mode === 'login' ? 'Sign in' : 'Create account';
      }
    };
  }
  paint();
}

// ---------- onboarding ----------

function renderOnboarding() {
  $tabbar.classList.add('hidden');
  $app.innerHTML = masthead('Steady water, mindful pace') + `
    ${sailingStage('Clear Horizon', 'Set your course')}
    <div class="hero">
      <h1>The Daily Phoenix</h1>
      <p class="muted">A private journal for quitting or cutting back on alcohol.<br/>No account. No ads. No judgment.</p>
    </div>
    <div class="card">
      <h2>What's your goal?</h2>
      <div class="choice" data-goal="quit">Quit completely</div>
      <div class="choice" data-goal="reduce">Drink less</div>
      <label for="spend">Roughly how much do you spend on alcohol per day? (KES, optional)</label>
      <input id="spend" type="number" min="0" placeholder="e.g. 500" />
      <label for="name">Nickname (optional)</label>
      <input id="name" type="text" placeholder="What should we call you?" />
      <button class="btn btn-primary" id="startBtn">Start my journey</button>
    </div>
    <div class="card disclaimer">
      <strong>Before you start:</strong> If you drink heavily or daily, stopping suddenly can cause dangerous
      withdrawal (seizures, delirium). Please talk to a doctor or call
      <strong>NACADA: 1192</strong> (free, 24/7) before quitting abruptly.
      This app supports recovery — it is not medical care.
    </div>`;

  let goal = 'quit';
  document.querySelectorAll('.choice').forEach((el) => {
    el.onclick = () => {
      goal = el.dataset.goal;
      document.querySelectorAll('.choice').forEach((c) => c.classList.remove('selected'));
      el.classList.add('selected');
    };
  });
  document.querySelector('[data-goal="quit"]').classList.add('selected');

  document.getElementById('startBtn').onclick = async () => {
    const profile = await api('/api/profile', {
      method: 'POST',
      body: JSON.stringify({
        goal,
        dailySpend: +document.getElementById('spend').value || 0,
        displayName: document.getElementById('name').value,
      }),
    });
    store.userId = profile.id;
    store.profile = profile;
    boot();
  };
}

// ---------- today ----------

async function renderToday() {
  const p = store.profile;
  const today = new Date().toISOString().slice(0, 10);
  const existing = state.checkins.find((c) => c.date === today);
  const checkedIn = !!existing;

  const lvl = state.achievements?.xp;
  const xpBar = lvl?.nextXp
    ? `<div class="xpbar"><div class="xpfill" style="width:${Math.round(lvl.progress * 100)}%"></div></div>
       <div class="muted xp-label">${lvl.xp} XP · ${lvl.nextXp - lvl.xp} to next level</div>`
    : `<div class="muted xp-label">Max level reached · ${lvl?.xp ?? 0} XP</div>`;

  const seaStatus = existing
    ? (existing.sober ? 'Calm swell · Sober log' : 'Choppy water · Logged & continuing')
    : 'Awaiting today’s pledge';
  const condition = !existing
    ? 'calm'
    : !existing.sober
      ? 'storm'
      : existing.craving >= 6
        ? 'choppy'
        : 'calm';
  const streakTier = (state.stats?.streak ?? 0) >= 30 ? 'gold' : (state.stats?.streak ?? 0) >= 7 ? 'bright' : 'base';

  $app.innerHTML = masthead("Today's dispatch") + `
    ${sailingStage(p.goal === 'reduce' ? 'Cut Back' : 'Alcohol-Free', seaStatus, condition, streakTier)}
    <div class="card hero">
      <div class="streak-num">${state.stats?.streak ?? 0}</div>
      <div class="muted">day${state.stats?.streak === 1 ? '' : 's'} sober${p.goal === 'reduce' ? ' streak' : ''}</div>
      <p class="muted">Day ${state.stats?.daysSinceStart ?? 1} of your journey</p>
      ${lvl ? `
        <div class="level-chip">Level ${lvl.level} · ${esc(lvl.title)}</div>
        ${xpBar}` : ''}
    </div>
    <div class="stat-grid">
      <div class="stat"><div class="num">${state.stats?.soberDays ?? 0}</div><div class="lbl">Sober days</div></div>
      <div class="stat"><div class="num">${state.stats?.totalDrinks ?? 0}</div><div class="lbl">Drinks logged</div></div>
      <div class="stat"><div class="num">${state.stats?.drinksPerDay ?? '0.0'}</div><div class="lbl">Drinks / check-in day</div></div>
      <div class="stat"><div class="num">KSh ${state.stats?.moneySaved ?? 0}</div><div class="lbl">Est. saved</div></div>
    </div>
    <div class="card checkin-card">
      <div class="checkin-head">
        <h2>Daily Check-in</h2>
        <span class="checkin-date">${new Date(today + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
      </div>
      ${checkedIn ? `
        <div class="checkin-status ${existing.sober ? 'status-sober' : 'status-drank'}">
          <span class="cs-icon">${existing.sober ? '✓' : '!'}</span>
          <div>
            <div class="cs-title">${existing.sober ? 'Sober today' : `Drank ${existing.drinks} drink${existing.drinks === 1 ? '' : 's'}`}</div>
            <div class="cs-sub">Logged ${new Date(existing.updatedAt || today + 'T00:00:00Z').toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div>
          </div>
        </div>
        <div class="detail-rows">
          <div class="detail-row">
            <span class="dr-label">Craving</span>
            <div class="craving-meter"><div class="craving-fill lvl-${Math.min(10, Math.ceil(existing.craving / 2))}" style="width:${existing.craving * 10}%"></div></div>
            <span class="dr-val">${existing.craving}/10</span>
          </div>
          ${existing.mood ? `<div class="detail-row"><span class="dr-label">Mood</span><span class="dr-val">${esc(existing.mood)}</span></div>` : ''}
          ${existing.drinks ? `<div class="detail-row"><span class="dr-label">Drinks</span><span class="dr-val">${existing.drinks}</span></div>` : ''}
        </div>
        ${existing.note ? `<p class="note-quote">“${esc(existing.note)}”</p>` : ''}
        <button class="btn btn-ghost" id="editCheckin">Edit today's check-in</button>
      ` : `
        <p class="field-label">Did you drink alcohol today?</p>
        <div class="big-choice-row">
          <button type="button" class="big-choice selected" data-sober="1">
            <span class="bc-icon">✓</span>
            <span class="bc-text">No — I'm sober</span>
          </button>
          <button type="button" class="big-choice" data-sober="0">
            <span class="bc-icon">🍺</span>
            <span class="bc-text">Yes, I drank</span>
          </button>
        </div>
        <div id="drinkFields" class="hidden">
          <p class="field-label">How many drinks?</p>
          <div class="drink-stepper">
            <button type="button" class="stepper-btn" id="drinkMinus">−</button>
            <span class="stepper-val" id="drinkVal">1</span>
            <button type="button" class="stepper-btn" id="drinkPlus">+</button>
          </div>
        </div>
        <p class="field-label">Craving level — <span id="cravingVal" class="craving-num">0</span>/10</p>
        <div class="craving-pills" id="cravingPills">
          ${Array.from({ length: 11 }, (_, i) => `<button type="button" class="cpill${i === 0 ? ' selected' : ''}" data-v="${i}">${i}</button>`).join('')}
        </div>
        <div class="craving-labels"><span>None</span><span>Unbearable</span></div>
        <p class="field-label">How are you feeling?</p>
        <div class="mood-chips" id="moodChips">
          ${['Great', 'Good', 'Okay', 'Struggling', 'Awful'].map((m) => `<button type="button" class="mchip" data-mood="${m}">${m}</button>`).join('')}
        </div>
        <label for="note">Note <span class="muted">(optional)</span></label>
        <textarea id="note" placeholder="What happened today? Triggers, wins, anything worth remembering."></textarea>
        <button class="btn btn-primary" id="saveCheckin">Save check-in</button>
      `}
    </div>`;

  if (checkedIn) {
    document.getElementById('editCheckin').onclick = () => renderCheckinForm(existing);
    return;
  }

  let sober = true;
  let drinks = 1;
  let craving = 0;
  let mood = '';

  document.querySelectorAll('[data-sober]').forEach((el) => {
    el.onclick = () => {
      sober = el.dataset.sober === '1';
      document.querySelectorAll('[data-sober]').forEach((c) => c.classList.remove('selected'));
      el.classList.add('selected');
      document.getElementById('drinkFields').classList.toggle('hidden', sober);
    };
  });
  document.querySelector('[data-sober="1"]').classList.add('selected');

  const setDrinks = (n) => {
    drinks = Math.max(0, Math.min(50, n));
    document.getElementById('drinkVal').textContent = drinks;
  };
  document.getElementById('drinkMinus').onclick = () => setDrinks(drinks - 1);
  document.getElementById('drinkPlus').onclick = () => setDrinks(drinks + 1);

  document.querySelectorAll('.cpill').forEach((el) => {
    el.onclick = () => {
      craving = +el.dataset.v;
      document.getElementById('cravingVal').textContent = craving;
      document.querySelectorAll('.cpill').forEach((c) => c.classList.remove('selected'));
      el.classList.add('selected');
    };
  });

  document.querySelectorAll('.mchip').forEach((el) => {
    el.onclick = () => {
      mood = mood === el.dataset.mood ? '' : el.dataset.mood;
      el.classList.toggle('selected', mood === el.dataset.mood);
      document.querySelectorAll('.mchip').forEach((c) => {
        if (c !== el) c.classList.remove('selected');
      });
    };
  });

  document.getElementById('saveCheckin').onclick = async () => {
    await api('/api/checkins', {
      method: 'POST',
      body: JSON.stringify({
        date: today,
        sober,
        drinks: sober ? 0 : drinks,
        craving,
        mood,
        note: document.getElementById('note').value,
      }),
    });
    await refresh();
    renderToday();
  };
}

function renderCheckinForm(existing = {}) {
  const today = existing.date || new Date().toISOString().slice(0, 10);
  $app.innerHTML = masthead('Correction of record') + `
    <div class="card">
      <h2>Check-in — ${today}</h2>
      <label>Did you drink?</label>
      <div class="row">
        <div class="choice" data-sober="1" style="flex:1">No — sober</div>
        <div class="choice" data-sober="0" style="flex:1">Yes</div>
      </div>
      <div id="drinkFields">
        <label for="drinks">How many drinks?</label>
        <input id="drinks" type="number" min="0" max="100" value="${existing.drinks ?? 1}" />
      </div>
      <label for="craving">Craving: <span id="cravingVal">${existing.craving ?? 0}</span>/10</label>
      <input id="craving" type="range" min="0" max="10" value="${existing.craving ?? 0}" />
      <div class="craving-labels"><span>None</span><span>Unbearable</span></div>
      <label for="mood">Mood</label>
      <select id="mood">
        ${['', 'Great', 'Good', 'Okay', 'Struggling', 'Awful']
          .map((m) => `<option ${m === existing.mood ? 'selected' : ''}>${m}</option>`)
          .join('')}
      </select>
      <label for="note">Note</label>
      <textarea id="note">${esc(existing.note ?? '')}</textarea>
      <button class="btn btn-primary" id="save">Save</button>
      <button class="btn btn-ghost" id="back">Back</button>
    </div>`;

  let sober = existing.sober !== false;
  const df = document.getElementById('drinkFields');
  df.classList.toggle('hidden', sober);
  document.querySelectorAll('[data-sober]').forEach((el) => {
    el.onclick = () => {
      sober = el.dataset.sober === '1';
      document.querySelectorAll('[data-sober]').forEach((c) => c.classList.remove('selected'));
      el.classList.add('selected');
      df.classList.toggle('hidden', sober);
    };
  });
  document.querySelector(`[data-sober="${sober ? 1 : 0}"]`).classList.add('selected');
  const craving = document.getElementById('craving');
  craving.oninput = () => (document.getElementById('cravingVal').textContent = craving.value);

  document.getElementById('save').onclick = async () => {
    await api('/api/checkins', {
      method: 'POST',
      body: JSON.stringify({
        date: today,
        sober,
        drinks: sober ? 0 : +document.getElementById('drinks').value || 0,
        craving: +craving.value,
        mood: document.getElementById('mood').value,
        note: document.getElementById('note').value,
      }),
    });
    await refresh();
    renderToday();
  };
  document.getElementById('back').onclick = renderToday;
}

// ---------- journey ----------

function renderJourney() {
  const list = state.checkins.slice(0, 30);
  const badges = state.achievements?.badges ?? [];
  const earnedCount = badges.filter((b) => b.earned).length;

  $app.innerHTML = masthead('The record so far') + `
    <h1>The Ledger</h1>
    <div class="card">
      <h2>Badges — ${earnedCount}/${badges.length}</h2>
      <div class="badge-grid">
        ${badges.map((b) => `
          <div class="badge ${b.earned ? 'earned' : 'locked'}" title="${esc(b.desc)}">
            <div class="badge-icon">${b.earned ? b.icon : '🔒'}</div>
            <div class="badge-name">${esc(b.name)}</div>
            <div class="badge-desc">${esc(b.desc)}</div>
          </div>`).join('')}
      </div>
    </div>
    <div class="card">
      <h2>Check-in history</h2>
      ${list.length ? list.map((c, i) => `
        <div class="hist-row" style="animation-delay:${Math.min(i, 12) * 45}ms">
          <div class="hist-icon ${c.sober ? 'hi-sober' : 'hi-drank'}">${c.sober ? '✓' : '!'}</div>
          <div class="hist-main">
            <div class="hist-top">
              <strong>${c.sober ? 'Sober' : `Drank ${c.drinks} drink${c.drinks === 1 ? '' : 's'}`}</strong>
              <span class="hist-date">${new Date(c.date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            </div>
            <div class="hist-sub">
              <span class="craving-mini"><i class="lvl-${Math.min(5, Math.max(1, Math.ceil((c.craving || 1) / 2)))}" style="width:${c.craving * 10}%"></i></span>
              <span>craving ${c.craving}/10</span>
              ${c.mood ? `<span class="hist-mood">${esc(c.mood)}</span>` : ''}
            </div>
            ${c.note ? `<div class="hist-note">${esc(c.note)}</div>` : ''}
          </div>
        </div>`).join('') : '<p class="muted">No check-ins yet — do today\'s on the Today tab.</p>'}
    </div>`;
}

// ---------- SOS ----------

function renderSos() {
  $app.innerHTML = masthead('For the hard moments') + `
    <h1>The Crisis Desk</h1>
    <div class="card">
      <h2>Urge surfing — ride it out</h2>
      <p class="muted">Cravings peak and pass like a wave — usually within 15–30 minutes. Don't fight it; watch it.</p>
      <div class="timer-big" id="timer">15:00</div>
      <button class="btn btn-primary" id="startTimer">Start 15-min timer</button>
      <p class="muted" id="timerNote">Cravings almost always subside before the timer ends. You can do this.</p>
    </div>
    <div class="card">
      <h2>Box breathing</h2>
      <p class="muted">Tap start, then follow the circle: breathe in as it grows, out as it shrinks.</p>
      <div class="breath-circle" id="breath">Tap start</div>
      <button class="btn btn-ghost" id="startBreath">Start breathing exercise</button>
    </div>
    <div class="card">
      <h2>Coping cards</h2>
      <div class="journal-entry"><strong>HALT</strong> — are you <strong>H</strong>ungry, <strong>A</strong>ngry, <strong>L</strong>onely, or <strong>T</strong>ired? Fix that first.</div>
      <div class="journal-entry"><strong>Delay</strong> — promise yourself you'll decide in 15 minutes. Set the timer above.</div>
      <div class="journal-entry"><strong>Change location</strong> — leave the situation triggering the craving. Drive, walk, shower.</div>
      <div class="journal-entry"><strong>Call someone</strong> — a friend, sponsor, or the NACADA helpline below.</div>
      <div class="journal-entry"><strong>Remember why</strong> — look at your sober-day streak on the Today tab.</div>
    </div>
    <div class="card">
      <h2>Need to talk right now?</h2>
      <a class="btn btn-danger" href="tel:1192">📞 Call NACADA — 1192 (free, 24/7)</a>
      <a class="btn btn-ghost" href="https://www.smartrecovery.org/meetings/" target="_blank" rel="noopener">SMART Recovery online meeting</a>
      <a class="btn btn-ghost" href="https://aa-kenya.or.ke/" target="_blank" rel="noopener">Find an AA Kenya meeting</a>
    </div>
    <div class="card disclaimer">
      If you experience shaking, sweating, hallucinations, or seizures when you stop drinking,
      <strong>seek medical help immediately</strong> — withdrawal can be life-threatening.
    </div>`;

  let timerInt = null;
  document.getElementById('startTimer').onclick = () => {
    let secs = 15 * 60;
    const el = document.getElementById('timer');
    document.getElementById('timerNote').textContent = 'Ride the wave — it will pass.';
    clearInterval(timerInt);
    timerInt = setInterval(() => {
      secs--;
      el.textContent = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      if (secs <= 0) {
        clearInterval(timerInt);
        el.textContent = '00:00';
        document.getElementById('timerNote').textContent = "Time's up — how are you feeling now? Log a check-in on Today.";
      }
    }, 1000);
  };

  let breathInt = null;
  const phases = [
    ['Breathe in…', 4000, true],
    ['Hold…', 4000, true],
    ['Breathe out…', 4000, false],
    ['Rest…', 4000, false],
  ];
  let pi = 0;
  const breathEl = document.getElementById('breath');
  document.getElementById('startBreath').onclick = () => {
    clearInterval(breathInt);
    const step = () => {
      const [label, , grow] = phases[pi % phases.length];
      breathEl.textContent = label;
      breathEl.classList.toggle('in', grow);
      pi++;
    };
    step();
    breathInt = setInterval(step, 4000);
    breathEl.onclick = () => { clearInterval(breathInt); breathEl.classList.remove('in'); breathEl.textContent = 'Tap start'; };
  };
}

// ---------- journal ----------

async function renderJournal() {
  $app.innerHTML = masthead('Confessions & victories') + `
    <h1>The Journal</h1>
    <div class="card">
      <h2>New entry</h2>
      <label for="jtitle">Title (optional)</label>
      <input id="jtitle" placeholder="e.g. First sober weekend" />
      <label for="jmood">Mood</label>
      <select id="jmood"><option value="">—</option><option>Grateful</option><option>Hopeful</option><option>Reflective</option><option>Struggling</option></select>
      <label for="jbody">What's on your mind?</label>
      <textarea id="jbody" placeholder="Writing helps you notice patterns — cravings, triggers, wins."></textarea>
      <button class="btn btn-primary" id="saveJournal">Save entry</button>
    </div>
    <div class="card">
      <h2>Past entries</h2>
      ${state.journal.length ? state.journal.map((j) => `
        <div class="journal-entry">
          <div class="jdate">${new Date(j.createdAt).toLocaleDateString()}${j.mood ? ` · ${esc(j.mood)}` : ''}${j.title ? ` · <strong>${esc(j.title)}</strong>` : ''}</div>
          <div>${esc(j.body)}</div>
        </div>`).join('') : '<p class="muted">No entries yet.</p>'}
    </div>`;

  document.getElementById('saveJournal').onclick = async () => {
    const body = document.getElementById('jbody').value.trim();
    if (!body) return;
    await api('/api/journal', {
      method: 'POST',
      body: JSON.stringify({
        title: document.getElementById('jtitle').value,
        mood: document.getElementById('jmood').value,
        body,
      }),
    });
    await refresh();
    renderJournal();
  };
}

// ---------- resources ----------

function renderResources() {
  $app.innerHTML = masthead('Shoulders to lean on') + `
    <h1>Directory of Aid</h1>
    <p class="muted">Real humans, real help. You don't have to do this alone.</p>
    ${state.resources.map((r) => `
      <a class="resource" href="${esc(r.url)}" target="_blank" rel="noopener">
        <div><span class="rname">${esc(r.name)}</span>${r.local ? '<span class="badge-local">Kenya</span>' : ''}</div>
        <div class="rtype">${esc(r.type)}${r.phone ? ` · ☎ ${esc(r.phone)}` : ''}</div>
        <div class="muted">${esc(r.note)}</div>
      </a>`).join('')}
    <div class="card disclaimer">
      <strong>NACADA helpline: 1192</strong> — free, confidential, 24/7.
      For emergencies or severe withdrawal symptoms, call emergency services or go to a hospital.
    </div>
    ${(store.token || store.userId) ? `
    <div class="card">
      <button class="btn btn-ghost" id="logoutBtn">Sign out</button>
    </div>` : ''}`;

  document.getElementById('logoutBtn')?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Signing out…';
    try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
    store.clear();
    location.reload();
  });
}

// ---------- unlock toasts ----------

function toast(html) {
  let wrap = document.getElementById('toasts');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'toasts';
    document.body.appendChild(wrap);
  }
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = html;
  if (html.includes('Badge unlocked')) {
    ['🎉', '✨', '🏅', '⭐'].forEach((e, i) => {
      const s = document.createElement('span');
      s.className = 'confetti';
      s.textContent = e;
      s.style.left = `${18 + i * 20}%`;
      s.style.animationDelay = `${i * 90}ms`;
      t.appendChild(s);
    });
  }
  wrap.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 350);
  }, 3800);
}

function notifyUnlocks() {
  const earned = state.achievements?.earned ?? [];
  const lvl = state.achievements?.xp?.level ?? 0;
  const title = state.achievements?.xp?.title ?? '';
  const seenB = JSON.parse(localStorage.getItem('phoenix_seen_badges') || '[]');
  const seenL = +(localStorage.getItem('phoenix_seen_level') || 0);

  state.achievements?.badges
    ?.filter((b) => b.earned && !seenB.includes(b.id))
    .forEach((b) => toast(`🏅 Badge unlocked — <strong>${esc(b.icon)} ${esc(b.name)}</strong>`));

  if (lvl > seenL && seenL > 0) {
    toast(`⬆️ Level up — <strong>Level ${lvl} · ${esc(title)}</strong>`);
  }

  localStorage.setItem('phoenix_seen_badges', JSON.stringify(earned));
  localStorage.setItem('phoenix_seen_level', String(lvl));
}

// ---------- plumbing ----------

document.addEventListener('click', async (e) => {
  if (e.target.id === 'signOutBtn' || e.target.closest('#signOutBtn')) {
    const btn = document.getElementById('signOutBtn');
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
    store.clear();
    location.reload();
    return;
  }
  if (e.target.id === 'themeToggle' || e.target.closest('#themeToggle')) {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('phoenix_theme', next);
    applyTheme(next);
  }
});

async function refresh() {
  const [stats, checkins, journal, resources, achievements] = await Promise.all([
    api('/api/stats'),
    api('/api/checkins'),
    api('/api/journal'),
    state.resources.length ? Promise.resolve(state.resources) : api('/api/resources'),
    api('/api/achievements'),
  ]);
  state.stats = stats;
  state.checkins = checkins;
  state.journal = journal;
  state.resources = resources;
  state.achievements = achievements;
  notifyUnlocks();
}

function render() {
  ({ today: renderToday, journey: renderJourney, sos: renderSos, journal: renderJournal, resources: renderResources })[state.tab]();
}

async function boot() {
  if (store.token && !store.profile) {
    try {
      const p = await api('/api/profile');
      store.profile = p;
      store.userId = p.id;
    } catch {
      store.clear();
    }
  }
  const authed = store.token ? !!store.profile : !!(store.userId && store.profile);
  if (!authed) return renderAuth();
  try {
    await refresh();
  } catch {
    store.clear();
    return renderAuth();
  }
  $tabbar.classList.remove('hidden');
  render();
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
    state.tab = btn.dataset.tab;
    render();
  };
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

initTheme();
boot();