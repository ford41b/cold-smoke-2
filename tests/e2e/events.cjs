// Runs contests and timed runs to the end with the autopilot on the hero.
const { chromium } = require('playwright');
const base = process.env.URL || 'http://localhost:5199/';
const JOBS = {
  slopestyle: `g.events.contest('slopestyle',{weekly:true})`, bigair: `g.events.contest('bigair',{weekly:true})`, halfpipe: `g.events.contest('halfpipe',{weekly:true})`,
  boardercross: `g.events.contest('boardercross',{weekly:true})`, freeride: `g.events.contest('freeride',{weekly:true})`,
  powder: `g.events.contest('boardercross',{powder:true})`, duel: `g.events.contest('boardercross',{duel:Object.keys(g.save.rivals)[0]||'juno',trail:'woodsmoke'})`,
  line: `g.events.startLine('${process.env.LINE || 'sparrow'}')`, trail: `g.events.startTrail('lantern')`,
};
(async () => {
  const names = process.argv[2] ? process.argv[2].split(',') : Object.keys(JOBS), b = await chromium.launch(), out = process.env.OUT;
  let bad = 0;
  await Promise.all(names.map(async (n) => {
    const p = await b.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true }), errs = [];
    p.on('pageerror', (e) => errs.push(e.stack.slice(0, 400)));
    await p.goto(base + '?gl=1&manual=1&q=low');
    await p.waitForFunction(() => window.ready, null, { timeout: 90000 });
    const r = await p.evaluate(async ({ code, n, XP }) => {
      const g = window.game, { Autopilot } = await import('/src/sim/autopilot.ts'), { TrailLine } = await import('/src/world/world.ts'), { smoothLine } = await import('/src/world/lines.ts');
      const lineOf = (l) => { const P = l.pts, n = P.length, a = P[0], b = P[1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return new TrailLine({ id: l.id, name: l.name, rating: 'black', peak: 'hearth', snow: 'natural', width: 14, grade: false, pts: [] }, smoothLine([[a[0] - ((b[0] - a[0]) / L) * 24, a[1] - ((b[1] - a[1]) / L) * 24], ...P, [P[n - 1][0] * 2 - P[n - 2][0], P[n - 1][1] * 2 - P[n - 2][1]]]).flatMap(([x, z]) => [x, z, g.world.baseH(x, z)])); };
      g.save.xp = XP; g.save.tutorial = true; g.save.lifts.push('gondola', 'tram', 'halo_quad', 'anvil_express'); g.persist();
      g.noDraw = true;
      let got = null; const on = g.events.onResult; g.events.onResult = (r) => { got = r; on(r); };
      menu.ride(() => eval(code));
      let t = 0, ap = null, lastId = ''; const tricks = []; const ot = g.judge.onTrick; g.judge.onTrick = (q) => { ot(q); tricks.push(`${q.name} ${Math.round(q.points ?? 0)}/${(q.total ?? 0).toFixed(1)}`); }; g.hooks.bail.push((c) => tricks.push('BAIL ' + c));
      const h = g.hero, orig = g.input.read.bind(g.input), log = [];
      g.input.read = (o, dt, air) => { const a = orig(o, dt, air); if (n === 'halfpipe' && !h.ragOn && g.events.con?.state === 'run') { pipe.update(h.sim, o); return a; } if (ap && !h.ragOn) { Object.assign(o, ap.update(h.sim, dt)); if (air) { o.crouch = 0.2; if (h.sim.airTime > 0.12 && h.sim.airTime < 0.2) o.flickX = 1; if (h.sim.airTime > 0.3) o.grab = 1; else o.grab = 0; } } return a; };
      // wall to wall in the halfpipe: aim across, pump the flat, pop at the lip, spin and grab
      const F = g.world.features.find((q) => q.kind === 'pipe'), pipe = { dir: 1, n: 0, prev: 'snow', update(s, inp) {
        const u = (s.pos.x - F.x) * F.fx + (s.pos.z - F.z) * F.fz, v = -(s.pos.x - F.x) * F.fz + (s.pos.z - F.z) * F.fx, vv = -s.vel.x * F.fz + s.vel.z * F.fx, yaw = Math.atan2(F.fx, -F.fz);
        if (s.mode === 'snow') { if (Math.abs(v) > 4.5 && vv * v < 0) pipe.dir = -Math.sign(v); else if (Math.abs(v) < 3) pipe.dir = Math.sign(vv) || pipe.dir; }
        if (s.mode === 'air' && pipe.prev !== 'air') pipe.n++;
        pipe.prev = s.mode;
        let e = yaw + pipe.dir * (u > -4 && u < F.len ? 0.62 : 0) - s.velYaw(); e = Math.atan2(Math.sin(e), Math.cos(e));
        const air = s.mode === 'air', spin = pipe.n % 3 !== 0;
        Object.assign(inp, { lean: air ? 0 : Math.max(-1, Math.min(1, e * 1.6)), crouch: air ? 0.2 : Math.abs(v) < 7 ? 0.9 : 0.1, pop: !air && Math.abs(v) > F.width / 2 - 1.2 && s.vel.y > 1 && v * vv > 0, weight: 0, flickX: air && spin && s.airTime > 0.1 && s.airTime < 0.118 ? -Math.sign(v) : 0, grab: air && s.airTime > 0.3 && s.landT > 0.3 ? 1 + (pipe.n % 4) : 0 });
        return inp;
      } };
      const near = () => { let best = null, bd = 60; for (const w of [...g.world.trails]) { const q = g.world.nearestOn(w, h.pos.x, h.pos.z, 60); if (q && q.dist < bd) { bd = q.dist; best = w; } } return best; };
      while (t < 260 && !got) {
        if (!ap || t % 0.5 < 1 / 60) { const T = g.events.trial, line = T?.line ? lineOf(T.line) : T?.trail || g.events.con?.line || near(); const id = line?.def?.id; if (line && id !== lastId) { ap = new Autopilot(g.world, line); ap.avoid = true; ap.jump = true; lastId = id; } }
        g.tick(1 / 60); t += 1 / 60;
        if (h.ragOn && h.ragT > 2.2) g.getUp?.();
      }
      const top = menu.top?.name;
      return { tricks: tricks.slice(0, 14), n, t: +t.toFixed(1), top, res: got && { kind: got.kind, title: got.title, place: got.place, mine: +got.mine.toFixed(2), medal: got.medal, next: !!got.next, ent: got.entries.slice(0, 4).map((e) => [e.name, +e.score.toFixed(1)]) }, stuck: got ? undefined : { pos: h.pos, v: h.sim.speed, con: g.events.con && { run: g.events.con.run, t: g.events.con.t, state: g.events.con.state }, trial: !!g.events.trial, id: lastId } };
    }, { code: JOBS[n], n, XP: +(process.env.XP || 1500) });
    if (!r.res || errs.length) bad++;
    console.log(JSON.stringify(r), errs.join('\n'));
    if (out) { await p.evaluate(async () => { game.noDraw = false; await game.settle(6000); game.tick(1 / 60); await new Promise((r) => setTimeout(r, 60)); game.tick(1 / 60); }); await p.screenshot({ path: `${out}/ev_${n}.png` }); }
    await p.close();
  }));
  await b.close();
  console.log(bad ? `FAIL ${bad}` : 'PASS');
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
