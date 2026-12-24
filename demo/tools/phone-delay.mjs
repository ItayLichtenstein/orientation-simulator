// Measures the delay from the phone's sensor to the camera step, on this computer only: a page plays the phone (the real
// stick.html with made-up sensor events), another is the computer (the real phone.js and readInputs of main.js, no 3D).
// node tools/phone-delay.mjs [demo folder] [case ...]   needs Chrome, and `ws` (WS_MODULE=folder of the package)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(process.argv[2] ?? HERE);
const { WebSocketServer } = createRequire(import.meta.url)(process.env.WS_MODULE ?? 'ws');
const CASES = {
  player: { way: 'both', delay: 30, jitter: 10 }, // as it is for a player: the phone takes the way that the code picks
  direct: { way: 'direct' },
  directWifi: { way: 'direct', loss: 0.05, wifi: [8, 25] },
  relay: { way: 'relay', delay: 30, jitter: 10 },
  relayBad: { way: 'relay', delay: 60, jitter: 40, loss: 0.03 },
  slowComputer: { way: 'direct', busy: 90 },
  slowPhone: { way: 'direct', phoneFrames: 33 },
};
const wanted = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(CASES);
const PORT = Number(process.env.PORT ?? 5391), DEBUG = PORT + 4000; // another PORT for each run at the same time
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let net = {};
const messages = { count: 0, total: 0 };

// ---------- The server: vite, the meeting place (functions/api/link.js) and the relay (relay/worker.js) in memory ----------
const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
const cut = (from, to) => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));
const COMPUTER = `<!doctype html><body><p id="gpStatus"></p><dialog id="phone"><div class="qr"></div><p class="phoneState"><span></span></p><button class="phoneAgain"></button><button class="phoneOff"></button></dialog>
<script type="module">
import { createPhone } from '/src/phone.js';
const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180, MIN_PITCH = -89.5 * DEG;
const state = { fov: 1, heading: 0, pitch: -1 }, keys = new Set(), coach = { did() {} };
let zoomHeld = 0;
const clampFov = (f) => f, cancelZoomAnim = () => {}, jumpField = () => {}, mainAction = () => { window.fired = (window.fired ?? 0) + 1; };
addEventListener('keydown', (e) => keys.add(e.code)); addEventListener('keyup', (e) => keys.delete(e.code));
const phone = createPhone($('phone'), { declare: mainAction, pointTo() { window.aimed = (window.aimed ?? 0) + 1; } });
${cut('const PHONE_SPEED', '\n')}
${cut('const STEER_RATE', '\n')}
${cut('const deadzone', '\n')}
let gpPrevA = false, gpPrevLB = false, gpPrevRB = false;
${cut('function readInputs(dt)', '\n}\n')}
}
window.steps = []; window.busy = 0; window.phone = phone; window.sim = state;
let last = performance.now();
(function loop() {
  const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const h = state.heading, p = state.pitch = -1;
  readInputs(dt);
  // The speed of the camera, in arrow keys, at the moment of the step
  const k = state.fov * STEER_RATE * dt;
  steps.push([performance.timeOrigin + performance.now(), (state.heading - h) * Math.max(Math.cos(p), 0.25) / k, dt, phone.read()?.x ?? 0]);
  if (window.busy) { const until = performance.now() + window.busy; while (performance.now() < until); }
  requestAnimationFrame(loop);
})();
</script>`;
const links = new Map(), rooms = new Map();
const api = { name: 'phone-api', configureServer(server) { server.middlewares.use(async (req, res, next) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html'); res.end(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')); return; }
  if (url.pathname === '/computer') { res.setHeader('Content-Type', 'text/html'); res.end(COMPUTER); return; }
  if (url.pathname === '/stick') { res.setHeader('Content-Type', 'text/html'); res.end(fs.readFileSync(path.join(ROOT, 'stick.html'), 'utf8')); return; }
  if (url.pathname !== '/api/link') { next(); return; }
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  if (req.method === 'POST') {
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    if (body.offer) { const code = `c${links.size}x`; links.set(code, { offer: body.offer }); send(200, { code }); return; }
    links.get(body.code).answer = body.answer; send(200, { ok: true }); return;
  }
  const row = links.get(url.searchParams.get('code')), want = url.searchParams.get('want');
  if (!row || (want === 'offer' && row.answer)) send(404, {}); else send(200, { [want]: row[want] });
}); } };
const vite = await createServer({ root: ROOT, configFile: false, logLevel: 'error', appType: 'custom', plugins: [api, ...(wanted.includes('game') ? [(await import('./serve-world.js')).default()] : [])], cacheDir: path.join(os.tmpdir(), `phone-delay-vite-${PORT}`), server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false, ws: false } });
await vite.listen();
const wss = new WebSocketServer({ noServer: true });
vite.httpServer.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  // vite's own socket: accepted and left alone. While it waits, Chrome opens no other socket to this address
  if (url.pathname !== '/api/relay') { wss.handleUpgrade(req, socket, head, () => {}); return; }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const code = url.searchParams.get('code'), side = url.searchParams.get('side');
    if (net.off) { ws.close(); return; }
    const room = rooms.get(code) ?? {}; rooms.set(code, room); room[side] = ws;
    if (room.phone && room.computer) for (const w of [room.phone, room.computer]) w.send('{"there":1}');
    let free = 0; // the relay keeps the order, so a lost packet holds everything behind it
    ws.on('message', (data) => {
      if (side === 'phone') { messages.count++; messages.total++; }
      const at = Date.now() + (net.delay ?? 0) * 2 + Math.random() * (net.jitter ?? 0) + (Math.random() < (net.loss ?? 0) ? 200 : 0);
      free = Math.max(free, at);
      setTimeout(() => room[side === 'phone' ? 'computer' : 'phone']?.send(String(data)), free - Date.now());
    });
  });
});

// ---------- Chrome, over its own debugging protocol ----------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-delay-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=' + DEBUG, `--user-data-dir=${profile}`, '--no-first-run', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=WebRtcHideLocalIpsWithMdns', 'about:blank'], { stdio: 'ignore' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { chrome.kill(); process.exit(1); });
let version; for (let i = 0; i < 100 && !version; i++) { await sleep(200); version = await fetch(`http://127.0.0.1:${DEBUG}/json/version`).then((r) => r.json()).catch(() => null); }
const socket = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r) => { socket.onopen = r; });
let id = 0; const waiting = new Map();
socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.error('PAGE', m.params.args.map((a) => a.description ?? a.value).join(' ').slice(0, 300)); else if (m.method === 'Runtime.exceptionThrown') console.error('PAGE', JSON.stringify(m.params.exceptionDetails.exception?.description ?? '').slice(0, 300)); };
const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const n = ++id; const late = setTimeout(() => reject(new Error(`no answer: ${method} ${params.expression?.slice(0, 90) ?? ''}`)), 10000); waiting.set(n, (m) => { clearTimeout(late); return (m.error ? reject(new Error(`${method} ${m.error.message}`)) : resolve(m.result)); }); socket.send(JSON.stringify({ id: n, method, params, sessionId })); });
async function page(url, before = '') {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', newWindow: true });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const on = (m, p) => cdp(m, p, sessionId);
  await on('Runtime.enable'); await on('Page.enable');
  if (before) await on('Page.addScriptToEvaluateOnNewDocument', { source: before });
  await on('Page.navigate', { url });
  const run = async (expression) => { const r = await on('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  return { run, on, close: () => cdp('Target.closeTarget', { targetId }) };
}
const until = async (p, expression, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await p.run(expression).catch(() => false)) return true; await sleep(100); } throw new Error(`never: ${expression}\n${await p.run('document.body.innerHTML.slice(0, 300)')}`); };

const phoneSetup = (c) => `
  window.direct = 0; const opened = performance.now();
  window.sent = []; window.wall = () => performance.timeOrigin + performance.now();
  const c = ${JSON.stringify(c)};
  const note = (d) => { try { const m = JSON.parse(d); if ('x' in m) sent.push([wall(), m.x]); } catch {} };
  const ws = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { note(d); return ws.call(this, d); };
  const dc = RTCDataChannel.prototype.send; RTCDataChannel.prototype.send = function (d) {
    window.direct ||= performance.now() - opened; note(d); if (c.wifi && Math.random() < c.loss) return;
    const wait = (c.wifi?.[0] ?? 0) + Math.random() ** 3 * (c.wifi?.[1] ?? 0);
    if (wait) setTimeout(() => { if (this.readyState === 'open') dc.call(this, d); }, wait); else dc.call(this, d); };
  if (c.way === 'relay') { const set = RTCPeerConnection.prototype.setRemoteDescription; RTCPeerConnection.prototype.setRemoteDescription = function (d) { return set.call(this, { type: d.type, sdp: d.sdp.replace(/a=candidate.*\\r\\n/g, '') }); };
    const get = Object.getOwnPropertyDescriptor(RTCPeerConnection.prototype, 'localDescription').get;
    Object.defineProperty(RTCPeerConnection.prototype, 'localDescription', { get() { const d = get.call(this); return d && { type: d.type, sdp: d.sdp.replace(/a=candidate.*\\r\\n/g, '') }; } }); }
  if (c.phoneFrames) { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => setTimeout(() => raf(f), c.phoneFrames - 16); }
  // The sensor: 60 a second, not in step with the screen. The phone stands (beta 90); side is a turn to the right
  window.angle = () => 0; window.sensorOn = true;
  let n = 0; const t0 = performance.now(); setInterval(() => { while (performance.now() - t0 >= n * 16.9) { n++; if (sensorOn) sensor(angle(performance.now())); } }, 1);
  window.sensor = (side, front = 0) => { // from the two tilts to the browser's beta and gamma
    const D = Math.PI / 180, s = side * D, f = front * D;
    const u = [-Math.sin(s), Math.cos(s) * Math.cos(f), Math.cos(s) * Math.sin(f)];
    const beta = Math.asin(u[1]) / D, gamma = Math.atan2(-u[0], u[2]) / D;
    dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma, absolute: false })); };`;

async function connect(c, old = null, start = '') {
  net = c.way === 'direct' ? { ...c, off: true } : c; // direct: the relay lets nobody in, so its messages do not hide in the numbers
  const computer = old ?? await page(`http://127.0.0.1:${PORT}/computer`);
  await until(computer, "!!window.steps");
  await computer.run("delete document.querySelector('.qr').dataset.url; if (!document.getElementById('phone').open) document.getElementById('phone').showModal(); document.querySelector('.phoneAgain').click()");
  await until(computer, "!!document.querySelector('.qr').dataset.url && !document.querySelector('.qr').hidden");
  const url = await computer.run("document.querySelector('.qr').dataset.url");
  const phone = await page(url, phoneSetup(c) + start);
  await until(phone, "document.readyState === 'complete' && !!window.sensor"); await sleep(500);
  await phone.run("document.getElementById('go').click()");
  await until(computer, 'phone.on').catch(async (error) => { console.error('phone page:', await phone.run('document.body.innerText.slice(0, 200) + sent.length'), 'rooms', [...rooms.values()].map((r) => Object.keys(r))); throw error; });
  // Otherwise the numbers would be those of the relay
  if (c.way === 'direct') await until(phone, 'direct > 0', 20000);
  await sleep(c.way === 'both' ? 5000 : 500);
  if (c.busy) await computer.run(`window.busy = ${c.busy}`);
  return { computer, phone, close: async () => { await phone.close(); await computer.close(); } };
}

const at = (list, q) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const show = (list) => `${at(list, 0.5).toFixed(0)}/${at(list, 0.95).toFixed(0)}`;
const mj = '(u) => { u = Math.max(0, Math.min(1, u)); return u ** 3 * (10 - 15 * u + 6 * u * u); }';
const N = Number(process.env.TRIALS ?? 15);

async function trials(two, c) {
  const out = { send: [], way: [], step: [], first: [], half: [], most: [], stop: [], stopSent: [], hand: [], handMost: [] };
  const read = async (p, name) => p.run(`window.${name}.splice(0)`);
  for (let i = 0; i < N; i++) {
    for (const kind of ['step', 'hand']) {
      await two.phone.run('window.angle = () => 0'); await sleep(300 + Math.random() * 40);
      await read(two.phone, 'sent'); await read(two.computer, 'steps');
      // step: 20 degrees at once. hand: 25 degrees within 200 ms, as a hand moves
      const t0 = await two.phone.run(`(() => { const mj = ${mj}, t = performance.now(); window.began = 0; window.angle = (now) => { if (!window.began) window.began = wall(); return ${kind === 'step' ? '20' : '25 * mj((now - t) / 200)'}; }; return performance.timeOrigin + t; })()`);
      await sleep(550);
      const began = await two.phone.run('window.began');
      const t1 = await two.phone.run("(() => { window.began = 0; window.angle = () => { if (!window.began) window.began = wall(); return 0; }; })()") ?? null;
      await sleep(c.busy ? 600 : 400);
      const ended = await two.phone.run('window.began');
      const sent = await read(two.phone, 'sent'), steps = await read(two.computer, 'steps');
      const during = steps.filter((s) => s[0] < ended);
      const full = at(during.slice(-5).map((s) => s[1]), 0.5);
      const reach = (part) => during.find((s) => s[0] > t0 && s[1] >= part * full)?.[0];
      if (kind === 'step') {
        const s = sent.find((m) => m[0] >= began && m[1] > 0), g = steps.find((m) => m[0] >= began && m[3] > 0);
        if (!s || !g) continue;
        out.send.push(s[0] - began); out.way.push(g[0] - s[0]);
        out.first.push(g[0] - began); out.half.push(reach(0.5) - began); out.most.push(reach(0.9) - began);
        const z = steps.find((m) => m[0] >= ended && m[1] < 0.05 * full);
        if (z) out.stop.push(z[0] - ended);
        const q = sent.find((m) => m[0] >= ended && m[1] < 0.02); if (q) out.stopSent.push(q[0] - ended);
      } else { out.hand.push(reach(0.5) - t0); out.handMost.push(reach(0.9) - t0); }
    }
  }
  return out;
}

// The hand is never still: what the camera does at the middle and at a steady 12 degrees, in thousandths of the picture
async function shaking(two) {
  const result = [];
  for (const middle of [0, 12]) {
    await two.phone.run(`(() => { const t0 = performance.now(); window.angle = (now) => { const t = (now - t0) / 1000; return ${middle} + 0.25 * Math.sin(2 * Math.PI * 9 * t) + 0.15 * Math.sin(2 * Math.PI * 6 * t) + 0.4 * Math.sin(2 * Math.PI * 0.8 * t) + (Math.random() - 0.5) * 0.14; }; })()`);
    await sleep(1000); await two.computer.run('steps.splice(0)'); messages.count = 0;
    await sleep(6000);
    const v = (await two.computer.run('steps.splice(0)')).map((s) => s[1]);
    const jumps = v.slice(1).map((x, i) => Math.abs(x - v[i]));
    result.push(`${(jumps.reduce((a, b) => a + b, 0) / jumps.length * 1000).toFixed(1)}`);
  }
  result.push((messages.count / 6).toFixed(1));
  return result;
}

try {
  console.log(`${ROOT}  load ${os.loadavg()[0].toFixed(0)}  median/95% ms, ${N} times`);
  console.log('case | sensor>sent | sent>camera | first move | half speed | 90% speed | stop | hand 25deg in 200ms: half, 90% | speed jumps x1000: middle, 12deg | relay msgs/s at 12deg');
  for (const name of wanted.filter((w) => CASES[w])) {
    const c = CASES[name], two = await connect(c);
    const o = await trials(two, c);
    console.log([name, show(o.send), show(o.way), show(o.first), show(o.half), show(o.most), show(o.stop), `${show(o.hand)} ${show(o.handMost)}`, ...(await shaking(two))].join(' | '));
    console.log(`${name}: stop sent after ${show(o.stopSent)}, slowest stops ${o.stop.map(Math.round).sort((a, b) => b - a).slice(0, 5)}, direct ${Math.round(await two.phone.run('direct'))} ms, ${messages.total} by relay`);
    await two.close();
  }
  if (wanted.includes('keys')) {
    const p = await page(`http://127.0.0.1:${PORT}/computer`); await until(p, '!!window.steps');
    const measure = async (press, release) => { const first = [], stop = []; for (let i = 0; i < N * 2; i++) { await sleep(60 + Math.random() * 40); await p.run('steps.splice(0)'); const a = await p.run(press); await sleep(150); const b = await p.run(release); await sleep(100); const s = await p.run('steps.splice(0)'); first.push(s.find((m) => m[0] >= a && m[1] > 0.5)?.[0] - a); stop.push(s.find((m) => m[0] >= b && m[1] === 0)?.[0] - b); } return `first=half=90% ${show(first)} | stop ${show(stop)}`; };
    const key = (t) => `(() => { dispatchEvent(new KeyboardEvent('${t}', { code: 'ArrowRight' })); return performance.timeOrigin + performance.now(); })()`;
    console.log('arrow keys |', await measure(key('keydown'), key('keyup')));
    await p.run("window.gp = { connected: true, axes: [0, 0, 0, 0], buttons: [] }; navigator.getGamepads = () => [gp]");
    const pad = (v) => `(() => { gp.axes[0] = ${v}; return performance.timeOrigin + performance.now(); })()`;
    console.log('gamepad |', await measure(pad(0.8), pad(0)));
  }
  if (wanted.includes('game')) await (await import('./phone-game.mjs')).game({ page, until, sleep, at, show, setup: phoneSetup(CASES.direct), address: `http://127.0.0.1:${PORT}` });
  for (const [name, way] of [['check', 'directWifi'], ['checkRelay', 'relay'], ['checkPlayer', 'player']]) if (wanted.includes(name)) await (await import('./phone-check.mjs')).check({ connect, until, sleep }, CASES[way]);
} catch (error) { console.error(error); process.exitCode = 1; } finally {
  socket.close(); chrome.kill(); await vite.close(); wss.close(); await sleep(500); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit();
}
