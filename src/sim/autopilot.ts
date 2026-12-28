// Drives a RiderSim down a trail line. Used by race rivals, the ghost coach,
// attract mode and the automated ride tests.
import type { TrailLine, World } from '../world/world.ts';
import { clamp, wrapPi, smooth } from '../core/math.ts';
import { noInput, type RiderInput } from './params.ts';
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
  inp: RiderInput = noInput();
  private tick = 0;
  private world: World;
  private pre = 0;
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
    }
    if (r.mode !== 'snow') { inp.crouch = r.mode === 'air' ? 0.25 : 0.3; inp.lean = 0; inp.weight = 0; return inp; }
    const v = Math.hypot(r.vel.x, r.vel.z);
    const la = clamp(v * 0.95, 7, 26);
    const sT = Math.min(t.len, this.s + la);
    const off = this.offset + Math.sin((sT / this.wave) * Math.PI * 2 + this.phase) * this.amp;
    const p = t.at(sT, off);
    const dx = p.x - r.pos.x, dz = p.z - r.pos.z, d = Math.hypot(dx, dz) || 1;
    const want = Math.atan2(dx, -dz);
    const head = v > 1.5 ? r.velYaw() : r.yaw;
    const al = wrapPi(want - head);
    const kap = (2 * Math.sin(clamp(al, -1.4, 1.4))) / d;
    const e = Math.atan((v * v * kap) / 9.8 + kap * 4);
    const x = Math.sign(e) * Math.pow(clamp(Math.abs(e) / r.p.maxEdge, 0, 1), 1 / 1.3);
    inp.lean += (clamp(x, -1, 1) - inp.lean) * clamp(dt * 9, 0, 1);
    if (Math.abs(al) > 1.5) inp.lean = Math.sign(al);
    // speed control
    const over = v - this.vmax;
    inp.weight = over > 1.5 ? -clamp(0.7 + over * 0.12, 0, 1) : v < 2.5 ? 1 : 0;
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
}
