// The card after every target. A game is five targets with points, a summary and the best game in this browser.
import { track } from './track.js';
// Training goes on without an end and without points

import { LEVELS, showScores } from './scores.js';

const SIZE = 5;
const STORE = 'simulator-best-points';
const WAIT_MS = 600; // a double press of Space does not skip the result

const seconds = (s) => (s < 60 ? `${s.toFixed(1)} שנ׳` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')} דק׳`);
export function verdict({ hit, distance }) {
  if (hit) return { title: 'בול. זה הבית', good: true };
  if (distance < 50) return { title: 'קרוב מאוד, אבל זה לא הבית', good: false };
  if (distance < 150) return { title: 'קרוב, אבל זה לא הבית', good: false };
  return { title: 'זה לא הבית', good: false };
}

// Only a hit gives points, so that a fast guess is not worth it. 500 for the right house, anywhere on it, and up to 500
// for the time: all of it in 5 seconds, a third of it after 30. A full game of 5,000 is nearly impossible
export const points = ({ hit, time }) => (hit ? Math.round(500 + 500 * Math.min(1, Math.exp((5 - time) / 25))) : 0);

// "Send to friends": a small window with the ready message. WhatsApp, a copy of the message with the link, or the
// share sheet of the device where there is one. Nothing opens by itself
export const sendToFriends = (total, { mode, level }) => {
  const where = `${mode === 'daily' ? 'באתגר היומי של סימולטור הזדהות' : 'בסימולטור הזדהות'}${level === 'pro' ? ', ברמה המקצועית' : ''}`;
  const words = total ? `עשיתי ${total.toLocaleString()} נקודות ${where}. נראה אתכם עוברים אותי` : 'תנסו את סימולטור הזדהות';
  const url = `${location.origin}/`;
  const text = `${words}\n${url}`;
  const dialog = document.getElementById('share');
  dialog.querySelector('.message').textContent = text;
  const copy = dialog.querySelector('.copy');
  copy.textContent = 'העתקת ההודעה והקישור';
  const done = (how) => track('share', { how, mode, level, score: total });
  dialog.querySelector('.whatsapp').onclick = () => { done('whatsapp'); window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener'); dialog.close(); };
  copy.onclick = async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = 'הועתק. אפשר להדביק בכל מקום'; done('copy'); } catch { copy.textContent = 'ההעתקה לא הצליחה'; }
  };
  const more = dialog.querySelector('.more');
  more.hidden = !navigator.share;
  more.onclick = () => navigator.share({ title: 'סימולטור הזדהות', text: words, url }).then(() => { done('device'); dialog.close(); }).catch(() => {});
  dialog.showModal();
};

// game(): { mode: 'game' | 'daily', level, region, day, finished(results) }, or null in training
export function createRound(card, { label, game, next, again, home }) {
  let results = [];
  let primary = null;
  let shownAt = 0;

  const counter = () => { label.textContent = game() ? `${game().mode === 'daily' ? 'האתגר היומי, ' : ''}מטרה ${Math.min(results.length + 1, SIZE)} מתוך ${SIZE}${game().level === 'pro' ? ', מקצועי' : ''}` : 'אימון'; };
  const icon = (name) => `<svg class="icon"><use href="#i-${name}"/></svg>`;

  // The summary of a game: in the middle, larger, and the picture behind it dark and still
  let summaryOpen = false;
  const home0 = card.parentElement; // the camera half; the summary moves to the whole page and comes back
  const setSummary = (on) => {
    summaryOpen = on;
    card.classList.toggle('summary', on);
    document.body.classList.toggle('summaryOpen', on);
    for (const id of ['bar', 'app']) document.getElementById(id).inert = on; // Tab does not go to the dark page behind
    if (on && card.parentElement !== document.body) document.body.append(card);
    if (!on && card.parentElement !== home0) home0.append(card);
  };

  function show(html, buttons, summary = false) {
    setSummary(summary);
    card.innerHTML = `<div class="scroll">${html}</div><div class="buttons"></div>`;
    card.lastChild.append(...buttons.map(([text, action], i) => {
      const button = document.createElement('button');
      button.textContent = text;
      if (!i) { button.className = 'primary'; button.title = 'רווח או Enter'; }
      button.addEventListener('click', action);
      return button;
    }));
    card.hidden = false;
    primary = buttons[0];
    shownAt = performance.now();
  }
  const hide = () => { card.hidden = true; primary = null; setSummary(false); };

  function summary() {
    const now = game();
    const daily = now.mode === 'daily';
    const store = now.level === 'pro' ? `${STORE}-pro` : STORE;
    const hits = results.filter((r) => r.hit).length;
    const total = results.reduce((sum, r) => sum + points(r), 0);
    const mean = results.reduce((sum, r) => sum + r.time, 0) / results.length;
    let best = null;
    if (!daily) try { best = JSON.parse(localStorage.getItem(store)); } catch { /* none yet */ }
    const isBest = !daily && total > 0 && (!best || total > best.total);
    if (isBest) localStorage.setItem(store, JSON.stringify({ total }));
    const rows = results.map((r, i) => `<tr><td>${i + 1}</td><td>${r.hit ? 'מזוהה' : `${Math.round(r.distance).toLocaleString()} מ׳ מהבית`}</td><td>${seconds(r.time)}</td><td>${points(r).toLocaleString()}</td></tr>`).join('');
    const note = daily ? 'מחר יש אתגר חדש, עם מטרות אחרות.' : isBest ? (best ? 'שיא חדש שלכם.' : 'זה השיא הראשון שלכם. הוא נשמר בדפדפן הזה.') : best ? `השיא שלכם: ${best.total.toLocaleString()} נקודות.` : 'במשחק הבא חפשו קודם עוגן גדול, ומשם התקדמו לבית.';
    const played = results;
    results = [];
    show(`<h2>${isBest && best ? 'שיא חדש' : daily ? `האתגר היומי, רמה ${LEVELS[now.level]}` : 'סיימתם משחק'}</h2>
      <div class="numbers"><div><b>${total.toLocaleString()}</b><span>נקודות</span></div><div><b>${hits} מתוך ${SIZE}</b><span>בתים מזוהים</span></div><div><b>${seconds(mean)}</b><span>זמן ממוצע</span></div></div>
      <div class="cols"><div><h3>המשחק שלכם</h3><table><tr><th>מטרה</th><th>תוצאה</th><th>זמן</th><th>נקודות</th></tr>${rows}</table><p class="hint">${note}</p></div><div class="scores"></div></div>`,
    daily ? [['למסך הראשי', home], ['שלחו לחברים', () => sendToFriends(total, now)]]
      : [['משחק נוסף', next], ['שלחו לחברים', () => sendToFriends(total, now)], ['למסך הראשי', home]], true);
    showScores(card.querySelector('.scores'), { ...now, results: played });
  }

  return {
    get waiting() { return !!primary; },
    get action() { return primary?.[0] ?? null; },
    press() { if (primary && performance.now() - shownAt > WAIT_MS) primary[1](); },
    get count() { return results.length; },
    get summary() { return summaryOpen; },
    get results() { return results; },
    reset(from = []) { results = [...from]; hide(); counter(); },
    hide() { hide(); counter(); },
    finish(result) {
      const { title, good } = verdict(result);
      if (game()) { results.push(result); game().finished(results); }
      const last = game() && results.length === SIZE;
      const where = result.hit ? '' : '<p class="hint">הסימון האדום במפה ובמצלמה הוא הבית הנכון. הקו הצהוב מראה לאן כיוונתם.</p>';
      show(`<h2 class="${good ? 'good' : 'bad'}">${icon(good ? 'check' : 'aim')}${title}</h2>
        <div class="numbers">${result.hit ? '' : `<div><b>${Math.round(result.distance).toLocaleString()} מ׳</b><span>מהמטרה</span></div>`}<div><b>${seconds(result.time)}</b><span>זמן</span></div>${game() ? `<div><b>${points(result).toLocaleString()}</b><span>נקודות</span></div>` : ''}</div>${where}`,
      [last ? ['לסיכום המשחק', summary] : ['המטרה הבאה', next], ...(game() ? [] : [['שוב אותו בית', again]])]);
    },
  };
}
