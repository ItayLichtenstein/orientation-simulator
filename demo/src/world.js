// The 3D world (our copy of Streets GL) as a camera source. It runs in a frame inside the camera pane, gets the camera
// every frame, and answers one question: what is under the crosshair. Served by tools/serve-world.js.

// On the site the folder is named after the map data in it (tools/build-site.mjs). The browser keeps the data for a day, and
// this way old data never meets a newer list of houses
const WORLD = import.meta.env.VITE_WORLD || '/world';

const NO_PHOTO = new URLSearchParams(location.search).has('nophoto');
// texfix=0: the old texture binding, under which squares of the photo could keep a picture of another place (to compare)
const TEX_FIX = new URLSearchParams(location.search).get('texfix') === '0' ? '&texfix=0' : '';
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
  let noWebgl = '';
  let area = null;
  let areaSent = null;
  let broken = null; // why the engine did not start
  let target = null; // red dot after declaring: {lat, lon, h}
  let photoOn = false, photoSent = null;

  return {
    // world: {set, photo} from areas.json
    show(world, lat, lon) {
      // photolater: the sharp photo waits for startPhoto() (the player starts), so a visitor who only looks costs little of
      // the monthly quota. nophoto: tests, no photo at all
      const url = `${WORLD}/?embed=1&roofs=1&set=${world.set}&photo=${world.photo}&photolater=1${NO_PHOTO ? '&nophoto=1' : ''}${TEX_FIX}`;
      if (loaded !== url) { frame?.remove(); this.start(url); }
      area = [lat, lon];
    },
    start(url) {
      broken = null;
      frame = document.createElement('iframe');
      frame.className = 'world';
      frame.tabIndex = -1;
      frame.src = url;
      // The engine starts after the page has loaded, so a failure to start is heard here
      const mine = frame;
      frame.addEventListener('load', () => {
        if (frame !== mine) return;
        const inside = frame.contentWindow;
        const keep = (e) => { if (frame === mine && !api()) broken ??= [e.reason?.message ?? e.message, e.reason?.stack].filter(Boolean).join(' ').replace(/https?:\/\/[^\s)]*\//g, '').slice(0, 300); };
        inside.addEventListener('unhandledrejection', keep);
        inside.addEventListener('error', keep);
        inside.document.getElementById('canvas')?.addEventListener('webglcontextcreationerror', (e) => console.error('[camera] no WebGL:', noWebgl = e.statusMessage));
      });
      container.append(frame, marker, credit);
      loaded = url;
      areaSent = null;
    },
    hide() {
      frame?.remove(); marker.remove(); credit.remove();
      frame = loaded = areaSent = target = null;
    },
    setTarget(t) { target = t; },
    // Starts the engine again from nothing. The browser may take the graphics card away from it when memory runs out
    reload() {
      const url = loaded;
      loaded = broken = null;
      frame?.remove();
      frame = null; // the old one may still report errors
      setTimeout(() => { if (!loaded) { this.start(`${url}&again=1`); loaded = url; } }, 1500); // gives the browser time to let go of the first one
    },
    problem: () => (broken && !api() ? 'crash' : api()?.getProblem() ?? null),
    why: () => [noWebgl, broken].filter(Boolean).join(' / '),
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
      const vertical = w > h ? 2 * Math.atan(Math.tan(fov / 2) * h / w) : fov;
      world.setView({ lat, lon, height, heading, pitch, fov: vertical });
      world.setSensor(look.mode, { ...look.values, resolution: Math.round(resPx) });
      const spot = target && world.project(target.lat, target.lon, target.h);
      marker.hidden = !spot;
      if (spot) { marker.style.left = `${spot[0] * 100}%`; marker.style.top = `${spot[1] * 100}%`; }
    },
    progress: () => (areaSent === area ? api()?.getProgress() ?? 0 : 0),
    started: () => !!api(),
    pick: () => api()?.pick() ?? null,
  };
}
