// The real game with the 3D engine: node tools/phone-delay.mjs [demo folder] game   (a heavy job, no aerial photo is loaded)
// From the tilt to the camera step, and from the step to the frame in which the engine draws it
export async function game({ page, until, sleep, show, setup, address }) {
  const g = await page(`${address}/?nophoto`);
  await until(g, "window.__sim && !document.querySelector('[data-play=game]').disabled", 30000);
  await g.run("sessionStorage.setItem('simulator-phone-offered', '1'); document.querySelector('[data-kind=game]').click(); document.querySelector('[data-play=game]').click()");
  await sleep(300);
  await g.run("document.getElementById('phoneOffer').open && document.querySelector('#phoneOffer button[value]:not([value=phone])').click()");
  await until(g, "document.getElementById('start').hidden || !!document.querySelector('iframe.world')?.contentWindow?.droneWorld", 40000);
  await until(g, "/^\\d\\d:\\d\\d$/.test(document.getElementById('timer').textContent)", 40000);
  console.log('game started', await g.run("document.getElementById('timer').textContent"));
  await g.run(`(() => { const w = document.querySelector('iframe.world').contentWindow, set = w.droneWorld.setView;
    window.wall = () => performance.timeOrigin + performance.now(); window.views = []; window.draws = []; window.frames = 0; let fresh = false;
    w.droneWorld.setView = (v) => { set(v); views.push([wall(), v.heading, frames]); fresh = true; };
    const P = w.WebGL2RenderingContext.prototype;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced']) { const f = P[k]; P[k] = function (...a) { if (fresh) { fresh = false; draws.push([wall(), frames]); } return f.apply(this, a); }; }
    const count = () => { frames++; requestAnimationFrame(count); }; requestAnimationFrame(count);
    window.moved = (from) => { const i = views.findIndex((v, i) => i > 1 && v[0] > from && Math.abs(v[1] - views[i - 1][1]) > 3 * Math.abs(views[1][1] - views[0][1]) + 2e-5); if (i < 0) return null; const d = draws.find((x) => x[0] >= views[i][0]); return [views[i][0] - from, d ? d[0] - views[i][0] : null, d ? d[1] - views[i][2] : null]; }; })()`);
  await sleep(1500);
  const dt = await g.run('{ const v = views.splice(0); draws.splice(0); v.slice(1).map((x, i) => x[0] - v[i][0]) }');
  console.log('frame of the game, ms', show(dt));
  const key = (t) => `(() => { dispatchEvent(new KeyboardEvent('${t}', { code: 'ArrowRight' })); return wall(); })()`;
  const test = async (name, start, stop, times) => {
    const step = [], draw = [], late = [];
    for (let i = 0; i < times; i++) {
      await g.run('views.splice(0); draws.splice(0)'); await sleep(150 + Math.random() * 40);
      const t = await start(); await sleep(350); await stop(); const r = await g.run(`moved(${t})`); await sleep(250);
      if (r) { step.push(r[0]); if (r[1] !== null) { draw.push(r[1]); late.push(r[2]); } }
    }
    console.log(`${name}: to the camera step ${show(step)}, step to drawing ${show(draw)} ms, frames late ${show(late)}, seen ${step.length}/${times}`);
  };
  await test('arrow keys', () => g.run(key('keydown')), () => g.run(key('keyup')), 15);
  await g.run("document.querySelector('.bar [data-dialog=phone], [data-dialog=phone]').click()");
  await until(g, "!!document.querySelector('#phone .qr').dataset.url");
  const phone = await page(await g.run("document.querySelector('#phone .qr').dataset.url"), setup);
  await until(phone, '!!window.sensor'); await sleep(700); await phone.run("document.getElementById('go').click()");
  await until(g, "document.body.classList.contains('phoneOn')"); await until(g, "!document.getElementById('phone').open"); await sleep(1500);
  await test('phone', () => phone.run('new Promise((done) => { window.angle = () => { window.angle = () => 20; done(wall()); return 20; }; })'), () => phone.run('window.angle = () => 0'), 15);
  const press = (id, type) => phone.run(`Element.prototype.setPointerCapture = () => {}; document.getElementById('${id}').dispatchEvent(new PointerEvent('${type}', { pointerId: 1 }))`);
  const fov = () => g.run('__sim.state.fov');
  const f0 = await fov(); await press('in', 'pointerdown'); await sleep(600); await press('in', 'pointerup'); await sleep(200); const f1 = await fov(); await sleep(300);
  console.log(f1 < f0 && f1 === await fov() ? 'ok   ' : 'FAIL', 'zoom from the phone in the game', f0.toFixed(3), f1.toFixed(3));
  await press('fire', 'pointerdown'); await sleep(400); console.log(await g.run('__sim.state.stopped || !document.getElementById("result").hidden') ? 'ok   ' : 'FAIL', 'declare from the phone in the game');
}
