// Feeds the quality scaler the frame times of imaginary phones and checks where each one settles.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); let bad = 0;
  // cost model: fixed work + per-megapixel fill + scenery, all in ms on that phone at the starting tier
  const phones = [['new flagship', 'high', 3, 4.5, 3, 16.7], ['two years old', 'high', 5, 7, 6, 16.7], ['mid-range', 'medium', 9, 11, 9, 33.4], ['three years old', 'medium', 11, 16, 11, 33.4], ['very old', 'low', 14, 26, 14, 33.4]];
  await Promise.all(phones.map(async ([name, tier, fixed, perMp, scene, want]) => {
    const p = await b.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3 });
    await p.goto((process.env.URL || 'http://localhost:5199/') + `?gl=1&manual=1&ride=1&q=${tier}`); await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
    const r = await p.evaluate(({ fixed, perMp, scene }) => {
      const g = game; g.save.settings.quality = 'auto'; g.save.settings.fps = 60; g.steady = false; const log = []; let last = '', settled = 0, t = 0, seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      while (t < 180) {
        const mp = (g.canvas.width * g.canvas.height) / 1e6, work = (fixed + perMp * mp + scene * 0.86 ** g.shed) * (0.94 + rnd() * 0.12) * (t > 90 ? 1.12 : 1); // warms up and throttles half way
        const v = 16.667, cap = g.goal > 20 ? 2 : 1, dt = Math.max(cap, Math.ceil(work / v)) * v; // screens only show whole refreshes
        g.adapt(dt / 1000); t += dt / 1000;
        const s = `${g.shed}/${g.eng.dynScale.toFixed(2)}/${g.goal}`; if (s !== last) { last = s; settled = t; log.push(`${t.toFixed(0)}s ${s}`); }
      }
      return { goal: g.goal, ms: g.avgMs, px: `${g.canvas.width}x${g.canvas.height}`, shed: g.shed, log: log.slice(-3), changes: log.length, store: localStorage.getItem('coldsmoke.tier') };
    }, { fixed, perMp, scene });
    const ok = Math.abs(r.goal - want) < 1 && r.ms < r.goal * 1.1; if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(16)} ${(1000 / r.ms).toFixed(0)} fps at ${r.px}, ${r.shed} steps down, ${r.changes} changes, last ${r.log.join(', ')}`);
    await p.close();
  }));
  await b.close(); console.log(bad ? bad + ' failed' : 'PASS'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
