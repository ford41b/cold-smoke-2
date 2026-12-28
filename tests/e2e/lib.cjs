// Drives the real game with real touch events (CDP), in real time.
// Drawing is off unless asked: CI has no GPU and the point is controls and rules.
const { chromium } = require('playwright');
const URL_ = process.env.URL || 'http://localhost:5199/';
async function open({ w = 844, h = 390, query = '', seedSave = null, safe = null, draw = false, ctx = null } = {}) {
  const b = ctx ? null : await chromium.launch();
  const c = ctx || await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  if (seedSave) await c.addInitScript((s) => { if (!localStorage.getItem('e2e')) { localStorage.setItem('e2e', '1'); localStorage.setItem('coldsmoke.save', JSON.stringify(s)); } }, seedSave);
  const p = await c.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.stack.slice(0, 500)));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon|vibrate/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  await p.goto(URL_ + '?gl=1&q=low' + (query ? '&' + query : ''));
  await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
  if (!draw) await p.evaluate(() => { game.noDraw = true; });
  const cdp = await c.newCDPSession(p), T = new Map();
  // one changed finger per message; the others stay where they are
  const send = (type, id) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ ...T.get(id), id }] });
  const touch = {
    down: async (id, x, y) => { T.set(id, { x, y }); await send('touchStart', id); },
    move: async (id, x, y) => { T.set(id, { x, y }); await send('touchMove', id); },
    up: async (id) => { if (!T.has(id)) return; await send('touchEnd', id); T.delete(id); },
    glide: async (id, x, y, ms) => { const q = { ...T.get(id) }, n = Math.max(1, Math.round(ms / 16)); for (let i = 1; i <= n; i++) { await touch.move(id, q.x + ((x - q.x) * i) / n, q.y + ((y - q.y) * i) / n); await wait(ms / n - 2); } },
    tap: async (x, y) => { await touch.down(9, x, y); await wait(60); await touch.up(9); },
  };
  const tapOn = async (text) => {
    const r = await p.evaluate((t) => { const e = [...document.querySelectorAll('button')].filter((q) => q.offsetParent && !q.disabled).find((q) => q.textContent.trim().toLowerCase().startsWith(t.toLowerCase()) || q.getAttribute('aria-label') === t); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); const x = b.left + b.width / 2, y = b.top + b.height / 2, hit = document.elementFromPoint(x, y); return { x, y, ok: e.contains(hit), over: hit && hit.className }; }, text);
    if (!r) throw new Error('no button: ' + text);
    if (!r.ok) throw new Error(`button "${text}" is covered by ${r.over}`);
    await touch.tap(r.x, r.y);
  };
  const ev = (f, a) => p.evaluate(f, a);
  const until = async (f, ms = 15000, what = '') => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(f)) return true; await wait(40); } throw new Error('timed out: ' + (what || f)); };
  const shot = async (path) => { await ev(async () => { game.noDraw = false; await new Promise((r) => setTimeout(r, 900)); }); await p.screenshot({ path }); await ev(() => { game.noDraw = true; }); };
  return { b, c, p, cdp, touch, tapOn, ev, until, shot, errors, close: () => (b ? b.close() : p.close()) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
module.exports = { open, wait };
