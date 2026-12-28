// Anything with a start line: legendary lines, ghost races, contests, the
// weekly event and the powder day dash.
import type { Game, System } from './game.ts';
import { Actor } from './actor.ts';
import { Autopilot } from '../sim/autopilot.ts';
import { GhostRecorder, GhostRider, loadGhost, saveGhost, type Ghost } from './ghosts.ts';
import { EXTRAS, LINES, RIVALS, rival, type Line } from './content.ts';
import type { TrailLine } from '../world/world.ts';
import { Group, Mesh } from 'three/webgpu';
import { Solid, solid, cable } from '../render/solid.ts';
import { mulberry32 } from '../core/noise.ts';
import { clamp, clamp01, lerp } from '../core/math.ts';

export type Discipline = 'slopestyle' | 'bigair' | 'halfpipe' | 'boardercross' | 'freeride';
export const DISC: Record<Discipline, { name: string; how: string; runs: number }> = {
  slopestyle: { name: 'Slopestyle', how: 'Top to bottom through the Foundry. Best of two runs. Judges want variety.', runs: 2 },
  bigair: { name: 'Big Air', how: 'One jump, three tries. Your best landed trick counts.', runs: 3 },
  halfpipe: { name: 'Halfpipe', how: 'Wall to wall down the Crucible. Best of two runs.', runs: 2 },
  boardercross: { name: 'Boardercross', how: 'Four riders on Rattler. First across the line.', runs: 1 },
  freeride: { name: 'Freeride', how: 'Pick a line down the face. Speed, drops, trees and no falls.', runs: 1 },
};
export interface Stop { id: string; name: string; kind: Discipline; level: number; edge: number; purse: number }
export const TOUR: Stop[] = [
  { id: 't1', name: 'Ember Open', kind: 'slopestyle', level: 4, edge: -0.05, purse: 250 },
  { id: 't2', name: 'Midway Big Air', kind: 'bigair', level: 6, edge: 0, purse: 350 },
  { id: 't3', name: 'Rattler Cup', kind: 'boardercross', level: 9, edge: 0.02, purse: 450 },
  { id: 't4', name: 'Halo Freeride', kind: 'freeride', level: 12, edge: 0.04, purse: 600 },
  { id: 't5', name: 'Crucible Classic', kind: 'halfpipe', level: 15, edge: 0.06, purse: 800 },
  { id: 't6', name: 'World Final', kind: 'slopestyle', level: 18, edge: 0.1, purse: 2500 },
];
export const TOUR_PTS = [100, 80, 65, 55, 45, 40, 35, 30];
export interface Entry { id: string; name: string; score: number; me?: boolean; out?: boolean }
export interface Result { title: string; kind: string; entries: Entry[]; place: number; mine: number; unit: 'pts' | 'time'; medal?: number; best?: boolean; prev?: number; ghost?: Ghost | null; again?: () => void; note?: string; run?: number; runs?: number; next?: () => void; line?: Line; quote?: { who: string; text: string } }

interface Racer { a: Actor; ap: Autopilot; id: string; name: string; skill: number; done: number; down: number; s: number }
export interface Trial { type: 'line' | 'trail'; id: string; name: string; line?: Line; trail?: TrailLine; gate: number; t: number; on: boolean; pen: number; rec: GhostRecorder; ghost: GhostRider | null; free: boolean; far: number; splits: number[] }
export interface ConOpts { stop?: Stop; weekly?: boolean; powder?: boolean; duel?: string; trail?: string }
interface Contest extends ConOpts { kind: Discipline; title: string; line: TrailLine; s0: number; s1: number; off: number; run: number; runs: number; mine: number[]; field: Entry[]; racers: Racer[]; t: number; state: 'count' | 'run' | 'score'; hold: number; dropped: boolean }

export const lineKnown = (g: Game, l: Line) => g.save.spotted.includes(l.id) || g.save.lines[l.id] !== undefined;
export const medal = (l: Line, t: number) => (t <= l.gold ? 3 : t <= l.silver ? 2 : t <= l.bronze ? 1 : 0);

export class Events implements System {
  g: Game;
  trial: Trial | null = null;
  con: Contest | null = null;
  onResult: (r: Result) => void = () => {};
  challenge: Ghost | null = null;
  private flags = new Map<string, Group>();
  private gates: import('three/webgpu').Object3D[] = [];
  private cool = 0;

  constructor(g: Game) {
    this.g = g;
    g.hooks.bail.push(() => { if (this.con?.kind === 'bigair' && this.con.state === 'run') this.con.dropped = true; });
  }

  // ------------------------------------------------------------- lines
  private pole(g: Solid, x: number, z: number, col: number) { const y = this.g.world.heightAt(x, z); g.reset().move(x, y - 0.4, z).paint(col, { snow: 0.1 }).tube(0.03, 0.022, 2.5, 6).push().move(0, 1.62, 0).box(0.05, 0.62, 0.62).pop(); }
  private build(pts: [number, number][], w: number) {
    this.clearGates();
    const s = new Solid();
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, rx = -(b[1] - a[1]) / l, rz = (b[0] - a[0]) / l;
      const col = i === 0 ? 0xffc93d : i === pts.length - 1 ? 0xf4f8f8 : i % 2 ? 0xe8641b : 0x2f6f73;
      for (const k of [-1, 1]) this.pole(s, p[0] + rx * w * k, p[1] + rz * w * k, col);
    });
    const o = { x: pts[0][0], y: this.g.world.heightAt(pts[0][0], pts[0][1]), z: pts[0][1] }, m = new Mesh(s.build(o), solid());
    m.position.set(o.x, o.y, o.z);
    m.frustumCulled = false;
    this.g.eng.scene.add(m);
    this.gates.push(m);
  }
  private clearGates() { for (const m of this.gates) { this.g.eng.scene.remove(m); (m as Mesh).geometry?.dispose?.(); } this.gates = []; }

  startLine(id: string, free = false, ghost: Ghost | null = null) {
    const g = this.g, l = LINES.find((q) => q.id === id);
    if (!l) return;
    this.cancel();
    if (!free) {
      const a = l.pts[0], b = l.pts[1], y = Math.atan2(b[0] - a[0], -(b[1] - a[1]));
      g.hero.place(a[0] - Math.sin(y) * 16, a[1] + Math.cos(y) * 16, y, 1.5);
      g.cam.snap(g.hero);
      g.prog.beginRun();
    }
    this.build(l.pts, 7);
    const gh = ghost ?? loadGhost(id);
    this.trial = { type: 'line', id, name: l.name, line: l, gate: 0, t: 0, on: false, pen: 0, rec: new GhostRecorder(), ghost: gh ? new GhostRider(g, gh) : null, free, far: 0, splits: [] };
    if (!free) g.hud.toast(l.name, l.text);
  }
  startTrail(id: string, ghost: Ghost | null = null) {
    const g = this.g, t = g.world.trail(id), p = t.at(2), q = t.at(16);
    this.cancel();
    g.hero.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 1.5);
    g.cam.snap(g.hero);
    g.prog.beginRun();
    const a = t.at(14), b = t.at(t.len - 50);
    this.build([[a.x, a.z], [b.x, b.z]], Math.min(9, t.def.width / 2 - 1));
    const gh = ghost ?? loadGhost(id);
    this.trial = { type: 'trail', id, name: t.def.name, trail: t, gate: 0, t: 0, on: false, pen: 0, rec: new GhostRecorder(), ghost: gh ? new GhostRider(g, gh) : null, free: false, far: 0, splits: [] };
    if (gh) g.hud.toast(gh.who === g.save.name && !ghost ? 'Your best run' : gh.who, `${g.hud.time(gh.time)} to beat`);
  }
  cancel() {
    const g = this.g;
    if (this.trial) { this.trial.ghost?.dispose(); this.trial = null; }
    if (this.con) { for (const r of this.con.racers) { g.eng.scene.remove(r.a.mesh.group); r.a.mesh.dispose(); } this.con = null; g.locked = false; g.crowd.on = true; g.hero.sim.mode = g.hero.sim.mode === 'held' ? 'snow' : g.hero.sim.mode; }
    this.clearGates();
    g.hud.race(null);
    g.hud.point(null);
    this.cool = 2;
  }

  private stepTrial(dt: number) {
    const g = this.g, T = this.trial!, p = g.hero.pos;
    if (T.on) { T.t += dt; T.rec.step(g, dt); if (T.ghost) { T.ghost.set(T.t, dt); T.ghost.show(!T.ghost.over && Math.hypot(T.ghost.a.pos.x - p.x, T.ghost.a.pos.z - p.z) > 1.4); } }
    else if (T.ghost) T.ghost.set(0, dt);
    const pts = T.line ? T.line.pts : null;
    let nx: number, nz: number, passed = false, total: number;
    if (pts) {
      const k = pts[T.gate], a = pts[Math.max(0, T.gate - 1)], b = pts[Math.min(pts.length - 1, T.gate + 1)], fx = b[0] - a[0], fz = b[1] - a[1], l = Math.hypot(fx, fz) || 1, dx = p.x - k[0], dz = p.z - k[1], u = (dx * fx + dz * fz) / l, v = Math.abs((-dx * fz + dz * fx) / l);
      nx = k[0]; nz = k[1]; total = pts.length;
      if (u > 0 && v < 90) { passed = true; if (v > 8.5 && T.on) { T.pen += 3; g.hud.note('Missed gate +3 s'); } if (!T.on && v > 14) passed = false; }
    } else {
      const t = T.trail!, h = g.world.nearestOn(t, p.x, p.z, 90), k = T.gate === 0 ? 14 : t.len - 50, q = t.at(T.gate === 0 ? 14 : Math.min(t.len - 50, (h?.s ?? 0) + 90));
      nx = q.x; nz = q.z; total = 2;
      passed = !!h && h.s > k;
      if (T.on && !h) { T.far += dt; } else T.far = 0;
    }
    const d = Math.hypot(p.x - nx, p.z - nz);
    if (T.on && pts && d > 420) T.far += dt; else if (pts) T.far = 0;
    if (!T.on && T.free && d > 60) { this.cancel(); return; }
    if (T.far > 6) { g.hud.toast('Line lost', T.name); this.cancel(); return; }
    if (passed) {
      if (!T.on) { T.on = true; T.t = 0; T.rec.start(g); g.snd.chime(0); g.hud.note('Go'); g.save.stats.lineTries = (g.save.stats.lineTries ?? 0) + 1; }
      else { T.splits.push(T.t); g.snd.chime(T.gate); g.hap.tick(); }
      T.gate++;
      if (T.gate >= total) { this.endTrial(); return; }
    }
    let gap: string | null = null;
    if (T.on && T.ghost) { const G = T.ghost; const ds = this.along(T, p.x, p.z) - this.along(T, G.a.pos.x, G.a.pos.z); const imp = g.save.settings.units === 'imperial'; gap = `${ds >= 0 ? '+' : '-'}${(Math.abs(ds) * (imp ? 3.28084 : 1)).toFixed(0)} ${imp ? 'ft' : 'm'}`; }
    g.hud.race({ big: g.hud.time(T.t + T.pen), sub: T.on ? (pts ? `Gate ${T.gate} of ${total - 1}` : T.name) : 'Ride through the flags', gap });
    g.hud.point({ x: nx, y: g.world.heightAt(nx, nz) + 2.2, z: nz }, pts && T.on ? '' : '', d);
  }
  private along(T: Trial, x: number, z: number): number {
    if (T.trail) return g_near(T.trail, this.g, x, z);
    const P = T.line!.pts;
    let best = 1e9, s = 0, acc = 0;
    for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), u = clamp(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (L * L), 0, 1), d = Math.hypot(x - lerp(a[0], b[0], u), z - lerp(a[1], b[1], u)); if (d < best) { best = d; s = acc + u * L; } acc += L; }
    return s;
  }
  private endTrial() {
    const g = this.g, T = this.trial!, t = T.t + T.pen, gh = T.rec.done(g, T.id, t), rival_ = T.ghost?.d ?? null, foe = rival_ && rival_.who !== g.save.name ? rival_ : null;
    let r: Result;
    if (T.line) {
      const l = T.line, was = g.save.lines[l.id], best = was === undefined || t < was, md = medal(l, t), old = was === undefined ? 0 : medal(l, was);
      if (best) { g.save.lines[l.id] = t; saveGhost(gh); }
      if (!g.save.spotted.includes(l.id)) g.save.spotted.push(l.id);
      if (md > old) { g.prog.xp([0, 80, 160, 320][md]); g.prog.cash([0, 60, 120, 260][md]); }
      g.prog.emit('line', { id: l.id, medal: md, time: t });
      if (md) { g.snd.fanfare(md === 3); g.snd.cheer(0.4); }
      r = { title: l.name, kind: 'Line Hunter', entries: [{ id: 'gold', name: 'Gold', score: l.gold }, { id: 'silver', name: 'Silver', score: l.silver }, { id: 'bronze', name: 'Bronze', score: l.bronze }, { id: 'me', name: g.save.name, score: t, me: true }].sort((a, b) => a.score - b.score), place: 0, mine: t, unit: 'time', medal: md, best, prev: was, ghost: best ? gh : loadGhost(l.id), line: l, again: () => this.startLine(l.id, false, foe) };
      g.replay.cut('line', l.name, 300 + md * 120, 6, 3);
    } else {
      const key = 'gt_' + T.id, was = g.save.best[key] as number | undefined, best = was === undefined || t < was;
      if (best) { g.save.best[key] = t; saveGhost(gh); g.prog.xp(40); }
      const E: Entry[] = [{ id: 'me', name: g.save.name, score: t, me: true }];
      if (foe) E.push({ id: 'foe', name: foe.who, score: foe.time }); else if (was !== undefined) E.push({ id: 'old', name: 'Your best', score: was });
      E.sort((a, b) => a.score - b.score);
      if (foe && t < foe.time) {
        const fk = `gf_${T.id}_${foe.who}_${Math.round(foe.time * 100)}`;
        if (!g.save.flags.includes(fk)) { g.save.flags.push(fk); g.prog.xp(90); }
        g.snd.fanfare(true);
      }
      r = { title: T.name, kind: foe ? 'Ghost race' : 'Against yourself', entries: E, place: 0, mine: t, unit: 'time', best, prev: was, ghost: best ? gh : loadGhost(T.id), again: () => this.startTrail(T.id, foe) };
    }
    r.place = r.entries.findIndex((e) => e.me) + 1;
    this.cancel();
    this.cool = 8;
    g.persist();
    this.onResult(r);
  }

  // ------------------------------------------------------------- contests
  skill(id: string) { const r = RIVALS.find((q) => q.id === id), l = this.g.level(); return clamp(r ? r.base + r.grow * l : 0.24 + 0.021 * l, 0.1, 0.97); }
  private field(kind: Discipline, seed: number, edge: number, n = 7): Entry[] {
    const r = mulberry32(seed), names: [string, string][] = [...RIVALS.map((q) => [q.id, q.name] as [string, string]), ...[...EXTRAS].sort(() => r() - 0.5).slice(0, n - RIVALS.length).map((q) => ['x_' + q, q] as [string, string])];
    const d = DISC[kind];
    return names.map(([id, name]) => {
      const sp = RIVALS.find((q) => q.id === id)?.style, fit = kind === 'freeride' ? 'freeride' : kind === 'boardercross' ? 'racing' : 'freestyle';
      const k = clamp01(this.skill(id) + edge + (sp === fit ? 0.06 : sp ? -0.05 : 0));
      let best = 0;
      for (let i = 0; i < Math.min(2, d.runs); i++) best = Math.max(best, (r() < 0.16 ? 0.45 : 1) * (24 + 62 * k + (r() - 0.5) * 15));
      return { id, name, score: clamp(best, 8, 98.7) };
    });
  }
  weekly(): { kind: Discipline; week: number } { const w = this.g.day.week, k: Discipline[] = ['slopestyle', 'boardercross', 'bigair', 'freeride', 'halfpipe']; return { kind: k[(w + this.g.save.seed) % 5], week: w }; }
  /** local leaderboard: the regulars keep improving their scores through the week */
  board(): Entry[] {
    const { kind, week } = this.weekly(), g = this.g, r = mulberry32(g.save.seed + week * 71), E: Entry[] = [];
    for (const [id, name] of [...RIVALS.map((q) => [q.id, q.name]), ...EXTRAS.map((q) => ['x_' + q, q])]) {
      const k = this.skill(id), late = 1 - 0.12 * (1 - g.day.weekday / 6) * r();
      const v = kind === 'boardercross' ? lerp(104, 74, k) * (2 - late) + r() * 4 : clamp((25 + 62 * k + (r() - 0.4) * 13) * late, 10, 98);
      E.push({ id, name, score: v });
    }
    const mine = g.save.events[`w${g.day.season}_${week}`];
    if (mine !== undefined) E.push({ id: 'me', name: g.save.name, score: mine, me: true });
    return E.sort((a, b) => (kind === 'boardercross' ? a.score - b.score : b.score - a.score));
  }
  /** Where the powder day dash happens, by what you can reach. */
  dash(): TrailLine { const l = this.g.level(); return this.g.world.trail(l < 5 ? 'lantern' : l < 8 ? 'slow_burn' : l < 11 ? 'wide_open' : l < 16 ? 'north_chute' : 'smoke_signal'); }

  contest(kind: Discipline, o: ConOpts = {}) {
    const g = this.g;
    this.cancel();
    const id = o.trail ?? (o.powder ? this.dash().def.id : kind === 'boardercross' ? 'rattler' : kind === 'freeride' ? (g.level() >= 14 ? 'smoke_signal' : g.level() >= 11 ? 'north_chute' : g.level() >= 8 ? 'corona' : 'lantern') : 'foundry');
    const t = g.world.trail(id), f = (q: string) => { const F = g.world.features.find((z) => z.id === q)!; return g.world.nearestOn(t, F.x, F.z, 90)!; };
    let s0 = 6, s1 = t.len - 55, off = 0;
    if (kind === 'bigair') { const k = f('fk3'); s0 = k.s - 57; s1 = k.s + 62; off = k.off; }
    if (kind === 'slopestyle') off = -13;
    if (kind === 'halfpipe') { const k = f('pipe'); s0 = k.s - 12; s1 = k.s + 162; off = k.off; }
    const seed = g.save.seed + g.save.day * 13 + (o.stop ? o.stop.level * 101 + (g.save.stats['try_' + o.stop.id] ?? 0) * 7 : 3);
    const race = kind === 'boardercross' || !!o.powder, solo = !!o.duel;
    this.con = { kind, title: o.stop?.name ?? (o.duel ? `You against ${rival(o.duel).name}` : o.powder ? 'First Tracks Dash' : `Weekly ${DISC[kind].name}`), ...o, line: t, s0, s1, off, run: 0, runs: race ? 1 : DISC[kind].runs, mine: [], field: race ? [] : this.field(kind, seed, o.stop?.edge ?? 0), racers: [], t: 0, state: 'count', hold: 0, dropped: false };
    if (o.stop) g.stat('try_' + o.stop.id, 1);
    if (race) {
      const who = solo ? [rival(o.duel!)] : [...RIVALS].sort((a, b) => hash(a.id, seed) - hash(b.id, seed)).slice(0, 3), wide = t.def.width >= 28;
      for (const [i, r] of who.entries()) {
        const a = new Actor(g.world, g.snow, { outfit: { ...g.hero.mesh.outfit, ...r.o }, art: r.art }), ap = new Autopilot(g.world, t);
        a.sim.assist = 'full'; g.tape.join(a);
        ap.jump = t.def.id === 'rattler';
        ap.avoid = !t.def.grade;
        ap.offset = (i < 1 ? -1.5 : i) * (wide ? 4.5 : 2.1);
        ap.amp = wide ? 2.5 + i : 0; ap.wave = 58 + i * 9; ap.phase = i * 2;
        g.eng.scene.add(a.mesh.group);
        this.con.racers.push({ a, ap, id: r.id, name: r.name, skill: clamp01(this.skill(r.id) + (o.stop?.edge ?? 0) + (r.style === 'racing' ? 0.06 : 0)), done: 0, down: 0, s: 0 });
      }
    }
    g.crowd.on = false; g.crowd.clear();
    g.locked = true;
    g.prog.beginRun();
    this.gate();
  }
  /** to the start, with a count */
  private gate() {
    const g = this.g, C = this.con!, p = C.line.at(C.s0, C.off + (C.racers.length ? 0.4 : 0)), q = C.line.at(C.s0 + 12, C.off), yaw = Math.atan2(q.x - p.x, -(q.z - p.z));
    g.hero.place(p.x, p.z, yaw, 0);
    g.hero.sim.mode = 'held';
    g.cam.snap(g.hero);
    C.racers.forEach((r, i) => { const o = [-4, 4, 7.6][i], z = C.line.at(C.s0 + 0.5, o); r.a.place(z.x, z.z, yaw, 0); r.a.sim.mode = 'held'; r.ap.s = C.s0; r.done = 0; r.down = 0; });
    C.state = 'count'; C.hold = 3.2; C.t = 0; C.dropped = false;
    g.judge.resetRun();
    this.build([[C.line.at(C.s0 + 4, C.off).x, C.line.at(C.s0 + 4, C.off).z], [C.line.at(C.s1, C.off * 0.4).x, C.line.at(C.s1, C.off * 0.4).z]], C.racers.length ? 9.5 : 6);
    g.scene = 'ride';
  }
  mineNow(): number {
    const C = this.con!, J = this.g.judge;
    if (C.kind === 'bigair') return C.dropped ? 0 : Math.max(0, ...J.run.filter((r) => r.kind === 'air').map((r) => r.total * 9.9));
    const falls = this.g.prog.run.bails;
    if (C.kind === 'freeride') return clamp(100 * (1 - Math.exp(-J.score / 7000)) * Math.pow(0.8, falls), 0, 99);
    const tops = J.run.map((r) => r.total).sort((a, b) => b - a).slice(0, 7).reduce((a, b) => a + b, 0);
    return clamp(100 * (1 - Math.exp(-tops / (C.kind === 'halfpipe' ? 17 : 21))) - falls * 11, 0, 99);
  }
  private stepContest(dt: number) {
    const g = this.g, C = this.con!, h = g.hero;
    if (C.state === 'count') {
      const was = Math.ceil(C.hold);
      C.hold -= dt;
      const n = Math.ceil(C.hold);
      if (n !== was && n > 0) { g.snd.tone('square', 520, 520, 0.05, 0.005, 0.12); g.hud.big(String(n)); }
      if (C.hold <= 0) {
        C.state = 'run';
        g.hud.big('Go'); g.snd.tone('square', 1040, 1040, 0.07, 0.005, 0.3); g.snd.clunk(1); g.hap.impact(0.4);
        const go = (a: Actor, v: number) => { a.sim.mode = 'snow'; a.sim.vel.x = Math.sin(a.sim.yaw) * v; a.sim.vel.z = -Math.cos(a.sim.yaw) * v; };
        go(h, C.kind === 'bigair' ? 9.5 : 3.2);
        for (const r of C.racers) go(r.a, 2.6 + r.skill);
      }
      for (const r of C.racers) r.a.animate(dt);
      return;
    }
    if (C.state !== 'run') return;
    C.t += dt;
    const hit = g.world.nearestOn(C.line, h.pos.x, h.pos.z, 120), s = hit?.s ?? 0;
    // the other riders
    for (const r of C.racers) {
      const a = r.a;
      if (a.ragOn) { r.down += dt; if (r.down > 2.2) { a.getUp(); r.down = 0; } }
      else if (r.done && a.sim.speed < 1) { a.animate(dt); continue; }
      else {
        const lead = r.s - s, cat = C.powder ? 1 : 1.06;
        r.ap.vmax = (r.done ? 4 : lerp(12.5, 22.5, r.skill) * cat * clamp(1 - lead / 700, 0.88, 1.1));
        a.step(dt, () => { Object.assign(a.input, r.ap.update(a.sim, 1 / 120)); });
      }
      a.animate(dt);
      a.sim.obstacles = null;
      const near = a.pos.distanceToSquared(g.eng.camera.position) < 90 * 90;
      a.fx(dt, g.spray, near ? g.eng.tracks : null, g.density * 0.6);
      if (C.powder) g.snow.addTrack(a.pos.x, a.pos.z, 40);
      r.s = Math.max(r.s, r.ap.s);
      if (!r.done && r.ap.s > C.s1) r.done = C.t;
      // shoulder to shoulder
      const dx = h.pos.x - a.pos.x, dz = h.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d < 0.95 && d > 0.01 && Math.abs(h.pos.y - a.pos.y) < 1.2 && !h.ragOn) { const k = (0.95 - d) * 6, imp = k * Math.min(dt * 60, 2) * 0.5; h.sim.vel.x += (dx / d) * imp; h.sim.vel.z += (dz / d) * imp; a.sim.vel.x -= (dx / d) * imp; a.sim.vel.z -= (dz / d) * imp; if (k > 1) g.hap.impact(0.15); }
    }
    if (C.racers.length) {
      const place = 1 + C.racers.filter((r) => (r.done || r.s > s)).length;
      g.hud.race({ big: g.hud.time(C.t), sub: `${ord(place)} of ${C.racers.length + 1}`, gap: null });
    } else g.hud.race({ big: this.mineNow().toFixed(1), sub: `Run ${C.run + 1} of ${C.runs}`, gap: null });
    const finished = s > C.s1 && !!hit, stuck = C.t > 6 && h.sim.speed < 0.4 && !h.ragOn && C.kind === 'bigair';
    if (!finished && !stuck && C.t < 420) return;
    this.scoreRun();
  }
  /** Called at the line, or when the rider ends the run early. */
  scoreRun() {
    const g = this.g, C = this.con!;
    if (C.state !== 'run') return;
    C.state = 'score';
    C.run++;
    g.hud.race(null);
    if (C.racers.length) {
      const myS = g_near(C.line, g, g.hero.pos.x, g.hero.pos.z);
      const myT = myS >= C.s1 ? C.t : C.t + Math.max(0, C.s1 - myS) / 15;
      const f = [...C.racers].map((r) => ({ id: r.id, name: r.name, score: r.done || C.t + (C.s1 - r.s) / 15 })), E: Entry[] = [...f, { id: 'me', name: g.save.name, score: myT, me: true }].sort((a, b) => a.score - b.score);
      this.finish(E, myT, 'time');
      return;
    }
    C.mine.push(this.mineNow());
    const best = Math.max(...C.mine), E: Entry[] = [...C.field, { id: 'me', name: g.save.name, score: best, me: true }].sort((a, b) => b.score - a.score);
    if (C.run < C.runs) {
      const place = E.findIndex((e) => e.me) + 1;
      g.snd.cheer(best / 100);
      this.onResult({ title: C.title, kind: DISC[C.kind].name, entries: E, place, mine: C.mine[C.mine.length - 1], unit: 'pts', run: C.run, runs: C.runs, next: () => { g.prog.run.bails = 0; this.gate(); }, note: `Run ${C.run} of ${C.runs}. Best counts.` });
      return;
    }
    this.finish(E, best, 'pts');
  }
  private finish(E: Entry[], mine: number, unit: 'pts' | 'time') {
    const g = this.g, C = this.con!, place = E.findIndex((e) => e.me) + 1, n = E.length, k = (n - place) / (n - 1), st = C.stop, sv = g.save;
    let xp = Math.round(60 + 260 * k + (C.powder ? 120 : 0)), cash = Math.round((st ? st.purse : C.duel ? 60 : C.powder ? 180 : 110) * [1, 0.6, 0.4, 0.2, 0.1][Math.min(place - 1, 4)]);
    let best = false, note = '';
    if (C.weekly) {
      const key = `w${g.day.season}_${g.day.week}`, was = sv.events[key];
      best = was === undefined || (unit === 'time' ? mine < was : mine > was);
      if (best) sv.events[key] = mine; else { xp = Math.round(xp * 0.4); cash = Math.round(cash * 0.4); }
      note = `Week board: ${ord(this.board().findIndex((e) => e.me) + 1)} of ${this.board().length}`;
    }
    if (st) {
      const i = TOUR.indexOf(st), key = `tour${g.day.season}_${st.id}`, was = sv.events[key] as number | undefined;
      const replayed = sv.tour.stop > i;
      if (replayed) {
        xp = Math.round(xp * 0.4);
        cash = Math.round(cash * 0.4);
        note = 'Tour stop already cleared.';
      } else {
        if (was === undefined) {
          E.forEach((e, idx) => { const id = e.me ? 'me' : e.id; sv.tour.points[id] = (sv.tour.points[id] ?? 0) + (TOUR_PTS[idx] ?? 25); });
          sv.events[key] = place;
          xp = Math.round(xp * 1.5);
          sv.rep += Math.round(20 * k + (place === 1 ? 15 : 0));
        } else if (place < was) {
          // a better retry only tops up what the first try missed
          sv.tour.points.me = (sv.tour.points.me ?? 0) + (TOUR_PTS[place - 1] ?? 25) - (TOUR_PTS[was - 1] ?? 25);
          sv.events[key] = place;
          const share = (q: number) => [1, 0.6, 0.4, 0.2, 0.1][Math.min(q - 1, 4)];
          cash = Math.round(st.purse * (share(place) - share(was)));
          xp = Math.round(xp * 0.6);
          sv.rep += Math.round(10 * k + (place === 1 ? 15 : 0));
        } else {
          xp = Math.round(xp * 0.4);
          cash = Math.round(cash * 0.4);
        }
        if (place <= 5) { sv.tour.stop = i + 1; note = i + 1 < TOUR.length ? `Through to the ${TOUR[i + 1].name}.` : place === 1 ? 'World champion.' : 'You finished the tour.'; if (i + 1 >= TOUR.length) { sv.tour.done = true; } }
        else note = 'Top five go through. You can enter again.';
      }
    }
    if (C.powder) { if (!sv.flags.includes('dash' + sv.day)) sv.flags.push('dash' + sv.day); }
    const foes = E.filter((e) => RIVALS.some((r) => r.id === e.id));
    for (const f of foes) { const q = (sv.rivals[f.id] ??= { met: 0, beat: 0, lost: 0 }); if (E.indexOf(f) + 1 > place) q.beat++; else q.lost++; }
    const f = foes[Math.floor(Math.random() * foes.length)], L = f ? rival(f.id).lines : null, won = f ? E.indexOf(f) + 1 > place : false;
    if (!C.duel) g.prog.emit('contest', { place, kind: C.kind, final: st?.id === 't6' });
    g.prog.xp(xp); g.prog.cash(cash);
    if (C.duel) { g.stat(place === 1 ? 'duelsWon' : 'duelsLost', 1); if (place === 1) sv.rep += 3; } else { g.stat('contests', 1); if (place === 1) g.stat('wins', 1); if (place <= 3) g.stat('podiums', 1); }
    g.snd.cheer(k); if (place <= 3) g.snd.fanfare(place === 1);
    const kind = C.kind, o: ConOpts = { stop: C.stop, weekly: C.weekly, powder: C.powder, duel: C.duel, trail: C.trail };
    this.cancel();
    g.persist();
    this.onResult({ title: C.title, kind: C.duel ? 'Duel' : C.powder ? 'Powder day' : DISC[kind].name, entries: E, place, mine, unit, best, note: [note, `+${xp} XP, +${cash} cash`].filter(Boolean).join(' '), again: () => this.contest(kind, o), quote: L ? { who: f!.name, text: pick(won ? L.lose : L.win) } : undefined });
  }

  update(dt: number) {
    const g = this.g;
    this.cool -= dt;
    if (g.scene !== 'ride') return;
    if (this.trial) { this.stepTrial(dt); return; }
    if (this.con) { this.stepContest(dt); return; }
    // known lines wait on the hill, flags up
    if (this.cool > 0) return;
    this.cool = 0.35;
    const p = g.hero.pos;
    for (const l of LINES) {
      const d = Math.hypot(p.x - l.pts[0][0], p.z - l.pts[0][1]);
      const avail = l.id !== 'stash' || g.save.flags.includes('secretLift');
      if (!lineKnown(g, l) && avail && d < 40 && !g.locked && !g.hero.ragOn && g.hero.sim.speed > 1.5) {
        g.save.spotted.push(l.id);
        g.hud.toast(`Found: ${l.name}`, `${l.text} Gold flags mark the start.`, 'gold');
        g.snd.chime(4); g.prog.xp(30); g.persist();
      }
      const show = (lineKnown(g, l) && d < 420) || (avail && d < 140);
      let f = this.flags.get(l.id);
      if (show && !f) {
        const s = new Solid(), a = l.pts[0], b = l.pts[1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), rx = -(b[1] - a[1]) / L, rz = (b[0] - a[0]) / L;
        for (const k of [-1, 1]) this.pole(s, a[0] + rx * 7 * k, a[1] + rz * 7 * k, 0xffc93d);
        const o = { x: a[0], y: g.world.heightAt(a[0], a[1]), z: a[1] }, m = new Mesh(s.build(o), solid());
        m.position.set(o.x, o.y, o.z);
        const Y = (k: number) => g.world.heightAt(a[0] + rx * 7 * k, a[1] + rz * 7 * k) + 1.9;
        f = new Group();
        f.add(m, cable([[{ x: a[0] - rx * 7, y: Y(-1), z: a[1] - rz * 7 }, { x: a[0], y: (Y(-1) + Y(1)) / 2 - 0.4, z: a[1] }, { x: a[0] + rx * 7, y: Y(1), z: a[1] + rz * 7 }]], 0.012, 0xffc93d));
        this.flags.set(l.id, f);
        g.eng.scene.add(f);
      }
      if (f) f.visible = show;
      if (show && d < 34 && !g.locked && !g.hero.ragOn && g.hero.sim.speed > 1.5) {
        const a = l.pts[0], b = l.pts[1], ux = b[0] - a[0], uz = b[1] - a[1];
        if ((p.x - a[0]) * ux + (p.z - a[1]) * uz < 0 && g.hero.sim.vel.x * ux + g.hero.sim.vel.z * uz > 0) { this.startLine(l.id, true); g.hud.toast(l.name, 'Line Hunter. The clock starts at the flags.', 'gold'); return; }
      }
    }
  }
}
const g_near = (t: TrailLine, g: Game, x: number, z: number) => g.world.nearestOn(t, x, z, 140)?.s ?? 0;
const hash = (s: string, k: number) => { let h = k; for (const c of s) h = (h * 33 + c.charCodeAt(0)) % 9973; return h; };
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
export const ord = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
