// The phone as a stick, computer side. Shows a code to scan, and then talks to the phone: directly (WebRTC) when the
// networks allow it, and through our server when they do not (relay, in link.js)
import qrcode from 'qrcode-generator';
import { onOpen } from './dialogs.js';
import { track } from './track.js';
import { ICE, describe, relay } from './link.js';

const ASK_EVERY_MS = 1500;
const WAIT_FOR_PHONE_MS = 5 * 60 * 1000;
const SILENCE_MS = 4000;

export function createPhone(dialog, { declare, pointTo }) {
  const qr = dialog.querySelector('.qr');
  const status = dialog.querySelector('.phoneState');
  const again = dialog.querySelector('.phoneAgain');
  const off = dialog.querySelector('.phoneOff');
  let peer = null, channel = null, far = null, on = false, attempt = 0;
  let stick = null; // {x, y, z} from the phone, -1..1
  let pressed = null; // how many times each button was pressed, so a lost message loses nothing
  let newest = 0; // the number of the last message that was used
  let label = '';
  let openedAt = 0;

  // wait: three dots that come one after another, as long as something is on its way
  const say = (text, wait = false) => { status.firstElementChild.textContent = text; status.classList.toggle('waiting', wait); };
  const isOn = () => on;
  const focusOn = () => dialog.querySelector('.practiceNo')?.focus(); // connected: Enter goes on
  const tell = (message) => { for (const way of [channel, far]) if (way?.readyState === 'open' || way?.readyState === 1) way.send(message); };
  function drop() { attempt++; on = false; newest = 0; channel?.close(); peer?.close(); far?.close(); peer = channel = far = stick = pressed = null; off.hidden = true; document.body.classList.remove('phoneOn'); }
  function lost(text) { drop(); qr.hidden = true; say(text); again.hidden = false; }

  // A link to offer: the direct way's offer, left on our server for a code. It takes a second or two (gathering the
  // routes), so it begins when the mouse rests on a phone button, or when it is pressed, before the click is complete. Not
  // when the button only has the focus (the offer before the first game gives it by itself), when a window opens under a
  // mouse that does not move, or when the mouse only passes over it. Nothing listens
  // on it until the window opens; one not used within two minutes is thrown away
  const PREPARED_MS = 2 * 60 * 1000;
  const REST_MS = 80;
  let ready = null;
  async function make() {
    const made = new RTCPeerConnection(ICE);
    try {
      // An old position is worth nothing: no waiting for lost messages
      const line = made.createDataChannel('stick', { ordered: false, maxRetransmits: 0 });
      await made.setLocalDescription(await made.createOffer());
      const offer = await describe(made);
      const response = await fetch('/api/link', { method: 'POST', body: JSON.stringify({ offer }) });
      if (!response.ok) throw new Error(response.status);
      const { code } = await response.json();
      return { peer: made, channel: line, code };
    } catch (error) { made.close(); throw error; }
  }
  function prepare() {
    if (isOn() || ready || dialog.open) return;
    const mine = ready = make();
    mine.catch(() => { if (ready === mine) ready = null; });
    setTimeout(() => { if (ready !== mine) return; ready = null; mine.then((m) => m.peer.close(), () => {}); }, PREPARED_MS);
  }
const phoneButton = (e) => e.target.closest?.('[data-dialog="phone"], #phoneOffer button[value="phone"]');
  document.addEventListener('pointerdown', (e) => { if (phoneButton(e)) prepare(); }, { capture: true, passive: true });
  let resting = 0;
  document.addEventListener('pointermove', (e) => {
    const button = e.pointerType === 'mouse' && !ready && phoneButton(e);
    if (button && !resting) resting = setTimeout(() => { resting = 0; if (button.matches(':hover')) prepare(); }, REST_MS);
  }, { capture: true, passive: true });

  async function invite() {
    drop();
    const mine = attempt;
    again.hidden = true;
    qr.hidden = false;
    qr.replaceChildren();
    say('מכין קוד', true);
    try {
      const waiting = ready ?? make();
      ready = null;
      const made = await waiting;
      if (mine !== attempt) { made.peer.close(); return; }
      ({ peer, channel } = made);
      const { code } = made;
      const hear = (e) => {
        if (mine !== attempt) return;
        const m = JSON.parse(e.data);
        if (m.there) return;
        if (m.bye) { lost('הטלפון התנתק'); return; }
        // Late: a newer one is already in use (the direct way does not keep the order)
        if (m.n <= newest) return;
        newest = m.n ?? 0;
        if (!on) met();
        stick = { x: Number(m.x) || 0, y: Number(m.y) || 0, z: Number(m.z) || 0, a: Array.isArray(m.a) ? m.a.map(Number) : null, at: performance.now() };
        const d = Number(m.d) || 0, p = Number(m.p) || 0, c = Number(m.c) || 0;
        if (pressed && d > pressed.d) declare();
        if (pressed && p > pressed.p) pointTo();
        pressed = { d: Math.max(d, pressed?.d ?? 0), p: Math.max(p, pressed?.p ?? 0), c: Math.max(c, pressed?.c ?? 0) }; // messages may come out of order
      };
      const met = () => {
        on = true;
        label = '';
        openedAt = performance.now();
        qr.hidden = true;
        off.hidden = false;
        document.body.classList.add('phoneOn');
        track('phone');
        say('הטלפון מחובר');
        focusOn();
      };
      channel.onmessage = hear;
      const current = peer;
      far = relay(code, 'computer');
      far.onmessage = hear;
      const url = `${location.origin}/stick#${code}`;
      const image = qrcode(0, 'M');
      image.addData(url);
      image.make();
      qr.innerHTML = image.createSvgTag({ margin: 0, scalable: true });
      qr.dataset.url = url;
      say('מחכה לטלפון', true);
      const until = performance.now() + WAIT_FOR_PHONE_MS;
      // Also after the phone is here through the server, which is usually first: the direct way is faster, and it needs
      // the phone's answer
      let asked = 0;
      while (mine === attempt && !current.remoteDescription && asked < 10) {
        await new Promise((r) => setTimeout(r, ASK_EVERY_MS));
        if (mine !== attempt) return;
        if (isOn()) asked++;
        else if (!dialog.open || performance.now() > until) { lost('הקוד כבר לא בתוקף'); return; }
        // One lost request is not the end: the next one comes in a moment
        const { answer } = await fetch(`/api/link?code=${code}&want=answer`).then((r) => r.json()).catch(() => ({}));
        if (answer && mine === attempt) {
          if (!isOn()) say('מתחבר', true);
          await current.setRemoteDescription(answer).catch(() => {}); // without a direct way there is the other one
          setTimeout(() => { if (mine === attempt && !isOn()) lost('הטלפון לא הצליח להתחבר. נסו שוב עם קוד חדש'); }, 20000);
        }
      }
    } catch (error) {
      console.error(error);
      if (mine === attempt) lost('לא הצלחנו ליצור קוד. נסו שוב');
    }
  }

  // The phone sends all the time, so silence means it is gone, even when the browser has not noticed yet
  setInterval(() => { if (isOn() && performance.now() - (stick?.at ?? openedAt) > SILENCE_MS) lost('הטלפון התנתק'); }, 500);

  onOpen('phone', () => { if (isOn()) focusOn(); else invite(); });
  again.addEventListener('click', invite);
  off.addEventListener('click', () => lost('הטלפון נותק'));

  return {
    // null when there is no phone, or when it has been silent for half a second
    read: () => (isOn() && stick && performance.now() - stick.at < 500 ? stick : null),
    get on() { return isOn(); },
    get presses() { return pressed; }, // {d, p, c}: declare, point to the area, new middle
    // The big button on the phone does what the main button on the screen does. aim: is there "point to the area" now
    show(text, aim) {
      const now = JSON.stringify({ label: text, aim });
      if (!isOn() || now === label) return;
      label = now;
      for (let i = 0; i < 3; i++) setTimeout(() => { if (isOn() && label === now) tell(now); }, i * 150);
    },
  };
}
