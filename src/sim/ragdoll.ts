// Bail physics: verlet points for the body, a strapped-on plank for the board.
// Joint limits are soft so limbs flail without ever bending somewhere nasty.
import type { World } from '../world/world.ts';
import { TREE_CELL } from '../world/world.ts';
import { RIG } from '../render/skeleton.ts';

export const RP = { pelvis: 0, chest: 1, head: 2, shL: 3, elL: 4, haL: 5, shR: 6, elR: 7, haR: 8, hiL: 9, knL: 10, anL: 11, hiR: 12, knR: 13, anR: 14, nose: 15, tail: 16, toe: 17, heel: 18, back: 19 } as const;
const N = 20;
const RAD = [0.13, 0.15, 0.13, 0.08, 0.06, 0.06, 0.08, 0.06, 0.06, 0.1, 0.08, 0.05, 0.1, 0.08, 0.05, 0.02, 0.02, 0.02, 0.02, 0.09];
const INV = [0.5, 0.5, 1.1, 1, 1.6, 2.2, 1, 1.6, 2.2, 0.8, 1, 1, 0.8, 1, 1, 1.4, 1.4, 1.8, 1.8, 0.9];

type Link = [number, number, number, number]; // a, b, length, stiffness (or min distance when negative)

export class Ragdoll {
  p = new Float64Array(N * 3);
  q = new Float64Array(N * 3);
  links: Link[] = [];
  world: World;
  t = 0;
  speed = 0;
  spin = 0;
  onHit?: (i: number, v: number) => void;
  /** runs before every fixed step */
  pre?: (h: number) => void;
  private hitT = 0;
  private acc = 0;

  constructor(world: World) {
    this.world = world;
  }

  /** pts: world positions indexed by RP, v: common velocity, w: tumble (axis * rad/s) */
  start(pts: { x: number; y: number; z: number }[], v: { x: number; y: number; z: number }, w: { x: number; y: number; z: number }) {
    const h = 1 / 120;
    const c = pts[0];
    for (let i = 0; i < N; i++) {
      const a = pts[i], rx = a.x - c.x, ry = a.y - c.y, rz = a.z - c.z;
      const vx = v.x + (w.y * rz - w.z * ry), vy = v.y + (w.z * rx - w.x * rz), vz = v.z + (w.x * ry - w.y * rx);
      this.p.set([a.x, a.y, a.z], i * 3);
      this.q.set([a.x - vx * h, a.y - vy * h, a.z - vz * h], i * 3);
    }
    const D = (a: number, b: number) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y, pts[a].z - pts[b].z);
    const L: Link[] = (this.links = []);
    const rig = (a: number, b: number, s = 1) => L.push([a, b, D(a, b), s]);
    const min = (a: number, b: number, d: number) => L.push([a, b, d, -1]);
    const max = (a: number, b: number, d: number) => L.push([a, b, d, -2]);
    const R = RP;
    for (const [a, b] of [[R.pelvis, R.hiL], [R.pelvis, R.hiR], [R.hiL, R.hiR], [R.chest, R.shL], [R.chest, R.shR], [R.shL, R.shR], [R.back, R.chest], [R.back, R.shL], [R.back, R.shR]]) rig(a, b);
    L.push([R.pelvis, R.chest, 0.33, 0.9], [R.chest, R.head, 0.38, 0.8], [R.head, R.shL, 0.31, 0.25], [R.head, R.shR, 0.31, 0.25], [R.pelvis, R.back, 0.36, 0.5], [R.back, R.hiL, 0.4, 0.2], [R.back, R.hiR, 0.4, 0.2], [R.back, R.head, 0.36, 0.3]);
    for (const [s, e, h2, hi, k, a, o] of [[R.shL, R.elL, R.haL, R.hiL, R.knL, R.anL, R.shR], [R.shR, R.elR, R.haR, R.hiR, R.knR, R.anR, R.shL]]) {
      L.push([s, e, RIG.uarm, 1], [e, h2, RIG.farm + 0.05, 1], [hi, k, RIG.thigh, 1], [k, a, RIG.shin, 1]);
      min(s, h2, 0.2); min(hi, a, 0.36); min(e, R.back, 0.2); min(h2, R.chest, 0.24); min(h2, R.pelvis, 0.2); min(e, o, 0.3);
      min(k, R.chest, 0.3); min(a, R.chest, 0.5); max(k, R.back, 0.86);
    }
    min(R.elL, R.elR, 0.3); min(R.knL, R.knR, 0.24); min(R.head, R.knL, 0.24); min(R.head, R.knR, 0.24);
    const B = [R.anL, R.anR, R.nose, R.tail, R.toe, R.heel];
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) rig(B[i], B[j]);
    this.t = 0;
    this.acc = 0;
  }

  /** drag every joint toward a velocity (moving snow) */
  push(vx: number, vy: number, vz: number, k = 0.35) {
    const h = 1 / 120, v = [vx, vy, vz];
    for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) { const o = i * 3 + a, c = (this.p[o] - this.q[o]) / h; this.q[o] = this.p[o] - (c + (v[a] - c) * k) * h; }
  }

  /** change the speed of the whole body */
  shove(dx: number, dz: number) { for (let i = 0; i < N; i++) { this.q[i * 3] -= dx / 120; this.q[i * 3 + 2] -= dz / 120; } }

  obstacles: { hit(x: number, y: number, z: number, r: number): { nx: number; nz: number; depth: number; soft?: boolean } | null } | null = null;
  update(dt: number) {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= 1 / 120) { this.pre?.(1 / 120); this.step(1 / 120); this.acc -= 1 / 120; }
  }

  private step(h: number) {
    const { p, q, world: w } = this;
    this.t += h;
    this.hitT -= h;
    const calm = Math.min(1, this.t / 4);
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      for (let k = 0; k < 3; k++) {
        const v = (p[o + k] - q[o + k]) * (0.9994 - calm * 0.004);
        q[o + k] = p[o + k];
        p[o + k] += v - (k === 1 ? 9.81 * h * h : 0);
      }
    }
    for (let it = 0; it < 7; it++) {
      for (const [a, b, d, s] of this.links) {
        const i = a * 3, j = b * 3;
        const dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        if (s === -1 && l >= d) continue;
        if (s === -2 && l <= d) continue;
        const f = (((l - d) / l) * (s < 0 ? 0.6 : s)) / (INV[a] + INV[b]);
        const fa = f * INV[a], fb = f * INV[b];
        p[i] += dx * fa; p[i + 1] += dy * fa; p[i + 2] += dz * fa;
        p[j] -= dx * fb; p[j + 1] -= dy * fb; p[j + 2] -= dz * fb;
      }
    }
    // snow: bodies slide, elbows and board edges dig
    for (let i = 0; i < N; i++) {
      const o = i * 3, x = p[o], z = p[o + 2], g = w.heightAt(x, z) + RAD[i] * 0.8;
      if (p[o + 1] < g) {
        const e = 0.4, nx = w.heightAt(x - e, z) - w.heightAt(x + e, z), nz = w.heightAt(x, z - e) - w.heightAt(x, z + e), l = 1 / Math.hypot(nx, 2 * e, nz);
        const X = nx * l, Y = 2 * e * l, Z = nz * l;
        const pen = (g - p[o + 1]) * Y;
        let vx = p[o] - q[o], vy = p[o + 1] - q[o + 1], vz = p[o + 2] - q[o + 2];
        const vn = vx * X + vy * Y + vz * Z;
        if (vn < -0.02 && this.hitT < 0) { this.onHit?.(i, -vn / h); this.hitT = 0.09; }
        p[o] += X * pen; p[o + 1] += Y * pen; p[o + 2] += Z * pen;
        const mu = i >= 15 && i <= 18 ? 0.1 : 0.028;
        const bounce = 1.12;
        if (vn < 0) { vx -= X * vn * bounce; vy -= Y * vn * bounce; vz -= Z * vn * bounce; }
        const fr = Math.max(0, 1 - mu - Math.max(0, -vn) * 2);
        q[o] = p[o] - vx * fr; q[o + 1] = p[o + 1] - vy * fr; q[o + 2] = p[o + 2] - vz * fr;
      }
      if (i === 0 || i === 1 || i === 2 || i === 10 || i === 13 || i === 15 || i === 16) {
        this.trees(i);
        const ob = this.obstacles?.hit(p[o], p[o + 1], p[o + 2], RAD[i]);
        if (ob) {
          p[o] += ob.nx * ob.depth; p[o + 2] += ob.nz * ob.depth;
          const vx = p[o] - q[o], vz = p[o + 2] - q[o + 2], vn = vx * ob.nx + vz * ob.nz;
          if (vn < 0) { q[o] = p[o] - (vx - ob.nx * vn * 1.15); q[o + 2] = p[o + 2] - (vz - ob.nz * vn * 1.15); }
        }
      }
    }
    const vx = (p[0] - q[0]) / h, vy = (p[1] - q[1]) / h, vz = (p[2] - q[2]) / h;
    this.speed = Math.hypot(vx, vy, vz);
  }

  private tree = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 };
  private trees(i: number) {
    const o = i * 3, { p, q } = this, T = this.tree;
    const i0 = Math.floor(p[o] / TREE_CELL), j0 = Math.floor(p[o + 2] / TREE_CELL);
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let k = i0 - 1; k <= i0 + 1; k++) {
      if (!this.world.treeIn(k, j, T)) continue;
      const dx = p[o] - T.x, dz = p[o + 2] - T.z, d = Math.hypot(dx, dz) || 1e-6, r = T.r + RAD[i];
      if (d < r && p[o + 1] < T.y + T.h) {
        const m = r - d;
        const vn = ((p[o] - q[o]) * dx + (p[o + 2] - q[o + 2]) * dz) / d;
        p[o] += (dx / d) * m; p[o + 2] += (dz / d) * m;
        if (vn < 0) { q[o] += (dx / d) * vn * 1.3; q[o + 2] += (dz / d) * vn * 1.3; if (vn < -0.02) this.onHit?.(i, -vn * 120); }
      }
    }
  }
}
