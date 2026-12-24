// The phone as a stick, phone side. The way it is held when the player starts is the middle; tilting it from there
// tilts the stick. Sends its position to the
// computer about 60 times a second over a direct link, or 20 times a second through our server
import './stick.css';
import { ICE, describe, relay } from './link.js';
import { createTilt, FULL } from './tilt.js';

const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;
const tilt = createTilt();
let last = 0;

let up = null; // where "up" is, in the phone's own axes: x to its right side, y to its top, z out of the screen
let middle = null; // taken from the first measurement after the start
const pressed = { d: 0, p: 0, c: 0 };
const held = { in: false, out: false };
let channel = null, far = null, farAt = 0, farSent = '', met = false;

function onTilt(e) {
  if (e.beta === null) return;
  const b = e.beta * DEG, g = e.gamma * DEG;
  up = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
  middle ??= angles();
}
// Tilt to the right and away from the player, in radians. Measured from "up", so it is steady when the phone stands
const angles = () => ({ side: Math.atan2(-up[0], Math.hypot(up[1], up[2])), front: Math.atan2(up[2], up[1]) });

function read(dt) {
  if (!up) return { x: 0, y: 0, side: 0, front: 0 };
  const a = angles();
  const side = a.side - middle.side;
  let front = a.front - middle.front;
  front = Math.atan2(Math.sin(front), Math.cos(front));
  return { ...tilt(side, front, dt), side, front };
}

function tick(now) {
  const r = read(Math.min(0.1, (now - last) / 1000));
  last = now;
  const limit = (a) => Math.max(-FULL, Math.min(FULL, a)) / DEG;
  $('scope').lastElementChild.style.transform = `translate(${limit(r.side) * 7}%, ${-limit(r.front) * 7}%)`;
  const state = (more) => JSON.stringify({ x: +r.x.toFixed(3), y: +r.y.toFixed(3), z: (held.out ? 1 : 0) - (held.in ? 1 : 0), ...pressed, ...more });
  if (channel?.readyState === 'open') { if (channel.bufferedAmount < 2000) channel.send(state({ a: [r.side, r.front].map((v) => +(v / DEG).toFixed(1)) })); } // a: for the drawing in practice.js
  else if (met && far?.readyState === 1 && far.bufferedAmount < 500 && now - farAt > 50) {
    // Through our server every message counts in the free daily quota: a change goes at once, a phone held still only
    // says it is there (the computer waits 500 ms, src/phone.js)
    const message = state();
    if (message !== farSent || now - farAt > 300) { farAt = now; farSent = message; far.send(message); }
  }
  requestAnimationFrame(tick);
}

function stop(text, again = true) {
  $('game').hidden = true;
  $('hello').hidden = false;
  $('say').textContent = text;
  $('go').hidden = !again;
}

async function connect() {
  const code = location.hash.slice(1);
  const response = await fetch(`/api/link?code=${encodeURIComponent(code)}&want=offer`);
  const { offer } = response.ok ? await response.json() : {};
  if (!offer) { stop('הקוד כבר לא בתוקף. במחשב, לחצו "חיבור טלפון כסטיק" וסרקו קוד חדש.', false); return; }
  const connected = () => { met = true; $('link').textContent = 'מחובר'; $('link').classList.add('on'); };
  const hear = (e) => {
    const m = JSON.parse(e.data);
    if (m.there) connected();
    if (m.label) $('fire').firstElementChild.textContent = m.label;
    if ('aim' in m) $('aim').hidden = !m.aim;
  };
  const closed = () => { if (met && channel?.readyState !== 'open' && far?.readyState !== 1) stop('החיבור למחשב נסגר. סרקו קוד חדש כדי לחזור.', false); };
  far = relay(code, 'phone');
  far.onmessage = hear;
  far.onclose = closed;
  const peer = new RTCPeerConnection(ICE);
  peer.ondatachannel = (e) => {
    channel = e.channel;
    channel.onopen = connected;
    channel.onclose = closed;
    channel.onmessage = hear;
  };
  setTimeout(() => { if (!met) stop('לא הצלחנו להתחבר למחשב. סרקו קוד חדש ונסו שוב.', false); }, 20000);
  await peer.setRemoteDescription(offer);
  await peer.setLocalDescription(await peer.createAnswer());
  const answer = await describe(peer);
  const sent = await fetch('/api/link', { method: 'POST', body: JSON.stringify({ code, answer }) });
  if (!sent.ok) throw new Error(sent.status);
}

addEventListener('pagehide', () => { if (channel?.readyState === 'open') channel.send('{"bye":1}'); if (far?.readyState === 1) far.send('{"bye":1}'); });

const hold = (id, down, up_ = () => {}) => {
  const button = $(id);
  button.addEventListener('pointerdown', (e) => { button.setPointerCapture(e.pointerId); button.classList.add('down'); down(); });
  for (const type of ['pointerup', 'pointercancel']) button.addEventListener(type, () => { button.classList.remove('down'); up_(); });
};
hold('in', () => { held.in = true; }, () => { held.in = false; });
hold('out', () => { held.out = true; }, () => { held.out = false; });
hold('fire', () => { pressed.d++; });
hold('aim', () => { pressed.p++; });
hold('center', () => { pressed.c++; if (up) middle = angles(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// The browser lets the screen sleep again after the phone was used for something else
const stayAwake = () => { if (!document.hidden && !$('game').hidden) navigator.wakeLock?.request('screen').catch(() => {}); };
document.addEventListener('visibilitychange', stayAwake);

$('go').addEventListener('click', async () => {
  // The iPhone asks the player for this, and only after a touch
  if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
    const answer = await DeviceOrientationEvent.requestPermission().catch(() => 'denied');
    if (answer !== 'granted') { $('say').textContent = 'בלי אישור לחיישן התנועה הסטיק לא זז. סגרו את הלשונית, סרקו שוב ולחצו "אפשר".'; return; }
  }
  addEventListener('deviceorientation', onTilt);
  $('hello').hidden = true;
  $('game').hidden = false;
  stayAwake();
  requestAnimationFrame(tick);
  setTimeout(() => { if (!up) $('link').textContent = 'אין חיישן תנועה במכשיר'; }, 2500);
  connect().catch((error) => { console.error(error); if (!met) stop('החיבור לא הצליח. סרקו קוד חדש במחשב.', false); });
}, { once: false });
