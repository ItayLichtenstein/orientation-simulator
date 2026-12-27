// The personal page: what the results of one player say. The counting is apart from the drawing, so it can be tested
import { points } from './points.js';

const SIZE = 5; // targets in a game
const RECENT = 10; // the last targets in an area, against the ones before them
const WEEK_FROM = 10; // targets in each of the two weeks
const MISSES_FROM = 3;
const DAY = 86400000;
const MODES = { training: 'אימון', game: 'משחק', daily: 'האתגר היומי' }, LEVELS = { regular: 'רמה רגילה', pro: 'רמה מקצועית' }, CAMERAS = { thermal: 'מצלמה תרמית', day: 'מצלמת יום' };

// Days as numbers, by the clock of Israel like the daily challenge
const jerusalem = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
export const dayOf = (at) => Date.parse(jerusalem.format(at)) / DAY;
const weekOf = (at) => Math.floor((dayOf(at) + 4) / 7); // from Sunday: day 0 was a Thursday

export const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
export function sum(rows) {
  const hits = rows.filter((r) => r.hit);
  return { n: rows.length, hits: hits.length, percent: rows.length ? Math.round((100 * hits.length) / rows.length) : null, time: mean(hits.map((r) => r.seconds)) };
}
const groups = (rows, of) => [...Map.groupBy(rows, of)].map(([name, list]) => ({ name, rows: list, ...sum(list) })).sort((a, b) => b.n - a.n);
const pointsOf = (rows) => rows.reduce((s, r) => s + (r.mode === 'training' ? 0 : points({ hit: r.hit, time: r.seconds })), 0);
const byTime = (rows) => [...rows].sort((a, b) => a.at - b.at);

// A point is a day on which the player played, and after 14 such days a week
export function trend(rows) {
  let list = [...Map.groupBy(byTime(rows), (r) => dayOf(r.at)).values()];
  const weeks = list.length > 14;
  if (weeks) list = [...Map.groupBy(byTime(rows), (r) => weekOf(r.at)).values()].slice(-14);
  return { weeks, points: list.length > 1 ? list.map((l) => ({ ...sum(l), from: dayOf(l[0].at), to: dayOf(l.at(-1).at) })) : [] };
}

// Finished games and daily challenges, the newest first. The daily of one day played in two browsers: the first five targets
export function games(rows) {
  return [...Map.groupBy(byTime(rows).filter((r) => r.game && r.mode !== 'training'), (r) => `${r.mode} ${r.game}`).values()].filter((l) => l.length >= SIZE).map((l) => {
    const five = l.slice(0, SIZE), areas = new Set(five.map((r) => r.area));
    return { mode: five[0].mode, game: five[0].game, at: five[SIZE - 1].at, area: areas.size === 1 ? five[0].area : 'כמה אזורים', hits: sum(five).hits, points: pointsOf(five) };
  }).sort((a, b) => b.at - a.at);
}

export function records(rows) {
  let row = 0, longest = 0;
  for (const r of byTime(rows)) { row = r.hit ? row + 1 : 0; longest = Math.max(longest, row); }
  const top = (list, better) => list.reduce((a, b) => (a && !better(b, a) ? a : b), null);
  return { game: top(games(rows).filter((g) => g.points), (a, b) => a.points > b.points), fastest: top(rows.filter((r) => r.hit), (a, b) => a.seconds < b.seconds), longest };
}

// 1 better, -1 worse, 0 about the same
const change = (now, before, least) => (Math.abs(now - before) < least ? 0 : Math.sign(now - before));

// The last 7 days against the 7 before them, today included, so it does not start again from nothing every Sunday
export function weeks(rows, now) {
  const today = dayOf(now), part = (from, to) => sum(rows.filter((r) => { const d = dayOf(r.at); return d > today - from && d <= today - to; }));
  const a = part(7, 0), b = part(14, 7);
  if (a.n < WEEK_FROM || b.n < WEEK_FROM) return null;
  return { now: a, before: b, percent: change(a.percent, b.percent, 3), time: a.hits && b.hits ? change(-a.time, -b.time, 1) : null };
}

// The last 10 targets against the ones before. Ten targets jump by themselves, so only a clear gap counts: 20 points
// of a hundred in the hits, or else a fifth of the time. null = not enough yet
export function lately(rows) {
  const list = byTime(rows), a = sum(list.slice(-RECENT)), b = sum(list.slice(0, -RECENT));
  if (b.n < RECENT) return null;
  return change(a.percent, b.percent, 20) || (a.hits >= 5 && b.hits >= 5 ? change(-a.time, -b.time, b.time / 5) : 0);
}

// Days in a row with a finished daily challenge. Today still open does not break the row
export function daily(rows, now) {
  const done = games(rows).filter((g) => g.mode === 'daily'), days = new Set(done.map((g) => Math.floor(g.game / DAY)));
  let d = dayOf(now), row = 0;
  if (!days.has(d)) d--;
  while (days.has(d)) { row++; d--; }
  return done.length ? { row, points: Math.round(mean(done.map((g) => g.points))) } : null;
}
export function missed(rows) {
  const far = rows.filter((r) => !r.hit && r.distance !== null && r.distance !== undefined).map((r) => r.distance);
  return far.length >= MISSES_FROM ? Math.round(mean(far)) : null;
}

// ---------- Drawing ----------
// Names of areas came from the database, so they never go in as HTML
const safe = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const number = (n) => n.toLocaleString('en-US');
const targets = (n) => (n === 1 ? 'מטרה אחת' : `${number(n)} מטרות`);
export const seconds = (s) => {
  if (s === null) return '–';
  const whole = Math.round(s);
  return whole === 1 ? 'שנייה אחת' : whole < 100 ? `${whole} שניות` : `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')} דקות`;
};
const date = (day) => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(day * DAY);
const NO_AREA = 'מטרות שבחרתם';
const mark = (way, words) => `<span class="${['worse', 'same', 'better'][way + 1]}">${['▼ ', '', '▲ '][way + 1]}${words[way + 1]}</span>`;
const W = 380, H = 140, LEFT = 34, RIGHT = 14, TOP = 24, BOTTOM = 24;
// One line, old on the left and new on the right. The last point says its value, on the side the line does not come from; the rest say it under the mouse
function line(title, points, valueOf, max, text) {
  const x = (i) => LEFT + (i * (W - LEFT - RIGHT)) / (points.length - 1), y = (v) => TOP + (1 - v / max) * (H - TOP - BOTTOM);
  const at = points.map((p, i) => [x(i), valueOf(p), p]).filter(([, v]) => v !== null);
  const end = at.at(-1), step = (W - LEFT - RIGHT) / (points.length - 1);
  if (!end) return '';
  return `<figure><figcaption>${title}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}: מ־${text(at[0][1])} ל־${text(end[1])}">
    ${[0, max / 2, max].map((v) => `<line class="grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(v)}" y2="${y(v)}"/><text x="${LEFT - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <polyline points="${at.map(([a, v]) => `${a.toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>
    ${at.map(([a, v, p]) => `<g><circle cx="${a.toFixed(1)}" cy="${y(v).toFixed(1)}" r="4"/><rect x="${(a - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}"><title>${p.from === p.to ? date(p.from) : `${date(p.from)}–${date(p.to)}`}: ${text(v)}, ${targets(p.n)}</title></rect></g>`).join('')}
    <text class="value" x="${end[0]}" y="${y(end[1]) + (at.at(-2)?.[1] > end[1] ? 20 : -9)}" direction="rtl">${text(end[1])}</text>
    <text x="${LEFT}" y="${H - 5}">${date(points[0].from)}</text><text x="${W - RIGHT}" y="${H - 5}" text-anchor="end">${date(points.at(-1).to)}</text></svg></figure>`;
}
const part = (g) => `<td><span class="part"><i style="width:${g.percent}%"></i></span>${g.percent}%</td><td>${seconds(g.time)}</td><td>${number(g.n)}</td>`;
const HEAD = '<th scope="col">פגיעות</th><th scope="col">זמן ממוצע</th><th scope="col">מטרות</th>';
const tile = (name, value, more = '') => `<div><dt>${name}</dt><dd>${value}${more && `<small>${more}</small>`}</dd></div>`;

export function drawStats(box, { results: rows, more, now = Date.now() }) {
  if (!rows.length) {
    box.innerHTML = '<div class="empty"><p><b>עוד אין כאן תוצאות.</b></p><p>שחקו משחק או אימון, וכאן תראו את הנקודות, הפגיעות והזמנים שלכם. נספרות רק מטרות מאז שהתחברתם.</p></div>';
    return;
  }
  const all = sum(rows), best = records(rows), week = weeks(rows, now), progress = trend(rows), played = games(rows).slice(0, 5), challenge = daily(rows, now), far = missed(rows);
  const top = Math.ceil(Math.max(10, ...progress.points.map((p) => p.time ?? 0)) / 20) * 20;
  const areas = groups(rows, (r) => r.area ?? NO_AREA).map((g) => ({ ...g, lately: lately(g.rows) })), compared = areas.some((g) => g.lately !== null);
  const kinds = [[MODES, 'mode'], [CAMERAS, 'camera'], [LEVELS, 'level']].map(([names, key]) => groups(rows.filter((r) => Object.hasOwn(names, r[key] ?? '')), (r) => names[r[key]])).filter((l) => l.length);
  const bests = [best.game && tile('המשחק הטוב ביותר', `${number(best.game.points)} נקודות`, `${safe(best.game.area ?? NO_AREA)}, ${date(dayOf(best.game.at))}`),
    best.fastest && tile('הפגיעה המהירה ביותר', best.fastest.seconds < 10 ? `${Math.round(best.fastest.seconds * 10) / 10} שניות` : seconds(best.fastest.seconds), `${safe(best.fastest.area ?? NO_AREA)}, ${date(dayOf(best.fastest.at))}`),
    best.longest > 1 && tile('הכי הרבה פגיעות ברצף', `${best.longest} פגיעות`)].filter(Boolean);
  const against = (name, value, before, way, words) => tile(name, `${value} ${way === null ? '' : mark(way, words)}`, `בשבוע שעבר: ${before}`);
  const side = [challenge && `<section><h3>האתגר היומי</h3><dl class="cards">${tile('ימים ברצף', challenge.row)}${tile('ניקוד ממוצע', number(challenge.points))}</dl></section>`,
    far !== null && `<section><h3>פספוסים</h3><p>בפספוס, המרחק הממוצע מהמטרה: <b>${far === 1 ? 'מטר אחד' : `${number(far)} מטרים`}</b></p></section>`].filter(Boolean).join('');
  box.innerHTML = `<dl class="tiles">${tile('נקודות', number(pointsOf(rows)), 'במשחקים ובאתגר היומי')}${tile('מטרות', number(all.n), 'גם באימון')}${tile('פגיעות', `${all.percent}%`, `${number(all.hits)} מתוך ${number(all.n)}`)}${tile('זמן ממוצע', seconds(all.time), 'עד לפגיעה')}</dl>
    ${bests.length ? `<section><h3>השיאים שלכם</h3><dl class="cards">${bests.join('')}</dl></section>` : ''}
    ${week ? `<section><h3>השבוע לעומת השבוע שעבר</h3><dl class="cards">${against('פגיעות', `${week.now.percent}%`, `${week.before.percent}%`, week.percent, ['פחות טוב', 'כמעט אותו דבר', 'טוב יותר'])}${against('זמן ממוצע', seconds(week.now.time), seconds(week.before.time), week.time, ['לאט יותר', 'כמעט אותו דבר', 'מהר יותר'])}</dl>
      <p class="hint">7 הימים האחרונים לעומת 7 הימים שלפניהם.</p></section>` : ''}
    <section><h3>ההתקדמות שלכם</h3>${progress.points.length ? `<div class="lines">${line('פגיעות, באחוזים', progress.points, (p) => p.percent, 100, (v) => `${v}%`)}${line('זמן ממוצע, בשניות', progress.points, (p) => p.time, top, seconds)}</div><p class="hint">${progress.weeks ? 'כל נקודה היא שבוע ששיחקתם בו.' : 'כל נקודה היא יום ששיחקתם בו.'}</p>`
    : '<p class="hint">הגרפים יופיעו אחרי שתשחקו ביומיים שונים.</p>'}</section>
    <section><h3>לפי אזור</h3><table><thead><tr><th scope="col"><span class="unseen">אזור</span></th>${HEAD}${compared ? '<th scope="col">לאחרונה</th>' : ''}</tr></thead><tbody>
      ${areas.map((g) => `<tr><th scope="row">${safe(g.name)}</th>${part(g)}${compared ? `<td>${g.lately === null ? '–' : mark(g.lately, ['פחות טוב', 'אותו דבר', 'טוב יותר'])}</td>` : ''}</tr>`).join('')}</tbody></table>
      ${compared ? `<p class="hint">לאחרונה: ${RECENT} המטרות האחרונות באזור לעומת אלה שלפניהן.</p>` : ''}</section>
    ${played.length || side ? `<div class="sideBySide">${played.length ? `<section><h3>המשחקים האחרונים</h3><table><thead><tr><th scope="col">תאריך</th><th scope="col">אזור</th><th scope="col">פגיעות</th><th scope="col">נקודות</th></tr></thead><tbody>
      ${played.map((g) => `<tr><td>${date(dayOf(g.at))}</td><td>${safe(g.area ?? NO_AREA)}${g.mode === 'daily' ? '<small>, אתגר יומי</small>' : ''}</td><td>${g.hits} מתוך ${SIZE}</td><td>${number(g.points)}</td></tr>`).join('')}</tbody></table></section>` : ''}${side && `<div>${side}</div>`}</div>` : ''}
    <details class="split"><summary>לפי סוג, מצלמה ורמה</summary><table><thead><tr><th scope="col"><span class="unseen">סוג</span></th>${HEAD}</tr></thead>
      ${kinds.map((l) => `<tbody>${l.map((g) => `<tr><th scope="row">${g.name}</th>${part(g)}</tr>`).join('')}</tbody>`).join('')}</table></details>
    ${more ? `<p class="hint">הדף מראה את ${number(rows.length)} המטרות האחרונות.</p>` : ''}`;
}
