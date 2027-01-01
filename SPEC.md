# Phoenix — Product & Technical Spec

A mobile-first PWA for quitting or cutting back on alcohol. Focus: daily
check-ins, streaks, craving SOS tools, a journal, and a Kenya-first directory
of real support resources (NACADA, AA Kenya, SMART Recovery, NIAAA).

> **Not medical care.** Heavy/daily drinkers must consult a doctor before
> quitting abruptly — alcohol withdrawal can be fatal. The app surfaces this
> warning at onboarding, in SOS, and on the resources tab.

## Architecture

```
public/            Mobile-first PWA (no build step)
  index.html       Shell + tab bar
  app.js           All UI logic, API client, service-worker registration
  styles.css       Mobile-first styles
  manifest.webmanifest, sw.js, icon.svg   PWA plumbing (offline shell)
server/
  index.js         Express API
  db.js            JSON-file store (atomic write via tmp+rename)
data/db.json       Runtime data (gitignored)
```

- **Backend:** Node 22 + Express 4. Single dependency.
- **Storage:** `data/db.json` — `{ users, checkins, journal }`. Chosen for zero
  native deps and easy inspection. **Migration path:** swap `db.js` internals
  for Postgres/SQLite when multi-user or sync is needed; the API surface
  doesn't change.
- **Identity:** anonymous. Client generates a UUID → `localStorage`
  (`phoenix_uid`) → `X-User-Id` header. No passwords, no emails. Real auth is
  a documented future step.
- **Offline:** service worker caches the app shell; `/api/*` is network-only
  (check-ins require connectivity — acceptable for MVP; queue offline writes
  later).

## API

| Method | Path             | Purpose                                        |
|--------|------------------|------------------------------------------------|
| POST   | /api/profile     | Create anonymous profile `{goal, dailySpend, displayName}` |
| GET    | /api/profile     | Fetch profile                                  |
| POST   | /api/checkins    | Upsert daily check-in `{date?, sober, drinks, craving, mood, note}` |
| GET    | /api/checkins    | List check-ins (newest first)                  |
| GET    | /api/stats       | `{soberDays, totalDrinks, streak, daysSinceStart, drinksPerDay, moneySaved, goal, startDate}` |
| POST   | /api/journal     | Create entry `{title, body, mood}`             |
| GET    | /api/journal     | List entries                                   |
| GET    | /api/resources   | Static directory of support resources          |
| GET    | /api/health      | Liveness                                       |

## Features (MVP)

- **Onboarding:** goal (quit/reduce), optional daily spend (KES) for
  money-saved stat, nickname. Medical-warning disclaimer up front.
- **Today tab:** sober-day streak, stat grid, daily check-in form
  (sober y/n, drink count, craving 0–10 slider, mood, note), edit same-day.
- **Journey tab:** last 30 check-ins.
- **SOS tab:** 15-min urge-surfing timer, box-breathing animation,
  coping cards (HALT, delay, change location, call someone), tap-to-call
  NACADA 1192, links to SMART Recovery meetings and AA Kenya.
- **Journal tab:** free-text entries with mood.
- **Help tab:** resource directory with Kenya badges and the 1192 helpline.

## Deliberately deferred

- Real accounts/auth, cross-device sync, push reminders
- Offline check-in queue
- Community/peer features, chat, sponsor matching
- Drink-unit calculator (standard drinks vary; needs localization)
- Integration with Kenyan treatment-center APIs (NACADA has no public API)

## Run

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # auto-restart on changes
```

## Data ethics

- Anonymous by default; no analytics, no third-party scripts.
- Check-in notes may contain sensitive health info — keep `data/` private,
  encrypt at rest before any hosted deployment.
