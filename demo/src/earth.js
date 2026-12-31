// Points on the earth, the way Cesium computes them (its names, its formulas, WGS84): what the game needs when the camera
// shows our own world. Cesium itself is large, so it loads only for the other camera sources (main.js, startCesium)
const A = 6378137, B = 6356752.3142451793, RAD = Math.PI / 180;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (v) => { const m = Math.hypot(v.x, v.y, v.z); return { x: v.x / m, y: v.y / m, z: v.z / m }; };
const vector = (v) => new Cartesian3(v.x, v.y, v.z);
const normalAt = (p) => unit({ x: p.x / (A * A), y: p.y / (A * A), z: p.z / (B * B) });

class Cartesian2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
class Cartesian3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  static fromDegrees(lon, lat, height = 0) {
    const cos = Math.cos(lat * RAD), n = unit({ x: cos * Math.cos(lon * RAD), y: cos * Math.sin(lon * RAD), z: Math.sin(lat * RAD) });
    const k = { x: A * A * n.x, y: A * A * n.y, z: B * B * n.z }, gamma = Math.sqrt(n.x * k.x + n.y * k.y + n.z * k.z);
    return new Cartesian3(k.x / gamma + n.x * height, k.y / gamma + n.y * height, k.z / gamma + n.z * height);
  }
  static distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
  static normalize(v) { return vector(unit(v)); }
}
const Cartographic = {
  fromDegrees: (lon, lat, height = 0) => ({ longitude: lon * RAD, latitude: lat * RAD, height }),
  fromCartesian(p) {
    // The nearest point on the surface, by Newton's method
    const x2 = (p.x / A) ** 2, y2 = (p.y / A) ** 2, z2 = (p.z / B) ** 2, ratio = Math.sqrt(1 / (x2 + y2 + z2));
    const near = { x: p.x * ratio, y: p.y * ratio, z: p.z * ratio };
    let lambda = (1 - ratio) * Math.hypot(p.x, p.y, p.z) / Math.hypot(2 * near.x / (A * A), 2 * near.y / (A * A), 2 * near.z / (B * B)), mx, mz, step = 0;
    for (let i = 0; i < 50; i++) {
      lambda -= step;
      mx = 1 / (1 + lambda / (A * A)); mz = 1 / (1 + lambda / (B * B));
      const f = (x2 + y2) * mx * mx + z2 * mz * mz - 1;
      if (Math.abs(f) < 1e-12) break;
      step = f / (-2 * ((x2 + y2) * mx ** 3 / (A * A) + z2 * mz ** 3 / (B * B)));
    }
    const s = { x: p.x * mx, y: p.y * mx, z: p.z * mz }, n = normalAt(s), h = { x: p.x - s.x, y: p.y - s.y, z: p.z - s.z };
    return { longitude: Math.atan2(n.y, n.x), latitude: Math.asin(n.z), height: Math.sign(h.x * p.x + h.y * p.y + h.z * p.z) * Math.hypot(h.x, h.y, h.z) };
  },
};
// A frame is {e, n, u, o}: east, north and up at a point, and the point. "inverse" goes into it instead of out of it
const Transforms = { eastNorthUpToFixedFrame(o) { const u = normalAt(o), e = unit({ x: -o.y, y: o.x, z: 0 }); return { e, n: cross(u, e), u, o }; } };
const out = ({ e, n, u }, v) => new Cartesian3(e.x * v.x + n.x * v.y + u.x * v.z, e.y * v.x + n.y * v.y + u.y * v.z, e.z * v.x + n.z * v.y + u.z * v.z);
class Matrix4 {
  static inverseTransformation(frame) { return { ...frame, inverse: true }; }
  static multiplyByPointAsVector(frame, v) { return out(frame, v); }
  static multiplyByPoint(frame, p) {
    const { e, n, u, o } = frame;
    if (!frame.inverse) { const v = out(frame, p); return new Cartesian3(v.x + o.x, v.y + o.y, v.z + o.z); }
    const d = { x: p.x - o.x, y: p.y - o.y, z: p.z - o.z }, along = (a) => a.x * d.x + a.y * d.y + a.z * d.z;
    return new Cartesian3(along(e), along(n), along(u));
  }
}
class Ellipsoid { constructor(x, y, z) { this.radii = { x, y, z }; } }
class Ray {
  constructor(origin, direction) { this.origin = origin; this.direction = direction; }
  static getPoint({ origin: o, direction: d }, t) { return new Cartesian3(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t); }
}
const IntersectionTests = {
  rayEllipsoid({ origin: o, direction: d }, { radii: r }) {
    const q = [o.x / r.x, o.y / r.y, o.z / r.z], w = [d.x / r.x, d.y / r.y, d.z / r.z], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const a = dot(w, w), b = dot(q, w), c = dot(q, q) - 1, inside = b * b - a * c;
    if (c > 0 && (b >= 0 || inside < 0)) return undefined;
    const root = Math.sqrt(inside), far = (-b + root) / a;
    return c > 0 ? { start: c / (-b + root), stop: far } : { start: 0, stop: far };
  },
};
// Distance along the surface (Vincenty)
class EllipsoidGeodesic {
  constructor(a, b) {
    const f = (A - B) / A, u1 = Math.atan((1 - f) * Math.tan(a.latitude)), u2 = Math.atan((1 - f) * Math.tan(b.latitude)), l = b.longitude - a.longitude;
    const s1 = Math.sin(u1), c1 = Math.cos(u1), s2 = Math.sin(u2), c2 = Math.cos(u2);
    let lambda = l, before, sinS, cosS, sigma, cos2A, cosM;
    for (let i = 0; i < 100; i++) {
      const sl = Math.sin(lambda), cl = Math.cos(lambda);
      sinS = Math.hypot(c2 * sl, c1 * s2 - s1 * c2 * cl);
      if (!sinS) { this.surfaceDistance = 0; return; }
      cosS = s1 * s2 + c1 * c2 * cl; sigma = Math.atan2(sinS, cosS);
      const sinA = c1 * c2 * sl / sinS; cos2A = 1 - sinA * sinA; cosM = cos2A ? cosS - 2 * s1 * s2 / cos2A : 0;
      const C = f / 16 * cos2A * (4 + f * (4 - 3 * cos2A));
      before = lambda; lambda = l + (1 - C) * f * sinA * (sigma + C * sinS * (cosM + C * cosS * (2 * cosM * cosM - 1)));
      if (Math.abs(lambda - before) < 1e-12) break;
    }
    const k = cos2A * (A * A - B * B) / (B * B), P = 1 + k / 16384 * (4096 + k * (-768 + k * (320 - 175 * k))), Q = k / 1024 * (256 + k * (-128 + k * (74 - 47 * k)));
    this.surfaceDistance = B * P * (sigma - Q * sinS * (cosM + Q / 4 * (cosS * (2 * cosM * cosM - 1) - Q / 6 * cosM * (4 * sinS * sinS - 3) * (4 * cosM * cosM - 3))));
  }
}
export const Earth = { Cartesian2, Cartesian3, Cartographic, Transforms, Matrix4, Ellipsoid, Ray, IntersectionTests, EllipsoidGeodesic, defined: (v) => v !== undefined && v !== null, Math: { toDegrees: (r) => r / RAD } };
