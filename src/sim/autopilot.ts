// Drives a RiderSim down a trail line. Used by race rivals, the ghost coach,
// attract mode and the automated ride tests.
import { TREE_CELL, type Tree, type TrailLine, type World } from '../world/world.ts';
import { clamp, wrapPi, smooth } from '../core/math.ts';
import { noInput, type RiderInput } from './params.ts';
import { tapeOff } from '../world/tape.ts';
import type { RiderSim } from './rider.ts';

export class Autopilot {
  trail: TrailLine;
  s = 0;
  /** carve amplitude in metres and wavelength */
  amp = 0;
  wave = 60;
  phase = 0;
  offset = 0;
  vmax = 16;
  /** pop off features */
  jump = false;
  /** look for gaps between trees */
  avoid = false;
  private steer = 0;
  inp: RiderInput = noInput();
  private tick = 0;
  private world: World;
  private pre = 0;
  private slow = false;
  private wide = false;
  constructor(world: World, trail: TrailLine) {
    this.world = world;
    this.trail = trail;
  }
  update(r: RiderSim, dt: number): RiderInput {
    const t = this.trail, inp = this.inp;
    inp.pop = false;
    inp.flickX = inp.flickY = 0;
    if (--this.tick <= 0) {
      this.tick = 4;
      const hit = this.world.nearestOn(t, r.pos.x, r.pos.z, 90);
      if (hit && hit.s > this.s - 30) this.s = hit.s;
      // running wide at the cliff tape: check speed now, not at the edge
      this.wide = false;
      if (hit) {
        const p = t.at(hit.s), side = Math.sign(hit.off) || 1, out = (-r.vel.x * p.fz + r.vel.z * p.fx) * side;
        this.wide = out > 0.5 && Math.abs(hit.off) + out * 0.9 > tapeOff(t.def.id, side, hit.s + 6, 10) - 1;
      }
    }
    if (r.mode !== 'snow') { inp.crouch = r.mode === 'air' ? 0.25 : 0.3; inp.lean = 0; inp.weight = 0; return inp; }
    const v = Math.hypot(r.vel.x, r.vel.z);
    const la = clamp(v * 0.95, 7, 26);
    const sT = Math.min(t.len, this.s + la);
    // inside the tape, with room to finish the turn
    const id = t.def.id, lo = tapeOff(id, -1, sT, 15), hi = tapeOff(id, 1, sT, 15), off = this.wide ? 0 : clamp(this.offset + Math.sin((sT / this.wave) * Math.PI * 2 + this.phase) * this.amp, 3.6 - lo, hi - 3.6);
    const p = t.at(sT, off);
    const dx = p.x - r.pos.x, dz = p.z - r.pos.z, d = Math.hypot(dx, dz) || 1;
    const want = Math.atan2(dx, -dz);
    const head = v > 1.5 ? r.velYaw() : r.yaw;
    if (this.avoid && this.tick === 4) this.steer = this.gap(r, head, wrapPi(want - head), v);
    const al = wrapPi(want - head) + (this.avoid ? this.steer : 0);
    const kap = (2 * Math.sin(clamp(al, -1.4, 1.4))) / d;
    const e = Math.atan((v * v * kap) / 9.8 + kap * 4);
    const x = Math.sign(e) * Math.pow(clamp(Math.abs(e) / r.p.maxEdge, 0, 1), 1 / 1.3);
    inp.lean += (clamp(x, -1, 1) - inp.lean) * clamp(dt * 9, 0, 1);
    if (Math.abs(al) > 1.5) inp.lean = Math.sign(al);
    // speed control
    const over = v - Math.min(this.vmax, 8 + Math.min(lo, hi));
    // brake and mean it, rather than dabbing at the limit
    this.slow = over > 2 || (this.slow && over > -1.5);
    inp.weight = this.wide && v > 11 ? -0.85 : this.slow ? -clamp(0.8 + over * 0.12, 0.8, 1) : v < 2.5 ? 1 : 0;
    inp.crouch = over < -5 ? 0.7 : 0.15 + 0.25 * smooth(0.2, 0.8, Math.abs(inp.lean));
    if (this.jump) {
      // load on the ramp, release at the lip
      const w = this.world, fwd = r.fwd();
      let near = 99;
      for (const f of w.featuresAt(r.pos.x + fwd.x * 4, r.pos.z + fwd.z * 4)) {
        if (f.kind === 'pillow' || f.kind === 'pipe' || f.kind === 'roller') continue;
        const u = (r.pos.x - f.x) * f.fx + (r.pos.z - f.z) * f.fz, q = -(r.pos.x - f.x) * f.fz + (r.pos.z - f.z) * f.fx;
        if (Math.abs(q) < f.width / 2 && u < 0 && u > -f.len - 6) near = Math.min(near, -u);
      }
      if (near < 14) { inp.crouch = 1; inp.lean *= 0.4; this.pre = 1; if (near < v * 0.03 + 0.12) { inp.pop = true; this.pre = 0; } }
      else if (this.pre) this.pre = 0;
    }
    return inp;
  }

  /** Extra heading that threads the nearest trunks. */
  private gap(r: RiderSim, head: number, want: number, v: number): number {
    const w = this.world, T = tree, reach = clamp(v * 1.5, 9, 30), near: number[] = [];
    const cx = r.pos.x + Math.sin(head + want * 0.5) * reach * 0.5, cz = r.pos.z - Math.cos(head + want * 0.5) * reach * 0.5, R = reach * 0.62 + 3;
    for (let j = Math.floor((cz - R) / TREE_CELL); j <= Math.floor((cz + R) / TREE_CELL); j++) for (let i = Math.floor((cx - R) / TREE_CELL); i <= Math.floor((cx + R) / TREE_CELL); i++) if (w.treeIn(i, j, T)) near.push(T.x - r.pos.x, T.z - r.pos.z, T.r);
    if (!near.length) return 0;
    let best = 0, bc = 1e9;
    for (let k = -9; k <= 9; k++) {
      const off = k * 0.085, a = head + want + off, sx = Math.sin(a), sz = -Math.cos(a);
      let c = Math.abs(off) * 1.4 + Math.abs(off - this.steer) * 0.5;
      for (let q = 0; q < near.length; q += 3) {
        const u = near[q] * sx + near[q + 1] * sz;
        if (u < 0.5 || u > reach) continue;
        const d = Math.abs(-near[q] * sz + near[q + 1] * sx) - near[q + 2];
        if (d < 1.9) c += ((1.9 - d) / 1.9) * (d < 0.8 ? 9 : 2.4) * (1.25 - u / reach);
      }
      if (c < bc) { bc = c; best = off; }
    }
    return best;
  }
}
const tree: Tree = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 };
