// The map's zoom can follow the camera's zoom: one button on the map, under the footprint's (עקבה). Off at the start of every game.
// While it is on, every change of the camera's zoom also brings the target (its red sign) to the middle of the map. The
// player may drag the map away or zoom it by hand; it stays there until the camera's zoom changes again.
// One way only: the map's zoom never moves the camera.
// Nothing here may tell where the camera looks. The target is marked on the map anyway, so going to it tells nothing, and the width of the picture on the ground is worked out from the field of
// view and one distance that is the same for the whole game, never from the real distance to the point in the middle
const SHARE = 0.7; // the width the camera sees, as a part of the map's width. At the wide field this is about the map's first zoom
const depth = (fov) => -Math.log2(Math.tan(fov / 2)); // in zoom levels of the map: half the width = one more
const STEP = 0.01; // a smaller change is not worth moving the map

// fov(): now. target(): where its sign is on the map. metres(): the width of ground at fov = 90 degrees, divided by 2. glide: main.js, moves the map smoothly
export function createZoomLink({ map, button, fov, target, metres, glide }) {
  let on = false;
  let base = 0; // the map's zoom = base + depth(fov). A zoom by hand changes only this
  let shown = 0; // the depth the map last followed
  let centre = false; // go to the target also without a change of the camera's zoom
  let animated = false; // Leaflet's own zoom (+, -, double click) is on its way
  const clamp = (z) => Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), z));
  const goal = () => clamp(base + depth(fov()));
  const hold = (zoom) => { shown = depth(fov()); base = zoom - shown; };

  function set(value) {
    on = value;
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on);
    button.title = on ? 'זום המפה צמוד לזום המצלמה, והמטרה באמצע. לחיצה מבטלת' : 'הצמדת זום המפה לזום המצלמה, עם המטרה באמצע';
    if (!on) return;
    const metresPerPixel = 2 * metres() / (map.getSize().x * SHARE);
    base = Math.log2(40075017 * Math.cos(map.getCenter().lat * Math.PI / 180) / 256 / metresPerPixel);
    shown = Infinity; // go there now
  }
  button.addEventListener('click', (e) => {
    set(!on);
    if (e.detail) button.blur(); // after a click with the mouse, Enter ("next target") must not press it again
  });
  set(false);

  map.on('zoomanim', (e) => {
    if (!on) return;
    animated = true;
    centre ||= glide.centring(); // it goes on after this zoom
    hold((glide.goal() ?? map.getZoom()) + e.zoom - map.getZoom());
    glide.stop();
  });
  map.on('zoomend', () => {
    if (animated) animated = false;
    else if (on && !glide.busy()) hold(map.getZoom());
  });

  return {
    off: () => set(false),
    byHand: (zoom) => { if (on) hold(zoom); }, // the wheel: go on from this zoom
    newTarget: (zoom) => { if (on) { hold(zoom); centre = true; } }, // the same, with the new target in the middle
    // Every frame. Works only when the camera's zoom has changed, or for a new target
    follow() {
      if (!on || animated || (!centre && Math.abs(depth(fov()) - shown) < STEP)) return;
      shown = depth(fov());
      centre = false;
      glide.to(goal(), target()); // also at the end of the map's zoom, where only the middle may change
    },
  };
}
