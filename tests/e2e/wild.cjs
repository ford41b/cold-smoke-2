// Backcountry and odd corners: slides (outrun and caught), caves, storm-opened runs, tilt steering.
const { chromium } = require('playwright');
const base = process.env.URL || 'http://localhost:5199/';
(async () => {
  const b = await chromium.launch(), errs = []; let bad = 0;
  const page = async () => { const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true }); p.on('pageerror', (e) => errs.push(e.stack.slice(0, 400))); await p.goto(base + '?gl=1&manual=1&q=low&ride=1'); await p.waitForFunction(() => window.ready, null, { timeout: 90000 }); await p.evaluate(() => { const g = game; g.noDraw = true; g.save.tutorial = true; g.save.settings.assist = 'light'; window.at = (id, s, v = 9) => { const a = g.world.trail(id).at(s, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), v); g.cam.snap(g.hero); }; }); return p; };
  const say = (n, ok, r) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, JSON.stringify(r)); };
  await Promise.all([
    (async () => { // slides
      const p = await page();
      const r = await p.evaluate(async () => {
        const g = game, { Autopilot } = await import('/src/sim/autopilot.ts'), ids = ['smoke_signal', 'long_walk', 'eclipse', 'corona'].filter((i) => g.world.trails.some((t) => t.def.id === i)), out = {};
        const av = Object.values(g).find((x) => x && typeof x.release === 'function' && 'lanes' in x);
        const read = g.input.read.bind(g.input);
        for (const id of ids) for (const how of ['run', 'dawdle']) {
          g.save.stats.escaped = g.save.stats.buried = 0; g.day.danger = 4; av.today = 0;
          at(id, 90, 10); const ap = new Autopilot(g.world, g.world.trail(id)); ap.avoid = true; ap.vmax = how === 'run' ? 34 : 7;
          g.input.read = (o, dt, air) => { const a = read(o, dt, air); if (!g.hero.ragOn) Object.assign(o, ap.update(g.hero.sim, dt)); if (how === 'run') o.crouch = Math.max(o.crouch ?? 0, 0.7); return a; };
          for (let i = 0; i < 20; i++) g.tick(1 / 60);
          av.release(); let t = 0, top = 0, gap = 1e9; while (av.on && t < 45) { g.tick(1 / 60); t += 1 / 60; top = Math.max(top, g.hero.sim.speed); if (t > 1.5) gap = Math.min(gap, av.gap); }
          for (let i = 0; i < 300; i++) g.tick(1 / 60);
          out[`${id}/${how}`] = { t: +t.toFixed(1), top: Math.round(top * 3.6), gap: Math.round(gap), out: g.save.stats.escaped ? 'outran' : g.save.stats.buried ? 'caught' : 'neither', up: !g.hero.ragOn };
        }
        return out;
      });
      const v = Object.entries(r);
      say('slides', v.some(([k, x]) => k.endsWith('run') && x.out === 'outran') && v.some(([k, x]) => k.endsWith('dawdle') && x.out === 'caught'), r);
      await p.close();
    })(),
    (async () => { // caves: ride in one end and out of the other
      const p = await page();
      const r = await p.evaluate(async () => {
        const g = game, { CAVES } = await import('/src/world/resort.ts'), out = {}, read = g.input.read.bind(g.input);
        for (const c of CAVES) for (const s of [1, -1]) {
          const fx = Math.sin(c.yaw) * s, fz = -Math.cos(c.yaw) * s, L = c.len / 2 + 14; const h0 = g.world.heightAt(c.x - fx * L, c.z - fz * L), h1 = g.world.heightAt(c.x + fx * L, c.z + fz * L); if (h1 > h0 + 0.5 || out[c.id]) continue;
          g.hero.place(c.x - fx * L, c.z - fz * L, Math.atan2(fx, -fz), c.ice ? 15 : 9); g.input.read = (o, dt, air) => { const a = read(o, dt, air); const u = (g.hero.pos.x - c.x) * fx + (g.hero.pos.z - c.z) * fz, v = -(g.hero.pos.x - c.x) * fz + (g.hero.pos.z - c.z) * fx; const e = Math.atan2(fx, -fz) - v * 0.12 - g.hero.sim.velYaw(); o.lean = Math.max(-1, Math.min(1, Math.atan2(Math.sin(e), Math.cos(e)) * 1.5)); return a; };
          let t = 0, u = -L, side = 0, fell = ''; const f = (q) => { fell = q; }; g.hooks.bail.push(f);
          while (t < 20 && u < L) { g.tick(1 / 60); t += 1 / 60; u = (g.hero.pos.x - c.x) * fx + (g.hero.pos.z - c.z) * fz; side = Math.max(side, Math.abs(-(g.hero.pos.x - c.x) * fz + (g.hero.pos.z - c.z) * fx)); }
          g.input.read = read; g.hooks.bail.splice(g.hooks.bail.indexOf(f), 1); out[c.id] = { through: u >= L, t: +t.toFixed(1), drop: +(h0 - h1).toFixed(1), side: +side.toFixed(1), fell };
        }
        return out;
      });
      say('caves', Object.keys(r).length === 2 && Object.values(r).every((x) => x.through), r);
      // storm-only runs open the day after a big storm and are roped otherwise
      const s = await p.evaluate(() => { const g = game, o = {}, closed = [], open = []; for (let d = 1; d < 35; d++) { g.save.day = d; g.startDay(false); (g.day.stormOpen ? open : closed).push(d); } o.open = open.join(' '); o.closedDays = closed.length; return o; });
      say('storm runs', s.open.length > 0 && s.closedDays > 0, s);
      // tilt: the phone turned like a wheel, held at different heights, both landscape ways up
      const cdp = await p.context().newCDPSession(p), T = {};
      for (const [name, type, angle] of [['left', 'landscapePrimary', 90], ['right', 'landscapeSecondary', 270]]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true, screenOrientation: { type, angle } });
        T[name] = await p.evaluate((angle) => {
          const g = game, R = Math.PI / 180, out = [screen.orientation.angle]; g.input.s.tilt = true;
          // down in device axes for a phone pitched `up` from flat and turned `roll` clockwise like a wheel
          const send = (up, roll) => { const a = angle * R, dr = Math.sin(roll * R) * Math.sin(up * R), du = -Math.cos(roll * R) * Math.sin(up * R), dz = -Math.cos(up * R), x = dr * Math.cos(a) + du * Math.sin(a), y = -dr * Math.sin(a) + du * Math.cos(a);
            let beta = Math.asin(Math.max(-1, Math.min(1, -y))), gamma = Math.atan2(x, -dz); if (Math.abs(gamma) > Math.PI / 2) { gamma -= Math.sign(gamma) * Math.PI; gamma = -gamma; beta = Math.sign(beta || 1) * Math.PI - beta; gamma = Math.atan2(x / Math.cos(beta), -dz / Math.cos(beta)); }
            window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: beta / R, gamma: gamma / R })); const q = { lean: 0 }; g.input.read(q, 1 / 60, false); return +q.lean.toFixed(2); };
          for (const up of [35, 60, 89, 100]) { g.input.recentre(); out.push([up, send(up, 0), send(up, 15), send(up, -15)]); }
          g.input.s.tilt = false; return out;
        }, angle);
      }
      say('tilt', Object.values(T).every((o) => o.slice(1).every(([, z, r1, l1]) => Math.abs(z) < 0.05 && r1 > 0.3 && l1 < -0.3)), T);
      await p.close();
    })(),
  ]);
  if (errs.length) { bad++; console.log(errs.join('\n')); }
  await b.close(); console.log(bad ? `FAIL ${bad}` : 'PASS'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
