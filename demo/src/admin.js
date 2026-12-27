// The admin page: reads /api/admin/stats and draws it. Plain tables and bars, nothing to install
import AREAS from './areas.json' with { type: 'json' };

const out = document.getElementById('out');
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// Whatever comes from a visitor goes into the page through esc, or as a number. area and named are already safe
const num = (v) => (v == null ? '–' : Number(v).toLocaleString('he-IL'));
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '–');
const time = (s) => (s == null ? '–' : s < 60 ? `${Math.round(s)} שנ׳` : s < 3600 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')} דק׳` : `${(s / 3600).toFixed(1)} שע׳`);
const when = (t) => (t ? new Date(`${t.replace(' ', 'T')}Z`).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const area = (i) => (i == null ? '–' : esc(AREAS[i]?.name ?? `אזור ${i}`));
const named = (names, v) => esc(Object.hasOwn(names, v) ? names[v] : v);
const MODES = { training: 'אימון', game: 'משחק', daily: 'אתגר יומי' };
const LEVELS = { regular: 'רגילה', pro: 'מקצועית' };
const KINDS = { visit: 'כניסה', ready: 'האזור נטען', area: 'החלפת אזור', play: 'התחלה', target: 'מטרה', done: 'סיום משחק', error: 'שגיאה', camera: 'נפילת מצלמה', blocked: 'לא הצליח להיכנס', slow: 'טעינה איטית', phone: 'חיבור טלפון', phoneOffer: 'הצעה לחבר טלפון', share: 'שיתוף', report: 'פנייה' };
const BLOCKED = { phone: 'נכנס מטלפון', 'no-3d': 'הדפדפן לא מציג תלת־ממד', 'no-gpu': 'בלי כרטיס מסך', load: 'הקבצים לא נטענו', offline: 'בלי אינטרנט' };

function table(rows, columns, empty = 'אין עדיין') {
  if (!rows?.length) return `<p class="note">${empty}</p>`;
  const max = Math.max(...rows.map((r) => Number(r.n) || 0), 1);
  return `<table><tr>${columns.map(([title]) => `<th>${title}</th>`).join('')}</tr>${rows.map((r) => `<tr ${r.session ? `class="click" data-session="${esc(r.session)}"` : ''}>${columns.map(([, get, kind]) => {
    const v = typeof get === 'function' ? get(r) : esc(r[get]);
    return kind === 'bar' ? `<td class="bar"><i style="width:${(100 * (Number(r.n) || 0)) / max}%"></i><span>${v}</span></td>` : `<td class="${kind ?? ''}">${v}</td>`;
  }).join('')}</tr>`).join('')}</table>`;
}
const share = (title, rows) => `<div><h3>${title}</h3>${table(rows, [['', (r) => esc(r.name)], ['ביקורים', (r) => num(r.n), 'bar'], ['אנשים', (r) => num(r.people)]])}</div>`;
const kpi = (value, label) => `<div class="kpi"><b>${value}</b><span>${label}</span></div>`;

function chart(byDay) {
  if (!byDay.length) return '';
  const max = Math.max(...byDay.map((d) => d.people), 1);
  return `<h3>אנשים בכל יום</h3><div class="chart">${byDay.map((d) => `<div style="height:${Math.max(2, (100 * d.people) / max)}%" data-tip="${esc(d.day)}\n${Number(d.people)} אנשים, ${Number(d.newPeople)} חדשים\n${Number(d.visits)} ביקורים, ממוצע ${time(d.avgSeconds)}"></div>`).join('')}</div>`;
}

function draw(s) {
  const t = s.totals, f = s.funnel;
  const dailyHard = [...s.daily].filter((d) => d.n >= 3).sort((a, b) => a.hits / a.n - b.hits / b.n).slice(0, 15);
  const fast = s.scores.filter((r) => r.hits && r.seconds < 4);
  out.innerHTML = `
  <section id="overview"><h2>סקירה – ${s.days === 1 ? 'יממה אחרונה' : `${Number(s.days)} ימים אחרונים`}</h2>
    <div class="kpis">${kpi(num(t.people), 'אנשים (דפדפנים)')}${kpi(num(t.newPeople), 'חדשים')}${kpi(num(t.returningPeople), 'חזרו שוב')}${kpi(num(t.visits), 'ביקורים')}${kpi(time(t.avgSeconds), 'זמן ממוצע בביקור')}${kpi(time(t.totalSeconds), 'זמן כולל באתר')}${kpi(num(s.errors.reduce((a, e) => a + e.n, 0) + s.cameras.reduce((a, e) => a + e.n, 0)), 'תקלות')}</div>
    ${chart(s.byDay)}
    <h3>כמה מגיעים לכל שלב</h3>
    ${table([['נכנסו לאתר', f.visits], ['האזור נטען', f.ready], ['התחילו (אימון או משחק)', f.played], ['ניסו לפחות מטרה אחת', f.target], ['סיימו משחק של 5', f.done]].map(([name, n]) => ({ name, n })), [['שלב', 'name'], ['ביקורים', (r) => num(r.n), 'bar'], ['מתוך הנכנסים', (r) => pct(r.n, f.visits)]])}
  </section>
  <section id="people"><h2>משתמשים</h2><div class="grid">
    ${share('איך הגיעו', s.sources)}${share('מדינה', s.countries)}${share('מכשיר', s.devices)}${share('דפדפן', s.browsers)}${share('מערכת', s.systems)}${share('כרטיס מסך', s.gpus)}
  </div></section>
  <section id="play"><h2>משחק</h2><div class="grid">
    <div><h3>מה בחרו</h3>${table(s.modes.map((m) => ({ ...m, n: m.n })), [['מצב', (r) => `${named(MODES, r.mode)}${r.level ? `, ${named(LEVELS, r.level)}` : ''}`], ['פעמים', (r) => num(r.n), 'bar'], ['ביקורים', (r) => num(r.visits)]])}</div>
    <div><h3>אזורים</h3>${table(s.areas.map((a) => ({ ...a, n: a.targets })), [['אזור', (r) => area(r.area)], ['מטרות', (r) => num(r.targets), 'bar'], ['זוהו', (r) => pct(r.hits, r.targets)], ['זמן ממוצע', (r) => time(r.avgTime)]])}</div>
  </div>
  <h3>טלפון כסטיק</h3>
  ${table(s.phones.map((p) => ({ ...p, name: { connected: 'חיברו טלפון', phone: 'בחרו לחבר מההצעה', skip: 'בחרו בלי טלפון', closed: 'סגרו את ההצעה' }[p.what] ?? p.what })), [['', 'name'], ['פעמים', (r) => num(r.n), 'bar']])}
  <h3>הבתים הקשים באתגר היומי (לפחות 3 ניסיונות)</h3>
  ${table(dailyHard, [['יום', 'day'], ['רמה', (r) => named(LEVELS, r.level)], ['בית', (r) => Number(r.house) + 1], ['ניסיונות', (r) => num(r.n)], ['זוהו', (r) => pct(r.hits, r.n)], ['זמן ממוצע', (r) => time(r.avgTime)]])}
  </section>
  <section id="problems"><h2>תקלות</h2>
    <h3>שגיאות בקוד</h3>${table(s.errors, [['שגיאה', (r) => `${esc(r.message)}<br><code>${esc(r.source)}</code>`, 'wrap'], ['פעמים', (r) => num(r.n)], ['ביקורים', (r) => num(r.visits)], ['אחרונה', (r) => when(r.last)], ['', (r) => `<button data-session="${esc(r.example)}">דוגמה</button>`]], 'אין שגיאות')}
    <h3>תמונת המצלמה נפלה</h3>${table(s.cameras, [['מה', 'problem'], ['סיבה', 'why', 'wrap'], ['פעמים', (r) => num(r.n)], ['אחרונה', (r) => when(r.last)], ['', (r) => `<button data-session="${esc(r.example)}">דוגמה</button>`]], 'לא נפלה')}
    <h3>לא הצליחו להיכנס</h3>${table(s.blocked, [['למה', (r) => named(BLOCKED, r.why)], ['פעמים', (r) => num(r.n)], ['אחרונה', (r) => when(r.last)]], 'אין')}
    <h3>טעינה איטית</h3>${table(s.slow, [['אזור', (r) => area(r.area)], ['פעמים', (r) => num(r.n)]], 'אין')}
  </section>
  <section id="abuse"><h2>שימוש לרעה</h2>
    <h3>ניסיונות שנחסמו בטבלה</h3>${table(s.abuse, [['מתי', (r) => when(r.created)], ['מה', 'why'], ['כינוי', 'name'], ['רשת', (r) => `<code>${esc(r.net)}</code>`]], 'אין')}
    <h3>רשתות עם 20 ביקורים ומעלה ביממה</h3>${table(s.busy, [['רשת', (r) => `<code>${esc(r.net)}</code>`], ['ביקורים', (r) => num(r.visits)], ['דפדפנים', (r) => num(r.browsers)], ['אחרון', (r) => when(r.last)]], 'אין')}
    <h3>טבלאות השבוע (${fast.length ? `<span class="bad">${fast.length} מהירים באופן חשוד</span>` : 'אין תוצאות חשודות'})</h3>
    ${table(s.scores, [['טבלה', 'board'], ['כינוי', 'name'], ['נקודות', (r) => num(r.score)], ['זוהו', 'hits'], ['זמן ממוצע', (r) => `<span class="${r.hits && r.seconds < 4 ? 'bad' : ''}">${time(r.seconds)}</span>`], ['מתי', (r) => when(r.created)], ['', (r) => `<button data-delete-score="${esc(r.board)}|${esc(r.player)}">מחיקה</button>`]], 'אין')}
  </section>
  <section id="messages"><h2>פניות מהטופס</h2>
    ${table(s.reports, [['מתי', (r) => when(r.created)], ['סוג', (r) => named({ bug: 'תקלה', idea: 'רעיון', access: 'נגישות', house: 'בית לא נכון', other: 'אחר' }, r.kind)], ['הודעה', 'text', 'wrap'], ['מייל', 'email'], ['אזור', 'area'], ['', (r) => `<button data-delete-report="${Number(r.id)}">מחיקה</button>`]], 'אין פניות')}
  </section>
  <section id="visits"><h2>100 הביקורים האחרונים</h2><p class="note">לחיצה על שורה מראה מה קרה בביקור.</p>
    ${table(s.recent, [['מתי', (r) => when(r.first)], ['זמן', (r) => time(r.seconds)], ['', (r) => (r.back ? 'חוזר' : 'חדש')], ['מאיפה', 'source'], ['מדינה', 'country'], ['מכשיר', (r) => `${esc(r.device)}, ${esc(r.browser)}, ${esc(r.os)}`], ['פעולות', (r) => num(r.events)], ['תקלות', (r) => (r.problems ? `<span class="bad">${Number(r.problems)}</span>` : '')]])}
  </section>
  <section id="costs"><h2>מכסות</h2>
    <h3>תצלומי Esri, הערכה מ־${esc(s.esri.since)}</h3>
    <div class="meter"><i style="width:${Math.min(100, (100 * s.esri.tiles) / s.esri.free)}%"></i></div>
    <p>התצלום נטען בלי המפתח שלנו. נספרות רק פתיחות אצל שחקנים שבהם Esri חסמו את זה והאתר עבר למפתח: ${num(s.esri.openings)}, בערך ${num(s.esri.tiles)} אריחים מתוך ${num(s.esri.free)} (${pct(s.esri.tiles, s.esri.free)}). בלי הבדיקות שלנו. המספר המדויק בלוח של Esri.</p>
    <h3>מסד הנתונים</h3><p>${num(s.sizes.visits)} ביקורים, ${num(s.sizes.events)} פעולות, ${num(s.sizes.scores)} שורות בטבלאות, ${num(s.sizes.reports)} פניות. בשימוש ${num(s.data.megabytes)} מגה מתוך 500.</p>
    <p class="${s.sizes.visits >= s.data.many * 0.8 ? 'bad' : 'note'}">${s.sizes.visits >= s.data.many * 0.8 ? `יש כבר ${num(s.sizes.visits)} ביקורים, וצריך החלטה שלך: לשמור, להוריד או למחוק.` : `כשיהיו ${num(s.data.many * 0.8)} ביקורים יגיע מייל, כדי שתחליט מה לעשות איתם.`} שום דבר לא נמחק בגלל הכמות.</p>
    <p>${s.data.soon.length ? `בחודש הקרוב יימחקו, לפי דף הפרטיות: ${s.data.soon.map(esc).join(', ')}.` : 'בחודש הקרוב לא יימחק כלום.'}</p>
    <p class="data"><button data-download>הורדת הנתונים לקובץ</button> <span id="download" class="note" role="status"></span></p>
    <p class="data"><label>מחיקת ביקורים שלפני <input type="date" id="before" min="${esc(s.sizes.oldest)}" max="${new Date().toISOString().slice(0, 10)}"></label> <button data-clear>מחיקה</button> <span class="note">מכל יום שנמחק נשאר רק כמה אנשים היו.</span></p>
  </section>`;
}

async function showVisit(id) {
  const dialog = document.getElementById('visit');
  const box = dialog.querySelector('div');
  box.innerHTML = '<p class="note">טוען…</p>';
  dialog.showModal();
  const { visit: v, events } = await (await fetch(`/api/admin/session?id=${encodeURIComponent(id)}`)).json();
  const start = v ? Date.parse(`${v.first.replace(' ', 'T')}Z`) : 0;
  const say = (e) => {
    const d = e.data ? JSON.parse(e.data) : {};
    if (e.kind === 'target') return `${d.hit ? 'זוהה' : `פספוס, ${esc(d.distance)} מ׳`} אחרי ${time(d.time)} – ${area(d.area)}, ${named(MODES, d.mode)}`;
    if (e.kind === 'play') return `${named(MODES, d.mode)}${d.level ? `, ${named(LEVELS, d.level)}` : ''} – ${area(d.area)}`;
    if (e.kind === 'done') return `${num(d.score)} נקודות, ${esc(d.hits)} מתוך 5`;
    if (e.kind === 'ready') return `אחרי ${esc(d.seconds)} שנ׳ – ${area(d.area)}`;
    if (e.kind === 'area' || e.kind === 'slow') return area(d.area);
    if (e.kind === 'error') return `<span class="bad">${esc(d.message)}</span><br><code>${esc(d.source)}</code>`;
    if (e.kind === 'camera') return `<span class="bad">${esc(d.problem)} ${esc(d.why)}</span>`;
    if (e.kind === 'visit') return `מ־${esc(d.source)}, מסך ${esc(d.screen)}${d.returning ? ', חוזר' : ', ראשונה'}`;
    return esc(Object.values(d).join(', '));
  };
  box.innerHTML = `<h2>ביקור</h2>${v ? `<p>${when(v.first)} · ${time(v.seconds)} · ${esc(v.device)}, ${esc(v.browser)}, ${esc(v.os)} · ${esc(v.country)}<br><code>${esc(v.gpu)}</code></p>` : ''}
    ${table(events.map((e) => ({ ...e })), [['אחרי', (e) => time((Date.parse(`${e.created.replace(' ', 'T')}Z`) - start) / 1000)], ['מה', (e) => named(KINDS, e.kind)], ['פרטים', say, 'wrap']])}`;
}

async function load() {
  document.getElementById('updated').textContent = 'טוען…';
  const response = await fetch(`/api/admin/stats?days=${document.getElementById('days').value}${document.getElementById('all').checked ? '&all=1' : ''}`);
  if (response.status === 403) {
    out.innerHTML = '<section><h2>העמוד סגור</h2><p>הנתונים נפתחים רק אחרי כניסה דרך Cloudflare Access. אם נכנסת ועדיין רואה את זה, ההגדרות ACCESS_TEAM ו־ACCESS_AUD עוד לא הוכנסו בפרויקט.</p></section>';
    document.getElementById('updated').textContent = '';
    return;
  }
  const s = await response.json();
  draw(s);
  document.getElementById('noise').textContent = s.everything ? '' : `(${num(s.noise)} מוסתרים)`;
  // The owner got in: this browser is not counted from now on (src/track.js)
  if (!localStorage.getItem(NOT_COUNTED + '-asked')) { try { localStorage.setItem(NOT_COUNTED, '1'); localStorage.setItem(NOT_COUNTED + '-asked', '1'); } catch { /* no storage */ } }
  mine();
  document.getElementById('updated').textContent = `עודכן ${new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`;
}

const post = (what, body) => fetch(`/api/admin/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin': '1' }, body: JSON.stringify(body) });
// Everything that may be deleted one day, as one file. Without the messages (they have mail addresses) and without the accounts
async function download(button) {
  const note = document.getElementById('download'), data = {};
  button.disabled = true;
  try {
    for (const [table, title] of [['visits', 'ביקורים'], ['batches', 'פעולות'], ['scores', 'טבלאות'], ['days', 'ימים']]) {
      data[table] = [];
      for (let after = '', more = true; more;) {
        const response = await fetch(`/api/admin/export?table=${table}&after=${encodeURIComponent(after)}`);
        if (!response.ok) throw new Error(response.status);
        const rows = await response.json();
        after = rows.at(-1)?.key;
        more = rows.length === 1000;
        data[table].push(...rows.map(({ key, ...row }) => row));
        note.textContent = `${title}: ${num(data[table].length)}`;
      }
    }
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `simulator-data-${new Date().toISOString().slice(0, 10)}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    note.textContent = `נשמר קובץ עם ${num(data.visits.length)} ביקורים.`;
  } catch { note.textContent = 'ההורדה לא הצליחה, ושום קובץ לא נשמר. נסה שוב.'; }
  button.disabled = false;
}
async function clearOld() {
  const before = document.getElementById('before').value;
  if (!before) { document.getElementById('before').focus(); return; }
  if (!confirm(`למחוק את כל הביקורים שלפני ${before.split('-').reverse().join('.')}? אי אפשר לבטל. אם לא הורדת קובץ, הפירוט שלהם ילך לאיבוד.`)) return;
  if (!(await post('clear-visits', { before })).ok) window.alert('המחיקה לא הצליחה.');
  load();
}
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-session], [data-delete-score], [data-delete-report], [data-download], [data-clear], .x');
  if (!el) return;
  if (el.matches('[data-download]')) { download(el); return; }
  if (el.matches('[data-clear]')) { clearOld(); return; }
  if (el.matches('.x')) { el.closest('dialog').close(); return; }
  if (el.dataset.deleteScore) {
    const [board, player] = el.dataset.deleteScore.split('|');
    if (confirm('למחוק את השורה מהטבלה? אי אפשר לבטל.')) { await post('delete-score', { board, player }); load(); }
  } else if (el.dataset.deleteReport) {
    if (confirm('למחוק את הפנייה? אי אפשר לבטל.')) { await post('delete-report', { id: el.dataset.deleteReport }); load(); }
  } else if (el.dataset.session) showVisit(el.dataset.session);
});
// The owner's own browsers are not counted on the site (src/track.js reads the same mark)
const NOT_COUNTED = 'simulator-notrack';
function mine() {
  const off = localStorage.getItem(NOT_COUNTED) === '1';
  document.getElementById('mine').innerHTML = off ? 'הדפדפן הזה לא נספר · <button data-count="1">לספור אותו</button>' : 'הדפדפן הזה נספר · <button data-count="0">לא לספור אותו</button>';
}
document.getElementById('mine').addEventListener('click', (e) => {
  const b = e.target.closest('[data-count]');
  if (!b) return;
  if (b.dataset.count === '1') localStorage.removeItem(NOT_COUNTED); else localStorage.setItem(NOT_COUNTED, '1');
  mine();
});
document.getElementById('all').addEventListener('change', load);
document.getElementById('days').addEventListener('change', load);
document.getElementById('refresh').addEventListener('click', load);
load();
