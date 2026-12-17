// Runs in an empty page of the site. A = {world, houses} and LOW (the flattest angle of the area, in degrees) come before it.
// Looks at every house from 12 sides at three angles, and asks the 3D world itself what is in the middle of the picture.
// Prints a line for each house: how many of the 12 looks met that house (v) and any building (b)
(async () => {
  const out = (m) => webkit.messageHandlers.out.postMessage(String(m));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frames = (n) => new Promise((r) => { const f = () => (n-- ? requestAnimationFrame(f) : r()); f(); });
  document.body.innerHTML = '<iframe style="position:fixed;left:0;top:0;width:480px;height:480px;border:0"></iframe>';
  const frame = document.querySelector('iframe');
  frame.src = `/world/?embed=1&roofs=1&set=${A.world.set}&photo=${A.world.photo}`;
  let world;
  while (!(world = frame.contentWindow.droneWorld)) await wait(300);
  world.setSensor('off', {});
  const DEG = Math.PI / 180;
  let first = true;
  for (const b of A.houses) {
    const [lat, lon] = b.t, k = 111320 * Math.cos(lat * DEG);
    const on = (p) => { // the same rule as inBuilding in src/main.js
      let inside = false, near = Infinity;
      const q = b.poly.map(([la, lo]) => [(lo - p.lon) * k, (la - p.lat) * 111320]);
      for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const [x1, y1] = q[j], [x2, y2] = q[i], dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
        if ((y1 > 0) !== (y2 > 0) && 0 < (x2 - x1) * (0 - y1) / (y2 - y1) + x1) inside = !inside;
        const t = L ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / L)) : 0;
        near = Math.min(near, Math.hypot(x1 + t * dx, y1 + t * dy));
      }
      return inside || near <= 2;
    };
    const look = (side, down) => world.setView({ lat: lat + Math.cos(side) * 2000 / 111320, lon: lon + Math.sin(side) * 2000 / k, height: b.h + 2000 * Math.tan(down), heading: side + Math.PI, pitch: -down, fov: 0.1 });
    world.setArea(lat, lon);
    look(0, 45 * DEG);
    for (let i = 0; i < 200 && world.getProgress() < 0.97; i++) await wait(100);
    await wait(first ? 4000 : 60);
    first = false;
    const line = { n: b.n, prog: +world.getProgress().toFixed(2) };
    for (const [name, down] of [['L', LOW], ['55', 55], ['75', 75]]) {
      let house = 0, building = 0;
      for (let side = 0; side < 12; side++) {
        look(side * Math.PI / 6, down * DEG);
        await frames(2);
        const p = world.pick();
        if (p?.onBuilding) { building++; if (on(p)) house++; }
      }
      line[`v${name}`] = house; line[`b${name}`] = building;
    }
    out(`R ${JSON.stringify(line)}`);
  }
  out('DONE');
})();
