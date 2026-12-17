// The phone as a stick, computer side. Shows a code to scan, and then talks to the phone directly (WebRTC), so the
// movement does not pass through any server. Only the meeting itself goes through functions/api/link.js
import qrcode from 'qrcode-generator';
import { onOpen } from './dialogs.js';
import { ICE, describe } from './link.js';

const ASK_EVERY_MS = 1500;
const WAIT_FOR_PHONE_MS = 5 * 60 * 1000;
const SILENCE_MS = 4000;

export function createPhone(dialog, { declare, pointTo }) {
  const qr = dialog.querySelector('.qr');
  const status = dialog.querySelector('.phoneState');
  const again = dialog.querySelector('.phoneAgain');
  const off = dialog.querySelector('.phoneOff');
  let peer = null, channel = null, attempt = 0;
  let stick = null; // {x, y, z} from the phone, -1..1
  let pressed = null; // how many times each button was pressed, so a lost message loses nothing
  let label = '';
  let openedAt = 0;

  const say = (text) => { status.textContent = text; };
  const isOn = () => channel?.readyState === 'open';
  function drop() { attempt++; channel?.close(); peer?.close(); peer = channel = stick = pressed = null; off.hidden = true; document.body.classList.remove('phoneOn'); }
  function lost(text) { drop(); qr.hidden = true; say(text); again.hidden = false; }

  async function invite() {
    drop();
    const mine = attempt;
    again.hidden = true;
    qr.hidden = false;
    qr.replaceChildren();
    say('מכין קוד…');
    try {
      peer = new RTCPeerConnection(ICE);
      // An old position is worth nothing: no waiting for lost messages
      channel = peer.createDataChannel('stick', { ordered: false, maxRetransmits: 0 });
      channel.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.bye) { if (mine === attempt) lost('הטלפון התנתק'); return; }
        stick = { x: Number(m.x) || 0, y: Number(m.y) || 0, z: Number(m.z) || 0, at: performance.now() };
        if (pressed && m.d > pressed.d) declare();
        if (pressed && m.p > pressed.p) pointTo();
        pressed = { d: m.d, p: m.p };
      };
      channel.onopen = () => { if (mine !== attempt) return; label = ''; openedAt = performance.now(); qr.hidden = true; off.hidden = false; document.body.classList.add('phoneOn'); say('הטלפון מחובר'); setTimeout(() => { if (isOn()) dialog.close(); }, 1200); };
      channel.onclose = () => { if (mine === attempt) lost('הטלפון התנתק'); };
      const current = peer;
      await peer.setLocalDescription(await peer.createOffer());
      const offer = await describe(peer);
      const response = await fetch('/api/link', { method: 'POST', body: JSON.stringify({ offer }) });
      if (!response.ok) throw new Error(response.status);
      const { code } = await response.json();
      if (mine !== attempt) return;
      const url = `${location.origin}/stick#${code}`;
      const image = qrcode(0, 'M');
      image.addData(url);
      image.make();
      qr.innerHTML = image.createSvgTag({ margin: 0, scalable: true });
      qr.dataset.url = url;
      say('מחכה לטלפון…');
      const until = performance.now() + WAIT_FOR_PHONE_MS;
      while (mine === attempt && !isOn()) {
        await new Promise((r) => setTimeout(r, ASK_EVERY_MS));
        if (mine !== attempt || isOn()) return;
        if (!dialog.open || performance.now() > until) { lost('הקוד כבר לא בתוקף'); return; }
        if (current.remoteDescription) continue;
        // One lost request is not the end: the next one comes in a moment
        const { answer } = await fetch(`/api/link?code=${code}&want=answer`).then((r) => r.json()).catch(() => ({}));
        if (answer && mine === attempt) {
          say('מתחבר…');
          await current.setRemoteDescription(answer);
          setTimeout(() => { if (mine === attempt && !isOn()) lost('הטלפון והמחשב לא מצאו זה את זה. חברו את שניהם לאותה רשת Wi-Fi ונסו שוב'); }, 15000);
        }
      }
    } catch (error) {
      console.error(error);
      if (mine === attempt) lost('לא הצלחנו ליצור קוד. נסו שוב');
    }
  }

  // The phone sends all the time, so silence means it is gone, even when the browser has not noticed yet
  setInterval(() => { if (isOn() && performance.now() - (stick?.at ?? openedAt) > SILENCE_MS) lost('הטלפון התנתק'); }, 500);

  onOpen('phone', () => { if (!isOn()) invite(); });
  again.addEventListener('click', invite);
  off.addEventListener('click', () => lost('הטלפון נותק'));

  return {
    // null when there is no phone, or when it has been silent for half a second
    read: () => (isOn() && stick && performance.now() - stick.at < 500 ? stick : null),
    get on() { return isOn(); },
    // The big button on the phone does what the main button on the screen does
    setLabel(text) {
      if (!isOn() || text === label) return;
      label = text;
      for (let i = 0; i < 3; i++) setTimeout(() => { if (isOn() && label === text) channel.send(JSON.stringify({ label: text })); }, i * 150);
    },
  };
}
