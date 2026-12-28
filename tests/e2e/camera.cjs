// The camera stays behind the rider, whatever happens.   node tests/e2e/camera.cjs
const { open, wait } = require('./lib.cjs');
(async () => {
  const bad = [], say = (ok, n, d) => { if (!ok) bad.push(n); console.log(ok ? 'ok  ' : 'FAIL', n, JSON.stringify(d)); };
  const one = async () => {
    const G = await open({ query: 'manual=1&ride=1' });
    const r = await G.ev(async () => {
      const g = game, { Autopilot } = await import('/src/sim/autopilot.ts'), rd = g.input.read.bind(g.input), out = {}; let f = null;
      g.save.tutorial = true; g.noDraw = true;
      g.input.read = (o, dt, a) => { const q = rd(o, dt, a); if (f) Object.assign(o, f(a)); return q; };
      const W = (a) => Math.atan2(Math.sin(a), Math.cos(a)), run = (s, c) => { for (let t = 0; t < s; t += 1 / 60) { g.tick(1 / 60); c?.(t); } };
      const at = (id, s, v) => { const a = g.world.trail(id).at(s, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), v); g.cam.snap(g.hero); };
      const see = (n, sec, fn) => {
        f = fn; let deg = 0, side = 0, lo = 99, hi = 0, turn = 0, was = null;
        run(sec, (t) => {
          const h = g.hero, C = g.eng.camera, dx = h.com.x - C.position.x, dz = h.com.z - C.position.z, d = Math.hypot(dx, dz), b = Math.atan2(dx, -dz);
          if (h.sim.speed > 2 && !h.ragOn && t > 0.1) deg = Math.max(deg, Math.abs(W(b - h.sim.velYaw())) * 57.3);
          if (was !== null) turn = Math.max(turn, Math.abs(W(b - was)) * 57.3); was = b;
          side = Math.max(side, Math.abs(h.com.clone().project(C).x)); lo = Math.min(lo, d); hi = Math.max(hi, d);
        });
        f = null; out[n] = { deg: +deg.toFixed(0), side: +side.toFixed(2), lo: +lo.toFixed(1), hi: +hi.toFixed(1), jump: +turn.toFixed(1) };
      };
      at('woodsmoke', 900, 12); run(1); see('hard turns', 6, () => ({ lean: Math.sin(g.now * 2.2) > 0 ? 0.9 : -0.9 }));
      at('first_light', 900, 7); run(1); see('slow turns', 6, () => ({ lean: Math.sin(g.now * 2) > 0 ? 1 : -1 }));
      at('woodsmoke', 900, 12); run(1); see('stop', 5, () => ({ weight: -1 }));
      const k = g.world.features.filter((q) => q.kind === 'kicker' && q.design >= 16)[0]; g.hero.place(k.x - k.fx * (k.len + 8), k.z - k.fz * (k.len + 8), Math.atan2(k.fx, -k.fz), k.design); g.cam.snap(g.hero);
      let thrown = false; see('spinning jump', 4, (a) => (a && !thrown ? ((thrown = true), { flickX: 1 }) : {}));
      for (const id of ['pillow_talk', 'north_chute', 'cobblestone']) { const t = g.world.trail(id), ap = new Autopilot(g.world, t); ap.avoid = true; ap.vmax = 12; at(id, 60, 6); see(id, 14, () => ap.update(g.hero.sim, 1 / 60)); }
      { // wall to wall down the halfpipe
        const f = g.world.features.find((q) => q.kind === 'pipe'), yaw = Math.atan2(f.fx, -f.fz); let dir = 1;
        g.hero.place(f.x - f.fx * 10, f.z - f.fz * 10, yaw, 6); g.cam.snap(g.hero);
        see('halfpipe', 12, () => {
          const m = g.hero.sim, v = -(m.pos.x - f.x) * f.fz + (m.pos.z - f.z) * f.fx, vv = -m.vel.x * f.fz + m.vel.z * f.fx;
          if (m.mode === 'snow' && Math.abs(v) > 4.5 && vv * v < 0) dir = -Math.sign(v); else if (m.mode === 'snow' && Math.abs(v) < 3) dir = Math.sign(vv) || dir;
          return { lean: Math.max(-1, Math.min(1, W(yaw + dir * 0.9 - m.velYaw()) * 1.6)), crouch: Math.abs(v) < 7 ? 0.8 : 0.1 };
        });
      }
      return out;
    });
    for (const [n, q] of Object.entries(r)) say(q.deg <= 16 && q.side < 0.12 && q.lo > 4 && q.hi < 6.2 && q.jump < 7, n, q);
    await G.close();
  };
  const thumbs = async () => {
    const G = await open({ query: 'ride=1' }), { cdp, ev } = G;
    await ev(() => { game.save.tutorial = true; });
    const send = (type, x, id) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: 220, id }] });
    for (let i = 0; i < 4; i++) { await send('touchStart', 200, 1); await send('touchStart', 640, 2); await wait(70); await send('touchEnd', 200, 1); await send('touchEnd', 640, 2); await wait(250); }
    const m = await ev(() => [game.cam.mode, game.save.settings.camera]); say(m.join() === 'chase,chase', 'both thumbs tapping', m);
    await G.close();
  };
  // camera inside a tree: the rider must look the same as with every tree taken away
  const seen = async () => {
    const G = await open({ query: 'manual=1&ride=1&q=medium' });
    const r = await G.ev(async () => {
      const g = game, { TREE_CELL } = await import('/src/world/world.ts'), t = g.world.trail('woodsmoke').at(700, 0), T = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 }, L = [];
      g.save.tutorial = true; g.noDraw = true;
      const I = Math.floor(t.x / TREE_CELL), J = Math.floor(t.z / TREE_CELL);
      for (let r = 2; r < 30 && L.length < 8; r++) for (let k = -r; k <= r && L.length < 8; k += 2) if (g.world.treeIn(I + r, J + k, T) && T.h > 9 && T.kind < 2) L.push({ x: T.x, z: T.z });
      const cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true }), e = g.eng, out = [];
      const grab = () => { e.renderer.render(e.scene, e.camera); cv.width = g.canvas.width; cv.height = g.canvas.height; x.drawImage(g.canvas, 0, 0); const v = g.hero.com.clone().project(e.camera), H = cv.height; return x.getImageData((v.x * 0.5 + 0.5) * cv.width - H * 0.015, (0.5 - v.y * 0.5) * H - H * 0.05, H * 0.03, H * 0.1).data; };
      for (const q of L) {
        g.hero.place(q.x + t.fx * 2.6 + t.fz * 0.3, q.z + t.fz * 2.6 - t.fx * 0.3, Math.atan2(t.fx, -t.fz), 5); g.cam.snap(g.hero); e.stream(q.x, 0, q.z);
        for (let i = 0; i < 4; i++) { g.tick(1 / 60); await new Promise((z) => setTimeout(z, 60)); }
        g.noDraw = false; g.tick(1 / 60); g.noDraw = true;
        const a = grab(); e.forest.group.visible = false; const b = grab(); e.forest.group.visible = true;
        let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]) > 24 ? 1 : 0; out.push(+(d / a.length).toFixed(2));
      }
      return out;
    });
    say(r.length === 8 && r.every((d) => d < 0.1), 'rider seen through trees', r); await G.close();
  };
  const old = async () => {
    const A = await open({ query: 'manual=1' }), s = await A.ev(() => { const q = JSON.parse(JSON.stringify(game.save)); q.flags = []; q.settings.camera = 'filmer'; q.settings.input.twoFinger = 'camera'; q.xp = 777; return q; }); await A.close();
    const B = await open({ query: 'manual=1&ride=1', seedSave: s }), m = await B.ev(() => [game.cam.mode, game.save.settings.input.twoFinger, game.save.xp]); say(m.join() === 'chase,none,777', 'a save stuck on filmer', m); await B.close();
  };
  await Promise.all([one(), thumbs(), old(), seen()]);
  console.log(bad.length ? 'FAIL ' + bad.join(', ') : 'PASS'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('FAIL', String(e).slice(0, 500)); process.exit(1); });
