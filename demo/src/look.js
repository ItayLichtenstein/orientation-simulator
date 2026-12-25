// The look of the camera picture: one set of values for day and one for thermal, with a panel of live sliders.
// DEFAULTS are our presets. Whatever is changed is kept in this browser; "copy" gives the values to put here.

const DEFAULTS = {
  day: { resolution: 1000, contrast: 1.05, brightness: -0.03, sharpen: 0.5, blur: 0.5, soften: 0.35, noise: 0.02, vignette: 0.12, saturation: 0.8, haze: 0.06 },
  thermal: {
    resolution: 1700, contrast: 1.45, brightness: 0, sharpen: 0.8, blur: 1, soften: 0.12, noise: 0.007, vignette: 0, // dark and hard, chosen 25.12.2026
    roof: 0.6, tiles: 0.76, road: 0.63, ground: 0.5, wall: 0.42, window: 0.26, tree: 0.26, water: 0.14, sky: 0.42, detail: 1, shadow: 1,
  },
};

// key: [name, min, max, step]
const PICTURE = {
  contrast: ['ניגודיות', 0.5, 3, 0.05], brightness: ['בהירות', -0.4, 0.4, 0.01], sharpen: ['חידוד קצוות', 0, 2, 0.05],
  blur: ['טשטוש', 0, 2.5, 0.05], soften: ['ריכוך קצוות בניינים', 0, 2.5, 0.05], resolution: ['פיקסלים לרוחב החיישן', 240, 1920, 40], noise: ['רעש', 0, 0.25, 0.005], vignette: ['פינות כהות', 0, 0.8, 0.02],
};
const DAY = { saturation: ['עוצמת צבע', 0, 1.5, 0.05], haze: ['אובך', 0, 0.6, 0.01] };
const heat = (name) => [name, 0, 1, 0.01];
const MATERIALS = {
  roof: heat('גגות בטון'), tiles: heat('גגות רעפים'), road: heat('כבישים'), ground: heat('קרקע'), wall: heat('קירות'), window: heat('חלונות'),
  tree: heat('עצים וצמחייה'), water: heat('מים'), sky: heat('שמיים'),
  detail: ['הבדלים בתוך חומר', 0, 2.5, 0.05], shadow: ['עוצמת צל', 0, 2.5, 0.05],
};
const STORE = 'simulator-look';

export function createLook(panel, sensorButtons, polarity) {
  let mode = 2; // 0 day, 2 white hot, 3 black hot. Always opens in thermal
  let hot = 2; // which of the two the thermal camera returns to
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* start from the presets */ }
  if (saved.thermal?.sky === 0.12) delete saved.thermal.sky; // the old preset, a black sky
  // Presets that changed. Whoever did not move that slider gets the new value
  if (saved.day?.soften === 0.7) delete saved.day.soften;
  if (saved.thermal?.soften === 0.8) delete saved.thermal.soften;
  if (saved.thermal?.window === 0.19) delete saved.thermal.window;
  for (const [key, old] of Object.entries({ resolution: 640, sharpen: 0.55, blur: 0.6, noise: 0.05, road: 0.7 })) {
    if (saved.thermal?.[key] === old) delete saved.thermal[key];
  }
  for (const [key, old] of Object.entries({ resolution: 1000, contrast: 1.6, sharpen: 0.6, blur: 0.4, noise: 0.03, vignette: 0.18 })) {
    if (saved.thermal?.[key] === old) delete saved.thermal[key]; // the thermal look until 25.12.2026
  }
  const values = { day: { ...DEFAULTS.day, ...saved.day }, thermal: { ...DEFAULTS.thermal, ...saved.thermal } };
  const hotButtons = polarity.querySelectorAll('[data-hot]');
  const kind = () => (mode ? 'thermal' : 'day');
  const mark = (button, on) => { button.classList.toggle('active', on); button.setAttribute('aria-pressed', on); };
  const save = () => localStorage.setItem(STORE, JSON.stringify(values));

  const section = (title, fields) => {
    const box = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = title;
    box.append(h);
    for (const [key, [name, min, max, step]] of Object.entries(fields)) {
      const label = document.createElement('label');
      label.className = 'slider';
      const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step });
      const out = document.createElement('output');
      input.value = out.value = values[kind()][key];
      input.addEventListener('input', () => { values[kind()][key] = Number(input.value); out.value = input.value; save(); });
      label.append(name, input, out);
      box.append(label);
    }
    return box;
  };

  function draw() {
    const body = panel.querySelector('.lookBody');
    body.replaceChildren(section('תמונה', mode ? PICTURE : { ...PICTURE, ...DAY }));
    if (mode) body.append(section('כמה חם נראה כל חומר', MATERIALS));
    panel.querySelector('.lookTitle').textContent = mode ? 'הגדרות מצלמה (תרמי)' : 'הגדרות מצלמה (יום)';
    for (const b of sensorButtons) mark(b, (b.dataset.sensor === 'thermal') === mode > 0);
    for (const b of hotButtons) mark(b, Number(b.dataset.hot) === hot);
    polarity.hidden = !mode;
  }

  panel.querySelector('.lookReset').addEventListener('click', () => { values[kind()] = { ...DEFAULTS[kind()] }; save(); draw(); });
  panel.querySelector('.lookCopy').addEventListener('click', async (e) => {
    const text = `${kind()}: ${JSON.stringify(values[kind()])}`;
    const button = e.currentTarget, old = button.textContent;
    try { await navigator.clipboard.writeText(text); button.textContent = 'הועתק'; } catch { window.prompt('העתיקו את הטקסט', text); }
    setTimeout(() => { button.textContent = old; }, 1500);
  });
  const look = {
    get mode() { return mode; },
    standard: false, // in a game everyone has the same picture
    get values() { return (look.standard ? DEFAULTS : values)[kind()]; },
    setMode(m) { mode = m; if (m) hot = m; draw(); },
  };
  for (const b of sensorButtons) b.addEventListener('click', () => look.setMode(b.dataset.sensor === 'thermal' ? hot : 0));
  for (const b of hotButtons) b.addEventListener('click', () => look.setMode(Number(b.dataset.hot)));
  draw();
  return look;
}
