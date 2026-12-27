// All the features together, for practice-check.mjs: `start` without the 3D engine, `app` with it (a heavy job).
// Every step says what it saw, and a step that fails does not stop the others
export default function appRuns({ page, until, say, click, connect, lean, tap, same, sleep, ADDRESS, COMPUTER }) {
  const only = process.env.ONLY?.split(','); // the names of the steps to do
  const step = async (name, f) => { if (only && !only.includes(name)) return; try { await f(); } catch (e) { say(false, name, e.message.slice(0, 300)); } };
  const key = async (c, code, { hold = 60, repeat = 0 } = {}) => {
    const name = { Space: ' ', ArrowLeft: 'ArrowLeft', KeyW: 'w', KeyP: 'p' }[code] ?? code;
    const k = { key: name, code, windowsVirtualKeyCode: { Space: 32, Escape: 27, Enter: 13, ArrowLeft: 37, KeyW: 87, KeyP: 80 }[code], ...(name.length === 1 ? { text: name } : code === 'Enter' ? { text: '\r' } : {}) };
    const down = (more) => c.on('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...k, ...more });
    await down();
    for (let i = 0; i < repeat; i++) { await sleep(40); await down({ autoRepeat: true }); }
    await sleep(hold);
    await c.on('Input.dispatchKeyEvent', { type: 'keyUp', ...k, text: undefined });
    await sleep(150);
  };
  const mouse = async (c, selector) => {
    const [x, y] = await c.run(`(() => { const r = [...document.querySelectorAll('${selector}')].find((e) => e.offsetParent).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await c.on('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(200);
  };
  const windows = (c) => c.run("[...document.querySelectorAll('dialog[open]')].map((d) => d.id).join()");
  const clock = (c) => c.run("document.getElementById('timer').textContent");
  const stopped = (c) => c.run('window.__sim.state.stopped');
  const place = (c) => c.run('JSON.stringify([window.__sim.state.platform.x, window.__sim.state.platform.y])');
  const visible = (c, selector) => c.run(`!!document.querySelector('${selector}')?.checkVisibility()`);
  const home = async (w, h, scale = 1) => {
    const c = await page(`${ADDRESS}/?nophoto`, COMPUTER, w, h, scale);
    await until(c, "document.readyState === 'complete' && !!document.querySelector('#phone > .scroll') && !!window.__sim", 60000); await sleep(400);
    return c;
  };
  const running = (c, ms = 120000) => until(c, "/^\\d\\d:\\d\\d$/.test(document.getElementById('timer').textContent) && document.getElementById('start').hidden && window.__sim.state.startTime !== null", ms);
  const startNow = async (c, kind) => {
    await until(c, "!document.querySelector('[data-play]').disabled", 120000);
    await click(c, kind === 'training' ? '#tab-practice' : '#tab-compete'); if (kind !== 'training') await click(c, `[data-kind=${kind}]`);
    await sleep(200); await click(c, '#startPanel [data-play]'); await sleep(300);
  };

  // Which parts of the game cover each other
  const cross = "(() => { const r = ['#zoomLink', '#footprint', '#map .leaflet-control-zoom', '#zoomBar', '#declare', '#coach', '#north', '#hud', '#status', '#crosshair .box', '#actions'].map((s) => [s, document.querySelector(s)]).filter(([, e]) => e?.checkVisibility()).map(([s, e]) => [s, e.getBoundingClientRect()]); const bad = []; r.forEach(([s, a], i) => r.slice(i + 1).forEach(([t, b]) => { if (!(s === '#declare' || t === '#declare') && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) bad.push(s + ' ' + t); })); if (document.documentElement.scrollWidth > innerWidth) bad.push('wide'); return bad.join(); })()";

  async function start() {
    const c = await home(1440, 900);
    for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) await step(`start page ${w}`, async () => {
      await c.size(w, h, 2); await click(c, '#tab-compete'); await sleep(300);
      const size = await c.run("[...document.querySelectorAll('.kinds [data-kind]')].map((b) => { const r = b.getBoundingClientRect(); return [r.width, r.height].join('x'); }).join(' ')");
      say(new Set(size.split(' ')).size === 1, `${w}: game and daily are the same size`, size);
      for (const level of ['regular', 'pro']) { await click(c, `[data-level=${level}]`); say(await c.run("(() => { const n = document.querySelector('.levelNote'); return n.scrollWidth <= n.clientWidth; })()"), `${w}: the line under "${level}" fits`); }
      await click(c, '[data-level=regular]');
      say(!await visible(c, '#start .droneNote'), `${w}: no word about the drone in the game`);
      await click(c, '#tab-practice'); await sleep(200);
      say(await c.run("document.getElementById('start').scrollWidth <= innerWidth && !document.querySelector('#startPanel input[type=checkbox]')"), `${w}: training has no checkbox and nothing is cut`);
      say(await c.run("(() => { const n = document.querySelector('#start .moreLink'); return n.scrollWidth <= n.clientWidth; })()"), `${w}: the link of more settings fits`);
      if (w !== 1024) await c.picture(w === 390 ? 'start-390' : 'start-v2');
      await click(c, '#start .moreLink'); await sleep(200);
      const pair = await same(c, '#moreSettings [data-drone]'); say(!!pair, `${w}: plane and drone are the same size`, pair);
      say(await c.run("document.querySelector('#moreSettings [data-drone=\"0\"]').getAttribute('aria-pressed') === 'true' && (() => { const r = document.getElementById('moreSettings').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()"), `${w}: plane is chosen, and the window fits`);
      if (w !== 1024) await c.picture(w === 390 ? 'settings-390' : 'settings-v2');
      await click(c, '#moreSettings [data-drone="1"]');
      say(await c.run("document.getElementById('droneOn').checked && JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /droneOn/.test(localStorage[k])))).droneOn"), `${w}: the drone is chosen and remembered`);
      await key(c, 'Escape'); say(await windows(c) === '' && await visible(c, '#start .droneNote'), `${w}: Esc closes it, and the page says drone mode`);
      if (w === 390) await c.picture('start-390-drone');
      await click(c, '#moreSettings [data-drone="0"]');
    });
    await c.close();
  }

  async function app() {
    await step('slow network', async () => {
      const c = await page('about:blank', COMPUTER, 1440, 900, 1);
      await c.on('Network.enable'); await c.on('Network.setCacheDisabled', { cacheDisabled: true });
      await c.on('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: 200000, uploadThroughput: 90000 });
      await c.on('Page.navigate', { url: `${ADDRESS}/?nophoto` });
      const seen = []; const t0 = Date.now();
      while (Date.now() - t0 < 75000) {
        const s = await c.run("[...document.querySelectorAll('#startStep, #start .percent, #start .slow:not([hidden]) p')].map((e) => e.textContent.trim()).join(' ') + (document.querySelector('[data-play]')?.disabled ? ' [button off]' : ' [button on]')").catch(() => 'nothing yet');
        const short = s.replace(/\d+%/, '%'); if (seen.at(-1)?.short !== short) seen.push({ short, s, at: Math.round((Date.now() - t0) / 1000) });
        await sleep(1000);
      }
      await click(c, '#tab-practice'); await click(c, '#startPanel [data-play]'); await sleep(300); if (await windows(c)) await click(c, '#phoneOffer button[value=skip]');
      const t1 = Date.now(); let slow = 0; while (Date.now() - t1 < 100000 && !await c.run("document.getElementById('start').hidden")) { if (!slow && await visible(c, '#start .slow')) slow = Math.round((Date.now() - t1) / 1000); await sleep(500); }
      seen.push({ at: Math.round((Date.now() - t0) / 1000), s: `pressed start ${Math.round((Date.now() - t1) / 1000)} s ago: ${await c.run("document.getElementById('start').hidden") ? 'the game is on' : 'still loading'}, ${slow ? `"slower than usual" offered after ${slow} s` : 'no offer to go in'}` });
      say(true, 'slow network (1.6 Mbit, 400 ms)', seen.map((x) => `\n     ${x.at}s ${x.s}`).join('')); await c.close();
    });
    const c = await home(1440, 900);
    await c.run("localStorage.clear(), sessionStorage.clear()"); await c.on('Page.reload'); await sleep(2000);
    await until(c, "document.readyState === 'complete' && !!window.__sim", 60000);
    await step('training', async () => {
      await startNow(c, 'training');
      say(await windows(c) === 'phoneOffer', 'the phone is offered first', await windows(c));
      await key(c, 'Escape'); await sleep(300); say(await windows(c) === '' && await visible(c, '#start'), 'Esc on the offer: back to the start page');
      await startNow(c, 'training'); await running(c); await sleep(2500);
      const p0 = await place(c); await sleep(1000);
      say(await clock(c) === '00:00' && await visible(c, '#coach') && p0 !== await place(c), 'the clock waits for the first instructions, and the aircraft flies', await clock(c));
      for (const [w, h] of [[1024, 768], [1440, 900]]) {
        await c.size(w, h, 1); await sleep(600); const bad = await c.run(cross);
        say(!bad && await visible(c, '#coach'), `${w}: the strip covers nothing`, bad); await c.picture(`strip-${w}`);
        await click(c, '#bar [data-dialog=brief]'); await sleep(200);
        say(await c.run("(() => { const d = document.getElementById('brief'), r = d.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && d.scrollHeight <= d.clientHeight + 1 && [...d.querySelectorAll('li, li *:not(.trap)')].every((e) => { const x = e.getBoundingClientRect(); return x.left >= r.left - 1 && x.right <= r.right + 1; }); })()"), `${w}: the card fits without scrolling`); await c.picture(`card-${w}`);
        await key(c, 'Escape');
      }
      await until(c, "!document.getElementById('coachNet').hidden", 12000); say(true, 'the arrows came');
      await key(c, 'Escape'); say(await windows(c) === 'pause', 'pause over the arrows'); await key(c, 'Escape'); say(await windows(c) === '', 'Esc closes the pause');
      for (const id of ['brief', 'phone', 'report']) {
        await c.run(`[...document.querySelectorAll('#bar [data-dialog=${id}]')][0].click()`); await sleep(200); const one = await windows(c);
        await key(c, 'KeyP'); await key(c, 'Space'); const two = await windows(c);
        await key(c, 'Escape'); say(one === id && two === id && await windows(c) === '' && !await stopped(c), `${id} over the arrows: P and Space do nothing, Esc closes only it`, [one, two, await windows(c)].join(' | '));
      }
      await key(c, 'ArrowLeft', { hold: 1500 }); say(!await visible(c, '#coachNet'), 'the arrows go with the first movement');
      say(await clock(c) === '00:00', 'moved but not zoomed: still waiting');
      await key(c, 'KeyW', { hold: 1500 }); await sleep(2500); say(await clock(c) !== '00:00', 'after both the clock runs', await clock(c));
    });
    await step('Space', async () => {
      for (const selector of ['#footprint', '#pauseBtn']) { await c.run(`document.querySelector('${selector}').focus()`); await key(c, 'Space'); say(!await stopped(c), `Space on ${selector} does not declare`, await windows(c)); if (await windows(c)) await key(c, 'Escape'); await c.run('document.activeElement.blur()'); }
      await click(c, '#bar [data-dialog=settings]'); await sleep(200);
      const was = await c.run("document.getElementById('northOn').checked"); await c.run("document.getElementById('northOn').focus()"); await key(c, 'Space');
      say(!await stopped(c) && was !== await c.run("document.getElementById('northOn').checked"), 'Space on a checkbox only switches it'); await key(c, 'Space');
      await c.run("(() => { const d = document.createElement('details'); d.id = 'tryIt'; d.innerHTML = '<summary>x</summary>y'; document.getElementById('settings').append(d); d.firstChild.focus(); })()"); await key(c, 'Space');
      say(!await stopped(c) && await c.run("document.getElementById('tryIt').open"), 'Space on a summary only opens it'); await c.run("document.getElementById('tryIt').remove()");
      const pair = await same(c, '#settings [data-drone]'); say(!!pair, 'plane and drone in the settings are the same size', pair);
      await key(c, 'Escape'); say(await windows(c) === '', 'Esc closes the settings and does not pause');
      await mouse(c, '#pauseBtn'); await key(c, 'Escape'); say(await windows(c) === '', 'pause with the mouse, Esc');
      await mouse(c, '#footprint'); await mouse(c, '#footprint'); await key(c, 'Space', { repeat: 8 }); await sleep(400);
      say(await stopped(c) && await visible(c, '#result'), 'after the mouse Space declares, and a long press does not press the card', await c.run('document.activeElement.tagName + document.activeElement.id'));
      await key(c, 'Enter'); await running(c, 60000); await sleep(1000); const a = await clock(c); await sleep(1500); say(!await stopped(c) && a !== await clock(c), 'Enter: the next target, the clock runs at once');
    });
    await step('zoom link', async () => {
      const zoom = () => c.run("+document.querySelector('#map .leaflet-control-scale-line').textContent.replace(/[^\\d.]/g, '')");
      await mouse(c, '#zoomLink'); await sleep(600); const a = await zoom(); await key(c, 'KeyW', { hold: 1500 }); await sleep(600); const b = await zoom();
      say(a !== b && await c.run("document.getElementById('zoomLink').getAttribute('aria-pressed') === 'true'"), 'the map follows the camera', `${a} ${b}`);
      await key(c, 'Escape'); await key(c, 'Escape'); say(await c.run("document.getElementById('zoomLink').getAttribute('aria-pressed') === 'true'"), 'and stays so after a pause');
    });
    await step('1024', async () => {
      await c.size(1024, 768, 1); await sleep(800);
      const at1024 = await c.run(cross); await c.size(1440, 900, 1); await sleep(500); const at1440 = await c.run(cross);
      say(!at1024 && !at1440, 'nothing covers another at 1024 and 1440', at1024 + at1440);
    });
    let p;
    await step('phone and drone', async () => {
      await click(c, '#bar [data-dialog=phone]'); p = await connect(c);
      say(await p.run("document.getElementById('center').textContent.trim()") === 'איפוס מצב סטיק', 'the name of the button on the phone');
      await click(c, '.practiceGo'); await sleep(500); const t = await clock(c); await key(c, 'KeyP'); await key(c, 'Space'); await sleep(1500);
      say(/practice/.test(await windows(c)) && t === await clock(c) && !await stopped(c), 'practice over the game: the clock waits, P and Space do nothing', await windows(c));
      await key(c, 'Escape'); await sleep(300); say(await windows(c) === '', 'Esc closes the practice and does not pause', await windows(c));
      await tap(p, 'center'); await click(c, '#bar [data-dialog=settings]'); await click(c, '#settings [data-drone="1"]'); await sleep(200); await key(c, 'Escape');
      const look = async () => JSON.parse(await c.run('JSON.stringify([window.__sim.state.heading, window.__sim.state.pitch, window.__sim.state.fov])'));
      const p0 = await place(c), a = await look(); await lean(p, 25, 20); await sleep(900); await lean(p, 0, 0); await sleep(200); const b = await look();
      say(Math.sin(b[0] - a[0]) > 0 && b[1] < a[1], 'drone: the phone turns right and looks down', JSON.stringify([a, b]));
      const f = await look(); await p.run("press('in', 'pointerdown')"); await sleep(700); await p.run("press('in', 'pointerup')"); await sleep(200); say((await look())[2] < f[2], 'drone: + on the phone zooms');
      say(p0 === await place(c), 'drone: it stayed in its place');
      if (await c.run("document.getElementById('zoomLink').getAttribute('aria-pressed') === 'true'")) await click(c, '#zoomLink'); for (let i = 0; i < 4; i++) { await click(c, '#map .leaflet-control-zoom-out'); await sleep(400); }
      await c.picture('drone-map', "(() => { const s = window.__sim.state.platformLL; const r = document.getElementById('mapPane').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 2 }; })()");
      await tap(p, 'fire'); await sleep(500); say(await stopped(c), 'drone: the phone declares'); await sleep(700); // a press right after the result does nothing (round.js, WAIT_MS)
      await tap(p, 'fire'); say(await until(c, '!window.__sim.state.stopped', 10000), 'drone: the phone goes to the next target');
      await click(c, '#homeBtn'); await sleep(800);
    });
    await step('Back in training', async () => {
      const skip = async () => { if (await windows(c) === 'phoneOffer') await click(c, '#phoneOffer button[value=skip]'); };
      const at = () => c.run('JSON.stringify([location.href, history.state, history.length])');
      const ready = async () => { await until(c, "document.readyState === 'complete' && !!window.__sim", 60000); await sleep(1500); };
      const leaves = async (what) => { // one Back from the start page, and then in again
        await c.run('history.back()').catch(() => {}); await sleep(2000); const away = await c.run('location.href');
        say(!away.startsWith(ADDRESS), `${what}: one Back leaves the site`, away);
        await c.run('history.forward()').catch(() => {}); await sleep(3000); await ready();
      };
      if (!await visible(c, '#start')) { await c.run("document.getElementById('homeBtn').click()"); await sleep(1000); }
      await c.run("localStorage.removeItem('simulator-learned'); localStorage.removeItem('simulator-best-points')");
      await c.run("history.replaceState(null, '', '?nophoto&x=1#part')"); await c.on('Page.reload'); await sleep(2000); await ready();
      await startNow(c, 'training'); await skip(); await c.run("(() => { const look = () => { if (window.__sim.state.startTime === null || !document.getElementById('start').hidden) requestAnimationFrame(look); else window.began = performance.now(); }; look(); })()");
      await running(c); await sleep(6000);
      say(await clock(c) === '00:00', 'nothing learned: the clock waits', await at());
      await c.run('window.__sim.state.pitch = -1.2'); await sleep(300);
      const wall = await c.run('(() => { const s = (performance.now() - window.began) / 1000; window.__sim.declare(); return s; })()'); await sleep(800);
      const card = await c.run("document.getElementById('result').innerText.replace(/\\s+/g, ' ')"), time = Number(card.match(/([\d.]+) שנ׳/)?.[1]);
      say(await stopped(c) && Math.abs(time - wall) < 0.5, 'declared before the clock began: the time from the start of the round', `${time} of ${wall}, clock ${await clock(c)}`);
      say(await c.run("localStorage.getItem('simulator-best-points') === null"), 'training keeps no best game');
      await key(c, 'Enter'); await running(c); await sleep(2500); say(Math.abs(Number((await clock(c)).slice(3)) - 2.5) < 2, 'the next round counts from 0', await clock(c));
      await c.run('history.back()'); await sleep(1500);
      say(await visible(c, '#start') && (await c.run('location.href')).endsWith('?nophoto&x=1#part'), 'Back in training: the start page, the same address', await at());
      await c.run('history.forward()'); await sleep(1500); say(await visible(c, '#start') && await c.run('history.state === null'), 'Forward there does nothing', await at());
      await leaves('after Back');
      await startNow(c, 'training'); await skip(); await running(c); await c.run("document.getElementById('homeBtn').click()"); await sleep(1000);
      say(await visible(c, '#start') && await c.run('history.state === null'), 'the home button', await at());
      await leaves('after the home button');
      await startNow(c, 'training'); await skip(); await running(c); await c.on('Page.reload'); await sleep(2000); await ready();
      say(await visible(c, '#start') && await c.run('history.state === null'), 'a reload in a game: the start page', await at());
      await leaves('after a reload in a game');
    });
    await step('daily', async () => {
      if (p) { await p.run("dispatchEvent(new Event('pagehide'))"); await p.close(); await sleep(500); }
      await c.run("localStorage.removeItem('simulator-learned')"); await c.on('Page.reload'); await sleep(2000); await until(c, "document.readyState === 'complete' && !!window.__sim", 60000);
      say(await c.run("document.getElementById('droneOn').checked"), 'the drone is remembered');
      await startNow(c, 'daily'); if (await windows(c) === 'phoneOffer') { await click(c, '#phoneOffer button[value=skip]'); }
      await running(c); await sleep(3500);
      say(await clock(c) !== '00:00' && await visible(c, '#coach'), 'daily: the clock does not wait for the instructions', await clock(c));
      const a = await place(c); await sleep(1000); say(a !== await place(c) && !await c.run("document.getElementById('droneOn').checked || document.body.classList.contains('drone')"), 'daily: a plane, also when the training has a drone');
    });
    await step('Back', async () => {
      const kept = () => c.run("JSON.parse(localStorage.getItem('simulator-daily')).regular.spent"), secs = async () => { const [m, s] = (await clock(c)).split(':'); return m * 60 + Number(s); };
      const before = await secs(); await c.run('history.back()'); await sleep(1500);
      say(await visible(c, '#start') && await kept() >= before, 'Back during the daily challenge: the start page, and its time is kept', `${before} ${await kept()}`);
      const spent = await kept(); await startNow(c, 'daily'); if (await windows(c) === 'phoneOffer') await click(c, '#phoneOffer button[value=skip]');
      await running(c); await sleep(1200); const after = await secs();
      say(after >= Math.floor(spent) + 1 && after < spent + 8, 'the challenge goes on with its clock', `${spent} ${after}`);
    });
    await step('midnight', async () => {
      const day = () => c.run("JSON.parse(localStorage.getItem('simulator-daily')).day"), first = await day();
      await c.run("(() => { const D = Date; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + 864e5); } static now() { return D.now() + 864e5; } }; })()");
      for (let i = 0; i < 5; i++) { await running(c, 90000); await sleep(400); await c.run('window.__sim.declare()'); await sleep(800); if (!await stopped(c)) throw new Error('not declared'); if (i < 4) { await key(c, 'Enter'); await sleep(500); } }
      const saved = JSON.parse(await c.run("localStorage.getItem('simulator-daily')"));
      say(saved.day === first && saved.regular.results.length === 5, 'midnight in the middle: all five count for the day it began', `${first} ${saved.day} ${saved.regular.results.length}`);
      await key(c, 'Enter'); await sleep(1500); say(true, 'the last card', await c.run("document.getElementById('result').innerText.replace(/\\s+/g, ' ').slice(0, 260)"));
      await c.run("document.getElementById('homeBtn').click()"); await sleep(1500);
      say(await c.run("document.querySelector('.today').textContent.startsWith('עוד לא') && document.querySelector('#startPanel [data-play]').textContent === 'לאתגר של היום'"), 'the start page offers the new day', await c.run("document.querySelector('.today').textContent"));
      say(await c.run("document.getElementById('droneOn').checked && document.body.classList.contains('drone')"), 'home: the drone of the training is back');
    });
    await c.close();
  }
  return { start, app };
}
