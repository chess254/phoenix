import { todayKey } from './db.js';

// ---------- XP & levels ------------------------------------------------------

export const LEVELS = [
  { min: 0, title: 'Ember' },
  { min: 150, title: 'Spark' },
  { min: 400, title: 'Flame' },
  { min: 800, title: 'Blaze' },
  { min: 1400, title: 'Inferno' },
  { min: 2200, title: 'Phoenix' },
];

export function computeXp({ soberDays, checkinDays, journalEntries }) {
  return soberDays * 10 + checkinDays * 5 + journalEntries * 15;
}

export function levelFor(xp) {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) if (xp >= LEVELS[i].min) idx = i;
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1] || null;
  return {
    level: idx + 1,
    title: cur.title,
    xp,
    nextXp: next ? next.min : null,
    progress: next ? (xp - cur.min) / (next.min - cur.min) : 1,
  };
}

// ---------- achievements -----------------------------------------------------

const sobered = (checkins) => checkins.filter((c) => c.sober);
const currentStreak = (checkins) => {
  const set = new Set(sobered(checkins).map((c) => c.date));
  const cursor = new Date();
  if (!set.has(todayKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let n = 0;
  while (set.has(todayKey(cursor))) {
    n++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return n;
};
const longestStreak = (checkins) => {
  const dates = [...new Set(sobered(checkins).map((c) => c.date))].sort();
  let best = 0, run = 0, prev = null;
  for (const d of dates) {
    const diff = prev ? (new Date(d) - new Date(prev)) / 86400000 : 1;
    run = diff === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
};

const longestRunOfDays = (dates) => {
  const sorted = [...new Set(dates)].sort();
  let best = 0, run = 0, prev = null;
  for (const d of sorted) {
    const diff = prev ? (new Date(d) - new Date(prev)) / 86400000 : 1;
    run = diff === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
};

const hasComeback = (checkins) => {
  const sorted = [...checkins].sort((a, b) => a.date.localeCompare(b.date));
  let slipped = false;
  for (const c of sorted) {
    if (!c.sober) slipped = true;
    else if (slipped) return true;
  }
  return false;
};

export const ACHIEVEMENTS = [
  { id: 'first-step', name: 'First Step', desc: 'Log your first check-in', icon: '👣', test: ({ checkinDays }) => checkinDays >= 1 },
  { id: 'honest-ledger', name: 'Honest Ledger', desc: 'Log a day you drank — honesty is the foundation', icon: '📖', test: ({ totalDrinks }) => totalDrinks > 0 },
  { id: 'comeback', name: 'Second Wind', desc: 'Log a sober day after a day you drank', icon: '🌅', test: ({ comeback }) => comeback },
  { id: 'streak-7', name: 'Week of Fire', desc: '7 sober days in a row', icon: '🔥', test: (s) => Math.max(s.currentStreak, s.longestStreak) >= 7 },
  { id: 'streak-30', name: 'Month of Ash', desc: '30 sober days in a row', icon: '🌙', test: ({ currentStreak, longestStreak }) => Math.max(currentStreak, longestStreak) >= 30 },
  { id: 'streak-100', name: 'Centurion', desc: '100 sober days in a row', icon: '💯', test: ({ currentStreak, longestStreak }) => Math.max(currentStreak, longestStreak) >= 100 },
  { id: 'sober-30', name: 'Ashes to Embers', desc: '30 total sober days', icon: '✨', test: ({ soberDays }) => soberDays >= 30 },
  { id: 'sober-365', name: 'Full Phoenix', desc: '365 total sober days', icon: '🦅', test: ({ soberDays }) => soberDays >= 365 },
  { id: 'weekend-sailor', name: 'Weekend Sailor', desc: 'Stay sober through 4 weekend days', icon: '⛵', test: ({ weekendSober }) => weekendSober >= 4 },
  { id: 'steady-log', name: 'Steady Log', desc: 'Check in 7 days in a row', icon: '📆', test: ({ steadyRun }) => steadyRun >= 7 },
  { id: 'iron-will', name: 'Iron Will', desc: 'Stay sober through a craving of 9+/10', icon: '🛡️', test: ({ ironWill }) => ironWill },
  { id: 'treasure-5k', name: 'Treasure Hunter', desc: 'Save KSh 5,000 by staying sober', icon: '💰', test: ({ moneySaved }) => moneySaved >= 5000 },
  { id: 'chronicler-3', name: 'Storyteller', desc: 'Write 3 journal entries', icon: '✒️', test: ({ journalEntries }) => journalEntries >= 3 },
  { id: 'chronicler-10', name: 'Memoirist', desc: 'Write 10 journal entries', icon: '📜', test: ({ journalEntries }) => journalEntries >= 10 },
  { id: 'chronicler-25', name: 'Archivist', desc: 'Write 25 journal entries', icon: '🗄️', test: ({ journalEntries }) => journalEntries >= 25 },
  { id: 'tracker-14', name: 'Devoted Tracker', desc: 'Check in 14 different days', icon: '📅', test: ({ checkinDays }) => checkinDays >= 14 },
  { id: 'ledger-keeper', name: 'Ledger Keeper', desc: 'Check in 100 different days', icon: '📒', test: ({ checkinDays }) => checkinDays >= 100 },
  { id: 'craving-survivor', name: 'Wave Rider', desc: 'Log a check-in while craving 7+/10 and stay sober', icon: '🌊', test: ({ waveRidden }) => waveRidden },
];

export function computeAchievements(user, checkins, journal) {
  const mine = Object.values(checkins).filter((c) => c.userId === user.id);
  const myJournal = Object.values(journal).filter((j) => j.userId === user.id);
  const soberDays = sobered(mine).length;
  const weekendSober = sobered(mine).filter((c) => {
    const day = new Date(c.date + 'T00:00:00').getDay();
    return day === 0 || day === 6;
  }).length;
  const stats = {
    soberDays,
    totalDrinks: mine.reduce((s, c) => s + (c.drinks || 0), 0),
    checkinDays: mine.length,
    journalEntries: myJournal.length,
    currentStreak: currentStreak(mine),
    longestStreak: longestStreak(mine),
    waveRidden: mine.some((c) => c.sober && c.craving >= 7),
    ironWill: mine.some((c) => c.sober && c.craving >= 9),
    comeback: hasComeback(mine),
    weekendSober,
    steadyRun: longestRunOfDays(mine.map((c) => c.date)),
    moneySaved: user.goal === 'quit' ? soberDays * (user.dailySpend || 0) : 0,
  };
  const earned = ACHIEVEMENTS.filter((a) => a.test(stats)).map((a) => a.id);
  const xp = computeXp(stats);
  return { stats, earned, xp: levelFor(xp) };
}
