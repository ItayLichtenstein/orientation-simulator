// Short instructions in pictures, one system with three parts:
// 1. The strip (#coach): what the player has not done yet on this computer. Each picture gets a check and goes once it was
//    done. Whoever never declared also sees first the house to find, and after moving and zooming the cross on its roof
// 2. The net (#coachNet): in every game, whoever has not moved the camera sees the arrows at the edges of the camera window
// 3. The card (#brief): the whole game in five pictures, from the help button. Moving the camera always shows both ways there

import './coach.css';

const STORE = 'simulator-learned'; // {keys: ['moved', ...], phone: [...]}: the phone is learned apart from the keyboard
const NET_AFTER = 8; // seconds of play without moving
const CHECK_MS = 900; // the check stays this long before its picture goes
const ENOUGH = { moved: 0.3, zoomed: 0.4 }; // in fields of view, and in powers of e

const svg = (w, h, inside) => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${inside}</svg>`;
const cap = (x, y, w, inside) => `<g transform="translate(${x} ${y})"><rect class="cap" x="1" y="1" width="${w - 2}" height="24" rx="5"/>${inside}</g>`;
const arrow = (x, y, turn) => cap(x, y, 26, `<path class="mark" transform="rotate(${turn} 13 13)" d="M13 18.5V8M8.5 12 13 7.5 17.5 12"/>`);
const letter = (x, y, w, text) => cap(x, y, w, `<text x="${w / 2}" y="18.2">${text}</text>`);
const house = '<path class="wall" d="M12 27 38 40v13L12 40zM38 40 60 24v13L38 53z"/><path class="roof" d="M12 27 34 11 60 24 38 40z"/>';
const cross = (x, y) => ['cross under', 'cross'].map((c) => `<path class="${c}" d="M${x - 13} ${y}h8M${x + 5} ${y}h8M${x} ${y - 13}v8M${x} ${y + 5}v8"/>`).join('');
// The same mark as on the map (main.js)
const mark = (x, y, k) => `<g class="red" transform="translate(${x} ${y}) scale(${k})"><circle r="15"/><circle r="6.500"/><path d="M0-22v44M-22 0h44"/></g>`;

const keys = arrow(29, 1, 0) + arrow(1, 29, -90) + arrow(29, 29, 180) + arrow(57, 29, 90);
const phone = '<g class="mark"><rect class="ghost" x="32" y="15" width="20" height="36" rx="4" transform="rotate(-15 42 50)"/><g transform="rotate(15 42 50)"><rect class="cap" x="32" y="15" width="20" height="36" rx="4"/><path d="M39.500 19.500h5"/><path d="M40 46.500h4"/></g><path d="M54.700 11A41 41 0 0 1 77.500 29.500M78.500 22l-1 7.500-6.500-3M29.300 11A41 41 0 0 0 6.500 29.500M5.500 22l1 7.500 6.500-3"/></g>';

// The anchor: one small place, drawn from above (the map) and at an angle, turned (the camera). [x, y, width, depth, height]
const STADIUM = [-36, -12, 25, 16], HOME = [40, 17, 15, 13, 9];
const HOUSES = [[8, -30, 14, 11, 8], [32, -30, 16, 11, 11], [54, -25, 11, 13, 8], [61, -4, 12, 12, 9], [12, 25, 12, 12, 8], [-14, 27, 14, 11, 9], [-40, 27, 16, 11, 8]];
const place = (seen, home) => {
  const line = (points, cls) => `<path class="${cls}" d="M${points.map((p) => seen(...p).map((v) => v.toFixed(1)).join(' ')).join('L')}Z"/>`;
  const oval = (k, z, cls) => line(Array.from({ length: 28 }, (_, i) => [STADIUM[0] + k * STADIUM[2] * Math.cos(i * Math.PI / 14), STADIUM[1] + k * STADIUM[3] * Math.sin(i * Math.PI / 14), z]), cls);
  const box = ([x, y, w, d, h], cls = '') => {
    const corners = (z) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [x + i * w / 2, y + j * d / 2, z]);
    const low = corners(0), high = corners(h);
    return [0, 1, 2, 3].map((i) => [low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]]).map((side) => line(side, `wall ${cls}`)).join('') + line(high, `roof ${cls}`);
  };
  const [ax, ay] = seen(-9, -1, 0), [bx, by] = seen(28, 13, 0), turn = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
  return HOUSES.map((h) => box(h)).join('') + oval(1, 0, 'wall') + oval(1, 7, 'roof') + oval(0.66, 3, 'grass') + oval(1.3, 3, 'ring') + box(HOME, home ? 'home' : 'found') + (home ? mark(...seen(HOME[0], HOME[1], 0), 0.75) : '')
    + `<path class="way" d="M${ax} ${ay}L${bx} ${by}"/><path class="ring" transform="translate(${bx} ${by}) rotate(${turn})" d="M-6-5 1 0-6 5"/>`;
};
const fromAbove = (x, y) => [x, y];
const fromTheSide = (x, y, z) => { const a = 0.42; return [1.06 * (x * Math.cos(a) - y * Math.sin(a)) - 2, 1.12 * ((x * Math.sin(a) + y * Math.cos(a)) * 0.68 - z * 0.8) + 5]; };
const view = (x, title, inside) => `<g transform="translate(${x} 0)"><text x="75" y="14">${title}</text><rect class="frame" x="1" y="21" width="148" height="92" rx="6"/><g transform="translate(75 67)">${inside}</g></g>`;

const PICTURES = {
  both: svg(200, 56, `${keys}<text x="102" y="33">או</text><g transform="translate(117 1)">${phone}</g>`),
  letters: svg(84, 56, letter(8, 1, 26, 'W') + letter(8, 29, 26, 'S')
    + '<g class="mark"><circle cx="58" cy="14" r="8"/><path d="M64 20l5 5M54.500 14h7M58 10.500v7"/><circle cx="58" cy="42" r="8"/><path d="M64 48l5 5M54.500 42h7"/></g>'),
  space: svg(84, 56, letter(2, 15, 80, 'רווח')),
  tilt: svg(84, 56, phone),
  plusMinus: svg(84, 56, cap(12, 15, 26, '<path class="mark" d="M13 7.500v11M7.500 13h11"/>') + cap(46, 15, 26, '<path class="mark" d="M7.500 13h11"/>')),
  button: svg(84, 56, '<rect class="cap" x="27" y="2" width="30" height="52" rx="5"/><circle class="press" cx="42" cy="34" r="10"/><g class="mark"><path d="M20 28l-6-3M20 40l-6 3M64 28l6-3M64 40l6 3"/></g>'),
  target: svg(84, 56, `<path class="roof" d="M28 16h28v24H28z"/>${mark(42, 28, 1.15)}`),
  onRoof: svg(84, 56, `<g transform="translate(6 -1)">${house}${cross(36, 25.5)}</g>`),
  // The camera on the right, as in the game
  anchor: svg(312, 114, view(0, 'במפה', place(fromAbove, true)) + view(162, 'במצלמה', place(fromTheSide))),
};

// Label, picture, and the sentence a screen reader says
const ITEMS = {
  keys: {
    moved: ['הזזת מצלמה', 'both', 'החצים במקלדת מזיזים את המצלמה, או הטיה של טלפון מחובר'],
    zoomed: ['זום', 'letters', 'W מתקרב ו־S מתרחק'],
    declared: ['לוחצים על „אני מזוהה”', 'space', 'רווח כשהצלב על הבית: אני מזוהה'],
  },
  phone: {
    moved: ['הזזת מצלמה', 'tilt', 'הטיה של הטלפון מזיזה את המצלמה'],
    zoomed: ['זום', 'plusMinus', 'פלוס ומינוס בטלפון לזום'],
    declared: ['לוחצים על „אני מזוהה”', 'button', 'הכפתור בטלפון כשהצלב על הבית: אני מזוהה'],
  },
};
const HOUSE = ['הבית במפה', 'target', 'מחפשים את הבית שמסומן באדום במפה'];
const ROOF = ['צלב על הגג', 'onRoof', 'מביאים את הצלב אל הגג שלו'];
const NET = { keys: 'מזיזים עם החצים במקלדת, או עם הטלפון', phone: 'מטים את הטלפון, והמצלמה זזה' };
const CARD = [
  ['both', 'הזזת מצלמה', 'עם החצים במקלדת, או בהטיה של טלפון שחיברתם למשחק', 'הטלפון מתחבר בחצי דקה: לוחצים על „חיבור טלפון כסטיק”'], // always both ways
  ['zoomed', 'זום', 'קרוב ורחוק'],
  ['anchor', 'עוגן', 'מוצאים משהו גדול ובולט שרואים גם במפה וגם במצלמה, ומשם מתקדמים אל הבית המסומן'],
  ['onRoof', 'צלב על הגג', 'של הבית שמסומן באדום במפה'],
  ['declared', 'לוחצים על „אני מזוהה”', 'ניסיון אחד לכל בית'],
];

const controls = () => (document.body.classList.contains('phoneOn') ? 'phone' : 'keys');
function read() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); return { keys: [...(s.keys ?? [])], phone: [...(s.phone ?? [])] }; } catch { return { keys: [], phone: [] }; }
}

export function createCoach(strip, net, card) {
  const list = strip.querySelector('ul'), said = strip.querySelector('[role=status]');
  const words = net.querySelector('p');
  let learned = read();
  let on = false; // a target is being played, and the strip was not closed
  let playing = false, moved = false, idle = 0; // moved: in this game
  let count = { moved: 0, zoomed: 0 };
  let closed = false; // by the player, until the next visit
  let using = controls(), shown = '', last = 0;

  const firstEver = () => !learned.keys.includes('declared') && !learned.phone.includes('declared');
  // Whoever declared once, by keyboard or by phone, knows it: the button is always on the screen
  const left = () => ['moved', 'zoomed', 'declared'].filter((k) => !learned[using].includes(k) && (k !== 'declared' || firstEver()));
  const item = ([label, picture], kind) => `<li${kind ? ` data-kind="${kind}"` : ''} data-picture="${picture}" aria-hidden="true">${PICTURES[picture]}<b>${label}</b><svg class="icon done"><use href="#i-check"/></svg></li>`;

  function draw() {
    const kinds = left();
    const first = firstEver(), steering = kinds.includes('moved') || kinds.includes('zoomed');
    const items = [...(first ? [[HOUSE]] : []), ...(first && !steering ? [[ROOF]] : []), ...kinds.map((k) => [ITEMS[using][k], k])];
    const html = items.map(([i, k]) => item(i, k)).join('');
    if (html !== shown) { shown = html; list.innerHTML = html; }
    show();
    const text = strip.hidden ? '' : items.map(([i]) => i[2]).join('. ');
    if (said.textContent !== text) said.textContent = text;
  }
  function show() {
    const helping = playing && !moved && idle >= NET_AFTER;
    if (net.hidden === helping) { net.hidden = !helping; words.textContent = helping ? NET[using] : ''; }
    strip.hidden = !on || !playing || closed || !shown;
    strip.classList.toggle('behind', helping); // the net says the same thing, louder
  }
  function learn(kind) {
    if (learned[using].includes(kind)) return;
    learned[using].push(kind);
    try { localStorage.setItem(STORE, JSON.stringify(learned)); } catch { /* private window */ }
    const li = list.querySelector(`[data-kind="${kind}"]`);
    if (!li || strip.hidden) { draw(); return; }
    li.classList.add('ok');
    setTimeout(draw, CHECK_MS);
  }

  strip.querySelector('button').addEventListener('click', () => { closed = true; show(); });
  // Pressing or dragging the picture does nothing in this game: whoever tries it is looking for the way to move
  strip.parentElement.addEventListener('pointerdown', (e) => {
    if (playing && !moved && !e.target.closest('button, a, dialog, #result, #zoomBar')) { idle = NET_AFTER; show(); }
  });

  function fillCard() {
    card.querySelector('ol').innerHTML = CARD.map(([key, label, small, more]) => {
      const [, picture] = ITEMS[using][key] ?? [, key];
      const spoken = ITEMS[using][key]?.[2];
      return `<li>${PICTURES[picture]}<b>${label}</b><small>${small}</small>${more ? `<small>${more}</small>` : ''}${spoken ? `<span class="trap">${spoken}</span>` : ''}</li>`;
    }).join('');
  }
  fillCard();

  return {
    // The first instructions how to move and zoom are still on the screen: the clock of a training waits for them (main.js)
    get teaching() { return on && !closed && firstEver() && left().some((k) => k !== 'declared'); },
    game() { moved = false; idle = 0; }, // a new game: the net waits again
    start(again) {
      if (again) { learned = { keys: [], phone: [] }; closed = false; moved = false; idle = 0; }
      on = true;
      count = { moved: 0, zoomed: 0 };
      draw();
    },
    declared() { learn('declared'); on = false; playing = false; show(); },
    // Only what the player did, not the slow turn of the picture
    did(kind, amount) {
      if (!playing || !amount) return;
      if (kind === 'moved' && !moved) { moved = true; show(); }
      count[kind] += Math.abs(amount);
      if (count[kind] > ENOUGH[kind]) learn(kind);
    },
    // Every frame that no window covers
    tick(now) {
      const t = performance.now(), dt = last ? Math.min(1, (t - last) / 1000) : 0; // real time, also on a slow computer; a pause adds nothing
      last = t;
      if (using !== controls()) { using = controls(); count = { moved: 0, zoomed: 0 }; fillCard(); draw(); if (!net.hidden) words.textContent = NET[using]; }
      if (now !== playing) { playing = now; draw(); }
      if (!playing || moved) return;
      const before = idle;
      idle += dt;
      if (before < NET_AFTER && idle >= NET_AFTER) show();
    },
  };
}
