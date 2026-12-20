// The start page. The chosen area loads behind it from the first moment, so choosing costs no waiting. If the player is
// faster than the loading, the same page becomes a loading page and opens by itself. It also covers a later area change.

import { track } from './track.js';
const STORE = 'simulator-start';
// What the player chooses from, and where its name stands on the outline map (index.html, 290x300)
const REGIONS = [
  { id: 'beirut', name: 'ביירות', starts: 'ביירות', x: 191, y: 27 },
  { id: 'south', name: 'דרום לבנון', starts: 'דרום לבנון', x: 163, y: 85 },
  { id: 'tlv', name: 'תל אביב', starts: 'תל אביב', x: 133, y: 190 },
  { id: 'gaza', name: 'עזה', region: 'עזה', within: true, x: 93, y: 253 },
];
// The modes: competitive (game, daily) and not (training). What its one primary button says, and for training what it is
const MODES = {
  game: { go: 'התחל משחק' },
  daily: { go: 'לאתגר של היום', over: 'לטבלה של היום' },
  training: { what: 'מתאמנים בלי הגבלה, ואפשר להחליף אזור ומצלמה גם באמצע.', go: 'התחל אימון' },
};
const PLACES = [['', 'כל הרצועה'], ['עזה', "עזה וג'באליה"], ["ח'אן יונס", "ח'אן יונס"]];
const LATER_LOADING_MS = 500; // a new scenario in a loaded area is ready sooner than this, and shows nothing
const GIVE_UP_MS = 45000; // offer a way in when something never arrives

let readyOnce = false;

// The first start since the browser opened the site, when the phone is not connected: offer it before the clock runs
const OFFERED = 'simulator-phone-offered';
function offerPhone() {
  if (document.body.classList.contains('phoneOn') || matchMedia('(pointer: coarse)').matches) return false;
  try { if (sessionStorage.getItem(OFFERED)) return false; sessionStorage.setItem(OFFERED, '1'); } catch { return false; }
  return true;
}
function askPhone(go) {
  const offer = document.getElementById('phoneOffer');
  const phone = document.getElementById('phone');
  let chose = '';
  for (const b of offer.querySelectorAll('button[value]')) b.onclick = () => { chose = b.value; offer.close(); };
  offer.addEventListener('close', () => {
    track('phoneOffer', { chose: chose || 'closed' });
    if (chose !== 'phone') { go(); return; }
    phone.addEventListener('close', go, { once: true }); // connected (it closes by itself) or given up
    document.querySelector('[data-dialog="phone"]').click();
  }, { once: true });
  offer.showModal();
}
export function createStart(root, { areas, preset, startMode, look, play, onPlay, daily }) {
  const $ = (selector) => root.querySelector(selector);
  let view = play ? 'game' : 'choose'; // choose -> loading -> game
  let shown = 0; // the bar never goes back while one area loads
  let since = performance.now();
  let force = false;

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* first visit */ }
  const ready = areas.map((a, i) => ({ ...a, i })).filter((a) => a.world);
  const regionOf = (i) => areas[i] && REGIONS.find((r) => areas[i].name.startsWith(r.starts) || areas[i].region === r.region);
  let region = REGIONS.find((r) => r.id === saved.region) ?? regionOf(saved.area) ?? REGIONS.find((r) => r.id === 'tlv');
  const [place, time] = root.querySelectorAll('[data-within]');
  for (const [value, name] of PLACES) place.add(new Option(name, value));
  if (PLACES.some(([value]) => value === saved.place)) place.value = saved.place;
  if (saved.time === 'before') time.value = 'before';
  // The areas that fit the choice. With more than one they take turns, a different one on every visit
  const fitting = () => ready.filter((a) => regionOf(a.i) === region && (!region.within
    || (a.name.startsWith(place.value) && (a.world.photo === 'now') === (time.value === 'now'))));
  const next = (last) => (fitting().find((a) => a.i > last) ?? fitting()[0]).i;
  let area = next(saved.area ?? -1);
  let level = saved.level === 'pro' ? 'pro' : 'regular';
  // The page always opens on competitive: on the game played last there, or on today's challenge while it is open
  const returning = Object.keys(saved).length > 0;
  let kind = saved.kind === 'daily' ? 'daily' : 'game';
  if (returning && !daily.status(level).done) kind = 'daily';
  let tab = kind; // game, daily or training
  root.toggleAttribute('data-returning', returning);
  const tabs = [...root.querySelectorAll('[role=tab]')];
  const groupOf = (t) => (t === 'training' ? 'practice' : 'compete');
  const within = $('.within');
  const picker = $('.where'), pickerHome = picker.parentElement;
  const go = $('.go');
  const slow = $('.slow');

  // On a computer the start page never scrolls: when the card is taller than the window (a short window, or a choice
  // that adds rows), the whole card is scaled down to fit instead. The CSS has already tightened what it can by height
  const card = $('.card');
  let fitFrame = 0;
  function fitCard() {
    fitFrame = 0;
    if (root.hidden || innerWidth < 900) { card.style.zoom = ''; return; }
    card.style.zoom = '';
    const st = getComputedStyle(root), cs = getComputedStyle(card);
    const room = root.clientHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom) - parseFloat(cs.marginTop) - parseFloat(cs.marginBottom);
    const need = card.offsetHeight;
    if (need > room) card.style.zoom = String(Math.max(0.55, Math.floor((room / need) * 1000) / 1000));
  }
  const refit = () => { if (!fitFrame) fitFrame = requestAnimationFrame(fitCard); };
  addEventListener('resize', refit);
  new MutationObserver(refit).observe(card, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open', 'class', 'aria-selected'], characterData: true });
  new MutationObserver(refit).observe(root, { attributes: true, attributeFilter: ['data-view', 'data-tab', 'data-ready', 'data-over', 'hidden', 'data-returning'] });
  card.addEventListener('toggle', refit, true);
  document.fonts?.ready.then(refit); // the card grows when the font arrives
  function draw() {
    refit();
    root.dataset.view = view;
    root.hidden = view === 'game';
    for (const b of picker.querySelectorAll('[data-region]')) mark(b, b.dataset.region === region.id);
    for (const z of picker.querySelectorAll('[data-zone]')) z.classList.toggle('active', z.dataset.zone === region.id);
    within.hidden = !region.within;
    $('#setup .note').hidden = !region.within; // the city and period choice is only in Gaza
    for (const b of root.querySelectorAll('[data-start]')) mark(b, b.dataset.start === startMode.value);
    slow.hidden = true;
    for (const b of root.querySelectorAll('[data-level]')) mark(b, b.dataset.level === level);
    $('.levelNote').textContent = level === 'pro' ? 'מתחילים בחלון טייס, בלי עקבה, ומוצאים את האזור לבד' : 'המצלמה מתחילה באזור המטרה ויש עקבה';
    $('.chosen').textContent = region.within && time.value === 'before' ? `${region.name} לפני המלחמה` : region.name;
    // The tab, the game inside it, and only their rows
    root.dataset.tab = tab;
    for (const t of tabs) {
      const on = t.dataset.group === groupOf(tab);
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
    }
    for (const b of root.querySelectorAll('[data-kind]')) mark(b, b.dataset.kind === tab);
    $('[role=tabpanel]').setAttribute('aria-labelledby', `tab-${groupOf(tab)}`);
    for (const part of root.querySelectorAll('[data-for]')) part.hidden = !part.dataset.for.split(' ').includes(tab);
    const today = daily.status(level);
    $('.dot').hidden = today.done;
    if (tab === 'training') $('.what').innerHTML = MODES.training.what;
    const status = $('.status');
    status.textContent = tab === 'daily' ? today.text : '';
    status.hidden = !status.textContent;
    go.dataset.play = tab;
    go.textContent = tab === 'daily' && today.done ? MODES.daily.over : MODES[tab].go;
    root.toggleAttribute('data-over', tab === 'daily' && today.done);
    smooth();
  }
  // One height for the card whatever the tab, the tallest of the three (more training settings closed), so switching
  // tabs moves nothing; the contents sit at the top. Measured by showing each tab's rows in turn, within one frame
  // The card takes the height of what it shows. When that changes (another tab, another game), it grows or shrinks
  // smoothly instead of jumping
  let shownHeight = 0;
  function smooth() {
    const card = $('.card'), before = shownHeight, after = card.offsetHeight;
    shownHeight = view === 'choose' && !root.hidden ? after : 0;
    if (!before || !shownHeight || before === after || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    card.animate([{ height: `${before}px`, overflow: 'hidden' }, { height: `${after}px`, overflow: 'hidden' }], { duration: 180, easing: 'ease-out' }).finished.then(refit, () => {});
  }
  const mark = (button, on) => { button.classList.toggle('active', on); button.setAttribute('aria-pressed', on); };
  const restart = () => { shown = 0; since = performance.now(); };
  const save = () => localStorage.setItem(STORE, JSON.stringify({
    region: region.id, area, kind, place: place.value, time: time.value, mode: look.mode, start: startMode.value, level,
    northOn: document.getElementById('northOn').checked, footprintOn: document.getElementById('footprintOn').checked,
  }));

  // Loads the area now, behind this page. False = it is the one already loaded
  function load(i) {
    if (area === i) { draw(); return false; }
    picker.closest('#areaPick')?.close(); // in training one choice is enough; on the start page the window stays
    area = i;
    restart();
    draw();
    save();
    preset.value = String(area);
    preset.dispatchEvent(new Event('change'));
    return true;
  }
  for (const r of REGIONS) {
    const button = document.createElement('button');
    button.textContent = r.name;
    button.dataset.region = r.id;
    button.style.right = `${(1 - r.x / 290) * 100}%`;
    button.style.top = `${(r.y / 300) * 100}%`;
    const zone = $(`[data-zone=${r.id}]`);
    for (const part of [button, zone]) {
      part.addEventListener('click', () => {
        if (region === r) return;
        region = r;
        load(next(-1));
      });
      part.addEventListener('pointerenter', () => zone.classList.add('near'));
      part.addEventListener('pointerleave', () => zone.classList.remove('near'));
    }
    $('.areas').append(button);
  }
  for (const select of [place, time]) select.addEventListener('change', () => load(fitting().some((a) => a.i === area) ? area : next(-1)));
  // Switches that are also in the settings: the same state, shown twice
  for (const box of root.querySelectorAll('[data-same]')) {
    const other = document.getElementById(box.dataset.same);
    if (typeof saved[other.id] === 'boolean') other.checked = saved[other.id];
    box.checked = other.checked;
    box.addEventListener('change', () => { if (other.checked !== box.checked) other.click(); });
    other.addEventListener('change', () => { box.checked = other.checked; save(); });
  }
  if ([...startMode.options].some((o) => o.value === saved.start)) startMode.value = saved.start;
  look.setMode(saved.mode === 3 ? 3 : 2); // always opens in thermal; black hot stays for whoever chose it
  for (const b of root.querySelectorAll('[data-sensor]')) b.addEventListener('click', draw);
  for (const b of root.querySelectorAll('[data-start]')) {
    b.addEventListener('click', () => {
      if (startMode.value === b.dataset.start) return;
      startMode.value = b.dataset.start;
      draw();
      preset.dispatchEvent(new Event('change'));
    });
  }
  for (const b of root.querySelectorAll('[data-level]')) b.addEventListener('click', () => { level = b.dataset.level; save(); draw(); });
  // Tabs only change what is shown: the area that loads behind the page stays (the challenge loads its own on play)
  const choose = (t) => { tab = t.dataset.group === 'practice' ? 'training' : kind; draw(); };
  for (const b of root.querySelectorAll('[data-kind]')) b.addEventListener('click', () => { kind = tab = b.dataset.kind; save(); draw(); });
  for (const t of tabs) {
    t.addEventListener('click', () => choose(t));
    t.addEventListener('keydown', (e) => { // arrows move between tabs, right to left like the page
      const step = { ArrowLeft: 1, ArrowRight: -1, Home: -9, End: 9 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = tabs[Math.max(0, Math.min(tabs.length - 1, tabs.indexOf(t) + step))];
      next.focus();
      choose(next);
    });
  }
  for (const button of root.querySelectorAll('[data-play]')) {
    button.disabled = false;
    button.addEventListener('click', () => {
      save();
      if (button.dataset.play === 'daily' && daily.over(level)) return; // it shows the table instead
      const go = () => {
        view = 'loading';
        since = performance.now();
        draw();
        onPlay(button.dataset.play);
      };
      if (offerPhone()) askPhone(go); else go();
    });
  }
  $('.done').addEventListener('click', () => $('#setup').close());
  $('.force').addEventListener('click', () => { force = true; });
  $('.retry').addEventListener('click', () => location.reload());
  draw();

  return {
    get choosing() { return view === 'choose'; },
    get open() { return view !== 'game'; },
    get area() { return area; },
    get region() { return region.id; },
    get level() { return level; },
    regionOf: (i) => regionOf(i)?.id,
    // The outline map, for a change of area in the middle of training. It goes back when the player comes home
    lend(slot) { slot.append(picker); },
    // Called every frame until the clock starts. True = the picture is ready and the player is in
    update({ loaded, progress, engine }, now) {
      shown = Math.max(shown, loaded ? 1 : engine ? 0.1 + 0.88 * progress : 0.05);
      const percent = Math.round(shown * 100);
      $('.fill').style.transform = `scaleX(${shown})`;
      $('.percent').textContent = loaded ? '' : `${percent}%`;
      root.toggleAttribute('data-ready', loaded);
      $('.loading').setAttribute('aria-valuenow', percent);
      $('#startStep').textContent = loaded ? 'המפה מוכנה' : 'טוען מפה…';
      if (view === 'choose') return false;
      if (loaded && !readyOnce) { readyOnce = true; track('ready', { seconds: Math.round(performance.now() / 100) / 10, area }); }
      if (loaded || force) {
        view = 'game';
        force = false;
        draw();
        return true;
      }
      if (view === 'game' && now - since > LATER_LOADING_MS) { view = 'loading'; since = now; draw(); }
      if (view === 'loading' && now - since > GIVE_UP_MS && slow.hidden) { slow.hidden = false; track('slow', { area }); }
      return false;
    },
    // A new scenario begins: the waiting starts over
    restart,
    // Back to the choices. True = another area began to load
    goHome() {
      pickerHome.append(picker);
      view = 'choose';
      draw();
      root.scrollTop = 0;
      go.focus({ preventScroll: true });
      return load(next(area));
    },
  };
}
