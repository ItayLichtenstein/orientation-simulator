// סימולטור הזדהות – דמו
// חצי אחד: מפה דו־ממדית (Leaflet) עם המטרה. חצי שני: "חוזי" תלת־ממדי (CesiumJS) מכלי טיס רחוק.
import './libraries.js';
import { Earth } from './earth.js';
import { houseAt, inBuilding } from './houses.js';
import AREAS from './areas.json'; // buildings per area: footprint polygon + roof target point (Microsoft Building Footprints, ODbL); rebuilt by tools/build_areas.py
import { createEffectStage } from './effects.js';
import { showBuildings3D } from './buildings3d.js';
import { createWorld } from './world.js';
import { createLook } from './look.js';
import { createQuality, STEPS } from './quality.js';
import { createStart } from './start.js';
import { createRound, sendToFriends } from './round.js';
import { points, totalOf } from './points.js';
import { createCoach } from './coach.js';
import { createPhone } from './phone.js';
import { createPractice } from './practice.js';
import { isCovered, onOpen } from './dialogs.js';
import { dailyArea, dailyFlights, dailyTargets, randomFrom } from './daily.js';
import { progress, today } from './daily-progress.js';
import { showScores } from './scores.js';
import { setReportDetails } from './report.js';
import { setupWrongHouse } from './wrong-house.js';
import { track } from './track.js';
import { saveResult, serverNow } from './account.js';
import { createZoomLink } from './zoom-link.js';
import { esriPhoto, esriKeyed, useEsriKey, onEsriKey } from './esri.js';

let Cesium = Earth; // the real one only when another camera source is chosen (startCesium)
const L = window.L;
const $ = (id) => document.getElementById(id);
const DEG = Math.PI / 180;

// ---------- מפתחות (מגיעים מהקובץ demo/.env, Vite מכניס אותם בזמן הרצה) ----------
const GOOGLE_KEY = (import.meta.env.VITE_GOOGLE_MAPS_KEY || '').trim();
const ION_TOKEN = (import.meta.env.VITE_CESIUM_ION_TOKEN || '').trim();

// ---------- מקורות לחוזי ----------
const CAM_SOURCES = [
  { id: 'world', name: 'תלת־ממד שלנו', ok: true },
  { id: 'esri', name: 'Esri תצ"א על פני שטח', ok: true },
  { id: 'google3d', name: 'Google תלת־ממד פוטוריאליסטי', ok: !!(GOOGLE_KEY || ION_TOKEN), need: 'מפתח Google' },
  { id: 'bing', name: 'Bing תצ"א (דרך ion, אם עדיין זמין)', ok: !!ION_TOKEN, need: 'טוקן Cesium ion' },
  { id: 'esri3d', name: 'Esri + בניינים בתלת־ממד (בלי מפתח)', ok: true },
  { id: 'osmb', name: 'Cesium ion – תצ"א עולמית + OSM Buildings', ok: !!ION_TOKEN, need: 'טוקן Cesium ion' },
];

// ---------- מקורות למפה ----------
const WAYBACK = (release) =>
  `https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/${release}/{z}/{y}/{x}`;
// The photo of the area: 'now', or the archive number for an area from before the war, so that the map shows that time too
const areaPhoto = () => AREAS[state.areaIdx ?? lastArea]?.world?.photo ?? 'now';
const MAP_SOURCES = [
  // The player sees one map: the photo that fits the area. The others are for tests (?dev)
  { id: 'area', name: 'מתאים לאזור', url: () => (areaPhoto() === 'now' ? esriPhoto() : WAYBACK(areaPhoto())), maxNative: 18, attr: 'Esri, Maxar, Earthstar Geographics' },
  { id: 'wb2024', name: 'לוויין, 2024', url: () => WAYBACK(16453), maxNative: 18, attr: 'Esri World Imagery Wayback' },
  { id: 'google2d', name: 'Google לוויין 2D', google: true, ok: !!GOOGLE_KEY, need: 'מפתח Google' },
];

// ---------- מצב ----------
const WIDE_RES_FACTOR = 0.45; // at the widest field the picture has this fraction of the sensor's pixels
const fx = { mode: 2, contrast: 1.4, noise: 0.06, blur: 0.75 };
const state = {
  target: null, // {name, lat, lon}
  targetH: 0, // גובה הקרקע במטרה (מטרים)
  platform: null, // Cartesian3 – מיקום הכלי
  platformLL: null, // {lat, lon, h}
  heading: 0, northErr: 0, footprintErr: { angle: 0, metres: 0 }, orbit: null, areaIdx: 0, slew: null, zoomAnim: null, pitch: -20 * DEG, fov: 20 * DEG,
  startTime: 0, stopped: false,
  taught: 0, // ms that the clock of a training round waited for the first instructions
  camSource: 'world', tileset: null,
  picking: false,
  game: null, // a game: five targets, points, fixed settings (setGame). Otherwise training
};

const look = createLook($('look'), document.querySelectorAll('[data-sensor]'), $('polarity'));
const quality = createQuality(document.querySelectorAll('[data-quality]'));
const qs = new URLSearchParams(location.search);
const start = createStart({ areas: AREAS, preset: $('preset'), look, onRetry: () => { if (inWorld()) world.reload(); else newScenario(); }, onPlay: (mode) => { if (!history.state?.game) history.pushState({ game: true }, ''); world.startPhoto(); setGame(mode === 'training' ? null : mode); }, dailyOver: showToday });
const OFFLINE = 'אין חיבור לאינטרנט. מה שכבר נטען ממשיך לעבוד';
const setStatus = (msg) => { $('status').textContent = msg || (navigator.onLine ? '' : OFFLINE); };
const coach = createCoach($('coach'), $('coachNet'), $('brief'));
const round = createRound($('result'), { label: $('roundNow'), game: () => state.game, next: () => nextExercise(), again: () => newScenario(), home: () => goHome() });
// A hand on a start button: the sharp photo starts loading, a moment before the click
for (const b of document.querySelectorAll('[data-play]')) for (const type of ['pointerenter', 'focus']) b.addEventListener(type, () => world.startPhoto(), { once: true });
const phone = createPhone($('phone'), { declare: () => mainAction(), pointTo: () => { if (!start.open && !isCovered()) pointTo(); } });

// ============================== CESIUM ==============================
// Cesium draws only the sources that are not our own world. It takes a second share of the graphics card, so it starts
// only when one of them is chosen, and is not even downloaded before (it was a fifth of the first visit). For our own world
// earth.js does the same mathematics, and the engine tells the height of the ground
let viewer = null, scene = null, camera = null;
async function startCesium() {
  if (viewer) return;
  await globalThis.loadCesium();
  if (viewer) return;
  Cesium = window.Cesium;
  if (ION_TOKEN) Cesium.Ion.defaultAccessToken = ION_TOKEN;
  if (GOOGLE_KEY) Cesium.GoogleMaps.defaultApiKey = GOOGLE_KEY;
  viewer = new Cesium.Viewer('cesium', {
    baseLayer: false,
    baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
    navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false,
    infoBox: false, selectionIndicator: false,
  });
  scene = viewer.scene;
  camera = viewer.camera;
  scene.screenSpaceCameraController.enableInputs = false; // אנחנו שולטים במצלמה בעצמנו
  scene.globe.depthTestAgainstTerrain = true;
  scene.globe.maximumScreenSpaceError = 1.5; // תמונה חדה יותר
  scene.fog.enabled = true; // אובך בטווח
  viewer.resolutionScale = Math.min(window.devicePixelRatio || 1, 1.5);

  const effect = createEffectStage(Cesium, fx);
  scene.postProcessStages.add(effect);
  scene.preRender.addEventListener(step);
}

// Our own 3D world; Cesium stops drawing while it is shown
const world = createWorld($('cesium'));
const inWorld = () => state.camSource === 'world';

// ---------- פני שטח (גבהים) ----------
let terrainPromise = null;
function getTerrain() {
  if (!terrainPromise) {
    terrainPromise = (async () => {
      try {
        if (ION_TOKEN) try { return await Cesium.createWorldTerrainAsync(); } catch { /* an old key: go on without it */ }
        // בלי מפתח: מודל הגבהים הציבורי של Esri
        return await Cesium.ArcGISTiledElevationTerrainProvider.fromUrl(
          'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer');
      } catch (e) {
        console.warn('terrain failed', e);
        if (!inWorld()) setStatus('לא הצלחתי לטעון מודל גבהים – השטח יהיה שטוח');
        terrainPromise = null; // the next exercise asks again
        return new Cesium.EllipsoidTerrainProvider();
      }
    })();
  }
  return terrainPromise;
}

const HEIGHT_WAIT_MS = 8000;
let lastHeight = 0; // of the previous target: a better guess than sea level when the server does not answer
async function groundHeight(lat, lon) {
  const ask = async () => {
    if (inWorld()) return world.groundHeight(lat, lon);
    const c = [Cesium.Cartographic.fromDegrees(lon, lat)];
    const tp = await getTerrain();
    try {
      await Cesium.sampleTerrainMostDetailed(tp, c);
    } catch {
      try { await Cesium.sampleTerrain(tp, 12, c); } catch { /* שטוח */ }
    }
    return c[0].height;
  };
  const height = await Promise.race([ask().catch(() => null), new Promise((r) => setTimeout(r, HEIGHT_WAIT_MS))]);
  if (height) lastHeight = height;
  return height || lastHeight;
}

// ---------- החלפת מקור החוזי ----------
async function applyCamSource(id) {
  state.camSource = id;
  setStatus('טוען מקור…');
  if (state.tileset) { scene.primitives.remove(state.tileset); state.tileset = null; }
  if (id !== 'esri3d') dropBuildings3D();
  if (id !== 'world') try { await startCesium(); } catch (e) {
    console.error(e);
    setStatus('לא הצלחתי לטעון את המקור. בדקו את החיבור לאינטרנט');
    $('camSource').value = state.camSource = 'world';
    return;
  }
  if (state.camSource !== id) return; // another one was chosen meanwhile
  viewer?.imageryLayers.removeAll();
  if (viewer) viewer.useDefaultRenderLoop = id !== 'world';
  if (id === 'world') { setStatus(''); return; } // shown by newScenario, when the target is known
  world.hide();
  try {
    if (id === 'google3d') {
      scene.globe.show = false;
      const tileset = await Cesium.createGooglePhotorealistic3DTileset(undefined, { showCreditsOnScreen: true });
      if (state.camSource !== id) return;
      state.tileset = scene.primitives.add(tileset);
      tileset.tileFailed.addEventListener((e) => setStatus('שגיאה בטעינת אריחי Google: ' + (e.message || '')));
    } else {
      scene.globe.show = true;
      viewer.terrainProvider = await getTerrain();
      if (id === 'bing') {
        // Bing via ion: Cesium promised it only until Sept 2026, so it may no longer respond
        viewer.imageryLayers.add(Cesium.ImageryLayer.fromProviderAsync(Cesium.IonImageryProvider.fromAssetId(2)));
      } else if (id === 'osmb') {
        viewer.imageryLayers.add(Cesium.ImageryLayer.fromWorldImagery()); // ion's default world imagery
        const tileset = await Cesium.createOsmBuildingsAsync();
        if (state.camSource !== id) return;
        state.tileset = scene.primitives.add(tileset);
      } else {
        viewer.imageryLayers.add(new Cesium.ImageryLayer(new Cesium.UrlTemplateImageryProvider({
          url: esriPhoto(),
          maximumLevel: 19,
          credit: 'Esri, Maxar, Earthstar Geographics',
        })));
      }
    }
    setStatus('');
    if (id === 'esri3d') ensureBuildings3D();
  } catch (e) {
    console.error(e);
    const msg = 'לא הצלחתי לטעון את המקור (' + (e.message || e) + '). חוזר ל-Esri. בדקו את המפתח ב-.env';
    if (id !== 'esri') {
      $('camSource').value = 'esri';
      await applyCamSource('esri');
    }
    setStatus(msg);
  }
}

// ---------- 3D buildings (Microsoft footprints) for the 'esri3d' camera source ----------
const B3D_RADIUS_M = 1100; // the per-area files cover this radius around the area centre
let b3d = null; // { idx, handle | null, loading: Promise }
function dropBuildings3D() {
  if (b3d?.handle) b3d.handle.destroy();
  b3d = null;
}
function areaForTarget() {
  if (state.areaIdx !== null && state.areaIdx !== undefined) return state.areaIdx;
  const t = state.target;
  let best = null;
  AREAS.forEach((a, i) => {
    const d = Math.hypot((a.lat - t.lat) * 111320, (a.lon - t.lon) * 111320 * Math.cos(t.lat * DEG));
    if (d < B3D_RADIUS_M && (!best || d < best.d)) best = { i, d };
  });
  return best ? best.i : null;
}
async function ensureBuildings3D() {
  if (state.camSource !== 'esri3d' || !state.target) return;
  const idx = areaForTarget();
  if (b3d && b3d.idx === idx) return;
  dropBuildings3D();
  if (idx === null || AREAS[idx].b3d === undefined) { setStatus('אין נתוני בניינים לאזור הזה – רק תצ"א'); return; }
  const mine = (b3d = { idx, handle: null });
  const a = AREAS[idx];
  try {
    const handle = await showBuildings3D(Cesium, viewer, {
      url: `${import.meta.env.BASE_URL}buildings/${a.b3d}.json`, lat0: a.lat, lon0: a.lon, radiusM: B3D_RADIUS_M,
      terrain: await getTerrain(), onStatus: setStatus,
    });
    if (b3d !== mine) { handle.destroy(); return; } // source or area changed meanwhile
    mine.handle = handle;
  } catch (e) {
    console.error(e);
    setStatus('לא הצלחתי לטעון בניינים בתלת־ממד: ' + (e.message || e));
  }
}

// ---------- גאומטריה ----------
// נקודה במרחק ובכיוון מסוימים מנקודה אחרת (קירוב שטוח – מספיק לכמה ק"מ)
function offsetLL(lat, lon, bearingRad, meters) {
  const north = meters * Math.cos(bearingRad);
  const east = meters * Math.sin(bearingRad);
  return { lat: lat + north / 111320, lon: lon + east / (111320 * Math.cos(lat * DEG)) };
}

// כיוון (heading) וזווית (pitch) מנקודה לנקודה, במערכת מזרח־צפון־למעלה של נקודת המוצא
function headingPitch(from, to) {
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(from);
  const inv = Cesium.Matrix4.inverseTransformation(enu, new Cesium.Matrix4());
  const v = Cesium.Matrix4.multiplyByPoint(inv, to, new Cesium.Cartesian3());
  return { heading: Math.atan2(v.x, v.y), pitch: Math.atan2(v.z, Math.hypot(v.x, v.y)) };
}

function surfaceDistance(a, b) {
  const g = new Cesium.EllipsoidGeodesic(a, b);
  return g.surfaceDistance;
}

// ---------- The daily challenge (daily.js) ----------
// After today's try there is only the table. False = there is still something to play
function showToday(level) {
  const day = today();
  const { results, done } = progress(day, level);
  if (!done) return false;
  const dialog = $('todayTable'), total = totalOf(results);
  dialog.querySelector('.todayMine').textContent = `עשיתם היום ${total.toLocaleString()} נקודות. האתגר הבא נפתח בחצות.`;
  dialog.querySelector('.todaySend').onclick = () => sendToFriends(total, { mode: 'daily', level });
  // With the results: if the connection was down at the end of the try, they arrive now. A second time changes nothing
  showScores(dialog.querySelector('.scores'), { results, region: start.regionOf(dailyArea(day)), mode: 'daily', level, day });
  dialog.showModal();
  return true;
}

// ---------- Target: a random building in the chosen area; the point is deep inside its roof ----------
function pickRandomTarget() {
  const area = AREAS[state.areaIdx];
  const b = state.game?.targets?.[round.count] ?? area.buildings[Math.floor(Math.random() * area.buildings.length)];
  state.target = targetOf(b, area.name);
}

// also: more outlines of the same building, when the data has it in pieces (tools/join_houses.py)
function targetOf(b, name) { return { name, lat: b.t[0], lon: b.t[1], poly: b.poly, also: b.also, h: b.h, mark: b.mark }; }
const surfaceKm = (a, b) => Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * DEG)) * 111.32;

// Building whose roof is at a point of the map's photo (for a target picked by clicking the map), or null
function buildingAt(lat, lon) {
  const here = AREAS[state.areaIdx ?? lastArea];
  for (const a of [here, ...AREAS]) { // the same place may be in two areas, of two periods: only houses of this one
    if (a.world?.photo !== here.world?.photo) continue;
    if (Math.abs(a.lat - lat) > 0.02 || Math.abs(a.lon - lon) > 0.02) continue;
    for (const b of a.buildings) if (inBuilding(lat - (b.mark ? b.mark[0] - b.t[0] : 0), lon - (b.mark ? b.mark[1] - b.t[1] : 0), b.poly, 0)) return b;
  }
  return null;
}

// ---------- תרחיש ----------
let targetEntity = null;
// Orbit direction from settings: +1 = clockwise (bearing grows), -1 = counter-clockwise
// Drone mode (training only): the aircraft stays where the round started
const hovering = () => $('droneOn').checked;
const orbitDirSign = (random = Math.random) => ({ cw: 1, ccw: -1 }[$('orbitDir').value] ?? (random() < 0.5 ? 1 : -1));
const MAP_START_ZOOM = 15; // about a 300 m scale bar
const ORBIT_CENTER_MAX_M = 300; // orbit centre: random point within this distance of the target
const showAltitude = (agl) => { $('altNow').textContent = `גובה ${(Math.round((agl + state.targetH) / FT / 100) * 100).toLocaleString()} רגל`; };
let scenario = 0;
async function newScenario() {
  const mine = ++scenario; // two quick clicks: only the last one counts
  // The challenge of the day draws the same numbers for everyone
  const random = state.game?.mode === 'daily' ? randomFrom(`${state.game.day}/${state.game.level}/${round.count}`) : Math.random;
  state.footprintErr = { angle: random() * 2 * Math.PI, metres: 15 + random() * 20 }; // like a real one: near, not exact
  state.taught = 0;
  state.startTime = null; // the clock waits for this one, also when the one before is on the screen
  state.preparing = true;
  const t = state.target;
  // זווית השפלה = הזווית מתחת לאופק (90° = ישר למטה). המרחק נגזר ממנה ומהגובה
  // Areas we have not prepared yet are shown with the plain aerial photo
  // A target picked on the map stays in the world of the area it was picked in: Gaza has two, before the war and 2025
  const ownWorld = (AREAS[state.areaIdx] ?? [AREAS[lastArea], ...AREAS].find((a) => a?.world && surfaceKm(a, t) < 3))?.world;
  const source = $('camSource').value === 'world' && !ownWorld ? 'esri' : $('camSource').value;
  if (source !== state.camSource) await applyCamSource(source);
  if (mine !== scenario) return;
  if (inWorld()) { world.show(ownWorld, t.lat, t.lon); world.setTarget(null); }
  setStatus('מחשב מיקום…');
  map.setView([t.lat, t.lon], MAP_START_ZOOM); // move the map right away, before the height lookup
  ensureBuildings3D(); // no-op unless the camera source is 'esri3d'
  const targetH = await groundHeight(t.lat, t.lon);
  if (mine !== scenario) return;
  state.targetH = targetH;
  // Altitude is given in feet above sea level; keep at least MIN_AGL_M above the target
  const flight = state.game?.flights?.[round.count]; // only in the challenge of the day
  const agl = Math.max((flight?.height ?? Number($('alt').value)) * FT - state.targetH, MIN_AGL_M);
  showAltitude(agl);
  const distM = Number($('orbitR').value); // orbit radius, metres (the yellow circle)
  state.agl = agl;
  showVals();

  // The aircraft loiters around a random point up to ORBIT_CENTER_MAX_M from the target (not the target itself)
  const cAng = random() * 2 * Math.PI, cR = flight?.aside || ORBIT_CENTER_MAX_M * Math.sqrt(random()); // uniform in the disc
  const center = offsetLL(t.lat, t.lon, cAng, cR);
  const bearing = random() * 2 * Math.PI; // where on the circle the aircraft starts
  const p = offsetLL(center.lat, center.lon, bearing, distM);
  const ph = state.targetH + agl;
  state.platformLL = { ...p, h: ph };
  state.platform = Cesium.Cartesian3.fromDegrees(p.lon, p.lat, ph);
  // Orbit (loiter) around the centre point, random direction
  state.orbit = { center, angle: bearing, radius: distM, dir: orbitDirSign(random) };

  // Start aimed about 1 km away from the target, but only where the camera may look
  // (depression >= MIN_DEPRESSION + 1). Pick the reachable ground point closest to 1 km from the target.
  const reach = agl / Math.tan((flight?.aside ? ASIDE_DEPRESSION : MIN_DEPRESSION + 1) * DEG); // max horizontal look distance
  const want = START_OFFSET_M * (0.8 + random() * 0.4);
  const px = cR * Math.sin(cAng) + distM * Math.sin(bearing), py = cR * Math.cos(cAng) + distM * Math.cos(bearing); // platform, metres east/north of target
  let best = null;
  for (let i = 0; i < 300; i++) {
    const a = random() * 2 * Math.PI, r = reach * Math.sqrt(random());
    const x = px + r * Math.sin(a), y = py + r * Math.cos(a);
    const err = Math.abs(Math.hypot(x, y) - want);
    if (!best || err < best.err) best = { x, y, err };
  }
  const off = offsetLL(t.lat, t.lon, Math.atan2(best.x, best.y), Math.hypot(best.x, best.y));
  const aim = Cesium.Cartesian3.fromDegrees(off.lon, off.lat, state.targetH);
  const hp = headingPitch(state.platform, aim);
  state.heading = hp.heading;
  state.pitch = hp.pitch;
  state.fov = START_FOV;
  if ($('startMode').value === 'pilot') {
    // "Pilot window": looking at the horizon along the flight direction (tangent to the orbit). At the horizon
    // the sensor turns with the aircraft, so it keeps looking forward until the trainee moves it.
    state.heading = state.orbit.angle + state.orbit.dir * Math.PI / 2;
    state.pitch = 0;
  }
  state.slew = null;

  state.pointOff = { angle: random() * 2 * Math.PI, metres: 120 + random() * 200 };
  state.northErr = (random() < 0.5 ? -1 : 1) * random() * 5; // north arrow error, 0-5 degrees
  state.preparing = false; // השעון מתחיל רק כשהתמונה נטענה ונכנסנו מעמוד הפתיחה
  start.restart();
  state.stopped = false;
  round.hide();
  $('areaName').textContent = AREAS[state.areaIdx]?.name ?? 'מטרה שבחרתם';
  $('actions').hidden = false;
  if (targetEntity) { viewer.entities.remove(targetEntity); targetEntity = null; }
  updateMap();
  if ($('status').textContent === 'מחשב מיקום…') setStatus('');
}

// ---------- Point to: slew the sensor to the general area of the target (not exactly on it) ----------
function pointTo() {
  if (!state.platform || state.game) return; // help for training only
  const t = state.target;
  const off = offsetLL(t.lat, t.lon, state.pointOff.angle, state.pointOff.metres);
  const hp = headingPitch(state.platform, Cesium.Cartesian3.fromDegrees(off.lon, off.lat, state.targetH));
  let dh = hp.heading - state.heading;
  dh = Math.atan2(Math.sin(dh), Math.cos(dh)); // shortest way round
  state.slew = { t0: performance.now(), h0: state.heading, dh, p0: state.pitch, p1: hp.pitch, f0: state.fov, f1: state.fov }; // keep the current zoom
  state.zoomAnim = null;
}

// ---------- הכרזה ----------
// In training the clock also waits for the first instructions, and the aircraft flies meanwhile. Not in a game or the daily challenge
const learning = () => !state.game && !start.open && coach.teaching;
const showTime = (secs) => { const s = Math.floor(secs); $('timer').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
function declare() {
  if (!state.platform || state.stopped || state.startTime === null) return;
  const center = new Cesium.Cartesian2($('camPane').clientWidth / 2, $('camPane').clientHeight / 2);
  let hit;
  if (inWorld()) {
    const p = world.pick();
    if (p) hit = Cesium.Cartesian3.fromDegrees(p.lon, p.lat);
  } else if (scene.pickPositionSupported) hit = scene.pickPosition(center);
  if (!inWorld() && !Cesium.defined(hit) && scene.globe.show) hit = scene.globe.pick(camera.getPickRay(center), scene);
  // Declared before the clock of the training began: the time counts from the moment the round could be played
  const secs = (performance.now() - state.startTime + (learning() ? state.taught : 0)) / 1000;
  if (!Cesium.defined(hit)) {
    setStatus('הצלב מכוון לשמיים. הורידו את המצלמה אל הקרקע');
    setTimeout(() => { if ($('status').textContent.startsWith('הצלב מכוון')) setStatus(''); }, 3500);
    return;
  }
  setStatus('');
  state.stopped = true;
  const hc = Cesium.Cartographic.fromCartesian(hit);
  const tc = Cesium.Cartographic.fromDegrees(state.target.lon, state.target.lat);
  const d = surfaceDistance(hc, tc);
  // Success = the crosshair is on the target building. In the Esri view the roof is draped on the ground, so the
  // ground hit is where the roof shows; with 3D tiles the hit is on the roof itself, right above the footprint.
  const hitLat = Cesium.Math.toDegrees(hc.latitude), hitLon = Cesium.Math.toDegrees(hc.longitude);
  const onBuilding = state.target.poly ? [state.target.poly, ...(state.target.also ?? [])].some((poly) => inBuilding(hitLat, hitLon, poly)) : d < 15;
  showTime(secs);
  coach.declared();
  $('actions').hidden = true;
  round.finish({ hit: onBuilding, distance: d, time: secs });
  const g = state.game;
  track('target', { hit: onBuilding, time: Math.round(secs * 10) / 10, distance: Math.round(d), area: state.areaIdx, mode: g?.mode ?? 'training', level: g?.level, day: g?.day, index: g ? round.count - 1 : undefined });
  saveResult({ hit: onBuilding, seconds: secs, distance: d, game: g?.began, area: AREAS[state.areaIdx]?.name, mode: g?.mode ?? 'training', level: g?.level, thermal: look.mode > 0, drone: hovering(), end: !!g && round.count === 5 });
  if (g && round.count === 5) track('done', { mode: g.mode, level: g.level, area: state.areaIdx, day: g.day, hits: round.results.filter((r) => r.hit).length, score: round.results.reduce((s, r) => s + points(r), 0) });
  showHitOnMap(Cesium.Math.toDegrees(hc.latitude), Cesium.Math.toDegrees(hc.longitude));

  // אחרי ההכרזה מראים איפה המטרה הייתה באמת
  if (inWorld()) {
    world.setTarget({ lat: state.target.lat, lon: state.target.lon, h: (state.target.h ?? 8) + 1 });
    return;
  }
  if (targetEntity) viewer.entities.remove(targetEntity);
  targetEntity = viewer.entities.add({
    position: Cesium.Cartesian3.fromDegrees(state.target.lon, state.target.lat, state.targetH),
    point: {
      pixelSize: 14, color: Cesium.Color.RED.withAlpha(0.8), outlineColor: Cesium.Color.WHITE, outlineWidth: 2,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
      heightReference: state.camSource === 'google3d' ? Cesium.HeightReference.CLAMP_TO_3D_TILE : Cesium.HeightReference.CLAMP_TO_GROUND,
    },
  });
}

// Space, the button on the phone and the button on a game controller: declare, and after the result go on
// Pause: a window over everything. Like any window it stops the clock and the aircraft and hides the camera and the map
// behind a solid background (body.held), and the keys, the phone and the controller wait. Esc or "Continue" goes on
// Any time in the game view: also while the next target loads (the clock waits then) and on the result card, so the
// button never seems dead. Not on the start page or the game's summary, and not over another window
function pause() { if (state.platform && (!start.open || start.switching) && !round.summary && !isCovered()) $('pause').showModal(); }
$('resume').addEventListener('click', () => $('pause').close());
$('pauseBtn').addEventListener('click', pause);
// A hidden tab pauses too, so the clock does not run while the player is elsewhere
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function mainAction() {
  if (start.open || isCovered()) return; // also not while paused: the phone and the controller wait too
  if (round.waiting) round.press();
  else declare();
}

// ---------- שליטה: עכבר, מקלדת, ג'ויסטיק ----------
const FT = 0.3048; // metres per foot
const MIN_AGL_M = 300;
const MIN_DEPRESSION = 65; // מעלות
const ASIDE_DEPRESSION = 25; // a target outside the circle is seen from the side
const MIN_FOV = 1.3 * DEG, MAX_FOV = 45 * DEG; // zoom limits = the very-narrow and wide fields
// Fixed zoom "fields" (widest first)
const FIELDS = [
  { name: 'רחב', fov: 45 * DEG },
  { name: 'בינוני', fov: 12 * DEG },
  { name: 'צר', fov: 4 * DEG },
  { name: 'צר מאוד', fov: 1.3 * DEG },
];
const START_FOV = FIELDS[0].fov; // start on the wide field
const FIELD_ANIM_MS = 300;

// Animated jump to a field: interpolated in log(fov) with easing
function zoomTo(fov) {
  coach.did('zoomed', Math.log(fov / state.fov));
  state.slew = null;
  state.zoomAnim = { t0: performance.now(), l0: Math.log(state.fov), l1: Math.log(fov) };
}
// dir = +1 -> next narrower field, -1 -> next wider field (from anywhere, including between fields)
function jumpField(dir) {
  const cur = state.zoomAnim ? Math.exp(state.zoomAnim.l1) : state.fov; // repeated presses keep stepping
  const f = dir > 0 ? FIELDS.find((x) => x.fov < cur * 0.98) : [...FIELDS].reverse().find((x) => x.fov > cur * 1.02);
  if (f) zoomTo(f.fov);
}
const cancelZoomAnim = () => { state.zoomAnim = null; };
const START_OFFSET_M = 1000; // start roughly this far from the target
const clampFov = (f) => Math.min(MAX_FOV, Math.max(MIN_FOV, f));
const PHONE_SPEED = 1.2; // the phone at full tilt, compared with the arrow keys
const STEER_RATE = 0.3, ZOOM_RATE = 0.6; // arrow keys / stick: on-screen speed, in fields of view per second
const practice = createPractice(phone, $('phone'), { move: PHONE_SPEED * STEER_RATE, zoom: ZOOM_RATE });
const MIN_PITCH = -89.5 * DEG; // the sensor never passes straight down (no half-turn flip)
// The camera moves only with the arrows, the phone or a game controller, as in a real one. The mouse does not drag it
const cesiumEl = $('cesium');
// The camera zooms only from the stick and the + and - buttons, as on the real sensor (decision of 2026-12-18).
// The wheel, a touchpad pinch (ctrl + wheel) and Safari's pinch do nothing on the camera view: not the picture,
// not the page. A card that scrolls (the summary, a window) keeps its wheel
$('camPane').addEventListener('wheel', (e) => { if (!e.target.closest('#result, dialog')) e.preventDefault(); }, { passive: false });
for (const type of ['gesturestart', 'gesturechange']) $('camPane').addEventListener(type, (e) => e.preventDefault());

const keys = new Set();
let zoomHeld = 0; // -1 = in, +1 = out, while a zoom button on the screen is pressed
// A text field takes its keys. Everything else (a button, a link, a list, the map) leaves Space to the game
const typing = (el) => el.isContentEditable || el.tagName === 'TEXTAREA'
  || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit', 'reset'].includes(el.type));
// Space is "I'm identified" during play, also after a click on the map's + (a link) or in a list of the settings. Caught
// first, and its keyup too, so the focused element does not also press itself. A button, a checkbox or a summary that has
// the focus takes its own Space
const takesSpace = (el) => typing(el) || el.matches?.('button, summary, input[type=checkbox]');
let spaceDown = false; // by the game: the result card gets the focus while the key is still down, and must not be pressed by it
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && e.repeat && spaceDown) { e.preventDefault(); e.stopPropagation(); return; }
  if (e.code !== 'Space' || start.open || isCovered() || takesSpace(e.target)) return;
  spaceDown = true;
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat) mainAction();
}, true);
window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && spaceDown) { spaceDown = false; e.preventDefault(); }
}, true);
// A button of the game pressed with the mouse does not keep the focus, so the next Space is again "I'm identified"
window.addEventListener('click', (e) => {
  if (e.detail && !start.open && !isCovered() && !e.target.closest?.('dialog')) e.target.closest?.('button')?.blur();
}, true);
window.addEventListener('keydown', (e) => {
  if (start.switching && !isCovered() && !e.repeat && !e.defaultPrevented && (e.code === 'KeyP' || (e.code === 'Escape' && !$('settings').open)) && !typing(e.target)) { e.preventDefault(); pause(); return; }
  if (start.open || isCovered()) return; // the start page and the windows have their own buttons
  // On a Mac the keyup of a letter pressed with Cmd never comes, and the camera would go on
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Esc pauses; Esc again, or "Continue", goes on. preventDefault: the same press would also close the new window at once
  if (e.code === 'Escape') { if (!e.defaultPrevented && !$('settings').open && !state.picking && !e.repeat) { e.preventDefault(); pause(); } return; }
  // A button chosen with Tab is pressed as usual
  if (e.code === 'Enter' && e.target.matches('button:focus-visible, a, summary')) return;
  if (e.code === 'Enter') { if (!e.repeat && round.waiting) round.press(); return; }
  if (e.target.tagName === 'SELECT' || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox' && !(e.target.type === 'range' && !e.code.startsWith('Arrow')))) return;
  // Left-hand buttons (WASD area): W/S hold = continuous zoom, E/Q = field jump, A = Point to
  if (e.code === 'KeyP') { if (!e.repeat) pause(); return; } // P, as players expect; A points to the area
  if (e.code === 'KeyA') { if (!e.repeat) pointTo(); return; }
  // זום במקלדת: כל לחיצה (וגם חזרה אוטומטית כשמחזיקים) = צעד אחד
  if (['Equal', 'NumpadAdd'].includes(e.code)) { cancelZoomAnim(); state.fov = clampFov(state.fov * 0.9); return; }
  if (['Minus', 'NumpadSubtract'].includes(e.code)) { cancelZoomAnim(); state.fov = clampFov(state.fov / 0.9); return; }
  // Field jumps: ] = next narrower field, [ = next wider field
  if (e.code === 'BracketRight' || e.code === 'KeyE') { if (!e.repeat) jumpField(+1); return; }
  if (e.code === 'BracketLeft' || e.code === 'KeyQ') { if (!e.repeat) jumpField(-1); return; }
  keys.add(e.code);
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

const deadzone = (v) => (Math.abs(v) < 0.12 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.12) / 0.88) ** 2);
let gpPrevA = false, gpPrevLB = false, gpPrevRB = false;

function readInputs(dt) {
  // מהירות סיבוב יחסית לשדה הראייה: בזום עמוק המצלמה זזה לאט יותר
  let yaw = 0, pitch = 0, zoom = 0;
  const fast = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1.8 : 1;
  if (keys.has('ArrowLeft')) yaw -= fast;
  if (keys.has('ArrowRight')) yaw += fast;
  if (keys.has('ArrowUp')) pitch += fast;
  if (keys.has('KeyW')) zoom -= 1; // hold W = continuous zoom in
  if (keys.has('KeyS')) zoom += 1; // hold S = continuous zoom out
  zoom += zoomHeld; // the + and - buttons on the screen, while pressed
  if (keys.has('ArrowDown')) pitch -= fast;

  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = [...pads].find((p) => p && p.connected);
  if (gp) {
    $('gpStatus').textContent = 'בקר מחובר';
    yaw += deadzone(gp.axes[0] || 0) * 2;
    pitch -= deadzone(gp.axes[1] || 0) * 2;
    zoom += deadzone(gp.axes[3] || 0);
    zoom += (gp.buttons[6]?.value || 0) - (gp.buttons[7]?.value || 0); // הדק שמאלי מתרחק, ימני מתקרב
    const a = !!gp.buttons[0]?.pressed;
    if (a && !gpPrevA) mainAction();
    gpPrevA = a;
    // Bumpers: RB = next narrower field, LB = next wider field
    const lb = !!gp.buttons[4]?.pressed, rb = !!gp.buttons[5]?.pressed;
    if (rb && !gpPrevRB) jumpField(+1);
    if (lb && !gpPrevLB) jumpField(-1);
    gpPrevLB = lb; gpPrevRB = rb;
  } else {
    $('gpStatus').textContent = phone.on ? 'טלפון מחובר' : '';
  }
  const tilt = phone.read();
  if (tilt) { yaw += tilt.x * PHONE_SPEED; pitch -= tilt.y * PHONE_SPEED; zoom += tilt.z; }

  // Same on-screen speed up/down and sideways: looking steeply down, a heading change moves the picture
  // only by cos(pitch), so heading gets 1/cos(pitch) (capped near straight down)
  const rate = state.fov * STEER_RATE; // fraction of the field of view per second (slower when zoomed in)
  state.heading += yaw * rate / Math.max(Math.cos(state.pitch), 0.25) * dt;
  state.pitch += pitch * rate * dt;
  coach.did('moved', Math.hypot(yaw, pitch) * STEER_RATE * dt);
  coach.did('zoomed', zoom * ZOOM_RATE * dt);
  coach.tick(state.startTime !== null && !state.stopped);
  if (zoom !== 0) cancelZoomAnim();
  state.fov = clampFov(state.fov * Math.exp(zoom * ZOOM_RATE * dt)); // continuous zoom speed (W/S, stick, triggers)
  // כל עוד החוזי מבוסס על תמונה דו־ממדית, לא נותנים להסתכל בזווית שטוחה מ-65° (אחרת הכל מתעוות)
  state.pitch = Math.min(0, Math.max(MIN_PITCH, state.pitch)); // from (almost) straight down to the horizon (0)
}

// ---------- Orbit: the aircraft circles the target; the sensor stays locked on the same ground point,
// so the picture slowly rotates by itself (the trainee cannot rotate it) ----------
const KNOT = 1852 / 3600; // knots -> m/s
// Exact ground point (at target height) along the sensor line of sight; null when looking at/above the horizon
function groundAt(heading, pitch) {
  if (pitch > -1 * DEG) return null;
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(state.platform);
  const local = new Cesium.Cartesian3(Math.cos(pitch) * Math.sin(heading), Math.cos(pitch) * Math.cos(heading), Math.sin(pitch));
  const dir = Cesium.Cartesian3.normalize(Cesium.Matrix4.multiplyByPointAsVector(enu, local, new Cesium.Cartesian3()), new Cesium.Cartesian3());
  const h = state.targetH;
  const ell = new Cesium.Ellipsoid(6378137 + h, 6378137 + h, 6356752.314245 + h);
  const ray = new Cesium.Ray(state.platform, dir);
  const iv = Cesium.IntersectionTests.rayEllipsoid(ray, ell);
  return iv ? Cesium.Ray.getPoint(ray, iv.start) : null;
}

// Stabilization modes: 'exact' (centre stays on the same ground point), 'real' (small slow drift), 'off' (the sensor turns with the aircraft).
// 'real' at the start of every visit; changed only in the settings, under "מתקדם"
let stabMode = 'real';
const DRIFT_RATE = 0.0006; // rad/s of line-of-sight drift in 'real' mode (about 2 m/s at 3 km slant range)
const drift = { dir: Math.random() * 2 * Math.PI };
function driftGround(ground, dt) {
  drift.dir += (Math.random() - 0.5) * 6 * dt; // random walk of the drift direction
  const speed = DRIFT_RATE * Cesium.Cartesian3.distance(state.platform, ground);
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(ground);
  const d = speed * dt;
  return Cesium.Matrix4.multiplyByPoint(enu, new Cesium.Cartesian3(Math.cos(drift.dir) * d, Math.sin(drift.dir) * d, 0), new Cesium.Cartesian3());
}

function orbitStep(dt) {
  const o = state.orbit, t = state.target;
  if (!o) return;
  const P = state.platformLL;
  const stab = stabMode !== 'off';
  // Stabilized: keep the same ground point in the centre. Reuse it while the trainee isn't moving the sensor.
  let ground = null;
  if (stab) {
    const lk = state.lock;
    ground = lk && lk.heading === state.heading && lk.pitch === state.pitch ? lk.ground : groundAt(state.heading, state.pitch);
    if (ground && stabMode === 'real') ground = driftGround(ground, dt);
  }
  // Angular rate from the ground speed: omega = v / r. A drone hovers: only the camera's own drift is left
  const dA = hovering() ? 0 : o.dir * (Number($('groundSpeed').value) * KNOT / o.radius) * dt;
  o.angle += dA;
  const p = offsetLL(o.center.lat, o.center.lon, o.angle, o.radius);
  state.platformLL = { ...p, h: P.h };
  state.platform = Cesium.Cartesian3.fromDegrees(p.lon, p.lat, P.h);
  const hp = ground && !state.slew ? headingPitch(state.platform, ground) : null;
  // Don't follow a point that passes (nearly) under the aircraft: the sensor would spin half a turn.
  // Release the lock if the point is past straight down or the heading would swing faster than 30°/s.
  const dh = hp ? Math.atan2(Math.sin(hp.heading - state.heading), Math.cos(hp.heading - state.heading)) : 0;
  if (hp && hp.pitch >= MIN_PITCH && Math.abs(dh) <= 30 * DEG * dt + Math.abs(dA)) {
    state.heading = hp.heading;
    state.pitch = hp.pitch;
    state.lock = { ground, heading: state.heading, pitch: state.pitch };
  } else {
    state.heading += dA; // not stabilized (or at the horizon): the sensor turns with the aircraft
    state.lock = null;
  }
  planeMarker.setLatLng([p.lat, p.lon]);
}

// What the middle of the picture shows, {lat, lon, h}: the roof or the slope seen there, not the flat ground at the target's
// height, because from another height those two part. null at the horizon
function pointInMiddle() {
  const flat = groundAt(state.heading, state.pitch);
  if (!flat) return null;
  let at = inWorld() && state.startTime !== null ? world.pick() : null;
  if (!at) { const c = Cesium.Cartographic.fromCartesian(flat); at = { lat: c.latitude / DEG, lon: c.longitude / DEG }; }
  return { lat: at.lat, lon: at.lon, h: state.platformLL.h + wayTo(at).metres * Math.tan(state.pitch) };
}
// From the aircraft to a point, in the metres of offsetLL and of the 3D world (those of Cesium differ from them by up to 0.5%)
function wayTo(at) {
  const from = state.platformLL, north = (at.lat - from.lat) * 111320, east = (at.lon - from.lon) * 111320 * Math.cos(from.lat * DEG);
  return { heading: Math.atan2(east, north), metres: Math.hypot(north, east) };
}
// A new height or circle in the settings, in the middle of a round: the aircraft moves there (same centre, same angle) and
// the camera stays on the same point with the same zoom. The target, the round and the clock go on
let moved = null; // the last move. The engine needs a frame to follow, so a second change right after it keeps the same point
function moveAircraft() {
  const o = state.orbit;
  if (!o || state.preparing) return; // a round that is being prepared reads the new values itself
  if (state.slew) { // on its way to the area of the target: finish that first
    state.heading = state.slew.h0 + state.slew.dh;
    state.pitch = state.slew.p1;
    state.slew = null;
    moved = null;
  }
  const point = moved && performance.now() - moved.at < 300 ? moved.point : pointInMiddle();
  moved = { at: performance.now(), point };
  state.agl = Math.max(Number($('alt').value) * FT - state.targetH, MIN_AGL_M);
  o.radius = Number($('orbitR').value);
  const p = offsetLL(o.center.lat, o.center.lon, o.angle, o.radius);
  state.platformLL = { ...p, h: state.targetH + state.agl };
  state.platform = Cesium.Cartesian3.fromDegrees(p.lon, p.lat, state.platformLL.h);
  state.lock = null;
  if (point) {
    const way = wayTo(point);
    state.heading = way.heading;
    state.pitch = Math.min(0, Math.max(MIN_PITCH, Math.atan2(point.h - state.platformLL.h, way.metres)));
  }
  showAltitude(state.agl);
  orbitCircle.setRadius(o.radius);
  planeMarker.setLatLng([p.lat, p.lon]);
}

// ---------- Zoom bar: log scale, top = narrow (zoomed in), bottom = wide ----------
const zoomPos = (fov) => (Math.log(MAX_FOV) - Math.log(fov)) / (Math.log(MAX_FOV) - Math.log(MIN_FOV)); // 0 wide .. 1 narrow
for (const f of FIELDS) {
  const t = document.createElement('div');
  t.className = 'tick';
  t.style.bottom = `${zoomPos(f.fov) * 100}%`;
  t.title = f.name;
  $('zoomTrack').appendChild(t);
}
function updateZoomBar() {
  $('zoomMarker').style.bottom = `${zoomPos(state.fov) * 100}%`;
}

let lastProblem = '';
setReportDetails(() => [inWorld() ? world.device() : state.camSource, lastProblem].filter(Boolean).join(' | '));

let last = performance.now();
function step() {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  const passed = now - last;
  last = now;
  if (!state.platform) return;
  // A window over the page (the phone's code, the rules) stops the clock and the aircraft. The page behind it is hidden
  // meanwhile (style.css), so it is not a way to study the map for free
  // Also on the result card (stopped): the clock has stopped already, but the aircraft must wait too
  const held = state.startTime !== null && !start.open && isCovered();
  document.body.classList.toggle('held', held);
  if (!state.stopped && state.startTime !== null) {
    if (held) state.startTime += passed;
    else if (learning()) { state.startTime += passed; state.taught += passed; }
  }
  if (state.slew) {
    // Smooth "point to" slew
    const k = Math.min(1, (now - state.slew.t0) / 1200);
    const e = k * k * (3 - 2 * k);
    state.heading = state.slew.h0 + state.slew.dh * e;
    state.pitch = state.slew.p0 + (state.slew.p1 - state.slew.p0) * e;
    state.fov = state.slew.f0 + (state.slew.f1 - state.slew.f0) * e;
    if (k >= 1) state.slew = null;
  }
  if (state.zoomAnim) {
    const k = Math.min(1, (now - state.zoomAnim.t0) / FIELD_ANIM_MS);
    const e = 1 - (1 - k) ** 3; // ease-out
    state.fov = Math.exp(state.zoomAnim.l0 + (state.zoomAnim.l1 - state.zoomAnim.l0) * e);
    if (k >= 1) state.zoomAnim = null;
  }
  if (!practice.open) phone.show(round.action ?? 'אני מזוהה', !state.game);
  if (!start.open && !isCovered()) readInputs(dt);
  if (!held && !round.summary && state.startTime !== null) orbitStep(dt); // everyone starts from the same place, however long it loads
  updateZoomBar();
  if (!state.stopped) zoomLink.follow();
  // Sensor resolution: fewer effective pixels when zoomed out (wide field optics + atmosphere)
  // The other sources (Cesium) use the values they know
  fx.mode = look.mode;
  fx.contrast = look.values.contrast;
  fx.noise = look.values.noise;
  fx.blur = look.values.blur;
  fx.resPx = look.values.resolution * (WIDE_RES_FACTOR + (1 - WIDE_RES_FACTOR) * zoomPos(state.fov));
  if (inWorld()) {
    const p = state.platformLL;
    world.update({ lat: p.lat, lon: p.lon, height: p.h - state.targetH, heading: state.heading, pitch: state.pitch, fov: state.fov }, look, fx.resPx);
  }
  else if (camera) camera.setView({ destination: state.platform, orientation: { heading: state.heading, pitch: state.pitch, roll: 0 } });
  if (camera) camera.frustum.fov = state.fov;
  if (state.startTime === null && !state.preparing) {
    const progress = inWorld() ? world.progress() : 0;
    const loaded = inWorld() ? progress > 0.97 : scene.globe.show ? scene.globe.tilesLoaded : !!state.tileset?.tilesLoaded;
    if (start.update({ loaded, progress, engine: !inWorld() || world.started(), inPlace: !state.game }, now)) { state.startTime = now - (state.game?.spent ?? 0) * 1000; if (state.game) state.game.spent = 0; coach.start(); }
    $('timer').textContent = inWorld() ? `טוען… ${Math.round(progress * 100)}%` : 'טוען…';
  } else if (!state.stopped && state.startTime !== null) {
    showTime((now - state.startTime) / 1000);
  }
  // זום מוצג כשדה ראייה אופקי, כמו בתצוגה של חוזי
  // North arrow: screen "up" is the camera heading, so north is rotated by -heading (plus a small built-in error)
  $('north').style.setProperty('--rot', `${-(state.heading / DEG) + state.northErr}deg`);
  // Sensor depression: -90 = straight down, 0 = horizon
  $('depNow').textContent = `${Math.round(state.pitch / DEG)}°`;
  // Azimuth: the exact heading of the camera, 000-359 (0 = north, 90 = east). The north arrow has its small error, this has none
  $('azNow').textContent = `${String(((Math.round(state.heading / DEG) % 360) + 360) % 360).padStart(3, '0')}°`;
}
(function worldLoop() {
  if (inWorld()) {
    // Nobody looks at the picture behind the start page or a window, so the graphics card rests. Loading goes on as usual
    const paused = !!((start.choosing && world.progress() > 0.97) || (state.startTime !== null && isCovered()) || round.summary);
    world.setLight(STEPS[quality.frame(performance.now(), {
      playing: state.startTime !== null && !state.stopped && !start.open && !paused, drawing: !paused && world.started(), loading: state.startTime === null,
      turning: !!(state.slew || state.zoomAnim), fov: state.fov, ready: () => world.progress() > 0.79, // the houses are here. The photos may still come
    })]);
    step();
    world.setPaused(paused);
  }
  requestAnimationFrame(worldLoop);
})();

// When the picture dies: first start the engine again without a word, then tell the player
let restarts = 0;
const PHOTOS_OVER = 'תצלומי האוויר לא זמינים כרגע, כנראה נגמרה המכסה החודשית';
const PHOTOS_LATE = 'תצלומי האוויר לא מגיעים כרגע. מנסים שוב…';
setInterval(() => {
  const problem = inWorld() && world.problem();
  const photos = !inWorld() ? '' : world.photoDenied() ? PHOTOS_OVER : world.photoFailing() ? PHOTOS_LATE : '';
  if (['', PHOTOS_OVER, PHOTOS_LATE].includes($('status').textContent) && $('status').textContent !== photos) setStatus(photos);
  if (!problem || $('noPicture').open) return;
  console.error('[camera]', problem, world.device());
  lastProblem = [problem, world.device(), world.why()].filter(Boolean).join(', ');
  $('whyPicture').textContent = lastProblem;
  track('camera', { problem, why: world.why(), area: state.areaIdx, restart: restarts });
  if (restarts++ === 0) {
    setStatus('תמונת המצלמה נעצרה. מפעיל אותה מחדש…');
    setTimeout(() => setStatus(''), 6000);
    world.reload();
  } else {
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    $('noPicture').showModal();
  }
}, 1000);
$('retryPicture').addEventListener('click', () => location.reload());

// ============================== מפה (Leaflet) ==============================
// keyboard: false – the map moves only with the mouse, so the arrow keys always steer the sensor
// zoomSnap 0 and our own wheel (below): the wheel zooms the map smoothly, not in whole steps
const map = L.map('map', { zoomControl: false, attributionControl: true, maxZoom: 20, keyboard: false, zoomSnap: 0, zoomDelta: 1, scrollWheelZoom: false });
// The wheel (and a touchpad pinch) adds to where the zoom is going; the map glides there, around the mouse
let mapZoomGoal = null;
let mapZoomAround = null;
let mapGlideTo = null; // attached to the camera's zoom: the place that glides to the middle
let mapGlideAt = 0;
map.getContainer().addEventListener('wheel', (e) => {
  e.preventDefault();
  const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
  const from = mapZoomGoal ?? map.getZoom();
  mapZoomGoal = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), from - e.deltaY * lines * (e.ctrlKey ? 0.02 : 0.005)));
  mapZoomAround = map.mouseEventToContainerPoint(e);
  mapGlideTo = null;
  zoomLink.byHand(mapZoomGoal);
  if (!mapGlideAt) mapGlideAt = requestAnimationFrame(glideMap);
}, { passive: false });
let mapGlideLast = 0;
let mapGlideWait = 0; // following the camera: no end of the glide (new tiles, new marks) between two small steps
let mapGlideCentre = null; // { at, view }: the exact centre, so many small steps do not add up to a shift
const mapView = () => `${L.DomUtil.getPosition(map.getPane('mapPane'))} ${map.getPixelOrigin()}`; // changes when the player drags
function stopGlide() {
  cancelAnimationFrame(mapGlideAt);
  mapZoomGoal = null; mapGlideTo = null; mapGlideAt = 0; mapGlideLast = 0; mapGlideWait = 0;
}
map.on('dragstart', () => { mapGlideTo = null; }); // the player's hand is stronger
// The glide moves the map the way Leaflet's own pinch does (a 'zoom' event marked pinch), so the photo layers keep the
// tiles they show, stretched, until the new ones arrive. setZoomAround without animation resets the view instead, and
// a reset takes every tile away: the map stayed grey for as long as it zoomed
function glideMap(now) {
  const dt = mapGlideLast ? Math.min(0.1, (now - mapGlideLast) / 1000) : 1 / 60;
  if (!mapGlideLast) { map._stop(); map._moveStart(true, false); }
  mapGlideLast = now;
  const zoom = map.getZoom();
  const off = mapGlideTo && map.project(mapGlideTo, zoom).subtract(map.project(map.getCenter(), zoom)); // pixels from the middle
  const far = !!off && Math.hypot(off.x, off.y) >= 1;
  const near = Math.abs(mapZoomGoal - zoom) < 0.005 && !far;
  const done = near && now >= mapGlideWait;
  if (near && !done && mapZoomGoal === zoom) { mapGlideAt = requestAnimationFrame(glideMap); return; }
  const next = near ? mapZoomGoal : zoom + (mapZoomGoal - zoom) * (1 - Math.exp(-dt * 12));
  // The point under the mouse stays where it is (as in setZoomAround)
  if (mapZoomAround) {
    const half = map.getSize().divideBy(2);
    const offset = mapZoomAround.subtract(half).multiplyBy(1 - 1 / map.getZoomScale(next));
    map._move(map.containerPointToLatLng(half.add(offset)), next, { pinch: true });
  } else if (mapGlideTo) { // on the screen it goes straight to the middle, whatever the zoom does
    map._move(far ? map.unproject(map.project(mapGlideTo, next).subtract(off.multiplyBy(Math.exp(-dt * 12))), next) : mapGlideTo, next, { pinch: true });
  } else {
    if (mapGlideCentre?.view !== mapView()) mapGlideCentre = { at: map.getCenter() };
    map._move(mapGlideCentre.at, next, { pinch: true });
    mapGlideCentre.view = mapView();
  }
  // The marks (aircraft, orbit, target) are drawn again at this zoom in every step, so they move with the photo. The
  // layer they are in would otherwise only be stretched, and marks updated meanwhile land in the wrong place
  map._renderer?._reset();
  if (done) { map._moveEnd(true); stopGlide(); return; }
  mapGlideAt = requestAnimationFrame(glideMap);
}
L.control.zoom({ zoomInTitle: 'התקרבות במפה', zoomOutTitle: 'התרחקות במפה' }).addTo(map); // also what a screen reader says
// The button that makes the map's zoom follow the camera's (zoom-link.js)
const zoomLink = createZoomLink({
  map, button: $('zoomLink'),
  fov: () => state.fov,
  target: () => onPhoto(state.target.lat, state.target.lon),
  // From the settings, not from where the camera looks: the aircraft's height and the radius of its circle
  metres: () => {
    const { clientWidth: w, clientHeight: h } = $('camPane');
    return Math.hypot(Number($('orbitR').value), Number($('alt').value) * FT) * Math.min(1, w / h); // the field of view is for the larger side
  },
  glide: {
    goal: () => mapZoomGoal,
    busy: () => mapGlideAt !== 0,
    centring: () => mapGlideTo !== null,
    stop: stopGlide,
    to(zoom, centre) {
      mapZoomGoal = zoom;
      mapZoomAround = null;
      mapGlideTo = map.dragging.moving() ? null : L.latLng(centre);
      if (mapGlideTo) map._stop(); // the map may still slide after a drag
      mapGlideWait = performance.now() + 200;
      if (!mapGlideAt) mapGlideAt = requestAnimationFrame(glideMap);
    },
  },
});
L.control.scale({ metric: true, imperial: false }).addTo(map);
map.attributionControl.addAttribution('Targets: Microsoft Building Footprints (ODbL)');
let mapLayer = null;
// The same photo at a low resolution under the map (a few tiles for the whole view). Zooming out shows places whose
// sharp tiles are not there yet: they show this, blurred, and not a grey screen
let mapUnder = null;
const UNDER_ZOOM = 12;
let mapPhoto = null; // the photo the map shows now
const NO_MAP = 'המפה לא נטענת כרגע. אפשר לבחור תצלום אחר בהגדרות';
// Marks of a fixed size on the screen, drawn in the same layer as the yellow circle. As HTML markers of Leaflet they
// vanished under the photo in Safari whenever the map stood still. draw: x, y -> an SVG path; looks: one style per path
// Zoomed out past the training's usual zoom, the marks shrink a little with it, down to a floor (still easy to see)
const markScale = (zoom) => Math.max(0.55, Math.min(1, 1 - (MAP_START_ZOOM - zoom) * 0.15));
const Mark = L.CircleMarker.extend({
  _updatePath() {
    const k = markScale(this._map.getZoom());
    this._path.setAttribute('transform', `translate(${this._point.x} ${this._point.y}) scale(${k.toFixed(3)})`);
    this._renderer._setPath(this, this._empty() ? 'M0 0' : this.options.draw(0, 0));
  },
});
function createMark(draw, size, looks) {
  const parts = looks.map((look) => new Mark([0, 0], { draw, radius: size, interactive: false, fill: false, ...look }));
  const mark = {
    setLatLng(at) { for (const p of parts) p.setLatLng(at); return mark; },
    setWeights(all) { parts.forEach((p, i) => p.setStyle({ weight: all[i] })); return mark; },
    addTo(m) { for (const p of parts) { p.addTo(m); p.bringToFront(); } return mark; },
    remove() { for (const p of parts) p.remove(); },
    bringToFront() { for (const p of parts) if (map.hasLayer(p)) p.bringToFront(); },
  };
  return mark;
}
const drawSight = (x, y) => `M${x - 13} ${y}a13 13 0 1 0 26 0a13 13 0 1 0 -26 0M${x} ${y - 20}v13M${x} ${y + 7}v13M${x - 20} ${y}h13M${x + 7} ${y}h13`; // empty in the middle: the house itself must be seen
const tgtMarker = createMark(drawSight, 22, [{ color: '#000', opacity: 0.6, weight: 4.6 }, { color: '#ff3b30', weight: 2.2 }]);
// The aircraft from above in three lines (the user's sketch): fuselage, wing near the nose, short tailplane near the
// tail. The nose points along the orbit (tangent, in the direction of flight); the map is north-up.
let planeTrack = 0; // bearing of flight, radians from north, clockwise
function drawPlane(x, y) {
  const o = state.orbit;
  if (o) planeTrack = o.angle + o.dir * Math.PI / 2;
  const fx = Math.sin(planeTrack), fy = -Math.cos(planeTrack), sx = -fy, sy = fx; // forward and side, screen px
  const seg = (f, s1, s2) => `M${(x + f * fx + s1 * sx).toFixed(1)} ${(y + f * fy + s1 * sy).toFixed(1)}L${(x + f * fx + s2 * sx).toFixed(1)} ${(y + f * fy + s2 * sy).toFixed(1)}`;
  const line = (f1, f2) => `M${(x + f1 * fx).toFixed(1)} ${(y + f1 * fy).toFixed(1)}L${(x + f2 * fx).toFixed(1)} ${(y + f2 * fy).toFixed(1)}`;
  return line(-22, 22) + seg(7, -22, 22) + seg(-16, -9, 9);
}
// Drone mode: a simple drone from above, a small body and four arms with round rotors
function drawDrone(x, y) {
  const arm = 13.5, r = 5.8, body = 3.5;
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  const edge = arm - r * Math.SQRT1_2; // the arm ends at the ring of the rotor
  return corners.map(([i, j]) => `M${x + i * body} ${y + j * body}L${(x + i * edge).toFixed(1)} ${(y + j * edge).toFixed(1)}`
    + `M${x + i * arm - r} ${y + j * arm}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`).join('')
    + `M${x - body} ${y - body}h${2 * body}v${2 * body}h${-2 * body}z`
    + `M${x - 1} ${y - 1}h2v2h-2z`; // the lines are wide enough to fill the body
}
const planeMarker = createMark((x, y) => (hovering() ? drawDrone(x, y) : drawPlane(x, y)), 26, [{ color: '#000', opacity: 0.6, weight: 6.2, lineCap: 'round' }, { color: '#3fa7ff', weight: 3.4, lineCap: 'round' }]);
const hitMarker = createMark((x, y) => `M${x} ${y - 9}l9 9l-9 9l-9 -9z`, 10, [{ color: '#000', weight: 2, fill: true, fillColor: '#ffd400', fillOpacity: 1 }]);
const hitLine = L.polyline([], { color: '#ffd400', weight: 2 });
// The aircraft's orbit: thin yellow circle plus a yellow dot at its centre
const orbitCircle = L.circle([0, 0], { radius: 1, color: '#ffd400', weight: 4, fill: false, interactive: false });
const orbitCenterDot = L.circleMarker([0, 0], { radius: 3, color: '#ffd400', weight: 1, fillColor: '#ffd400', fillOpacity: 1, interactive: false });

async function googleTileLayer() {
  // ב-Map Tiles API צריך קודם "סשן" ואז מבקשים אריחים עם מזהה הסשן
  const r = await fetch(`https://tile.googleapis.com/v1/createSession?key=${GOOGLE_KEY}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'satellite', language: 'he-IL', region: 'IL' }),
  });
  if (!r.ok) throw new Error('Google createSession ' + r.status);
  const { session } = await r.json();
  return L.tileLayer(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${session}&key=${GOOGLE_KEY}`,
    { maxZoom: 20, maxNativeZoom: 20, attribution: 'Google' });
}

// Esri stopped giving the photo without a key: the map asks again with ours, and the owner hears about it (admin page, mail)
onEsriKey(() => {
  track('error', { message: 'Esri stopped giving the photo without a key: now using our key (quota)', source: 'esri.js' });
  if (mapLayer?.setUrl && $('mapSource').value === 'area' && areaPhoto() === 'now') { mapLayer.setUrl(esriPhoto()); mapUnder?.setUrl(esriPhoto()); }
});

async function applyMapSource(id) {
  const src = MAP_SOURCES.find((s) => s.id === id);
  let layer;
  try {
    layer = src.google ? await googleTileLayer()
      : L.tileLayer(src.url(), { maxZoom: 20, maxNativeZoom: src.maxNative, attribution: src.attr });
  } catch (e) {
    setStatus('לא הצלחתי לטעון את המפה: ' + e.message);
    return;
  }
  mapPhoto = areaPhoto();
  if (mapLayer) map.removeLayer(mapLayer);
  if (mapUnder) map.removeLayer(mapUnder);
  mapUnder = L.tileLayer(layer._url, { ...layer.options, maxNativeZoom: Math.min(UNDER_ZOOM, layer.options.maxNativeZoom ?? UNDER_ZOOM),
    updateWhenZooming: false, attribution: '' }).addTo(map);
  mapLayer = layer.addTo(map);
  let failed = 0, retry = null;
  layer.on('tileerror', () => {
    if (inWorld() && world.photoDenied()) return; // the monthly quota is over: asking again only adds traffic
    // Esri stopped giving the photo without a key: from now on with ours (esri.js)
    if (++failed === 6 && navigator.onLine && src.id === 'area' && areaPhoto() === 'now' && !esriKeyed() && useEsriKey()) return;
    if (failed === 8 && navigator.onLine) setStatus(NO_MAP);
    retry ??= setTimeout(() => { retry = null; failed = 0; if (mapLayer === layer) layer.redraw(); }, 12000);
  });
  layer.on('load', () => { if (!failed && $('status').textContent === NO_MAP) setStatus(''); });
  mapLayer.bringToBack();
  mapUnder.bringToBack();
}

// The photo was taken from the side, so in it a roof is some metres away from its house (tools/build_world_areas.py).
// The marks go on the roof that is seen
const onPhoto = (lat, lon) => {
  const { mark, lat: la, lon: lo } = state.target;
  return mark && $('mapSource').value === 'area' ? [lat + mark[0] - la, lon + mark[1] - lo] : [lat, lon];
};
function updateMap() {
  const t = state.target, p = state.platformLL;
  tgtMarker.setLatLng(onPhoto(t.lat, t.lon)).addTo(map);
  planeMarker.setLatLng([p.lat, p.lon]).addTo(map);
  const o = state.orbit;
  if (o) {
    orbitCircle.setLatLng([o.center.lat, o.center.lon]).setRadius(o.radius);
    orbitCenterDot.setLatLng([o.center.lat, o.center.lon]);
  }
  showDrone();
  hitMarker.remove(); map.removeLayer(hitLine);
  planeMarker.bringToFront(); tgtMarker.bringToFront();
  let both = null; // what has to be seen together with the target
  // A target outside the circle: both are on the map from the start
  if (hovering()) { // it never comes into the view by itself, so it is there from the start
    map.setView([t.lat, t.lon], MAP_START_ZOOM, { animate: false }); // the next line asks for the new bounds
    if (!map.getBounds().pad(-0.08).contains([p.lat, p.lon])) map.fitBounds(both = L.latLngBounds([[t.lat, t.lon], [p.lat, p.lon]]).pad(0.15), { animate: false });
  } else {
    const round = o && orbitCircle.getBounds();
    if (!round || round.contains([t.lat, t.lon])) map.setView([t.lat, t.lon], MAP_START_ZOOM);
    else map.fitBounds(both = round.extend([t.lat, t.lon]).pad(0.08), { animate: false });
  }
  stopGlide();
  // A new target starts from this view, also while attached. Then the target is in the middle, so to see both the map
  // needs as much ground on the other side of it
  if (both) for (const c of [both.getSouthWest(), both.getNorthEast()]) both.extend([2 * t.lat - c.lat, 2 * t.lon - c.lng]);
  zoomLink.newTarget(both ? Math.min(map.getZoom(), map.getBoundsZoom(both)) : map.getZoom());
}

function showHitOnMap(lat, lon) {
  const both = [onPhoto(lat, lon), onPhoto(state.target.lat, state.target.lon)];
  hitLine.setLatLngs(both).addTo(map);
  hitMarker.setLatLng(both[0]).addTo(map);
  tgtMarker.bringToFront();
  stopGlide();
  map.fitBounds(L.latLngBounds(both).pad(0.5), { maxZoom: 18 });
}

map.on('click', async (e) => {
  if (!state.picking) return;
  setPicking(false);
  // On a building the whole of it counts: one of the practice houses, or any other house of the 3D world. Otherwise
  // fall back to distance (< 15 m)
  const { lat, lng } = e.latlng, mine = scenario, set = AREAS[state.areaIdx ?? lastArea]?.world?.set;
  const b = buildingAt(lat, lng) ?? (inWorld() && set ? await houseAt(set, lat, lng) : null);
  if (mine !== scenario || start.open) return; // meanwhile the player went on to another target
  state.target = b ? targetOf(b, 'מטרה שנבחרה') : { name: 'מטרה שנבחרה', lat: e.latlng.lat, lon: e.latlng.lng };
  if (state.areaIdx !== null) lastArea = state.areaIdx;
  state.areaIdx = null;
  presetSel.value = '';
  newScenario();
});

// ============================== ממשק ==============================
function fillSelect(sel, items) {
  for (const it of items) {
    if (it.ok === false && import.meta.env.PROD) continue; // on the site there are no keys, so nothing to offer
    const o = document.createElement('option');
    o.value = it.id;
    o.textContent = it.ok === false ? `${it.name} (צריך ${it.need})` : it.name;
    o.disabled = it.ok === false;
    sel.appendChild(o);
  }
}

const presetSel = $('preset');
{
  const custom = document.createElement('option');
  custom.value = ''; custom.textContent = 'מטרה שנבחרה במפה'; custom.hidden = true;
  presetSel.appendChild(custom);
  for (const region of ['ישראל', 'לבנון', 'עזה']) {
    const g = document.createElement('optgroup');
    g.label = region;
    AREAS.forEach((p, i) => {
      if (p.region !== region) return;
      const o = document.createElement('option');
      o.value = String(i); o.textContent = p.name;
      g.appendChild(o);
    });
    presetSel.appendChild(g);
  }
}
fillSelect($('camSource'), CAM_SOURCES);
fillSelect($('mapSource'), MAP_SOURCES);

presetSel.addEventListener('change', () => {
  track('area', { area: Number(presetSel.value) });
  if (presetSel.value === '') return;
  state.areaIdx = Number(presetSel.value);
  if ($('mapSource').value === 'area' && areaPhoto() !== mapPhoto) applyMapSource('area');
  pickRandomTarget();
  newScenario();
});
// Leaving in the middle of the challenge does not stop the time for good: it goes on from the same second
const keepClock = () => { if (state.game?.mode === 'daily' && state.startTime !== null && !state.stopped && !start.open) state.game.keep((performance.now() - state.startTime) / 1000); };
setInterval(() => { if (!document.hidden) keepClock(); }, 500); // a hidden tab draws nothing, so nothing takes the pause off the time there

// New scenario: a new random house in the same area (or the same map-picked target)
let lastArea = 0; // where to go on after a target picked on the map
function nextExercise() {
  if (state.areaIdx === null) { state.areaIdx = lastArea; presetSel.value = String(lastArea); }
  pickRandomTarget();
  newScenario();
}
const goToArea = (i) => { presetSel.value = String(i); presetSel.dispatchEvent(new Event('change')); };
function goHome() {
  keepClock();
  if (history.state?.game) history.back(); // the entry of the game goes too, so the next Back leaves the site
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  setPicking(false);
  if (trainingValues) { setControls(trainingValues); trainingValues = null; }
  state.game = null;
  look.standard = false;
  if (cameraBefore !== null) { look.setMode(cameraBefore); cameraBefore = null; }
  document.body.classList.remove('game', 'daily', 'pro');
  round.reset();
  if (start.goHome()) return;
  if (state.areaIdx !== start.area && state.areaIdx !== null) goToArea(start.area); else nextExercise(); // ready behind the start page
}
$('homeBtn').addEventListener('click', goHome);
// A game is one entry in the browser's history (onPlay), so Back in it comes to the start page, like the home button.
// On the start page that entry has no meaning (Forward, or a reload during a game): step off it
const leaveGameEntry = () => { if (history.state?.game && start.choosing) history.back(); };
addEventListener('popstate', () => { if (!history.state?.game && !start.choosing) goHome(); else leaveGameEntry(); });
leaveGameEntry();
onOpen('areaPick', (dialog) => start.lend(dialog.querySelector('.slot')));
// A game has the same settings for everyone: the ones written in index.html. Training gets the player's own back
const CONTROLS = ['startMode', 'stab', 'northOn', 'footprintOn', 'droneOn', 'groundSpeed', 'orbitDir', 'alt', 'orbitR'].map($);
const valueOf = (c) => (c.type === 'checkbox' ? c.checked : c.value);
const standardOf = (c) => (c.type === 'checkbox' ? c.defaultChecked : c.options ? [...c.options].find((o) => o.defaultSelected).value : c.defaultValue);
let trainingValues = null;
let cameraBefore = null; // the challenge has one camera for everyone
function setControls(values) {
  const changed = CONTROLS.some((c, i) => valueOf(c) !== values[i]);
  CONTROLS.forEach((c, i) => { if (c.type === 'checkbox') c.checked = values[i]; else c.value = values[i]; });
  setStabMode($('stab').value);
  showNorth(); showFootprint(); showDrone(); showVals();
  return changed;
}
function setGame(mode) {
  const level = start.level;
  const game = mode && { mode, level, region: start.region, began: serverNow(), finished() {} };
  let done = [];
  coach.game();
  if (mode === 'daily') {
    const day = today(), area = dailyArea(day), saved = progress(day, level);
    done = saved.results;
    Object.assign(game, {
      began: Date.parse(day) + (level === 'pro' ? 1 : 0), // the same after leaving and coming back (stats.js)
      day, area, region: start.regionOf(area), spent: saved.spent,
      flights: dailyFlights(day, level),
      targets: dailyTargets(day, level),
      finished(results) { done = [...results]; saved.save(done, 0); },
      keep(spent) { saved.save(done, spent); },
    });
  }
  state.game = game;
  zoomLink.off(); // every game starts with the map's zoom free
  track('play', { mode: mode ?? 'training', level: game ? level : undefined, area: game?.area ?? start.area });
  look.standard = !!game;
  document.body.classList.toggle('game', !!game);
  document.body.classList.toggle('daily', mode === 'daily');
  document.body.classList.toggle('pro', !!game && level === 'pro');
  round.reset(done);
  if (!game) return;
  trainingValues = CONTROLS.map(valueOf);
  const values = CONTROLS.map(standardOf);
  if (level === 'pro') { values[CONTROLS.indexOf($('startMode'))] = 'pilot'; values[CONTROLS.indexOf($('footprintOn'))] = false; }
  const changed = setControls(values);
  if (mode === 'daily') {
    cameraBefore = look.mode;
    look.setMode(2);
    goToArea(game.area);
  } else if (changed) newScenario();
}
$('replayCoach').addEventListener('click', () => { $('help').close(); coach.start(true); });
$('pointTo').addEventListener('click', pointTo);
setupWrongHouse({ map, isOn: () => !start.open && inWorld() && !!state.target, target: () => ({ lat: state.target.lat, lon: state.target.lon }), spotInCamera: (x, y) => (inWorld() ? world.pickAt(x, y) : null) });
function setPicking(on) {
  state.picking = on;
  $('pickHint').hidden = !on;
  $('map').style.cursor = on ? 'crosshair' : '';
}
$('pickTarget').addEventListener('click', () => { $('settings').close(); setPicking(true); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setPicking(false); });
$('camSource').addEventListener('change', newScenario);
$('mapSource').addEventListener('change', (e) => applyMapSource(e.target.value));
const showVals = () => {
  const agl = Math.max(Number($('alt').value) * FT - (state.targetH || 0), MIN_AGL_M);
  const r = Number($('orbitR').value);
  $('orbitRVal').textContent = hovering() ? 'בערך. המקום המדויק מתחלף בכל מטרה' : `המצלמה מסתכלת למרכז המעגל בזווית ${Math.round(Math.atan2(agl, r) / DEG)}° מתחת לאופק`;
  $('altVal').textContent = `${Number($('alt').value).toLocaleString()} רגל (${Math.round(agl)} מ׳ מעל המטרה)`;
};
$('orbitR').addEventListener('input', showVals);
$('alt').addEventListener('input', showVals);
$('orbitR').addEventListener('change', moveAircraft);
$('alt').addEventListener('change', moveAircraft);
showVals();
$('declare').addEventListener('click', declare);
// ---------- עקבה: the piece of ground that is in the picture, drawn on the map ----------
const FOOTPRINT_MAX_M = 8000; // towards the horizon the picture has no end, so the shape stops here
const footprint = L.layerGroup();
const footprintArea = L.polygon([], { color: '#22c55e', weight: 2, fillColor: '#22c55e', fillOpacity: 0.25, interactive: false }).addTo(footprint);
const footprintLine = L.polyline([], { color: '#22c55e', weight: 2, interactive: false }).addTo(footprint);
// Where a ray through the picture meets the ground. x, y: -1..1 from the centre, right and up
function groundPoint(x, y) {
  const { clientWidth: w, clientHeight: h } = $('camPane');
  const half = Math.tan(state.fov / 2); // the field of view is for the larger side
  const right = x * half * Math.min(1, w / h), up = y * half * Math.min(1, h / w);
  const { heading: a, pitch: p, platformLL: from } = state;
  const ahead = Math.cos(p) - up * Math.sin(p); // along the heading
  const down = -(Math.sin(p) + up * Math.cos(p));
  const flat = Math.hypot(ahead, right);
  const distance = down > 0 ? Math.min(FOOTPRINT_MAX_M, (from.h - state.targetH) * flat / down) : FOOTPRINT_MAX_M;
  const to = offsetLL(from.lat, from.lon, a + Math.atan2(right, ahead), distance);
  return [to.lat, to.lon];
}
setInterval(() => {
  if (!map.hasLayer(footprint) || !state.platformLL) return;
  const { angle, metres } = state.footprintErr;
  const shown = (x, y) => { const p = offsetLL(...groundPoint(x, y), angle, metres); return [p.lat, p.lon]; };
  footprintArea.setLatLngs([shown(-1, 1), shown(1, 1), shown(1, -1), shown(-1, -1)]);
  footprintLine.setLatLngs([[state.platformLL.lat, state.platformLL.lon], shown(0, 0)]);
}, 60);
// Two switches for the same thing: the button on the map and the one in the settings
function showFootprint() {
  const on = $('footprintOn').checked;
  if (on) { footprint.addTo(map); planeMarker.bringToFront(); tgtMarker.bringToFront(); } else footprint.remove();
  $('footprint').classList.toggle('active', on);
  $('footprint').setAttribute('aria-pressed', on);
}
$('footprintOn').addEventListener('change', showFootprint);
$('footprint').addEventListener('click', () => { $('footprintOn').click(); });
showFootprint();

// Drone mode on or off, also in the middle of a round: from the same place. No orbit, so no circle and no settings of it
function showDrone() {
  const on = hovering();
  document.body.classList.toggle('drone', on);
  for (const b of document.querySelectorAll('[data-drone]')) { const mine = (b.dataset.drone === '1') === on; b.classList.toggle('active', mine); b.setAttribute('aria-pressed', mine); }
  for (const mark of [orbitCircle, orbitCenterDot]) if (on || !state.orbit) mark.remove(); else mark.addTo(map);
  $('orbitRText').textContent = on ? 'מרחק מהמטרה (מ׳)' : 'רדיוס המעגל (מ׳)';
  planeMarker.setWeights(on ? [5, 2.4] : [6.2, 3.4]); // the drone has more lines in the same size, so they are thinner
  if (state.platformLL) { const p = state.platformLL; planeMarker.setLatLng([p.lat, p.lon]).bringToFront(); tgtMarker.bringToFront(); }
}
$('droneOn').addEventListener('change', () => { showDrone(); showVals(); });
for (const b of document.querySelectorAll('[data-drone]')) b.addEventListener('click', () => { if ((b.dataset.drone === '1') !== hovering()) $('droneOn').click(); });
showDrone(); showVals();

const swapSides = () => {
  $('app').classList.toggle('swapped');
  setTimeout(() => map.invalidateSize(), 50);
};
$('swap2').addEventListener('click', swapSides);

// The line between the two halves: drag to resize, double click for equal halves
const divider = $('divider');
const setCameraShare = (share) => {
  $('app').style.setProperty('--camera-share', Math.min(0.85, Math.max(0.15, share)));
  map.invalidateSize();
};
divider.addEventListener('pointerdown', (e) => { divider.setPointerCapture(e.pointerId); e.preventDefault(); });
divider.addEventListener('pointermove', (e) => {
  if (!divider.hasPointerCapture(e.pointerId)) return;
  const app = $('app').getBoundingClientRect();
  const cameraOnRight = $('camPane').getBoundingClientRect().left > $('mapPane').getBoundingClientRect().left;
  setCameraShare((cameraOnRight ? app.right - e.clientX : e.clientX - app.left) / app.width);
});
divider.addEventListener('dblclick', () => setCameraShare(0.5));
// + and -: zoom goes on smoothly while the button is pressed. A short click jumps one step
for (const [id, dir] of [['zoomIn', -1], ['zoomOut', 1]]) {
  const button = $(id);
  let downAt = 0;
  button.addEventListener('pointerdown', (e) => { button.setPointerCapture(e.pointerId); cancelZoomAnim(); zoomHeld = dir; downAt = performance.now(); });
  const up = () => {
    if (!zoomHeld) return;
    zoomHeld = 0;
    if (performance.now() - downAt < 200) zoomTo(clampFov(state.fov * Math.exp(dir * 0.35))); // a click: one step
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, up);
  button.addEventListener('click', (e) => { if (!e.detail) zoomTo(clampFov(state.fov * Math.exp(dir * 0.35))); }); // a screen reader or voice control: no pointer
  button.addEventListener('keydown', (e) => { if (e.code === 'Enter') { e.preventDefault(); zoomTo(clampFov(state.fov * Math.exp(dir * 0.35))); } });
}
function setStabMode(m) {
  stabMode = m;
  $('stab').value = m;
  state.lock = null;
}
$('orbitDir').addEventListener('change', () => { if (state.orbit) state.orbit.dir = orbitDirSign(); });
$('stab').addEventListener('change', (e) => setStabMode(e.target.value));
const showNorth = () => { $('north').hidden = !$('northOn').checked; };
$('northOn').addEventListener('change', showNorth);
showNorth();

// Tell the player when the connection drops, and when the map does not arrive
window.addEventListener('offline', () => setStatus(OFFLINE));
window.addEventListener('online', () => setStatus(''));

// ---------- התחלה ----------
// Quick-test URL parameters, e.g. ?cam=osmb&map=esri&t=6&fx=2
// Google sources never start from the URL: each load costs quota, so only a choice in the menu loads them
const startCam = qs.get('cam') && qs.get('cam') !== 'google3d' && CAM_SOURCES.find((s) => s.id === qs.get('cam') && s.ok) ? qs.get('cam') : 'world';
const startMap = qs.get('map') && qs.get('map') !== 'google2d' && MAP_SOURCES.find((s) => s.id === qs.get('map') && s.ok !== false) ? qs.get('map') : 'area';
const startT = Number(qs.get('t') ?? start.area);
if (['0', '2', '3'].includes(qs.get('fx'))) look.setMode(Number(qs.get('fx')));
$('camSource').value = startCam;
$('mapSource').value = startMap;
presetSel.value = String(AREAS[startT] ? startT : 0);
state.areaIdx = Number(presetSel.value);
pickRandomTarget();
round.reset();

await applyCamSource(startCam);
await applyMapSource(startMap);
await newScenario();

// לבדיקות מהקונסול של הדפדפן בלבד
window.__sim = { state, quality, declare, pointTo, newScenario, headingPitch, updateMap, offsetLL, groundPoint, Cesium };
