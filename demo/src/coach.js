// Short instructions in pictures, one system with three parts:
// 1. The strip (#coach): what the player has not done yet on this computer. Each picture gets a check and goes once it was
//    done. Whoever never declared also sees first the house to find, and after moving and zooming the cross on its roof
// 2. The net (#coachNet): in every game, whoever has not moved the camera sees the arrows at the edges of the camera window
// 3. The card (#brief): the whole game in five pictures, from the help button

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

const PICTURES = {
  arrows: svg(84, 56, arrow(29, 1, 0) + arrow(1, 29, -90) + arrow(29, 29, 180) + arrow(57, 29, 90)),
  letters: svg(84, 56, letter(8, 1, 26, 'W') + letter(8, 29, 26, 'S')
    + '<g class="mark"><circle cx="58" cy="14" r="8"/><path d="M64 20l5 5M54.500 14h7M58 10.500v7"/><circle cx="58" cy="42" r="8"/><path d="M64 48l5 5M54.500 42h7"/></g>'),
  space: svg(84, 56, letter(2, 15, 80, 'רווח')),
  tilt: svg(84, 56, '<g class="mark"><rect class="cap" x="32" y="6" width="20" height="38" rx="4" transform="rotate(16 42 25)"/><path d="M18 14C9 22 9 34 18 42M18 42l-7-1M18 42l0-7M66 14c9 8 9 20 0 28M66 42l7-1M66 42l0-7"/></g>'),
  plusMinus: svg(84, 56, cap(12, 15, 26, '<path class="mark" d="M13 7.500v11M7.500 13h11"/>') + cap(46, 15, 26, '<path class="mark" d="M7.500 13h11"/>')),
  button: svg(84, 56, '<rect class="cap" x="27" y="2" width="30" height="52" rx="5"/><circle class="press" cx="42" cy="34" r="10"/><g class="mark"><path d="M20 28l-6-3M20 40l-6 3M64 28l6-3M64 40l6 3"/></g>'),
  target: svg(84, 56, `<path class="roof" d="M28 16h28v24H28z"/>${mark(42, 28, 1.15)}`),
  onRoof: svg(84, 56, `<g transform="translate(6 -1)">${house}${cross(36, 25.5)}</g>`),
  // The same pool in the camera (right, as in the game) and on the map, seen from another side
  anchor: svg(116, 56, '<rect class="frame" x="1" y="1" width="54" height="54" rx="5"/><rect class="frame" x="61" y="1" width="54" height="54" rx="5"/>'
    + '<path class="pool" d="M9 9h18v8h9v10H9z"/><path class="roof" d="M31 37h14v11H31z"/>' + mark(38, 42.5, 0.5)
    + '<g transform="rotate(-32 88 28)"><path class="pool" d="M71 13h18v8h9v10H71z"/><path class="roof" d="M92 36h13v10H92z"/></g>'),
};

// Label, picture, and the sentence a screen reader says
const ITEMS = {
  keys: {
    moved: ['הזזת מצלמה', 'arrows', 'החצים במקלדת מזיזים את המצלמה'],
    zoomed: ['זום', 'letters', 'W מתקרב ו־S מתרחק'],
    declared: ['אני מזוהה', 'space', 'רווח כשהצלב על הבית: אני מזוהה'],
  },
  phone: {
    moved: ['הזזת מצלמה', 'tilt', 'הטיה של הטלפון מזיזה את המצלמה'],
    zoomed: ['זום', 'plusMinus', 'פלוס ומינוס בטלפון לזום'],
    declared: ['אני מזוהה', 'button', 'הכפתור בטלפון כשהצלב על הבית: אני מזוהה'],
  },
};
const HOUSE = ['הבית במפה', 'target', 'מחפשים את הבית שמסומן באדום במפה'];
const ROOF = ['צלב על הגג', 'onRoof', 'מביאים את הצלב אל הגג שלו'];
const NET = { keys: 'מזיזים עם החצים במקלדת, או עם הטלפון', phone: 'מטים את הטלפון, והמצלמה זזה' };
const CARD = [
  ['moved', 'הזזה', 'המצלמה זזה'],
  ['zoomed', 'זום', 'קרוב ורחוק'],
  ['anchor', 'עוגן', 'משהו בולט במפה וגם במצלמה'],
  ['onRoof', 'צלב על הגג', 'של הבית שמסומן באדום'],
  ['declared', 'אני מזוהה', 'ניסיון אחד לכל בית'],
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
  const left = () => ['moved', 'zoomed', 'declared'].filter((k) => !learned[using].includes(k));
  const item = ([label, picture], kind) => `<li${kind ? ` data-kind="${kind}"` : ''} aria-hidden="true">${PICTURES[picture]}<b>${label}</b><svg class="icon done"><use href="#i-check"/></svg></li>`;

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
    card.querySelector('ol').innerHTML = CARD.map(([key, label, small]) => {
      const [, picture] = ITEMS[using][key] ?? [, key];
      const spoken = ITEMS[using][key]?.[2];
      return `<li>${PICTURES[picture]}<b>${label}</b><small>${small}</small>${spoken ? `<span class="trap">${spoken}</span>` : ''}</li>`;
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
