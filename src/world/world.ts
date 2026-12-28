// The Hollow Range at runtime: decoded height field, feature shapes, trails,
// tree placement and surface lookups. No rendering imports, so it runs in the
// main thread, in the world worker and under node tests.
import { lineGaps } from './lines.ts';
import { WORLD, TRAILS, LIFTS, LAKE, VILLAGE, PADS, type TrailDef, type LiftDef } from './layout.ts';
import { featureHeight, type Feature, type Rail } from './features.ts';
import { placeFeatures } from './place.ts';
import { hash2, Simplex } from '../core/noise.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';

export interface BakedMeta {
  trails: { id: string; p: number[] }[];
  lifts: { id: string; len: number; by: number; ty: number; towers: number[][] }[];
}
export interface WorldBuffers {
  height: Uint8Array;
  back: Uint8Array;
  mapA: Uint8Array;
  mapB: Uint8Array;
}

export interface TrailPoint {
  x: number;
  z: number;
  y: number;
  /** unit tangent, downhill */
  fx: number;
  fz: number;
}

export class TrailLine {
  def: TrailDef;
  x: Float32Array;
  z: Float32Array;
  y: Float32Array;
  s: Float32Array;
  n: number;
  len: number;
  /** signed curvature (1/m), + = turning right (clockwise seen from above) */
  k: Float32Array;
  constructor(def: TrailDef, p: number[]) {
    this.def = def;
    const n = (this.n = p.length / 3);
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.y = new Float32Array(n);
    this.s = new Float32Array(n);
    this.k = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = p[i * 3];
      this.z[i] = p[i * 3 + 1];
      this.y[i] = p[i * 3 + 2];
      if (i) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    }
    this.len = this.s[n - 1];
    for (let i = 2; i < n - 2; i++) {
      const a = Math.atan2(this.z[i] - this.z[i - 2], this.x[i] - this.x[i - 2]);
      const b = Math.atan2(this.z[i + 2] - this.z[i], this.x[i + 2] - this.x[i]);
      let d = b - a;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      this.k[i] = d / (this.s[i + 1] - this.s[i - 1]);
    }
  }
  private seg(s: number): number {
    let i = clamp(Math.floor((s / this.len) * (this.n - 1)), 0, this.n - 2);
    while (i > 0 && this.s[i] > s) i--;
    while (i < this.n - 2 && this.s[i + 1] < s) i++;
    return i;
  }
  /** Point at arc length s, offset metres to the rider's right. */
  at(s: number, off = 0): TrailPoint {
    const i = this.seg(s);
    const L = this.s[i + 1] - this.s[i] || 1;
    const t = clamp((s - this.s[i]) / L, -2, 3);
    const i0 = Math.max(0, i - 1);
    const i2 = Math.min(this.n - 1, i + 2);
    let fx = lerp(this.x[i + 1] - this.x[i0], this.x[i2] - this.x[i], clamp01(t));
    let fz = lerp(this.z[i + 1] - this.z[i0], this.z[i2] - this.z[i], clamp01(t));
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    // rider's right when facing (fx, fz) with y up is (-fz, fx)
    return { x: lerp(this.x[i], this.x[i + 1], t) - fz * off, z: lerp(this.z[i], this.z[i + 1], t) + fx * off, y: lerp(this.y[i], this.y[i + 1], t), fx, fz };
  }
  curvature(s: number): number {
    const i = this.seg(s);
    return this.k[i];
  }
}

export interface TrailHit {
  trail: TrailLine;
  s: number;
  /** signed offset, + = rider's right */
  off: number;
  dist: number;
}

export interface Tree {
  x: number;
  y: number;
  z: number;
  /** height in metres */
  h: number;
  r: number;
  kind: number;
  rot: number;
}

const N = WORLD.n;
const C = WORLD.cell;
const M = WORLD.mapN;
const MC = WORLD.mapCell;
const FC = 48; // feature grid cell
const FN = Math.ceil(WORLD.size / FC);
const TC = 64; // trail grid cell
const TN = Math.ceil(WORLD.size / TC);
export const TREE_CELL = 6;

function dec16(b: Uint8Array, n: number, lo: number, hi: number): Float32Array {
  const q = new Uint16Array(n * n);
  const out = new Float32Array(n * n);
  const k = (hi - lo) / 65535;
  const nn = n * n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const id = j * n + i;
      const zz = b[id] | (b[id + nn] << 8);
      const d = zz & 1 ? -((zz + 1) >> 1) : zz >> 1;
      const w = i > 0 ? q[id - 1] : 0;
      const u = j > 0 ? q[id - n] : 0;
      const p = i > 0 && j > 0 ? w + u - q[id - n - 1] : w + u;
      q[id] = (p + d) & 0xffff;
      out[id] = lo + q[id] * k;
    }
  return out;
}
function decPlanar(b: Uint8Array, n: number): Uint8Array {
  const o = new Uint8Array(n * n * 4);
  const nn = n * n;
  for (let c = 0; c < 4; c++)
    for (let j = 0; j < n; j++) {
      let p = 0;
      for (let i = 0; i < n; i++) {
        p = (p + b[c * nn + j * n + i]) & 255;
        o[(j * n + i) * 4 + c] = p;
      }
    }
  return o;
}

const GAPS = lineGaps(TREE_CELL);

export class World {
  h: Float32Array;
  back: Float32Array;
  /** groom, trees, rock, mogul */
  mapA: Uint8Array;
  /** dirx, dirz, exposure, clearing */
  mapB: Uint8Array;
  trails: TrailLine[] = [];
  trailById = new Map<string, TrailLine>();
  lifts: { def: LiftDef; len: number; by: number; ty: number; towers: number[][] }[] = [];
  features: Feature[] = [];
  rails: Rail[] = [];
  private fgrid: Feature[][] = [];
  private tgrid: number[][] = [];
  private noise = new Simplex(5150);
  private mogulDirs: { x: number; z: number; fx: number; fz: number }[] = [];
  private rattler!: TrailLine;
  /** extra height from today's snowfall drifts; purely cosmetic amplitude */
  drift = 1;

  constructor(b: WorldBuffers, meta: BakedMeta) {
    this.h = dec16(b.height, N, WORLD.minH, WORLD.maxH);
    this.back = dec16(b.back, WORLD.backN, 1000, 4200);
    this.mapA = decPlanar(b.mapA, M);
    this.mapB = decPlanar(b.mapB, M);
    for (const def of TRAILS) {
      const m = meta.trails.find((t) => t.id === def.id)!;
      const t = new TrailLine(def, m.p);
      this.trails.push(t);
      this.trailById.set(def.id, t);
    }
    for (const def of LIFTS) {
      const m = meta.lifts.find((l) => l.id === def.id)!;
      this.lifts.push({ def, len: m.len, by: m.by, ty: m.ty, towers: m.towers });
    }
    for (let i = 0; i < TN * TN; i++) this.tgrid.push([]);
    this.trails.forEach((t, ti) => {
      const pad = t.def.width / 2 + 40;
      for (let i = 0; i < t.n - 1; i++) {
        const x0 = Math.floor((Math.min(t.x[i], t.x[i + 1]) - pad) / TC);
        const x1 = Math.floor((Math.max(t.x[i], t.x[i + 1]) + pad) / TC);
        const z0 = Math.floor((Math.min(t.z[i], t.z[i + 1]) - pad) / TC);
        const z1 = Math.floor((Math.max(t.z[i], t.z[i + 1]) + pad) / TC);
        for (let j = Math.max(0, z0); j <= Math.min(TN - 1, z1); j++) for (let k = Math.max(0, x0); k <= Math.min(TN - 1, x1); k++) this.tgrid[j * TN + k].push(ti * 4096 + i);
      }
    });
    for (const t of this.trails)
      if (t.def.snow === 'moguls') {
        const a = t.at(t.len * 0.15);
        const c = t.at(t.len * 0.85);
        const l = Math.hypot(c.x - a.x, c.z - a.z);
        this.mogulDirs.push({ x: (a.x + c.x) / 2, z: (a.z + c.z) / 2, fx: (c.x - a.x) / l, fz: (c.z - a.z) / l });
      }
    this.rattler = this.trailById.get('rattler')!;
    const placed = placeFeatures({ trail: (id) => this.trailById.get(id)!, base: (x, z) => this.baseH(x, z) });
    this.rails = placed.rails;
    this.features = placed.features;
    for (let i = 0; i < FN * FN; i++) this.fgrid.push([]);
    for (const f of this.features) {
      const x0 = Math.floor((f.cx - f.r) / FC), x1 = Math.floor((f.cx + f.r) / FC), z0 = Math.floor((f.cz - f.r) / FC), z1 = Math.floor((f.cz + f.r) / FC);
      for (let j = Math.max(0, z0); j <= Math.min(FN - 1, z1); j++) for (let i = Math.max(0, x0); i <= Math.min(FN - 1, x1); i++) this.fgrid[j * FN + i].push(f);
    }
  }

  /** Smooth baked terrain: uniform cubic B-spline, so curvature never jumps. */
  trail(id: string): TrailLine {
    const t = this.trails.find((q) => q.def.id === id);
    if (!t) throw new Error('no trail ' + id);
    return t;
  }
  baseH(x: number, z: number): number {
    const fx = clamp(x / C, 1, N - 3.001);
    const fz = clamp(z / C, 1, N - 3.001);
    const i = fx | 0;
    const j = fz | 0;
    const u = fx - i;
    const v = fz - j;
    const u2 = u * u, u3 = u2 * u, v2 = v * v, v3 = v2 * v;
    const a0 = (1 - 3 * u + 3 * u2 - u3) / 6, a1 = (4 - 6 * u2 + 3 * u3) / 6, a2 = (1 + 3 * u + 3 * u2 - 3 * u3) / 6, a3 = u3 / 6;
    const b0 = (1 - 3 * v + 3 * v2 - v3) / 6, b1 = (4 - 6 * v2 + 3 * v3) / 6, b2 = (1 + 3 * v + 3 * v2 - 3 * v3) / 6, b3 = v3 / 6;
    const h = this.h;
    let k = (j - 1) * N + i - 1;
    const r0 = h[k] * a0 + h[k + 1] * a1 + h[k + 2] * a2 + h[k + 3] * a3;
    k += N;
    const r1 = h[k] * a0 + h[k + 1] * a1 + h[k + 2] * a2 + h[k + 3] * a3;
    k += N;
    const r2 = h[k] * a0 + h[k + 1] * a1 + h[k + 2] * a2 + h[k + 3] * a3;
    k += N;
    const r3 = h[k] * a0 + h[k + 1] * a1 + h[k + 2] * a2 + h[k + 3] * a3;
    return r0 * b0 + r1 * b1 + r2 * b2 + r3 * b3;
  }

  /** Bilinear 0..1 sample of a map channel (0-3 = mapA, 4-7 = mapB). */
  map(ch: number, x: number, z: number): number {
    const m = ch < 4 ? this.mapA : this.mapB;
    const c = ch & 3;
    const fx = clamp((x - 2) / MC, 0, M - 1.001);
    const fz = clamp((z - 2) / MC, 0, M - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = (j * M + i) * 4 + c;
    return ((m[k] * (1 - u) + m[k + 4] * u) * (1 - v) + (m[k + M * 4] * (1 - u) + m[k + M * 4 + 4] * u) * v) / 255;
  }
  groom(x: number, z: number) { return this.map(0, x, z); }
  treeDensity(x: number, z: number) { return this.map(1, x, z); }
  rock(x: number, z: number) { return this.map(2, x, z); }
  mogul(x: number, z: number) { return this.map(3, x, z); }

  private micro(x: number, z: number): number {
    const g = this.map(0, x, z);
    const m = this.map(3, x, z);
    let h = 0;
    const wild = 1 - Math.min(1, g * 1.35);
    if (wild > 0.01 && m < 0.95) {
      const lx = (x - LAKE.x) / LAKE.rx, lz = (z - LAKE.z) / LAKE.rz;
      const lake = smooth(0.85, 1.05, lx * lx + lz * lz);
      h += wild * (1 - m) * lake * this.drift * (this.noise.n2(x / 13, z / 13) * 0.2 + this.noise.n2(x / 5.2 + 40, z / 5.2) * 0.055);
    }
    if (m > 0.02) {
      let b = this.mogulDirs[0];
      let bd = 1e12;
      for (const d of this.mogulDirs) {
        const q = (d.x - x) ** 2 + (d.z - z) ** 2;
        if (q < bd) { bd = q; b = d; }
      }
      const wx = x + this.noise.n2(x / 17, z / 17) * 1.5;
      const wz = z + this.noise.n2(x / 17 + 9, z / 17 + 4) * 1.5;
      const u = wx * b.fx + wz * b.fz;
      const v = -wx * b.fz + wz * b.fx;
      const c = Math.cos((u * Math.PI * 2) / 8.4) * Math.cos((v * Math.PI * 2) / 5.6);
      const s = 0.5 + 0.5 * c;
      h += m * 0.62 * (s * s * 0.45 + s * 0.55) * (0.85 + 0.3 * this.noise.n2(x / 23, z / 23));
    }
    return h;
  }

  private track(x: number, z: number): number {
    // Rattler: banked berms on the outside of every turn
    const t = this.rattler;
    const hit = this.nearestOn(t, x, z, 22);
    if (!hit || hit.s < 30 || hit.s > t.len - 40) return 0;
    let k = 0;
    for (let q = -18; q <= 18; q += 9) k += t.curvature(clamp(hit.s + q, 0, t.len));
    k /= 5;
    const hw = t.def.width / 2;
    const bank = clamp01(Math.abs(k) * 34) * smooth(30, 60, hit.s) * (1 - smooth(t.len - 90, t.len - 40, hit.s));
    // turning right (k > 0) means the outside is on the rider's left
    const o = -Math.sign(k) * hit.off;
    let h = bank * 2.5 * Math.pow(clamp01((o + 1) / (hw + 1)), 1.7) * (1 - smooth(hw + 1, hw + 7, o));
    const a = Math.abs(hit.off);
    h += 0.5 * smooth(hw - 1.5, hw + 0.5, a) * (1 - smooth(hw + 1, hw + 4, a)) * (1 - bank);
    return h;
  }

  featuresAt(x: number, z: number): Feature[] {
    const i = Math.floor(x / FC), j = Math.floor(z / FC);
    if (i < 0 || j < 0 || i >= FN || j >= FN) return [];
    return this.fgrid[j * FN + i];
  }

  /** Final snow surface height. */
  heightAt(x: number, z: number): number {
    let h = this.baseH(x, z) + this.micro(x, z);
    const fs = this.featuresAt(x, z);
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      const dx = x - f.cx, dz = z - f.cz;
      if (dx * dx + dz * dz < f.r * f.r) h += featureHeight(f, x, z);
    }
    if (x > 2440 && x < 2960 && z > 3950 && z < 5080) h += this.track(x, z);
    return h;
  }

  /** Unit normal by central difference; e is the sampling half-width in metres. */
  normalAt(x: number, z: number, e: number, out: { x: number; y: number; z: number }): void {
    const nx = this.heightAt(x - e, z) - this.heightAt(x + e, z);
    const nz = this.heightAt(x, z - e) - this.heightAt(x, z + e);
    const ny = 2 * e;
    const l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    out.x = nx * l;
    out.y = ny * l;
    out.z = nz * l;
  }

  nearestOn(t: TrailLine, x: number, z: number, maxD: number): TrailHit | null {
    const i = Math.floor(x / TC), j = Math.floor(z / TC);
    if (i < 0 || j < 0 || i >= TN || j >= TN) return null;
    const ti = this.trails.indexOf(t) * 4096;
    let best: TrailHit | null = null;
    let bd = maxD * maxD;
    if (ti < 0) {
      // a line that is not on the trail map
      for (let k = 0; k < t.n - 1; k++) { const r = this.segHit(t, k, x, z); if (r.dist < bd) { bd = r.dist; best = r; } }
      if (best) best.dist = Math.sqrt(best.dist);
      return best;
    }
    const pad = t.def.width / 2 + 40;
    if (maxD <= pad) {
      for (const e of this.tgrid[j * TN + i]) {
        if (e < ti || e >= ti + 4096) continue;
        const r = this.segHit(t, e - ti, x, z);
        if (r.dist < bd) { bd = r.dist; best = r; }
      }
    } else {
      const span = Math.max(0, maxD - pad);
      const i0 = Math.max(0, Math.floor((x - span) / TC)), i1 = Math.min(TN - 1, Math.floor((x + span) / TC));
      const j0 = Math.max(0, Math.floor((z - span) / TC)), j1 = Math.min(TN - 1, Math.floor((z + span) / TC));
      const seen = new Set<number>();
      for (let jj = j0; jj <= j1; jj++) for (let ii = i0; ii <= i1; ii++) {
        for (const e of this.tgrid[jj * TN + ii]) {
          if (e < ti || e >= ti + 4096 || seen.has(e)) continue;
          seen.add(e);
          const r = this.segHit(t, e - ti, x, z);
          if (r.dist < bd) { bd = r.dist; best = r; }
        }
      }
    }
    if (best) best.dist = Math.sqrt(best.dist);
    return best;
  }
  private segHit(t: TrailLine, i: number, x: number, z: number): TrailHit {
    const ax = t.x[i], az = t.z[i], dx = t.x[i + 1] - ax, dz = t.z[i + 1] - az;
    const L2 = dx * dx + dz * dz || 1;
    const u = clamp01(((x - ax) * dx + (z - az) * dz) / L2);
    const px = x - ax - dx * u, pz = z - az - dz * u;
    const L = Math.sqrt(L2);
    return { trail: t, s: t.s[i] + u * L, off: (-dz * px + dx * pz) / L, dist: px * px + pz * pz };
  }
  /** Closest trail within reach, scored so you belong to the run you are actually on. */
  trailAt(x: number, z: number, margin = 6): TrailHit | null {
    const i = Math.floor(x / TC), j = Math.floor(z / TC);
    if (i < 0 || j < 0 || i >= TN || j >= TN) return null;
    let best: TrailHit | null = null;
    let score = 1e9;
    for (const e of this.tgrid[j * TN + i]) {
      const t = this.trails[Math.floor(e / 4096)];
      const r = this.segHit(t, e % 4096, x, z);
      const d = Math.sqrt(r.dist);
      if (d > t.def.width / 2 + margin) continue;
      const sc = d / (t.def.width / 2 + margin);
      if (sc < score) { score = sc; r.dist = d; best = r; }
    }
    return best;
  }

  /** The tree standing in jitter cell (i, j), or null. */
  treeIn(i: number, j: number, out: Tree): boolean {
    const r0 = hash2(i, j);
    const x = (i + 0.18 + 0.64 * hash2(i + 7919, j)) * TREE_CELL;
    const z = (j + 0.18 + 0.64 * hash2(i, j + 7919)) * TREE_CELL;
    if (x < 8 || z < 8 || x > WORLD.size - 8 || z > WORLD.size - 8) return false;
    const d = this.map(1, x, z);
    if (d < 0.04 || r0 > d * 0.94 || GAPS.has(i * 65536 + j)) return false;
    const y = this.baseH(x, z);
    const r1 = hash2(i * 3 + 11, j * 5 + 3);
    // trees shrink toward the treeline
    const alt = clamp01((y - 1950) / 420);
    const size = lerp(1, 0.42, alt * alt);
    out.x = x;
    out.z = z;
    out.y = y;
    out.h = (8.5 + r1 * r1 * 14) * size;
    out.kind = y < 1640 && hash2(i + 31, j + 77) < 0.16 ? 3 : hash2(i + 5, j + 91) < 0.045 ? 2 : r1 > 0.5 ? 1 : 0;
    out.r = 0.16 + out.h * 0.014;
    out.rot = hash2(i + 101, j + 303) * Math.PI * 2;
    return true;
  }

  /** Backdrop height outside the playable square. */
  backH(x: number, z: number): number {
    const o = WORLD.size / 2 - (WORLD.backN * WORLD.backCell) / 2;
    const fx = clamp((x - o) / WORLD.backCell, 0, WORLD.backN - 1.001), fz = clamp((z - o) / WORLD.backCell, 0, WORLD.backN - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, id = j * WORLD.backN + i, b = this.back;
    return (b[id] * (1 - u) + b[id + 1] * u) * (1 - v) + (b[id + WORLD.backN] * (1 - u) + b[id + WORLD.backN + 1] * u) * v;
  }

  onLake(x: number, z: number): boolean {
    return ((x - LAKE.x) / LAKE.rx) ** 2 + ((z - LAKE.z) / LAKE.rz) ** 2 < 0.94;
  }
  inVillage(x: number, z: number): boolean {
    return ((x - VILLAGE.x) / VILLAGE.rx) ** 2 + ((z - VILLAGE.z) / VILLAGE.rz) ** 2 < 1.05;
  }
  nearPad(x: number, z: number) {
    return PADS.find((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < p.r * p.r);
  }
}
