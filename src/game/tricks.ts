// Names what you did, judges it the way a contest panel would, and keeps the
// chain alive for the whole run.
import type { LandInfo, RiderSim } from '../sim/rider.ts';
import type { Rail } from '../world/features.ts';
import { clamp, clamp01, damp, lerp, smooth } from '../core/math.ts';

export interface Judged {
  name: string;
  /** 0..10 each */
  amplitude: number;
  difficulty: number;
  execution: number;
  style: number;
  variety: number;
  points: number;
  total: number;
  grade: string;
  mult: number;
  tags: string[];
  spin: number;
  flips: number;
  grab: string;
  height: number;
  airTime: number;
  dist: number;
  kind: 'air' | 'rail' | 'butter' | 'line';
  key: string;
}
const GRAB_NAMES: Record<number, [string, string, string, string]> = {
  1: ['Melon', 'Method', 'Mute', 'Tweaked Mute'],
  2: ['Nose', 'Nose Bone', 'Rocket', 'Poked Rocket'],
  3: ['Indy', 'Indy Nosebone', 'Stalefish', 'Tweaked Stalefish'],
  4: ['Tail', 'Tail Poke', 'Tail', 'Tail Tweak'],
};
export const grabName = (id: number, alt: boolean, tweak: boolean) => GRAB_NAMES[id][(alt ? 2 : 0) + (tweak ? 1 : 0)];

export interface FlowState { value: number; level: number; mult: number }

export class Judge {
  sim: RiderSim;
  score = 0;
  combo = 0;
  comboPts = 0;
  best: Judged | null = null;
  flow = 0;
  flowLevel = 0;
  assistMul = 1;
  xpMul = 1;
  run: Judged[] = [];
  private seen = new Map<string, number>();
  private grabs = new Map<string, { n: string; t: number }>();
  private maxGrab = 0;
  private swTake = false;
  private nsTake = 1;
  private side = 0;
  private sideT = 0;
  private sidePeak = 0;
  carves = 0;
  private linkT = 0;
  private stall = 0;
  private butterAng = 0;
  private preButter = 0;
  private railInfo: { r: Rail; entry: { spin: number; flip: number } | null; yaw0: number; turns: number; sw: boolean; ns: number } | null = null;
  airGrab = '';
  onTrick: (t: Judged) => void = () => {};
  onFlow: (level: number, up: boolean) => void = () => {};
  onNote: (text: string, pts: number) => void = () => {};

  constructor(sim: RiderSim) {
    this.sim = sim;
  }
  resetRun() {
    this.score = this.combo = this.comboPts = 0;
    this.best = null;
    this.run = [];
    this.seen.clear();
    this.flow = 0;
    this.setLevel();
    this.carves = 0;
    this.railInfo = null;
  }
  get mult() { return 1 + this.flowLevel * 0.5 + Math.min(this.combo, 20) * 0.05; }

  private setLevel() {
    const l = this.flow >= 100 ? 4 : this.flow >= 72 ? 3 : this.flow >= 45 ? 2 : this.flow >= 18 ? 1 : 0;
    if (l !== this.flowLevel) { const up = l > this.flowLevel; this.flowLevel = l; this.onFlow(l, up); }
  }
  addFlow(v: number) {
    this.flow = clamp(this.flow + v, 0, 112);
    this.setLevel();
  }
  award(pts: number, note = '') {
    const p = Math.round(pts * this.mult * this.assistMul);
    this.score += p;
    if (note) this.onNote(note, p);
    return p;
  }

  update(dt: number, alt: number) {
    const m = this.sim;
    // ---- linked carves
    if (m.mode === 'snow') {
      const s = Math.abs(m.edge) > 0.3 && m.carve > 0.35 ? Math.sign(m.edge) : 0;
      this.linkT += dt;
      if (s !== 0 && s === this.side) { this.sideT += dt; this.sidePeak = Math.max(this.sidePeak, Math.abs(m.edge)); }
      else if (s !== 0) {
        if (this.side !== 0 && this.sideT > 0.35 && this.linkT < 3.2) {
          this.carves++;
          const deep = smooth(0.45, 1.05, this.sidePeak);
          this.addFlow(3.2 + deep * 4.2);
          this.award(18 + deep * 60);
          if (this.carves % 5 === 0) this.onNote(`${this.carves} linked carves`, 0);
        } else if (this.linkT > 3.2) this.carves = 0;
        this.side = s; this.sideT = 0; this.sidePeak = 0; this.linkT = 0;
      }
      if (m.skid > 0.55 || m.braking > 0.3) this.addFlow(-dt * (3 + 6 * m.skid));
      else if (m.speed > 7) this.addFlow(-dt * (m.carve > 0.3 ? 0.2 : 1.1));
      if (m.speed < 2) { this.addFlow(-dt * 9); this.stall += dt; if (this.stall > 3 && this.combo) this.breakCombo(false); }
      else this.stall = 0;
      // butters
      if (m.butterVel !== 0 || m.pressing > 0.5) {
        if (this.butterAng === 0) this.preButter = m.butterSpin;
        this.butterAng = Math.max(this.butterAng, Math.abs(m.butterSpin));
      } else if (this.butterAng > 0) {
        const deg = Math.round(this.butterAng / Math.PI) * 180;
        m.butterSpin = 0;
        this.butterAng = 0;
        if (deg >= 180) this.commit({ name: `${m.weight < -0.2 ? 'Tail' : 'Nose'} Butter ${deg}`, amplitude: 0, difficulty: 1.4 + deg / 260, execution: 7.5, style: 5, spin: deg, flips: 0, grab: '', height: 0, airTime: 0, dist: 0, kind: 'butter', key: `butter${deg}`, grade: 'smooth', tags: [] });
      }
      void this.preButter;
    }
    // ---- grabs
    if (m.mode === 'air' && m.grab && m.grabBlend > 0.4) {
      const v = Math.abs(alt) > 0.5, key = `${m.grab}${v ? 'a' : ''}`;
      this.airGrab = grabName(m.grab, v, m.grabTime > 0.7);
      const q = this.grabs.get(key) ?? { n: '', t: 0 };
      q.n = this.airGrab; q.t += dt;
      this.grabs.set(key, q);
      this.maxGrab = Math.max(this.maxGrab, m.grabTime);
    } else this.airGrab = '';
  }

  takeoff(ns: number) {
    this.grabs.clear();
    this.maxGrab = 0;
    this.swTake = this.sim.switchStance;
    this.nsTake = ns;
  }

  landed(i: LandInfo) {
    if (this.railInfo && i.airTime < 0.22) return;
    const spin = Math.round(Math.abs(i.spin) / Math.PI) * 180, flips = Math.round(Math.abs(i.flip) / (Math.PI * 2));
    const list = [...this.grabs.values()].map((g) => [g.n, g.t] as [string, number]).filter((g) => g[1] > 0.12).sort((a, b) => b[1] - a[1]);
    const grab = list[0]?.[0] ?? '';
    if (i.airTime < 0.45 && !spin && !flips && !grab) return;
    if (i.airTime < 0.6 && !spin && !flips && !grab && i.height < 1) return;
    const fs = i.spin * this.nsTake < 0;
    const parts: string[] = [];
    if (spin >= 180) {
      if (this.swTake) parts.push(fs ? 'Cab' : 'Switch Backside'); else parts.push(fs ? 'Frontside' : 'Backside');
      if (flips) parts.push(['', '', 'Double', 'Triple', 'Quad'][Math.min(flips, 4)], i.flip < 0 ? 'Cork' : 'Misty');
      parts.push(String(spin));
    } else if (flips) parts.push(['', '', 'Double', 'Triple', 'Quad'][Math.min(flips, 4)], i.flip < 0 ? 'Backflip' : 'Frontflip');
    if (grab) parts.push(list.length > 1 && list[1][1] > 0.25 ? `${grab} to ${list[1][0]}` : grab);
    if (!parts.length) parts.push(i.height > 3 || i.airTime > 1.5 ? 'Big Air' : 'Straight Air');
    const name = parts.filter(Boolean).join(' ');
    const amplitude = clamp(i.airTime * 2.6 + i.height * 0.55, 0, 10);
    const difficulty = clamp(spin / 130 + flips * 2.7 + (spin && flips ? 0.8 : 0) + (grab ? 0.9 : 0) + (list.length > 1 ? 0.8 : 0) + (this.swTake ? 0.8 : 0) + (i.switchLanding ? 0.2 : 0), 0, 10);
    const execution = clamp(10 - i.yawErr * 7 - i.tiltErr * 5 - smooth(5, 11, i.vn) * 2.5 - (spin >= 360 && !grab ? 1.3 : 0), 1, 10);
    const hold = clamp01(this.maxGrab / Math.max(0.35, i.airTime * 0.62));
    const style = clamp((grab ? 3 + hold * 4.2 : 1.2) + (this.maxGrab > 0.7 ? 2 : 0) + amplitude * 0.12, 0, 10);
    const tags: string[] = [];
    if (i.grade === 'perfect') tags.push('Perfect landing');
    if (i.vn > 7.5) tags.push('Stomped');
    this.commit({ name, amplitude, difficulty, execution, style, spin, flips, grab, height: i.height, airTime: i.airTime, dist: i.dist, kind: 'air', key: `${spin}${fs ? 'f' : 'b'}${Math.sign(i.flip) * flips}${grab}`, grade: i.grade, tags });
    this.addFlow(i.grade === 'perfect' ? 7 : i.grade === 'clean' ? 3 : -9);
  }

  railStart(r: Rail, yaw: number, ns = this.nsTake) {
    this.railInfo = { r, entry: this.sim.railEntry, yaw0: yaw, turns: this.sim.railYawT, sw: this.sim.switchStance, ns };
  }
  railEnd(r: Rail, time: number, clean: boolean) {
    const I = this.railInfo;
    this.railInfo = null;
    if (!I || time < 0.18) return;
    const q = ((Math.round(I.turns / (Math.PI / 2)) % 4) + 4) % 4;
    const spinIn = I.entry ? Math.round(Math.abs(I.entry.spin) / (Math.PI / 2)) * 90 : 0;
    const nm = q === 0 ? '50-50' : q === 2 ? 'Switch 50-50' : (q === 1) === (I.ns > 0) ? 'Frontside Boardslide' : 'Backside Lipslide';
    const swaps = Math.round(Math.abs(this.sim.railYawT - I.turns) / (Math.PI / 2));
    const len = Math.abs(this.sim.railV) * time;
    this.commit({
      name: `${spinIn >= 180 ? spinIn + ' to ' : ''}${nm}${swaps >= 2 ? ` ${swaps * 90} on` : ''}`, amplitude: clamp(len / 2.2, 0, 10), difficulty: clamp(1.6 + (q % 2 ? 1.5 : 0) + spinIn / 160 + swaps * 0.8 + (r.kind === 'box' ? -0.6 : r.kind === 'log' ? 0.6 : 0.5), 0, 10),
      execution: clean ? 8.5 : 3, style: clamp(3 + len / 4, 0, 9), spin: spinIn, flips: 0, grab: '', height: 0, airTime: 0, dist: len, kind: 'rail', key: `rail${q}${spinIn}${swaps}${r.id}`, grade: clean ? 'clean' : 'sketchy', tags: time * Math.abs(this.sim.railV) > r.len * 0.85 ? ['Full pull'] : [],
    });
    this.addFlow(clean ? 6 : -6);
  }

  private commit(t: Omit<Judged, 'variety' | 'points' | 'total' | 'mult'>) {
    const n = this.seen.get(t.key) ?? 0;
    this.seen.set(t.key, n + 1);
    const variety = clamp(10 * Math.pow(0.55, n), 1, 10);
    const total = t.amplitude * 0.24 + t.difficulty * 0.32 + t.execution * 0.2 + t.style * 0.14 + variety * 0.1;
    const base = (t.amplitude * 34 + t.difficulty * 74 + t.style * 26 + 20) * lerp(0.25, 1, t.execution / 10) * lerp(0.35, 1, variety / 10);
    this.combo++;
    const mult = this.mult;
    const points = Math.round(base * mult * this.assistMul);
    this.score += points;
    this.comboPts += points;
    const j: Judged = { ...t, variety, points, total, mult };
    if (!this.best || points > this.best.points) this.best = j;
    this.run.push(j);
    this.addFlow(clamp(3 + total * 1.7, 0, 20));
    this.onTrick(j);
  }

  nearMiss(d: number, v: number) {
    if (this.sim.mode === 'bail') return;
    this.award(20 + (2.6 - d) * 34 + v, 'Threaded');
    this.addFlow(2.4);
  }
  breakCombo(bail: boolean) {
    const had = this.combo;
    this.combo = 0;
    this.comboPts = 0;
    if (bail) { this.flow = 0; this.setLevel(); this.carves = 0; this.railInfo = null; }
    return had;
  }
}
void damp;
