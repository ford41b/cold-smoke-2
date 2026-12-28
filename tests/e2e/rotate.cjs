// The picture always matches the screen: turned after loading, browser bars, split view.   node tests/e2e/rotate.cjs
const { open, wait } = require('./lib.cjs');
const out = process.env.OUT;
(async () => {
  const bad = [], G = await open({ w: 390, h: 844, query: 'ride=1' }), { p, ev } = G;
  await ev(() => { game.save.tutorial = true; });
  const check = async (name, w, h) => {
    if (w) await p.setViewportSize({ width: w, height: h });
    await wait(900);
    await ev(async () => { game.noDraw = false; await new Promise((q) => setTimeout(q, 900)); });
    const r = await ev(() => { const c = game.canvas, b = c.getBoundingClientRect(); return { css: b.width / b.height, buf: c.width / c.height, cam: game.eng.camera.aspect, fills: Math.abs(b.width - innerWidth) < 2 && Math.abs(b.height - innerHeight) < 2, turn: getComputedStyle(document.getElementById('turn')).display, buffer: c.width + 'x' + c.height }; });
    const off = Math.max(Math.abs(r.buf / r.css - 1), Math.abs(r.cam / r.css - 1)), ok = off < 0.02 && r.fills;
    if (!ok) bad.push(name);
    console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(26), `screen ${r.css.toFixed(2)} picture ${r.buf.toFixed(2)} lens ${r.cam.toFixed(2)} ${r.buffer} turn:${r.turn}`);
    if (out) await p.screenshot({ path: `${out}/rot-${name.replace(/\W+/g, '-')}.png` });
    await ev(() => { game.noDraw = true; });
  };
  await check('opened upright');
  await check('turned sideways', 844, 390);
  await check('browser bar slides in', 844, 331);
  await check('and out again', 844, 390);
  await check('upright again', 390, 844);
  await check('sideways again', 844, 390);
  await check('tablet', 1180, 820);
  await check('half a tablet', 590, 820);
  // paused in a menu, the 3D behind it still has to follow
  await p.setViewportSize({ width: 390, height: 844 }); await wait(400);
  await ev(() => { game.paused = true; });
  await check('turned while paused', 844, 390);
  if (G.errors.length) { bad.push('errors'); console.log(G.errors); }
  await G.close();
  console.log(bad.length ? 'FAIL ' + bad.join(', ') : 'PASS'); process.exit(bad.length ? 1 : 0);
})();
