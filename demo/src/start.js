// The start page. The chosen area loads behind it from the first moment, so choosing costs no waiting. If the player is
// faster than the loading, the same page becomes a loading page and opens by itself. A later wait in training (another area,
// a far target) stays in the game view: only the camera pane is covered (#areaLoading), the map and the top bar stay.

import { track } from './track.js';
import { dailyStatus } from './daily-progress.js';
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
    if (!chose) return; // Esc: back to the start page, nothing starts
    if (chose !== 'phone') { go(); return; }
    phone.addEventListener('close', go, { once: true }); // connected (it closes by itself) or given up
    document.querySelector('[data-dialog="phone"]').click();
  }, { once: true });
  offer.showModal();
}
// In two steps. openStart runs with the first code on the page (boot.js) and shows the card as it stays: what this visitor
// chose, its height and its place. createStart runs when the simulator has arrived, a second or more later, and connects
// the same card to it. Until openStart is done the card is hidden (style.css), so its raw HTML is never seen
// Names and worlds of the areas, without their houses (vite.config.js): enough to know which one opens first
const AREA_LIST = __AREA_LIST__;
let connect;
export const createStart = (simulator) => connect(simulator);
export function openStart(root, { startMode, play }) {
  let areas = AREA_LIST, preset, look, onPlay, onRetry, dailyOver; // from createStart
  const $ = (selector) => root.querySelector(selector);
  let view = play ? 'game' : 'choose'; // choose -> loading -> game, and in training game -> switching -> game
  const cover = document.getElementById('areaLoading');
  let shown = 0; // the bar never goes back while one area loads
  let since = performance.now();
  let force = false;

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* first visit */ }
  let ready = areas.map((a, i) => ({ ...a, i })).filter((a) => a.world);
  const regionOf = (i) => areas[i] && REGIONS.find((r) => areas[i].name.startsWith(r.starts) || areas[i].region === r.region);
  // Plane or drone: a hidden checkbox keeps it, and main.js draws its two buttons, here and in the settings
  const drone = document.getElementById('droneOn');
  if (typeof saved.droneOn === 'boolean') drone.checked = saved.droneOn;
  drone.addEventListener('change', () => { draw(); if (!document.body.classList.contains('game')) save(); });
  let region = REGIONS.find((r) => r.id === saved.region) ?? REGIONS.find((r) => r.id === 'tlv');
  const [place, time] = root.querySelectorAll('[data-within]');
  for (const [value, name] of PLACES) place.add(new Option(name, value));
  if (PLACES.some(([value]) => value === saved.place)) place.value = saved.place;
  if (saved.time === 'before') time.value = 'before';
  // The areas that fit the choice. With more than one they take turns, a different one on every visit
  const fitting = () => ready.filter((a) => regionOf(a.i) === region && (!region.within
    || (a.name.startsWith(place.value) && (a.world.photo === 'now') === (time.value === 'now'))));
  const next = (last) => (fitting().find((a) => a.i > last) ?? fitting()[0]).i;
  if (!REGIONS.some((r) => r.id === saved.region)) region = regionOf(saved.area) ?? region;
  let area = next(saved.area ?? -1);
  let level = saved.level === 'pro' ? 'pro' : 'regular';
  // The page always opens on competitive: on the game played last there, or on today's challenge while it is open
  const returning = Object.keys(saved).length > 0;
  let kind = saved.kind === 'daily' ? 'daily' : 'game';
  if (returning && !dailyStatus(level).done) kind = 'daily';
  let tab = kind; // game, daily or training
  root.toggleAttribute('data-returning', returning);
  if ([...startMode.options].some((o) => o.value === saved.start)) startMode.value = saved.start;
  const tabs = [...root.querySelectorAll('[role=tab]')];
  const groupOf = (t) => (t === 'training' ? 'practice' : 'compete');
  const within = $('.within');
  const picker = $('.where'), pickerHome = picker.parentElement;
  const go = $('.go');
  const slow = $('.slow'), coverSlow = cover.querySelector('.slow');

  // On a computer the card is as tall as what it shows, centred, and never scrolls. Every state (each game, both
  // levels, loading) is laid out to the same height by its contents (style.css), so nothing moves on a click; more
  // training settings open in a small window. When the card is taller than the window, it is scaled down as one
  // piece, by the tallest state, worked out only when the window changes size (and once the font has arrived)
  const card = $('.card'), shot = $('.shot');
  let laying = 0;
  function layout() {
    laying = 0;
    card.style.zoom = '';
    shot.style.height = '';
    if (innerWidth < 900 || matchMedia('(pointer: coarse)').matches) return;
    const was = { tab, level, view, hidden: root.hidden };
    const heights = { choose: 0, loading: 0 };
    for (const v of ['choose', 'loading']) for (const t of ['game', 'daily', 'training']) for (const l of ['regular', 'pro']) {
      tab = t; level = l; view = v;
      paint();
      root.hidden = false;
      heights[v] = Math.max(heights[v], card.offsetHeight);
    }
    // The loading card (a photo and tips in place of the choices) is shorter: its photo takes the difference, so the
    // card keeps its height when the game is started
    view = 'loading'; paint(); root.hidden = false;
    const photo = shot.offsetHeight;
    if (heights.loading < heights.choose) shot.style.height = `${photo + heights.choose - heights.loading}px`;
    const tallest = Math.max(heights.choose, heights.loading);
    ({ tab, level, view } = was);
    paint();
    root.hidden = was.hidden;
    const st = getComputedStyle(root);
    const room = innerHeight - parseFloat(st.paddingTop) - parseFloat(st.paddingBottom);
    if (tallest > room) card.style.zoom = String(Math.max(0.55, Math.floor((room / tallest) * 1000) / 1000));
  }
  const relayout = () => { if (!laying) laying = requestAnimationFrame(layout); };
  addEventListener('resize', relayout);
  document.fonts?.ready.then(relayout); // the card grows when the font arrives
  function draw() {
    paint();
  }
  function paint() {
    root.dataset.view = view;
    root.hidden = view === 'game' || view === 'switching';
    cover.hidden = view !== 'switching';
    cover.querySelector('.name').textContent = areas[area].name;
    for (const b of picker.querySelectorAll('[data-region]')) mark(b, b.dataset.region === region.id);
    for (const z of picker.querySelectorAll('[data-zone]')) z.classList.toggle('active', z.dataset.zone === region.id);
    within.hidden = !region.within;
    $('#setup .note').hidden = !region.within; // the city and period choice is only in Gaza
    for (const b of root.querySelectorAll('[data-start]')) mark(b, b.dataset.start === startMode.value);
    slow.hidden = coverSlow.hidden = true;
    for (const b of root.querySelectorAll('[data-level]')) mark(b, b.dataset.level === level);
    $('.levelNote').textContent = level === 'pro' ? 'מתחילים במבט קדימה (חלון טייס), בלי סימון במפה (עקבה)' : 'המצלמה באזור המטרה, והמפה מסמנת מה היא רואה (עקבה)';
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
    $('.droneNote').hidden = tab !== 'training' || !drone.checked;
    const today = dailyStatus(level);
    $('.dot').hidden = today.done;
    if (tab === 'training') $('.what p').innerHTML = MODES.training.what;
    $('.today').textContent = today.text || 'עוד לא שיחקתם היום · מתחלף בחצות';
    go.dataset.play = tab;
    go.textContent = tab === 'daily' && today.done ? MODES.daily.over : MODES[tab].go;
    root.toggleAttribute('data-over', tab === 'daily' && today.done);
  }
  const mark = (button, on) => { button.classList.toggle('active', on); button.setAttribute('aria-pressed', on); };
  const restart = () => { shown = 0; since = performance.now(); };
  const save = () => look && localStorage.setItem(STORE, JSON.stringify({
    region: region.id, area, kind, place: place.value, time: time.value, mode: look.mode, start: startMode.value, level,
    northOn: document.getElementById('northOn').checked, footprintOn: document.getElementById('footprintOn').checked,
    droneOn: drone.checked,
  }));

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

  // The first look at the card: measured with its style and its font, then shown once and for all. Safari runs this code
  // before the style file is in use (even its load event comes too early), and then the card measures far too tall
  const styled = new Promise((done) => {
    const check = () => { if (getComputedStyle(root).position === 'fixed') done(); else requestAnimationFrame(check); };
    check();
  });
  const show = () => { if (!root.hasAttribute('data-shown')) { layout(); root.setAttribute('data-shown', ''); } };
  if (!play) { // with ?play there is no start page
    for (const b of root.querySelectorAll('[data-sensor]')) mark(b, b.dataset.sensor === 'thermal'); // always opens in thermal
    draw();
    // A font that is late or missing does not hold the card longer than the simulator itself
    styled.then(() => document.fonts?.load('16px "Heebo Variable"', 'א5')).catch(() => {}).then(show);
  }

  connect = (simulator) => {
    ({ areas, preset, look, onPlay, onRetry, dailyOver } = simulator);
    ready = areas.map((a, i) => ({ ...a, i })).filter((a) => a.world);
    area = next(saved.area ?? -1); // again: the city or the year may have been changed meanwhile
    // Loads the area now, behind this page. False = it is the one already loaded
    function load(i) {
      if (area === i) { draw(); return false; }
      picker.closest('#areaPick')?.close(); // in training one choice is enough; on the start page the window stays
      area = i;
      if (view === 'game') view = 'switching'; // at once: the old picture is gone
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
      other.addEventListener('change', () => { if (document.body.classList.contains('game')) return; box.checked = other.checked; save(); }); // a game has its own values, not to be remembered
    }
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
    for (const button of root.querySelectorAll('[data-play]')) {
      button.disabled = false;
      button.addEventListener('click', () => {
        save();
        if (button.dataset.play === 'daily' && dailyOver(level)) return; // it shows the table instead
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
    for (const b of [$('.force'), cover.querySelector('.force')]) b.addEventListener('click', () => { force = true; });
    // Not a page reload: that would end the training and open the start page
    cover.querySelector('.retry').addEventListener('click', () => { restart(); draw(); onRetry(); });
    $('.retry').addEventListener('click', () => location.reload());
    draw();
    styled.then(show);

    return {
      get choosing() { return view === 'choose'; },
      get open() { return view !== 'game'; },
      get switching() { return view === 'switching'; },
      get area() { return area; },
      get region() { return region.id; },
      get level() { return level; },
      regionOf: (i) => regionOf(i)?.id,
      // The outline map, for a change of area in the middle of training. It goes back when the player comes home
      lend(slot) { slot.append(picker); },
      // Called every frame until the clock starts. True = the picture is ready and the player is in
      update({ loaded, progress, engine, inPlace }, now) {
        shown = Math.max(shown, loaded ? 1 : engine ? 0.1 + 0.88 * progress : 0.05);
        const percent = Math.round(shown * 100);
        for (const part of [root, cover]) {
          part.querySelector('.fill').style.transform = `scaleX(${shown})`;
          part.querySelector('.percent').textContent = loaded ? '' : `${percent}%`;
          part.querySelector('.loading').setAttribute('aria-valuenow', percent);
        }
        root.toggleAttribute('data-ready', loaded);
        $('#startStep').textContent = loaded ? 'המפה מוכנה' : 'טוען מפה…';
        if (view === 'choose') return false;
        if (loaded && !readyOnce) { readyOnce = true; track('ready', { seconds: Math.round(performance.now() / 100) / 10, area }); }
        if (loaded || force) {
          view = 'game';
          force = false;
          draw();
          return true;
        }
        if (view === 'game' && now - since > LATER_LOADING_MS) { view = inPlace ? 'switching' : 'loading'; since = now; draw(); }
        if (view !== 'game' && now - since > GIVE_UP_MS && slow.hidden) { slow.hidden = coverSlow.hidden = false; track('slow', { area }); }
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
  };
  return { areas, area };
}
