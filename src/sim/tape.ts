// Cliff-edge tape. A strip of plastic between bamboo poles: it gives, it pushes
// back a little, and past a couple of metres a second it lets go. Everything
// here is a function of where a body is and how fast it is moving, stepped at
// the same 120 Hz as the riding, so the same run always tears the same tape.
import type { World } from '../world/world.ts';
import { TAPE, TAPE_STEP } from '../world/tape.ts';

/** height the tape is tied at, and the clearance that takes a jump over it */
export const TIE = 1.12, TOP = 1.05;
/** half the width of a body */
const R = 0.42;
/** how far it stretches before it snaps, and the closing speed that takes (m/s) */
export const STRETCH = 1.1, SNAP_V = 2.6;
const K = (SNAP_V * SNAP_V) / (STRETCH * STRETCH);
const CELL = 16;

export interface Panel {
  /** poles at each end */
  a: number; b: number;
  /** unit along, unit toward the run, length */
  ux: number; uz: number; nx: number; nz: number; L: number;
  /** neighbours on the same line, or -1 */
  prev: number; next: number;
}
/** where along the panel it went, which way (1 = out over the edge), and when */
export interface Tear { id: number; u: number; out: number; t: number }
/** what one body is leaning on */
export interface Hold { p: number; side: number; pen: number; u: number }
export const newHold = (): Hold => ({ p: -1, side: 1, pen: 0, u: 0 });
export type Touch = 'touch' | 'snap' | null;

export class TapeField {
  px: Float64Array; py: Float64Array; pz: Float64Array;
  panels: Panel[] = [];
  /** panel -> how it tore */
  torn = new Map<number, Tear>();
  /** stamps new tears */
  clock: () => number = () => 0;
  onTear?: (t: Tear) => void;
  private grid = new Map<number, number[]>();

  constructor(w: World, runs = TAPE) {
    const x: number[] = [], y: number[] = [], z: number[] = [];
    for (const r of runs) {
      const t = w.trail(r.t);
      r.o.forEach((o, i) => {
        const p = t.at(r.s0 + i * TAPE_STEP, r.side * o), k = x.length;
        x.push(p.x); y.push(w.heightAt(p.x, p.z)); z.push(p.z);
        if (!i) return;
        const dx = p.x - x[k - 1], dz = p.z - z[k - 1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, id = this.panels.length;
        // right of travel is (-uz, ux); the run is on the other side of a right-hand edge
        this.panels.push({ a: k - 1, b: k, ux, uz, nx: uz * r.side, nz: -ux * r.side, L, prev: i > 1 ? id - 1 : -1, next: i < r.o.length - 1 ? id + 1 : -1 });
        for (let j = Math.floor((Math.min(z[k], z[k - 1]) - 2) / CELL); j <= Math.floor((Math.max(z[k], z[k - 1]) + 2) / CELL); j++)
          for (let q = Math.floor((Math.min(x[k], x[k - 1]) - 2) / CELL); q <= Math.floor((Math.max(x[k], x[k - 1]) + 2) / CELL); q++) {
            const c = j * 4096 + q, l = this.grid.get(c);
            if (l) l.push(id); else this.grid.set(c, [id]);
          }
      });
    }
    this.px = Float64Array.from(x); this.py = Float64Array.from(y); this.pz = Float64Array.from(z);
  }

  tear(id: number, u: number, out: number, t = this.clock()) {
    if (this.torn.has(id)) return;
    // kept to a hundredth so a saved tear is the same tear
    const k: Tear = { id, u: Math.round(u * 100) / 100, out, t };
    this.torn.set(id, k);
    this.onTear?.(k);
  }

  /**
   * One step of a body against the tape. `up` is how far its feet are off the
   * snow. Changes the velocity in place, and only ever a little.
   */
  touch(h: Hold, x: number, z: number, up: number, v: { x: number; z: number }, dt: number): Touch {
    let fresh = false;
    if (h.p >= 0 && (up > TOP || this.torn.has(h.p))) h.p = -1;
    if (h.p < 0) {
      h.pen = 0;
      if (up > TOP) return null;
      const l = this.grid.get(Math.floor(z / CELL) * 4096 + Math.floor(x / CELL));
      if (!l) return null;
      for (const id of l) {
        const p = this.panels[id], dx = x - this.px[p.a], dz = z - this.pz[p.a], s = dx * p.ux + dz * p.uz;
        if (s < 0 || s > p.L || this.torn.has(id)) continue;
        const d = dx * p.nx + dz * p.nz;
        if (d > R || d < -R) continue;
        // the side it is on now, or came from a moment ago
        h.p = id; h.side = d - (v.x * p.nx + v.z * p.nz) * 0.08 >= 0 ? 1 : -1;
        fresh = true;
        break;
      }
      if (h.p < 0) return null;
    }
    let p = this.panels[h.p], s = (x - this.px[p.a]) * p.ux + (z - this.pz[p.a]) * p.uz;
    if (s < 0 || s > p.L) {
      const n = s < 0 ? p.prev : p.next;
      if (n < 0 || this.torn.has(n)) { h.p = -1; h.pen = 0; return null; }
      h.p = n; p = this.panels[n];
      s = (x - this.px[p.a]) * p.ux + (z - this.pz[p.a]) * p.uz;
    }
    const nx = p.nx * h.side, nz = p.nz * h.side, pen = R - ((x - this.px[p.a]) * nx + (z - this.pz[p.a]) * nz);
    if (pen <= 0) { h.p = -1; h.pen = 0; return null; }
    h.pen = pen; h.u = Math.max(0.02, Math.min(0.98, s / p.L));
    const vn = v.x * nx + v.z * nz, f = K * pen * (vn > 0 ? 0.35 : 1) * dt;
    v.x += nx * f; v.z += nz * f;
    if (pen >= STRETCH) {
      this.tear(h.p, h.u, h.side);
      return 'snap';
    }
    return fresh ? 'touch' : null;
  }

  /** The panels a recorded path went through, with the time each one let go. */
  trace(at: (t: number, o: { x: number; z: number; up: number }) => void, secs: number, dt = 1 / 60): Tear[] {
    const out: Tear[] = [], o = { x: 0, z: 0, up: 0 }, gone = new Set<number>(), on = new Map<number, { side: number; t: number; u: number }>();
    let lx = 0, lz = 0;
    for (let t = 0; t <= secs; t += dt) {
      at(t, o);
      const jump = t > 0 && Math.hypot(o.x - lx, o.z - lz) > 3;
      const px = t ? lx : o.x, pz = t ? lz : o.z;
      lx = o.x; lz = o.z;
      if (jump) { on.clear(); continue; }
      const seen = new Set<number>();
      for (const id of this.grid.get(Math.floor(o.z / CELL) * 4096 + Math.floor(o.x / CELL)) ?? []) {
        if (gone.has(id)) continue;
        const p = this.panels[id], ax = this.px[p.a], az = this.pz[p.a], s = (o.x - ax) * p.ux + (o.z - az) * p.uz, d = (o.x - ax) * p.nx + (o.z - az) * p.nz;
        if (Math.abs(d) > 2.6) continue;
        const k = on.get(id);
        if (!k) {
          if (s < 0 || s > p.L || o.up > TOP || Math.abs(d) > R) continue;
          on.set(id, { side: d - ((o.x - px) * p.nx + (o.z - pz) * p.nz) * 5 >= 0 ? 1 : -1, t: -1, u: Math.max(0.02, Math.min(0.98, s / p.L)) });
          seen.add(id);
          continue;
        }
        const pen = R - d * k.side;
        if (pen <= -0.3) continue;
        seen.add(id);
        if (k.t < 0 && pen >= STRETCH) { k.t = t; if (s >= 0 && s <= p.L) k.u = Math.max(0.02, Math.min(0.98, s / p.L)); }
        // a lean never gets this far through; only a rider who broke it does
        if (k.t >= 0 && pen >= STRETCH + 0.5) { out.push({ id, u: Math.round(k.u * 100) / 100, out: k.side, t: k.t }); gone.add(id); on.clear(); break; }
      }
      for (const id of [...on.keys()]) if (!seen.has(id)) on.delete(id);
    }
    return out;
  }

  // ------------------------------------------------------------- keeping
  /** changes whenever the tape is strung somewhere else */
  get rev(): string { let h = this.panels.length; for (let i = 0; i < this.px.length; i += 7) h = (h * 31 + Math.round(this.px[i] * 10) + Math.round(this.pz[i] * 10) * 7) % 1000003; return h.toString(36); }
  pack(): number[] { return [...this.torn.values()].flatMap((t) => [t.id, Math.round(t.u * 100) * t.out]); }
  unpack(l: number[]) {
    this.torn.clear();
    for (let i = 0; i + 1 < l.length; i += 2) {
      const id = l[i], u = Math.abs(l[i + 1]) / 100;
      if (Number.isInteger(id) && id >= 0 && id < this.panels.length && u > 0 && u < 1) this.torn.set(id, { id, u, out: l[i + 1] < 0 ? -1 : 1, t: -1 });
    }
  }
}
