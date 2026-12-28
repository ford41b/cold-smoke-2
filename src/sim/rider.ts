// Board physics. The rider is a mass on springy legs above a board that knows
// about its edges. Everything is SI and runs at a fixed 120 Hz.
import type { World, Tree } from '../world/world.ts';
import { TREE_CELL } from '../world/world.ts';
import type { Rail } from '../world/features.ts';
import { newSurface, type SnowState, type Surface } from '../world/snow.ts';
import { clamp, clamp01, damp, lerp, smooth, wrapPi, DEG } from '../core/math.ts';
import { BASE_PARAMS, type Assist, type RiderInput, type RiderParams } from './params.ts';
import { WORLD } from '../world/layout.ts';
import { newHold, type TapeField } from './tape.ts';

export const DT = 1 / 120;
const G = 9.81;
const L_STAND = 0.98;
const L_CROUCH = 0.56;
const L_MAX = 1.12;
const L_AIR = 0.78;

export type Mode = 'snow' | 'air' | 'rail' | 'bail' | 'held';
export type LandGrade = 'perfect' | 'clean' | 'sketchy';
export type BailCause = 'edge' | 'tree' | 'landing' | 'rotation' | 'rail' | 'rock' | 'nosedive' | 'object' | 'slide';

export interface LandInfo {
  grade: LandGrade;
  yawErr: number;
  tiltErr: number;
  vn: number;
  airTime: number;
  height: number;
  dist: number;
  spin: number;
  flip: number;
  switchLanding: boolean;
}

export interface RiderEvents {
  onPop?(v: number, perfect: boolean): void;
  onTakeoff?(): void;
  onLand?(i: LandInfo): void;
  onBail?(cause: BailCause, speed: number): void;
  onRail?(r: Rail): void;
  onRailEnd?(r: Rail, time: number, clean: boolean): void;
  onBrush?(t: Tree): void;
  onNearMiss?(d: number, speed: number): void;
  onEdgeCatch?(saved: boolean): void;
  onWall?(speed: number): void;
  /** cliff tape: leaned on, or gone through at this speed */
  onTape?(snapped: boolean, speed: number): void;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Extra solid things: lift towers, buildings, rocks. Return penetration push or null. */
export interface Obstacles {
  hit(x: number, y: number, z: number, r: number): { nx: number; nz: number; depth: number; soft?: boolean } | null;
}

const tmpTree: Tree = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 };

export class RiderSim {
  world: World;
  snow: SnowState;
  p: RiderParams = { ...BASE_PARAMS };
  assist: Assist = 'light';
  ev: RiderEvents = {};
  obstacles: Obstacles | null = null;
  tape: TapeField | null = null;
  tapeHold = newHold();

  mode: Mode = 'snow';
  /** board contact point */
  pos: Vec3 = { x: 0, y: 0, z: 0 };
  /** centre-of-mass velocity */
  vel: Vec3 = { x: 0, y: 0, z: 0 };
  /** smoothed surface normal under the board */
  n: Vec3 = { x: 0, y: 1, z: 0 };
  /** heading: 0 = north, clockwise */
  yaw = 0;
  yawRate = 0;
  /** signed edge angle, + = right edge */
  edge = 0;
  edgeVel = 0;
  /** leg length and its speed (com height above board) */
  leg = L_STAND;
  legVel = 0;
  crouch = 0;
  /** energy stored in legs and board 0..1 */
  load = 0;
  weight = 0;
  switchStance = false;
  /** true when the front foot is the right one (goofy). Set by the profile. */
  goofy = false;

  surf: Surface = newSurface();
  sink = 0;
  slip = 0;
  speed = 0;
  /** felt acceleration normal to the snow, m/s^2 */
  gn = G;
  /** total g felt through the legs, including the turn */
  gForce = 1;
  /** 0..1 how hard the edge is carving (no slip, real edge angle) */
  carve = 0;
  /** 0..1 how much the board is scraping sideways */
  skid = 0;
  chatter = 0;
  fatigue = 0;
  braking = 0;
  pressing = 0;
  butterSpin = 0;
  butterVel = 0;

  // air
  airTime = 0;
  spin = 0;
  spinL = 0;
  flip = 0;
  flipL = 0;
  /** flip axis is fixed at takeoff */
  flipYaw = 0;
  airUp: Vec3 = { x: 0, y: 1, z: 0 };
  grab = 0;
  grabTime = 0;
  grabBlend = 0;
  takeoff: Vec3 = { x: 0, y: 0, z: 0 };
  peak = 0;
  flicks = 0;
  landT = 0;
  landN: Vec3 = { x: 0, y: 1, z: 0 };
  landPos: Vec3 = { x: 0, y: 0, z: 0 };
  heightAbove = 0;
  popped = false;
  private takeoffYaw = 0;
  private popGrace = 0;

  // rail
  rail: Rail | null = null;
  railS = 0;
  railV = 0;
  railYaw = 0;
  railYawT = 0;
  balance = 0;
  balanceV = 0;
  railTime = 0;
  private railCool = 0;

  private lastSide = 1;
  private catchT = 0;
  private catchWarned = 0;
  private diveT = 0;
  private rockT = 0;
  private predictTick = 0;
  private trees = new Set<number>();
  private rng = 0.5;
  time = 0;
  bailT = 0;
  invuln = 0;
  skate = 0;
  /** came to a stop on purpose */
  rest = false;

  constructor(world: World, snow: SnowState) {
    this.world = world;
    this.snow = snow;
  }

  place(x: number, z: number, yaw: number, speed = 0) {
    this.rest = false;
    this.pos.x = x;
    this.pos.z = z;
    this.pos.y = this.world.heightAt(x, z);
    this.world.normalAt(x, z, 0.5, this.n);
    this.yaw = yaw;
    this.yawRate = 0;
    const f = this.fwd();
    this.vel = { x: f.x * speed, y: f.y * speed, z: f.z * speed };
    this.mode = 'snow';
    this.edge = this.edgeVel = 0;
    this.leg = L_STAND;
    this.legVel = 0;
    this.load = this.crouch = 0;
    this.airTime = this.spin = this.spinL = this.flip = this.flipL = 0;
    this.grab = 0;
    this.grabTime = 0;
    this.rail = null;
    this.sink = 0;
    this.catchT = 0;
    this.slip = this.skid = this.carve = 0;
    this.bailT = 0;
    this.invuln = 1.2;
    this.butterSpin = this.butterVel = 0;
    this.speed = speed;
    this.trees.clear();
    this.tapeHold.p = -1;
  }

  /** unit board heading projected on the snow */
  fwd(): Vec3 {
    const sx = Math.sin(this.yaw), sz = -Math.cos(this.yaw), n = this.n;
    const d = sx * n.x + sz * n.z;
    let x = sx - n.x * d, y = -n.y * d, z = sz - n.z * d;
    const l = 1 / Math.sqrt(x * x + y * y + z * z);
    return { x: x * l, y: y * l, z: z * l };
  }
  right(f = this.fwd()): Vec3 {
    const n = this.n;
    return { x: f.y * n.z - f.z * n.y, y: f.z * n.x - f.x * n.z, z: f.x * n.y - f.y * n.x };
  }
  /** direction of travel as a compass yaw */
  velYaw(): number {
    return Math.atan2(this.vel.x, -this.vel.z);
  }

  private rand(): number {
    this.rng = (this.rng * 16807.13 + 0.117) % 1;
    return this.rng;
  }

  step(inp: RiderInput, dt = DT) {
    this.time += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.railCool = Math.max(0, this.railCool - dt);
    if (this.mode === 'held') return;
    if (this.mode === 'bail') {
      this.bailT += dt;
      return;
    }
    if (this.mode === 'snow') this.snowStep(inp, dt);
    else if (this.mode === 'air') this.airStep(inp, dt);
    else if (this.mode === 'rail') this.railStep(inp, dt);
    this.speed = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    if ((this.mode as Mode) !== 'bail') this.collide();
    if (this.tape && ((this.mode as Mode) === 'snow' || (this.mode as Mode) === 'air')) {
      const k = this.tape.touch(this.tapeHold, this.pos.x, this.pos.z, this.mode === 'air' ? this.heightAbove : 0, this.vel, dt);
      if (k) this.ev.onTape?.(k === 'snap', this.speed);
    }
    this.border();
  }

  // ------------------------------------------------------------------ snow
  private snowStep(inp: RiderInput, dt: number) {
    const P = this.p, w = this.world, pos = this.pos, vel = this.vel;
    this.snow.surfaceAt(w, pos.x, pos.z, this.surf);
    const S = this.surf;

    // --- board footprint -> normal. The deck bridges small bumps.
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const fx = sy, fz = -cy, rx = cy, rz = sy;
    const eF = 0.55, eR = 0.32;
    const hc = w.heightAt(pos.x, pos.z);
    const hn = w.heightAt(pos.x + fx * eF, pos.z + fz * eF);
    const ht = w.heightAt(pos.x - fx * eF, pos.z - fz * eF);
    const hr = w.heightAt(pos.x + rx * eR, pos.z + rz * eR);
    const hl = w.heightAt(pos.x - rx * eR, pos.z - rz * eR);
    const df = (hn - ht) / (2 * eF), dr = (hr - hl) / (2 * eR);
    let nx = -(df * fx + dr * rx), nz = -(df * fz + dr * rz), ny = 1;
    let il = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    nx *= il; ny *= il; nz *= il;
    const kn = damp(38, dt);
    const n = this.n;
    n.x += (nx - n.x) * kn; n.y += (ny - n.y) * kn; n.z += (nz - n.z) * kn;
    il = 1 / Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z);
    n.x *= il; n.y *= il; n.z *= il;
    const ground = Math.max(hc, (hn + ht) * 0.5 - 0.03);

    // --- legs. com = pos + n * leg; the surface pushes back through the legs.
    const cr = clamp01(inp.crouch);
    this.crouch += (cr - this.crouch) * damp(cr > this.crouch ? 11 : 9, dt);
    this.load += ((cr > 0.15 ? cr : 0) - this.load) * damp(cr > this.load ? 4.2 : 7, dt);
    const fat = this.fatigue;
    const L0 = lerp(L_STAND, L_CROUCH, this.crouch) - Math.min(0.12, Math.abs(this.edge) * 0.1);
    const vn = vel.x * n.x + vel.y * n.y + vel.z * n.z;
    const gN = G * n.y;
    // soft through the middle of the stroke so bumps are absorbed, firm near the bottom
    const k = 125, c = 17;
    let an = gN + k * (L0 - this.leg) - c * vn + 1500 * Math.max(0, 0.52 - this.leg) ** 2 * (vn < 0 ? 1 : 0.35);
    // deep snow is a second, softer spring under the board
    an = clamp(an, 0, 95);
    this.gn += (an - this.gn) * damp(30, dt);
    const N = Math.max(0, an);

    // --- frame
    const f = this.fwd();
    const r = this.right(f);
    let vf = vel.x * f.x + vel.y * f.y + vel.z * f.z;
    let vs = vel.x * r.x + vel.y * r.y + vel.z * r.z;
    if (vf < -0.8 && Math.abs(vf) > Math.abs(vs)) {
      // rolling backwards: same board, other foot leads
      this.yaw = wrapPi(this.yaw + Math.PI);
      this.switchStance = !this.switchStance;
      this.edge = -this.edge;
      this.edgeVel = -this.edgeVel;
      f.x = -f.x; f.y = -f.y; f.z = -f.z;
      r.x = -r.x; r.y = -r.y; r.z = -r.z;
      vf = -vf; vs = -vs;
    }
    const v = Math.hypot(vf, vs);
    const slipAng = v > 0.6 ? Math.atan2(vs, Math.max(0.01, Math.abs(vf))) : 0; // + = sliding right
    this.slip = slipAng;

    // --- input shaping
    this.weight += (clamp(inp.weight, -1, 1) - this.weight) * damp(9, dt);
    const x = clamp(inp.lean, -1, 1);
    const sx = x;
    // a held turn comes round to a traverse and stays there on its edge, instead of circling back up the hill
    const fall = Math.hypot(n.x, n.z);
    let hold90 = 1;
    if (--this.hillT <= 0) {
      this.hillT = 10;
      w.normalAt(pos.x, pos.z, 5, this.hill);
      this.inPipe = w.featuresAt(pos.x, pos.z).some((q) => q.kind === 'pipe');
    }
    const H = this.hill;
    if (this.assist !== 'off' && !this.inPipe && Math.hypot(H.x, H.z) > 0.08) {
      const off = wrapPi(this.yaw - Math.atan2(H.x, -H.z)) * Math.sign(sx), full = this.assist === 'full';
      if (off < 2.9) hold90 = 1 - smooth(full ? 1.05 : 1.25, full ? 1.5 : 1.75, off);
    }
    if (Math.abs(x) > 0.25) this.lastSide = Math.sign(x);

    // --- edge angle
    const maxE = P.maxEdge * lerp(0.42, 1, smooth(1.5, 9, v)) * (1 - 0.1 * S.slush);
    let eT = sx * maxE;
    // sliding across the wrong edge is how you catch it
    const leading = vs * eT > 0 && Math.abs(vs) > 1.6;
    if (leading && this.assist !== 'off') {
      const lim = this.assist === 'full' ? 0.02 : 0.05;
      eT = clamp(eT, -lim, lim);
    }
    const brakeIn = smooth(0.62, 0.95, -this.weight);
    const w0 = P.edgeRate * (1 - 0.18 * fat) * (S.powder > 0.12 ? 0.82 : 1) * Math.PI * 2;
    this.edgeVel += (w0 * w0 * (eT - this.edge) - 2 * 0.95 * w0 * this.edgeVel) * dt;
    this.edge += this.edgeVel * dt;
    const e = Math.abs(this.edge), es = Math.sign(this.edge) || 1;

    // --- yaw: sidecut + balance limited carve, foot steering when slow, tail slide to brake
    const engage = smooth(0.02, 0.24, e);
    const kSide = (engage * (Math.sin(e) * 1.25 + 0.16) * (1 + 0.14 * clamp(this.weight, -0.5, 1))) / P.sidecut;
    const kBal = (Math.max(4, N) * Math.tan(Math.min(e, 1.2)) * 1.7) / Math.max(4, v * v);
    const kap = kSide <= 1e-5 ? 0 : 1 / Math.cbrt(1 / kSide ** 3 + 1 / Math.max(1e-6, kBal) ** 3);
    const pivot = sx * lerp(2.5, 0.12, smooth(1.5, 11, v)) * smooth(0.1, 1.2, v + 0.35);
    // --- lateral hold
    const gx = G * n.y * n.x, gy = -G + G * n.y * n.y, gz = G * n.y * n.z; // gravity in the snow plane
    const gLat = gx * r.x + gy * r.y + gz * r.z;
    const gLon = gx * f.x + gy * f.y + gz * f.z;
    const flat = 0.07 + 0.1 * S.powder * 2;
    const hold = (flat + (0.12 + 2.55 * Math.pow(Math.sin(e), 0.92)) * S.grip * P.grip * smooth(0.02, 0.14, e)) * (1 + 0.12 * this.crouch);
    const kin = flat + S.skid * (0.55 + 0.6 * Math.sin(Math.max(e, 0.2))) * smooth(0.02, 0.2, e), avs = Math.abs(vs);
    // grip fades once the edge starts to slide
    const left = Math.max(0, hold - kin) * Math.exp(-avs / 1.7);
    // a rider feels for the grip and turns as hard as the snow will take. With no help you can overcook it
    const ask = kap * Math.max(0, vf), spare = (this.assist === 'off' ? 1.12 * hold : 0.8 * (kin + left)) * Math.min(N, this.gn) + gLat * es;
    let om = es * Math.min(ask, Math.max(ask * 0.2, spare / Math.max(1, vf))) + pivot;
    om *= hold90;
    // crawling across the hill with the thumb still over: let the nose drop so there is always a way to get going
    om -= Math.sign(sx) * Math.min(1, Math.abs(sx) * 2) * 2.4 * (1 - hold90) * smooth(4.5, 1.5, v);
    // flat base wants to run with the snow
    om += slipAng * 3.2 * (1 - engage) * smooth(1, 6, v) * (1 - brakeIn);
    // washing out: let the board drift back toward the line instead of spinning broadside
    om += slipAng * 3.4 * smooth(0.22, 0.75, Math.abs(slipAng)) * (1 - brakeIn) * smooth(3, 7, v);
    // press on the tail and shove it round
    let brake = 0;
    if (brakeIn > 0 && v > 1) {
      // once the board is broadside the edge it slides on is spoken for: a thumb crossing the middle must not swap it
      const broad = Math.abs(slipAng) > 0.3 && v > 3.5;
      const side = broad ? -Math.sign(slipAng) : Math.abs(x) > 0.2 ? Math.sign(x) : this.lastSide;
      // asking for the other side swings the board back through straight first, then onto the new edge
      const swap = broad && Math.abs(x) > 0.3 && Math.sign(x) !== side;
      const tgt = swap ? 0 : -side * 74 * DEG * brakeIn;
      om += (slipAng - tgt) * (swap ? 8 : 5.5) * brakeIn;
      brake = brakeIn;
      if (Math.sign(this.edge) !== side || e < 0.35) this.edge += (side * 0.42 - this.edge) * damp(9, dt);
    }
    this.braking = brake;
    // butter: spin on a pressed nose or tail
    if (this.butterVel !== 0 || (Math.abs(inp.flickX) > 0 && v > 1.5)) {
      if (inp.flickX && Math.abs(this.butterVel) < 3) this.butterVel = Math.sign(inp.flickX) * (4.1 + 1.5 * P.butter);
      const d = this.butterVel * dt;
      this.butterSpin += d;
      om = this.butterVel;
      const done = Math.abs(this.butterSpin);
      const goal = Math.PI * Math.max(1, Math.round(done / Math.PI + 0.32));
      if (done >= goal - 0.12 && !inp.flickX && !(Math.abs(inp.lean) > 0.6 && Math.sign(inp.lean) === Math.sign(this.butterVel))) this.butterVel = 0;
      this.edge *= 1 - damp(10, dt);
      this.pressing = 1;
    } else this.pressing *= 1 - damp(5, dt);
    // chatter: soft boards and ice at speed shake the heading
    const chat = clamp01((S.rough * smooth(6, 20, v) + smooth(21, 33, v) * 0.7) * (1.25 - P.damp));
    this.chatter += (chat - this.chatter) * damp(8, dt);
    om += (this.rand() - 0.5) * chat * 3.2 + (this.rand() - 0.5) * fat * fat * 0.8;
    this.yawRate += (om - this.yawRate) * damp(this.butterVel ? 22 : S.powder > 0.12 ? 10 : 15, dt);
    this.yaw = wrapPi(this.yaw + this.yawRate * dt);

    const mu = this.butterVel ? 0.06 : kin * (1 + 1.5 * brake) + left;
    const want = vf * this.yawRate * (this.butterVel ? 0 : 1) - gLat - vs * 22;
    const cap = mu * N;
    const aLat = clamp(want, -cap, cap);

    // --- along the board
    const spd = Math.max(0.001, v);
    const muG = S.mu * P.glide * (1 + 0.5 * Math.sin(e) * 0.4);
    const cda = lerp(P.cda, P.tuckCda, this.crouch) * (1 + 0.2 * e);
    const drag = (0.5 * 1.02 * cda * spd * spd) / P.mass;
    // powder: sink shrinks with speed (planing) and grows when you sit back or dive
    const plane = 1 / (1 + Math.pow((spd * P.float) / 5.2, 2));
    const back = smooth(0.35, 0.95, -this.weight) * (1 - brake * 0.4);
    const nose = smooth(0.35, 0.95, this.weight) * smooth(2, 6, spd);
    const sinkT = S.powder * clamp(0.12 + 0.9 * plane + 0.42 * back + 0.5 * nose - 0.1 * smooth(0.05, 0.35, -this.weight), 0.05, 1);
    this.sink += (sinkT - this.sink) * damp(7, dt);
    const pow = this.sink * (0.55 * spd + 0.9) + this.sink * this.sink * 9;
    const aLon = -(Math.sign(vf) || 0) * (muG * N + pow * 0.72 * (Math.abs(vf) / spd)) - drag * (vf / spd);
    // a hard carve costs speed: that is how you slow down without skidding
    const scrub = 0.13 * Math.max(0, Math.abs(aLat) - 5) * (this.braking ? 0 : 1);
    const aLatDrag = -drag * (vs / spd) - (vs / spd) * pow * 0.5;

    // --- integrate
    let at = gLon + aLon - scrub * smooth(2, 6, vf);
    // full assist checks speed before a kicker so the landing is where you land
    // light does the same, later and softer, and lets go if you lean on the nose
    if (v > 6 && (this.assist === 'full' || (this.assist === 'light' && inp.weight < 0.5))) at -= this.checkSpeed(v) * smooth(0, 3, vf);
    // skating on the flats
    this.skate = 0;
    // braked to a stop: stay put until the thumbs ask for something. Otherwise never strand anyone on a flat
    if (inp.weight < -0.5 && v < 1.6) this.rest = true;
    else if (v > 2.5 || inp.weight > 0.3 || Math.abs(inp.lean) > 0.3 && inp.weight > -0.4) this.rest = false;
    const push = (inp.weight > 0.35 || (!this.rest && inp.weight > -0.35)) && v < 3.6 && Math.abs(gLon) < 1.7 && Math.abs(vs) < 1;
    if (!push && Math.abs(vf) < 0.12 && Math.abs(gLon) < muG * G * 1.4) { at = 0; vf = 0; }
    if (push) {
      this.skate = 1;
      // wading out of deep snow takes a bigger shove
      at += (pow * 0.72 + muG * 6) * (1 - v / 3.8) + 2.3 * (1 - v / 3.8) * (0.55 + 0.45 * Math.sin(this.time * 7));
    }
    // working the terrain: extending through a hollow adds a little speed
    if (this.legVel > 0.4 && N > gN * 1.25 && v > 3) at += clamp(this.legVel, 0, 2.5) * (N / gN - 1.25) * 0.5;
    vf += at * dt;
    vs += (gLat + aLat + aLatDrag) * dt;
    if (Math.abs(vs) < 0.02 && Math.abs(gLat) < cap) vs = 0;
    // stopped on purpose: the edge stays dug in
    if (this.rest && v < 1.5 && fall < 0.55) { vf *= 0.92; vs *= 0.92; if (v < 0.3) { vf = 0; vs = 0; } }
    const vn1 = vn + (an - gN) * dt;
    vel.x = f.x * vf + r.x * vs + n.x * vn1;
    vel.y = f.y * vf + r.y * vs + n.y * vn1;
    vel.z = f.z * vf + r.z * vs + n.z * vn1;

    // --- move, then rebuild the leg length from the new ground
    const comY0 = pos.y + n.y * this.leg;
    const cx = pos.x + vel.x * dt, cz = pos.z + vel.z * dt;
    const h1 = w.heightAt(cx, cz);
    const comY = comY0 + vel.y * dt;
    const leg1 = (comY - h1) / Math.max(0.35, n.y);
    this.legVel = (leg1 - this.leg) / dt;
    this.leg = leg1;
    pos.x = cx; pos.z = cz; pos.y = h1;
    if (this.leg < 0.3) {
      // fully compressed: the surface takes over
      this.leg = 0.3;
      const q = vel.x * n.x + vel.y * n.y + vel.z * n.z;
      if (q < 0) { vel.x -= n.x * q; vel.y -= n.y * q; vel.z -= n.z * q; }
    }

    // --- readouts
    const loadG = Math.hypot(N, aLat) / G;
    this.gForce += (loadG - this.gForce) * damp(12, dt);
    const carveNow = clamp01(engage * smooth(3, 8, v) * (1 - smooth(0.12, 0.4, Math.abs(slipAng))) * smooth(0.12, 0.45, e) * Math.min(1.1, loadG));
    this.carve += (carveNow - this.carve) * damp(9, dt);
    const skidNow = clamp01(smooth(0.6, 5, avs) * (0.35 + engage));
    this.skid += (skidNow - this.skid) * damp(14, dt);
    this.fatigue = clamp01(fat + dt * ((Math.max(0, loadG - 1.15) * 0.03 + this.crouch * 0.009 + this.carve * 0.004) / P.stamina - (this.crouch < 0.2 && v < 9 ? 0.03 : 0.0065)));

    // --- mistakes
    if (this.invuln <= 0) {
      if (vs * this.edge > 0 && avs > 2.4 && e > 0.09 && !brake && !this.butterVel) {
        this.catchT += dt * (avs - 1.6) * (0.6 + 3 * e) * (this.assist === 'off' ? 1 : 0.4);
        if (this.catchT > 0.22) {
          if (this.assist === 'full') this.catchT = 0;
          else return this.bail('edge');
        } else if (this.catchT > 0.08 && this.time - this.catchWarned > 1) {
          this.catchWarned = this.time;
          this.ev.onEdgeCatch?.(true);
        }
      } else this.catchT = Math.max(0, this.catchT - dt * 1.5);
      if (S.powder > 0.22 && this.weight > 0.82 && v > 9 && this.assist !== 'full') {
        this.diveT += dt;
        if (this.diveT > (this.assist === 'off' ? 0.7 : 1.3)) return this.bail('nosedive');
      } else this.diveT = 0;
      if (S.rock > 0.75 && v > 7) {
        this.rockT += dt * (v / 9);
        if (this.rockT > (this.assist === 'full' ? 1.6 : 0.65)) return this.bail('rock');
      } else this.rockT = Math.max(0, this.rockT - dt);
    }

    // --- pop / leave the ground
    if (this.popGrace > 0) this.popGrace -= dt;
    if (inp.pop && this.leg < L_MAX && !this.butterVel) {
      const ahead = 0.12;
      const hx = w.heightAt(pos.x + vel.x * ahead, pos.z + vel.z * ahead);
      const by = pos.y + vel.y * ahead - 0.5 * G * ahead * ahead;
      const lip = by - hx > 0.16 && v > 4;
      const V = (1.7 + 3.0 * this.load) * P.pop * (1 - 0.22 * fat) * (lip ? 1.18 : 1) * (S.powder > 0.15 ? 0.86 : 1);
      const ux = n.x * 0.55, uy = n.y * 0.55 + 0.45, uz = n.z * 0.55;
      const ul = 1 / Math.hypot(ux, uy, uz);
      const q = Math.max(0, -(vel.x * n.x + vel.y * n.y + vel.z * n.z));
      vel.x += ux * ul * (V + q); vel.y += uy * ul * (V + q); vel.z += uz * ul * (V + q);
      this.popped = true;
      this.ev.onPop?.(V, lip);
      this.leave(inp);
      return;
    }
    if (this.leg > Math.max(L0 + 0.1, L_MAX - 0.02) && !this.absorb()) {
      this.popped = false;
      this.leave(inp);
    }
    this.tryRail();
  }

  /** the broad slope underfoot, ignoring bumps */
  private hill: Vec3 = { x: 0, y: 1, z: 0 };
  private hillT = 0;
  private inPipe = false;
  private checkT = 0;
  private checkA = 0;
  private checkSpeed(v: number): number {
    if (--this.checkT > 0) return this.checkA;
    this.checkT = 6;
    this.checkA = 0;
    const p = this.pos, f = this.fwd();
    for (const o of [12, 30]) for (const k of this.world.featuresAt(p.x + f.x * o, p.z + f.z * o)) {
      if (k.kind !== 'kicker' || !k.design) continue;
      const dx = p.x - k.x, dz = p.z - k.z, u = dx * k.fx + dz * k.fz, q = Math.abs(-dx * k.fz + dz * k.fx);
      const lim = k.design * (this.assist === 'full' ? 1.02 : 1.06);
      if (u > -46 && u < -1 && q < k.width && f.x * k.fx + f.z * k.fz > 0.7 && v > lim) this.checkA = Math.min(this.assist === 'full' ? 7.5 : 6, (v * v - lim * lim) / (2 * Math.max(2, -u - k.len * 0.4)));
    }
    return this.checkA;
  }

  /**
   * Knees soak up anything small. If the snow falls away less than the legs can
   * reach, the board follows it down and the rider keeps steering.
   */
  private absorb(): boolean {
    const w = this.world, p = this.pos, v = this.vel, n = this.n, base = w.heightAt(p.x, p.z);
    // things built to be jumped are there to be jumped
    for (const f of w.featuresAt(p.x, p.z)) if (f.kind !== 'roller' && f.kind !== 'pillow') return false;
    let gap = 0, t = 0.08;
    for (; t <= 0.56; t += 0.08) {
      const g = base + v.y * t - 0.5 * G * t * t - w.heightAt(p.x + v.x * t, p.z + v.z * t);
      gap = Math.max(gap, g);
      if (gap > 0.5) return false;
      if (g <= 0) break;
    }
    if (t > 0.56) return false;
    this.leg = L_MAX - 0.03;
    const q = v.x * n.x + v.y * n.y + v.z * n.z;
    if (q > 0) { v.x -= n.x * q; v.y -= n.y * q; v.z -= n.z * q; }
    return true;
  }

  private leave(inp: RiderInput) {
    this.mode = 'air';
    this.airTime = 0;
    this.spin = this.flip = 0;
    this.flicks = 0;
    this.butterVel = 0;
    this.butterSpin = 0;
    this.takeoffYaw = this.yaw;
    this.flipYaw = this.velYaw();
    // shoulders wound up on the way in become rotation
    const wind = this.popped ? clamp(inp.lean, -1, 1) * 1.7 * this.p.spin * (0.4 + this.load) : 0;
    this.spinL = wind + clamp(this.yawRate, -2.5, 2.5) * 0.35;
    this.flipL = 0;
    this.airUp = { ...this.n };
    this.takeoff = { ...this.pos };
    this.peak = this.pos.y;
    this.grab = 0;
    this.grabTime = 0;
    this.predictTick = 0;
    this.wall();
    // com becomes the reference in the air; keep pos as the board
    const com = { x: this.pos.x + this.n.x * this.leg, y: this.pos.y + this.n.y * this.leg, z: this.pos.z + this.n.z * this.leg };
    this.com = com;
    this.predict();
    this.ev.onTakeoff?.();
  }
  com: Vec3 = { x: 0, y: 0, z: 0 };
  /** which wall of a halfpipe this air left from: -1, 0, 1 */
  pipe = 0;
  /** heading the board has to match when it touches down */
  private lineYaw = 0;
  /** turn a straight air makes on its own between takeoff and landing */
  private natural = 0;

  /**
   * The top metre of a real halfpipe is vertical, which a height field cannot
   * hold. Leaving the lip turns the outward speed into height and drifts the
   * rider back over the transition.
   */
  private wall() {
    this.pipe = 0;
    const p = this.pos, v = this.vel;
    for (const f of this.world.featuresAt(p.x, p.z)) {
      if (f.kind !== 'pipe') continue;
      const dx = p.x - f.x, dz = p.z - f.z, u = dx * f.fx + dz * f.fz, q = -dx * f.fz + dz * f.fx, hw = f.width / 2;
      const out = (-v.x * f.fz + v.z * f.fx) * Math.sign(q);
      if (u < 4 || u > f.len - 6 || Math.abs(q) < hw - 2.8 || Math.abs(q) > hw + 2 || out < 0.6 || v.y < 0.4) continue;
      const vy = Math.min(13, Math.sqrt(v.y * v.y + out * out * 0.8)), T = (2 * vy) / G + 0.15, want = (hw - 1.5 - Math.abs(q)) / T, k = (want - out) * Math.sign(q);
      v.x += -f.fz * k; v.z += f.fx * k; v.y = vy;
      this.pipe = Math.sign(q);
      return;
    }
  }

  // ------------------------------------------------------------------ air
  private predict() {
    const w = this.world;
    let { x, y, z } = this.com;
    let vx = this.vel.x, vy = this.vel.y, vz = this.vel.z;
    const h = 0.05;
    let t = 0;
    for (; t < 6; t += h) {
      vy -= G * h;
      x += vx * h; y += vy * h; z += vz * h;
      if (y - L_AIR * 0.9 <= w.heightAt(x, z)) break;
    }
    this.landT = t;
    this.landPos = { x, y: w.heightAt(x, z), z };
    w.normalAt(x, z, 0.9, this.landN);
    this.lineYaw = this.along(vx, vy, vz, this.landN);
    if (this.airTime < 0.02) this.natural = this.pipe ? wrapPi(this.lineYaw - this.yaw) : 0;
  }

  /** heading along the snow once the surface has taken the fall out of a velocity */
  private along(vx: number, vy: number, vz: number, n: Vec3): number {
    const d = vx * n.x + vy * n.y + vz * n.z, x = vx - n.x * d, z = vz - n.z * d;
    return Math.hypot(x, z) > 0.8 ? Math.atan2(x, -z) : this.velYaw();
  }

  private airStep(inp: RiderInput, dt: number) {
    const P = this.p, w = this.world, vel = this.vel, com = this.com;
    this.airTime += dt;
    // flicks throw the body
    if (inp.flickX || inp.flickY) {
      const fx = clamp(inp.flickX, -1, 1), fy = clamp(inp.flickY, -1, 1);
      const m = this.flicks === 0 ? 1 : this.flicks === 1 ? 0.78 : this.flicks < 5 ? 0.42 : 0;
      if (Math.abs(fx) > 0.35) this.spinL += Math.sign(fx) * 3.35 * m * P.spin;
      if (Math.abs(fy) > 0.35) {
        if (Math.abs(this.flipL) < 0.1) this.flipYaw = Math.abs(fx) > 0.35 ? this.velYaw() + Math.sign(fx) * 0.35 : this.velYaw();
        this.flipL += Math.sign(fy) * 4.7 * m * P.flip;
      }
      this.spinL = clamp(this.spinL, -11, 11);
      this.flipL = clamp(this.flipL, -10.5, 10.5);
      this.flicks++;
    }
    const cr = clamp01(inp.crouch);
    this.crouch += (Math.max(cr, inp.grab ? 0.85 : 0.25) - this.crouch) * damp(9, dt);
    this.load *= 1 - damp(6, dt);
    const I = lerp(1.12, 0.8, this.crouch);
    if (--this.predictTick <= 0) { this.predictTick = 5; this.predict(); }
    else this.landT = Math.max(0, this.landT - dt);

    let wS = this.spinL / I, wF = this.flipL / I;
    if (this.flicks === 0 && (this.pipe !== 0 || (Math.abs(this.spinL) < 1.2 && Math.abs(this.spin) < 1.6)) && this.airTime > 0.08) {
      // nobody asked for a spin: a rider points the board back down the line
      const rel = wrapPi(this.yaw - this.lineYaw);
      // in the pipe the same foot keeps the lead, so the board comes all the way round
      const e = this.pipe ? rel : wrapPi(rel - Math.round(rel / Math.PI) * Math.PI);
      wS = this.pipe ? -clamp(e / Math.max(0.12, this.landT * 0.8), -6, 6) : wS * 0.3 - clamp(e * 7, -4.2, 4.2) * (this.assist === 'off' ? 0.6 : 1);
    }
    // spot the landing: bend the last part of the rotation toward a clean angle
    const T = this.landT;
    if (this.assist !== 'off' && T > 0.03 && this.airTime > 0.12 && !(this.pipe && this.flicks === 0)) {
      const full = this.assist === 'full';
      const hor = full ? 1.3 : 0.7;
      if (T < hor) {
        const rel = wrapPi(this.yaw - this.lineYaw);
        const end = rel + wS * T;
        const tgt = Math.round(end / Math.PI) * Math.PI;
        const err = tgt - end;
        const win = (full ? 88 : 48) * DEG;
        if (Math.abs(err) < win && (Math.abs(wS) > 0.3 || full || Math.abs(err) < 0.6)) {
          const need = (tgt - rel) / T;
          const lim = Math.max(Math.abs(wS) * (full ? 0.9 : 0.4), full ? 2.6 : 1.1);
          wS = clamp(need, wS - lim, wS + lim);
        }
        if (Math.abs(this.flipL) > 0.2) {
          const fe = this.flip + wF * T, ft = Math.round(fe / (2 * Math.PI)) * 2 * Math.PI, er = ft - fe;
          if (Math.abs(er) < (full ? 150 : 80) * DEG && ft !== 0) {
            const need = (ft - this.flip) / T;
            const lim = Math.abs(wF) * (full ? 0.95 : 0.5);
            wF = clamp(need, wF - lim, wF + lim);
          }
        }
      }
    } else if (this.assist === 'off' || T <= 0.03) {
      // trim with the stick
    }
    // small body english on the stick
    wS += clamp(inp.lean, -1, 1) * 0.55;
    this.spin += wS * dt;
    this.yaw = wrapPi(this.yaw + wS * dt);
    this.yawRate = wS;
    this.flip += wF * dt;
    this.edge += (clamp(inp.lean, -1, 1) * 0.28 - this.edge) * damp(5, dt);
    this.edgeVel = 0;

    // grabs
    if (inp.grab && this.airTime > 0.1) {
      if (this.grab !== inp.grab) { this.grab = inp.grab; this.grabTime = 0; }
      this.grabTime += dt;
      this.grabBlend += (1 - this.grabBlend) * damp(12, dt);
    } else {
      this.grabBlend *= 1 - damp(10, dt);
      if (this.grabBlend < 0.05) this.grab = 0;
    }

    // ballistic flight
    const sp = Math.hypot(vel.x, vel.y, vel.z);
    const d = (0.5 * 1.02 * 0.36 * sp) / P.mass;
    vel.x -= vel.x * d * dt; vel.y -= (vel.y * d + G) * dt; vel.z -= vel.z * d * dt;
    com.x += vel.x * dt; com.y += vel.y * dt; com.z += vel.z * dt;
    // legs reach for the snow as it arrives
    const reach = lerp(L_AIR, 0.62, this.crouch) + 0.14 * smooth(0.35, 0, T) * (inp.grab ? 0.3 : 1);
    this.leg += (reach - this.leg) * damp(10, dt);

    // attitude follows the landing slope unless you are upside down
    const tu = this.landN, k = damp(T < 0.6 ? 6 : 2.2, dt);
    this.airUp.x += (tu.x - this.airUp.x) * k; this.airUp.y += (tu.y - this.airUp.y) * k; this.airUp.z += (tu.z - this.airUp.z) * k;
    const ul = 1 / Math.hypot(this.airUp.x, this.airUp.y, this.airUp.z);
    this.airUp.x *= ul; this.airUp.y *= ul; this.airUp.z *= ul;
    this.n.x = this.airUp.x; this.n.y = this.airUp.y; this.n.z = this.airUp.z;

    this.pos.x = com.x - this.airUp.x * this.leg;
    this.pos.y = com.y - this.airUp.y * this.leg;
    this.pos.z = com.z - this.airUp.z * this.leg;
    this.peak = Math.max(this.peak, this.pos.y);
    this.carve *= 1 - damp(8, dt);
    this.skid *= 1 - damp(8, dt);
    this.fatigue = clamp01(this.fatigue - dt * 0.01);
    this.sink *= 1 - damp(8, dt);

    const h = w.heightAt(this.pos.x, this.pos.z);
    this.heightAbove = this.pos.y - h;
    this.tryRail();
    if ((this.mode as Mode) !== 'air') return;
    const hCom = w.heightAt(com.x, com.z);
    if ((this.airTime > 0.05 || vel.y < 0) && (this.pos.y <= h || com.y - hCom < 0.35)) this.land(h);
  }

  /** the last landing or null */
  lastLand: LandInfo | null = null;

  private land(h: number) {
    const w = this.world, vel = this.vel;
    const n: Vec3 = { x: 0, y: 1, z: 0 };
    w.normalAt(this.pos.x, this.pos.z, 0.55, n);
    this.snow.surfaceAt(w, this.pos.x, this.pos.z, this.surf);
    const vn = -(vel.x * n.x + vel.y * n.y + vel.z * n.z);
    if (vn < -0.2 && this.airTime < 0.3) return; // still leaving
    const tilt = Math.abs(wrapPi(this.flip));
    const vt = Math.hypot(vel.x + n.x * vn, vel.y + n.y * vn, vel.z + n.z * vn);
    const rel = wrapPi(this.yaw - this.along(vel.x, vel.y, vel.z, n));
    const yawErr = Math.min(Math.abs(rel), Math.PI - Math.abs(rel));
    const switched = Math.abs(rel) > Math.PI / 2;
    const P = this.p;
    const tol = P.land * (this.assist === 'full' ? 1.5 : this.assist === 'light' ? 1.15 : 0.92);
    const soft = clamp01(this.surf.powder / 0.3);
    const vMax = (9.7 + 3.2 * soft + (this.crouch - 0.3) * 1.2) * P.cliff * (this.assist === 'full' ? 1.45 : this.assist === 'light' ? 1.12 : 1);
    const height = Math.max(0, this.peak - this.takeoff.y);
    const dist = Math.hypot(this.pos.x - this.takeoff.x, this.pos.z - this.takeoff.z);
    const big = this.airTime > 0.5 || Math.abs(this.spin) > 1.1 || Math.abs(this.flip) > 1;
    const yv = smooth(2, 6, vt);
    let bail: BailCause | null = null;
    if (this.invuln <= 0 && big) {
      if (tilt > 52 * DEG * tol) bail = 'rotation';
      else if (yawErr * yv > 60 * DEG * tol) bail = 'rotation';
      else if (vn > vMax) bail = 'landing';
      else if (this.grab && this.grabBlend > 0.75 && vn > 3.5 && this.assist === 'off') bail = 'landing';
    }
    const grade: LandGrade = yawErr < 13 * DEG * tol && tilt < 17 * DEG * tol && vn < vMax * 0.72 ? 'perfect' : yawErr < 30 * DEG * tol && tilt < 34 * DEG * tol && vn < vMax * 0.9 ? 'clean' : 'sketchy';
    let spun = this.spin;
    if (this.pipe) {
      // wall to wall is a straight air; a full turn on top of it is what riders call a 540
      spun -= this.natural;
      if (Math.abs(spun) > 4.6 && spun * this.natural > 0) spun += Math.sign(spun) * Math.PI;
    }
    const info: LandInfo = { grade, yawErr, tiltErr: tilt, vn, airTime: this.airTime, height, dist, spin: spun, flip: this.flip, switchLanding: switched !== this.switchStance };
    this.lastLand = info;
    if (bail) { this.pos.y = h; this.n = n; this.bail(bail); return; }
    this.mode = 'snow';
    this.n = n;
    this.pos.y = h;
    this.leg = clamp(this.leg, 0.5, 0.95);
    this.legVel = 0;
    // powder swallows part of the hit; so do sketchy landings of forward speed
    if (vn > 0) {
      const eat = 0.25 + 0.5 * soft;
      vel.x += n.x * vn * eat; vel.y += n.y * vn * eat; vel.z += n.z * vn * eat;
      const loss = 1 - clamp(vn * 0.006 * (1 + soft), 0, 0.12) - (grade === 'sketchy' ? 0.1 : 0);
      vel.x *= loss; vel.z *= loss;
      this.sink = Math.min(this.surf.powder, this.surf.powder * vn * 0.12);
    }
    this.crouch = Math.max(this.crouch, clamp01(vn / 9));
    this.spinL = this.flipL = this.flip = this.spin = 0;
    // a clean touchdown keeps the turn you came in with
    const keep = grade === 'sketchy' || big ? 0.1 : 0.28;
    this.yawRate *= 0.2;
    this.edge = clamp(this.edge, -keep, keep);
    this.grab = 0;
    this.catchT = 0;
    this.fatigue = clamp01(this.fatigue + vn * 0.004);
    if (this.airTime > 0.16) this.ev.onLand?.(info);
  }

  // ------------------------------------------------------------------ rails
  private tryRail() {
    if (this.railCool > 0 || this.speed < 2.2) return;
    const w = this.world, p = this.pos;
    const reach = this.assist === 'full' ? 0.95 : this.assist === 'light' ? 0.68 : 0.46;
    for (const r of w.rails) {
      const a = r.pts[0], b = r.pts[r.pts.length - 1];
      const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
      if (Math.abs(p.x - mx) > r.len * 0.5 + 2 || Math.abs(p.z - mz) > r.len * 0.5 + 2) continue;
      let s0 = 0;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const q = r.pts[i], q1 = r.pts[i + 1];
        const dx = q1[0] - q[0], dy = q1[1] - q[1], dz = q1[2] - q[2];
        const L = Math.hypot(dx, dy, dz);
        const u = ((p.x - q[0]) * dx + (p.z - q[2]) * dz) / (dx * dx + dz * dz);
        if (u < 0 || u > 1) { s0 += L; continue; }
        const ex = p.x - q[0] - dx * u, ez = p.z - q[2] - dz * u;
        const d = Math.hypot(ex, ez), dyy = p.y - (q[1] + dy * u);
        const al = (this.vel.x * dx + this.vel.z * dz) / (Math.hypot(dx, dz) * Math.max(0.1, Math.hypot(this.vel.x, this.vel.z)));
        const vy = this.vel.y - (dy / L) * this.speed * Math.sign(al);
        if (d < reach + r.width / 2 && dyy > -0.34 && dyy < 0.3 && Math.abs(al) > 0.72 && (this.mode === 'snow' ? dyy > -0.3 : vy < 1.5 && Math.abs(wrapPi(this.flip)) < 0.7)) {
          const rel = wrapPi(this.yaw - Math.atan2(dx, -dz) - (al < 0 ? Math.PI : 0));
          this.rail = r;
          this.railS = s0 + u * L;
          this.railV = this.speed * al * 0.985;
          const q90 = Math.round(rel / (Math.PI / 2)) * (Math.PI / 2);
          this.railYaw = rel;
          this.railYawT = q90;
          this.balance = clamp((ex * -dz + ez * dx) / (L * 0.7), -0.5, 0.5) * 0.5;
          this.balanceV = 0;
          this.railTime = 0;
          const wasAir = this.mode === 'air';
          this.mode = 'rail';
          if (wasAir) this.railEntry = { spin: this.spin, flip: this.flip, airTime: this.airTime };
          else this.railEntry = null;
          this.spinL = this.flipL = this.flip = 0;
          this.ev.onRail?.(r);
          return;
        }
        s0 += L;
      }
    }
  }
  railEntry: { spin: number; flip: number; airTime: number } | null = null;

  private railStep(inp: RiderInput, dt: number) {
    const r = this.rail!;
    this.railTime += dt;
    let s = this.railS, i = 0;
    while (i < r.pts.length - 2) {
      const L = Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1], r.pts[i + 1][2] - r.pts[i][2]);
      if (s <= L) break;
      s -= L;
      i++;
    }
    const a = r.pts[i], b = r.pts[i + 1];
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz);
    const tx = dx / L, ty = dy / L, tz = dz / L;
    const mu = r.kind === 'log' ? 0.075 : r.kind === 'box' ? 0.045 : 0.03;
    this.railV += (-G * ty - Math.sign(this.railV) * mu * G) * dt;
    this.railS += this.railV * dt;
    const cr = clamp01(inp.crouch);
    this.crouch += (Math.max(0.3, cr) - this.crouch) * damp(9, dt);
    this.load += ((cr > 0.15 ? cr : 0) - this.load) * damp(cr > this.load ? 4.2 : 7, dt);
    // turn on the rail with flicks
    if (Math.abs(inp.flickX) > 0.35) this.railYawT += Math.sign(inp.flickX) * Math.PI / 2;
    this.railYaw += (this.railYawT - this.railYaw) * damp(9, dt);
    // balance: an inverted pendulum you hold with the left thumb
    const hard = (r.kind === 'box' ? 0.4 : r.kind === 'log' ? 0.7 : 1) * (this.assist === 'full' ? 0 : this.assist === 'light' ? 0.5 : 1);
    this.balanceV += (this.balance * 7.5 * hard + (this.rand() - 0.5) * 5 * hard + clamp(inp.lean, -1, 1) * 5.2 - this.balanceV * 2.2 - this.balance * (this.assist === 'full' ? 6 : 0.5)) * dt;
    this.balance += this.balanceV * dt;
    this.weight += (clamp(inp.weight, -1, 1) - this.weight) * damp(9, dt);
    const dir = Math.sign(this.railV) || 1;
    const ry = Math.atan2(tx, -tz) + (dir < 0 ? Math.PI : 0);
    this.yaw = wrapPi(ry + this.railYaw);
    this.yawRate = 0;
    this.pos.x = a[0] + tx * s; this.pos.y = a[1] + ty * s + 0.02; this.pos.z = a[2] + tz * s;
    this.vel.x = tx * this.railV; this.vel.y = ty * this.railV; this.vel.z = tz * this.railV;
    const upd = damp(12, dt);
    const nl = Math.sqrt(Math.max(1e-6, 1 - ty * ty));
    const nx = (-ty * tx) / nl, nyy = nl, nz = (-ty * tz) / nl;
    this.n.x += (nx - this.n.x) * upd; this.n.y += (nyy - this.n.y) * upd; this.n.z += (nz - this.n.z) * upd;
    this.edge = this.balance * 0.4;
    this.leg += (lerp(L_STAND, L_CROUCH, this.crouch) - this.leg) * damp(10, dt);
    this.gn = G;
    this.carve *= 1 - damp(8, dt);
    this.skid *= 1 - damp(8, dt);
    const off = Math.abs(this.balance) > 1;
    const end = this.railS <= 0 || this.railS >= r.len || Math.abs(this.railV) < 0.3;
    if (inp.pop || off || end) {
      this.railCool = 0.45;
      const clean = !off;
      const t = this.railTime;
      this.rail = null;
      if (off && this.assist === 'off' && this.speed > 7) {
        this.ev.onRailEnd?.(r, t, false);
        return this.bail('rail');
      }
      const V = inp.pop ? (1.7 + 2.5 * this.load) * this.p.pop : 0.35;
      this.vel.y += V;
      if (off) { const sd = Math.sign(this.balance); this.vel.x += -tz * dir * sd * 1.4; this.vel.z += tx * dir * sd * 1.4; }
      this.popped = inp.pop;
      if (inp.pop) this.ev.onPop?.(V, false);
      this.yawRate = 0;
      this.balance = 0;
      this.leave(inp);
      this.ev.onRailEnd?.(r, t, clean);
    }
  }

  // ------------------------------------------------------------------ the world hits back
  private collide() {
    const p = this.pos, w = this.world;
    const i0 = Math.floor(p.x / TREE_CELL), j0 = Math.floor(p.z / TREE_CELL);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    for (let j = j0 - 1; j <= j0 + 1; j++)
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        if (!w.treeIn(i, j, tmpTree)) continue;
        const dx = p.x - tmpTree.x, dz = p.z - tmpTree.z, d = Math.hypot(dx, dz);
        const id = j * 4096 + i;
        if (d < tmpTree.r + 0.3 && p.y < tmpTree.y + tmpTree.h * 0.9) {
          const head = hs > 0.1 ? -(this.vel.x * dx + this.vel.z * dz) / (d * hs || 1) : 0;
          if (this.invuln <= 0 && hs * Math.max(0, head) > (this.assist === 'full' ? 6.5 : 4.2)) return this.bail('tree');
          const nx = dx / (d || 1), nz = dz / (d || 1), vn = this.vel.x * nx + this.vel.z * nz;
          if (vn < 0) { this.vel.x -= nx * vn * 1.25; this.vel.z -= nz * vn * 1.25; this.ev.onWall?.(-vn); }
          const push = tmpTree.r + 0.31 - d;
          p.x += nx * push; p.z += nz * push;
          if (this.mode === 'air') { this.com.x += nx * push; this.com.z += nz * push; }
        } else if (p.y < tmpTree.y + tmpTree.h * 0.9 && d < tmpTree.h * 0.14 + 0.4 && tmpTree.kind !== 2 && !this.trees.has(id)) {
          this.trees.add(id);
          this.ev.onBrush?.({ ...tmpTree });
          this.vel.x *= 0.985; this.vel.z *= 0.985;
        } else if (p.y < tmpTree.y + tmpTree.h * 0.9 && d < 2.6 && hs > 8 && !this.trees.has(id + 0.5)) {
          const ahead = this.vel.x * dx + this.vel.z * dz;
          if (ahead > 0) { this.trees.add(id + 0.5); this.ev.onNearMiss?.(d, hs); }
        }
      }
    if (this.trees.size > 200) this.trees.clear();
    const o = this.obstacles?.hit(p.x, p.y, p.z, 0.32);
    if (o) {
      const vn = this.vel.x * o.nx + this.vel.z * o.nz;
      if (!o.soft && this.invuln <= 0 && vn < -(this.assist === 'full' ? 8 : 5)) return this.bail('object');
      if (vn < 0) { this.vel.x -= o.nx * vn * 1.2; this.vel.z -= o.nz * vn * 1.2; if (vn < -1) this.ev.onWall?.(-vn); }
      p.x += o.nx * o.depth; p.z += o.nz * o.depth;
      if (this.mode === 'air') { this.com.x += o.nx * o.depth; this.com.z += o.nz * o.depth; }
    }
  }

  private border() {
    const b = 90, p = this.pos, S = WORLD.size;
    const push = (d: number) => (d < b ? (b - d) * 0.12 : 0);
    this.vel.x += (push(p.x) - push(S - p.x)) * DT;
    this.vel.z += (push(p.z) - push(S - p.z)) * DT;
  }

  bail(cause: BailCause) {
    if (this.mode === 'bail') return;
    const s = this.speed;
    this.mode = 'bail';
    this.bailT = 0;
    this.rail = null;
    this.grab = 0;
    this.ev.onBail?.(cause, s);
  }
}
