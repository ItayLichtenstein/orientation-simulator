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
const PLACES = [['', 'כל הרצועה'], ['עזה', "עזה וג'באליה"], ["ח'אן יונס", "ח'אן יונס"]];
const LATER_LOADING_MS = 500; // a new scenario in a loaded area is ready sooner than this, and shows nothing
const GIVE_UP_MS = 45000; // offer a way in when something never arrives

let readyOnce = false;

// The first time someone starts, and the phone is not connected yet: offer it before the clock runs. Only once
const OFFERED = 'simulator-phone-offered';
function offerPhone() {
  if (document.body.classList.contains('phoneOn') || matchMedia('(pointer: coarse)').matches) return false;
  try { if (localStorage.getItem(OFFERED)) return false; localStorage.setItem(OFFERED, '1'); } catch { return false; }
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
  const within = $('.within');
  const picker = $('.where'), pickerHome = picker.parentElement;
  const go = $('.go');
  const slow = $('.slow');

  function draw() {
    root.dataset.view = view;
    root.hidden = view === 'game';
    for (const b of picker.querySelectorAll('[data-region]')) mark(b, b.dataset.region === region.id);
    for (const z of picker.querySelectorAll('[data-zone]')) z.classList.toggle('active', z.dataset.zone === region.id);
    within.hidden = !region.within;
    for (const b of root.querySelectorAll('[data-start]')) mark(b, b.dataset.start === startMode.value);
    slow.hidden = true;
    const sensor = look.mode ? 'מצלמה תרמית' : 'מצלמת יום';
    for (const b of root.querySelectorAll('[data-level]')) mark(b, b.dataset.level === level);
    $('.levelNote').textContent = level === 'pro' ? 'מתחילים במבט קדימה ומחפשים את האזור לבד, בלי עקבה' : 'המצלמה מתחילה ליד המטרה, ויש עקבה';
    $('[data-play=daily] span').textContent = daily.label(level);
    $('.chosen').textContent = [region.within && time.value === 'before' ? `${region.name} לפני המלחמה` : region.name, sensor].join(' · ');
  }
  const mark = (button, on) => { button.classList.toggle('active', on); button.setAttribute('aria-pressed', on); };
  const restart = () => { shown = 0; since = performance.now(); };
  const save = () => localStorage.setItem(STORE, JSON.stringify({
    region: region.id, area, place: place.value, time: time.value, mode: look.mode, start: startMode.value, level,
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
      $('#startStep').textContent = loaded ? 'האזור מוכן' : engine ? `טוען את ${preset.selectedOptions[0]?.textContent ?? 'האזור'}…` : 'מפעיל את התלת־ממד…';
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
