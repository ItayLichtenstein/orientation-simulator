// A slow computer gets a lighter picture by itself. Measures the time between frames while the player plays, and goes down one
// step after 6 slow seconds. Up again only after a quiet minute, and if that proves too much it stays down.
// Only the number of dots changes (and at the last step the soft edges). The clock, the zoom and the field of view do not.

export const STEPS = [
  { scale: 1 },
  { scale: 0.85 },
  { scale: 0.7 },
  { scale: 0.55, flat: true },
];
const LIGHTEST = STEPS.length - 1;
const WINDOW = 3000; // ms. Every decision is about the median of this long
const SLOW = 1000 / 28, SLOW_WINDOWS = 2;
const FAST = 1000 / 45, FAST_WINDOWS = 20;
const SETTLE = 1500; // a new house or a new size: the first frames say nothing
const OPENING = 8000; // the first house: the world around it still loads, slow on any computer
const CALM = 1000; // how long the zoom rests before the picture may change
const STORE = 'simulator-quality', TAB = 'simulator-quality-step';

export function createQuality(buttons) {
  let choice = 'auto', step = 0, shown = 0, tried = false, stay = false;
  try {
    choice = ['high', 'light'].find((c) => c === localStorage.getItem(STORE)) ?? 'auto';
    const kept = JSON.parse(sessionStorage.getItem(TAB)); // a reload does not start the slow seconds again
    if (kept) { step = Math.min(LIGHTEST, Math.max(0, kept.step | 0)); tried = !!kept.tried; stay = !!kept.stay; }
  } catch { /* start with the full picture */ }
  let times = [], total = 0, slow = 0, fast = 0, last = 0, from = 0, opened = 0, fov = 0, moved = 0, chosen = true, median = 0;

  const wanted = () => (choice === 'high' ? 0 : choice === 'light' ? LIGHTEST : step);
  const clear = () => { times = []; total = slow = 0; };
  const move = (to) => {
    if (to > step && tried) stay = true; // the step up was too much
    if (to < step) tried = true;
    step = to; fast = 0;
    try { sessionStorage.setItem(TAB, JSON.stringify({ step, tried, stay })); } catch { /* private window */ }
  };
  const judge = (ready) => {
    median = times.sort((a, b) => a - b)[times.length >> 1];
    times = []; total = 0;
    if (!ready) { slow = 0; return; }
    slow = median > SLOW ? slow + 1 : 0;
    fast = median < FAST ? fast + 1 : 0;
    if (slow >= SLOW_WINDOWS && step < LIGHTEST) move(step + 1);
    else if (fast >= FAST_WINDOWS && step > 0 && !stay) move(step - 1);
  };
  const mark = () => { for (const b of buttons) { const on = b.dataset.quality === choice; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); } };
  for (const b of buttons) b.addEventListener('click', () => {
    choice = b.dataset.quality; chosen = true; clear(); fast = 0; mark();
    try { localStorage.setItem(STORE, choice); } catch { /* private window */ }
  });
  document.addEventListener('visibilitychange', () => { last = 0; clear(); });
  mark();

  return {
    // Once a frame. playing: the clock runs. drawing: the engine draws now. loading: the next house is on its way, nobody
    // looks. ready(): the engine has its data. Returns the step to show
    frame(now, { playing, drawing, loading, turning, fov: f, ready }) {
      const passed = last ? now - last : 0;
      last = now;
      if (f !== fov || turning) { fov = f; moved = now; }
      if (playing) opened ||= now + OPENING;
      if (!playing || document.hidden) { clear(); from = now + SETTLE; }
      else if (choice === 'auto' && step === shown && now > from && now > opened && passed > 0 && passed < 1000) {
        times.push(passed); total += passed;
        if (total >= WINDOW) judge(ready());
      }
      // Never in the middle of a zoom, and not on the result of a declaration
      if (wanted() !== shown && drawing && (chosen || loading || (playing && now - moved > CALM))) {
        shown = wanted(); clear(); from = now + SETTLE;
      }
      if (drawing) chosen = false;
      return shown;
    },
    force(n) { step = n; chosen = true; }, // tests
    get state() { return { choice, step, shown, tried, stay, median, slow, fast }; }, // for tests and reports
  };
}
