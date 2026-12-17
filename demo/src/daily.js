// The daily challenge: the same five houses, the same aircraft and the same start for everyone, from midnight in Israel.
// One try a day at each level. Nothing comes from a server: everything is drawn from the date

import HOUSES from './daily-houses.json' with { type: 'json' };

const STORE = 'simulator-daily';
const ROUND = [0, 2, 1, 3]; // one area a day, in turns: places in areas.json. Only areas with checked houses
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

const dayNumber = (day) => Math.floor(Date.parse(day) / 86400000);
export const dailyArea = (day) => ROUND[dayNumber(day) % ROUND.length];
function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// Only houses that were checked one by one (tools/daily/README.md). They are dealt out in one mixed order, ten a day: five
// for each level. So a house comes back only after all the others of its area were used
export function dailyTargets(day, level) {
  const area = dailyArea(day), list = shuffled(HOUSES.areas[area], randomFrom(`houses/${area}`));
  const from = Math.floor(dayNumber(day) / ROUND.length) * 2 * DAILY_SIZE + (level === 'pro' ? DAILY_SIZE : 0);
  return Array.from({ length: DAILY_SIZE }, (_, i) => list[(from + i) % list.length]);
}

// The flight of every target. Three of the five are off to the side: the aircraft circles somewhere else, and the house is
// outside its circle. The heights change too. The low flights stay closer, so that the house is never seen too flat
const HEIGHTS = [7000, 8000, 9500, 11000, 13000]; // feet above the sea
const ASIDE = [false, true, false, true, true];
const CIRCLE = 800, NEAREST = 1200, FARTHEST = 2500; // metres
export function dailyFlights(day, level) {
  const random = randomFrom(`${day}/${level}/flights`);
  return shuffled(HEIGHTS, random).map((height, i) => {
    const above = height * 0.3048 - 750; // the highest area is about 750 m above the sea
    const far = Math.min(FARTHEST, above / Math.tan(Math.PI / 6) - CIRCLE);
    return { height, aside: ASIDE[i] ? NEAREST + random() * (far - NEAREST) : 0 };
  });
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
