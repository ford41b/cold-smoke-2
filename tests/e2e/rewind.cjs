// Rewind: offered after a crash or a big fall, never otherwise.   node tests/e2e/rewind.cjs
const { open } = require('./lib.cjs');
const out = process.env.OUT;
const setup = () => {
  const g = game; g.save.tutorial = true; g.noDraw = true;
  window.T = (s, f) => { for (let t = 0; t < s; t += 1 / 60) { if (f && f(t) === false) return t; g.tick(1 / 60); } return s; };
  window.at = (id, s, v) => { const a = g.world.trail(id).at(s, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), v); g.cam.snap(g.hero); };
  window.where = () => ({ x: g.hero.pos.x, y: g.hero.pos.y, z: g.hero.pos.z, v: g.hero.sim.speed, scene: g.scene, mode: g.hero.sim.mode, rag: g.hero.ragOn });
  window.label = () => { const b = [...document.querySelectorAll('#hud .use')].find((q) => !q.hidden); return b ? b.textContent : ''; };
};
const tests = {
  async crash() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const a = await G.ev(() => { at('woodsmoke', 500, 9); T(6); const quiet = label(); const p = where(); game.hero.sim.bail('edge'); T(0.4); return { quiet, p, now: label(), rag: game.hero.ragOn }; });
    if (/Rewind/.test(a.quiet)) throw new Error('offered while riding fine');
    if (!a.rag) throw new Error('knocked over but not tumbling');
    if (!/Rewind/.test(a.now)) throw new Error('not offered after a crash');
    if (out) { await G.ev(async () => { game.noDraw = false; await game.settle(9000); game.tick(1 / 600); game.noDraw = true; }); await G.p.screenshot({ path: out + '/rw-offer.png' }); }
    await G.tapOn('Rewind');
    const b = await G.ev(() => { T(0.6); return { ...where(), on: game.rewind.on, note: document.querySelector('.spool')?.textContent }; });
    if (!b.on || b.note !== 'Rewinding') throw new Error('did not spool ' + JSON.stringify(b));
    if (out) { await G.ev(async () => { game.noDraw = false; await game.settle(9000); game.tick(1 / 600); game.noDraw = true; }); await G.p.screenshot({ path: out + '/rw-spool.png' }); }
    const c = await G.ev(() => { T(2.5, () => game.scene !== 'ride' ? undefined : false); return { ...where(), l: label(), note: !!document.querySelector('.spool'), pup: !!game.hero.puppet, cam: !!game.camera }; });
    if (out) { await G.ev(async () => { game.noDraw = false; await game.settle(9000); game.tick(1 / 600); game.noDraw = true; }); await G.p.screenshot({ path: out + '/rw-back.png' }); }
    const back = Math.hypot(c.x - a.p.x, c.z - a.p.z);
    if (c.scene !== 'ride' || c.mode !== 'snow' || c.rag || c.note || c.pup || c.cam || c.l) throw new Error('bad landing ' + JSON.stringify(c));
    if (back < 12 || c.y <= a.p.y) throw new Error('not back up the hill: ' + back);
    // carry on riding, crash again, go back again: no stale state
    const d = await G.ev(() => { T(5); const r = where(); game.hero.sim.bail('edge'); T(3.5); const up = where(); game.rewind.go(); T(3.5); return { r, up, e: where(), n: game.rewind.used }; });
    if (d.r.rag || d.r.v < 3 || d.n !== 2 || d.e.scene !== 'ride' || d.e.rag || d.e.y <= d.r.y) throw new Error('second time ' + JSON.stringify(d));
    // ignored, it goes away
    const f = await G.ev(() => { T(4); at('woodsmoke', 500, 6); T(1); game.hero.sim.bail('edge'); T(6.5); game.hero.sim.vel.x = 0; const rd = game.input.read.bind(game.input); game.input.read = (o, dt, air) => { const q = rd(o, dt, air); o.weight = -1; return q; }; T(9); game.input.read = rd; return label(); });
    if (/Rewind/.test(f)) throw new Error('offer never went away');
    await G.close();
    return `back ${back.toFixed(0)} m, resumes at ${c.v.toFixed(1)} m/s`;
  },
  async cliff() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const r = await G.ev(() => {
      const g = game, W = g.world, H = (x, z) => W.heightAt(x, z), res = [];
      // look for real drops: gentle above, more than 11 m lower a board length later
      for (let z = 300; z < 5800 && res.length < 60; z += 14) for (let x = 300; x < 5800; x += 14) {
        const n = { x: 0, y: 1, z: 0 }; W.normalAt(x, z, 6, n);
        const l = Math.hypot(n.x, n.z); if (l < 0.3) continue;
        const fx = n.x / l, fz = n.z / l, h = H(x, z);
        if (h - H(x + fx * 9, z + fz * 9) < 13) continue;
        const up = [10, 20, 30, 40, 55].map((d) => H(x - fx * d, z - fz * d));
        if (up[0] - h > 9 || up.some((q, i) => i && q < up[i - 1]) || up[4] - h < 6 || up[4] - h > 38) continue;
        res.push({ x, z, fx, fz });
      }
      const seen = [];
      for (const q of res) {
        g.hero.place(q.x - q.fx * 52, q.z - q.fz * 52, Math.atan2(q.fx, -q.fz), 9); g.hero.sim.invuln = 0; g.scene = 'ride'; g.rewind.clear();
        let hi = 0, top = null, off = null;
        T(9, () => { const m = g.hero.sim; if (m.mode === 'air') { if (!off) off = where(); hi = Math.max(hi, m.heightAbove); } else if (m.mode === 'snow') { if (hi >= 6) return false; hi = 0; off = null; } if (m.mode === 'bail') return false; });
        if (hi < 6.5) continue; // the cutoff is 6
        T(0.1);
        const l = label(), a = where(); if (!/Rewind/.test(l)) { seen.push({ hi, miss: l, a }); continue; }
        g.rewind.go(); T(4, () => g.scene !== 'ride' ? undefined : false);
        const b = where(), gap = Math.hypot(b.x - off.x, b.z - off.z);
        // brake hard straight away: there has to be room to stop before the edge
        const rd = g.input.read.bind(g.input); g.input.read = (o, dt, air) => { const k = rd(o, dt, air); o.weight = -1; return k; };
        let fell = 0; T(6, () => { fell = Math.max(fell, g.hero.sim.mode === 'air' ? g.hero.sim.heightAbove : 0); }); g.input.read = rd;
        seen.push({ hi: +hi.toFixed(1), rag: a.rag, back: +gap.toFixed(0), up: +(b.y - a.y).toFixed(0), v: +b.v.toFixed(1), fell: +fell.toFixed(1) });
        if (seen.length >= 12) break;
      }
      return { cand: res.length, seen };
    });
    await G.close();
    const ok = r.seen.filter((q) => q.back >= 10 && q.up > 5);
    if (ok.length < 3 || ok.length < r.seen.length) throw new Error(JSON.stringify(r));
    if (ok.filter((q) => q.fell < 3).length < ok.length * 0.75) throw new Error('no room to stop ' + JSON.stringify(r));
    return JSON.stringify(r.seen);
  },
  /** reduced motion: a plain cut instead of the tape running back */
  async calm() {
    const G = await open({ query: 'ride=1' });
    await G.ev(setup);
    await G.p.emulateMedia({ reducedMotion: 'reduce' });
    await G.ev(() => { at('woodsmoke', 500, 9); });
    await G.p.waitForTimeout(4000);
    const a = await G.ev(() => { game.hero.sim.bail('edge'); return where(); });
    await G.p.waitForTimeout(700); await G.tapOn('Rewind'); await G.p.waitForTimeout(150);
    const mid = await G.ev(() => !!document.querySelector('.spool')); await G.p.waitForTimeout(1500);
    const c = await G.ev(() => where()); await G.close();
    if (mid || c.scene !== 'ride' || c.rag || c.y <= a.y) throw new Error(JSON.stringify({ mid, a, c }));
    return 'cuts straight back';
  },
  async never() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const r = await G.ev(async () => {
      const g = game, seen = [];
      const or = g.input.read.bind(g.input); let ap = null;
      g.input.read = (i, dt, air) => { const a = or(i, dt, air); if (ap && !g.hero.ragOn) Object.assign(i, ap.update(g.hero.sim, dt)); return a; };
      // built jumps, however big, are not falls
      let hi = 0, bails = 0, n = 0;
      for (const f of g.world.features.filter((q) => q.kind === 'kicker' && q.design >= 14)) {
        g.hero.place(f.x - f.fx * (f.len + 6), f.z - f.fz * (f.len + 6), Math.atan2(f.fx, -f.fz), f.design); g.rewind.clear();
        ap = { update: () => ({ lean: 0, weight: 0, crouch: 0.9, pop: false }) };
        T(5, () => { if (g.hero.ragOn) { bails++; return false; } if (g.hero.sim.mode === 'air') hi = Math.max(hi, g.hero.sim.heightAbove); if (/Rewind/.test(label())) { seen.push(f.name); return false; } });
        g.hero.ragOn = false; n++;
      }
      ap = null; g.input.read = or;
      // contests and races stand on their own
      at('woodsmoke', 500, 9); g.rewind.clear(); T(4); g.locked = true; g.hero.sim.bail('edge'); T(0.5); const con = label(); g.locked = false; T(8);
      // taken by an avalanche
      at('woodsmoke', 500, 9); T(4); g.hero.sim.bail('slide'); T(0.5); const slide = label(); T(8);
      // leaving the hill mid-rewind
      at('woodsmoke', 500, 9); T(5); g.hero.sim.bail('edge'); T(1); g.rewind.go(); T(0.3); const on = g.rewind.on; g.scene = 'hub'; T(0.5);
      return { seen, hi, bails, n, con, slide, on, off: g.rewind.on, pup: !!g.hero.puppet, note: !!document.querySelector('.spool') };
    });
    await G.close();
    if (r.n < 5 || r.hi < 2 || r.seen.length || /Rewind/.test(r.con + r.slide) || !r.on || r.off || r.pup || r.note) throw new Error(JSON.stringify(r));
    return JSON.stringify(r);
  },
};
(async () => {
  const only = process.argv[2]?.split(','), names = Object.keys(tests).filter((n) => !only || only.includes(n));
  const res = await Promise.all(names.map(async (n) => { const t = Date.now(); try { console.log('ok  ', n, ((Date.now() - t) / 1000).toFixed(0) + 's', await tests[n]()); return true; } catch (e) { console.log('FAIL', n, String(e.message).slice(0, 1800)); return false; } }));
  console.log(res.every(Boolean) ? 'PASS' : 'FAIL'); process.exit(res.every(Boolean) ? 0 : 1);
})();
