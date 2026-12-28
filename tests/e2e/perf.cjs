// CPU cost of a frame through a whole run in heavy snowfall, on a slowed-down core.
// There is no GPU here, so this measures our JavaScript and the size of what we send, not fill rate.
const { chromium } = require('playwright');
const base = process.env.URL || 'http://localhost:5199/', rate = +(process.env.SLOW || 4);
(async () => {
  const b = await chromium.launch(); let bad = 0;
  await Promise.all((process.argv[2] || 'low,medium,high').split(',').map(async (q) => {
    const p = await b.newPage({ viewport: { width: 320, height: 148 }, hasTouch: true }), s = await p.context().newCDPSession(p);
    await p.goto(base + `?gl=1&manual=1&ride=1&q=${q}`); await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
    await p.evaluate(async () => {
      const g = game, { Autopilot } = await import('/src/sim/autopilot.ts');
      g.save.tutorial = true; g.save.day = 11; for (let k = 0; k < 35; k++) { g.save.day = k + 1; g.startDay(false); if (g.day.kind === 'storm') break; }
      g.save.hour = 12; const a = g.world.trail('woodsmoke').at(30, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), 9); g.cam.snap(g.hero);
      const ap = new Autopilot(g.world, g.world.trail('woodsmoke')); ap.avoid = true; const or = g.input.read.bind(g.input);
      g.input.read = (i, dt, air) => { const a = or(i, dt, air); if (!g.hero.ragOn) Object.assign(i, ap.update(g.hero.sim, dt)); return a; };
      g.noDraw = true; for (let i = 0; i < 120; i++) g.tick(1 / 60); g.noDraw = false; await g.settle?.(8000);
    });
    await s.send('Emulation.setCPUThrottlingRate', { rate });
    const r = await p.evaluate(async () => {
      const g = game, sim = [], all = [], R = g.eng.renderer; let calls = 0, tris = 0;
      // each sample: ordinary frames without drawing, then one drawn frame
      for (let k = 0; k < 26; k++) {
        g.noDraw = true;
        for (let i = 0; i < 24; i++) { const t = performance.now(); g.tick(1 / 60); sim.push(performance.now() - t); }
        g.noDraw = false; const t = performance.now(); g.tick(1 / 60); all.push(performance.now() - t);
        const n = R.info.render; calls = Math.max(calls, n.drawCalls ?? n.calls); tris = Math.max(tris, n.triangles);
        await new Promise((r) => setTimeout(r, 0));
      }
      const pc = (a, p) => a.sort((x, y) => x - y)[Math.floor(a.length * p)];
      return { day: g.day.kind, s: g.hero.sim.speed, simP50: pc(sim, 0.5), simP95: pc(sim, 0.95), simMax: pc(sim, 0.999), allP50: pc(all, 0.5), allP95: pc(all, 0.9), calls, tris, mem: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), geo: R.info.memory };
    });
    const ok = r.simP95 + 0 < 12; if (!ok) bad++;
    console.log(`${q.padEnd(7)} ${r.day} x${rate} slow: logic ${r.simP50.toFixed(1)} / p95 ${r.simP95.toFixed(1)} / max ${r.simMax.toFixed(1)} ms, with draw submit ${r.allP50.toFixed(1)} / p90 ${r.allP95.toFixed(1)} ms, ${r.calls} calls, ${(r.tris / 1e3).toFixed(0)}k tris, heap ${r.mem} MB ${JSON.stringify(r.geo)}`);
    await p.close();
  }));
  await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
