// Production build: a hiccup is retried, a real failure says so and the message stays. Build first.
const { chromium } = require('playwright'), { spawn } = require('child_process'), path = require('path');
(async () => {
  const srv = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { cwd: path.join(__dirname, '../..'), stdio: 'ignore', detached: true });
  const base = 'http://localhost:4174/';
  for (let i = 0; i < 40; i++) { try { await fetch(base); break; } catch { await new Promise((r) => setTimeout(r, 150)); } }
  const b = await chromium.launch(); let bad = 0;
  try {
    const go = async (name, glob, fail, want) => {
      const c = await b.newContext({ viewport: { width: 844, height: 390 }, serviceWorkers: 'block' }), p = await c.newPage(); let n = 0;
      await p.route(glob, (r) => (fail(++n) ? (name === 'dropped' ? r.abort() : r.fulfill({ status: name === 'refused' ? 403 : 503 })) : r.continue()));
      await p.goto(base + '?gl=1&q=low');
      const ready = await p.waitForFunction(() => window.ready, null, { timeout: want ? 40000 : 7000 }).then(() => true, () => false);
      const text = await p.evaluate(() => document.getElementById('boot-text')?.textContent), ok = ready === want && (want || /reload/i.test(text));
      if (!ok) bad++;
      console.log(ok ? 'ok  ' : 'FAIL', name, { tries: n, ready, text }); await c.close();
    };
    await go('hiccup', '**/world/back.bin', (n) => n === 1, true);
    await go('dropped', '**/world/rider.bin', (n) => n < 3, true);
    await go('refused', '**/world/rider.bin', () => true, false);
    await go('no code', '**/assets/index-*.js', () => true, false);
  } finally { await b.close(); process.kill(-srv.pid); }
  console.log(bad ? 'FAILED' : 'PASS'); process.exit(bad ? 1 : 0);
})();
