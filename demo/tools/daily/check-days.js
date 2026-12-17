// Plays the challenge of the days in DAYS (dates, a line that comes before this one) at both levels in the real game, in a page of the site that has no other
// visitor. For every target: is the house in the middle of the picture from 12 places on the real circle of the flight,
// and does the game itself say it is the right house. Nothing is sent to the tables
(async () => {
  const out = (m) => webkit.messageHandlers.out.postMessage(String(m));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const until = async (f, n = 900) => { for (let k = 0; k < n && !f(); k++) await wait(100); return !!f(); };
  const key = (code) => { for (const type of ['keydown', 'keyup']) document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true })); };
  const real = fetch, Format = Intl.DateTimeFormat;
  let today = DAYS[0], failed = 0, count = 0, before = null;
  window.fetch = (u, o) => (String(u).includes('/api/') ? Promise.resolve(Response.json({ top: [], mine: null })) : real(u, o));
  Intl.DateTimeFormat = function (l, o) { return l === 'en-CA' ? { format: () => today } : new Format(l, o); };
  localStorage.setItem('simulator-coach', '1');
  await until(() => window.__sim);
  const { state, offsetLL, Cesium } = __sim;
  for (today of DAYS) for (const level of ['regular', 'pro']) {
    localStorage.removeItem('simulator-daily');
    $(`[data-level=${level}]`).click();
    $('[data-play=daily]').click();
    for (let i = 0; i < 5; i++) {
      if (!await until(() => state.startTime && !state.preparing && !state.stopped && state.target !== before)) { out(`FAIL ${today} ${level} ${i + 1} did not start`); failed++; break; }
      const world = [...document.querySelectorAll('iframe')].at(-1).contentWindow.droneWorld;
      const t = before = state.target, o = state.orbit;
      const k = 111320 * Math.cos(t.lat * Math.PI / 180);
      // By the flat map of the 3D world. The round earth of Cesium is 8 metres off at this distance: the house next door
      const aim = () => {
        const east = (t.lon - state.platformLL.lon) * k, north = (t.lat - state.platformLL.lat) * 111320;
        const pitch = -Math.atan2(state.platformLL.h - state.targetH - t.h, Math.hypot(east, north));
        Object.assign(state, { heading: Math.atan2(east, north), pitch, lock: null, slew: null, fov: 0.1 });
        return pitch;
      };
      let seen = 0, flattest = 90;
      const onHouse = () => { const hit = world.pick(); return hit?.onBuilding && Math.hypot((hit.lat - t.lat) * 111320, (hit.lon - t.lon) * k) < 8; };
      aim(); await wait(700);
      for (let a = 0; a < 12; a++) {
        o.angle = a * Math.PI / 6;
        const p = offsetLL(o.center.lat, o.center.lon, o.angle, o.radius);
        state.platformLL = { ...p, h: state.platformLL.h };
        state.platform = Cesium.Cartesian3.fromDegrees(p.lon, p.lat, state.platformLL.h);
        flattest = Math.min(flattest, -aim() * 180 / Math.PI);
        // On a busy computer the picture comes late and the aircraft has moved on, so it looks again. A hidden house stays hidden
        let met = false;
        for (let n = 0; n < 25 && !met; n++) { aim(); await wait(60); met = onHouse(); }
        if (met) seen++;
      }
      for (let n = 0; n < 25; n++) { aim(); await wait(60); if (onHouse()) break; }
      key('Space');
      await until(() => !$('#result').hidden, 30);
      const said = $('#result h2').textContent, mark = $('#areaName').textContent;
      count++;
      const ok = seen >= 11 && said.includes('בול') && !!t.mark;
      if (!ok) failed++;
      out(`${ok ? 'ok  ' : 'FAIL'} ${today} ${level} ${i + 1} ${mark} seen ${seen}/12 flattest ${flattest.toFixed(0)} "${said}" ${t.t ?? [t.lat, t.lon]}`);
      await wait(900); // the game ignores a press right after the result
      key('Enter');
      await wait(500);
    }
    $('#homeBtn').click();
    await wait(700);
  }
  out(`${count} targets, ${failed} failed`);
  out('DONE');
})();
