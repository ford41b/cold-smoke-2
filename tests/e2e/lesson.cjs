// A new player with slow thumbs: reads each line, then does what it says.
const { open, wait } = require('./lib.cjs');
(async () => {
  const t0 = Date.now(), g = await open(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
  log('booted');
  await wait(1500);
  await g.tapOn('Ride');
  await g.until(() => game.tut.on, 5000, 'lesson starts');
  const start = Date.now(), W = 844, H = 390;
  let step = -1, first = 0;
  const st = () => g.ev(() => { const m = game.hero.sim, t = game.world.trail('cub_meadow'), n = game.world.nearestOn(t, game.hero.pos.x, game.hero.pos.z, 300), k = n ? t.at(Math.min(t.len, n.s + 22)) : null; const want = k ? Math.atan2(k.x - game.hero.pos.x, -(k.z - game.hero.pos.z)) : 0; let e = want - Math.atan2(m.vel.x, -m.vel.z); e = Math.atan2(Math.sin(e), Math.cos(e)); return { ...game.tut.state, v: m.speed, mode: m.mode, s: n?.s, off: n?.off, e, rag: game.hero.ragOn, say: document.querySelector('.tc .sub')?.textContent, bails: game.save.stats.bails || 0, lead: null }; });
  let thumb = false, bails = 0;
  const lx = 170, ly = 270, rx = 690, ry = 200;
  const steer = async (v, dy = 0) => { if (!thumb) { await g.touch.down(1, lx, ly); thumb = true; } await g.touch.move(1, lx + v * 74, ly + dy); };
  const pop = async () => { await g.touch.down(2, rx, ry); await g.touch.glide(2, rx, ry + 70, 160); await wait(420); await g.touch.glide(2, rx, ry - 50, 90); await g.touch.up(2); };
  while (Date.now() - start < 200000) {
    const q = await st();
    if (!q.on) break;
    if (q.bails !== bails) { bails = q.bails; log('fell', q.s?.toFixed(0)); }
    if (q.i !== step) { step = q.i; log('step', step, q.say, `s ${q.s?.toFixed(0)}`); await wait(2200); first = Date.now(); }
    if (q.rag) { await wait(300); continue; }
    const k = Math.sin((Date.now() - first) / 900);
    if (step === 0) { await steer(0.8); await wait(120); }
    else if (step === 1) { await steer(k > 0 ? -0.75 : 0.75); await wait(60); }
    else if (step === 2) { await steer(Math.max(-0.8, Math.min(0.8, q.e * 1.6))); await pop(); await wait(900); }
    else if (step === 3) {
      // aim at the coach's line, load on the way in, flick at the lip
      const f = await g.ev(() => { const m = game.hero.sim, p = game.hero.pos, t = game.world.trail('cub_meadow'), s = game.world.nearestOn(t, p.x, p.z, 300)?.s ?? 0; const J = game.world.features.filter((f) => ['table', 'kicker', 'roller', 'jump', 'hip'].includes(f.kind) || f.len).map((f) => ({ f, n: game.world.nearestOn(t, f.x, f.z, 40) })).filter((q) => q.n && q.n.s > s + 1).sort((a, b) => a.n.s - b.n.s)[0]; if (!J) return null; const a = Math.atan2(J.f.x - p.x, -(J.f.z - p.z)); let e = a - Math.atan2(m.vel.x, -m.vel.z); e = Math.atan2(Math.sin(e), Math.cos(e)); return { e, d: J.n.s - s, v: m.speed }; });
      if (f) { await steer(Math.max(-0.8, Math.min(0.8, f.e * 2.2))); if (f.d < f.v * 0.85 && q.mode === 'snow') { await g.touch.down(2, rx, ry); await g.touch.glide(2, rx, ry + 70, 140); await wait(Math.max(0, (f.d / f.v) * 1000 - 330)); await g.touch.glide(2, rx, ry - 50, 80); await g.touch.up(2); await wait(700); } }
    } else if (step === 4) { await steer(Math.max(-0.8, Math.min(0.8, q.e * 1.6))); await pop(); if ((await st()).mode === 'air') { await g.touch.down(3, rx - 40, 190); await g.touch.glide(3, rx + 60, 190, 70); await g.touch.up(3); } await wait(900); }
    else if (step === 5) { await steer(0, 80); await wait(100); }
    await wait(30);
  }
  const q = await st(), sec = (Date.now() - start) / 1000;
  log('lesson over after', sec.toFixed(1), 's', JSON.stringify(q), 'errors', g.errors);
  await wait(1200);
  await g.shot('' + (process.env.OUT || '/tmp') + '/lesson-end.png');
  await g.tapOn('Light assist');
  await wait(400);
  await g.tapOn('Ride Hearthstone Quad');
  await wait(1200);
  console.log(await g.ev(() => ({ tutorial: game.save.tutorial, xp: game.save.xp, scene: game.scene, top: menu.top?.name })));
  const ok = (await g.ev(() => game.scene)) === 'lift' && !q.on && sec < 180 && !g.errors.length;
  console.log(ok ? 'PASS' : 'FAIL');
  await g.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
