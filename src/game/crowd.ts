// Everybody else on the hill. They follow the runs, carve badly or well, give
// you room, and get annoyed when you do not return the favour.
import { Matrix4, Vector3 } from 'three/webgpu';
import type { Game, System } from './game.ts';
import { RiderMesh, type Outfit } from '../render/riderMesh.ts';
import { Folk } from '../render/folk.ts';
import type { TrailLine } from '../world/world.ts';
import { mulberry32 } from '../core/noise.ts';
import { tapeOff } from '../world/tape.ts';
import { clamp, clamp01, damp, lerp, wrapPi } from '../core/math.ts';

interface Npc { t: TrailLine; s: number; off: number; base: number; amp: number; wave: number; v: number; vmax: number; ski: boolean; scale: number; seed: number; x: number; y: number; z: number; yaw: number; edge: number; n: Vector3; mesh: Slot | null; d: number; mad: number; lead: Npc | null; gap: number; stop: number; time: number }
interface Slot { m: RiderMesh; ski: boolean; who: Npc | null }

const COL = [0x7a3040, 0x2d6a72, 0xd2a838, 0x39506e, 0x5a7a4a, 0xd8d4c8, 0x7d5590, 0xb9562e, 0x222b30, 0x9c7a50, 0x4a90a8, 0xc46a80];
export function strangerOutfit(seed: number): Outfit {
  const r = mulberry32(seed * 911 + 7), pick = () => COL[Math.floor(r() * COL.length)];
  return { jacket: pick(), accent: pick(), pants: [0x2a3034, 0x3d3a34, 0x4a5358, 0x2c3a4a, 0x5a4a3a][Math.floor(r() * 5)], gloves: 0x1c1a19, boots: 0x2a2a2a, helmet: r() < 0.6 ? 0x1b2329 : pick(), frame: 0x14181b, lens: [0xd8842a, 0x3a7ba0, 0x2c3438, 0xd8567a][Math.floor(r() * 4)], gaiter: pick(), skin: [0xe2b596, 0xc98f6a, 0x8a5a3c, 0x5a3826][Math.floor(r() * 4)], hair: 0x2a1c12, pattern: Math.floor(r() * 4), head: r() < 0.72 ? 'helmet' : 'beanie' };
}
const YELL = ['Hey! On your left!', 'Watch it!', 'Learn to turn!', 'Sorry! Wait, no, you are sorry!', 'Easy there!'];
const m4 = new Matrix4(), F = new Vector3(), R = new Vector3(), N = new Vector3(), S = new Vector3();

export class Crowd implements System {
  g: Game;
  npcs: Npc[] = [];
  private slots: Slot[] = [];
  private far: Folk;
  private farB: Folk;
  private T = 0;
  private spawnT = 0;
  private seed = 1;
  private yellT = 0;
  private school: Npc[] = [];
  /** turned off during contests and replays */
  on = true;
  max = 26;

  constructor(g: Game, near: number) {
    this.g = g;
    for (let i = 0; i < near; i++) {
      const ski = i % 5 < 3, m = new RiderMesh({ ski, outfit: strangerOutfit(i), art: { seed: 200 + i, style: i % 7, a: COL[i % 12], b: COL[(i * 5 + 3) % 12], c: 0xe8e4d8, brand: ['MUDROOM', 'HOLLOWPINE', 'NINTH CHAIR'][i % 3] } });
      m.group.visible = false;
      g.eng.scene.add(m.group);
      this.slots.push({ m, ski, who: null });
    }
    this.far = new Folk('ski', true, 40, 51);
    this.farB = new Folk('stand', false, 24, 52);
    g.eng.scene.add(this.far.mesh, this.farB.mesh);
    g.resort.onPerson = (d) => {
      if (this.yellT > 0) return;
      this.yellT = 4;
      const n = (d as any).npc as Npc | undefined;
      if (n) { n.mad = 1; n.v *= 0.3; }
      g.judge.addFlow(-12);
      if (g.hero.sim.speed > 3) { g.hud.say('Stranger', YELL[Math.floor(Math.random() * YELL.length)]); g.snd.thump(3); }
    };
    this.makeSchool();
  }

  private make(t: TrailLine, s: number, o: Partial<Npc> = {}): Npc {
    const r = mulberry32(++this.seed * 131), good = r();
    return { t, s, off: 0, base: (r() - 0.5) * t.def.width * 0.55, amp: lerp(3, Math.min(11, t.def.width * 0.3), r()), wave: lerp(26, 62, good), v: 4, vmax: lerp(5, 15, good) * (t.def.rating === 'green' ? 0.72 : 1), ski: r() < 0.6, scale: r() < 0.15 ? 0.76 : lerp(0.94, 1.04, r()), seed: this.seed, x: 0, y: 0, z: 0, yaw: 0, edge: 0, n: new Vector3(0, 1, 0), mesh: null, d: 1e9, mad: 0, lead: null, gap: 0, stop: r() < 0.25 ? r() * t.len : -1, time: r() * 100, ...o };
  }
  private makeSchool() {
    const t = this.g.world.trail('cub_meadow');
    const boss = this.make(t, 60, { ski: true, scale: 1, base: 0, amp: 17, wave: 74, vmax: 2.7, stop: -1 });
    this.school = [boss];
    for (let i = 0; i < 6; i++) this.school.push(this.make(t, 60 - (i + 1) * 2.4, { ski: true, scale: 0.68, base: 0, amp: 17, wave: 74, vmax: 2.7, lead: this.school[i], gap: 2.3, stop: -1 }));
  }

  update(dt: number) {
    const g = this.g, cam = g.eng.camera.position, H = g.hero.pos;
    this.T += dt; this.yellT -= dt; this.spawnT -= dt;
    const h = g.hour, open = h > 8.45 && h < 16.25;
    const want = this.on && open ? Math.round(this.max * clamp(g.lifts.busy() + 0.18, 0, 1)) : 0;
    if (this.spawnT <= 0) {
      this.spawnT = 0.25;
      this.npcs = this.npcs.filter((n) => { const keep = n.d < 620 * 620 && n.s < n.t.len - 8 && this.on; if (!keep) this.release(n); return keep; });
      if (this.npcs.length < want) this.spawn(cam);
    }
    const all = this.on && open && h > 9 && h < 15.5 ? [...this.npcs, ...this.school] : this.npcs;
    if (all === this.npcs) for (const n of this.school) this.release(n);
    for (const n of all) this.step(n, dt, H, cam);
    // nearest get real bodies
    const near = all.filter((n) => n.d < 75 * 75).sort((a, b) => a.d - b.d);
    for (const s of this.slots) if (s.who && (s.who.d > 95 * 95 || !all.includes(s.who))) this.release(s.who);
    for (const n of near.slice(0, this.slots.length)) {
      if (n.mesh) continue;
      const s = this.slots.find((q) => !q.who && q.ski === n.ski);
      if (!s) continue;
      s.who = n; n.mesh = s;
      s.m.setOutfit(strangerOutfit(n.seed)); s.m.scale = n.scale; s.m.rig.reset(); s.m.group.visible = true;
    }
    this.far.begin(); this.farB.begin();
    const P = g.resort.people;
    P.length = 0;
    for (const n of all) {
      if (n.d < 60 * 60) { const d: any = { x: n.x, z: n.z, r: 0.42, y: n.y, h: 1.7, npc: n }; P.push(d); }
      F.set(Math.sin(n.yaw), 0, -Math.cos(n.yaw)); F.addScaledVector(n.n, -F.dot(n.n)).normalize(); R.crossVectors(F, n.n);
      if (n.mesh) { this.pose(n, dt); continue; }
      if (n.d > 700 * 700) continue;
      // lean the little figures into the turn
      N.copy(n.n).addScaledVector(R, n.edge * 0.55).normalize();
      if (n.ski) { S.crossVectors(N, F).normalize(); m4.makeBasis(S, N, F.clone().addScaledVector(N, -F.dot(N)).normalize()); } else { m4.makeBasis(F.clone(), N, S.crossVectors(F, N)); }
      m4.setPosition(n.x, n.y, n.z);
      if (n.scale !== 1) m4.scale(S.set(n.scale, n.scale, n.scale));
      (n.ski ? this.far : this.farB).put(m4, n.seed);
    }
    this.far.end(); this.farB.end();
  }

  private spawn(cam: { x: number; z: number }) {
    const W = this.g.world, day = this.g.day;
    for (let k = 0; k < 6; k++) {
      const t = W.trails[Math.floor(Math.random() * W.trails.length)], d = t.def;
      if (d.peak === 'hollowback' || d.peak === 'thimble' || d.rating === 'track' || (d.stormOnly && !day.stormOpen)) continue;
      if (d.rating === 'double' && Math.random() < 0.6) continue;
      const hit = W.nearestOn(t, cam.x, cam.z, 420);
      const s = hit ? clamp(hit.s + (Math.random() - 0.55) * 640, 12, t.len - 60) : 12, p = t.at(s);
      const q = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2;
      if (q > 560 * 560 || (q < 70 * 70 && this.g.scene === 'ride')) continue;
      this.npcs.push(this.make(t, s, d.rating === 'park' ? { ski: false } : {}));
      return;
    }
  }
  private release(n: Npc) { if (n.mesh) { n.mesh.m.group.visible = false; n.mesh.who = null; n.mesh = null; } }

  private step(n: Npc, dt: number, H: Vector3, cam: Vector3) {
    const w = this.g.world;
    n.time += dt;
    let vt = n.vmax;
    if (n.lead) { const gap = n.lead.s - n.s; vt = n.vmax * clamp(gap / n.gap, 0, 1.6); if (n.lead.s < n.s) { n.s = n.lead.s - n.gap; } }
    else if (this.school[0] === n && n.s > n.t.len - 45) n.s = 40;
    if (n.stop > 0 && Math.abs(n.s - n.stop) < 3) { vt = 0; if (n.time % 23 < dt * 2) n.stop = -1; }
    if (n.mad > 0) { n.mad -= dt * 0.35; vt *= 0.3; }
    n.v += (vt - n.v) * damp(0.9, dt);
    const ph = (n.s / n.wave) * Math.PI * 2 + n.seed;
    // give the hero room
    const dx = H.x - n.x, dz = H.z - n.z, dd = dx * dx + dz * dz;
    if (dd < 14 * 14 && !n.lead) { const side = dx * -Math.cos(n.yaw) - dz * Math.sin(n.yaw); n.base += Math.sign(side || 1) * dt * 5 * (1 - Math.sqrt(dd) / 14); }
    n.base = clamp(n.base, -n.t.def.width / 2 + 2, n.t.def.width / 2 - 2);
    // everyone else turns before the tape
    const lo = Math.max(-n.t.def.width / 2, 0.4 - tapeOff(n.t.def.id, -1, n.s + 6, 14)), hi = Math.min(n.t.def.width / 2, tapeOff(n.t.def.id, 1, n.s + 6, 14) - 0.4);
    const off = clamp(n.base + Math.sin(ph) * n.amp, lo + 1.2, hi - 1.2);
    const slope = (Math.cos(ph) * n.amp * Math.PI * 2) / n.wave;
    n.s += (n.v / Math.hypot(1, slope)) * dt;
    n.off += (off - n.off) * damp(5, dt);
    const p = n.t.at(n.s, n.off);
    n.x = p.x; n.z = p.z;
    n.y = w.heightAt(p.x, p.z);
    const yaw = Math.atan2(p.fx, -p.fz) + Math.atan(slope);
    n.yaw += wrapPi(yaw - n.yaw) * damp(9, dt);
    n.edge += (clamp(-Math.sin(ph) * 0.62, -0.7, 0.7) * clamp01(n.v / 6) - n.edge) * damp(6, dt);
    n.d = (n.x - cam.x) ** 2 + (n.y - cam.y) ** 2 + (n.z - cam.z) ** 2;
    if (n.d < 130 * 130) { const q = { x: 0, y: 1, z: 0 }; w.normalAt(n.x, n.z, 1.2, q); n.n.lerp(N.set(q.x, q.y, q.z), damp(8, dt)).normalize(); }
  }

  private pose(n: Npc, dt: number) {
    const g = this.g, m = n.mesh!.m, p = m.pose, idle = clamp01(1 - n.v / 0.8);
    p.time = n.time; p.speed = n.v; p.leg = lerp(0.84, 0.95, idle) - Math.abs(n.edge) * 0.14; p.crouch = 0.15 + Math.abs(n.edge) * 0.25; p.idle = idle;
    p.brake = n.ski && n.v < 4 && n.scale < 0.8 ? 0.8 : 0; p.ns = n.seed % 3 ? 1 : -1;
    p.ax = 0; p.ay = 0; p.az = 0; p.look = Math.sin(n.time * 0.7) * 0.4; p.wave = n.mad;
    if (n.ski) { p.incl = -n.edge * 0.8; p.roll = -n.edge * 0.8; S.crossVectors(n.n, F).normalize(); m.root.makeBasis(S, n.n, F); }
    else { p.roll = n.edge * p.ns; p.incl = n.edge * 0.85 * p.ns; m.root.makeBasis(F.clone().multiplyScalar(p.ns), n.n, R.clone().multiplyScalar(p.ns)); }
    m.root.setPosition(n.x, n.y, n.z);
    if (n.scale !== 1) m.root.scale(S.set(n.scale, n.scale, n.scale));
    m.rig.solve(p, dt);
    m.commit();
    if (n.d < 60 * 60 && dt > 0 && n.v > 1) {
      g.eng.tracks.lay(n, true, n.x, n.z, n.yaw, 0, n.edge, 0.018 + Math.abs(n.edge) * 0.02, 0.6);
      if (Math.abs(n.edge) > 0.35 && Math.random() < dt * 26 * g.density) { const e = Math.sign(n.edge); g.spray.emit(n.x, n.y + 0.03, n.z, F.x * n.v * 0.5 - R.x * e * n.v * 0.3, 0.8 + n.v * 0.12, F.z * n.v * 0.5 - R.z * e * n.v * 0.3, 0.6, 0.2 + Math.random() * 0.2, 3.4, 0 as any); }
    }
  }
  clear() { for (const n of [...this.npcs, ...this.school]) this.release(n); this.npcs = []; this.g.resort.people.length = 0; }
}
