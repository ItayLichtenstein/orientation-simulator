// 3D buildings for the camera view, no key needed: Microsoft footprints extruded to an estimated height.
// Walls get a plain neutral colour; roofs are textured from an Esri World Imagery mosaic of the area.
// The ortho roof still contains leaning facades, so this only partly fixes the "smeared" look.

const TILE_Z = 18; // Esri zoom for the roof mosaic (~0.5 m per pixel)
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
const FLOOR_M = 3.1;

// Deterministic pseudo-random 0..1 from a footprint (so a building keeps its height between runs)
function hash01(lat, lon) {
  const s = Math.sin(lat * 12.9898e3 + lon * 78.233e3) * 43758.5453;
  return s - Math.floor(s);
}
// No heights in the footprints: guess floors from the footprint area, with some variation
function estimateHeight(areaM2, lat, lon) {
  const base = areaM2 < 60 ? 1 : areaM2 < 150 ? 2 : areaM2 < 400 ? 3 : areaM2 < 900 ? 4 : 5;
  const floors = Math.max(1, Math.min(8, base + Math.floor(hash01(lat, lon) * 3) - 1));
  return floors * FLOOR_M + 0.8; // + parapet
}

function ringAreaM2(ring) {
  const lat0 = ring[0][0], k = Math.cos((lat0 * Math.PI) / 180), m = 111320;
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const x1 = ring[j][1] * m * k, y1 = ring[j][0] * m, x2 = ring[i][1] * m * k, y2 = ring[i][0] * m;
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

const lon2px = (lon, n) => ((lon + 180) / 360) * n * 256;
const lat2px = (lat, n) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256;
};

// Stitch Esri tiles covering [lat0±dLat, lon0±dLon] into one canvas
async function buildMosaic(lat0, lon0, radiusM) {
  const n = 2 ** TILE_Z;
  const dLat = (radiusM / 111320), dLon = radiusM / (111320 * Math.cos((lat0 * Math.PI) / 180));
  const px0 = lon2px(lon0 - dLon, n), px1 = lon2px(lon0 + dLon, n);
  const py0 = lat2px(lat0 + dLat, n), py1 = lat2px(lat0 - dLat, n);
  const tx0 = Math.floor(px0 / 256), tx1 = Math.floor(px1 / 256), ty0 = Math.floor(py0 / 256), ty1 = Math.floor(py1 / 256);
  const canvas = document.createElement('canvas');
  canvas.width = (tx1 - tx0 + 1) * 256;
  canvas.height = (ty1 - ty0 + 1) * 256;
  const ctx = canvas.getContext('2d');
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push([tx, ty]);
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const [tx, ty] = jobs[next++];
      await new Promise((res) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => { ctx.drawImage(img, (tx - tx0) * 256, (ty - ty0) * 256); res(); };
        img.onerror = res; // a missing tile stays blank
        img.src = `${ESRI}/${TILE_Z}/${ty}/${tx}`;
      });
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  // Linear mapping from local east/north metres (around lat0/lon0) to texture uv
  const W = canvas.width, H = canvas.height, R = 6378137;
  const cx = lon2px(lon0, n) - tx0 * 256, cy = lat2px(lat0, n) - ty0 * 256;
  const pxPerM = (n * 256) / (2 * Math.PI * R) / Math.cos((lat0 * Math.PI) / 180); // Web Mercator scale at lat0
  return { canvas, u0: cx / W, v0: cy / H, dudx: pxPerM / W, dvdy: -pxPerM / H };
}

const ROOF_SHADER = `
czm_material czm_getMaterial(czm_materialInput materialInput) {
  czm_material m = czm_getDefaultMaterial(materialInput);
  vec3 d = -materialInput.positionToEyeEC - centerEC;
  vec2 uv = vec2(u0 + dot(d, eastEC) * dudx, v0 + dot(d, northEC) * dvdy);
  m.diffuse = texture(image, vec2(uv.x, flipV > 0.5 ? 1.0 - uv.y : uv.y)).rgb;
  return m;
}`;

// Load and show the buildings of one area. Returns { destroy() }.
export async function showBuildings3D(Cesium, viewer, { url, lat0, lon0, radiusM, terrain, onStatus }) {
  const scene = viewer.scene;
  onStatus?.('טוען בניינים בתלת־ממד…');
  const [rings, mosaic] = await Promise.all([fetch(url).then((r) => r.json()), buildMosaic(lat0, lon0, radiusM)]);

  // Ground height under each building (one batch request to the terrain)
  const cartos = rings.map((r) => {
    const la = r.reduce((s, p) => s + p[0], 0) / r.length, lo = r.reduce((s, p) => s + p[1], 0) / r.length;
    return Cesium.Cartographic.fromDegrees(lo, la);
  });
  try { await Cesium.sampleTerrainMostDetailed(terrain, cartos); } catch { /* flat */ }

  const walls = [], roofs = [];
  rings.forEach((ring, i) => {
    const ground = cartos[i].height || 0;
    const h = estimateHeight(ringAreaM2(ring), ring[0][0], ring[0][1]);
    const hierarchy = new Cesium.PolygonHierarchy(Cesium.Cartesian3.fromDegreesArray(ring.flatMap((p) => [p[1], p[0]])));
    const grey = 0.62 + hash01(ring[0][1], ring[0][0]) * 0.18;
    walls.push(new Cesium.GeometryInstance({
      geometry: new Cesium.PolygonGeometry({
        polygonHierarchy: hierarchy, height: ground - 3, extrudedHeight: ground + h, closeTop: false, closeBottom: false,
        vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
      }),
      attributes: { color: Cesium.ColorGeometryInstanceAttribute.fromColor(new Cesium.Color(grey, grey * 0.98, grey * 0.95, 1)) },
    }));
    roofs.push(new Cesium.GeometryInstance({
      geometry: new Cesium.PolygonGeometry({
        polygonHierarchy: hierarchy, height: ground + h, perPositionHeight: false,
        vertexFormat: Cesium.MaterialAppearance.MaterialSupport.BASIC.vertexFormat,
      }),
    }));
  });

  const material = new Cesium.Material({
    fabric: {
      uniforms: {
        image: mosaic.canvas, centerEC: new Cesium.Cartesian3(), eastEC: new Cesium.Cartesian3(), northEC: new Cesium.Cartesian3(),
        u0: mosaic.u0, v0: mosaic.v0, dudx: mosaic.dudx, dvdy: mosaic.dvdy, flipV: 1,
      },
      source: ROOF_SHADER,
    },
  });
  const wallPrim = scene.primitives.add(new Cesium.Primitive({
    geometryInstances: walls, appearance: new Cesium.PerInstanceColorAppearance({ flat: false, translucent: false }), asynchronous: true,
  }));
  const roofPrim = scene.primitives.add(new Cesium.Primitive({
    geometryInstances: roofs, appearance: new Cesium.MaterialAppearance({ material, flat: true, translucent: false, materialSupport: Cesium.MaterialAppearance.MaterialSupport.BASIC }), asynchronous: true,
  }));

  // Keep the roof texture mapping in eye coordinates (computed in double precision on the CPU every frame)
  const centerWC = Cesium.Cartesian3.fromDegrees(lon0, lat0, 0);
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(centerWC);
  const eastWC = Cesium.Matrix4.multiplyByPointAsVector(enu, Cesium.Cartesian3.UNIT_X, new Cesium.Cartesian3());
  const northWC = Cesium.Matrix4.multiplyByPointAsVector(enu, Cesium.Cartesian3.UNIT_Y, new Cesium.Cartesian3());
  const update = () => {
    const v = scene.camera.viewMatrix, u = material.uniforms;
    Cesium.Matrix4.multiplyByPoint(v, centerWC, u.centerEC);
    Cesium.Matrix4.multiplyByPointAsVector(v, eastWC, u.eastEC);
    Cesium.Matrix4.multiplyByPointAsVector(v, northWC, u.northEC);
  };
  const remove = scene.preRender.addEventListener(update); // runs after the main loop has set the camera
  onStatus?.('');
  return {
    count: rings.length,
    material,
    destroy() {
      remove();
      scene.primitives.remove(wallPrim);
      scene.primitives.remove(roofPrim);
    },
  };
}
