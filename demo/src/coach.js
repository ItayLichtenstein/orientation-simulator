// The first exercise teaches by doing: each step waits until the player has done it. Shown once, and again from the help

const STORE = 'simulator-coach';
const STEPS = [
  { text: 'הזיזו את המצלמה', small: 'לחצו על החצים במקלדת, או הטו את הטלפון', done: (s) => s.moved > 0.3 },
  { text: 'עכשיו התקרבו', small: 'החזיקו W, או את + בצד', done: (s) => s.zoomed > 0.4 },
  { text: 'מצאו את הבית שבעיגול האדום', small: 'חפשו עוגן, משהו בולט שרואים גם בחוזי וגם במפה, ומשם התקדמו לבית. כשהצלב על הגג, לחצו "אני מזוהה"', done: () => false },
];

export function createCoach(box) {
  let step = -1;
  let count = { moved: 0, zoomed: 0 }; // in fields of view, and in powers of e
  const seen = () => localStorage.getItem(STORE) === '1';
  function draw() {
    box.hidden = step < 0;
    if (step < 0) return;
    const { text, small } = STEPS[step];
    box.querySelector('p').innerHTML = `${text}<small>${small}</small>`;
  }
  const stop = () => { if (step < 0) return; step = -1; localStorage.setItem(STORE, '1'); draw(); };
  box.querySelector('button').addEventListener('click', stop);
  return {
    start(force) { if (step >= 0 || (seen() && !force)) return; step = 0; count = { moved: 0, zoomed: 0 }; draw(); },
    stop,
    // Only what the player did, not the slow turn of the picture
    did(kind, amount) {
      if (step < 0) return;
      count[kind] += Math.abs(amount);
      if (STEPS[step].done(count)) { step++; draw(); }
    },
  };
}
