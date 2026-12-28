// Procedural animation. Everything the body does is solved from the board up:
// feet are bolted on, hips balance over the edge, hands are springs.
//
// Local frame: origin on the snow under the board centre, +x toward the left
// foot, +y out of the snow, +z the way the chest faces (toe side).
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { NB, RIG } from './skeleton.ts';
import { clamp, clamp01, damp, lerp, smooth } from '../core/math.ts';

const R = RIG.rest;
const v3 = (p: readonly number[], s = 1) => new Vector3(p[0] * s, p[1], p[2]);

export interface PoseIn {
  /** +1 when the left foot leads */
  ns: number;
  leg: number;
  crouch: number;
  /** board roll, + = toe side down */
  roll: number;
  /** whole-body inclination, + = toward the toes */
  incl: number;
  /** -1 tail .. 1 nose */
  weight: number;
  air: number;
  spin: number;
  flip: number;
  grab: number;
  grabBlend: number;
  tweak: number;
  /** stick while grabbing, chooses the variant */
  alt: number;
  /** 0..1 seated on a lift */
  seat: number;
  skate: number;
  press: number;
  brake: number;
  fatigue: number;
  /** stopped and relaxed */
  idle: number;
  look: number;
  time: number;
  speed: number;
  /** local acceleration, m/s^2 */
  ax: number;
  ay: number;
  az: number;
  ski: boolean;
  wave: number;
  rail: number;
}
export const newPose = (): PoseIn => ({
  ns: 1, leg: 0.98, crouch: 0, roll: 0, incl: 0, weight: 0, air: 0, spin: 0, flip: 0, grab: 0, grabBlend: 0, tweak: 0, alt: 0, seat: 0, skate: 0, press: 0, brake: 0, fatigue: 0,
  idle: 0, look: 0, time: 0, speed: 0, ax: 0, ay: 0, az: 0, ski: false, wave: 0, rail: 0,
});

/** World or local joint positions. The ragdoll writes these directly. */
export interface Joints {
  pelvis: Vector3; pelvisQ: Quaternion;
  spine: Vector3; spineQ: Quaternion;
  chest: Vector3; chestQ: Quaternion;
  head: Vector3; headQ: Quaternion;
  shoulder: [Vector3, Vector3]; elbow: [Vector3, Vector3]; wrist: [Vector3, Vector3]; handDir: [Vector3, Vector3];
  hip: [Vector3, Vector3]; knee: [Vector3, Vector3]; ankle: [Vector3, Vector3]; footQ: [Quaternion, Quaternion];
  armPole: [Vector3, Vector3]; legPole: [Vector3, Vector3];
}
const V = () => new Vector3(), Q = () => new Quaternion();
export const newJoints = (): Joints => ({
  pelvis: V(), pelvisQ: Q(), spine: V(), spineQ: Q(), chest: V(), chestQ: Q(), head: V(), headQ: Q(),
  shoulder: [V(), V()], elbow: [V(), V()], wrist: [V(), V()], handDir: [V(), V()],
  hip: [V(), V()], knee: [V(), V()], ankle: [V(), V()], footQ: [Q(), Q()], armPole: [V(), V()], legPole: [V(), V()],
});

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const q1 = Q(), q2 = Q(), q3 = Q(), t1 = V(), t2 = V(), t3 = V(), t4 = V();
const mB = new Matrix4(), mR = new Matrix4(), mT = new Matrix4();
const euler = (out: Quaternion, lean: number, yaw: number, pitch: number, roll: number) =>
  out.setFromAxisAngle(X, lean).multiply(q1.setFromAxisAngle(Y, yaw)).multiply(q2.setFromAxisAngle(X, pitch)).multiply(q3.setFromAxisAngle(Z, roll));

/** Two-bone solve. Returns the middle joint in `mid`, clamps the end into reach. */
function ik(root: Vector3, end: Vector3, l1: number, l2: number, pole: Vector3, mid: Vector3) {
  t1.subVectors(end, root);
  let d = t1.length();
  const max = (l1 + l2) * 0.998;
  if (d > max) { end.copy(root).addScaledVector(t1, max / d); d = max; t1.setLength(max); }
  const min = Math.abs(l1 - l2) + 0.06;
  if (d < min) d = min;
  t1.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  t2.copy(pole).addScaledVector(t1, -pole.dot(t1));
  if (t2.lengthSq() < 1e-6) t2.set(0, 0, 1);
  t2.normalize();
  mid.copy(root).addScaledVector(t1, a).addScaledVector(t2, h);
}

function basis(m: Matrix4, dir: Vector3, pole: Vector3) {
  t1.copy(dir).normalize();
  t2.copy(pole).addScaledVector(t1, -pole.dot(t1));
  if (t2.lengthSq() < 1e-8) t2.set(t1.y, -t1.x, 0.001);
  t2.normalize();
  t3.crossVectors(t1, t2);
  m.makeBasis(t1, t2, t3);
}

const REST = {
  uarm: [0, 1].map((s) => rb(R.shoulder, R.elbow, s, [0, 0, -1])),
  farm: [0, 1].map((s) => rb(R.elbow, R.wrist, s, [0, 0, -1])),
  hand: [0, 1].map((s) => rb(R.wrist, R.hand, s, [0, 0, -1])),
  thigh: [0, 1].map((s) => rb(R.hip, R.knee, s, [0, 0, 1])),
  shin: [0, 1].map((s) => rb(R.knee, R.ankle, s, [0, 0, 1])),
};
function rb(a: readonly number[], b: readonly number[], s: number, pole: number[]) {
  const k = s ? -1 : 1;
  const m = new Matrix4();
  basis(m, new Vector3((b[0] - a[0]) * k, b[1] - a[1], b[2] - a[2]), new Vector3(pole[0], pole[1], pole[2]));
  return m.transpose();
}

/** Turn joints into skinning matrices (posed * inverse rest). */
export function skinMatrices(j: Joints, out: Matrix4[]) {
  const rigid = (i: number, p: Vector3, q: Quaternion, r: readonly number[], sx = 1) => {
    out[i].makeRotationFromQuaternion(q).setPosition(p).multiply(mT.makeTranslation(-r[0] * sx, -r[1], -r[2]));
  };
  rigid(0, j.pelvis, j.pelvisQ, R.pelvis);
  rigid(1, j.spine, j.spineQ, R.spine);
  rigid(2, j.chest, j.chestQ, R.chest);
  rigid(3, j.head, j.headQ, R.head);
  const limb = (i: number, a: Vector3, dir: Vector3, pole: Vector3, restInv: Matrix4, r: readonly number[], sx: number) => {
    basis(mB, dir, pole);
    mR.multiplyMatrices(mB, restInv);
    out[i].copy(mR).setPosition(a).multiply(mT.makeTranslation(-r[0] * sx, -r[1], -r[2]));
  };
  for (let s = 0; s < 2; s++) {
    const k = s ? -1 : 1, o = s * 3;
    limb(4 + o, j.shoulder[s], t4.subVectors(j.elbow[s], j.shoulder[s]), j.armPole[s], REST.uarm[s], R.shoulder, k);
    limb(5 + o, j.elbow[s], t4.subVectors(j.wrist[s], j.elbow[s]), j.armPole[s], REST.farm[s], R.elbow, k);
    limb(6 + o, j.wrist[s], t4.copy(j.handDir[s]), j.armPole[s], REST.hand[s], R.wrist, k);
    limb(10 + o, j.hip[s], t4.subVectors(j.knee[s], j.hip[s]), j.legPole[s], REST.thigh[s], R.hip, k);
    limb(11 + o, j.knee[s], t4.subVectors(j.ankle[s], j.knee[s]), j.legPole[s], REST.shin[s], R.knee, k);
    rigid(12 + o, j.ankle[s], j.footQ[s], R.ankle, k);
  }
}

class Sp3 {
  p = V();
  v = V();
  init = false;
  step(t: Vector3, f: number, z: number, dt: number) {
    if (!this.init) { this.p.copy(t); this.init = true; }
    const w = f * Math.PI * 2, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v.x += (w * w * (t.x - this.p.x) - 2 * z * w * this.v.x) * h;
      this.v.y += (w * w * (t.y - this.p.y) - 2 * z * w * this.v.y) * h;
      this.v.z += (w * w * (t.z - this.p.z) - 2 * z * w * this.v.z) * h;
      this.p.addScaledVector(this.v, h);
    }
    return this.p;
  }
}

/** Where each grab lives. hand: 0 front 1 back. x along the board toward the nose. */
export interface GrabDef { hand: 0 | 1; x: number; z: number; y: number; pitch: number; side: number; /* board */ br: number; bp: number; by: number; bz: number; bx: number; lift: number }
const G = (hand: 0 | 1, x: number, z: number, pitch: number, side: number, t: Partial<GrabDef>): GrabDef => ({ hand, x, z, y: 0.02, pitch, side, br: 0, bp: 0, by: 0, bz: 0, bx: 0, lift: 0, ...t });
/** [normal, alternate] per corner 1..4; the board tweak applies as the grab is held */
export const GRABS: Record<number, [GrabDef, GrabDef]> = {
  // melon -> method, mute
  1: [G(0, 0.06, -0.14, 0.85, 0.35, { br: 0.95, bz: -0.3, by: 0.35, lift: 0.1 }), G(0, 0.1, 0.14, 1.15, 0.2, { by: -0.5, br: -0.15, bx: 0.1 })],
  // nose, seatbelt-style reach is skipped for a rocket air
  2: [G(0, 0.7, 0.02, 0.95, 0.5, { bp: 0.5, bx: -0.1, y: 0.07 }), G(0, 0.7, 0.02, 1.15, 0.3, { bp: 0.95, bx: -0.16, y: 0.07 })],
  // indy, stalefish
  3: [G(1, -0.06, 0.14, 1.15, 0.2, { bp: 0.32, by: 0.35, bx: -0.12 }), G(1, -0.04, -0.14, 0.8, 0.42, { by: -0.5, br: 0.35, bz: -0.12 })],
  // tail, tail tweak
  4: [G(1, -0.7, 0.02, 0.9, 0.5, { bp: -0.5, bx: 0.1, y: 0.07 }), G(1, -0.68, -0.04, 0.85, 0.55, { bp: -0.4, by: 0.6, bx: 0.1, y: 0.07 })],
};

const HPB = 0.03; // ankle rest height above the board base includes this

export class Rig {
  j = newJoints();
  bones: Matrix4[] = Array.from({ length: NB }, () => new Matrix4());
  /** board in local space; skis use both */
  board = new Matrix4();
  boardQ = Q();
  boardP = V();
  flexN = 0;
  flexT = 0;
  twist = 0;
  hands = [new Sp3(), new Sp3()];
  private sway = new Sp3();
  private hipS = new Sp3();
  private open = 0.5;
  private spinArm = 0;
  private headYaw = 0;
  private breathe = 0;

  reset() {
    for (const s of [...this.hands, this.sway, this.hipS]) { s.init = false; s.v.set(0, 0, 0); }
  }

  solve(p: PoseIn, dt: number) {
    if (p.ski) return this.solveSki(p, dt);
    const j = this.j, ns = p.ns;
    const F = ns > 0 ? 0 : 1, B = 1 - F; // joint index of the leading / trailing side
    this.breathe += dt * (1.6 + p.fatigue * 3.2);
    const br = Math.sin(this.breathe * 2) * (0.006 + 0.012 * p.fatigue) * (1 - p.air);
    const g = p.grab ? GRABS[p.grab][Math.abs(p.alt) > 0.5 ? 1 : 0] : null;
    const gb = g ? clamp01(p.grabBlend) : 0, tw = gb * p.tweak;

    // ---- board
    const e = Math.abs(p.roll);
    euler(this.boardQ, p.roll + (g ? g.br * tw : 0) + p.air * (1 - gb) * 0.06, ns * (g ? g.by * tw : 0), 0, 0);
    const pitch = (g ? g.bp * tw : 0) + p.press * p.weight * -0.0 + (p.press ? -Math.sign(p.weight || 1) * 0.16 * p.press : 0);
    this.boardQ.multiply(q1.setFromAxisAngle(Z, ns * pitch));
    this.boardP.set(ns * ((g ? g.bx * tw : 0) + (p.press ? -Math.sign(p.weight || 1) * 0.04 * p.press : 0)), Math.sin(Math.min(e, 1.3)) * 0.125 * (1 - p.air) + (g ? g.lift * tw : 0) + Math.abs(pitch) * 0.35 * p.press, g ? g.bz * tw : 0);
    this.board.compose(this.boardP, this.boardQ, t4.set(1, 1, 1));
    const gl = clamp(p.leg, 0.3, 1.1);

    // ---- secondary motion: the torso trails sudden accelerations
    const sw = this.sway.step(t4.set(clamp(-p.ax * 0.012, -0.16, 0.16), clamp(-p.ay * 0.008, -0.12, 0.12), clamp(-p.az * 0.012, -0.16, 0.16)), 2.1, 0.5, dt);

    // ---- hips
    const cr = clamp01(p.crouch);
    let hp = clamp(gl * 0.93 - 0.04, 0.34, 0.9);
    hp = lerp(hp, 0.88, p.idle * 0.6) + br;
    const deep = clamp01((0.88 - hp) / 0.5);
    const th = p.incl;
    const st = Math.sin(th), ct = Math.cos(th);
    let hx = ns * (p.weight * 0.13 - 0.03 + (g ? g.bx * tw * 0.4 : 0)) + ns * p.press * Math.sign(p.weight || 1) * 0.12;
    let hz = -0.035 - deep * 0.13 + p.roll * 0.1;
    if (g) { hp = lerp(hp, 0.47 - (g.z !== 0 && Math.abs(g.x) < 0.3 ? 0.02 : 0), gb); hz = lerp(hz, -0.1 + (g.br > 0.5 ? 0.13 * tw : 0), gb); }
    if (p.brake) hx -= ns * 0.03 * p.brake;
    const pel = this.hipS.step(t4.set(hx, hp * ct - hz * st * 0.6, hp * st + hz * ct), 9, 0.85, dt);
    j.pelvis.copy(pel);
    j.pelvis.x += sw.x * 0.25; j.pelvis.z += sw.z * 0.25;

    // ---- torso
    const fat = p.fatigue * (1 - p.air);
    const openT = lerp(0.62, 0.3, p.air) + cr * 0.12 - p.brake * 0.45 + p.rail * -0.25 + p.idle * -0.35;
    this.open += (openT - this.open) * damp(7, dt);
    const lead = -ns * p.roll * 0.3;
    this.spinArm += (clamp(p.spin / 7, -1, 1) - this.spinArm) * damp(8, dt);
    const spinTw = -this.spinArm * 0.62 * p.air; // compass spin is clockwise, local yaw is not
    let pitchT = 0.22 + deep * 0.85 + fat * 0.16 + sw.y * 0.9 + p.idle * -0.1 + clamp(-p.flip * 0.05, -0.3, 0.4) * p.air;
    let rollT = ns * (p.weight * 0.06 + (g ? (g.hand ? 1 : -1) * g.side * gb * -1 : 0));
    if (g) pitchT = lerp(pitchT, g.pitch - (g.br > 0.5 ? 0.55 * tw : 0.15 * tw), gb);
    const yaw = ns * this.open;
    euler(j.pelvisQ, th * 0.9, yaw * 0.45 + lead * 0.5 + spinTw * 0.35, pitchT * 0.42 - 0.05, rollT * 0.3 + sw.x * 0.5);
    euler(j.spineQ, th * 0.8, yaw * 0.72 + lead * 0.8 + spinTw * 0.7, pitchT * 0.75, rollT * 0.65 + sw.x * 1.1);
    euler(j.chestQ, th * 0.68, yaw + lead * 1.2 + spinTw, pitchT, rollT + sw.x * 1.5);
    this.trunk(j);

    // ---- head looks where you are going
    let ly = ns * (Math.PI / 2 - 0.22) - p.look * 0.9 + spinTw * 0.8;
    if (p.air && Math.abs(this.spinArm) > 0.2) ly += -this.spinArm * 0.45;
    ly = lerp(ly, 0.25 * ns + Math.sin(p.time * 0.31) * 0.5, p.idle);
    const cy = yaw + lead * 1.2 + spinTw;
    ly = clamp(ly, cy - 1.15, cy + 1.15);
    this.headYaw += (ly - this.headYaw) * damp(10, dt);
    euler(j.headQ, th * 0.35, this.headYaw, 0.1 + deep * 0.12 + (g ? 0.35 * gb : 0) + fat * 0.1 + clamp(-p.flip * 0.1, -0.5, 0.45) * p.air, 0);
    this.headAt(j);

    // ---- arms
    const wob = (k: number) => Math.sin(p.time * (2.3 + k) + k * 4) * 0.018 * (1 + p.speed * 0.05);
    for (let h = 0; h < 2; h++) {
      const front = h === 0, s = front ? F : B, sx = s ? -1 : 1, d = front ? ns : -ns;
      const T = t4;
      // resting carriage: low, wide and quiet
      T.set(d * (0.47 - cr * 0.1 + e * 0.08), 0.12 - cr * 0.1 + (front ? 0.02 : 0.06) + e * 0.04, 0.2 + cr * 0.14 + (front ? 0.06 : -0.02));
      // carving: inside hand drops toward the snow, outside hand balances
      T.z += p.roll * (front ? 0.1 : 0.2);
      T.y -= Math.max(0, p.roll) * 0.14 + Math.max(0, -p.roll) * (front ? 0.2 : -0.1);
      if (p.brake) T.y += 0.1 * p.brake;
      if (p.rail) T.set(lerp(T.x, d * 0.66, p.rail), lerp(T.y, 0.36, p.rail), lerp(T.z, 0.12, p.rail));
      // air: wide when floating, wrapped when spinning
      const sp = Math.min(1, Math.abs(this.spinArm) * 1.2 + Math.abs(p.flip) * 0.08);
      if (p.air) { const a = p.air; T.set(lerp(T.x, d * lerp(0.6, 0.3, sp), a), lerp(T.y, lerp(0.34, 0.12, sp), a), lerp(T.z, lerp(0.08, 0.26, sp) - this.spinArm * d * 0.2, a)); }
      if (fat > 0.5 && p.idle) { const k = (fat - 0.5) * 2 * p.idle; T.set(lerp(T.x, d * 0.2, k), lerp(T.y, -0.24, k), lerp(T.z, 0.2, k)); }
      if (p.idle && fat <= 0.5) T.set(lerp(T.x, d * 0.3, p.idle), lerp(T.y, -0.06, p.idle), lerp(T.z, 0.12, p.idle));
      if (p.skate && !front) T.x += d * 0.1;
      if (p.wave && front) T.set(d * 0.35 + Math.sin(p.time * 9) * 0.1, 0.95, 0.1);
      T.x += wob(h) + sw.x * 1.6; T.y += wob(h + 2) + sw.y * -1.3; T.z += wob(h + 1) + sw.z * 1.4;
      T.applyAxisAngle(X, th * 0.75).add(j.pelvis);
      if (g) {
        const k = gb;
        if ((g.hand === 0) === front || (g === GRABS[2][1])) {
          const gx = g === GRABS[2][1] && !front ? g.x - 0.12 : g.x;
          t3.set(ns * gx, g.y + 0.03, g.z).applyMatrix4(this.board);
          T.lerp(t3, k);
        } else {
          // the free arm is the style
          t3.set(d * (0.55 + 0.1 * tw), 0.42 + 0.35 * tw, -0.12 - 0.12 * tw).add(j.pelvis);
          T.lerp(t3, k);
        }
      }
      const w = this.hands[s].step(T, g && gb > 0.5 ? 8 : 4.2, 0.55, dt);
      j.wrist[s].copy(w);
      // solve against the wrist, a little short of the grab point
      j.armPole[s].set(d * 0.55, -0.35 + (p.air ? -0.1 : 0), -0.75).applyQuaternion(j.chestQ);
      if (g && gb > 0.3) j.armPole[s].set(d * 0.8, 0.1, -0.4).applyQuaternion(j.chestQ);
      ik(j.shoulder[s], j.wrist[s], RIG.uarm, RIG.farm, j.armPole[s], j.elbow[s]);
      j.handDir[s].subVectors(j.wrist[s], j.elbow[s]).normalize();
      if (g && gb > 0.5) { t3.set(ns * g.x, g.y - 0.05, g.z * 0.6).applyMatrix4(this.board).sub(j.wrist[s]).normalize(); if ((g.hand === 0) === front) j.handDir[s].lerp(t3, 0.6).normalize(); }
      else j.handDir[s].y -= 0.25;
      void sx;
    }

    // ---- legs
    for (let s = 0; s < 2; s++) {
      const k = s ? -1 : 1, front = s === F;
      const a = j.ankle[s].set(R.ankle[0] * k, R.ankle[1] + HPB, R.ankle[2]);
      j.footQ[s].copy(this.boardQ);
      if (p.skate && !front) {
        // back foot out, pushing
        const ph = p.time * 7, push = Math.sin(ph);
        a.set(-ns * (0.12 + 0.2 * push) , R.ankle[1] + Math.max(0, Math.cos(ph)) * 0.08, 0.17);
        a.lerp(t3.set(R.ankle[0] * k, R.ankle[1] + HPB, R.ankle[2]), 1 - p.skate);
        j.footQ[s].slerp(q1.setFromAxisAngle(Y, 0.9 * ns), p.skate);
      } else a.applyMatrix4(this.board);
      j.legPole[s].set(k * lerp(0.42, 0.62, deep) + ns * 0.12, 0.1, 0.8).applyQuaternion(q2.setFromAxisAngle(X, th * 0.7 + (g ? g.br * tw * 0.4 : 0)));
      const want = t3.copy(a);
      ik(j.hip[s], a, RIG.thigh, RIG.shin, j.legPole[s], j.knee[s]);
      // feet never leave the bindings: if the leg is too short, pull the hips instead
      if (want.distanceToSquared(a) > 1e-6 && !(p.skate && !front)) { t4.subVectors(want, a); this.shift(j, t4); a.copy(want); ik(j.hip[s], a, RIG.thigh, RIG.shin, j.legPole[s], j.knee[s]); }
    }
    if (p.seat > 0) this.sit(p, dt);

    // ---- deck flex: carve bend, pop load, presses, landings
    const load = clamp((-p.ay) * 0.006, -0.02, 0.09);
    const bend = (1 - p.air) * (e * 0.05 + cr * 0.012) + load;
    this.flexN += (bend + p.press * Math.max(0, p.weight || 1) * 0.02 + p.air * -0.008 - this.flexN) * damp(26, dt);
    this.flexT += (bend + p.press * Math.max(0, -p.weight) * 0.02 + p.air * -0.008 - this.flexT) * damp(26, dt);
    skinMatrices(j, this.bones);
  }

  private shift(j: Joints, d: Vector3) {
    for (const v of [j.pelvis, j.spine, j.chest, j.head, j.shoulder[0], j.shoulder[1], j.elbow[0], j.elbow[1], j.wrist[0], j.wrist[1], j.hip[0], j.hip[1]]) v.add(d);
  }
  private trunk(j: Joints) {
    j.spine.copy(j.pelvis).add(t1.set(0, R.spine[1] - R.pelvis[1], 0).applyQuaternion(j.pelvisQ));
    j.chest.copy(j.spine).add(t1.set(0, R.chest[1] - R.spine[1], 0).applyQuaternion(j.spineQ));
    for (let s = 0; s < 2; s++) {
      const k = s ? -1 : 1;
      j.shoulder[s].set(R.shoulder[0] * k, R.shoulder[1] - R.chest[1], R.shoulder[2]).applyQuaternion(j.chestQ).add(j.chest);
      j.hip[s].set(R.hip[0] * k, R.hip[1] - R.pelvis[1], R.hip[2]).applyQuaternion(j.pelvisQ).add(j.pelvis);
    }
  }
  private headAt(j: Joints) {
    j.head.copy(j.chest).add(t1.set(0, R.neck[1] - R.chest[1], R.neck[2]).applyQuaternion(j.chestQ)).add(t1.set(0, R.head[1] - R.neck[1], R.head[2] - R.neck[2]).applyQuaternion(q1.copy(j.chestQ).slerp(j.headQ, 0.5)));
  }

  /** Chairlift: origin is the seat pan, +z faces travel, the board hangs. */
  private sit(p: PoseIn, dt: number) {
    const j = this.j, ns = p.ns, sw = Math.sin(p.time * 1.4) * 0.05;
    j.pelvis.set(0, 0.11, 0.06);
    const look = Math.sin(p.time * 0.23) * 0.9 * (p.look ? 0 : 1) - p.look;
    euler(j.pelvisQ, 0, 0, -0.06, 0);
    euler(j.spineQ, 0, look * 0.1, 0.02, 0);
    euler(j.chestQ, 0, look * 0.22, 0.1 + Math.sin(this.breathe) * 0.01, 0);
    this.trunk(j);
    this.headYaw += (look - this.headYaw) * damp(3, dt);
    euler(j.headQ, 0, clamp(this.headYaw, -1.2, 1.2), 0.18, 0);
    this.headAt(j);
    // board hangs off the front foot, turned along the travel direction
    this.boardQ.setFromAxisAngle(Y, -ns * 1.05 + sw).multiply(q1.setFromAxisAngle(Z, ns * -0.1 + sw * 0.6)).multiply(q2.setFromAxisAngle(X, 0.1));
    const F = ns > 0 ? 0 : 1;
    for (let s = 0; s < 2; s++) {
      const k = s ? -1 : 1, front = s === F;
      j.legPole[s].set(k * 0.15, 0.3, 1);
      const a = j.ankle[s];
      if (front) {
        a.set(k * 0.12, -0.36, 0.5 + sw * 0.4);
        j.footQ[s].copy(this.boardQ);
        t3.set(R.ankle[0] * k, R.ankle[1] + HPB, R.ankle[2]).applyQuaternion(this.boardQ);
        this.boardP.copy(a).sub(t3);
      } else {
        a.set(k * 0.14, -0.33, 0.42 - sw * 0.5);
        euler(j.footQ[s], 0, 0, 0.15, 0);
      }
      ik(j.hip[s], a, RIG.thigh, RIG.shin, j.legPole[s], j.knee[s]);
      const w = j.wrist[s].set(k * 0.17, 0.2, 0.42 + Math.sin(p.time * 0.7 + s) * 0.01);
      j.armPole[s].set(k * 0.8, -0.5, -0.4);
      ik(j.shoulder[s], w, RIG.uarm, RIG.farm, j.armPole[s], j.elbow[s]);
      j.handDir[s].set(-k * 0.3, -0.35, 0.8).normalize();
    }
    this.board.compose(this.boardP, this.boardQ, t4.set(1, 1, 1));
    this.flexN = this.flexT = -0.01;
  }

  /** Skis: +z is forward, both feet parallel, poles in hand. */
  skis = [new Matrix4(), new Matrix4()];
  poles = [new Matrix4(), new Matrix4()];
  private solveSki(p: PoseIn, dt: number) {
    const j = this.j, cr = clamp01(p.crouch);
    this.breathe += dt * 2;
    // roll > 0 leans toward +x here
    const th = p.incl, wedge = p.brake;
    const hp = clamp(p.leg * 0.93 - 0.06, 0.45, 0.88) + Math.sin(p.time * 5 + th) * 0.01;
    const pel = this.hipS.step(t4.set(Math.sin(th) * hp, Math.cos(th) * hp, -0.1 - (0.88 - hp) * 0.45), 7, 0.8, dt);
    j.pelvis.copy(pel);
    const lean = (q: Quaternion, a: number, y: number, x: number) => q.setFromAxisAngle(Z, -a).multiply(q1.setFromAxisAngle(Y, y)).multiply(q2.setFromAxisAngle(X, x));
    const pit = 0.38 + cr * 0.6 + (0.88 - hp) * 0.8;
    lean(j.pelvisQ, th * 0.8, -th * 0.15, pit * 0.4);
    lean(j.spineQ, th * 0.55, -th * 0.25, pit * 0.8);
    lean(j.chestQ, th * 0.3, -th * 0.35, pit);
    this.trunk(j);
    lean(j.headQ, th * 0.15, th * 0.4 + p.look, 0.12);
    this.headAt(j);
    const pl = Math.sin(p.time * 2.4);
    for (let s = 0; s < 2; s++) {
      const k = s ? -1 : 1;
      const lead = -k * Math.sign(th || 1) * Math.min(1, Math.abs(th) * 2) * 0.07;
      q3.setFromAxisAngle(Y, -k * wedge * 0.32).multiply(q1.setFromAxisAngle(Z, -p.roll + k * wedge * 0.2));
      this.skis[s].makeRotationFromQuaternion(q3).setPosition(k * (0.13 + wedge * 0.2), Math.abs(Math.sin(p.roll)) * 0.03, -lead);
      j.footQ[s].copy(q3).multiply(q1.setFromAxisAngle(Y, -k * 0.2));
      j.ankle[s].set(0, R.ankle[1] + HPB, -0.02).applyMatrix4(this.skis[s]);
      j.legPole[s].set(k * 0.12 + Math.sin(th) * 0.5, 0.1, 1);
      ik(j.hip[s], j.ankle[s], RIG.thigh, RIG.shin, j.legPole[s], j.knee[s]);
      const T = t4.set(k * (0.36 - cr * 0.16), 0.2 + cr * 0.12 + (s ? pl : -pl) * 0.05, 0.42 + (s ? pl : -pl) * 0.08).add(j.pelvis);
      const w = this.hands[s].step(T, 4, 0.6, dt);
      j.wrist[s].copy(w);
      j.armPole[s].set(k * 0.7, -0.5, -0.5);
      ik(j.shoulder[s], j.wrist[s], RIG.uarm, RIG.farm, j.armPole[s], j.elbow[s]);
      j.handDir[s].subVectors(j.wrist[s], j.elbow[s]).normalize();
      q3.setFromAxisAngle(X, 0.55 + cr * 0.7 + (s ? pl : -pl) * 0.18).multiply(q1.setFromAxisAngle(Z, k * 0.12));
      this.poles[s].makeRotationFromQuaternion(q3).setPosition(t1.copy(j.wrist[s]).addScaledVector(j.handDir[s], 0.07));
    }
    skinMatrices(j, this.bones);
  }
}
void smooth; void v3;
