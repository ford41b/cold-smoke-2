// Sleeps through a whole season, opening every screen each day, and reloads half way.
const { chromium } = require('playwright');
const base = process.env.URL || 'http://localhost:5199/', out = process.env.OUT;
(async () => {
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true }), errs = [];
  let p = await c.newPage();
  const go = async () => { p.on('pageerror', (e) => errs.push(e.stack.slice(0, 400))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)); }); await p.goto(base + '?gl=1&manual=1&q=low'); await p.waitForFunction(() => window.ready, null, { timeout: 90000 }); };
  await go();
  await p.evaluate(() => { const g = game; g.save.tutorial = true; g.save.xp = 26000; g.save.cash = 90000; });
  const day = () => p.evaluate(async () => {
    const g = game, w = (ms) => new Promise((r) => setTimeout(r, ms)), log = [];
    g.noDraw = true;
    const T = (n) => { for (let i = 0; i < n; i++) g.tick(1 / 60); };
    for (const n of ['map', 'locker', 'events', 'career', 'clips', 'settings']) { menu.open(n); T(2); for (const t of [...menu.top.el.querySelectorAll('.tab')]) { t.click(); T(1); if (menu.top.el.textContent.match(/undefined|NaN|\[object/)) log.push(`${n}/${t.textContent}: ${menu.top.el.textContent.match(/.{20}(undefined|NaN|\[object).{20}/)?.[0]}`); } menu.back(); T(1); }
    const btn = (t) => [...document.querySelectorAll('button')].filter((q) => q.offsetParent && !q.disabled).find((q) => q.textContent.startsWith(t));
    btn('Ride').click(); T(120);
    const sc = g.scene, day = g.save.day, d = g.day;
    // a few seconds of riding from the top of the quad
    g.lifts.arrive('hearth_quad'); T(240);
    g.save.hour = 16.1; T(60);
    menu.endDay(); await w(5); T(10);
    if (menu.top?.name !== 'dayend') log.push('no day end: ' + menu.top?.name);
    let k = 0;
    while (g.save.day === day && k++ < 12) { (btn('Sleep') || btn('Watch the season') || btn('Next season') || btn('Close'))?.click(); T(30); await w(5); }
    if (g.save.day !== day + 1) log.push('did not advance from day ' + day + ' top ' + menu.top?.name);
    if (menu.top?.name !== 'hub') log.push('not at hub: ' + menu.top?.name);
    return { day, n: d.n, phase: d.phase, kind: d.kind, pow: d.powderDay, snow: d.newSnow, base: d.base, dng: d.danger, sc, lvl: g.level(), log };
  });
  const N = +(process.argv[2] || 37);
  for (let i = 0; i < N; i++) {
    const r = await day();
    console.log(`${String(r.day).padStart(3)} ${r.phase.padEnd(6)} ${r.kind.padEnd(10)} new ${String(r.snow).padStart(3)} base ${String(r.base).padStart(4)} danger ${r.dng}${r.pow ? ' POWDER DAY' : ''} ${r.sc} ${r.log.join(' | ')}`);
    if (r.log.length) errs.push(...r.log);
    if (i === Math.floor(N / 2)) { const before = await p.evaluate(() => { game.persist(); return [game.save.day, game.save.xp, game.save.cash]; }); await p.close(); p = await c.newPage(); await go(); const after = await p.evaluate(() => [game.save.day, game.save.xp, game.save.cash]); console.log('reload', before, after); if (JSON.stringify(before) !== JSON.stringify(after)) errs.push('save lost'); }
  }
  console.log([...new Set(errs)].join('\n') || 'PASS');
  await b.close();
  process.exit(errs.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
