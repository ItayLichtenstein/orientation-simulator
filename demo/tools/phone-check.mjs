// Does the phone still work as a stick: node tools/phone-delay.mjs [demo folder] check   (or checkRelay)
export async function check({ connect, sleep, until }, c) {
  let bad = 0;
  const say = (ok, name, value = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, value); };
  const read = (p) => p.run('phone.read()');
  const press = (p, id, type) => p.run(`document.getElementById('${id}').dispatchEvent(new PointerEvent('${type}', { pointerId: 1, bubbles: true }))`);
  const quiet = 'Element.prototype.setPointerCapture = () => {};';
  // Which way up: standing, lying on its back, leaning back, upside down. side / front are measured from there
  let computer = null, two = null;
  for (const [name, from] of [['standing', 0], ['leaning back', 45], ['flat', 88], ['upside down', 178]]) {
    two = await connect(c, computer, `${quiet} window.from = ${from}; const real = window.sensor; window.sensor = (a) => { const [s, f] = Array.isArray(a) ? a : [a, 0]; real(s, from + f); };`);
    computer = two.computer;
    const seen = [];
    for (const tilt of ['[0, 0]', '[20, 0]', '[-20, 0]', '[0, 20]', '[0, -20]', '[70, 0]']) { await two.phone.run(`angle = () => ${tilt}`); await sleep(350); const r = await read(computer); seen.push([r.x, r.y]); }
    const [o, right, left, away, near, fell] = seen;
    say(!o[0] && !o[1] && right[0] > 0.4 && left[0] < -0.4 && Math.abs(away[1]) > 0.2 && away[1] * near[1] < 0 && !fell[0], name, JSON.stringify(seen));
    if (name !== 'upside down') { await two.phone.run("dispatchEvent(new Event('pagehide'))"); await two.phone.close(); await until(computer, '!phone.on', 3000); say(true, 'phone closed: the computer knows, a new code connects'); }
  }
  const { phone } = two;
  await phone.run('angle = () => [0, 0]'); await sleep(300);
  for (const [id, z] of [['in', -1], ['out', 1]]) {
    await press(phone, id, 'pointerdown'); await sleep(250); const down = (await read(computer)).z;
    await press(phone, id, 'pointerup'); await sleep(250); say(down === z && (await read(computer)).z === 0, `zoom ${id}`);
  }
  for (const [id, name] of [['fire', 'fired'], ['aim', 'aimed']]) {
    await computer.run(`window.${name} = 0`);
    for (let i = 0; i < 3; i++) { await press(phone, id, 'pointerdown'); await sleep(120); await press(phone, id, 'pointerup'); await sleep(60); }
    await sleep(250); const n = await computer.run(`window.${name}`); say(n === 3, `${id} three times`, n);
  }
  await phone.run('angle = () => [15, 0]'); await sleep(300); const before = (await read(computer)).x;
  await press(phone, 'center', 'pointerdown'); await sleep(250); const after = (await read(computer)).x;
  await phone.run('angle = () => [30, 0]'); await sleep(300); const again = (await read(computer)).x;
  say(before > 0.2 && after === 0 && Math.abs(again - before) < 0.02, 'new middle', [before, after, again]);
  if (c.way === 'both') { // the direct way is cut without a word: the messages go through the server
    const n = await phone.run('direct > 0'); await phone.run("Object.defineProperty(RTCPeerConnection.prototype, 'connectionState', { get: () => 'disconnected' }); RTCDataChannel.prototype.send = () => {}");
    await phone.run('angle = () => [-15, 0]'); await sleep(400); const cut = (await read(computer))?.x; say(n && cut < -0.2, 'direct way cut: goes on through the server', cut);
    await phone.run('angle = () => [30, 0]'); await sleep(400);
  }
  await phone.run('sensorOn = false'); await sleep(5000); const still = await read(computer);
  say(still && Math.abs(still.x - again) < 0.02, 'a sensor that says nothing for 5 s: the tilt stays, connected', still?.x);
  phone.run('{ const t = performance.now(); while (performance.now() - t < 6000); }').catch(() => {});
  await sleep(1200); say(await read(computer) === null, 'silent for a second: the camera stops');
  await until(computer, '!phone.on', 5000); say(true, 'silent for four seconds: disconnected', await computer.run("document.querySelector('.phoneState').textContent"));
  two = await connect(c, computer, quiet + 'sensorOn = false;');
  await sleep(4500); say(await computer.run('phone.on'), 'a device without a sensor stays connected');
  await two.phone.run('sensorOn = true; angle = () => 20'); await sleep(300); await two.phone.run('angle = () => 0');
  await two.close();
  console.log(bad ? `${bad} FAILED` : 'all fine');
}
