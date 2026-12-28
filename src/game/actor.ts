// One rider in the world: physics + body + board + what they do to the snow.
// The player, rivals, resort guests on snowboards and ghosts all use it.
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { RiderSim, DT, type Vec3 } from '../sim/rider.ts';
import { noInput, type RiderInput } from '../sim/params.ts';
import { Ragdoll, RP } from '../sim/ragdoll.ts';
import { RiderMesh, type RiderOpts } from '../render/riderMesh.ts';
import { skinMatrices, newJoints } from '../render/rig.ts';
import { RIG } from '../render/skeleton.ts';
import { Puff, type Spray } from '../render/particles.ts';
import type { Tracks } from '../render/tracks.ts';
import type { World } from '../world/world.ts';
import type { SnowState } from '../world/snow.ts';
import { clamp, clamp01, damp, lerp, smooth, wrapPi } from '../core/math.ts';

const V = () => new Vector3();
const f = V(), r = V(), n = V(), a1 = V(), a2 = V(), a3 = V();
const mI = new Matrix4();
const q0 = new Quaternion();

interface Snap { px: number; py: number; pz: number; cx: number; cy: number; cz: number; nx: number; ny: number; nz: number; yaw: number; leg: number; edge: number; flip: number }
const snap = (): Snap => ({ px: 0, py: 0, pz: 0, cx: 0, cy: 0, cz: 0, nx: 0, ny: 1, nz: 0, yaw: 0, leg: 1, edge: 0, flip: 0 });

export class Actor {
  sim: RiderSim;
  mesh: RiderMesh;
  rag: Ragdoll;
  input: RiderInput = noInput();
  world: World;
  /** interpolated for rendering */
  pos = V();
  com = V();
  up = new Vector3(0, 1, 0);
  fwd = V();
  yaw = 0;
  time = 0;
  acc = 0;
  /** seated on a lift, matrix supplied by the lift */
  seat: Matrix4 | null = null;
  lookYaw = 0;
  /** replays drive the body directly */
  puppet: (() => void) | null = null;
  waving = 0;
  tracksOn = true;
  private prev = snap();
  private cur = snap();
  private lastV = V();
  private lacc = V();
  private inclS = 0;
  private airB = 0;
  private idle = 0;
  private emitAcc = 0;
  private joints = newJoints();
  private ragPts: Vec3[] = Array.from({ length: 20 }, () => ({ x: 0, y: 0, z: 0 }));
  ragOn = false;
  private ragBlend = 0;
  private hq = 1;

  constructor(world: World, snow: SnowState, o: RiderOpts = {}, ghost = 1) {
    this.world = world;
    this.sim = new RiderSim(world, snow);
    this.mesh = new RiderMesh(o, ghost);
    this.rag = new Ragdoll(world);
    this.hq = o.hero ? 1 : 0.4;
    // a tumbling body meets the cliff tape the same way a rider does
    this.rag.pre = (h) => {
      const T = this.sim.tape, p = this.rag.p, q = this.rag.q;
      if (!T) return;
      const v = { x: (p[0] - q[0]) * 120, z: (p[2] - q[2]) * 120 }, ox = v.x, oz = v.z;
      const k = T.touch(this.sim.tapeHold, p[0], p[2], Math.max(0, p[1] - world.heightAt(p[0], p[2]) - 0.6), v, h);
      if (v.x !== ox || v.z !== oz) this.rag.shove(v.x - ox, v.z - oz);
      if (k) this.sim.ev.onTape?.(k === 'snap', this.rag.speed);
    };
  }

  place(x: number, z: number, yaw: number, speed = 0) {
    this.sim.place(x, z, yaw, speed);
    this.sim.com = { x, y: this.sim.pos.y + this.sim.leg, z };
    this.ragOn = false;
    this.seat = null;
    this.mesh.dust.value = Math.min(this.mesh.dust.value, 0.4);
    this.mesh.rig.reset();
    this.acc = 0;
    this.take(this.cur);
    Object.assign(this.prev, this.cur);
    this.lastV.set(this.sim.vel.x, this.sim.vel.y, this.sim.vel.z);
    this.lacc.set(0, 0, 0);
    this.interp(1);
  }

  private take(s: Snap) {
    const m = this.sim, air = m.mode === 'air';
    s.px = m.pos.x; s.py = m.pos.y - (m.mode === 'snow' ? m.sink * 0.55 : 0); s.pz = m.pos.z;
    s.nx = m.n.x; s.ny = m.n.y; s.nz = m.n.z;
    s.cx = air ? m.com.x : m.pos.x + m.n.x * m.leg; s.cy = air ? m.com.y : m.pos.y + m.n.y * m.leg; s.cz = air ? m.com.z : m.pos.z + m.n.z * m.leg;
    s.yaw = m.yaw; s.leg = m.leg; s.edge = m.edge; s.flip = m.flip;
  }

  /** Fixed-step physics. `pre` runs before every step (autopilots). */
  step(dt: number, pre?: (inp: RiderInput, h: number) => void) {
    // knocked over by something outside the physics step, a slide for one
    if (this.sim.mode === 'bail' && !this.ragOn) { this.startRag(); return; }
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= DT) {
      this.acc -= DT;
      Object.assign(this.prev, this.cur);
      pre?.(this.input, DT);
      const was = this.sim.mode, sw = this.sim.switchStance;
      this.sim.step(this.input, DT);
      this.input.pop = false;
      this.input.flickX = this.input.flickY = 0;
      this.take(this.cur);
      if (sw !== this.sim.switchStance) { this.prev.yaw = this.cur.yaw; this.prev.edge = this.cur.edge; }
      if (was !== 'bail' && this.sim.mode === 'bail') this.startRag();
    }
    this.interp(this.acc / DT);
  }

  /** set the pose straight from the sim: ghosts and starting gates */
  sync() { this.take(this.cur); Object.assign(this.prev, this.cur); this.interp(1); }

  private interp(k: number) {
    const a = this.prev, b = this.cur;
    this.pos.set(lerp(a.px, b.px, k), lerp(a.py, b.py, k), lerp(a.pz, b.pz, k));
    this.com.set(lerp(a.cx, b.cx, k), lerp(a.cy, b.cy, k), lerp(a.cz, b.cz, k));
    this.up.set(lerp(a.nx, b.nx, k), lerp(a.ny, b.ny, k), lerp(a.nz, b.nz, k)).normalize();
    this.yaw = a.yaw + wrapPi(b.yaw - a.yaw) * k;
  }

  get ns() {
    return this.sim.goofy !== this.sim.switchStance ? -1 : 1;
  }

  // ------------------------------------------------------------- pose
  animate(dt: number) {
    this.time += dt;
    if (this.puppet) { this.puppet(); return; }
    const m = this.sim, p = this.mesh.pose, b = this.cur, a = this.prev, k = this.acc / DT, ns = this.ns;
    if (this.seat) {
      this.mesh.root.copy(this.seat);
      p.seat = 1; p.time = this.time; p.ns = ns; p.look = this.lookYaw;
      this.mesh.rig.solve(p, dt);
      p.seat = 0;
      this.mesh.commit();
      this.com.setFromMatrixPosition(this.seat);
      return;
    }
    if (this.ragOn) { this.poseRag(dt); return; }
    const air = m.mode === 'air';
    const leg = lerp(a.leg, b.leg, k), edge = lerp(a.edge, b.edge, k), flip = lerp(a.flip, b.flip, k);
    // local basis
    n.copy(this.up);
    f.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    f.addScaledVector(n, -f.dot(n)).normalize();
    r.crossVectors(f, n);
    if (air && Math.abs(flip) > 0.001) {
      a1.set(-Math.cos(m.flipYaw), 0, -Math.sin(m.flipYaw));
      q0.setFromAxisAngle(a1, flip);
      f.applyQuaternion(q0); n.applyQuaternion(q0); r.applyQuaternion(q0);
      this.pos.copy(this.com).addScaledVector(n, -leg);
    }
    this.fwd.copy(f);
    // acceleration felt by the body
    a2.set(m.vel.x, m.vel.y, m.vel.z);
    if (dt > 0) { a3.copy(a2).sub(this.lastV).divideScalar(Math.max(dt, 0.004)); this.lacc.lerp(a3, damp(14, dt)); }
    this.lastV.copy(a2);
    this.airB += ((air && m.airTime > 0.06 ? 1 : 0) - this.airB) * damp(air ? 7 : 16, dt);
    const lat = m.mode === 'snow' ? Math.atan2(m.speed * m.yawRate, 9.81) : 0;
    const inclT = m.mode === 'snow' ? clamp(lat * 0.72 + edge * 0.24, -1.1, 1.1) * (1 - 0.6 * m.braking) + edge * 0.5 * m.braking : m.mode === 'rail' ? m.balance * 0.35 : 0;
    this.inclS += (inclT - this.inclS) * damp(11, dt);
    this.idle += ((m.mode === 'snow' && m.speed < 0.7 && !this.input.crouch ? 1 : 0) - this.idle) * damp(3, dt);
    p.ns = ns;
    p.leg = leg;
    p.crouch = m.crouch;
    p.roll = edge * ns;
    p.incl = this.inclS * ns;
    p.weight = m.weight;
    p.air = this.airB;
    p.spin = air ? m.yawRate : m.butterVel * 0.6;
    p.flip = air ? m.flipL : 0;
    p.grab = m.grab;
    p.grabBlend = m.grabBlend;
    p.tweak = smooth(0.25, 0.9, m.grabTime);
    p.alt = this.grabAlt;
    p.skate = m.skate;
    p.press = m.pressing > 0.1 ? m.pressing : 0;
    if (p.press && Math.abs(p.weight) < 0.1) p.weight = 0.6;
    p.brake = m.braking;
    p.fatigue = m.fatigue;
    p.idle = this.idle;
    p.speed = m.speed;
    p.rail = m.mode === 'rail' ? Math.min(1, m.railTime * 6) : 0;
    p.wave = this.waving;
    p.look = clamp(m.yawRate * 0.25, -0.6, 0.6);
    p.time = this.time;
    const ch = m.chatter * 26 * (Math.random() - 0.5);
    p.ax = this.lacc.x * f.x * ns + this.lacc.y * f.y * ns + this.lacc.z * f.z * ns;
    p.ay = this.lacc.x * n.x + this.lacc.y * n.y + this.lacc.z * n.z + ch;
    p.az = (this.lacc.x * r.x + this.lacc.y * r.y + this.lacc.z * r.z) * ns;
    this.mesh.rig.solve(p, dt);
    mI.makeBasis(a1.copy(f).multiplyScalar(ns), n, a2.copy(r).multiplyScalar(ns));
    this.mesh.root.copy(mI).setPosition(this.pos);
    if (this.mesh.scale !== 1) this.mesh.root.scale(a3.set(this.mesh.scale, this.mesh.scale, this.mesh.scale));
    this.mesh.commit();
    this.mesh.dust.value = Math.max(0, this.mesh.dust.value - dt * (0.012 + m.speed * 0.0016));
  }
  grabAlt = 0;

  // ------------------------------------------------------------- bails
  startRag() {
    this.animate(0.0001);
    const j = this.mesh.rig.j, M = this.mesh.root, P = this.ragPts, m = this.sim;
    const put = (i: number, v: Vector3) => { a3.copy(v).applyMatrix4(M); P[i].x = a3.x; P[i].y = a3.y; P[i].z = a3.z; };
    put(RP.pelvis, j.pelvis); put(RP.chest, j.chest); put(RP.head, j.head);
    for (const [s, sh, el, ha, hi, kn, an] of [[0, RP.shL, RP.elL, RP.haL, RP.hiL, RP.knL, RP.anL], [1, RP.shR, RP.elR, RP.haR, RP.hiR, RP.knR, RP.anR]]) {
      put(sh, j.shoulder[s]); put(el, j.elbow[s]); put(ha, j.wrist[s]); put(hi, j.hip[s]); put(kn, j.knee[s]); put(an, j.ankle[s]);
    }
    const bd = this.mesh.rig.board;
    for (const [i, x, z] of [[RP.nose, 0.72, 0], [RP.tail, -0.72, 0], [RP.toe, 0, 0.14], [RP.heel, 0, -0.14]] as const) put(i, a2.set(x, 0.01, z).applyMatrix4(bd));
    put(RP.back, a2.set(0, 0.05, -0.17).applyQuaternion(j.chestQ).add(j.chest));
    const s = m.speed;
    a1.set(-Math.cos(m.velYaw()), 0, -Math.sin(m.velYaw())).multiplyScalar(clamp(s * 0.34, 1.2, 6.5));
    this.rag.start(P, m.vel, { x: a1.x + (Math.random() - 0.5) * 3, y: -m.yawRate * 0.8 + (Math.random() - 0.5) * 4, z: a1.z + (Math.random() - 0.5) * 3 });
    this.ragOn = true;
    this.ragBlend = 0;
  }

  private poseRag(dt: number) {
    if (dt > 0.0005) { this.rag.obstacles = this.sim.obstacles; this.rag.update(dt); }
    const p = this.rag.p, j = this.joints;
    const g = (i: number, o: Vector3) => o.set(p[i * 3] - ox, p[i * 3 + 1] - oy, p[i * 3 + 2] - oz);
    const ox = p[0], oy = p[1], oz = p[2];
    g(RP.pelvis, j.pelvis); g(RP.chest, j.chest); g(RP.head, j.head);
    [[0, RP.shL, RP.elL, RP.haL, RP.hiL, RP.knL, RP.anL], [1, RP.shR, RP.elR, RP.haR, RP.hiR, RP.knR, RP.anR]].forEach(([s, sh, el, ha, hi, kn, an]) => {
      g(sh, j.shoulder[s]); g(el, j.elbow[s]); g(ha, j.wrist[s]); g(hi, j.hip[s]); g(kn, j.knee[s]); g(an, j.ankle[s]);
      j.handDir[s].subVectors(j.wrist[s], j.elbow[s]).normalize();
    });
    // torso frames from the shoulder and hip lines
    const frame = (l: Vector3, rr: Vector3, lo: Vector3, hi: Vector3, q: Quaternion) => {
      const x = a1.subVectors(l, rr).normalize(), y = a2.subVectors(hi, lo);
      y.addScaledVector(x, -y.dot(x)).normalize();
      const z = a3.crossVectors(x, y);
      mI.makeBasis(x, y, z);
      q.setFromRotationMatrix(mI);
    };
    const mid = V().addVectors(j.shoulder[0], j.shoulder[1]).multiplyScalar(0.5);
    frame(j.shoulder[0], j.shoulder[1], j.pelvis, mid, j.chestQ);
    frame(j.hip[0], j.hip[1], j.pelvis, mid, j.pelvisQ);
    j.spineQ.copy(j.pelvisQ).slerp(j.chestQ, 0.5);
    // the skull keeps a sane distance above the shoulders
    j.headQ.copy(j.chestQ);
    a1.subVectors(j.head, mid).normalize();
    a2.set(0, 1, 0).applyQuaternion(j.chestQ);
    q0.setFromUnitVectors(a2, a1);
    j.headQ.premultiply(q0);
    j.chest.copy(mid).add(a1.set(0, RIG.rest.chest[1] - RIG.rest.shoulder[1], 0).applyQuaternion(j.chestQ));
    j.spine.lerpVectors(j.pelvis, j.chest, 0.42);
    j.head.copy(j.chest).add(a1.set(0, RIG.rest.neck[1] - RIG.rest.chest[1], 0).applyQuaternion(j.chestQ)).add(a1.set(0, RIG.rest.head[1] - RIG.rest.neck[1], 0.012).applyQuaternion(j.headQ));
    for (let s = 0; s < 2; s++) {
      j.armPole[s].copy(j.elbow[s]).sub(a1.addVectors(j.shoulder[s], j.wrist[s]).multiplyScalar(0.5));
      if (j.armPole[s].lengthSq() < 0.0009) j.armPole[s].set(0, -0.3, -1).applyQuaternion(j.chestQ);
      j.legPole[s].copy(j.knee[s]).sub(a1.addVectors(j.hip[s], j.ankle[s]).multiplyScalar(0.5));
      if (j.legPole[s].lengthSq() < 0.0009) j.legPole[s].set(0, 0, 1).applyQuaternion(j.pelvisQ);
    }
    // board from its four corners
    const nose = g(RP.nose, V()), tail = g(RP.tail, V()), toe = g(RP.toe, V()), heel = g(RP.heel, V());
    const x = a1.subVectors(nose, tail).normalize(), z = a2.subVectors(toe, heel);
    z.addScaledVector(x, -z.dot(x)).normalize();
    const y = a3.crossVectors(z, x);
    const B = this.mesh.rig.board.makeBasis(x, y, z);
    B.setPosition(nose.add(tail).multiplyScalar(0.5).addScaledVector(y, -0.01));
    j.footQ[0].setFromRotationMatrix(B); j.footQ[1].copy(j.footQ[0]);
    skinMatrices(j, this.mesh.rig.bones);
    this.mesh.root.makeTranslation(ox, oy, oz);
    this.pos.set(ox, this.world.heightAt(ox, oz), oz);
    this.com.set(ox, oy, oz);
    this.sim.pos.x = ox; this.sim.pos.z = oz; this.sim.pos.y = this.pos.y;
    this.sim.speed = this.rag.speed;
    this.mesh.dust.value = Math.min(1, this.mesh.dust.value + dt * clamp(this.rag.speed, 0.4, 4) * 0.35);
    this.mesh.commit();
    this.ragBlend += dt;
  }

  /** Stand back up where the tumble ended. */
  getUp() {
    const p = this.rag.p, w = this.world;
    const nn = { x: 0, y: 1, z: 0 };
    w.normalAt(p[0], p[2], 2, nn);
    // across the hill, ready to go
    const down = Math.atan2(nn.x, -nn.z);
    const dust = this.mesh.dust.value;
    this.place(p[0], p[2], wrapPi(down + (Math.random() < 0.5 ? 1.15 : -1.15)));
    this.mesh.dust.value = dust;
  }

  // ------------------------------------------------------------- snow contact
  fx(dt: number, spray: Spray, tracks: Tracks | null, density: number) {
    const m = this.sim, s = m.surf;
    if (this.ragOn) {
      if (tracks) tracks.lay(this, false, 0, 0, 0, 0, 0, 0, 0);
      const v = this.rag.speed;
      if (v > 1.5 && dt > 0) {
        this.emitAcc += dt * v * 5 * density;
        while (this.emitAcc > 1) {
          this.emitAcc--;
          const i = Math.floor(Math.random() * 20) * 3, P = this.rag.p, Q = this.rag.q;
          if (P[i + 1] - this.world.heightAt(P[i], P[i + 2]) > 0.3) continue;
          const vx = (P[i] - Q[i]) * 120, vy = Math.abs(P[i + 1] - Q[i + 1]) * 120, vz = (P[i + 2] - Q[i + 2]) * 120;
          const soft = Math.random() < 0.6;
          spray.emit(P[i], P[i + 1], P[i + 2], vx * 0.6 + rnd(1.4), vy * 0.5 + 0.8 + Math.random() * 1.8, vz * 0.6 + rnd(1.4), soft ? 0.9 + Math.random() * 0.8 : 0.8, soft ? 0.16 + Math.random() * 0.24 : 0.014, soft ? 3 : 0.7, soft ? Puff.Powder : Puff.Grain);
        }
      }
      return;
    }
    if (this.seat) return;
    const on = m.mode === 'snow';
    const pow = clamp01(s.powder / 0.28);
    if (tracks && this.tracksOn) {
      const depth = on ? clamp(m.sink * 1.05 + s.powder * 0.1 + Math.abs(m.edge) * 0.022 + m.skid * 0.012, 0.004, 0.42) : 0;
      if (on && m.speed > 0.3) {
        const x = this.pos.x, z = this.pos.z;
        tracks.lay(this, true, x + r.x * m.edge * 0.1, z + r.z * m.edge * 0.1, m.yaw, m.slip, m.edge, depth, clamp01(0.35 + Math.abs(m.edge) * 0.6 + m.skid * 0.5) * (1 - pow * 0.6));
      } else tracks.lay(this, false, 0, 0, 0, 0, 0, 0, 0);
    }
    if (!on || m.speed < 1.2) { this.emitAcc = 0; return; }
    // ---- how much snow is moving, and where it goes
    const v = m.speed, e = Math.sign(m.edge) || 1, ea = Math.abs(m.edge);
    const bite = (m.skid * 1.25 + m.carve * 0.55 * smooth(0.25, 0.8, ea) + m.braking * 0.5) * smooth(2, 11, v) * clamp(m.gForce, 0.4, 2);
    const wake = pow * smooth(2, 9, v) * (0.35 + m.sink * 3);
    const rate = (bite * 300 + wake * 190) * density * this.hq * (1 - s.ice * 0.45);
    this.emitAcc = Math.min(this.emitAcc + rate * dt, 34);
    // outward from the turn, or straight down the slide
    f.copy(this.fwd); r.crossVectors(f, this.up);
    const outx = -r.x * e, outz = -r.z * e;
    const vx = m.vel.x, vy = m.vel.y, vz = m.vel.z;
    const sk = clamp01(m.skid * 1.4 + m.braking);
    while (this.emitAcc >= 1) {
      this.emitAcc--;
      const w = Math.random() * (bite + wake + 0.001) > bite;
      const t = (Math.random() * 2 - 1) * 0.62;
      const side = w ? (Math.random() < 0.5 ? -1 : 1) * 0.15 : e * 0.13;
      const x = this.pos.x + f.x * (w ? 0.5 + t * 0.4 : t) + r.x * side, z = this.pos.z + f.z * (w ? 0.5 + t * 0.4 : t) + r.z * side;
      const y = this.pos.y + f.y * t + 0.03;
      const k = 0.5 + Math.random() * 0.75;
      let px: number, py: number, pz: number;
      if (w) {
        const o = side * 6;
        px = vx * 0.62 + r.x * o * v * 0.16 * k; py = vy * 0.6 + (0.7 + v * 0.13) * k; pz = vz * 0.62 + r.z * o * v * 0.16 * k;
      } else {
        const o = v * lerp(0.34, 0.16, sk) * k;
        px = vx * lerp(0.42, 0.82, sk) + outx * o + rnd(0.7); py = vy * 0.7 + (0.5 + v * lerp(0.13, 0.17, sk) * (0.6 + ea)) * k; pz = vz * lerp(0.42, 0.82, sk) + outz * o + rnd(0.7);
      }
      const q = Math.random();
      if (s.slush > 0.4) spray.emit(x, y, z, px * 0.9, py * 0.75, pz * 0.9, 0.5 + q * 0.5, 0.012 + q * 0.02, 0.5, Puff.Slush);
      else if (s.ice > 0.55) spray.emit(x, y, z, px, py * 0.6, pz, 0.35 + q * 0.4, 0.006 + q * 0.009, 0.5, Puff.Chip);
      else if (q < 0.34 + pow * 0.5) spray.emit(x, y, z, px, py, pz, 0.6 + Math.random() * (0.75 + pow * 0.9), 0.13 + Math.random() * (0.24 + pow * 0.3), lerp(4.2, 2.6, pow), Puff.Powder);
      else spray.emit(x, y, z, px * 1.1, py * 1.1, pz * 1.1, 0.5 + Math.random() * 0.6, 0.007 + Math.random() * 0.014, 0.8, Puff.Grain);
    }
  }

  /** One-off bursts: landings, tree dumps. */
  burst(spray: Spray, x: number, y: number, z: number, power: number, soft: number, count: number) {
    const m = this.sim;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * 6.283, k = 0.4 + Math.random(), s = power * k;
      const p = Math.random() < 0.55 + soft * 0.35;
      spray.emit(x + Math.cos(a) * 0.25, y + 0.05, z + Math.sin(a) * 0.25, m.vel.x * 0.55 + Math.cos(a) * s, m.vel.y * 0.3 + (0.6 + Math.random()) * power * 0.55, m.vel.z * 0.55 + Math.sin(a) * s, p ? 0.8 + Math.random() * 1.1 : 0.7, p ? 0.16 + Math.random() * (0.22 + soft * 0.3) : 0.014, p ? 2.8 : 0.7, p ? Puff.Powder : Puff.Grain);
    }
  }
}
const rnd = (s: number) => (Math.random() - 0.5) * 2 * s;
