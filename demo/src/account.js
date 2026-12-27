// An account, only for whoever wants one: signs in with Google, sends the results and opens the personal page (stats.js).
// Without an account nothing is sent, and Google's script loads only when the sign-in window opens (info.html#privacy)
import './account.css';
import { CLIENT_ID } from '../server/google-id.js';
import { onOpen } from './dialogs.js';

const STORE = 'simulator-account'; // {id, name}. The session itself is in a cookie that the page cannot read
const $ = (id) => document.getElementById(id);
let me = null;
if (CLIENT_ID) try { me = JSON.parse(localStorage.getItem(STORE)); } catch { /* no storage */ }

async function api(action, body, keepalive = false) {
  const response = await fetch(`/api/account/${action}`, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive });
  if (response.status === 401 && action !== 'signin') setMe(null);
  if (!response.ok) throw Object.assign(new Error('account'), { status: response.status });
  return response.status === 204 ? null : response.json();
}

// ---------- The results. They wait up to a minute and go together: at once when a game ends or the page closes ----------
const queue = [];
let clock = 0; // how far the clock of this computer is from the server's
let timer = null, last = 0;
export const serverNow = () => Math.round(Date.now() + clock);
export function saveResult({ hit, seconds, distance, area, mode, level, game, thermal, drone, end }) {
  if (!me) return;
  last = Math.max(last + 1, serverNow());
  queue.push({ at: last, hit, seconds, area: area?.split(' – ')[0], mode, level, game, distance: hit ? undefined : Math.round(distance), camera: thermal ? 'thermal' : 'day', craft: drone ? 'drone' : 'plane' });
  if (end || queue.length >= 5) flush(); else timer ??= setTimeout(flush, 60000);
}
let sending = Promise.resolve(); // one batch after another, so that the personal page can wait for all of them
const flush = () => (sending = sending.then(send));
async function send() {
  clearTimeout(timer);
  timer = null;
  if (!me || !queue.length) return;
  const batch = queue.splice(0, 50);
  try { await api('results', { user: me.id, results: batch }, true); } catch (e) {
    // No network or a fault of the server: once more later. The same result twice is kept once
    if (!me || (e.status && e.status < 500)) return;
    queue.unshift(...batch);
    queue.splice(0, queue.length - 300);
    timer ??= setTimeout(flush, 60000);
  }
}
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') send(); }); // without waiting for the batch before: the page may be gone by then

// ---------- Who is signed in ----------
function setMe(user) {
  if (user?.id !== me?.id) queue.length = 0;
  me = user && { id: user.id, name: user.name };
  if (user?.now) clock = user.now - Date.now();
  try { if (me) localStorage.setItem(STORE, JSON.stringify(me)); else localStorage.removeItem(STORE); } catch { /* no storage */ }
  showEntry();
}
function showEntry() {
  const entry = $('accountBtn');
  entry.hidden = !CLIENT_ID;
  entry.querySelector('span').textContent = me ? me.name || 'המצב שלי' : 'התחבר כמשתמש';
  entry.setAttribute('aria-label', me ? `המצב שלי${me.name ? `, ${me.name}` : ''}` : 'התחבר כמשתמש');
}

// ---------- The window: sign in, or the personal page ----------
const view = (title, html) => { document.querySelector('#account .rename')?.remove(); $('accountTitle').textContent = title; $('accountBody').innerHTML = html; $('account').classList.toggle('wide', !!me); };
const sayIn = (selector, text) => { const p = $('accountBody').querySelector(selector); if (p) p.textContent = text; };

let script = null;
const google = () => (script ??= new Promise((resolve, reject) => {
  const el = document.createElement('script');
  el.src = 'https://accounts.google.com/gsi/client?hl=he';
  el.onload = resolve;
  el.onerror = () => { el.remove(); script = null; reject(new Error('google')); };
  document.head.append(el);
}));
async function openSignIn(message = '') {
  view('התחברות', `<p>התחברות למשתמש אישי מאפשרת שמירת נקודות ומעקב אחר התקדמות.</p>
    <p>אפשר לשחק גם כאורח.</p>
    <div class="slot"><div class="google"></div><p class="hint say" role="status">טוען…</p></div>
    <p class="hint">אנחנו שומרים את השם הפרטי ואת התוצאות שלכם. אנחנו לא שומרים את המייל והתמונה שלכם. <a href="/info.html#privacy">פרטיות</a></p>`);
  const place = $('accountBody').querySelector('.google');
  if (message) $('accountBody').querySelector('.slot').insertAdjacentHTML('beforebegin', `<p class="hint">${message}</p>`);
  try {
    const [{ nonce }] = await Promise.all([api('nonce', {}), google()]);
    if (!place.isConnected) return;
    window.google.accounts.id.initialize({ client_id: CLIENT_ID, nonce, callback: ({ credential }) => signIn(credential) });
    window.google.accounts.id.renderButton(place, { theme: 'filled_black', size: 'large', text: 'signin_with', shape: 'rectangular', width: 300, locale: 'he' });
    // Google draws a stand-in, puts its real button in a frame under it and takes the stand-in away, but only while the place is
    // seen: so it is shown at once, and its fixed height (account.css) keeps the window from moving meanwhile
    sayIn('.say', '');
    place.classList.add('ready');
  } catch { sayIn('.say', 'ההתחברות לא זמינה כרגע. אפשר לשחק כרגיל ולנסות שוב אחר כך.'); }
}
async function signIn(credential) {
  $('accountBody').querySelector('.google')?.classList.remove('ready');
  sayIn('.say', 'מתחברים…');
  try { setMe(await api('signin', { credential })); } catch { if ($('account').open) openSignIn('ההתחברות לא הצליחה. נסו שוב.'); return; }
  if ($('account').open) openPersonal();
}

async function openPersonal() {
  const whose = me.id;
  view('המצב שלי', '<p class="hint" role="status">טוען…</p>');
  try {
    await flush();
    const [data, { drawStats }] = await Promise.all([api('stats'), import('./stats.js')]);
    if (me?.id !== whose) return;
    setMe(data);
    view(me.name ? `המצב שלי, ${me.name}` : 'המצב שלי', '<div class="stats"></div>');
    drawStats($('accountBody').querySelector('.stats'), data);
    addRename();
    addSettings();
  } catch (e) {
    if (!me) openSignIn(e.status === 401 ? 'עבר זמן מאז ההתחברות האחרונה. התחברו שוב, והתוצאות יחזרו.' : '');
    else sayIn('.hint', 'הנתונים לא נטענו. בדקו את החיבור ונסו שוב.');
  }
}

async function leave(action, failed) {
  try { await api(action, {}); } catch (e) { if (e.status !== 401) { failed.textContent = 'לא הצליח. בדקו את החיבור ונסו שוב.'; return; } }
  window.google?.accounts.id.disableAutoSelect();
  setMe(null);
  $('accountManage').close();
  view(action === 'delete' ? 'החשבון נמחק' : 'יצאתם מהחשבון', `<p role="status">${action === 'delete' ? 'כל המידע שלכם נמחק.' : 'התוצאות שלכם שמורות, ויחזרו בהתחברות הבאה.'} אפשר להמשיך לשחק כרגיל.</p>`);
}

function addSettings() {
  const box = document.createElement('details');
  box.className = 'mine';
  box.innerHTML = `<summary>החשבון שלי</summary>
    <div class="ways"><button type="button" class="out">יציאה</button><button type="button" class="link manage">ניהול החשבון</button></div>
    <p class="hint say" role="status"></p>`;
  box.querySelector('.out').addEventListener('click', async () => { await flush(); leave('signout', box.querySelector('.say')); });
  box.querySelector('.manage').addEventListener('click', () => { askDelete(false); $('accountManage').showModal(); });
  $('accountBody').append(box);
}

// The window for deleting: a button, and then the question
function askDelete(sure) {
  const get = (selector) => $('accountManage').querySelector(selector);
  get('.about').textContent = sure ? 'למחוק את החשבון ואת כל התוצאות? אי אפשר להחזיר אותם.' : 'אפשר למחוק כאן את החשבון ואת כל התוצאות ששמורות בו.';
  get('.erase').hidden = sure;
  get('.yes').hidden = get('.no').hidden = !sure;
  get('.say').textContent = '';
}

// "Change name" beside the title opens a line under it
function addRename() {
  const button = document.createElement('button'), form = document.createElement('form');
  button.type = 'button';
  button.className = 'rename';
  form.className = 'name';
  form.hidden = true;
  form.innerHTML = `<label for="accountName">השם שמופיע באתר</label><input id="accountName" maxlength="24" autocomplete="off" /><button>שמירה</button>
    <p class="hint" role="status"></p>`;
  const input = form.querySelector('input'), hint = form.querySelector('.hint');
  const show = (open) => { form.hidden = !open; button.textContent = me?.name ? 'שינוי שם' : 'הוספת שם'; button.setAttribute('aria-expanded', open); };
  show(false);
  button.addEventListener('click', () => {
    input.value = me.name;
    hint.textContent = 'רק אתם רואים אותו. אפשר גם להשאיר ריק.';
    show(form.hidden);
    if (!form.hidden) { $('account').querySelector('.scroll').scrollTop = 0; input.select(); }
  });
  input.addEventListener('keydown', (e) => e.stopPropagation()); // the keys of the game rest while writing
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      setMe({ ...me, ...await api('name', { name: input.value }) });
      $('accountTitle').textContent = me.name ? `המצב שלי, ${me.name}` : 'המצב שלי';
      show(false);
      button.focus();
    } catch { hint.textContent = 'לא הצליח. בדקו את החיבור ונסו שוב.'; }
  });
  $('accountTitle').after(button);
  $('accountBody').prepend(form);
}

export function setupAccount() {
  showEntry();
  if (!CLIENT_ID) return;
  onOpen('account', () => (me ? openPersonal() : openSignIn()));
  const get = (selector) => $('accountManage').querySelector(selector);
  get('.erase').addEventListener('click', () => { askDelete(true); get('.no').focus(); });
  get('.no').addEventListener('click', () => $('accountManage').close());
  get('.yes').addEventListener('click', () => leave('delete', get('.say')));
  if (me) api('me').then(setMe, () => {}); // the name, the clock, and whether the session still holds
}
