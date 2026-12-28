// One section per feature, run side by side:  node tests/e2e/features.cjs [ghost,clips,lift,finds,photo,onehand,tilt,cameras]
const { open, wait } = require('./lib.cjs');
const out = process.env.OUT, only = process.argv[2]?.split(',');
const tests = {
  // ride a whole trail, share it as a link, open the link in a clean browser, race it
  async ghost() {
    const G = await open({ query: 'manual=1&ride=1' });
    const url = await G.ev(async () => {
      const g = game, { Autopilot } = await import('/src/sim/autopilot.ts'), { encodeGhost, loadGhost } = await import('/src/game/ghosts.ts');
      g.save.tutorial = true; g.events.startTrail('lantern');
      const ap = new Autopilot(g.world, g.world.trail('lantern')), or = g.input.read.bind(g.input);
      g.input.read = (i, dt, air) => { const a = or(i, dt, air); if (!g.hero.ragOn) Object.assign(i, ap.update(g.hero.sim, dt)); return a; };
      for (let t = 0; t < 260 && !loadGhost('lantern'); t += 1 / 60) g.tick(1 / 60);
      const gh = loadGhost('lantern'); if (!gh) throw new Error('no ghost saved');
      return { link: '#r=' + await encodeGhost({ ...gh, who: 'Ana <b>' }), time: gh.time, raw: gh.b.length };
    });
    await G.close();
    const H = await open({ query: 'manual=1' }); // fresh context, nothing saved
    await H.p.goto('about:blank'); await H.p.goto((process.env.URL || 'http://localhost:5199/') + '?gl=1&q=low&manual=1' + url.link); await H.p.waitForFunction(() => window.ready); await H.p.waitForTimeout(600);
    const inv = await H.ev(() => document.querySelector('.invite')?.textContent || '');
    if (!/wants a race/.test(inv) || /</.test(inv)) throw new Error('invite: ' + inv);
    if (out) await H.p.screenshot({ path: out + '/f-invite.png' });
    await H.tapOn('Race them');
    const r = await H.ev(async () => { const g = game; g.noDraw = true; const T = (s) => { for (let t = 0; t < s; t += 1 / 60) g.tick(1 / 60); }; T(1); for (let k = 0; k < 40 && g.scene !== 'ride'; k++) { await new Promise((q) => setTimeout(q, 20)); T(0.2); } const G = g.events.ghost ?? g.events.ghostRider, a = G && { ...G.pos }; T(9); return { trial: !!g.events.trial, scene: g.scene, a, b: G && { ...G.pos }, keys: Object.keys(g.events) }; });
    if (!r.trial) throw new Error('race did not start ' + JSON.stringify(r));
    await H.close();
    return `link ${url.link.length} chars for ${url.time.toFixed(0)} s (${url.raw} raw)`;
  },
  // clips cut themselves, survive a reload, play, and come out as a video file
  async clips() {
    const G = await open({ query: 'ride=1', w: 480, h: 222 }); // small: every frame here is drawn on the CPU
    await G.ev(async () => {
      const g = game; g.save.tutorial = true; g.manual = true;
      const T = (s) => { for (let t = 0; t < s; t += 1 / 60) g.tick(1 / 60); };
      for (const [x, n] of [[0, 'Backside 360 Melon'], [1, 'Method Air'], [2, 'Backside 720']]) { const a = g.world.trail('woodsmoke').at(60 + x * 90, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), 9); T(4); g.replay.cut('trick', n, 900 + x * 300, 3, 1.4); }
      g.hero.bail?.('landing', 9); T(4);
      g.manual = false;
    });
    await wait(500);
    const n = await G.ev(() => [game.replay.clips.length, game.replay.slams.length]);
    await G.ev(() => game.persist());
    const H = await open({ ctx: G.c, query: '' }); await wait(500);
    const m = await H.ev(() => [game.replay.clips.length, game.replay.slams.length]);
    if (n[0] < 3 || m[0] !== n[0]) throw new Error(`clips ${n} then ${m} after reload`);
    const f = await H.ev(async () => { const g = game; g.noDraw = false; const { titles } = await import('/src/ui/menu.ts'); let stop; await new Promise((res) => { g.replay.play(g.replay.clips.slice(0, 1), { done: res }); stop = g.replay.film(titles(g, 'Tester', () => 'Backside 720', () => 0)); }); const f = await stop(); g.replay.stop(); return f && { n: f.name, s: f.size, t: f.type }; });
    if (!f || f.s < 20000) throw new Error('no video ' + JSON.stringify(f));
    await H.ev(() => menu.open('part', {})); await wait(3600);
    if (out) await H.p.screenshot({ path: out + '/f-part.png' });
    const cap = await H.ev(() => document.querySelector('.partcap').textContent);
    const errs = H.errors.concat(G.errors); await G.close(); if (errs.length) throw new Error(errs[0]);
    return `${n[0]} clips, ${n[1]} slam, video ${f.n} ${(f.s / 1e3).toFixed(0)} kB, part shows "${cap}"`;
  },
  // rivals sit down, talk, and offer a race at the top; lines can be spotted from the chair
  async lift() {
    const G = await open({ query: 'manual=1&ride=1' });
    const r = await G.ev(() => {
      const g = game, said = [], R = Math.random; g.save.tutorial = true; g.save.xp = 30000; g.save.stats.lifts = 9;
      const say = g.hud.say.bind(g.hud); g.hud.say = (w, t) => { said.push(w + ': ' + t); say(w, t); };
      Math.random = () => 0.1; g.lifts.board('hearth_quad'); Math.random = R;
      const seen = new Set(); let k = 0;
      for (let t = 0; t < 330 && g.lifts.ride; t += 1 / 60) { g.input.lookX = Math.sin(t * 0.35) * 3; g.input.lookY = Math.cos(t * 0.21) * 0.8; g.tick(1 / 60); const q = g.scout.target; if (q && !seen.has(q.id)) { seen.add(q.id); g.scout.mark(); } k++; }
      const top = g.scene; for (let i = 0; i < 30; i++) g.tick(1 / 60);
      const pr = [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent).filter((t) => /Race/.test(t));
      return { said, seen: [...seen], pins: g.save.pins.length, spotted: g.save.spotted, top, pr };
    });
    await G.close();
    if (r.said.length < 2) throw new Error('nobody talked'); if (!r.pr.length) throw new Error('no duel offer'); if (!r.seen.length) throw new Error('nothing to spot');
    return `${r.said.length} lines ("${r.said[0].slice(0, 60)}"), spotted ${r.seen.join(' ')}, offer "${r.pr[0]}"`;
  },
  // every lost thing sits on snow you can stand on, and picks up when you ride through it
  async finds() {
    const G = await open({ query: 'manual=1&ride=1' });
    const r = await G.ev(async () => {
      const g = game, { FINDS, LINES } = await import('/src/game/content.ts'), bad = []; g.save.tutorial = true;
      for (const f of FINDS) { const n = { x: 0, y: 1, z: 0 }; g.world.normalAt(f.x, f.z, 2, n); g.hero.place(f.x + n.x * -6, f.z + n.z * -6, Math.atan2(n.x, -n.z), 4); for (let i = 0; i < 180 && !g.save.found.includes(f.id); i++) g.tick(1 / 60); if (!g.save.found.includes(f.id)) { g.hero.place(f.x, f.z, 0, 0.5); for (let i = 0; i < 40; i++) g.tick(1 / 60); bad.push(`${f.id}${g.save.found.includes(f.id) ? ' only on foot' : ' UNREACHABLE'} slope ${(Math.acos(n.y) * 57.3).toFixed(0)}`); } }
      return { n: FINDS.length, got: g.save.found.length, secret: g.save.flags.includes('secretLift'), bad, lines: LINES.length };
    });
    await G.close();
    if (r.got !== r.n || !r.secret) throw new Error(JSON.stringify(r));
    return `${r.got} of ${r.n} collected, secret lift opened${r.bad.length ? ', awkward: ' + r.bad.join('; ') : ''}`;
  },
  async photo() {
    const G = await open({ query: 'manual=1&ride=1', draw: true });
    const r = await G.ev(async () => { const g = game; for (let i = 0; i < 20; i++) { g.noDraw = i < 18; g.tick(1 / 60); } menu.open('photo'); g.tick(1 / 60); const a = []; for (const f of [0, 2]) { g.photo.filter = f; g.photo.preview(); const b = await g.photo.shoot(); const im = await createImageBitmap(b), c = new OffscreenCanvas(32, 32), x = c.getContext('2d'); x.drawImage(im, 0, 0, 32, 32); const d = x.getImageData(0, 0, 32, 32).data; let s = 0, v = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; s /= 3072; for (let i = 0; i < d.length; i += 4) v += ((d[i] + d[i + 1] + d[i + 2]) / 3 - s) ** 2; a.push([b.type, b.size, im.width, im.height, Math.round(s), Math.round(Math.sqrt(v / 1024))]); } return a; });
    await G.close();
    if (r.some((q) => q[1] < 10000 || q[5] < 8)) throw new Error('blank photo ' + JSON.stringify(r));
    return JSON.stringify(r);
  },
  // the whole trick loop with one finger
  async onehand() {
    const G = await open({ query: 'ride=1' }), { touch, ev } = G;
    await ev(() => { const g = game; g.save.tutorial = true; g.save.settings.input.oneHand = true; g.applySettings(); g.save.settings.assist = 'full'; g.applySettings(); const a = g.world.trail('woodsmoke').at(80, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), 8); window.log = []; const l = g.hooks.land; l?.push?.((i) => log.push(i.airTime)); });
    await touch.down(1, 600, 200); await touch.glide(1, 660, 200, 150); await wait(500);
    const lean = await ev(() => game.hero.sim.edge);
    await touch.glide(1, 600, 200, 150); await touch.glide(1, 600, 275, 160); await wait(450);
    const cr = await ev(() => game.hero.sim.crouch);
    await touch.glide(1, 600, 150, 70); await wait(120);
    const air = await ev(() => game.hero.sim.mode); await touch.up(1); await wait(1500);
    // back to open snow: the turn above ends up in the trees
    await ev(() => { const g = game, a = g.world.trail('woodsmoke').at(500, 0); g.hero.place(a.x, a.z, Math.atan2(a.fx, -a.fz), 13); });
    await touch.tap(600, 200); await wait(60); await touch.down(2, 600, 200); const v0 = await ev(() => game.hero.sim.speed); await wait(2600); const v1 = await ev(() => game.hero.sim.speed); await touch.up(2);
    await G.close();
    if (Math.abs(lean) < 0.12) throw new Error('no edge ' + lean); if (cr < 0.4) throw new Error('no load ' + cr); if (air !== 'air') throw new Error('no pop: ' + air); if (v1 > v0 * 0.75) throw new Error(`no brake ${v0} ${v1}`);
    return `edge ${lean.toFixed(2)}, crouch ${cr.toFixed(2)}, pop ok, brake ${v0.toFixed(1)} to ${v1.toFixed(1)} m/s`;
  },
  // two fingers change the camera, through all of them, and pause works by touch
  async cameras() {
    const G = await open({ query: 'ride=1' }), { cdp, ev } = G, c = [];
    await ev(() => { game.save.tutorial = true; game.save.settings.input.twoFinger = 'camera'; });
    for (let i = 0; i < 4; i++) { c.push(await ev(() => game.cam.mode)); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 250, y: 220, id: 1 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 590, y: 220, id: 2 }] }); await wait(50); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: 250, y: 220, id: 1 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: 590, y: 220, id: 2 }] }); await wait(400); }
    await G.tapOn('Pause'); await wait(200); const p = await ev(() => menu.top?.name); await G.close();
    if (new Set(c).size < 3) throw new Error('cameras ' + c); if (p !== 'pause') throw new Error('pause: ' + p);
    return c.join(' ');
  },
};
(async () => {
  const names = Object.keys(tests).filter((n) => !only || only.includes(n)); let bad = 0;
  const q = [...names];
  await Promise.all([0, 1, 2].map(async () => { while (q.length) { const n = q.shift(), t = Date.now(); try { const r = await tests[n](); console.log(`ok   ${n} ${((Date.now() - t) / 1000).toFixed(0)}s  ${r}`); } catch (e) { bad++; console.log(`FAIL ${n} ${String(e.stack || e).slice(0, 700)}`); } } }));
  console.log(bad ? bad + ' failed' : 'PASS'); process.exit(bad ? 1 : 0);
})();
