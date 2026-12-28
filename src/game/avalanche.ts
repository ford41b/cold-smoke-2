// The snowpack answers back. On steep, loaded slopes outside the ropes a turn
// or a landing can let the slab go; the only way out is down or sideways.
import { InstancedBufferAttribute, InstancedMesh, Matrix4, Vector3, Euler, Quaternion, type Mesh } from 'three/webgpu';
import type { Game, System } from './game.ts';
import { Solid, cable, solidInstanced } from '../render/solid.ts';
import { Puff } from '../render/particles.ts';
import { DANGER } from './day.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';
import { distFmt } from '../ui/dom.ts';

interface Lane { x: number; z: number; vx: number; vz: number; v: number; path: number[]; live: boolean }
const LANES = 17, BLOCKS = 90;
const n = { x: 0, y: 1, z: 0 }, m4 = new Matrix4(), Q = new Quaternion(), E = new Euler(), P = new Vector3(), S = new Vector3();

export class Avalanche implements System {
  g: Game;
  on = false;
  private lanes: Lane[] = [];
  private t = 0;
  private T = 0;
  private today = 0;
  private warned = -1;
  private caught = false;
  private crown: Mesh | null = null;
  private blocks: InstancedMesh;
  private B: { l: number; back: number; off: number; rx: number; s: number }[] = [];
  private from = { x: 0, z: 0, y: 0 };
  private boomT = 6;
  gap = 0;

  constructor(g: Game) {
    this.g = g;
    const s = new Solid();
    s.paint(0xf2f7fa, { snow: 0.9 }).box(1, 0.6, 0.8, -0.3);
    this.blocks = new InstancedMesh(s.build(), solidInstanced(new InstancedBufferAttribute(new Float32Array(BLOCKS * 3).fill(0.92), 3)), BLOCKS);
    this.blocks.frustumCulled = false; this.blocks.visible = false;
    g.eng.scene.add(this.blocks);
    for (let i = 0; i < BLOCKS; i++) this.B.push({ l: i % LANES, back: Math.random() * 13, off: (Math.random() - 0.5) * 4, rx: Math.random() * 6, s: 0.4 + Math.random() ** 2 * 1.5 });
    g.hooks.land.push((i) => { if (i.vn > 4.5) this.test(clamp((i.vn - 3) * 3.4, 0, 22)); });
  }
  newDay() { this.today = 0; this.stop(); }

  /** Loose, steep, uncontrolled? 0..1 */
  private load(): number {
    const g = this.g, m = g.hero.sim, p = m.pos, w = g.world;
    if (g.hud.hit && g.hud.hit.trail.def.peak !== 'hollowback' && g.hud.hit.trail.def.peak !== 'thimble') return 0;
    if (p.x < 3850 && p.y < 2250) return 0; // inside the ropes patrol keeps it safe
    w.normalAt(p.x, p.z, 7, n);
    const deg = (Math.acos(clamp(n.y, -1, 1)) * 180) / Math.PI;
    return smooth(29, 36, deg) * smooth(55, 46, deg) * smooth(0.1, 0.22, m.surf.powder) * smooth(0.55, 0.1, w.treeDensity(p.x, p.z));
  }
  private test(k: number) {
    const g = this.g, d = g.day.danger;
    if (this.on || g.scene !== 'ride' || g.hero.ragOn || this.today >= 2 || g.locked || g.events.trial) return;
    const rate = [0, 0.0004, 0.0018, 0.005, 0.012, 0.024][d] * k * this.load();
    if (rate > 0 && Math.random() < rate) this.release();
  }

  release() {
    const g = this.g, p = g.hero.pos, w = g.world;
    this.on = true; this.caught = false; this.t = 0; this.today++;
    w.normalAt(p.x, p.z, 8, n);
    const l = Math.hypot(n.x, n.z) || 1, dx = n.x / l, dz = n.z / l, half = 26 + g.day.danger * 5;
    this.from = { x: p.x, z: p.z, y: p.y }; this.prevP = { x: p.x, z: p.z };
    this.lanes = [];
    const top: { x: number; y: number; z: number }[] = [];
    for (let i = 0; i < LANES; i++) {
      const u = (i / (LANES - 1)) * 2 - 1, up = 17 - Math.abs(u) ** 2 * 9 + Math.sin(i * 2.1) * 1.6, x = p.x - dx * up - dz * u * half, z = p.z - dz * up + dx * u * half;
      this.lanes.push({ x, z, vx: dx, vz: dz, v: 0, path: [x, z], live: true });
      top.push({ x, y: w.heightAt(x, z) + 0.12, z });
    }
    this.crown = cable([top], 0.16, 0x6f8fa0);
    g.eng.scene.add(this.crown);
    this.blocks.visible = true;
    g.snd.whumpf(); g.hap.impact(1); g.cam.hit(10);
    g.hud.big('Slide!');
    g.hud.say('', 'The slope let go behind you. Point it, or get out to the side.', 3.4);
    g.slow(0.7, 0.4);
    g.save.stats.slides = (g.save.stats.slides ?? 0) + 1;
  }
  private prevP = { x: 0, z: 0 };
  private stop() {
    this.on = false;
    this.blocks.visible = false;
    this.g.env.slide = 0;
    if (this.crown) { this.g.eng.scene.remove(this.crown); this.crown.geometry.dispose(); (this.crown.material as any)?.dispose?.(); this.crown = null; }
    this.g.hud?.point(null);
  }

  update(dt: number) {
    const g = this.g, p = g.hero.pos, w = g.world, h = g.hero;
    this.booms(dt);
    if (!this.on) {
      if (g.scene !== 'ride') return;
      this.T -= dt;
      if (this.T > 0) return;
      this.T = 0.25;
      this.test(0.25 * (1 + Math.abs(h.sim.edge) * 2));
      if (this.warned !== g.save.day && p.x > 3850 && p.y > 1950 && g.world.trailAt(p.x, p.z, 20)?.trail.def.peak === 'hollowback') {
        this.warned = g.save.day;
        g.hud.toast(`Avalanche danger: ${DANGER[g.day.danger]}`, ['', 'Slopes are settled. Stay awake anyway.', 'Loaded pockets on steep rolls.', 'A slide is possible on any open steep slope.', 'Slides are likely. Trees are your friends.', 'Go home. Or go very, very fast.'][g.day.danger]);
      }
      return;
    }
    if (g.scene !== 'ride') { this.stop(); return; }
    if (Math.hypot(p.x - this.prevP.x, p.z - this.prevP.z) > 60) { this.stop(); return; }
    this.prevP.x = p.x; this.prevP.z = p.z;
    this.t += dt;
    const top = 17 + g.day.danger * 1.5;
    let near = 1e9, nx = 0, nz = 0, live = 0;
    for (const L of this.lanes) {
      if (!L.live) continue;
      w.normalAt(L.x, L.z, 5, n);
      const s = Math.hypot(n.x, n.z);
      const a = 9.2 * s - 2.1 - (L.v / top) ** 2 * 3.6;
      L.v = Math.max(0, L.v + a * dt);
      const k = 1 - Math.exp(-dt * 1.8);
      if (s > 0.02) { L.vx = lerp(L.vx, n.x / s, k); L.vz = lerp(L.vz, n.z / s, k); }
      const q = Math.hypot(L.vx, L.vz) || 1; L.vx /= q; L.vz /= q;
      if (w.treeDensity(L.x, L.z) > 0.35) L.v *= 1 - dt * 0.5;
      L.x += L.vx * L.v * dt; L.z += L.vz * L.v * dt;
      const P_ = L.path, e = P_.length;
      if (Math.hypot(L.x - P_[e - 2], L.z - P_[e - 1]) > 1.6) { P_.push(L.x, L.z); if (P_.length > 60) P_.splice(0, 2); }
      if (this.t > 5 && L.v < 1.5) L.live = false; else live++;
      const d = Math.hypot(L.x - p.x, L.z - p.z);
      if (d < near) { near = d; nx = L.x; nz = L.z; }
      // is the rider inside the moving snow?
      if (!this.caught && L.v > 5 && h.sim.mode !== 'air') for (let i = Math.max(0, P_.length - 26); i < P_.length; i += 2) if (Math.hypot(P_[i] - p.x, P_[i + 1] - p.z) < 2.9) { this.bury(L); break; }
      if (this.caught && h.ragOn && d < 24) { if (Math.random() < dt * 12) h.rag.push(L.vx * L.v * 0.7, 1.2, L.vz * L.v * 0.7, 0.3); }
    }
    this.gap = near;
    // the cloud
    const N = Math.min(14, Math.round(60 * dt * 9 * Math.max(0.35, g.density)));
    for (let i = 0; i < N; i++) {
      const L = this.lanes[Math.floor(Math.random() * LANES)];
      if (!L.live || L.v < 2) continue;
      const b = Math.random() * 7, x = L.x - L.vx * b + (Math.random() - 0.5) * 5, z = L.z - L.vz * b + (Math.random() - 0.5) * 5, y = w.heightAt(x, z);
      const big = Math.random() < 0.75;
      g.spray.emit(x, y + Math.random() * 1.2, z, L.vx * L.v * 0.75 + (Math.random() - 0.5) * 3, 1.4 + Math.random() * L.v * 0.22, L.vz * L.v * 0.75 + (Math.random() - 0.5) * 3, big ? 1.5 + Math.random() * 1.3 : 0.9, big ? 1.7 + Math.random() * 2.6 : 0.16, big ? 0.9 : 0.2, big ? Puff.Powder : Puff.Grain);
    }
    for (let i = 0; i < BLOCKS; i++) {
      const b = this.B[i], L = this.lanes[b.l], x = L.x - L.vx * b.back - L.vz * b.off, z = L.z - L.vz * b.back + L.vx * b.off;
      b.rx += L.v * dt * 0.9;
      const hop = L.live ? Math.abs(Math.sin(b.rx * 1.3 + i)) * 0.5 * clamp01(L.v / 8) : 0;
      P.set(x, w.heightAt(x, z) + b.s * 0.12 + hop, z); Q.setFromEuler(E.set(b.rx, i, b.rx * 0.6)); S.setScalar(b.s * clamp01(this.t * 1.5));
      this.blocks.setMatrixAt(i, m4.compose(P, Q, S));
    }
    this.blocks.instanceMatrix.needsUpdate = true;
    const loud = clamp01(1.15 - near / 120);
    g.env.slide = loud;
    if (loud > 0.4) { g.cam.hit(loud * dt * 14); if (Math.random() < dt * 5) g.hap.impact(loud * 0.35); }
    if (!this.caught && near < 160) g.hud.point({ x: nx, y: w.heightAt(nx, nz) + 3, z: nz }, `Slide ${distFmt(near, g.save.settings.units)}`, near); else g.hud.point(null);
    if (!live || this.t > 40 || near > 260) {
      const ran = !this.caught && Math.hypot(p.x - this.from.x, p.z - this.from.z) > 40;
      this.stop();
      if (ran) { g.award('Outran the slide', 1500); g.judge.addFlow(40); g.snd.cheer(0.5); g.stat('escaped', 1); g.hud.toast('Outran it', 'Breathe. Then look back at what you did.', 'gold'); g.save.rep += 4; }
    }
  }
  private bury(L: Lane) {
    const g = this.g, m = g.hero.sim;
    this.caught = true;
    m.vel.x = lerp(m.vel.x, L.vx * L.v, 0.7); m.vel.z = lerp(m.vel.z, L.vz * L.v, 0.7); m.vel.y += 3;
    m.bail('slide');
    g.stat('buried', 1);
    g.hud.say('', 'Swept. Your airbag did its job.', 3);
  }

  /** Mornings after a storm patrol throws charges along the ridges. */
  private booms(dt: number) {
    const g = this.g;
    if (g.hour > 9.6 || g.day.recent < 18 || (g.scene !== 'ride' && g.scene !== 'lift' && g.scene !== 'hub')) return;
    this.boomT -= dt;
    if (this.boomT > 0) return;
    this.boomT = 9 + Math.random() * 16;
    const R = [[3300, 2350], [1700, 1650], [2350, 1500], [3420, 2600], [4600, 1900], [1950, 1500]][Math.floor(Math.random() * 6)], c = g.eng.camera.position, d = Math.hypot(R[0] - c.x, R[1] - c.z), y = g.world.heightAt(R[0], R[1]);
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, r = Math.random(); g.spray.emit(R[0], y + 2, R[1], Math.cos(a) * 9 * r, 5 + Math.random() * 13, Math.sin(a) * 9 * r, 3.4 + Math.random() * 2, 9 + Math.random() * 13, 0.9, Puff.Powder); }
    setTimeout(() => g.snd.boom(clamp(620 / (d + 200), 0.12, 0.9)), Math.min(6000, (d / 340) * 1000));
  }
}
