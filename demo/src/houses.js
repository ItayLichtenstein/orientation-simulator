// What belongs to one building: the test of a hit, and any house of the 3D world by a click on the map (the practice
// lists hold only some 300 houses of an area). The outlines are read from the same files as the camera's houses
import { WORLD } from './world.js';

const DEG = Math.PI / 180;
// Point-in-polygon on a local metric grid, with a margin in metres (footprints can be a few metres off the imagery)
const BUILDING_MARGIN_M = 2;
function place(lat, lon, poly) {
  const k = Math.cos(lat * DEG), m = 111320;
  const xy = poly.map(([la, lo]) => [(lo - lon) * m * k, (la - lat) * m]); // hit point at the origin
  let inside = false, dmin = Infinity;
  for (let i = 0, j = xy.length - 1; i < xy.length; j = i++) {
    const [x1, y1] = xy[j], [x2, y2] = xy[i];
    if ((y1 > 0) !== (y2 > 0) && 0 < (x2 - x1) * (0 - y1) / (y2 - y1) + x1) inside = !inside;
    const dx = x2 - x1, dy = y2 - y1, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / L2)) : 0;
    dmin = Math.min(dmin, Math.hypot(x1 + t * dx, y1 + t * dy));
  }
  return { inside, dmin }; // dmin: metres to the nearest wall
}
export function inBuilding(lat, lon, poly, margin = BUILDING_MARGIN_M) {
  const { inside, dmin } = place(lat, lon, poly);
  return inside || dmin <= margin;
}

const SIZE = 40075016.68 / 65536; // one square of the data, in map metres; the outlines count from its north-west corner
const mapX = (lon) => (lon + 180) / 360 * 65536, mapY = (lat) => (1 - Math.asinh(Math.tan(lat * DEG)) / Math.PI) / 2 * 65536;
const toLL = (x, y) => [Math.atan(Math.sinh(Math.PI * (1 - y / 32768))) / DEG, x / 65536 * 360 - 180];

async function housesOf(set, x, y) {
  const r = await fetch(`${WORLD}/data/${set}/16/${x}/${y}.json`);
  if (!r.ok) return [];
  const { height, shift, outline = {}, added = [] } = await r.json();
  const first = height.length - (added?.length ?? 0); // before them: the houses of the map square, most with an outline of ours
  return height.flatMap((h, i) => {
    const o = outline?.[i] ?? added?.[i - first];
    if (h < 0 || !o) return [];
    const ring = Array.isArray(o[0][0]) ? o[0] : o, at = (px, py) => toLL(x + px / SIZE, y + py / SIZE);
    const [la, lo] = at(0, 0), [sla, slo] = at(shift[2 * i], shift[2 * i + 1]);
    return [{ h, poly: ring.map(([px, py]) => at(px, py)), lean: [sla - la, slo - lo] }]; // lean: from the house to its roof in the photo
  });
}

// Points of a grid over a house, only those inside it
function gridIn({ poly }, n = 12) {
  const la = poly.map((p) => p[0]), lo = poly.map((p) => p[1]), [a, b, c, d] = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)], out = [];
  for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) { const p = [a + (b - a) * i / n, c + (d - c) * j / n]; if (inBuilding(...p, poly, 0)) out.push(p); }
  return out;
}
// The same rule as tools/join_houses.py, without its look at the photo: two outlines on the same ground, or two of the same
// height with a common wall of 3 m, are seen as one building
function isOne(a, b) {
  for (const [p, q] of [[a, b], [b, a]]) { const grid = gridIn(p); if (grid.filter((g) => inBuilding(...g, q.poly, 0)).length > 0.3 * grid.length) return true; }
  if (Math.abs(a.h - b.h) > 0.15) return false;
  let metres = 0;
  a.poly.forEach(([la, lo], i) => {
    const [la2, lo2] = a.poly[(i + 1) % a.poly.length], long = Math.hypot((la2 - la) * 111320, (lo2 - lo) * 111320 * Math.cos(la * DEG)), n = Math.ceil(long * 2);
    for (let k = 0; k < n; k++) if (inBuilding(la + (la2 - la) * (k + 0.5) / n, lo + (lo2 - lo) * (k + 0.5) / n, b.poly, 0.3)) metres += long / n;
  });
  return metres >= 3;
}

// The house whose roof is at a point of the map's photo, as in areas.json; null = no house there, or no data
export async function houseAt(set, lat, lon) {
  try {
    const x = mapX(lon), y = mapY(lat), near = 0.2, squares = new Set(); // a house over the edge of a square is in one of the two
    for (const dx of [-near, near]) for (const dy of [-near, near]) squares.add(`${Math.floor(x + dx)}/${Math.floor(y + dy)}`);
    const all = (await Promise.all([...squares].map((s) => housesOf(set, ...s.split('/').map(Number))))).flat();
    const here = all.filter((b) => inBuilding(lat - b.lean[0], lon - b.lean[1], b.poly, 0)).sort((a, b) => b.h - a.h)[0];
    if (!here) return null;
    // The point of the target: the one furthest from the walls
    const t = gridIn(here).map((p) => ({ p, room: place(...p, here.poly).dmin })).sort((a, b) => b.room - a.room)[0];
    const at = t?.p ?? [lat - here.lean[0], lon - here.lean[1]];
    const also = all.filter((b) => b !== here && Math.abs(b.poly[0][0] - at[0]) < 0.003 && Math.abs(b.poly[0][1] - at[1]) < 0.003 && isOne(here, b)).map((b) => b.poly);
    return { t: at, poly: here.poly, h: here.h || 8, mark: [at[0] + here.lean[0], at[1] + here.lean[1]], ...(also.length && { also }) };
  } catch { return null; }
}
