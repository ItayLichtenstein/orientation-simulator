// Plays the practice with the phone (src/practice.js) from start to end: one page is the computer (the real site), another
// is the phone (the real stick.html with made-up sensor events). Nothing leaves this computer.
// node tools/practice-check.mjs [folder for pictures] [run ...]   needs Chrome and `ws` (WS_MODULE=folder of the package)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import serveWorld from './serve-world.js';
import appRuns from './app-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] && path.resolve(process.argv[2]);
const { WebSocketServer } = createRequire(import.meta.url)(process.env.WS_MODULE ?? 'ws');
const PORT = Number(process.env.PORT ?? 5491), DEBUG = PORT + 4000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (OUT) fs.mkdirSync(OUT, { recursive: true });

// ---------- The site, the meeting place (functions/api/link.js) and the relay (relay/worker.js) in memory ----------
const heavy = process.argv.slice(3).some((r) => ['game', 'daily', 'app'].includes(r)); // only these need the 3D engine
const links = new Map(), rooms = new Map();
const api = { name: 'phone-api', configureServer(server) { server.middlewares.use(async (req, res, next) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/stick') { req.url = '/stick.html'; next(); return; }
  if (url.pathname.startsWith('/world') && (!heavy || req.method === 'POST')) { res.statusCode = 404; res.end(); return; }
  if (!url.pathname.startsWith('/api/')) { next(); return; }
  const send = (code, body) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
  if (url.pathname !== '/api/link') { send(200, { top: [] }); return; }
  if (req.method === 'POST') {
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    if (body.offer) { const code = `c${links.size}x`; links.set(code, { offer: body.offer }); send(200, { code }); return; }
    links.get(body.code).answer = body.answer; send(200, { ok: true }); return;
  }
  const row = links.get(url.searchParams.get('code')), want = url.searchParams.get('want');
  if (!row || (want === 'offer' && row.answer)) send(404, {}); else send(200, { [want]: row[want] });
}); } };
const vite = await createServer({ root: ROOT, configFile: false, logLevel: 'error', plugins: [api, ...(heavy ? [serveWorld()] : [])], cacheDir: path.join(os.tmpdir(), `practice-vite-${PORT}`), server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false, ws: false } });
await vite.listen();
const wss = new WebSocketServer({ noServer: true });
vite.httpServer.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/api/relay') return;
  const code = url.searchParams.get('code'), side = url.searchParams.get('side');
  const room = rooms.get(code) ?? {}; rooms.set(code, room); room[side] = ws;
  if (room.phone && room.computer) for (const w of [room.phone, room.computer]) w.send('{"there":1}');
  ws.on('message', (data) => room[side === 'phone' ? 'computer' : 'phone']?.send(String(data)));
}));

// ---------- Chrome, over its own debugging protocol, without the internet (but for the map library) ----------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'practice-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, '--no-first-run', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE unpkg.com', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=WebRtcHideLocalIpsWithMdns', 'about:blank'], { stdio: 'ignore' });
const end = (code) => { chrome.kill(); process.exit(code); };
for (const signal of ['SIGTERM', 'SIGINT', 'SIGALRM']) process.on(signal, () => end(1));
process.on('unhandledRejection', (e) => { console.error(e); end(1); });
process.on('uncaughtException', (e) => { console.error(e); end(1); });
let version; for (let i = 0; i < 100 && !version; i++) { await sleep(200); version = await fetch(`http://127.0.0.1:${DEBUG}/json/version`).then((r) => r.json()).catch(() => null); }
const socket = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r) => { socket.onopen = r; });
let id = 0; const waiting = new Map(), errors = [];
socket.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.description ?? a.value).join(' ').slice(0, 400));
  else if (m.method === 'Runtime.exceptionThrown') errors.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).slice(0, 400));
};
const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => { const n = ++id; const late = setTimeout(() => reject(new Error(`no answer: ${method} ${params.expression?.slice(0, 90) ?? ''}`)), 30000); waiting.set(n, (m) => { clearTimeout(late); if (m.error) reject(new Error(`${method} ${m.error.message}`)); else resolve(m.result); }); socket.send(JSON.stringify({ id: n, method, params, sessionId })); });
async function page(url, before, width, height, scale = 2) {
  const { targetId } = await cdp('Target.createTarget', { url: 'about:blank', newWindow: true });
  const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
  const on = (m, p) => cdp(m, p, sessionId);
  await on('Runtime.enable'); await on('Page.enable');
  const size = (w, h, k = scale) => on('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: k, mobile: false });
  await size(width, height);
  await on('Page.addScriptToEvaluateOnNewDocument', { source: before });
  await on('Page.navigate', { url });
  const run = async (expression) => { const r = await on('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${expression.slice(0, 90)}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`); return r.result.value; };
  // Only the window on top, so the photo behind it is not in the picture
  const shot = async (name) => { if (!OUT) return; const clip = await run("(() => { const r = [...document.querySelectorAll('dialog:modal')].pop()?.getBoundingClientRect(); return r && { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 }; })()"); fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from((await on('Page.captureScreenshot', { format: 'png', ...(clip && { clip }) })).data, 'base64')); };
  const picture = async (name, clip) => { if (!OUT) return; const { data } = (await on('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: await run(clip) } : {}) })); fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(data, 'base64')); }; // the whole page, or a part of it
  return { run, on, size, shot, picture, close: () => cdp('Target.closeTarget', { targetId }) };
}
const until = async (p, expression, ms = 8000) => { for (let t = 0; t < ms; t += 50) { if (await p.run(expression).catch(() => false)) return true; await sleep(50); } throw new Error(`never: ${expression}`); };
let bad = 0;
const say = (ok, name, value = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, value); };

const COMPUTER = `
  window.circle = null;
  const arc = CanvasRenderingContext2D.prototype.arc;
  CanvasRenderingContext2D.prototype.arc = function (x, y, r, a, b) { if (this.canvas.className === 'world' && a === 0 && !this.getLineDash().length) window.circle = [(x - this.canvas.clientWidth / 2) / this.canvas.clientWidth, (y - this.canvas.clientHeight / 2) / this.canvas.clientWidth]; return arc.call(this, x, y, r, a, b); };`;
const phoneSide = (relayOnly) => `
  Element.prototype.setPointerCapture = () => {};
  window.angle = [0, 0];
  // Leaning back 20 degrees from standing. Turned from [right, away] to the browser's beta and gamma
  const D = Math.PI / 180;
  setInterval(() => { const s = angle[0] * D, f = (angle[1] + 20) * D; const u = [-Math.sin(s), Math.cos(s) * Math.cos(f), Math.cos(s) * Math.sin(f)];
    dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: Math.atan2(u[1], Math.hypot(u[0], u[2])) / D, gamma: Math.atan2(-u[0], u[2]) / D })); }, 16);
  window.press = (id, type) => document.getElementById(id).dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true }));
  ${relayOnly ? "window.RTCPeerConnection = class extends RTCPeerConnection { setRemoteDescription() { return super.setRemoteDescription({ type: 'offer', sdp: arguments[0].sdp.replace(/a=candidate.*\\r\\n/g, '') }); } get localDescription() { const d = super.localDescription; return d && { type: d.type, sdp: d.sdp.replace(/a=candidate.*\\r\\n/g, '') }; } };" : ''}`;
const ADDRESS = `http://127.0.0.1:${PORT}`;
const tell = (c) => c.run("document.querySelector('#practice .tell').textContent");
const part = (c) => c.run("[...document.querySelectorAll('#practice .parts li')].findIndex((l) => l.className === 'now')");
const click = (c, selector) => c.run(`document.querySelector('${selector}').click()`);

async function connect(c, { relay = false, width = 390, height = 844, picture } = {}) {
  await until(c, "!!document.querySelector('#phone .qr svg') && !document.querySelector('#phone .qr').hidden");
  const url = await c.run("document.querySelector('#phone .qr').dataset.url");
  const p = await page(url, phoneSide(relay), width, height);
  await until(p, "document.readyState === 'complete' && !!window.press"); await sleep(500);
  if (picture) { for (const w of [360, 390]) { await p.size(w, w === 360 ? 640 : 844); await sleep(150); await p.shot(`phone-${w}`); say(await p.run("document.getElementById('hello').scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth"), `phone page fits at ${w}`); } }
  await click(p, '#go');
  await until(c, "document.body.classList.contains('phoneOn')", 15000);
  return p;
}
const lean = (p, side, front) => p.run(`window.angle = [${side}, ${front}]`);
const toward = (v, dead) => (Math.abs(v) < 0.02 ? 0 : Math.sign(v) * Math.min(28, dead + Math.abs(v) * 90));
const tap = async (p, button, ms = 90) => { await p.run(`press('${button}', 'pointerdown')`); await sleep(ms); await p.run(`press('${button}', 'pointerup')`); };

// Plays like a person: reads the sentence and looks at the circle
async function play(c, p, shot = async () => {}) {
  await sleep(400); say(await part(c) === 0, 'step 1 waits for the reset'); await lean(p, 14, 0); await sleep(500); await shot('1-reset');
  await tap(p, 'center'); await until(c, "document.querySelector('#practice .parts li.now').textContent === 'כיוונים'", 3000); say(true, 'the real press of the reset goes on');
  await sleep(300); say(/ימינה/.test(await tell(c)), 'after the reset the leaning phone is the middle: the picture is still', JSON.stringify(await c.run('circle')));
  const base = 14;
  for (const [name, side, front, word] of [['right', 1, 0, 'ימינה'], ['left', -1, 0, 'שמאלה'], ['front', 0, 1, 'קדימה'], ['back', 0, -1, 'אחורה']]) {
    await until(c, `document.querySelector('#practice .tell').textContent.includes('${word}')`, 4000);
    const before = await c.run('circle');
    await lean(p, base + side * 24, front * 26); await sleep(250); await shot(`2-${name}`);
    // Toward the circle, slower when it is near, and back to the middle inside it. Too far: the other way, like a person
    let mid = before, stopped = false;
    for (let i = 0; i < 160 && !stopped; i++) {
      mid = await c.run('circle');
      if (Math.hypot(...mid) < 0.05) { if (name === 'right') await shot('2-stop'); await lean(p, base, 0); await sleep(250); stopped = /יפה/.test(await tell(c)); } else await lean(p, base + toward(mid[0], 3), toward(mid[1], 6));
      await sleep(30);
    }
    say(stopped && Math.hypot(...mid) < 0.08, `${name}: the cross went to the circle, and the middle stopped it`, JSON.stringify([before, mid].map((v) => v.map((x) => +x.toFixed(2)))));
  }
  await until(c, "document.querySelector('#practice .parts li.now').textContent === 'זום'", 5000);
  for (const button of ['in', 'out']) {
    await until(c, `document.querySelector('#practice .tell').textContent.includes('והחזיקו ${button === 'in' ? '+' : '−'}')`, 4000);
    await p.run(`press('${button}', 'pointerdown')`); await sleep(500); await shot(`3-${button}`);
let text = '';
    for (let i = 0; i < 600 && !/עזבו|מדי/.test(text = await tell(c)); i++) await sleep(15);
    await p.run(`press('${button}', 'pointerup')`); await sleep(120);
    for (let i = 0; i < 20 && !/יפה/.test(text = await tell(c)); i++) { if (/מדי/.test(text)) await tap(p, /קטן/.test(text) ? 'in' : 'out', 120); await sleep(120); } // too far: a little back
    say(/יפה/.test(text), `zoom ${button}`);
  }
  await until(c, "document.querySelector('#practice .parts li.now').textContent === 'מעקב'", 5000);
  const started = Date.now(); let taken = false;
  while (await part(c) === 3 && Date.now() - started < 40000) {
    const [x, y] = await c.run('circle');
    await lean(p, base + toward(x, 3), toward(y, 6)); await sleep(30);
    if (!taken && Date.now() - started > 7000) { taken = true; await shot('4-follow'); }
  }
  await lean(p, base, 0); say(await part(c) === 4, 'followed for ten seconds', `${((Date.now() - started) / 1000).toFixed(1)} s`);
  await sleep(300); await shot('5-declare'); await tap(p, 'fire');
  await until(c, "!document.querySelector('#practice .over').hidden", 4000); say(await c.run("document.querySelector('#practice .over h3').textContent") === 'מוכנים', 'the end'); await sleep(200); await shot('6-end');
}
const openPhone = (c) => c.run("[...document.querySelectorAll('[data-dialog=phone]')].find((b) => b.offsetParent).click()");
const fits = (c) => c.run("(() => { const d = document.querySelector('#practice'), s = d.querySelector('.practice'), r = d.getBoundingClientRect(); const b = [...d.querySelectorAll('.under button')].map((x) => Math.round(x.offsetWidth)); return r.left >= 0 && r.right <= innerWidth && s.scrollHeight <= s.clientHeight && b[0] === b[1]; })()");
const same = (c, selector) => c.run(`(() => { const b = [...document.querySelectorAll('${selector}')].map((x) => [x.offsetWidth, x.offsetHeight].join()); return b.length === 2 && b[0] === b[1] ? b[0] : ''; })()`);

const open = async (w, h) => {
  const c = await page(`${ADDRESS}/?nophoto`, COMPUTER, w, h);
  await until(c, "document.readyState === 'complete' && !!document.querySelector('#phone > .scroll')", 30000); await sleep(500);
  await openPhone(c);
  return c;
};
const closed = (c) => c.run("!document.getElementById('practice').open && !document.getElementById('phone').open");
const help = (c) => c.run("document.querySelector('#practice .help').textContent");
const RUNS = {
  // The offer before the first start. The start button waits for the 3D engine, so here it is opened as the button does
  async offer() {
    const c = await page(`${ADDRESS}/?nophoto`, COMPUTER, 1440, 900);
    await until(c, "document.readyState === 'complete' && !!document.querySelector('[data-play=game]')", 30000); 
    await until(c, "document.querySelector('[data-play=game]').disabled = false, document.querySelector('[data-play=game]').click(), document.getElementById('phoneOffer').open", 20000); say(true, 'the phone is offered before the first start'); await sleep(300); await c.shot('00-offer');
    say(!!await same(c, '#phoneOffer .actions button'), 'its two buttons are the same size');
    for (const type of ['rawKeyDown', 'keyUp']) await c.on('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(500); say(await c.run("!document.querySelector('dialog:modal') && !document.getElementById('start').hidden && !/loading|game/.test(document.getElementById('start').dataset.view ?? '')"), 'Esc: back to the start page', await c.run("document.querySelector('[data-play=game]').textContent"));
  },
  async whole() {
    const c = await open(1440, 900); await sleep(1200); await c.shot('0-dialog');
    const p = await connect(c, { picture: true });
    await sleep(300); await c.shot('0-connected');
    say(await c.run("document.activeElement.className === 'practiceNo primary'"), 'Enter goes on, without the practice');
    await sleep(1300); say(await c.run("document.getElementById('phone').open"), 'the choice waits');
    await click(c, '.practiceGo'); await sleep(300); say(await fits(c), 'fits at 1440 x 900, equal buttons');
    await p.shot('phone-game');
    for (const w of [360, 390]) for (const aim of [true, false]) {
      await p.size(w, w === 360 ? 640 : 844); await p.run(`document.getElementById('aim').hidden = ${!aim}`); await sleep(120);
      if (aim) await p.shot(`phone-training-${w}`);
      say(await p.run("(() => { const b = document.getElementById('center'), r = b.getBoundingClientRect(), t = b.lastElementChild.getBoundingClientRect(), i = b.firstElementChild.getBoundingClientRect(); return b.scrollWidth <= b.clientWidth && t.left >= r.left + 4 && i.right <= r.right - 4 && t.height <= r.height - 8; })()"), `the name of the reset fits at ${w}${aim ? ' beside the other button' : ''}`);
    }
    await play(c, p, (name) => c.shot(name));
    for (const [w, h] of [[1024, 768], [1366, 650]]) { await c.size(w, h); await sleep(300); say(await fits(c), `the end fits at ${w} x ${h}`); }
    await click(c, '#practice .first'); await sleep(300); say(await part(c) === 0, 'once more: from the start');
  },
  // Stuck: a hint after 12 seconds, that fits what happens
  async stuck() {
    const c = await open(1024, 768), p = await connect(c);
    await click(c, '.practiceGo'); await sleep(400); await c.shot('1-reset-1024');
    await sleep(12200); say(/למטה/.test(await help(c)), 'hint in step 1', await help(c));
    await click(c, '#practice .skip'); await sleep(200); say(await part(c) === 1, 'skipping a step');
    await lean(p, 14, 12); await sleep(12600); say(/לבד/.test(await tell(c)), 'moving by itself: the hint is the reset', await tell(c));
    await c.shot('7-hint-1024'); say(await fits(c), 'fits at 1024 x 768 with a hint');
    const before = await c.run('circle'); await tap(p, 'center'); await sleep(200); const a = await c.run('circle'); await sleep(400); const b = await c.run('circle');
    say(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.001, 'reset in the middle of a step stops the picture', JSON.stringify([before, a, b]));
    await click(c, '#practice .leave'); await sleep(200); say(await closed(c), 'leaving half way closes both windows');
  },
  async gone() {
    const c = await open(1440, 900); let p = await connect(c);
    await click(c, '.practiceNo'); await sleep(200); say(await c.run("!document.getElementById('phone').open && !document.getElementById('practice')"), 'going on without: the window closes');
    await openPhone(c); await sleep(300); await click(c, '.practiceGo'); await sleep(300); say(await part(c) === 0, 'practice later, from the same window');
    await p.run("dispatchEvent(new Event('pagehide'))"); await p.close(); await sleep(500);
    say(await c.run("document.querySelector('#practice .over h3').textContent") === 'הטלפון התנתק', 'the phone is gone: said on the screen'); await c.shot('8-gone');
    say(!!await same(c, '#practice .over button'), 'its two buttons are the same size');
    await click(c, '#practice .second'); await sleep(200); say(await c.run("!document.getElementById('practice').open && document.getElementById('phone').open"), 'connecting again: the phone window with a new code');
    p = await connect(c, { relay: true }); say(true, 'connected again, only through the server');
    await click(c, '.practiceGo'); await play(c, p); await click(c, '#practice .second'); await sleep(200);
    say(await closed(c), 'start: both windows closed');
  },
  game: () => real('game'),
  daily: () => real('daily'),
};
Object.assign(RUNS, appRuns({ page, until, say, click, connect, lean, tap, same, sleep, ADDRESS, COMPUTER })); // start, app: all the features together
// From the start page: the phone is offered, connected, practised with, and only then the game starts by itself
async function real(kind) {
  const c = await page(`${ADDRESS}/?nophoto`, COMPUTER, 1440, 900, 1);
  await until(c, `!!document.querySelector('[data-kind=${kind}]') && !document.querySelector('[data-play=game]')?.disabled`, 60000); await sleep(1000);
  await click(c, `[data-kind=${kind}]`); await sleep(300);
  await c.run("[...document.querySelectorAll('[data-play]')].find((b) => b.offsetParent).click()");
  await until(c, "document.getElementById('phoneOffer').open", 5000); await click(c, '#phoneOffer button[value=phone]');
  const p = await connect(c); await click(c, '.practiceGo'); await sleep(1500);
  say(await c.run("!document.getElementById('start').hidden"), `${kind}: waits behind the practice`);
  await click(c, '#practice .leave');
  await until(c, "/^\\d\\d:\\d\\d$/.test(document.getElementById('timer').textContent) && document.getElementById('start').hidden", 90000); say(true, `${kind}: starts after the practice`);
  await sleep(1500); const at = () => c.run('JSON.stringify([window.__sim.state.heading, window.__sim.state.pitch])');
  const before = JSON.parse(await at()); await lean(p, 25, 20); await sleep(800); await lean(p, 0, 0); const after = JSON.parse(await at());
  say(after[0] > before[0] && after[1] < before[1], `${kind}: right turns right, forward looks down, as in the practice`, JSON.stringify([before, after]));
  await c.run("document.getElementById('phone').showModal()"); await click(c, '.practiceGo'); await sleep(400);
  const time = () => c.run("document.getElementById('timer').textContent"); const t = await time(), h = await at(); await lean(p, 25, 0); await sleep(2200);
  say(t === await time() && h === await at(), `${kind}: practice in the middle holds the clock and the camera`, t);
  await lean(p, 0, 0); await click(c, '#practice .leave'); await sleep(1500); say(t !== await time(), `${kind}: goes on`);
}
// game, daily: the real thing with the 3D engine, a heavy job. The rest run side by side without it
const wanted = process.argv.slice(3).length ? process.argv.slice(3) : ['whole', 'stuck', 'gone', 'offer'];
await Promise.all(wanted.map((name) => RUNS[name]().catch((e) => say(false, name, e.message))));
const ours = errors.filter((e) => !/\/world\/js/.test(e)); // the engine asks for its live map server, which is not reached here
say(!ours.length, 'no console errors', [...new Set(ours)].join('\n'));
console.log(bad ? `${bad} FAILED` : 'all fine');
end(bad ? 1 : 0);
