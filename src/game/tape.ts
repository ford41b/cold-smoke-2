// The cliff tape as the game sees it: who tore it, when it goes back up, and
// what a replay, a rewind or a ghost should find there.
import type { Game, System } from './game.ts';
import type { Actor } from './actor.ts';
import { pathOf, unpack, type GhostRider } from './ghosts.ts';
import type { Clip } from './replay.ts';
import { TapeField, type Tear } from '../sim/tape.ts';
import { TapeView } from '../render/tape.ts';
import { RP } from '../sim/ragdoll.ts';
import { Puff } from '../render/particles.ts';
import { U } from '../render/shade.ts';
import { clamp, clamp01 } from '../core/math.ts';

/** a clip's tape: what was already down, then [frame, panel, hundredths along, way] for what went during it */
export interface ClipTape { rev: string; down: number[]; cuts: [number, number, number, number][] }
interface Saved { rev: string; torn: number[] }

export class CliffTape implements System {
  private g: Game;
  field: TapeField;
  view: TapeView;
  /** tears made by the ghost being raced: up again when the race is over */
  private lent = new Set<number>();
  private ghost: { r: GhostRider; cuts: Tear[] } | null = null;
  /** rewinding: tears later than this have not happened yet */
  private until = Infinity;
  private clip: { c: Pick<Clip, 'tape'>; down: Map<number, Tear>; f: number } | null = null;
  private flutter = 0;
  private lookT = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)');

  constructor(g: Game, panels: number) {
    this.g = g;
    this.field = new TapeField(g.world);
    this.view = new TapeView(this.field, g.world, panels);
    this.view.shown = (id) => this.shown(id);
    g.eng.scene.add(this.view.group);
    this.field.clock = () => g.rewind?.t ?? 0;
    this.join(g.hero);
    const s = g.save.tape as Saved;
    if (s.rev === this.field.rev) this.field.unpack(s.torn);
    g.hooks.getUp.push(() => this.view.drop(g.hero));
  }

  /** Let a rider meet the tape. */
  join(a: Actor) {
    const g = this.g, m = a.sim, was = m.ev.onTape;
    m.tape = this.field;
    m.ev.onTape = (snapped, v) => {
      was?.(snapped, v);
      const h = m.tapeHold, near = a === g.hero ? 1 : clamp01(1 - a.pos.distanceTo(g.hero.pos) / 60);
      if (snapped) {
        const k = this.field.torn.get(h.p);
        const T = g.events.trial;
        if (k && a === g.hero && T?.on) T.rec.cuts.push([Math.min(65535, Math.round(T.t * 100)), k.id, Math.round(k.u * 100), k.out]);
        if (k) this.burst(k, a, a.ragOn ? (a.rag.p[0] - a.rag.q[0]) * 120 : m.vel.x, a.ragOn ? (a.rag.p[2] - a.rag.q[2]) * 120 : m.vel.z, near);
        this.keep();
      } else this.g.snd.tape(false, near * clamp(0.35 + v * 0.03, 0.35, 0.8));
      if (a === g.hero) { if (snapped) { g.hap.impact(0.32); g.cam.hit(2.2); } else g.hap.tick(); }
    };
  }
  /** the picture and the noise of one letting go */
  private burst(k: Tear, a: Actor, vx: number, vz: number, near: number) {
    const g = this.g, F = this.field, p = F.panels[k.id];
    this.view.snap(k, vx, vz, () => this.chest(a), a);
    if (near > 0) g.snd.tape(true, near);
    const n = Math.round((6 + this.view.load * 34) * g.density * near);
    for (let i = 0; i < n; i++) {
      const u = Math.random();
      g.spray.emit(F.px[p.a] + p.ux * p.L * u, F.py[p.a] + (F.py[p.b] - F.py[p.a]) * u + 1.1, F.pz[p.a] + p.uz * p.L * u, vx * 0.15 + (Math.random() - 0.5) * 2, 0.6 + Math.random(), vz * 0.15 + (Math.random() - 0.5) * 2, 0.7 + Math.random() * 0.6, 0.05 + Math.random() * 0.12, 2, Puff.Powder);
    }
  }
  private chest(a: Actor): { x: number; y: number; z: number } | null {
    if (a.sim.mode === 'held' || !a.mesh.group.visible) return null;
    if (a.ragOn) { const p = a.rag.p, o = RP.chest * 3; return { x: p[o], y: p[o + 1], z: p[o + 2] }; }
    return { x: a.com.x + a.up.x * 0.32, y: a.com.y + a.up.y * 0.32, z: a.com.z + a.up.z * 0.32 };
  }

  private shown(id: number): Tear | undefined {
    if (this.clip) return this.clip.down.get(id);
    const k = this.field.torn.get(id);
    return k && k.t <= this.until ? k : undefined;
  }

  // ------------------------------------------------------------- keeping
  private keep() {
    const l = this.field.pack(), out: number[] = [];
    for (let i = 0; i < l.length; i += 2) if (!this.lent.has(l[i])) out.push(l[i], l[i + 1]);
    this.g.save.tape = { rev: this.field.rev, torn: out };
  }
  /** Patrol strings it all again once a storm has been through. */
  newDay() {
    const d = this.g.day, storm = d.kind === 'storm' || d.powderDay, today = `${this.g.save.seed}:${d.day}`;
    this.view.load = clamp(d.newSnow / 26, 0, 1);
    if (storm && this.g.save.tapeDay !== today) { this.field.torn.clear(); this.lent.clear(); this.view.reset(); }
    // from here on none of it can be rewound away
    for (const k of this.field.torn.values()) k.t = -1;
    this.g.save.tapeDay = today;
    this.keep();
  }
  /** rewinding shows the tape as it was at `t`; undefined ends it */
  scrub(t?: number) { this.until = t ?? Infinity; }
  /** The clock went back to `t`: whatever tore after that never did. */
  undo(t: number) {
    this.until = Infinity;
    for (const [id, k] of this.field.torn) if (k.t > t) { this.field.torn.delete(id); this.lent.delete(id); }
    this.view.drop(this.g.hero);
    this.keep();
  }

  // ------------------------------------------------------------- clips
  /** the tape around the last `n` frames of riding */
  forClip(x: number, z: number, n: number, fps: number): ClipTape {
    const F = this.field, now = F.clock(), down: number[] = [], cuts: ClipTape['cuts'] = [];
    for (const k of F.torn.values()) {
      const p = F.panels[k.id], f = Math.round(n - (now - k.t) * fps), u = Math.round(k.u * 100);
      if ((F.px[p.a] - x) ** 2 + (F.pz[p.a] - z) ** 2 > 700 * 700) continue;
      if (k.t >= 0 && f > 0) cuts.push([f, k.id, u, k.out]); else down.push(k.id, u * k.out);
    }
    return { rev: F.rev, down, cuts };
  }
  /** Put the tape as it was at this frame of a clip, and let it go again on cue. */
  play(c: Pick<Clip, 'tape'> | null, frame = 0) {
    if (!c) { if (this.clip) { this.clip = null; this.view.reset(); } return; }
    const T = c.tape && c.tape.rev === this.field.rev ? c.tape : null;
    if (this.clip?.c !== c || frame < this.clip.f) {
      const down = new Map<number, Tear>();
      if (T) for (let i = 0; i < T.down.length; i += 2) down.set(T.down[i], { id: T.down[i], u: Math.abs(T.down[i + 1]) / 100, out: Math.sign(T.down[i + 1]), t: 0 });
      this.clip = { c, down, f: -1 };
      this.view.reset();
    }
    if (T) for (const [f, id, u, out] of T.cuts) if (f <= frame && !this.clip!.down.has(id)) {
      const k = { id, u: u / 100, out, t: 0 }, v = this.g.hero.sim.vel;
      this.clip!.down.set(id, k);
      this.burst(k, this.g.hero, v.x, v.z, 1);
    }
    this.clip!.f = frame;
  }

  // ------------------------------------------------------------- ghosts
  /** which way the tape is strung, in two bytes */
  get mark(): number { return parseInt(this.field.rev, 36) & 65535; }
  /** does this recording go through the line anywhere? */
  crosses(b: number[]): boolean { const { n } = unpack(Uint8Array.from(b)), p = pathOf(b, n); return n > 1 && this.field.trace(p.at, p.secs).length > 0; }
  /** The tears a recording made: written down if it is new enough, worked out from its path if not. */
  private cutsOf(b: Uint8Array): Tear[] {
    const { n, rev, cuts } = unpack(b), F = this.field;
    if (cuts && rev === this.mark) return cuts.filter((c) => c[1] < F.panels.length).map(([t, id, u, out]) => ({ id, u: clamp(u / 100, 0.02, 0.98), out, t: t / 100 }));
    const p = pathOf(b, n);
    return F.trace(p.at, p.secs);
  }
  private ghosts() {
    const g = this.g, r = g.events?.trial?.ghost ?? null;
    if (this.ghost?.r !== r) {
      for (const id of this.lent) this.field.torn.delete(id);
      this.lent.clear();
      if (this.ghost) this.view.drop(this.ghost.r.a);
      this.ghost = r ? { r, cuts: this.cutsOf(r.d.b) } : null;
    }
    if (!r || g.scene !== 'ride') return;
    for (const k of this.ghost!.cuts) if (r.t >= k.t && !this.field.torn.has(k.id)) {
      this.lent.add(k.id);
      this.field.tear(k.id, k.u, k.out);
      this.burst(this.field.torn.get(k.id)!, r.a, r.a.sim.vel.x, r.a.sim.vel.z, clamp01(1 - r.a.pos.distanceTo(g.hero.pos) / 60));
    }
  }

  // ------------------------------------------------------------- frame
  update(dt: number) {
    const g = this.g, V = this.view;
    this.ghosts();
    // snow settles on it through a storm; wind and sun take it off again
    V.load = clamp01(V.load + dt * (g.wx.snow * 0.02 - U.drift.value * 0.0015 - U.wet.value * 0.004));
    if (g.scene === 'ride' && !g.hero.puppet && (this.lookT -= dt) <= 0) { this.lookT = 0.4; this.explain(); }
  }
  /** after everyone has moved, before the picture */
  frame(dt: number) {
    const g = this.g, V = this.view, m = g.hero.sim, cam = g.eng.camera.position;
    V.calm = g.save.settings.shake < 0.05 || this.still.matches;
    if (!g.hero.puppet) {
      const lean = (a: Actor) => { const h = a.sim.tapeHold; if (h.p >= 0 && !this.field.torn.has(h.p)) V.push(h.p, h.u, h.pen * h.side); };
      lean(g.hero);
      for (const r of g.events.con?.racers ?? []) lean(r.a);
    }
    V.update(dt, cam, U.wind.value, g.wx.snow);
    // the strip on your back claps in the wind
    const mine = V.strips.find((s) => s.key === g.hero && !s.free);
    if (mine && dt > 0) {
      if (mine.t > 9 || (mine.t > 1.5 && m.speed < 1.2)) mine.free = 0.001;
      this.flutter -= dt * clamp(m.speed, 3, 30);
      if (this.flutter <= 0) { this.flutter = 0.9 + Math.random() * 0.8; g.snd.flap(clamp01(m.speed / 22)); }
    }
  }
  /** Say what it means once, the first time somebody rides up to it. */
  private explain() {
    const g = this.g, m = g.hero.sim, F = this.field;
    if (g.save.flags.includes('tape') || g.locked || g.tut.on || m.mode !== 'snow' || m.speed < 2) return;
    const x = m.pos.x + m.vel.x * 1.6, z = m.pos.z + m.vel.z * 1.6;
    if (!F.panels.some((p) => Math.abs((x - F.px[p.a]) * p.nx + (z - F.pz[p.a]) * p.nz) < 11 && Math.hypot(x - F.px[p.a], z - F.pz[p.a]) < 14)) return;
    g.save.flags.push('tape');
    g.hud.toast('Orange tape', 'It marks a cliff with no safe landing. It will not stop you.');
  }
}
