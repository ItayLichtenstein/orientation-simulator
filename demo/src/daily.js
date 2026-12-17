// The daily challenge: the same five houses, the same aircraft and the same start for everyone, from midnight in Israel.
// One try a day at each level. Nothing comes from a server: everything is drawn from the date

const STORE = 'simulator-daily';
const ROUND = [0, 2, 3, 6, 1, 7]; // one area a day, in turns: places in areas.json
export const DAILY_SIZE = 5;

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()); // 2026-12-17

// Random numbers that come out the same for the same text (FNV-1a, then mulberry32)
export function randomFrom(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const dailyArea = (day) => ROUND[Math.floor(Date.parse(day) / 86400000) % ROUND.length];
export function dailyTargets(day, level, count) {
  const random = randomFrom(`${day}/${level}`);
  const chosen = new Set();
  while (chosen.size < Math.min(DAILY_SIZE, count)) chosen.add(Math.floor(random() * count));
  return [...chosen];
}

// What this browser did today: the results so far, and the seconds already spent on the open target, so that leaving
// and coming back does not give a fresh clock
export function progress(day, level) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* first time */ }
  const mine = (all.day === day && all[level]) || { results: [], spent: 0 };
  return {
    ...mine,
    done: mine.results.length >= DAILY_SIZE,
    save(results, spent) { localStorage.setItem(STORE, JSON.stringify({ ...(all.day === day ? { ...all, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') } : {}), day, [level]: { results, spent } })); },
  };
}
