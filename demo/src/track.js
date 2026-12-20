// Counts visits for the admin page (admin.html): how long, what the player does, where from, and what breaks.
// No cookies and no address: a random number for the browser and another for this visit (info.html#privacy).
// Events wait in a short queue and go together, also when the page closes
const VISITOR = 'simulator-visitor';
const random = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
let me = null;
try { me = JSON.parse(localStorage.getItem(VISITOR)); } catch { /* no storage */ }
const returning = !!me?.id;
if (!returning) me = { id: random(), since: Date.now() };
try { localStorage.setItem(VISITOR, JSON.stringify(me)); } catch { /* no storage: every visit looks new */ }
const session = random();
// Not counted: the developer, automatic browsers (our tests), and a browser marked as the owner's. The mark is left by
// the admin page, or by a link with ?notrack=1 (our checks of the live site; ?notrack=0 takes it off)
const NOT_COUNTED = 'simulator-notrack';
const asked = new URLSearchParams(location.search).get('notrack');
try { if (asked === '1') localStorage.setItem(NOT_COUNTED, '1'); else if (asked === '0') localStorage.removeItem(NOT_COUNTED); } catch { /* no storage */ }
let marked = asked === '1';
try { marked ||= localStorage.getItem(NOT_COUNTED) === '1'; } catch { /* no storage */ }
const off = import.meta.env.DEV || navigator.webdriver || /HeadlessChrome|Playwright/.test(navigator.userAgent) || marked;

const queue = [];
let seconds = 0, shownAt = document.visibilityState === 'visible' ? performance.now() : null;
const active = () => Math.round(seconds + (shownAt === null ? 0 : (performance.now() - shownAt) / 1000));

function flush() {
  if (off) { queue.length = 0; return; }
  const body = JSON.stringify({ session, visitor: me.id, seconds: active(), events: queue.splice(0, 50) });
  if (!(navigator.sendBeacon && navigator.sendBeacon('/api/t', body))) fetch('/api/t', { method: 'POST', body, keepalive: true }).catch(() => {});
}
export function track(kind, data) {
  queue.push(data === undefined ? { kind } : { kind, data });
  if (queue.length >= 40) flush(); // each batch is one row in the database (functions/api/t.js), so they go seldom
}

// Where the player came from: a campaign tag, another site, or nothing (typed or a saved link)
function source() {
  const qs = new URLSearchParams(location.search);
  const tag = qs.get('utm_source') || qs.get('ref');
  if (tag) return tag;
  try { const host = new URL(document.referrer).hostname.replace(/^www\./, ''); if (host && host !== location.hostname) return host; } catch { /* none */ }
  return 'ישיר';
}
let gpu = '';
export const setGpu = (card) => { gpu = card; };
// The first event waits a moment for the graphics card (src/boot.js)
setTimeout(() => {
  queue.unshift({ kind: 'visit', data: { returning, source: source(), screen: `${screen.width}x${screen.height}`, gpu: gpu.slice(0, 120) } });
  flush();
}, 1500);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { seconds = active(); shownAt = null; flush(); } else shownAt = performance.now();
});
setInterval(() => { if (shownAt !== null && queue.length) flush(); }, 300000); // the time on the site keeps counting during a long visit

// Errors in the code, once each per visit. Not from browser add-ons
const seen = new Set();
export function trackError(message, source = '', stack = '') {
  const text = String(message ?? '').slice(0, 300);
  if (!text || /extension:\/\//.test(source + stack) || seen.has(text) || seen.size > 20) return;
  seen.add(text);
  track('error', { message: text, source: String(source).slice(0, 200), stack: String(stack ?? '').slice(0, 1200), page: location.pathname });
  flush();
}
addEventListener('error', (e) => trackError(e.message, e.filename ? `${e.filename}:${e.lineno}:${e.colno}` : '', e.error?.stack));
addEventListener('unhandledrejection', (e) => trackError(e.reason?.message ?? e.reason, '', e.reason?.stack));
