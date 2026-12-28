// Production build: throttled first load, installability, then everything again with no network.
const { chromium } = require('playwright'), { spawn } = require('child_process'), path = require('path');
(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { cwd: path.join(__dirname, '../..'), stdio: 'ignore', detached: true });
  const base = 'http://localhost:4173/', errs = [];
  for (let i = 0; i < 40; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  const b = await chromium.launch();
  try {
    for (const [name, mbps, rtt] of [['4G 9 Mbps', 9, 85], ['slow 4G 4 Mbps', 4, 120]]) {
      const c = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, serviceWorkers: 'block' }), p = await c.newPage(), s = await c.newCDPSession(p);
      let bytes = 0; await s.send('Network.enable'); s.on('Network.loadingFinished', (e) => (bytes += e.encodedDataLength));
      await s.send('Network.emulateNetworkConditions', { offline: false, latency: rtt, downloadThroughput: (mbps * 1e6) / 8, uploadThroughput: 5e5 });
      const t = Date.now(); await p.goto(base + '?q=low', { waitUntil: 'commit' });
      await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
      console.log(`${name}: menu up in ${((Date.now() - t) / 1000).toFixed(1)} s, ${(bytes / 1e6).toFixed(2)} MB`);
      await c.close();
    }
    const c = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
    let p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base + '?q=low'); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
    await p.evaluate(async () => { await navigator.serviceWorker.ready; });
    const s = await c.newCDPSession(p), man = await s.send('Page.getAppManifest');
    console.log('manifest', JSON.parse(man.data).name, 'errors', JSON.stringify(man.errors)); if (man.errors.length) errs.push('manifest');
    const inst = await s.send('Page.getInstallabilityErrors'); console.log('installability', JSON.stringify(inst.installabilityErrors));
    await p.evaluate(() => { game.save.xp = 1234; game.save.tutorial = true; game.persist(); });
    await p.close();
    srvKill(); await new Promise((r) => setTimeout(r, 400));
    await c.setOffline(true);
    p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('requestfailed', (r) => errs.push('failed ' + r.url()));
    const t = Date.now(); await p.goto(base + '?q=low'); await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
    const r = await p.evaluate(async () => { const g = game; const x = g.save.xp; menu.ride(() => {}); await new Promise((r) => setTimeout(r, 4000)); return { xp: x, scene: g.scene, t: g.time, fonts: document.fonts.check('700 20px Sign') }; });
    console.log('offline boot', ((Date.now() - t) / 1000).toFixed(1), 's', JSON.stringify(r));
    if (r.xp !== 1234 || r.scene !== 'ride') errs.push('offline state wrong');
  } finally { await b.close(); srvKill(); }
  console.log([...new Set(errs)].join('\n') || 'PASS'); process.exit(errs.length ? 1 : 0);
  function srvKill() { try { process.kill(-srv.pid); } catch {} }
})().catch((e) => { console.error(e); process.exit(1); });
