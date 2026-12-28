// Three ways to watch: a low chase, a filmer riding alongside, and the helmet.
import { Vector3, type PerspectiveCamera } from 'three/webgpu';
import type { Actor } from './actor.ts';
import type { World, Tree } from '../world/world.ts';
import { TREE_CELL } from '../world/world.ts';
import { clamp, damp, lerp, smooth, wrapPi } from '../core/math.ts';

export type CamMode = 'chase' | 'filmer' | 'helmet';
export const CAM_MODES: CamMode[] = ['chase', 'filmer', 'helmet'];
const V = () => new Vector3();

export class GameCamera {
  cam: PerspectiveCamera;
  world: World;
  mode: CamMode = 'chase';
  shake = 1;
  fovBase = 60;
  private yaw = 0;
  private p = V();
  private t = V();
  private up = new Vector3(0, 1, 0);
  private vel = V();
  private kick = 0;
  private kickV = 0;
  private roll = 0;
  private fov = 60;
  private time = 0;
  private filmSide = 1;
  private filmT = 0;
  private prev = V();
  private dist = 5;
  private tree: Tree = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 };
  /** camera velocity, for snowfall streaks */
  v = V();

  constructor(cam: PerspectiveCamera, world: World) {
    this.cam = cam;
    this.world = world;
  }

  snap(a: Actor) {
    this.yaw = a.sim.speed > 1 ? a.sim.velYaw() : a.yaw;
    this.dist = 5;
    this.kick = 0;
    this.kickV = 0;
    this.roll = 0;
    this.place(a, 1, true);
    this.prev.copy(this.cam.position);
    this.v.set(0, 0, 0);
  }
  hit(v: number) {
    this.kickV -= clamp(v, 0, 12) * 0.32 * this.shake;
  }

  update(a: Actor, dt: number) {
    this.time += dt;
    this.kickV += (-this.kick * 190 - this.kickV * 17) * dt;
    this.kick += this.kickV * dt;
    this.place(a, dt, false);
    if (dt > 0) this.v.subVectors(this.cam.position, this.prev).divideScalar(dt).clampLength(0, 60);
    this.prev.copy(this.cam.position);
  }

  private place(a: Actor, dt: number, snap: boolean) {
    const m = a.sim, sp = m.speed, c = this.cam;
    const k = (r: number) => (snap ? 1 : damp(r, dt));
    const mode = a.ragOn && this.mode === 'helmet' ? 'chase' : this.mode;
    // heading follows the line of travel, not the nose of the board
    // locked on behind: standing still or tumbling it holds its place instead of swinging round
    const flat = Math.hypot(m.vel.x, m.vel.z), vy = !a.ragOn && flat > 0.8 ? m.velYaw() : snap && !a.ragOn ? a.yaw : this.yaw;
    this.yaw += wrapPi(vy - this.yaw) * k(mode === 'chase' ? lerp(3, 16, smooth(0.8, 5, flat)) : lerp(1.8, 5.2, smooth(1, 12, sp)));
    const air = m.mode === 'air' ? smooth(0.15, 0.8, m.airTime) : 0;
    const shakeAmt = this.shake * (smooth(11, 30, sp) * 0.03 + m.chatter * 0.05 + (m.mode === 'snow' ? m.surf.rough * smooth(3, 14, sp) * 0.022 : 0));
    const n = (s: number, f: number) => Math.sin(this.time * f + s) * 0.6 + Math.sin(this.time * f * 1.73 + s * 2.1) * 0.4;

    if (mode === 'helmet') {
      const j = a.mesh.rig.j.head;
      this.p.copy(j).applyMatrix4(a.mesh.root);
      const f = a.fwd, look = V().set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const spun = m.mode === 'air' ? smooth(0.6, 2, Math.abs(m.spinL) + Math.abs(m.flipL)) : 0;
      look.lerp(f, spun).normalize();
      const slope = m.mode === 'snow' ? m.fwd().y : clamp(m.vel.y / Math.max(6, sp), -0.7, 0.35);
      look.y = lerp(slope - 0.06, f.y, spun);
      const head = new Vector3(0, 1, 0).applyQuaternion(a.mesh.rig.j.headQ).transformDirection(a.mesh.root);
      this.up.lerp(head.lerp(new Vector3(0, 1, 0), 0.45 * (1 - spun)).normalize(), k(12)).normalize();
      this.p.addScaledVector(look, 0.13).addScaledVector(this.up, 0.05);
      this.p.y += this.kick * 0.06 + n(1, 31) * shakeAmt * 0.4;
      c.position.copy(this.p);
      c.up.copy(this.up);
      c.lookAt(this.t.copy(this.p).addScaledVector(look, 10));
      this.setFov(82 + smooth(8, 30, sp) * 8, k(4));
      return;
    }

    c.up.set(0, 1, 0);
    let px: number, py: number, pz: number, side = 0;
    const tgt = V().copy(a.com);
    if (mode === 'filmer') {
      // a second rider, slightly ahead or behind, one side at a time
      this.filmT -= dt;
      if (this.filmT < 0) { this.filmT = 6 + Math.random() * 6; if (Math.random() < 0.5) this.filmSide *= -1; }
      const back = lerp(1.4, 3.1, smooth(4, 20, sp)) + Math.sin(this.time * 0.23) * 1.4 + air * 1.2;
      side = this.filmSide * (3.1 + air * 1.5 + Math.sin(this.time * 0.37) * 0.5);
      px = a.com.x - Math.sin(this.yaw) * back + Math.cos(this.yaw) * side;
      pz = a.com.z + Math.cos(this.yaw) * back + Math.sin(this.yaw) * side;
      const g = this.world.heightAt(px, pz);
      py = Math.max(g + 0.75, lerp(g + 0.85, a.com.y - 0.6, air * 0.45));
    } else {
      // trees never move it: whatever is between camera and rider thins out instead (trees.ts, seeThrough)
      this.dist += ((a.ragOn ? 5.6 : lerp(4.7, 5.2, smooth(3, 24, sp))) - this.dist) * k(2.5);
      px = a.com.x - Math.sin(this.yaw) * this.dist;
      pz = a.com.z + Math.cos(this.yaw) * this.dist;
      const g = this.world.heightAt(px, pz);
      const hi = lerp(1.35, 1.05, smooth(6, 24, sp));
      // stay low, but never let the hill hide the rider
      py = Math.max(g + 0.55, lerp(g + hi + 0.35, a.com.y + 0.55, m.mode === 'air' ? 0.8 : 0.35));
      tgt.x += Math.sin(this.yaw) * 1.6; tgt.z -= Math.cos(this.yaw) * 1.6;
      tgt.y += 0.12 - air * 0.4;
    }
    // slide around trunks and out of branches
    if (!snap && mode === 'filmer') for (let it = 0; it < 2; it++) {
      const i0 = Math.floor(px / TREE_CELL), j0 = Math.floor(pz / TREE_CELL);
      for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
        if (!this.world.treeIn(i, j, this.tree)) continue;
        const T = this.tree, dx = px - T.x, dz = pz - T.z, l = Math.hypot(dx, dz) || 0.01, R = 0.35 + T.h * 0.06;
        if (l < R) { px += (dx / l) * (R - l); pz += (dz / l) * (R - l); }
      }
    }
    const want = V().set(px, py, pz);
    if (snap) {
      this.p.copy(want);
      const g = this.world.heightAt(this.p.x, this.p.z) + 0.45;
      if (this.p.y < g) this.p.y = g;
    }
    else {
      // position carries the rider's velocity so speed never stretches the rope
      this.vel.set(m.vel.x, 0, m.vel.z);
      if (!a.ragOn) this.p.addScaledVector(this.vel, dt);
      const hold = mode !== 'chase' ? 8 : a.ragOn ? 22 : 30;
      this.p.x += (want.x - this.p.x) * k(hold); this.p.z += (want.z - this.p.z) * k(hold); this.p.y += (want.y - this.p.y) * k(m.mode === 'air' ? 5 : 9);
      const g = this.world.heightAt(this.p.x, this.p.z) + 0.4;
      if (this.p.y < g) this.p.y = g;
    }
    this.t.lerp(tgt, snap ? 1 : 1);
    c.position.set(this.p.x + n(3, 27) * shakeAmt, this.p.y + n(1, 33) * shakeAmt + this.kick * 0.12, this.p.z + n(5, 29) * shakeAmt);
    c.lookAt(this.t);
    const rl = mode === 'chase' ? clamp(-m.yawRate * sp * 0.002, -0.04, 0.04) * (m.mode === 'snow' ? 1 : 0) * this.shake : 0;
    this.roll += (rl - this.roll) * k(4);
    c.rotateZ(this.roll);
    this.setFov(this.fovBase + smooth(9, 30, sp) * 14 - (mode === 'filmer' ? 6 : 0), k(3));
  }
  private setFov(v: number, k: number) {
    this.fov += (v - this.fov) * k;
    if (Math.abs(this.cam.fov - this.fov) > 0.02) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
  }
}
