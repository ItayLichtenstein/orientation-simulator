// "This house is wrong": one press on the house itself, on the map or in the camera, and one press on what is wrong with it.
// Opened by the button on the map, by the right mouse button, and from the result card and the report window
import { track } from './track.js';

const FAULTS = { 'גובה לא נכון': 'הגובה לא נכון', 'צורה לא נכונה': 'הצורה לא נכונה', 'אין שם בית': 'אין שם בית', 'חסר שם בית': 'חסר שם בית' };
const THANKS_MS = 1600;
const $ = (id) => document.getElementById(id);

// spotInCamera(x, y): shares of the picture -> { lat, lon } or null. isOn(): there is a picture to mark
export function setupWrongHouse({ map, spotInCamera, isOn, target }) {
  const button = $('wrongHouse'), hint = $('wrongHint'), card = $('wrongCard'), dot = $('wrongDot');
  const title = card.querySelector('h2'), choices = card.querySelector('.choices'), error = card.querySelector('.formError'), sent = card.querySelector('.sent');
  let marking = false, spot = null, timer;
  choices.append(...Object.entries(FAULTS).map(([value, text]) => Object.assign(document.createElement('button'), { type: 'button', value, textContent: text })));

  const mark = (on) => {
    marking = on;
    document.body.classList.toggle('marking', on);
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on);
    hint.hidden = !on;
  };
  const close = () => { clearTimeout(timer); card.hidden = dot.hidden = true; spot = null; };

  // The card stands beside the house that was pressed, always whole inside the window
  function ask(where, x, y, seen = true) {
    mark(false);
    clearTimeout(timer);
    spot = where;
    title.textContent = where.from === 'target' ? 'מה לא נכון בבית שחיפשתם?' : 'מה לא נכון בבית הזה?';
    choices.hidden = title.hidden = false;
    error.hidden = sent.hidden = true;
    dot.hidden = !seen;
    dot.style.left = `${x}px`; dot.style.top = `${y}px`;
    card.hidden = false;
    const { width: w, height: h } = card.getBoundingClientRect();
    card.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 24 + w > innerWidth ? x - 24 - w : x + 24))}px`;
    card.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y - h / 2))}px`;
    card.focus({ preventScroll: true });
  }

  const onMap = (e) => ask({ from: 'map', lat: e.latlng.lat, lon: e.latlng.lng }, e.originalEvent.clientX, e.originalEvent.clientY);
  function onCamera(e) {
    if (e.target.closest('button, #result, #coach, #zoomBar')) return false;
    const r = $('cesium').getBoundingClientRect(), at = spotInCamera((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    if (at) ask({ from: 'camera', ...at }, e.clientX, e.clientY);
    return !!at;
  }
  map.on('click', (e) => { if (marking) onMap(e); });
  map.on('contextmenu', (e) => { if (isOn()) { e.originalEvent.preventDefault(); onMap(e); } });
  $('camPane').addEventListener('click', (e) => { if (marking) onCamera(e); });
  $('camPane').addEventListener('contextmenu', (e) => { if (isOn() && onCamera(e)) e.preventDefault(); });

  const start = () => { close(); mark(true); };
  button.addEventListener('click', () => { if (marking) mark(false); else start(); });
  document.addEventListener('click', (e) => {
    const opener = e.target.closest('[data-wrong]');
    if (!opener) return;
    opener.closest('dialog')?.close();
    if (opener.dataset.wrong === 'target') { const r = opener.getBoundingClientRect(); ask({ from: 'target', ...target() }, r.left + r.width / 2, r.top, false); } else if (isOn()) start();
  });
  card.querySelector('.x').addEventListener('click', close);
  // Before the game's own keys: Escape only ends the marking, and Space on a choice does not declare
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (marking || !card.hidden)) { e.preventDefault(); e.stopImmediatePropagation(); mark(false); close(); return; }
    if (!card.hidden && card.contains(document.activeElement) && ['Space', 'Enter'].includes(e.code)) e.stopImmediatePropagation();
  }, true);

  choices.addEventListener('click', async (e) => {
    const fault = e.target.closest('button')?.value;
    if (!fault || !spot) return;
    const mine = spot;
    for (const b of choices.children) b.disabled = true;
    error.hidden = true;
    let ok = false;
    try {
      ok = (await fetch('/api/report', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'house', text: `${fault}: ${mine.lat.toFixed(6)}, ${mine.lon.toFixed(6)} (${{ map: 'במפה', camera: 'במצלמה', target: 'המטרה' }[mine.from]})`, info: { area: $('areaName').textContent } }),
      })).ok;
    } catch { /* no network: said below */ }
    for (const b of choices.children) b.disabled = false;
    if (spot !== mine) return;
    if (!ok) { error.textContent = 'השליחה לא הצליחה. נסו שוב בעוד רגע.'; error.hidden = false; return; }
    track('report', { kind: 'house' });
    choices.hidden = title.hidden = true;
    sent.hidden = false;
    timer = setTimeout(close, THANKS_MS);
  });
  return { stop() { mark(false); close(); } };
}
