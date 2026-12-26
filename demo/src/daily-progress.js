// What this browser did in the daily challenge. Apart from daily.js, which brings the whole plan with it: the start page
// shows this at once, before the simulator arrives

import { totalOf } from './points.js';

const STORE = 'simulator-daily';
export const DAILY_SIZE = 5;
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()); // 2026-12-17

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

// Today's state for the start page: a line for its box (empty before the first try) and whether it is over
export function dailyStatus(level) {
  const { results, spent, done } = progress(today(), level);
  if (done) return { done, text: `שיחקתם היום: ${totalOf(results).toLocaleString()} נקודות. האתגר הבא נפתח בחצות.` };
  return { done, text: results.length || spent ? `ממשיכים ממטרה ${results.length + 1} מתוך 5. השעון ממשיך מאיפה שעצרתם.` : '' };
}
