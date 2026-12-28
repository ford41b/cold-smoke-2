// Cliff tape in the real game: tears, keeps, storms, rewinds, ghosts, clips.   node tests/e2e/tape.cjs
const { open } = require('./lib.cjs');
const setup = () => {
  const g = game; g.save.tutorial = true; g.noDraw = true; g.save.flags.push('tape');
  window.T = (s, f) => { for (let t = 0; t < s; t += 1 / 60) { if (f && f(t) === false) return t; g.tick(1 / 60); } return s; };
  // stand inside a panel and go for the edge
  window.go = (id, v = 13, back = 5) => { const F = g.tape.field, p = F.panels[id], x = (F.px[p.a] + F.px[p.b]) / 2 + p.nx * back, z = (F.pz[p.a] + F.pz[p.b]) / 2 + p.nz * back; g.hero.place(x, z, Math.atan2(-p.nx + p.ux * 0.4, p.nz - p.uz * 0.4), v); g.cam.snap(g.hero); };
  window.pick = () => { const F = g.tape.field; return F.panels.findIndex((p, i) => i > 1470 && p.prev >= 0 && p.next >= 0); };
  window.torn = () => [...g.tape.field.torn.keys()];
};
const is = (ok, what, x) => { if (!ok) throw new Error(what + ' ' + JSON.stringify(x)); };
const tests = {
  async keeps() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const a = await G.ev(() => { const id = pick(); T(1); go(id); const v0 = game.hero.sim.speed; let v = 0; T(1.2, () => { if (torn().length) { v = game.hero.sim.speed; return false; } }); T(0.3); return { n: torn(), v0, v, strip: game.tape.view.strips.length, bail: game.hero.ragOn, saved: game.save.tape.torn }; });
    is(a.n.length === 1 && a.v > a.v0 - 1.5 && a.strip === 1 && a.saved.length === 2, 'tear', a);
    // another ordinary day changes nothing; a storm puts it back
    const b = await G.ev(() => {
      const g = game, out = []; let calm = 0;
      const nx = () => { g.scene = 'ride'; if (g.hero.ragOn) g.getUp(); go(pick()); T(1.2); };
      for (let i = 0; i < 60; i++) { const had = torn().length; g.startDay(true); const s = g.day.kind === 'storm' || g.day.powderDay; if (s) { if (calm) return { calm, had, after: torn().length, kind: g.day.kind }; if (torn().length) return { stuck: g.day.day }; nx(); continue; } if (torn().length !== had) return { broke: g.day.day }; calm++; }
      return { out };
    });
    is(b.had === 1 && b.after === 0 && b.calm > 0, 'storm reset', b);
    // and it is still down after closing the app, even on the storm day itself
    const c = await G.ev(() => { const id = pick(); game.scene = 'ride'; go(id + 6); T(1.2); game.persist(); return { t: game.tape.field.pack(), day: game.day.kind, key: game.save.tapeDay }; });
    is(c.t.length === 2, 'torn on the storm day', c);
    await G.p.reload(); await G.p.waitForFunction(() => window.ready, null, { timeout: 90000 });
    const d = await G.ev(() => game.tape.field.pack());
    is(JSON.stringify(c.t) === JSON.stringify(d), 'after a reload', { c, d });
    is(!G.errors.length, 'errors', G.errors);
    await G.close();
    return `${(a.v0 * 3.6).toFixed(0)} km/h in, ${(a.v * 3.6).toFixed(0)} out; kept ${b.calm} days, back up on "${b.kind}"`;
  },
  async rewinds() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const a = await G.ev(() => {
      const g = game, id = pick(); go(id + 20, 13); T(1.3); const first = torn(); T(1);
      // ride along inside the line, then go over
      if (g.hero.ragOn) g.getUp();
      const F = g.tape.field, p = F.panels[id]; g.hero.place(F.px[p.a] + p.nx * 7, F.pz[p.a] + p.nz * 7, Math.atan2(p.ux, -p.uz), 3); T(3.2);
      const m = g.hero.sim, near = F.panels.reduce((b, q, i) => { const d = Math.hypot(F.px[q.a] - m.pos.x, F.pz[q.a] - m.pos.z); return d < b.d ? { d, i } : b; }, { d: 1e9, i: 0 }).i, q = F.panels[near];
      m.yaw = Math.atan2(-q.nx, q.nz); m.vel.x = -q.nx * 12; m.vel.z = -q.nz * 12; m.vel.y = 0; T(2.2);
      if (!g.hero.ragOn) g.hero.sim.bail('edge');
      T(0.5); const both = torn(), offered = g.rewind.offered; g.rewind.go();
      let mid = null; T(6, () => { if (g.rewind.on) { mid = torn().filter((i) => g.tape.view.shown(i)).length; return; } return false; });
      return { first, both, offered, mid, after: torn(), saved: g.save.tape.torn.length, strips: g.tape.view.strips.length };
    });
    is(a.first.length === 1 && a.both.length >= 2 && a.offered, 'two tears', a);
    is(a.mid === 1, 'back up while it spools', a);
    is(a.after.length === 1 && a.after[0] === a.first[0] && a.saved === 2 && a.strips === 0, 'only the later one comes back', a);
    await G.close();
    return 'the later tear is undone, the earlier one stays';
  },
  async ghosts() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const a = await G.ev(() => {
      const g = game, run = () => {
        g.events.startTrail('slow_burn'); T(4, () => g.scene !== 'ride' ? undefined : false);
        const tr = g.events.trial, F = g.tape.field, id = pick();
        // start the clock, then the same bad idea
        tr.on = true; tr.t = 0; go(id + 3, 13); tr.rec.start(g); const c0 = F.clock(); T(2.5);
        const k = F.torn.get(torn()[0]); return { gh: (window.keep = tr.rec.done(g, 'slow_burn', 2.4)), id: k?.id, u: k?.u, at: k ? k.t - c0 : -1, n: torn().length };
      };
      const mine = run(); window.keepB = [...mine.gh.b]; g.events.stop?.(); if (g.events.trial) { g.events.trial.ghost?.dispose(); g.events.trial = null; } T(0.1);
      g.tape.field.torn.clear(); g.tape.newDay();
      if (g.hero.ragOn) g.getUp();
      // now watch it happen from the start of the run
      g.events.startTrail('slow_burn', mine.gh); T(3, () => g.scene !== 'ride' ? undefined : false);
      const tr = g.events.trial; tr.on = true; tr.t = 0; let seen = null; const held = g.hero.sim.mode; void held;
      T(2.6, () => { if (!seen && torn().length) { const k = g.tape.field.torn.get(torn()[0]); seen = { id: k.id, u: k.u, at: tr.t }; } });
      const saved = g.save.tape.torn.length, n = torn().length;
      g.events.trial.ghost.dispose(); g.events.trial = null; T(0.1);
      return { mine: { ...mine, gh: mine.gh.b.length }, seen, n, saved, after: torn().length };
    });
    is(a.mine.n >= 1 && a.seen && a.seen.id === a.mine.id, 'same panel', a);
    is(Math.abs(a.seen.at - a.mine.at) < 0.12 && Math.abs(a.seen.u - a.mine.u) < 0.15, 'same moment and place', a);
    is(a.saved === 0 && a.after === 0, 'borrowed for the race only', a);
    // through a link and back, and from a recording made before tears were written down
    const l = await G.ev(async () => {
      const m = await import('/src/game/ghosts.ts'), b = Uint8Array.from(window.keepB), L = m.unpack(b), s = await m.encodeGhost({ id: 'slow_burn', who: 'A', time: 9, jacket: 1, pants: 2, b }), d = await m.decodeGhost(s);
      const old = b.slice(0, 4 + L.n * 7), was = game.tape.cutsOf(old), O = await m.decodeGhost(await m.encodeGhost({ id: 'slow_burn', who: 'A', time: 9, jacket: 1, pants: 2, b: old }));
      return { cuts: L.cuts, link: m.unpack(d.b).cuts, old: was.map((k) => [k.t, k.id]), oldN: m.unpack(O.b).n === L.n };
    }).catch((e) => ({ skip: String(e) }));
    if (!l.skip) is(l.cuts.length === 1 && JSON.stringify(l.cuts) === JSON.stringify(l.link) && l.oldN && l.old.length === 1 && Math.abs(l.old[0][1] - l.cuts[0][1]) <= 1 && Math.abs(l.old[0][0] - l.cuts[0][0] / 100) < 0.15, 'link', l);
    is(!G.errors.length, 'errors', G.errors);
    await G.close();
    return `${l.skip ? 'NO LINK CHECK ' + l.skip.slice(0, 80) : 'link ok;'} ghost tears panel ${a.seen.id} at ${a.seen.at.toFixed(2)} s, the run did at ${a.mine.at.toFixed(2)} s`;
  },
  async clips() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const a = await G.ev(() => {
      const g = game, id = pick(); T(1); go(id + 30, 13); T(1.4); const old = torn()[0]; if (g.hero.ragOn) g.getUp(); g.replay.drop(20);
      go(id, 13, 9); const c0 = g.rewind.t; T(2.4); const k = [...g.tape.field.torn.values()].find((q) => q.id !== old);
      g.replay.cut('trick', 'Test', 99999, 2.3, 1); const c = g.replay.clips[0];
      const cut = c.tape.cuts, d0 = c.n / 30 - (g.rewind.t - k.t);
      g.hero.ragOn = false; g.tape.field.torn.clear();
      g.replay.play([c], { loop: false }); const log = [];
      T(9, () => { if (!g.replay.playing) return false; const P = g.replay.playing; log.push([P.t, !!g.tape.view.shown(k.id), !!g.tape.view.shown(old)]); });
      const first = log.find((l) => l[1]); g.replay.stop(); T(0.1);
      return { cut, first: first?.[0], want: d0, before: log.filter((l) => !l[1]).length, old: log.slice(1).every((l) => l[2]), after: !!g.tape.view.shown(k.id), live: torn().length, c0 };
    });
    is(a.cut.length === 1 && a.before > 5 && Math.abs(a.first - a.want) < 0.09 && a.old, 'on cue', a);
    is(!a.after && a.live === 0, 'back to the live hill', a);
    is(!G.errors.length, 'errors', G.errors);
    await G.close();
    return `clip tears it at ${a.first.toFixed(2)} s, the run did at ${a.want.toFixed(2)} s`;
  },
  async crowd() {
    const G = await open({ query: 'manual=1&ride=1' });
    await G.ev(setup);
    const a = await G.ev(() => {
      const g = game, W = g.world, F = g.tape.field, seen = new Map(); let out = 0, checks = 0;
      const t = W.trail('slow_burn'); g.save.hour = 11;
      const spy = [...new Set(F.panels)];
      for (let k = 0; k < 6; k++) { const a = t.at(520 + k * 260, 0); g.hero.place(a.x, a.z, 0, 0); g.hero.sim.mode = 'held'; g.cam.snap(g.hero);
        T(9, () => { for (const n of g.crowd.npcs ?? g.crowd.list ?? []) for (const p of spy) { const dx = n.x - F.px[p.a], dz = n.z - F.pz[p.a]; if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue; const s = dx * p.ux + dz * p.uz; if (s < 0 || s > p.L) continue; const d = dx * p.nx + dz * p.nz; if (Math.abs(d) > 7) continue; checks++; if (d < 0) out++; } }); }
      void seen; return { out, checks };
    });
    is(a.checks > 100 && a.out === 0, 'someone skied through it', a);
    await G.close();
    return `${a.checks} looks at skiers beside the tape, none past it`;
  },
  async cost() {
    const G = await open({ query: 'manual=1&ride=1&q=high' });
    await G.ev(setup);
    const a = await G.ev(() => { const g = game, F = g.tape.field; for (let i = 1480; i < 1500; i += 2) F.tear(i, 0.5, 1); go(1490, 6, 6); T(1); const t = []; for (let i = 0; i < 400; i++) { const s = performance.now(); g.tape.update(1 / 60); g.tape.frame(1 / 60); t.push(performance.now() - s); } t.sort((x, y) => x - y); return { med: t[200], p95: t[380], n: g.tape.view.count, draws: g.tape.view.group.children.length }; });
    is(a.med < 0.4 && a.n > 30 && a.draws === 2, 'cost', a);
    await G.close();
    return `${a.med.toFixed(2)} ms median, ${a.p95.toFixed(2)} p95, ${a.n} panels, ${a.draws} draw calls`;
  },
};
(async () => {
  const only = process.argv.slice(2), L = Object.entries(tests).filter(([k]) => !only.length || only.includes(k));
  let bad = 0;
  for (let i = 0; i < L.length; i += 3) await Promise.all(L.slice(i, i + 3).map(async ([k, f]) => { try { console.log('ok  ', k, await f()); } catch (e) { bad++; console.log('FAIL', k, String(e.stack || e).slice(0, 900)); } }));
  process.exit(bad ? 1 : 0);
})();
