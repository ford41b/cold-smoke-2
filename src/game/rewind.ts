// Take it back. After a crash, or after going off something big that nobody
// built, the last few seconds can be spooled backwards to before the mistake.
import { Vector3 } from 'three/webgpu';
import type { Game, System } from './game.ts';
import { clamp, damp, smooth } from '../core/math.ts';
import type { Clip } from './replay.ts';

interface Mark { t: number; x: number; z: number; yaw: number; v: number; ok: boolean; sw: boolean; score: number; hour: number }
/** seconds of riding kept, a little less than the replay ring */
const KEEP = 18, EVERY = 0.1;
/** metres of clear air under the board that count as falling off something */
export const BIG_FALL = 6;

export class Rewind implements System {
  private g: Game;
  private marks: Mark[] = [];
  /** seconds actually ridden: the same clock the replay ring runs on */
  t = 0;
  private acc = 0;
  private takeT = 0;
  private landT = -9;
  private air = false;
  private built = false;
  private high = 0;
  private offerT = 0;
  private target: Mark | null = null;
  private spool: { clip: Pick<Clip, 'pos' | 'data' | 'n'>; k: number; dur: number; eye: Vector3; aim: Vector3; dir: Vector3; cam: Game['camera']; mine: Game['camera'] } | null = null;
  /** where the tape is headed */
  private to: Mark | null = null;
  used = 0;

  constructor(g: Game) {
    this.g = g;
    g.hooks.takeoff.push(() => {
      const p = g.hero.sim.pos;
      this.takeT = this.t; this.air = true; this.high = 0;
      this.built = g.world.featuresAt(p.x, p.z).some((f) => f.kind !== 'pillow' && f.kind !== 'roller');
    });
    g.hooks.land.push(() => {
      this.high = Math.max(this.high, g.hero.sim.heightAbove);
      if (this.high >= BIG_FALL && !this.built) this.offer(this.takeT, 30, 4.5);
      this.air = false; this.landT = this.t;
    });
    g.hooks.bail.push((cause) => {
      // out of the air or off a bad landing, the mistake was where the board left the snow
      const fell = this.air || this.t - this.landT < 0.8;
      this.air = false;
      if (cause === 'slide') { this.clear(); return; } // nobody argues with an avalanche
      this.offer(fell ? this.takeT : this.t, fell && this.high >= BIG_FALL ? 30 : 12, 60);
    });
    g.hooks.getUp.push(() => { if (this.target) this.offerT = Math.min(this.offerT, 6); });
  }

  get on() { return !!this.to; }
  get offered() { return !!this.target; }
  private get barred() { const g = this.g; return g.locked || !!g.events.con || !!g.events.trial || g.tut.on; }

  update(dt: number) {
    const g = this.g, m = g.hero.sim;
    if (this.to) {
      if (g.scene !== 'cut') this.cancel(); else if (this.spool) this.wind(dt);
      return;
    }
    if (g.scene !== 'ride') { if (this.marks.length || this.target) { this.marks.length = 0; this.clear(); } this.air = false; return; }
    this.t += dt;
    if (this.air) {
      if (m.mode === 'air') this.high = Math.max(this.high, m.heightAbove);
      else if (m.mode !== 'bail') { this.air = false; this.landT = this.t; }
    }
    if (this.target && ((this.offerT -= dt) <= 0 || this.barred)) this.clear();
    this.acc += dt;
    if (g.hero.ragOn || this.acc < EVERY) return;
    this.acc = 0;
    const L = this.marks, last = L[L.length - 1];
    // a lift, a map jump or a fresh start is not something to rewind through
    if (last && Math.hypot(last.x - m.pos.x, last.z - m.pos.z) > 30) L.length = 0;
    L.push({ t: this.t, x: m.pos.x, z: m.pos.z, yaw: m.speed > 1.5 ? m.velYaw() : m.yaw, v: m.speed, ok: m.mode === 'snow', sw: m.switchStance, score: g.judge.score, hour: g.save.hour });
    while (L.length && L[0].t < this.t - KEEP) L.shift();
  }

  /** Find the last good moment before `start`, far enough back to choose another line. */
  private offer(start: number, metres: number, secs: number) {
    if (this.barred || !this.marks.length) return;
    const L = this.marks;
    let edge = L[L.length - 1];
    for (const k of L) if (k.t <= start) edge = k;
    let pick: Mark | null = null;
    for (const k of L) if (k.ok && k.t <= start - 2 && Math.hypot(k.x - edge.x, k.z - edge.z) >= metres) pick = k;
    pick ??= L.find((k) => k.ok) ?? null;
    if (!pick) return;
    this.target = pick;
    this.offerT = secs;
    this.g.prompt('rewind', null);
    this.g.prompt('rewind', 'Rewind', () => this.go(), 'rewind');
  }
  clear() { this.target = null; this.g.prompt('rewind', null); }

  go() {
    const g = this.g, k = this.target;
    if (!k || this.to || g.scene !== 'ride' || this.barred) return;
    this.clear();
    this.to = k;
    g.replay.keepSlam();
    const back = this.t - k.t, clip = g.replay.last(back);
    this.used++;
    g.hero.ragOn = false;
    g.judge.breakCombo(false);
    g.snd.whoosh(1);
    g.hap.tick();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || g.save.settings.shake < 0.05;
    if (calm || clip.n < 8) { g.scene = 'cut'; g.fade(() => this.land()); return; }
    this.spool = { clip, k: 0, dur: clamp(back / 4.5, 0.9, 2.2), eye: g.eng.camera.position.clone().sub(g.hero.com), aim: new Vector3(), dir: new Vector3().subVectors(g.hero.com, g.eng.camera.position).setY(0).normalize(), cam: g.camera, mine: (real) => this.look(real) };
    g.scene = 'cut';
    g.hud.rewinding(true);
    g.hero.puppet = () => this.pose();
    g.camera = this.spool.mine;
  }
  private wind(dt: number) {
    const s = this.spool!;
    s.k += dt / s.dur;
    if (s.k >= 1) this.land();
  }
  private pose() {
    const s = this.spool;
    if (!s) return;
    const left = 1 - smooth(0, 1, s.k);
    this.g.replay.frame(s.clip, left * ((s.clip.n - 1) / 30), true);
    this.g.tape.scrub(this.to!.t + (this.t - this.to!.t) * left);
    this.g.hero.sim.mode = 'air'; // no spray and no fresh tracks on the way back
  }
  private look(real: number) {
    const s = this.spool, g = this.g, h = g.hero, C = g.eng.camera;
    if (!s) return;
    // carried along with the rider, or several times normal speed leaves the camera behind
    const V = h.sim.vel, l = Math.hypot(V.x, V.z);
    if (l > 1.5) s.dir.set(V.x / l, 0, V.z / l); // behind the line of travel, not the board
    s.eye.lerp(tmp.set(-s.dir.x * 5, 1, -s.dir.z * 5), damp(7, real));
    const e = tmp.copy(h.com).add(s.eye);
    e.y = Math.max(e.y, g.world.heightAt(e.x, e.z) + 0.8);
    C.up.set(0, 1, 0);
    C.position.copy(e);
    C.lookAt(s.aim.set(h.com.x + s.dir.x * 1.6, h.com.y + 0.1, h.com.z + s.dir.z * 1.6));
  }
  /** someone opened a menu and left the hill */
  private cancel() {
    const g = this.g;
    if (this.spool) { g.hero.puppet = null; if (g.camera === this.spool.mine) g.camera = this.spool.cam; }
    this.spool = this.to = null;
    g.tape.scrub();
    this.marks.length = 0;
    g.hud.rewinding(false);
  }
  /** Back on the snow, slower than before, with a beat to look around. */
  private land() {
    const g = this.g, k = this.to, s = this.spool, m = g.hero.sim;
    if (!k) return;
    this.spool = this.to = null;
    g.hud.rewinding(false);
    g.hero.puppet = null;
    if (s) g.camera = s.cam;
    g.replay.drop(this.t - k.t);
    this.t = k.t;
    g.tape.undo(k.t);
    while (this.marks.length && this.marks[this.marks.length - 1].t > k.t) this.marks.pop();
    this.landT = -9; this.air = false;
    g.scene = 'ride';
    m.switchStance = k.sw;
    g.hero.place(k.x, k.z, k.yaw, clamp(k.v, 2, 8));
    g.cam.snap(g.hero);
    // whatever the fall itself scored goes with it
    g.judge.score = Math.min(g.judge.score, k.score);
    g.save.hour = k.hour;
    g.input.clear();
    g.timeScale = 0.45; g.slowT = 0.8;
  }
}
const tmp = new Vector3();
