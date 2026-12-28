// The conductor. Owns the clock and the hero, and asks each system to do its
// part once per frame. Systems live in their own files and hang off `g`.
import { Engine, QUALITY, type Quality } from '../render/engine.ts';
import { U } from '../render/shade.ts';
import { T, THREE } from '../render/tsl.ts';
import { RiderShadow, loadBodies } from '../render/riderMesh.ts';
import { Snowfall, Spray, Puff } from '../render/particles.ts';
import { loadWorld } from '../world/load.ts';
import type { World } from '../world/world.ts';
import { SnowState } from '../world/snow.ts';
import type { Weather } from '../render/sky.ts';
import { Actor } from './actor.ts';
import { Lifts } from './lifts.ts';
import { Progress } from './progress.ts';
import { Crowd } from './crowd.ts';
import { Replay } from './replay.ts';
import { Events } from './events.ts';
import { Scout } from './scout.ts';
import { Social } from './social.ts';
import { Avalanche } from './avalanche.ts';
import { Tutorial } from './tutorial.ts';
import { Rewind } from './rewind.ts';
import { CliffTape } from './tape.ts';
import { Photo } from './photo.ts';
import { levelFor } from './content.ts';
import { Resort, inCave } from '../world/resort.ts';
import { ResortView } from '../render/resort.ts';
import { GameCamera, CAM_MODES } from './camera.ts';
import { Judge } from './tricks.ts';
import { Input, type Action } from '../input/input.ts';
import { Sound } from '../audio/sound.ts';
import { Music } from '../audio/music.ts';
import { Haptics } from '../audio/haptics.ts';
import { CLOCK, makeDay, weatherAt, type DayInfo } from './day.ts';
import { loadSave, writeSave, type Save } from './save.ts';
import { clamp, clamp01, damp, lerp, smooth } from '../core/math.ts';
import type { LandInfo } from '../sim/rider.ts';
import { GLADES } from '../world/layout.ts';
import { Hud } from '../ui/hud.ts';

export type Scene = 'boot' | 'hub' | 'ride' | 'lift' | 'cut' | 'photo';

export interface System {
  /** simulation, in game seconds */
  update?(dt: number): void;
  newDay?(): void;
}

export class Game {
  canvas: HTMLCanvasElement;
  ui: { touch: HTMLElement; hud: HTMLElement; menu: HTMLElement };
  hud!: Hud;
  eng!: Engine;
  world!: World;
  worker!: Worker;
  snow = new SnowState();
  save: Save;
  fresh: boolean;
  day: DayInfo;
  wx: Weather = { cloud: 0.1, snow: 0, wind: 3, windDir: 1, fog: 0, mist: 0 };
  hero!: Actor;
  cam!: GameCamera;
  judge!: Judge;
  input!: Input;
  snd = new Sound();
  music = new Music(this.snd);
  hap = new Haptics();
  lifts!: Lifts;
  prog!: Progress;
  crowd!: Crowd;
  replay!: Replay;
  events!: Events;
  scout!: Scout;
  social!: Social;
  slide!: Avalanche;
  tut!: Tutorial;
  photo!: Photo;
  rewind!: Rewind;
  tape!: CliffTape;
  /** pin the weather for replays and contests */
  wxHold: Partial<Weather> | null = null;
  resort!: Resort;
  view!: ResortView;
  spray!: Spray;
  flakes!: Snowfall;
  shadow!: RiderShadow;
  scene: Scene = 'boot';
  paused = false;
  /** 1 = real time */
  timeScale = 1;
  slowT = 0;
  now = 0;
  systems: System[] = [];
  density = 1;
  wxT = 0;
  bailHold = 0;
  private bailTouchClear = true;
  runDist = 0;
  airTop = 0;
  duckT = 0;
  manual = false;
  /** camera override: replay, photo, lifts and menus */
  camera: ((dt: number) => void) | null = null;
  seated = false;
  hooks = {
    land: [] as ((i: LandInfo) => void)[], bail: [] as ((cause: string, speed: number) => void)[], pop: [] as (() => void)[], takeoff: [] as (() => void)[], getUp: [] as (() => void)[],
    brush: [] as ((x: number, z: number) => void)[], near: [] as (() => void)[], frame: [] as ((dt: number) => void)[], action: [] as ((a: Action) => boolean | void)[], day: [] as (() => void)[], /** after the frame is drawn */ post: [] as (() => void)[],
  };
  private frames: number[] = [];
  private adaptT = 0;
  private last = 0;
  avgMs = 16;

  constructor(canvas: HTMLCanvasElement, ui: Game['ui']) {
    this.canvas = canvas;
    this.ui = ui;
    const l = loadSave();
    this.save = l.save;
    this.fresh = l.fresh;
    this.day = makeDay(this.save.seed, this.save.day);
  }

  async boot(q: Quality, forceGL: boolean, progress: (p: number, what: string) => void) {
    const { world, worker, rider } = await loadWorld((p) => progress(p * 0.7, 'Carving the range'));
    this.world = world;
    this.worker = worker;
    loadBodies(rider);
    this.eng = new Engine(this.canvas, world, worker, q);
    await this.eng.init(forceGL);
    progress(0.75, 'Waxing boards');
    this.spray = new Spray(q.particles);
    this.flakes = new Snowfall(q.snowfall);
    this.eng.scene.add(this.spray.mesh, this.flakes.mesh);
    this.density = q.particles / 1400;
    this.resort = new Resort(world);
    this.view = new ResortView(world, this.resort);
    this.eng.scene.add(this.view.group);
    this.hero = new Actor(world, this.snow, { hero: true, outfit: this.save.outfit, art: this.save.art });
    this.eng.scene.add(this.hero.mesh.group);
    this.hero.sim.obstacles = this.resort;
    this.shadow = new RiderShadow(this.hero.mesh, q.name === 'low' ? 192 : 320);
    this.cam = new GameCamera(this.eng.camera, world);
    this.judge = new Judge(this.hero.sim);
    this.input = new Input(this.ui.touch);
    this.input.on = (a) => this.action(a);
    this.wire();
    this.hud = new Hud(this, this.ui.hud);
    this.lifts = new Lifts(this);
    this.systems.push(this.lifts);
    this.prog = new Progress(this);
    this.systems.push(this.prog);
    this.crowd = new Crowd(this, q.name === 'low' ? 4 : q.name === 'medium' ? 6 : 9);
    this.replay = new Replay(this);
    this.events = new Events(this);
    this.scout = new Scout(this);
    this.social = new Social(this);
    this.slide = new Avalanche(this);
    this.tut = new Tutorial(this);
    this.photo = new Photo(this);
    this.rewind = new Rewind(this);
    this.tape = new CliffTape(this, q.name === 'low' ? 90 : 150);
    this.systems.push(this.crowd, this.events, this.scout, this.social, this.slide, this.tut, this.rewind, this.tape);
    this.applySettings();
    this.startDay(false);
    this.eng.pre.push((r) => { if (this.hero.mesh.group.visible) this.shadow.render(r, this.hero.ragOn ? this.hero.com : this.hero.com); });
    const f = this.world.trail('first_light');
    const p = f.at(20);
    this.hero.place(p.x, p.z, Math.atan2(p.fx, -p.fz));
    this.cam.snap(this.hero);
    this.eng.focus.copy(this.hero.pos);
  }

  /** Wait until the ground around a point is ready to look at. */
  async settle(limit = 9000, on?: (p: number) => void) {
    const t0 = performance.now(), c = this.eng.camera.position;
    for (;;) {
      this.eng.stream(c.x, c.y, c.z);
      const left = this.eng.terrain.pending;
      const ok = this.eng.terrain.ready && left === 0 && this.eng.normalReady && this.eng.forest.ready;
      on?.(ok ? 1 : clamp01(1 - left / 180));
      if (ok || performance.now() - t0 > limit) return;
      await new Promise((r) => setTimeout(r, 16));
    }
  }

  private wire() {
    const s = this.hero.sim, h = this.hero;
    s.ev = {
      onPop: (v, lip) => { this.snd.pop(clamp(v / 4.5, 0.3, 1.2)); this.hap.impact(0.12 + v * 0.03); if (lip) this.judge.addFlow(2); this.hooks.pop.forEach((f) => f()); },
      onTakeoff: () => { this.judge.takeoff(h.ns); this.airTop = 0; this.hooks.takeoff.forEach((f) => f()); },
      onLand: (i) => {
        const soft = clamp01(s.surf.powder / 0.28);
        this.snd.land(i.vn, soft);
        this.hap.impact(clamp01(i.vn / 9) * lerp(1, 0.55, soft));
        this.cam.hit(i.vn);
        if (i.airTime > 0.25) h.burst(this.spray, h.pos.x, s.pos.y, h.pos.z, clamp(i.vn * 0.42, 0.6, 4.2) * (0.7 + soft * 0.7), soft, Math.round((8 + i.vn * 5) * (0.6 + soft) * this.density));
        this.judge.landed(i);
        this.hooks.land.forEach((f) => f(i));
      },
      onBail: (cause, sp) => {
        this.snd.thump(sp * 0.7 + 3);
        this.hap.bail();
        this.cam.hit(8);
        this.judge.breakCombo(true);
        this.snd.flowDown();
        this.bailHold = 0;
        this.bailTouchClear = this.input.touches.size === 0;
        h.burst(this.spray, h.pos.x, s.pos.y, h.pos.z, 2.6, 0.7, Math.round(46 * this.density));
        this.hooks.bail.forEach((f) => f(cause, sp));
      },
      onRail: (r) => { this.snd.clank(r.kind); this.hap.impact(0.25); this.judge.railStart(r, s.yaw, h.ns); },
      onRailEnd: (r, t, clean) => { this.judge.railEnd(r, t, clean); this.snd.clank(r.kind); },
      onBrush: (t) => {
        this.snd.brush(1);
        this.hap.tick();
        this.eng.forest.brush(t.x, t.z);
        this.treeDump(t.x, t.y, t.z, t.h);
        this.hooks.brush.forEach((f) => f(t.x, t.z));
      },
      onNearMiss: (d, v) => { this.snd.whoosh(clamp01(v / 18)); this.judge.nearMiss(d, v); this.hooks.near.forEach((f) => f()); },
      onEdgeCatch: () => { this.hap.impact(0.4); this.cam.hit(4); },
      onWall: (v) => { this.snd.thump(v); this.hap.impact(clamp01(v / 8)); },
    };
    h.rag.onHit = (_i, v) => { this.snd.thump(v); if (v > 3) this.hap.impact(clamp01(v / 12)); };
  }

  treeDump(x: number, y: number, z: number, h: number) {
    const n = Math.round(46 * this.density);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, k = Math.random(), r = h * 0.17 * Math.sqrt(Math.random()) * (1.1 - k * 0.7);
      this.spray.emit(x + Math.cos(a) * r, y + h * (0.12 + k * 0.6), z + Math.sin(a) * r, Math.cos(a) * 0.7, -0.4 - Math.random(), Math.sin(a) * 0.7, 1.4 + Math.random() * 1.6, 0.22 + Math.random() * 0.4, 1.5, Math.random() < 0.8 ? Puff.Powder : Puff.Grain);
    }
  }

  applySettings() {
    const s = this.save.settings;
    this.input.s = s.input;
    this.hero.sim.assist = s.assist;
    this.hero.sim.goofy = s.goofy;
    this.judge.assistMul = s.assist === 'off' ? 1.25 : s.assist === 'light' ? 1 : 0.6;
    this.cam.shake = s.shake;
    this.cam.mode = s.camera;
    this.hap.on = s.haptics;
    this.snd.vol = { master: s.master, sfx: s.sfx, music: s.music };
    this.snd.setVolumes();
  }

  // ------------------------------------------------------------- calendar
  startDay(advance: boolean) {
    if (advance) { this.save.day++; this.save.hour = 8.5; }
    this.day = makeDay(this.save.seed, this.save.day);
    const d = this.day, s = this.snow;
    s.season = d.phase;
    if (advance) s.newDay(d.newSnow, this.world);
    s.fresh = (d.newSnow / 100) * (d.phase === 'early' ? 0.8 : 1);
    s.offpiste = d.phase === 'early' ? 0.12 : d.phase === 'mid' ? clamp(0.17 + d.recent * 0.0035, 0.17, 0.42) : 0.1;
    s.ice = d.phase === 'spring' ? 0.55 : clamp(0.32 - d.newSnow * 0.02, 0.04, 0.32) + (d.kind === 'bluebird' && !d.powderDay ? 0.06 : 0);
    s.wet = 0;
    s.trackedDirty = true;
    if (!advance && this.save.hour > 9) this.traffic((this.save.hour - 8.5) * 0.6);
    this.eng.tracks.clear();
    this.eng.forest.resetSnow();
    this.wxT = 0;
    this.view.storm(this.day.stormOpen);
    for (const y of this.systems) y.newDay?.();
    this.hooks.day.forEach((f) => f());
  }

  /** The rest of the resort skis too. Slowly tracks out the hill. */
  private trafT = 0;
  traffic(hours: number) {
    const w = this.world, pd = this.day.powderDay ? 1.5 : 1;
    for (const t of w.trails) {
      const d = t.def;
      if (d.peak === 'hollowback' || d.peak === 'thimble') continue;
      if (d.stormOnly && !this.day.stormOpen) continue;
      const n = Math.round((t.len / 8) * hours * 2.2 * pd * (d.grade ? 1 : 0.45));
      for (let i = 0; i < n; i++) {
        const p = t.at(Math.random() * t.len, (Math.random() - 0.5) * d.width * (d.grade ? 1.35 : 1.8));
        this.snow.addTrack(p.x, p.z, d.grade ? 9 : 6);
      }
    }
  }

  get hour() { return this.save.hour; }
  gladeAt(x: number, z: number): string | null {
    const g = GLADES.find((q) => ((x - q[0]) / q[2]) ** 2 + ((z - q[1]) / q[3]) ** 2 < 1);
    return g ? g[5] : null;
  }

  /** Clock, sky and snow. */
  private eye = 1;
  private climate(dt: number) {
    const s = this.snow, h = this.save.hour, active = this.scene === 'ride' || this.scene === 'lift';
    if (active) {
      this.trafT += dt * CLOCK;
      if (this.trafT > 0.04 && h < 16.2) { this.traffic(this.trafT); this.trafT = 0; }
    }
    this.wxT -= dt;
    if (this.wxT > 0) return;
    this.wxT = 0.2;
    this.wx = weatherAt(this.day, this.save.seed, h);
    if (this.wxHold) Object.assign(this.wx, this.wxHold);
    // falling snow refills tracks: a storm hour puts down a few centimetres
    if (active && this.wx.snow > 0.05 && !this.paused) s.snowfall(this.wx.snow * 0.2 * CLOCK * 0.05);
    const warm = this.day.phase === 'spring' ? smooth(9.6, 13.2, h) * (1 - 0.65 * this.wx.cloud) : 0;
    s.wet = warm;
    s.ice = this.day.phase === 'spring' ? lerp(0.62, 0.05, smooth(8.8, 11, h)) : active ? clamp(s.ice + 0.000012, 0, 0.5) : s.ice;
    U.wet.value = s.wet;
    U.ice.value = s.ice;
    U.fresh.value = s.fresh;
    U.thin.value = this.day.phase === 'early' ? 0.7 - this.day.n * 0.05 : this.day.phase === 'spring' ? 0.22 : 0;
    this.eng.setDay(h, this.wx, this.day.maxEl);
    // eyes adjust to a shaded slope
    const lit = this.eng.sunAt(this.eng.camera.position.x, this.eng.camera.position.z);
    this.eye += (lit - this.eye) * 0.09;
    U.exposure.value *= lerp(1.42, 1, lerp(this.eye, 1, this.wx.cloud));
    this.eng.forest.snowLoad.value = clamp((this.day.phase === 'mid' ? 0.36 : 0.2) + Math.min(0.3, this.day.recent * 0.007) - warm * 0.2, 0.1, 0.62);
  }

  // ------------------------------------------------------------- actions
  action(a: Action) {
    for (const f of this.hooks.action) if (f(a) === true) return;
    if (a === 'camera' && this.scene === 'ride') {
      const i = CAM_MODES.indexOf(this.cam.mode);
      this.cam.mode = this.save.settings.camera = CAM_MODES[(i + 1) % CAM_MODES.length];
      this.hap.tick();
    }
    if (a === 'music') this.music.skip();
    if (a === 'use' && !this.paused && this.scene === 'ride') this.hud.pressUse();
  }
  slow(sec: number, scale = 0.35) { this.slowT = sec; this.timeScale = scale; }

  /** Contextual button. Named sources so systems do not fight over it. */
  prompts = new Map<string, { label: string; on: () => void; ic: string }>();
  prompt(src: string, label: string | null, on?: () => void, ic = 'flag') {
    if (label) this.prompts.set(src, { label, on: on!, ic }); else this.prompts.delete(src);
    const top = [...this.prompts.values()].pop();
    this.hud.use(top?.label ?? null, top?.on, top?.ic);
  }
  /** a race, contest or tutorial is running: no lifts, no menus of the free hill */
  locked = false;
  private fading = false;
  private fadeQ: (() => void)[] = [];
  fade(swap: () => void, t = 0.22) {
    if (this.manual) { swap(); return; }
    if (this.fading) { this.fadeQ.push(swap); return; }
    this.fading = true;
    this.hud.cover(() => {
      this.fading = false;
      swap();
      while (this.fadeQ.length) this.fadeQ.shift()!();
    }, t);
  }
  level() { return levelFor(this.save.xp); }
  award(note: string, pts: number) { this.judge.award(pts, note); }
  stat(k: string, v: number) { this.save.stats[k] = (this.save.stats[k] ?? 0) + v; }

  persist() {
    if ((window as any).noPersist) return;
    const realHour = this.replay?.savedHour;
    writeSave(realHour !== undefined ? { ...this.save, hour: realHour } : this.save);
  }

  // ------------------------------------------------------------- frame
  start() {
    const loop = (t: number) => {
      requestAnimationFrame(loop);
      if (this.manual) { this.last = t; return; }
      const cap = this.goal > 20 ? 31 : 0;
      if (cap && t - this.last < cap) return;
      const dt = Math.min(0.1, (t - this.last) / 1000);
      this.last = t;
      if (document.hidden) return;
      this.adapt(dt);
      this.tick(dt);
    };
    this.last = performance.now();
    requestAnimationFrame(loop);
  }

  /** Watch real frame times and trade pixels for smoothness. */
  private adapt(dt: number) {
    this.frames.push(dt * 1000);
    if (this.frames.length > 90) this.frames.shift();
    this.adaptT += dt; this.frameT += dt;
    if (this.adaptT < 1.2 || this.frames.length < 40) return;
    this.adaptT = 0;
    const f = [...this.frames].sort((a, b) => a - b);
    this.avgMs = f[Math.floor(f.length * 0.6)];
    if (this.save.settings.quality !== 'auto') return;
    const target = this.goal, e = this.eng;
    if (this.avgMs > target * 1.22) { this.lowerQuality(); }
    else if (this.avgMs < target * 1.06 && e.dynScale < 1 && ++this.good > this.patience) { this.good = 0; this.raised = this.frameT; e.dynScale = Math.min(1, e.dynScale + 0.05); e.resize(); }
    if (this.avgMs > target * 1.1) this.good = 0;
  }
  private good = 0;
  private patience = 4;
  private frameT = 0;
  private raised = -99;
  /** this phone has shown it cannot hold 60, so aim for an even 30 */
  steady = (() => { try { return localStorage.getItem('coldsmoke.steady') === '1'; } catch { return false; } })();
  /** frame time to aim for, ms */
  get goal() { return this.save.settings.fps === 30 || (this.steady && this.save.settings.quality === 'auto') ? 33.4 : 16.7; }
  /** steps already taken down from the starting tier */
  shed = 0;
  private lowerQuality() {
    const e = this.eng;
    this.good = 0;
    // a step up that did not hold: wait longer before the next try, so it stops hunting
    if (this.frameT - this.raised < 9) this.patience = Math.min(400, this.patience * 3);
    if (e.dynScale > 0.72) { e.dynScale -= this.frameT - this.raised < 9 ? 0.05 : 0.1; e.resize(); return; }
    // three steps down and still nowhere near 60: a steady 30 with the scenery left in beats a rough 40
    if (this.shed >= 3 && this.goal < 20 && this.avgMs > 20.5) {
      this.steady = true;
      try { localStorage.setItem('coldsmoke.steady', '1'); localStorage.setItem('coldsmoke.tier', e.q.name); } catch { /* private mode */ }
      e.dynScale = 0.9; e.resize(); this.frames.length = 0;
      return;
    }
    if (this.shed >= 5) return;
    this.shed++;
    // start lower next time instead of stuttering down again
    if (this.shed >= 3) { const T = ['low', 'medium', 'high', 'ultra'], i = T.indexOf(e.q.name); if (i > 0) try { localStorage.setItem('coldsmoke.tier', T[i - 1]); } catch { /* private mode */ } }
    e.shed(this.shed);
    if (this.shed === 1) this.density *= 0.65;
    if (this.shed === 4) { this.density *= 0.6; }
    this.frames.length = 0;
  }
  restoreQuality() {
    this.shed = 0;
    this.eng.restore();
    this.density = this.eng.q.particles / 1400;
    this.frames.length = 0;
  }

  tick(real: number) {
    if (this.scene === 'boot') return;
    this.input.pollPad();
    let dt = real;
    if (this.slowT > 0) { this.slowT -= real; if (this.slowT <= 0) this.timeScale = 1; }
    dt *= this.timeScale;
    if (this.paused) dt = 0;
    this.now += dt;
    const h = this.hero, m = h.sim;
    if (!this.paused) {
      if (this.scene === 'ride' || this.scene === 'lift') this.save.hour = Math.min(17.2, this.save.hour + dt * CLOCK);
      this.climate(dt);
      const riding = this.scene === 'ride';
      if (riding) {
        const alt = this.input.read(h.input, dt, m.mode === 'air');
        if (m.mode === 'air') h.grabAlt = alt;
      } else if (this.scene !== 'cut') { h.input.lean = h.input.weight = h.input.crouch = 0; h.input.grab = 0; h.input.pop = false; }
      for (const s of this.systems) s.update?.(dt);
      if (!h.ragOn && !h.seat && !h.puppet && this.scene !== 'hub') h.step(dt); // in the menu you just stand there
      if (riding) this.judge.update(dt, h.grabAlt);
      h.animate(dt);
      h.fx(dt, this.spray, this.eng.tracks, this.density);
      this.replay.update(dt);
      if (riding) this.heroSnow(dt);
      this.rescue(dt);
    }
    if (this.camera) this.camera(real); else this.cam.update(h, dt);
    for (const f of this.hooks.frame) f(real);
    this.hud.update(real);
    this.view.update(dt, this.save.hour, this.eng.camera.position, this.day.phase === 'early');
    this.cave = inCave(this.eng.camera.position.x, this.eng.camera.position.z);
    this.flakes.set(this.wx.snow * (1 - this.cave));
    this.flakes.step(dt);
    this.flakes.camVel.value.copy(this.cam.v);
    h.mesh.hideHead.value = (this.cam.mode === 'helmet' && !this.camera && !h.ragOn) || (this.scene === 'lift' && !!h.seat) ? 1 : 0;
    this.tape.frame(dt);
    this.eng.focus.copy(h.pos);
    if (!this.noDraw) { this.guns(dt); this.spray.flush(); }
    this.audio(real, dt);
    this.eng.syncTracked(this.snow);
    if (!this.noDraw) { this.eng.render(dt); for (const f of this.hooks.post) f(); } else { this.eng.time += dt; U.time.value = this.eng.time; }
  }
  /** Early season, cold enough, no storm doing the job for free: the guns run. */
  private gunT = 0;
  private guns(dt: number) {
    const on = this.day.phase === 'early' && this.day.tempC < 0 && this.wx.snow < 0.25 && this.scene !== 'boot', c = this.eng.camera.position;
    let near = 1e9;
    if (on) {
      this.gunT += dt;
      const step = 30 / this.spray.cap, n = Math.min(4, Math.floor(this.gunT / step));
      this.gunT = Math.min(step, this.gunT - n * step);
      for (const q of this.view.guns) {
        const d = Math.hypot(q.x - c.x, q.z - c.z);
        near = Math.min(near, d);
        if (d > 260) continue;
        const fx = Math.sin(q.yaw), fz = -Math.cos(q.yaw);
        for (let i = 0; i < n; i++) {
          const v = 13 + Math.random() * 5, a = (Math.random() - 0.5) * 0.3, dx = fx + fz * a, dz = fz - fx * a;
          this.spray.emit(q.x + fx * 1.1, q.y + 0.35, q.z + fz * 1.1, dx * v, 7.5 + Math.random() * 3, dz * v, 2.2 + Math.random() * 1.6, 0.8 + Math.random() * 1.1, 0.75, Puff.Powder);
        }
      }
    }
    this.env.guns = on ? clamp(1 - near / 110, 0, 1) ** 2 : 0;
  }
  /** headless playtests advance without drawing */
  noDraw = false;

  /** first tracks and distance */
  private lastCell = '';
  firstRun = 0;
  private firstCells = 0;
  private heroSnow(dt: number) {
    const m = this.hero.sim;
    this.runDist += m.speed * dt;
    if (m.mode !== 'snow' || m.speed < 3) { if (this.firstRun > 0) this.firstRun = Math.max(0, this.firstRun - dt * 0.5); return; }
    const c = `${m.pos.x >> 3},${m.pos.z >> 3}`;
    if (c === this.lastCell) return;
    this.lastCell = c;
    const untouched = this.snow.addTrack(m.pos.x, m.pos.z, 46);
    if (untouched && m.surf.powder > 0.13) {
      this.firstRun++;
      this.firstCells++;
      this.save.stats.firstTracks = (this.save.stats.firstTracks ?? 0) + 8;
      this.judge.addFlow(0.8);
      if (this.firstCells % 12 === 0) this.judge.award(120, 'First tracks');
    }
  }

  private good_ = { x: 0, z: 0, yaw: 0, t: 0 };
  private rescue(dt: number) {
    const h = this.hero, p = h.sim.pos, k = this.good_;
    // never let a bad number take the day down with it
    if (!Number.isFinite(p.x + p.y + p.z + h.sim.vel.x + h.sim.vel.y + h.sim.vel.z + h.sim.yaw)) { h.input.lean = h.input.weight = h.input.crouch = 0; h.place(k.x, k.z, k.yaw, 2); this.cam.snap(h); }
    else if ((k.t -= dt) <= 0 && h.sim.mode === 'snow') { k.x = p.x; k.z = p.z; k.yaw = h.sim.yaw; k.t = 1; }
    if (!h.ragOn) return;
    this.bailHold += dt;
    if (this.input.touches.size === 0) this.bailTouchClear = true;
    const slow = h.rag.speed < 1.1 && this.bailHold > 1.1;
    const tap = this.bailHold > 0.9 && ((this.bailTouchClear && this.input.touches.size > 0) || this.hero.input.crouch > 0.5);
    if (slow || tap || this.bailHold > 5.5) this.getUp();
  }
  getUp() {
    this.hero.getUp();
    this.snd.brush(0.6);
    this.input.clear();
    this.hooks.getUp.forEach((f) => f());
  }

  /** how far inside a cave the camera is */
  cave = 0;
  env = { hum: 0, pan: 0, slide: 0, crowd: 0, guns: 0 };
  private audio(real: number, dt: number) {
    const m = this.hero.sim, ride = this.scene === 'ride';
    this.snd.update(real, ride || this.scene === 'cut' ? m : null, { wind: this.wx.wind * (1 - 0.85 * this.cave), snow: this.wx.snow * (1 - 0.7 * this.cave), hum: this.env.hum, pan: this.env.pan, slide: this.env.slide, crowd: this.env.crowd, guns: this.env.guns, helmet: this.cam.mode === 'helmet', paused: this.paused, seated: this.seated });
    // the band drops out while you hang, and comes back on the landing
    const big = ride && m.mode === 'air' && m.airTime > 0.28 && m.airTime + m.landT > 0.95;
    this.duckT += ((big ? 0.8 : this.hero.ragOn ? 0.95 : this.paused ? 0.6 : 0) - this.duckT) * damp(big ? 9 : 6, real);
    this.music.setDuck(this.duckT);
    this.music.flow(ride ? Math.max(1, this.judge.flowLevel) : this.scene === 'lift' ? 1 : 2);
    this.music.update();
    if (ride && dt > 0) this.hap.update(dt, m);
  }
}
void T; void THREE; void QUALITY;
