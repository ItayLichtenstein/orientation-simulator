// The 3D world (our copy of Streets GL) as a camera source. It runs in a frame inside the camera pane, gets the camera
// every frame, and answers one question: what is under the crosshair. Served by tools/serve-world.js.

import './esri.js'; // the engine reads the photo key from this page when it starts

// On the site the folder is named after the map data in it (tools/build-site.mjs). The browser keeps the data for a day, and
// this way old data never meets a newer list of houses
export const WORLD = import.meta.env.VITE_WORLD || '/world';

const NO_PHOTO = new URLSearchParams(location.search).has('nophoto');
// texfix=0: the old texture binding, under which squares of the photo could keep a picture of another place (to compare)
const TEX_FIX = new URLSearchParams(location.search).get('texfix') === '0' ? '&texfix=0' : '';
const LEAST_WIDTH = 360; // a small window keeps enough dots to know a house
const FADE = 14; // frames
// photolater: the sharp photo waits for startPhoto() (the player starts), so a visitor who only looks costs little of
// the monthly quota. nophoto: tests, no photo at all
const address = (world) => `${WORLD}/?embed=1&roofs=1&set=${world.set}&photo=${world.photo}&photolater=1${NO_PHOTO ? '&nophoto=1' : ''}${TEX_FIX}`;
// A frame with the engine in it, and what went wrong in it (the engine starts after the page has loaded, so a failure to start is heard here)
function openFrame(container, url) {
  try { sessionStorage.removeItem('world-pixel-scale'); } catch { /* private window */ }
  const frame = document.createElement('iframe'), heard = { broken: null, noWebgl: '' };
  frame.className = 'world';
  frame.tabIndex = -1;
  frame.src = url;
  frame.addEventListener('load', () => {
    const inside = frame.contentWindow;
    if (!inside) return;
    // The engine has a fallback of its own, only down and also in the middle of a zoom. It rests while its page is hidden,
    // so it is told so: quality.js decides alone. Nothing else in the engine asks this
    Object.defineProperty(inside.document, 'hidden', { value: true, configurable: true });
    const keep = (e) => { if (!inside.droneWorld) heard.broken ??= [e.reason?.message ?? e.message, e.reason?.stack].filter(Boolean).join(' ').replace(/https?:\/\/[^\s)]*\//g, '').slice(0, 300); };
    inside.addEventListener('unhandledrejection', keep);
    inside.addEventListener('error', keep);
    inside.document.getElementById('canvas')?.addEventListener('webglcontextcreationerror', (e) => console.error('[camera] no WebGL:', heard.noWebgl = e.statusMessage));
  });
  container.append(frame);
  return { url, frame, heard };
}
// boot.js opens the world before the code of the game has arrived. The frame must stay where it is: moved, it would load again
let early = null;
export function openWorldEarly(container, world) { if (world) early = openFrame(container, address(world)); }

export function createWorld(container) {
  let frame = null;
  let loaded = null; // which data the frame holds
  const marker = document.createElement('div');
  marker.className = 'worldTarget';
  marker.hidden = true;
  const credit = document.createElement('div');
  credit.className = 'worldCredit';
  credit.textContent = '© OpenStreetMap · Esri, Maxar · Streets GL';

  const api = () => frame?.contentWindow?.droneWorld ?? null;
  let area = null;
  let areaSent = null;
  let heard = { broken: null, noWebgl: '' }; // why the engine did not start
  let target = null; // red dot after declaring: {lat, lon, h}
  let view = null; // the last one that was sent
  let photoOn = false, photoSent = null;
  let harsh = 0; // 1 = the photo of the area has a low sun and much rubble (areas.json): the thermal picture is calmer there
  let light = { scale: 1 }, sized = 1; // a lighter picture for a slow computer (quality.js)

  return {
    // world: {set, photo} from areas.json
    show(world, lat, lon) {
      harsh = world.harsh ?? 0;
      const url = address(world);
      if (loaded !== url) { frame?.remove(); this.start(url); }
      area = [lat, lon];
    },
    start(url) {
      sized = 1;
      if (early?.url !== url) { early?.frame.remove(); early = null; }
      ({ frame, heard } = early ?? openFrame(container, url));
      early = null;
      container.append(marker, credit);
      loaded = url;
      areaSent = null;
    },
    hide() {
      frame?.remove(); marker.remove(); credit.remove();
      frame = loaded = areaSent = target = null;
    },
    setTarget(t) { target = t; },
    setLight(step) { light = step; },
    // Fewer dots: the frame itself is smaller, and is stretched over the same place. The engine sees the same shape and field
    fit(width) {
      const scale = Math.max(light.scale, Math.min(1, LEAST_WIDTH / width));
      if (scale === sized) return;
      sized = scale;
      const mine = frame, inside = mine.contentWindow;
      const resize = () => {
        const small = scale < 1, { style } = mine;
        style.width = style.height = small ? `round(up, ${scale * 100}%, 1px)` : '';
        style.right = small ? 'auto' : ''; // the page is right to left, and the frame grows from its left corner
        style.transformOrigin = small ? '0 0' : '';
        style.transform = small ? `scale(${1 / scale})` : '';
      };
      // After a change of size the engine starts dark and is bright again in some 15 frames. The last picture lies over it and
      // fades away meanwhile. It can be copied only right after the engine has drawn it, in the same frame
      inside.requestAnimationFrame(() => {
        if (frame !== mine) return;
        const from = inside.document.getElementById('canvas');
        const cover = Object.assign(document.createElement('canvas'), { className: 'world', width: from.width, height: from.height });
        cover.getContext('2d').drawImage(from, 0, 0);
        mine.after(cover);
        resize();
        let left = FADE;
        const fade = () => { cover.style.opacity = left / FADE; if (left-- > 0 && frame === mine) requestAnimationFrame(fade); else cover.remove(); };
        requestAnimationFrame(fade);
      });
    },
    // Starts the engine again from nothing. The browser may take the graphics card away from it when memory runs out
    reload() {
      const url = loaded;
      loaded = null;
      frame?.remove();
      frame = null; // the old one may still report errors
      setTimeout(() => { if (!loaded) { this.start(`${url}&again=1`); loaded = url; } }, 1500); // gives the browser time to let go of the first one
    },
    // Metres above the sea. The engine can tell it before it has a picture, as soon as its code is here
    async groundHeight(lat, lon) {
      for (let i = 0; i < 400; i++) {
        const ask = frame?.contentWindow?.droneHeight;
        if (ask) return ask(lat, lon);
        await new Promise((r) => setTimeout(r, 20));
      }
      return null;
    },
    problem: () => (heard.broken && !api() ? 'crash' : api()?.getProblem() ?? null),
    why: () => [heard.noWebgl, heard.broken].filter(Boolean).join(' / '),
    photoDenied: () => api()?.isPhotoDenied() ?? false,
    photoFailing: () => api()?.isPhotoFailing() ?? false,
    device: () => api()?.getDevice() ?? '',
    setPaused(paused) { api()?.setPaused(paused); },
    // The player is about to start: from now on the sharp photo loads, in this frame and in every later one
    startPhoto() { photoOn = true; },
    // fov is for the larger side of the picture, as in Cesium
    update({ lat, lon, height, heading, pitch, fov }, look, resPx) {
      const world = api();
      if (!world) return;
      if (areaSent !== area) { world.setArea(...area); areaSent = area; }
      if (photoOn && photoSent !== frame) { world.startPhoto?.(); photoSent = frame; }
      const { clientWidth: w, clientHeight: h } = container;
      if (w) this.fit(w);
      const vertical = w > h ? 2 * Math.atan(Math.tan(fov / 2) * h / w) : fov;
      world.setView(view = { lat, lon, height, heading, pitch, fov: vertical, wide: w / h });
      world.setSensor(look.mode, { ...look.values, harsh, resolution: Math.round(resPx), ...(light.flat && { soften: 0 }) });
      const spot = target && world.project(target.lat, target.lon, target.h);
      marker.hidden = !spot;
      if (spot) { marker.style.left = `${spot[0] * 100}%`; marker.style.top = `${spot[1] * 100}%`; }
    },
    progress: () => (areaSent === area ? api()?.getProgress() ?? 0 : 0),
    started: () => !!api(),
    pick: () => api()?.pick() ?? null,
    // What stands at a place of the picture (shares of its width and height): the engine looks along the middle of the view, so
    // the view is turned to that place for this one question. Nothing is drawn in between
    pickAt(x, y) {
      const world = api();
      if (!world || !view) return null;
      const { sin, cos, tan } = Math, { heading: a, pitch: p } = view, up = (1 - 2 * y) * tan(view.fov / 2), right = (2 * x - 1) * tan(view.fov / 2) * view.wide;
      const north = cos(p) * cos(a) - right * sin(a) - up * sin(p) * cos(a), east = cos(p) * sin(a) + right * cos(a) - up * sin(p) * sin(a), high = sin(p) + up * cos(p);
      world.setView({ ...view, heading: Math.atan2(east, north), pitch: Math.atan2(high, Math.hypot(north, east)) });
      const hit = world.pick();
      world.setView(view);
      return hit;
    },
  };
}
