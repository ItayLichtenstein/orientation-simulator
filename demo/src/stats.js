// The personal page: what the results of one player say. The counting is apart from the drawing, so it can be tested
const ADVICE_FROM = 30; // targets before we say what to practise
const GROUP_FROM = 10; // targets in each side of a comparison
const BLOCKS_FROM = 3; // points in the lines of the trend
const MODES = { training: 'אימון', game: 'משחק', daily: 'האתגר היומי' }, CAMERAS = { day: 'יום', thermal: 'תרמי' }, CRAFTS = { plane: 'מטוס', drone: 'רחפן' };

export const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b), half = s.length >> 1;
  return s.length % 2 ? s[half] : (s[half - 1] + s[half]) / 2;
};
export function sum(rows) {
  const found = rows.filter((r) => r.hit);
  return { n: rows.length, found: found.length, percent: rows.length ? Math.round((100 * found.length) / rows.length) : null, time: median(found.map((r) => r.seconds)) };
}
const groups = (rows, of) => [...Map.groupBy(rows, of)].map(([name, list]) => ({ name, rows: list, ...sum(list) })).sort((a, b) => b.n - a.n);

// The same number of targets in every point, so one bad day with two targets does not look like a fall
export function trend(rows) {
  const size = Math.max(10, Math.ceil(rows.length / 12)), old = [...rows].sort((a, b) => a.at - b.at), points = [];
  for (let end = old.length; end >= size; end -= size) points.unshift({ ...sum(old.slice(end - size, end)), from: old[end - size].at, to: old[end - 1].at });
  return { size, points: points.length >= BLOCKS_FROM ? points : [] };
}

// Is the first group really weaker, and not by chance? 15 points of a hundred at least, and far enough for the number of targets
function weaker(a, b) {
  if (a.n < GROUP_FROM || b.n < GROUP_FROM) return 0;
  const p = (a.found + b.found) / (a.n + b.n), spread = Math.sqrt(p * (1 - p) * (1 / a.n + 1 / b.n));
  const gap = b.found / b.n - a.found / a.n;
  return gap >= 0.15 && gap / spread >= 1.65 ? gap : 0;
}
const slower = (a, b) => (a.found >= GROUP_FROM && b.found >= GROUP_FROM && a.time >= b.time * 1.4 && a.time - b.time >= 5 ? a.time / b.time - 1 : 0);
const seconds = (s) => (s === null ? '–' : s < 100 ? `${Math.round(s)} שניות` : `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')} דקות`);

// One or two sentences, the largest gap first
export function advice(rows) {
  if (rows.length < ADVICE_FROM) return [`אחרי ${ADVICE_FROM} מטרות נוכל לומר לכם על מה כדאי לעבוד. ${rows.length === 1 ? 'יש לכם אחת' : `יש לכם ${rows.length}`}.`];
  const found = [];
  const all = sum(rows);
  const compare = (of, names, text) => {
    for (const g of groups(rows.filter(of), of)) {
      const rest = sum(rows.filter((r) => of(r) && of(r) !== g.name)), name = names?.[g.name] ?? g.name;
      const less = weaker(g, rest), more = less ? 0 : slower(g, rest);
      if (less) found.push({ by: less, text: `${text(name)} אתם מוצאים ${g.percent}% מהמטרות, ובשאר ${rest.percent}%. כדאי להתאמן שם יותר.` });
      if (more) found.push({ by: more / 3, text: `${text(name)} לוקח לכם ${seconds(g.time)} למצוא מטרה, ובשאר ${seconds(rest.time)}. כדאי להתאמן שם יותר.` });
    }
  };
  compare((r) => r.area, null, (name) => `באזור ${name}`);
  compare((r) => r.camera, { day: 'במצלמת היום', thermal: 'במצלמה התרמית' }, (name) => name);
  found.sort((a, b) => b.by - a.by);
  if (all.percent < 50) found.unshift({ text: 'יותר ממחצית ההכרזות שלכם לא על הבית הנכון. לפני שמכריזים, בדקו שני סימנים שונים ליד הבית, למשל צומת וצורת הגג.' });
  return found.length ? found.slice(0, 2).map((f) => f.text) : ['אין הבדל ברור בין האזורים או בין המצלמות. המשיכו להתאמן בכולם.'];
}

// ---------- Drawing ----------
const day = (at) => new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric' }).format(at);
const W = 380, H = 132, LEFT = 34, RIGHT = 14, TOP = 16, BOTTOM = 24;
// One line, old on the left and new on the right. The last point says its value, on the side the line does not come from; the rest say it under the mouse
function line(title, points, valueOf, max, text) {
  const x = (i) => LEFT + (i * (W - LEFT - RIGHT)) / (points.length - 1), y = (v) => TOP + (1 - v / max) * (H - TOP - BOTTOM);
  const at = points.map((p, i) => [x(i), valueOf(p), p]).filter(([, v]) => v !== null);
  const end = at.at(-1), step = (W - LEFT - RIGHT) / (points.length - 1);
  if (!end) return '';
  return `<figure><figcaption>${title}</figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title}: מ־${text(at[0][1])} ל־${text(end[1])}">
    ${[0, max / 2, max].map((v) => `<line class="grid" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(v)}" y2="${y(v)}"/><text x="${LEFT - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <polyline points="${at.map(([a, v]) => `${a.toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/>
    ${at.map(([a, v, p]) => `<g><circle cx="${a.toFixed(1)}" cy="${y(v).toFixed(1)}" r="4"/><rect x="${(a - step / 2).toFixed(1)}" y="0" width="${step.toFixed(1)}" height="${H}"><title>${day(p.from)}–${day(p.to)}: ${text(v)}</title></rect></g>`).join('')}
    <text class="value" x="${end[0]}" y="${y(end[1]) + (y(end[1]) < TOP + 12 || at.at(-2)?.[1] > end[1] ? 20 : -9)}" direction="rtl">${text(end[1])}</text>
    <text x="${LEFT}" y="${H - 5}">${day(points[0].from)}</text><text x="${W - RIGHT}" y="${H - 5}" text-anchor="end">${day(points.at(-1).to)}</text></svg></figure>`;
}
const table = (title, list, names) => `<table><caption>${title}</caption><thead><tr><th scope="col"><span class="unseen">${title}</span></th><th scope="col">נמצאו</th><th scope="col">זמן טיפוסי</th><th scope="col">מטרות</th></tr></thead><tbody>
  ${list.map((g) => `<tr><th scope="row" data-name="${Object.hasOwn(names, g.name) ? names[g.name] : ''}"></th><td><span class="part"><i style="width:${g.percent}%"></i></span>${g.percent}%</td><td>${seconds(g.time)}</td><td>${g.n}</td></tr>`).join('')}</tbody></table>`;

export function drawStats(box, { results: rows, more }) {
  if (!rows.length) {
    box.innerHTML = `<div class="empty"><p><b>עוד אין כאן תוצאות.</b></p><p>שחקו משחק או אימון, וכאן תראו כמה מטרות מצאתם, כמה זמן זה לקח ואיך אתם מתקדמים. נספרות רק מטרות שהכרזתם עליהן מאז שנכנסתם.</p></div>`;
    return;
  }
  const all = sum(rows), { size, points } = trend(rows);
  const times = points.map((p) => p.time).filter((t) => t !== null), top = Math.ceil(Math.max(10, ...times) / 20) * 20;
  const areas = groups(rows, (r) => r.area ?? 'מטרות שבחרתם'), crafts = groups(rows, (r) => r.craft);
  box.innerHTML = `<dl class="tiles"><div><dt>מטרות</dt><dd>${all.n}</dd></div><div><dt>נמצאו</dt><dd>${all.percent}%</dd></div>
      <div><dt>זמן טיפוסי למציאה</dt><dd>${seconds(all.time)}</dd></div></dl>
    <section class="advice"><h3>על מה לעבוד</h3>${advice(rows).map(() => '<p></p>').join('')}</section>
    <section><h3>ההתקדמות שלכם</h3>${points.length ? `<div class="lines">${line('כמה נמצאו, באחוזים', points, (p) => p.percent, 100, (v) => `${v}%`)}${line('זמן טיפוסי למציאה, בשניות', points, (p) => p.time, top, seconds)}</div><p class="hint">כל נקודה היא ${size} מטרות רצופות.</p>`
    : `<p class="hint">הגרף יופיע אחרי ${BLOCKS_FROM * 10} מטרות.</p>`}</section>
    <section class="tables">${table('לפי אזור', areas, {})}<div>${table('לפי סוג', groups(rows, (r) => r.mode), MODES)}${table('לפי מצלמה', groups(rows, (r) => r.camera), CAMERAS)}
      ${crafts.length > 1 ? table('לפי כלי טיס', crafts, CRAFTS) : ''}</div></section>
    <p class="hint">זמן טיפוסי: מחצית מהמטרות נמצאו מהר יותר ומחצית לאט יותר. ${more ? `הדף מראה את ${rows.length} המטרות האחרונות.` : ''}</p>`;
  // Names of areas came from the database, so they go in as text and not as HTML
  const cells = box.querySelectorAll('.tables > table [data-name]');
  areas.forEach((g, i) => { cells[i].dataset.name = g.name; });
  for (const cell of box.querySelectorAll('[data-name]')) cell.textContent = cell.dataset.name;
  const texts = advice(rows);
  box.querySelectorAll('.advice p').forEach((p, i) => { p.textContent = texts[i]; });
}
