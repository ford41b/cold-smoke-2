// Every screen, on small and notched phones, at normal and large text: nothing under the
// notch, nothing clipped, nothing too small to press, nothing on top of anything else.
const { chromium } = require('playwright');
const base = process.env.URL || 'http://localhost:5199/', out = process.env.OUT;
const CASES = [
  { n: 'notch', w: 852, h: 393, ins: { left: 59, right: 59, top: 0, bottom: 21 }, text: 1 },
  { n: 'notch-big', w: 852, h: 393, ins: { left: 59, right: 59, top: 0, bottom: 21 }, text: 1.4 },
  { n: 'small', w: 667, h: 375, ins: { left: 0, right: 0, top: 0, bottom: 0 }, text: 1 },
  { n: 'small-big', w: 667, h: 375, ins: { left: 0, right: 0, top: 0, bottom: 0 }, text: 1.4 },
].filter((c) => !process.argv[2] || process.argv[2].split(',').includes(c.n));
(async () => {
  const b = await chromium.launch(); let bad = 0;
  await Promise.all(CASES.map(async (C) => {
    const p = await b.newPage({ viewport: { width: C.w, height: C.h }, hasTouch: true, deviceScaleFactor: 1 });
    p.on('pageerror', (e) => { bad++; console.log(C.n, 'ERROR', e.message); });
    const s = await p.context().newCDPSession(p);
    await s.send('Emulation.setSafeAreaInsetsOverride', { insets: { ...C.ins, topMax: C.ins.top, leftMax: C.ins.left, bottomMax: C.ins.bottom, rightMax: C.ins.right } });
    await p.goto(base + '?gl=1&manual=1&q=low'); await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
    const setup = (text) => p.evaluate((text) => { const g = game; g.noDraw = true; g.save.tutorial = true; g.save.xp = 26000; g.save.cash = 9000; g.save.settings.text = text; window.applyLook(g.save.settings);  for (let i = 0; i < 4; i++) g.tick(1 / 60); }, text);
    await setup(C.text);
    const audit = (name) => p.evaluate(({ name, C }) => {
      const out = [], L = C.ins.left, R = innerWidth - C.ins.right, B = innerHeight, root = document;
      const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (r.width < 1 || r.height < 1 || s.visibility === 'hidden' || +s.opacity < 0.05) return null; for (let q = e; q; q = q.parentElement) { const t = getComputedStyle(q); if (t.display === 'none' || t.visibility === 'hidden' || +t.opacity < 0.05) return null; } return r; };
      const scrolls = (e) => { for (let q = e.parentElement; q; q = q.parentElement) { const t = getComputedStyle(q); if (/(auto|scroll)/.test(t.overflowY + t.overflowX)) return q; } return null; };
      const label = (e) => (e.getAttribute('aria-label') || e.textContent || e.className).trim().replace(/\s+/g, ' ').slice(0, 34);
      const ctl = [...root.querySelectorAll('button, input, select, [role=button], [role=switch], [role=slider]')].map((e) => [e, vis(e)]).filter((x) => x[1]);
      for (const [e, r] of ctl) {
        const sc = scrolls(e), id = `${name}: "${label(e)}"`;
        if (sc) { const q = sc.getBoundingClientRect(); if (r.bottom < q.top || r.top > q.bottom || r.right < q.left || r.left > q.right) continue; if (getComputedStyle(sc).overflowX === 'hidden' && r.right > q.right + 2) out.push(`${id} runs out of its scroller`); }
        if (r.height < 40 || r.width < 40) if (e.type !== 'range' && e.type !== 'checkbox') out.push(`${id} is ${r.width | 0}x${r.height | 0}`);
        if (r.left < L - 1 || r.right > R + 1) out.push(`${id} is under the notch side (${r.left | 0}..${r.right | 0})`);
        if (!sc && (r.top < -1 || r.bottom > B + 1)) out.push(`${id} is off screen (${r.top | 0}..${r.bottom | 0})`);
        if (e.scrollWidth > e.clientWidth + 2 && e.type !== 'range') out.push(`${id} text is clipped by ${e.scrollWidth - e.clientWidth}`);
        const x = (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2, y = (r.top + r.bottom) / 2, top = y > 0 && y < B ? document.elementFromPoint(x, y) : null;
        if (top && !sc && !e.contains(top) && !top.contains(e) && !e.disabled) out.push(`${id} is covered by ${top.tagName}.${String(top.className).slice(0, 24)}`);
      }
      for (const e of root.querySelectorAll('h1,h2,h3,p,span,b,li,td')) { if (e.children.length || !e.textContent.trim()) continue; const r = vis(e); if (!r) continue; if (r.right > innerWidth + 2 || r.left < -2) if (!scrolls(e)) out.push(`${name}: text "${label(e)}" leaves the screen`); const s = getComputedStyle(e); if (s.overflow === 'hidden' && e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== 'ellipsis') out.push(`${name}: text "${label(e)}" is cut`); if (parseFloat(s.fontSize) < 11) out.push(`${name}: "${label(e)}" is ${s.fontSize}`); }
      return out;
    }, { name, C });
    const seen = new Set(), say = async (name) => { for (const l of await audit(name)) if (!seen.has(l)) { seen.add(l); bad++; console.log(C.n.padEnd(10), l); } if (out) await p.screenshot({ path: `${out}/lay-${C.n}-${name.replace(/\W+/g, '_')}.png` }); };
    await p.waitForTimeout(450);
    await say('hub');
    for (const n of ['map', 'locker', 'events', 'career', 'clips', 'settings', 'pause']) {
      const tabs = await p.evaluate((n) => { menu.open(n); game.tick(1 / 60); return menu.top.el.querySelectorAll('.tab').length; }, n);
      if (!tabs) { await p.waitForTimeout(300); await say(n); }
      for (let i = 0; i < tabs; i++) { const t = await p.evaluate((i) => { const t = menu.top.el.querySelectorAll('.tab')[i]; t.click(); game.tick(1 / 60); return t.textContent; }, i); await p.waitForTimeout(i ? 60 : 300); await say(`${n}/${t}`); }
      await p.evaluate(() => { menu.back(); game.tick(1 / 60); });
    }
    await p.evaluate(() => { menu.ride(() => {}); for (let i = 0; i < 90; i++) game.tick(1 / 60); game.hud.toast?.('Report goal done', 'Drop a cliff and ride away'); game.tick(1 / 60); });
    await p.waitForTimeout(500); await say('riding');
    await p.evaluate(() => { game.lifts.board('hearth_quad'); for (let i = 0; i < 400; i++) game.tick(1 / 60); }); await p.waitForTimeout(500); await say('lift');
    await p.close();
  }));
  await b.close(); console.log(bad ? bad + ' problems' : 'PASS'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
