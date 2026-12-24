// Practice with the phone, before the game: five short steps on a plain drawing, no 3D. The camera here moves by the same
// numbers as in the game (rates, from main.js) and by the same messages of the phone, so what is learned is true there.
// It opens over the phone's window (index.html, #phone) and closes together with it
import './practice.css';
import { lean } from './tilt.js';

const DEG = Math.PI / 180;
const STUCK_S = 12, HINT_EVERY_S = 3, PRAISE_S = 0.9;
const RING = 0.08, FOLLOW_RING = 0.11, ZOOM_RING = 0.15; // sizes on the screen are in widths of the picture
const FOLLOW_S = 10, FAR = 0.75, NEAR_SIZE = 0.18;
const RESET = '"איפוס מצב סטיק"';
const PARTS = ['איפוס', 'כיוונים', 'זום', 'מעקב', 'הזדהות'];
const DIRECTIONS = {
  right: { name: 'ימינה', to: [0.36, 0], lean: [1, 0], say: 'הטו את החלק העליון ימינה, עד שהצלב בתוך העיגול.' },
  left: { name: 'שמאלה', to: [-0.36, 0], lean: [-1, 0], say: 'הטו את החלק העליון שמאלה, עד שהצלב בתוך העיגול.' },
  front: { name: 'קדימה', to: [0, 0.24], lean: [0, 1], say: 'הטו את החלק העליון קדימה, אל המסך. המצלמה תרד אל העיגול.' },
  back: { name: 'אחורה', to: [0, -0.24], lean: [0, -1], say: 'הטו את החלק העליון אחורה, אליכם. המצלמה תעלה אל העיגול.' },
};

const HTML = `
  <header><h2 id="practiceTitle">אימון קצר עם הטלפון</h2><button class="x" aria-label="סגירה"><svg class="icon"><use href="#i-close"/></svg></button></header>
  <div class="practice">
    <ol class="parts">${PARTS.map((p) => `<li>${p}</li>`).join('')}</ol>
    <div class="told"><p class="tell" role="status"></p><p class="help" role="status"></p></div>
    <div class="views">
      <div class="view"><canvas class="world" role="img" aria-label="תמונת המצלמה באימון"></canvas></div>
      <div class="side">
        <h3>הטלפון שלכם עכשיו</h3>
        <canvas class="real" role="img" aria-label="ציור של הטלפון על השולחן, זז כמו הטלפון שלכם"></canvas>
        <p>איפוס מצב סטיק: בכל רגע שהטלפון יציב ונוח</p>
      </div>
      <div class="over" hidden><h3></h3><p></p><div class="buttons"><button class="first"></button><button class="second primary"></button></div></div>
    </div>
    <div class="buttons under"><button class="leave">יציאה מהאימון</button><button class="skip"></button></div>
  </div>`;

export function createPractice(phone, phoneDialog, rates) {
  let dialog = null, $ = null, world = null, real = null;
  let last = 0;
  const cam = { x: 0, y: 0, fov: 1 }; // the middle of the picture on the ground, y down, and the width that is seen
  let target = null; // {x, y, r}: r on the ground
  let stick = { x: 0, y: 0, z: 0 }, heard = false;
  const shown = { side: 0, front: 0 }; // the drawn phone, a little softer than the messages
  let step = 0, inStep = 0, praise = 0, helpAt = 0, unrest = 0, most = 0, followed = 0, path = 0, drift = false, from = null, over = '';

  const count = (key) => phone.presses?.[key] ?? 0;
  const still = () => heard && !stick.x && !stick.y; // a phone that is silent for a moment did not stop
  const away = () => Math.hypot(target.x - cam.x, target.y - cam.y) / cam.fov;
  const past = () => { const { to } = STEPS[step].d; return (cam.x - target.x) * to[0] + (cam.y - target.y) * to[1] > 0; };
  const size = () => target.r / cam.fov;

  // ---------- The steps: say() is the sentence now, done() when to go on, help() after a while without success ----------
  const reset = `התמונה זזה לבד? החזיקו את הטלפון יציב ולחצו ${RESET}.`;
  const move = (d) => ({
    part: 1, d, moves: true,
    start() { target = { x: cam.x + d.to[0] * cam.fov, y: cam.y + d.to[1] * cam.fov, r: RING * cam.fov }; },
    say() {
      if (away() < RING) return still() ? 'יפה, עצרתם.' : 'החזירו את הטלפון אל הקו המקווקו, והתמונה תיעצר.';
      return past() ? 'עברתם את העיגול. חזרו אליו לאט, בהטיה קטנה.' : d.say;
    },
    ok: () => away() < RING && still(), hold: 0.5,
    help: () => (unrest > 5 ? reset : most < 0.15 ? 'הטו קצת יותר. התחתית נשארת על השולחן, ורק החלק העליון זז.' : 'הטיה קטנה מזיזה לאט, הטיה גדולה מזיזה מהר. החץ מראה לאן.'),
  });
  const zoom = (sign, times) => ({
    part: 2, button: sign < 0 ? 'in' : 'out',
    start() { target = { x: cam.x, y: cam.y, r: ZOOM_RING * cam.fov * times }; },
    say() {
      const s = size() / ZOOM_RING;
      if (Math.abs(s - 1) < NEAR_SIZE) return stick.z ? 'עכשיו עזבו את הכפתור.' : 'יפה.';
      if (s < 1) return sign < 0 ? 'לחצו והחזיקו + בטלפון, עד שהעיגול הצהוב ממלא את הטבעת.' : 'קטן מדי. לחצו קצת +.';
      return sign > 0 ? 'עכשיו לחצו והחזיקו −, עד שהעיגול הצהוב חוזר לגודל הטבעת.' : 'גדול מדי. לחצו קצת −.';
    },
    ok: () => Math.abs(size() / ZOOM_RING - 1) < NEAR_SIZE && !stick.z, hold: 0.4,
    help: () => 'הכפתורים + ו־− נמצאים בצד שמאל של מסך הטלפון. מחזיקים אותם לחוצים.',
  });
  const STEPS = [
    {
      part: 0, button: 'center', note: 'התנוחה שבה הטלפון נמצא עכשיו הופכת לנקודת האמצע, והמצלמה עומדת.', start() { target = null; from = count('c'); },
      say: () => `השעינו את תחתית הטלפון על השולחן בתנוחה נוחה, ולחצו בטלפון ${RESET}.`,
      ok: () => count('c') > from, hold: 0,
      help: () => `הכפתור ${RESET} נמצא למטה במסך הטלפון.`,
    },
    ...Object.values(DIRECTIONS).map(move),
    zoom(-1, 1 / 3), zoom(1, 2.1),
    {
      part: 3, moves: true,
      start() { followed = path = 0; from = { x: cam.x + 0.2 * cam.fov, y: cam.y }; target = { ...from, r: FOLLOW_RING * cam.fov }; },
      run(dt) {
        const near = away() < FOLLOW_RING;
        if (near) followed += dt;
        if (followed && away() < 0.3) path += dt; // it waits for whoever lost it
        target.x = from.x + 0.35 * Math.sin(0.25 * path) * cam.fov;
        target.y = from.y + 0.14 * Math.sin(0.5 * path) * cam.fov;
      },
      say: () => (followed && away() < FOLLOW_RING ? `יפה, המשיכו כך. עוד ${Math.max(1, Math.ceil(FOLLOW_S - followed))} שניות.` : 'הטו את הטלפון והשאירו את הצלב בתוך העיגול, עד שהטבעת הירוקה מתמלאת.'),
      ok: () => followed >= FOLLOW_S, hold: 0,
      help: () => (unrest > 8 && !followed ? reset : 'הטיות קטנות. מתקרבים לעיגול, מחזירים כמעט לאמצע, ושוב.'),
    },
    {
      part: 4, button: 'fire', start() { target = { x: cam.x, y: cam.y, r: RING * cam.fov }; from = count('d'); },
      say: () => 'הצלב על המטרה? לחצו בטלפון "אני מזוהה". זה רק אימון.',
      ok: () => count('d') > from, hold: 0,
      help: () => '"אני מזוהה" הוא הכפתור הצהוב הגדול במסך הטלפון.',
    },
  ];

  const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  let held = 0;
  function go(to) {
    step = to; inStep = praise = held = unrest = most = helpAt = 0;
    drift = false;
    text($('.help'), STEPS[to].note ?? '');
    text($('.skip'), STEPS[to].part < PARTS.length - 1 ? 'דילוג על השלב' : 'סיום');
    if (STEPS[to].part !== 2) cam.fov = 1;
    STEPS[to].start();
    [...$('.parts').children].forEach((li, i) => { li.className = i < STEPS[to].part ? 'done' : i === STEPS[to].part ? 'now' : ''; if (i === STEPS[to].part) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current'); });
  }
  function next() { if (step + 1 < STEPS.length) go(step + 1); else finish(); }
  function skip() { const part = STEPS[step].part; const to = STEPS.findIndex((s) => s.part > part); if (to < 0) finish(); else go(to); }

  // ---------- Over the picture: the end, or a phone that is gone ----------
  function cover(kind, title, note, first, second) {
    over = kind;
    $('.over').hidden = !kind;
    $('.under').classList.toggle('off', !!kind);
    if (!kind) return;
    $('.over h3').textContent = title; $('.over p').textContent = note;
    $('.first').textContent = first; $('.second').textContent = second;
    dialog.focus({ preventScroll: true });
  }
  function finish() {
    for (const li of $('.parts').children) { li.className = 'done'; li.removeAttribute('aria-current'); }
    text($('.tell'), ''); text($('.help'), '');
    cover('end', 'מוכנים', `התמונה זזה לבד? לחצו ${RESET}, גם באמצע משחק.`, 'עוד פעם', 'מתחילים');
  }
  function begin() { cover(''); Object.assign(cam, { x: 0, y: 0, fov: 1 }); go(0); }

  // ---------- Every frame ----------
  function frame(now) {
    if (!dialog.open) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!phone.on && over !== 'gone') { text($('.tell'), ''); text($('.help'), ''); cover('gone', 'הטלפון התנתק', 'סורקים קוד חדש, והאימון מתחיל מההתחלה.', 'יציאה', 'חיבור מחדש'); }
    phone.show('אני מזוהה', false);
    const message = phone.read();
    heard = !!message;
    stick = message ?? { x: 0, y: 0, z: 0 };
    const angles = stick.a ? { side: stick.a[0] * DEG, front: stick.a[1] * DEG } : lean(stick.x, stick.y);
    if (heard) for (const k of ['side', 'front']) shown[k] += (angles[k] - shown[k]) * (1 - Math.exp(-dt * 25));
    if (!over) run(dt);
    drawWorld(); drawPhone();
  }
  function run(dt) {
    const s = STEPS[step];
    if (s.moves) {
      cam.x += stick.x * rates.move * cam.fov * dt;
      cam.y += stick.y * rates.move * cam.fov * dt; // the top away from the player: the camera goes down, as in the game
      const d = away();
      if (d > FAR) { cam.x = target.x + (cam.x - target.x) * FAR / d; cam.y = target.y + (cam.y - target.y) * FAR / d; } // not lost
    }
    if (s.button === 'in' || s.button === 'out') cam.fov = Math.min(3, Math.max(0.1, cam.fov * Math.exp(stick.z * rates.zoom * dt)));
    if (praise) { praise -= dt; if (praise <= 0) next(); return; }
    s.run?.(dt);
    inStep += dt;
    unrest = still() ? 0 : heard ? unrest + dt : unrest;
    most = Math.max(most, Math.abs(stick.x), Math.abs(stick.y));
    held = s.ok() ? held + dt : 0;
    if (held > s.hold) { praise = PRAISE_S; text($('.tell'), 'יפה.'); text($('.help'), ''); return; }
    if (inStep > STUCK_S && inStep > helpAt) { helpAt = inStep + HINT_EVERY_S; const help = s.help(); drift = help === reset; text($('.help'), drift ? '' : help); }
    if (drift && still()) drift = false;
    text($('.tell'), drift ? reset : s.say()); // one thing at a time: first the phone back in the middle
  }

  // ---------- Drawing ----------
  function paper(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight, k = devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
    const c = canvas.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w, h);
    c.lineJoin = c.lineCap = 'round';
    return { c, w, h };
  }
  const AMBER = '#e8b931', WHITE = '#f3f4f6', GREEN = '#7fd48a';
  const random = (x, y, n) => { const v = Math.sin(x * 127.1 + y * 311.7 + n * 74.7) * 43758.5453; return v - Math.floor(v); };
  function drawWorld() {
    const { c, w, h } = paper(world);
    const px = w / cam.fov, X = (x) => w / 2 + (x - cam.x) * px, Y = (y) => h / 2 + (y - cam.y) * px;
    // Streets and houses, seen from above
    const cell = 0.2, half = h / w * cam.fov / 2;
    for (let i = Math.floor((cam.x - cam.fov / 2) / cell); i * cell < cam.x + cam.fov / 2; i++) {
      for (let j = Math.floor((cam.y - half) / cell); j * cell < cam.y + half; j++) {
        c.fillStyle = random(i, j, 9) < 0.14 ? '#18271d' : '#141b18';
        c.fillRect(X(i * cell + 0.012), Y(j * cell + 0.012), (cell - 0.024) * px, (cell - 0.024) * px);
        if (random(i, j, 9) < 0.14) continue; // a park
        c.strokeStyle = '#50665a'; c.lineWidth = 1.3; c.fillStyle = '#1e2924';
        for (let n = 0; n < 4; n++) {
          const a = 0.045 + 0.03 * random(i, j, n), b = 0.045 + 0.03 * random(i, j, n + 4);
          c.beginPath(); c.rect(X(i * cell + 0.022 + (n % 2) * 0.083), Y(j * cell + 0.022 + (n >> 1) * 0.083), a * px, b * px); c.fill(); c.stroke();
        }
      }
    }
    const circle = (x, y, r, a = 0, b = Math.PI * 2) => { c.beginPath(); c.arc(x, y, r, a, b); };
    const s = STEPS[step];
    if (target && over !== 'end') {
      const x = X(target.x), y = Y(target.y), r = target.r * px, near = praise || s.ok() || (s.part !== 2 && away() * w < r);
      c.lineWidth = 3; c.strokeStyle = near ? GREEN : AMBER; c.fillStyle = near ? 'rgb(127 212 138 / .2)' : 'rgb(232 185 49 / .2)';
      circle(x, y, r); c.fill(); c.stroke();
      if (s.part === 2) { c.strokeStyle = WHITE; c.setLineDash([9, 8]); circle(w / 2, h / 2, ZOOM_RING * w); c.stroke(); c.setLineDash([]); }
      if (s.part === 3) { c.strokeStyle = GREEN; c.lineWidth = 7; circle(x, y, r + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, followed / FOLLOW_S)); c.stroke(); }
      // From the cross to the circle
      const gap = Math.hypot(x - w / 2, y - h / 2);
      if (s.moves && !drift && gap > r + 60) {
        const ux = (x - w / 2) / gap, uy = (y - h / 2) / gap, a = 34, b = Math.min(gap - r - 12, a + 64);
        arrow(c, [w / 2 + ux * a, h / 2 + uy * a], [w / 2 + ux * b, h / 2 + uy * b], 4);
      }
    }
    c.strokeStyle = WHITE; c.lineWidth = 2.5; c.beginPath();
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { c.moveTo(w / 2 + x * 6, h / 2 + y * 6); c.lineTo(w / 2 + x * 24, h / 2 + y * 24); }
    c.stroke();
  }
  function arrow(c, a, b, width) {
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), k = width * 3.4;
    c.strokeStyle = AMBER; c.lineWidth = width; c.beginPath(); c.moveTo(...a); c.lineTo(...b);
    c.moveTo(b[0] - k * Math.cos(t - 0.6), b[1] - k * Math.sin(t - 0.6)); c.lineTo(...b); c.lineTo(b[0] - k * Math.cos(t + 0.6), b[1] - k * Math.sin(t + 0.6)); c.stroke();
  }

  // The real phone on the table, from behind the player's shoulder: x to the right, y away from the player, z up
  const W = 0.5, H = 1, T = 0.05, REST = 14 * DEG; // REST: a phone on a table leans back a little when it is comfortable
  const TURN = -26 * DEG, DOWN = 24 * DEG;
  function drawPhone() {
    const { c, w, h } = paper(real);
    const unit = Math.min(w / 1.6, h / 1.75), ox = w * 0.48, oy = h * 0.8;
    const see = ([x, y, z]) => {
      const a = x * Math.cos(TURN) - y * Math.sin(TURN), b = x * Math.sin(TURN) + y * Math.cos(TURN);
      const k = unit * 4 / (4 + b * Math.cos(DOWN) - z * Math.sin(DOWN));
      return [ox + a * k, oy - (z * Math.cos(DOWN) + b * Math.sin(DOWN)) * k];
    };
    const pose = (side, front) => {
      const turn = ([x, y, z]) => {
        const f = front + REST, y1 = y * Math.cos(f) + z * Math.sin(f), z1 = z * Math.cos(f) - y * Math.sin(f);
        return [x * Math.cos(side) + z1 * Math.sin(side), y1, z1 * Math.cos(side) - x * Math.sin(side)];
      };
      const low = Math.min(...[-W / 2, W / 2].flatMap((x) => [-T, 0].map((y) => turn([x, y, 0])[2])));
      return (p) => { const q = turn(p); return see([q[0], q[1], q[2] - low]); };
    };
    const shape = (points) => { c.beginPath(); points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.closePath(); };
    // The table
    shape([[-0.85, -0.55, 0], [0.8, -0.55, 0], [0.8, 0.75, 0], [-0.85, 0.75, 0]].map(see));
    c.fillStyle = '#19211c'; c.fill(); c.strokeStyle = '#3c4a3f'; c.lineWidth = 1.5; c.stroke();
    const box = (at) => {
      const p = (x, y, z) => at([x, y, z]), a = W / 2;
      return [
        [p(-a, 0, 0), p(a, 0, 0), p(a, 0, H), p(-a, 0, H)], [p(-a, 0, H), p(a, 0, H), p(a, -T, H), p(-a, -T, H)],
        [p(a, 0, 0), p(a, -T, 0), p(a, -T, H), p(a, 0, H)], [p(-a, -T, 0), p(-a, 0, 0), p(-a, 0, H), p(-a, -T, H)],
        [p(a, -T, 0), p(-a, -T, 0), p(-a, -T, H), p(a, -T, H)],
      ];
    };
    // The middle, dashed, and the way to lean
    const s = STEPS[step], middle = pose(0, 0);
    const at = pose(shown.side, shown.front);
    for (const face of box(at)) { shape(face); c.fillStyle = '#2a322d'; c.fill(); c.strokeStyle = '#a9b6ad'; c.lineWidth = 1.5; c.stroke(); }
    // Its screen, the buttons where they are on the real one (stick.html). The one to press now is lit
    const a = W / 2, on = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => at([-a + x * W, -T, z * H]));
    shape(on(0, 0, 1, 1)); c.fillStyle = '#2a322d'; c.fill(); c.strokeStyle = '#e9ebee'; c.lineWidth = 2; c.stroke();
    shape(on(0.06, 0.03, 0.94, 0.97)); c.fillStyle = '#0c100e'; c.fill();
    const button = (id, x0, z0, x1, z1) => { const lit = !over && (drift ? 'center' : s.button) === id; shape(on(x0, z0, x1, z1)); c.fillStyle = lit ? AMBER : '#3a443e'; c.fill(); };
    button('in', 0.13, 0.42, 0.45, 0.62); button('out', 0.13, 0.19, 0.45, 0.39); button('fire', 0.52, 0.19, 0.87, 0.62); button('center', 0.13, 0.07, 0.87, 0.15);
    const line = (x0, z0, x1, z1) => { c.beginPath(); c.moveTo(...at([-a + x0 * W, -T, z0])); c.lineTo(...at([-a + x1 * W, -T, z1])); };
    c.lineWidth = 2;
    c.strokeStyle = !over && s.button === 'in' ? '#15171a' : '#c5cdc8'; line(0.22, 0.52, 0.36, 0.52); c.stroke(); line(0.29, 0.485, 0.29, 0.555); c.stroke();
    c.strokeStyle = !over && s.button === 'out' ? '#15171a' : '#c5cdc8'; line(0.22, 0.29, 0.36, 0.29); c.stroke();
    c.beginPath(); for (let i = 0; i <= 24; i++) c.lineTo(...at([Math.cos(i * Math.PI / 12) * 0.075, -T, 0.79 + Math.sin(i * Math.PI / 12) * 0.075])); c.strokeStyle = '#6fe08a'; c.lineWidth = 1.5; c.stroke();
    const stop = s.d && !over && !praise && away() < RING; // now back to the middle
    if (s.part && Math.hypot(shown.side, shown.front) > 3 * DEG) { shape([[-a, 0], [a, 0], [a, H], [-a, H]].map(([x, z]) => middle([x, -T, z]))); c.setLineDash([5, 6]); c.strokeStyle = stop ? AMBER : 'rgb(243 244 246 / .55)'; c.lineWidth = stop ? 3.5 : 1.5; c.stroke(); c.setLineDash([]); }
    if (s.d && !over && !praise && !drift && !stop && !past()) {
      // Level with the table, above the middle: "forward" goes away from the player and not down with the phone
      const [dx, dy] = s.d.lean, top = [0, H * Math.sin(REST), H * Math.cos(REST) + 0.1];
      const point = (far) => see([top[0] + dx * far, top[1] + dy * far, top[2]]);
      const b = point(dy ? 0.62 : 0.42), word = dy < 0 ? point(0) : b; // the word is always above the higher end
      arrow(c, point(0.06), b, 5);
      c.fillStyle = AMBER; c.font = `600 17px 'Heebo Variable', sans-serif`; c.textAlign = 'center';
      c.fillText(s.d.name, Math.min(w - 32, Math.max(32, word[0] + dx * 10)), word[1] - 16);
    }
  }

  // ---------- The window ----------
  function build() {
    dialog = document.createElement('dialog');
    dialog.id = 'practice';
    dialog.tabIndex = -1;
    dialog.setAttribute('aria-labelledby', 'practiceTitle');
    dialog.innerHTML = HTML;
    document.body.append(dialog);
    $ = (selector) => dialog.querySelector(selector);
    world = $('.world'); real = $('.real');
    let again = false;
    $('.leave').addEventListener('click', () => dialog.close());
    $('.skip').addEventListener('click', skip);
    $('.first').addEventListener('click', () => { if (over === 'end') begin(); else dialog.close(); });
    $('.second').addEventListener('click', () => { again = over === 'gone'; dialog.close(); });
    dialog.addEventListener('close', () => {
      if (again) phoneDialog.querySelector('.phoneAgain').click(); else phoneDialog.close();
      again = false;
    });
  }
  function open() {
    if (!phone.on) return;
    if (!dialog) build();
    dialog.showModal();
    dialog.focus({ preventScroll: true });
    begin();
    last = performance.now();
    requestAnimationFrame(frame);
  }
  phoneDialog.querySelector('.practiceGo').addEventListener('click', open);
  phoneDialog.querySelector('.practiceNo').addEventListener('click', () => phoneDialog.close());

  return { get open() { return !!dialog?.open; } };
}
