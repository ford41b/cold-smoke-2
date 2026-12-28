// Draws the cliff tape: one dynamic ribbon mesh and one batch of poles for
// everything within sight, whatever the number of runs. Whole panels are a
// curve (sag, wind, a rider leaning in); only torn ends and the strips riders
// carry away are simulated, and only close by.
import { T, THREE, type Node } from './tsl.ts';
import { U, TEX, finish, mat, terrainSun } from './shade.ts';
import { Solid, lin, night, solidInstanced } from './solid.ts';
import { TIE, type Tear, type TapeField } from '../sim/tape.ts';
import type { World } from '../world/world.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';

const { attribute, positionWorld, cameraPosition, vec3, float, mix, clamp: cl, smoothstep, fract, max, dot, normalize, length, uniform } = T;

/** points along a panel, a knot tail, and a strip on a rider */
const M = 11, KNOT = 4, STRIP = 14, SV = (M + KNOT) * 2;
const SEE = 300, LIVE = 45, STRIPS = 4, ENDS = 24;
/** beyond this, panels take turns to move */
const CLOSE = 45, TURNS = 6;
const STRIP_L = 0.19;

interface Lean { x: number; z: number; vx: number; vz: number }
/** a whole panel that is being pushed, or is still swinging */
interface Bump { u: number; d: number; v: number; held: boolean }
/** the loose ends of a torn one */
interface Loose { p: Float64Array; q: Float64Array; cut: number; still: number }
export interface Strip { p: Float64Array; q: Float64Array; t: number; free: number; on: () => { x: number; y: number; z: number } | null; key: object }

export class TapeView {
  group = new THREE.Group();
  f: TapeField;
  w: World;
  /** what to draw as torn; replays and rewinding show another moment */
  shown: (id: number) => Tear | undefined;
  /** 0..1 snow sitting on it */
  load = 0;
  calm = false;
  private max: number;
  private pos: InstanceType<typeof THREE.BufferAttribute>;
  private dat: InstanceType<typeof THREE.BufferAttribute>;
  private geo = new THREE.BufferGeometry();
  private poles: import('three/webgpu').InstancedMesh;
  /** every panel in sight keeps one slot in the buffers until it is out of sight */
  private slot = new Map<number, number>();
  private free: number[] = [];
  private ends: number[] = [];
  private fresh = new Set<number>();
  private turn = 0;
  private pickT = 0;
  private at = { x: 1e9, z: 1e9 };
  private lean = new Map<number, Lean>();
  private bump = new Map<number, Bump>();
  private loose = new Map<number, Loose>();
  /** snow knocked off this panel */
  private bare = new Map<number, number>();
  strips: Strip[] = [];
  private snowU = uniform(0);
  private t = 0;
  private acc = 0;
  private wind = { x: 0, z: 0, s: 0 };
  private e = new THREE.Euler();
  private m4 = new THREE.Matrix4();
  private q4 = new THREE.Quaternion();
  private v3 = new THREE.Vector3();
  private s3 = new THREE.Vector3();

  constructor(f: TapeField, w: World, max: number) {
    this.f = f; this.w = w; this.max = max;
    this.shown = (id) => f.torn.get(id);
    const verts = max * SV + STRIPS * STRIP * 2, idx: number[] = [];
    const rib = (b: number, n: number) => { for (let i = 0; i < n - 1; i++) { const k = b + i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } };
    for (let s = 0; s < max; s++) { rib(s * SV, M); rib(s * SV + M * 2, KNOT); }
    for (let s = 0; s < STRIPS; s++) rib(max * SV + s * STRIP * 2, STRIP);
    this.pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3);
    this.dat = new THREE.BufferAttribute(new Float32Array(verts * 4), 4);
    this.pos.setUsage(THREE.DynamicDrawUsage); this.dat.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.pos); this.geo.setAttribute('dat', this.dat);
    this.geo.setIndex(new THREE.BufferAttribute(new Uint16Array(idx), 1));
    const mesh = new THREE.Mesh(this.geo, this.ribbon());
    mesh.frustumCulled = false; mesh.matrixAutoUpdate = false;
    // a cane, a sleeve in a second bright colour and a dark band: readable with the hue taken away
    const s = new Solid();
    s.paint(0xc9a75c, { snow: 0.25 }).tube(0.017, 0.013, 1.95, 5, -0.5)
      .paint(0x1c1d20, { snow: 0 }).tube(0.02, 0.02, 0.07, 5, 1.2, false)
      .paint(0xff6a14, { snow: 0 }).tube(0.021, 0.021, 0.16, 5, 1.27);
    this.poles = new THREE.InstancedMesh(s.build(), solidInstanced(null), max + ENDS);
    this.poles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.poles.frustumCulled = false;
    this.m4.makeScale(0, 0, 0);
    for (let i = 0; i < max + ENDS; i++) this.poles.setMatrixAt(i, this.m4);
    for (let i = max - 1; i >= 0; i--) this.free.push(i);
    this.group.add(mesh, this.poles);
  }

  private ribbon(): Node {
    const d = attribute('dat', 'vec4'), wp = positionWorld, far = length(cameraPosition.sub(wp));
    // slanted dark bars up close; far off they would only grey it down
    const bar = smoothstep(0.3, 0.34, fract(d.x.mul(1.9).add(d.y.mul(0.16)))).oneMinus().mul(smoothstep(85, 28, far));
    const base = mix(vec3(...lin(0xff5a0c)), vec3(...lin(0x17181c)), bar.mul(0.92));
    // fluorescent plastic: lit from every side, and brighter than white light alone would make it
    const vis = terrainSun(wp), V = normalize(cameraPosition.sub(wp));
    const glow = max(dot(V.negate(), U.sunDir), 0).mul(0.35);
    let col = base.mul(U.sunCol.mul(vis.mul(float(0.52).add(glow))).add(U.ambUp.mul(1.35)));
    // snow lies along the top edge, more of it with every hour of a storm
    const n = TEX.noise.sample(wp.xz.mul(0.9).add(d.x.mul(0.13))).b, cover = d.z.mul(this.snowU);
    const s = smoothstep(0.05, 0.3, d.y.mul(0.5).add(0.5).sub(float(1.12).sub(cover.mul(0.8))).add(n.sub(0.5).mul(0.35)));
    col = mix(col, vec3(0.86, 0.9, 0.95).mul(U.sunCol.mul(vis.mul(0.7)).add(U.ambUp)), s.mul(smoothstep(0, 0.12, cover)));
    // it throws back whatever lamp finds it: never darker than this, however late or thick it gets
    const lamp = smoothstep(150, 6, far).mul(0.42).add(0.2);
    col = max(col, base.mul(mix(float(0.16), lamp.mul(1.5), cl(night, 0, 1))).mul(s.mul(0.4).oneMinus()));
    // a third of the haze, so a storm does not swallow the one thing you need to see
    const through = cameraPosition.add(wp.sub(cameraPosition).mul(0.36));
    return mat(finish(col, through), { side: THREE.DoubleSide });
  }

  // ------------------------------------------------------------- what happens to it
  /** someone is leaning on a panel, `d` metres past where it hangs */
  push(id: number, u: number, d: number) {
    const b = this.bump.get(id);
    if (b) { b.u = u; b.v = 0; b.d = d; b.held = true; } else this.bump.set(id, { u, d, v: 0, held: true });
    const p = this.f.panels[id], n = Math.abs(d);
    for (const [k, w] of [[p.a, 1 - u], [p.b, u]] as const) { const l = this.pole(k); l.vx -= p.nx * d * w * 1.4 + (Math.random() - 0.5) * n * 1.6; l.vz -= p.nz * d * w * 1.4 + (Math.random() - 0.5) * n * 1.6; }
    this.bare.set(id, 1);
  }
  private pole(i: number): Lean { let l = this.lean.get(i); if (!l) this.lean.set(i, (l = { x: 0, z: 0, vx: 0, vz: 0 })); return l; }

  /** It lets go: the ends whip back and the rider takes the middle along. */
  snap(k: Tear, vx: number, vz: number, body: Strip['on'] | null, key: object) {
    const p = this.f.panels[k.id];
    this.bump.delete(k.id);
    this.bare.set(k.id, 1);
    const L = this.fray(k, true), v = Math.hypot(vx, vz);
    for (let i = 0; i < M; i++) {
      const near = Math.exp(-Math.abs(i - L.cut) * 0.45), o = i * 3;
      L.q[o] = L.p[o] - (vx * 0.4 * near + (Math.random() - 0.5) * 1.2) / 60; L.q[o + 1] = L.p[o + 1] - (1 + v * 0.12 * near + Math.random() * 0.6) / 60; L.q[o + 2] = L.p[o + 2] - (vz * 0.4 * near + (Math.random() - 0.5) * 1.2) / 60;
    }
    for (const [i, w] of [[p.a, 1 - k.u], [p.b, k.u]] as const) { const l = this.pole(i); l.vx += vx * 0.3 * w + (Math.random() - 0.5) * 3; l.vz += vz * 0.3 * w + (Math.random() - 0.5) * 3; }
    if (body) this.carry(body, vx, vz, key);
  }
  /** a strip caught on a body */
  carry(on: Strip['on'], vx: number, vz: number, key: object) {
    const a = on();
    if (!a) return;
    this.strips = this.strips.filter((s) => s.key !== key);
    if (this.strips.length >= STRIPS) this.strips.shift();
    const s: Strip = { p: new Float64Array(STRIP * 3), q: new Float64Array(STRIP * 3), t: 0, free: 0, on, key }, l = Math.hypot(vx, vz) || 1;
    for (let i = 0; i < STRIP; i++) {
      const o = i * 3, b = i * STRIP_L * 0.6;
      s.p[o] = a.x - (vx / l) * b - (vz / l) * Math.sin(i) * 0.1; s.p[o + 1] = a.y + Math.sin(i * 1.7) * 0.06; s.p[o + 2] = a.z - (vz / l) * b + (vx / l) * Math.sin(i) * 0.1;
      s.q[o] = s.p[o] - (vx * 0.9) / 60; s.q[o + 1] = s.p[o + 1]; s.q[o + 2] = s.p[o + 2] - (vz * 0.9) / 60;
    }
    this.strips.push(s);
  }
  drop(key?: object) { this.strips = key ? this.strips.filter((s) => s.key !== key) : []; }
  /** forget every wobble and loose end */
  reset() { this.lean.clear(); this.bump.clear(); this.loose.clear(); this.bare.clear(); this.strips = []; this.pickT = 0; }

  /** loose ends, either as they were a moment ago or already lying in the snow */
  private fray(k: Tear, fresh: boolean): Loose {
    const p = this.f.panels[k.id], cut = clamp(Math.round(k.u * (M - 1) - 0.5), 0, M - 2), L: Loose = { p: new Float64Array(M * 3), q: new Float64Array(M * 3), cut, still: 0 }, seg = p.L / (M - 1);
    const W = Math.hypot(this.wind.x, this.wind.z) || 1, F = this.f;
    for (let i = 0; i < M; i++) {
      const o = i * 3;
      if (fresh) this.whole(k.id, i / (M - 1), L.p, o);
      else {
        // hung from its pole, then laid out downwind
        const left = i <= cut, a = left ? p.a : p.b, n = (left ? i : M - 1 - i) * seg, down = Math.min(n, TIE - 0.1), out = n - down;
        L.p[o] = F.px[a] + (this.wind.x / W) * (out + 0.05) + (left ? p.ux : -p.ux) * out * 0.4; L.p[o + 2] = F.pz[a] + (this.wind.z / W) * (out + 0.05) + (left ? p.uz : -p.uz) * out * 0.4;
        L.p[o + 1] = out > 0 ? this.w.heightAt(L.p[o], L.p[o + 2]) + 0.03 : F.py[a] + TIE - down;
      }
    }
    L.q.set(L.p);
    this.loose.set(k.id, L);
    return L;
  }

  // ------------------------------------------------------------- shape
  /** A point on an unbroken panel: sag, snow, wind, and anyone leaning on it. */
  private whole(id: number, u: number, out: { [i: number]: number }, o: number) {
    const F = this.f, p = F.panels[id], la = this.lean.get(p.a), lb = this.lean.get(p.b), t = this.t, W = this.wind, k = Math.sin(u * Math.PI), seed = id * 2.4;
    const load = this.load * (1 - (this.bare.get(id) ?? 0));
    let x = lerp(F.px[p.a] + (la?.x ?? 0), F.px[p.b] + (lb?.x ?? 0), u), z = lerp(F.pz[p.a] + (la?.z ?? 0), F.pz[p.b] + (lb?.z ?? 0), u);
    let y = lerp(F.py[p.a], F.py[p.b], u) + TIE;
    const gust = 0.75 + 0.25 * Math.sin(t * 0.7 + seed * 0.31) * Math.sin(t * 0.23 + seed), wn = (W.x * p.nx + W.z * p.nz) * gust, b = this.bump.get(id);
    const slack = b?.held ? 0.15 : 1, q = this.calm ? 0.3 : 1;
    const bow = clamp(wn * 0.022, -0.34, 0.34) * k * slack * (1 - load * 0.4), amp = Math.min(0.12, 0.012 + W.s * 0.0085) * k * slack * q * (1 - load * 0.5);
    const f1 = Math.sin(u * 9.4 - t * (5 + W.s * 0.45) + seed), f2 = Math.sin(u * 17 + t * (7.4 + W.s * 0.5) + seed * 1.7);
    const n = bow + amp * (f1 * 0.7 + f2 * 0.4);
    y += -(0.11 + load * 0.17) * k * slack + Math.abs(bow) * 0.35 + amp * f2 * 0.45;
    let d = 0;
    // a taut line: straight from pole to body to pole
    if (b) d = b.d * (u < b.u ? u / b.u : (1 - u) / (1 - b.u));
    out[o] = x + p.nx * (n - d); out[o + 1] = y; out[o + 2] = z + p.nz * (n - d);
  }

  private step(h: number, cam: { x: number; z: number }) {
    const G = 9.81 * h * h;
    for (const [i, l] of this.lean) {
      // bamboo in packed snow: stiff, quick, and it rattles
      l.vx += (-l.x * 520 - l.vx * 5.5) * h; l.vz += (-l.z * 520 - l.vz * 5.5) * h;
      l.x = clamp(l.x + l.vx * h, -0.4, 0.4); l.z = clamp(l.z + l.vz * h, -0.4, 0.4);
      if (Math.abs(l.x) + Math.abs(l.z) + Math.abs(l.vx) * 0.05 + Math.abs(l.vz) * 0.05 < 0.0015) this.lean.delete(i);
    }
    for (const [id, b] of this.bump) {
      if (b.held) { b.held = false; continue; }
      b.v += (-b.d * 260 - b.v * 4.2) * h; b.d += b.v * h;
      if (Math.abs(b.d) + Math.abs(b.v) * 0.06 < 0.004) this.bump.delete(id);
    }
    for (const [id, v] of this.bare) { const n = v - h * U.drift.value * 0.004 - h * this.falling * 0.012; if (n <= 0) this.bare.delete(id); else this.bare.set(id, n); }
    for (const [id, L] of this.loose) {
      const p = this.f.panels[id], a = p.a, seg = p.L / (M - 1);
      if ((this.f.px[a] - cam.x) ** 2 + (this.f.pz[a] - cam.z) ** 2 > LIVE * LIVE) continue;
      this.verlet(L.p, L.q, M, G, h, 1.5, id, 0.3);
      const la = this.lean.get(p.a), lb = this.lean.get(p.b), F = this.f;
      for (let it = 0; it < 4; it++) {
        for (let i = 0; i < M - 1; i++) if (i !== L.cut) this.link(L.p, i, seg);
        for (let i = 1; i < M - 1; i++) if (i !== L.cut && i - 1 !== L.cut) this.curl(L.p, i, seg * 1.6);
        L.p[0] = F.px[p.a] + (la?.x ?? 0); L.p[1] = F.py[p.a] + TIE; L.p[2] = F.pz[p.a] + (la?.z ?? 0);
        const e = (M - 1) * 3; L.p[e] = F.px[p.b] + (lb?.x ?? 0); L.p[e + 1] = F.py[p.b] + TIE; L.p[e + 2] = F.pz[p.b] + (lb?.z ?? 0);
      }
    }
    for (const s of this.strips) {
      s.t += h;
      const a = s.free ? null : s.on();
      // a lift ride or a fresh start leaves it behind
      if (a && Math.hypot(a.x - s.p[12], a.y - s.p[13], a.z - s.p[14]) > 8) { s.free = 99; continue; }
      if (!a) s.free += h;
      this.verlet(s.p, s.q, STRIP, G * 0.7, h, 2.6, 7, 1);
      for (let it = 0; it < 6; it++) {
        // caught around the body a third of the way along, so two tails fly
        if (a) { s.p[12] = a.x; s.p[13] = a.y; s.p[14] = a.z; }
        for (let i = 0; i < STRIP - 1; i++) this.link(s.p, i, STRIP_L);
        for (let i = 1; i < STRIP - 1; i++) this.curl(s.p, i, STRIP_L * 1.55);
      }
      if (a) { s.p[12] = a.x; s.p[13] = a.y; s.p[14] = a.z; }
    }
    this.strips = this.strips.filter((s) => s.free < 14);
  }
  private verlet(p: Float64Array, q: Float64Array, n: number, G: number, h: number, drag: number, seed: number, lively: number) {
    const W = this.wind, t = this.t;
    for (let i = 0; i < n; i++) {
      const o = i * 3;
      let vx = (p[o] - q[o]) / h, vy = (p[o + 1] - q[o + 1]) / h, vz = (p[o + 2] - q[o + 2]) / h;
      const g = this.w.heightAt(p[o], p[o + 2]) + 0.03, low = p[o + 1] - g, air = clamp01(low * 2.5 + 0.12);
      // light plastic goes where the air goes, and flutters across it
      const rx = W.x * air - vx, rz = W.z * air - vz, r = Math.hypot(rx, vy, rz), k = Math.min(0.5, drag * (0.5 + r * 0.16) * h), fl = Math.min(9, r) * air * (this.calm ? 0.3 : 1) * lively, ph = t * (9 + r * 0.8) - i * 1.25 + seed;
      vx += rx * k + (-rz / (r || 1)) * Math.sin(ph) * fl * 1.5 * h * 6; vz += rz * k + (rx / (r || 1)) * Math.sin(ph) * fl * 1.5 * h * 6; vy += -vy * k + Math.sin(ph * 0.83 + 1) * fl * h * 7;
      q[o] = p[o]; q[o + 1] = p[o + 1]; q[o + 2] = p[o + 2];
      if (low < 0) { vx *= 0.7; vz *= 0.7; vy = Math.max(0, vy); p[o + 1] = q[o + 1] = g; }
      p[o] += vx * h; p[o + 1] += vy * h - G; p[o + 2] += vz * h;
    }
  }
  private link(p: Float64Array, i: number, L: number) {
    const a = i * 3, b = a + 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    if (l < L) return; // it folds, it does not push
    const f = ((l - L) / l) * 0.5;
    p[a] += dx * f; p[a + 1] += dy * f; p[a + 2] += dz * f; p[b] -= dx * f; p[b + 1] -= dy * f; p[b + 2] -= dz * f;
  }

  /** plastic bends in curves, not corners: keep the neighbours of a point apart */
  private curl(p: Float64Array, i: number, L: number) {
    const a = i * 3 - 3, b = i * 3 + 3, dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    if (l >= L) return;
    const f = ((l - L) / l) * 0.18;
    p[a] += dx * f; p[a + 1] += dy * f; p[a + 2] += dz * f; p[b] -= dx * f; p[b + 1] -= dy * f; p[b + 2] -= dz * f;
  }

  // ------------------------------------------------------------- frame
  private falling = 0;
  get count() { return this.slot.size; }
  private pick(cam: { x: number; z: number }) {
    const F = this.f, P = F.panels, L: { id: number; d: number }[] = [];
    for (let id = 0; id < P.length; id++) { const a = P[id].a, dx = F.px[a] - cam.x, dz = F.pz[a] - cam.z, d = dx * dx + dz * dz; if (d < SEE * SEE) L.push({ id, d }); }
    if (L.length > this.max) { L.sort((a, b) => a.d - b.d); L.length = this.max; }
    const keep = new Set(L.map((l) => l.id)), arr = this.pos.array as Float32Array;
    this.m4.makeScale(0, 0, 0);
    for (const [id, s] of this.slot) if (!keep.has(id)) { this.slot.delete(id); this.free.push(s); this.loose.delete(id); arr.fill(0, s * SV * 3, (s + 1) * SV * 3); this.poles.setMatrixAt(s, this.m4); }
    for (const id of keep) if (!this.slot.has(id)) { this.slot.set(id, this.free.pop()!); this.fresh.add(id); }
    this.ends = [...keep].filter((id) => P[id].next < 0).slice(0, ENDS);
    for (let i = this.ends.length; i < ENDS; i++) this.poles.setMatrixAt(this.max + i, this.m4);
  }

  update(dt: number, cam: { x: number; y: number; z: number }, wind: { x: number; z: number }, falling: number) {
    this.t += dt; this.falling = falling;
    this.wind.x = wind.x; this.wind.z = wind.z; this.wind.s = Math.hypot(wind.x, wind.z);
    this.snowU.value = this.load;
    if ((this.pickT -= dt) <= 0 || (cam.x - this.at.x) ** 2 + (cam.z - this.at.z) ** 2 > 400) { this.pickT = 2; this.at.x = cam.x; this.at.z = cam.z; this.pick(cam); }
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= 1 / 60) { this.acc -= 1 / 60; this.step(1 / 60, cam); }
    const F = this.f, P = this.pos.array as Float32Array, D = this.dat.array as Float32Array, tmp = this.tmp;
    let vi = 0;
    this.turn = (this.turn + 1) % TURNS;
    const put = (n: number, src: ArrayLike<number>, along: number, seg: number, snow: number, hid: (i: number) => boolean, tw: number, wide = 1) => {
      for (let i = 0; i < n; i++) {
        const o = i * 3, x = src[o], y = src[o + 1], z = src[o + 2], a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
        const tx = src[b] - src[a], ty = src[b + 1] - src[a + 1], tz = src[b + 2] - src[a + 2], tl = Math.hypot(tx, ty, tz) || 1, d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
        // edge direction: up across the tape, or toward the eye's side where the tape itself hangs down
        const cx = cam.x - x, cy = cam.y - y, cz = cam.z - z, st = Math.min(1, Math.abs(ty / tl) * 1.6);
        let ux = (ty * cz - tz * cy) / (tl * (d || 1)), uy = (tz * cx - tx * cz) / (tl * (d || 1)), uz = (tx * cy - ty * cx) / (tl * (d || 1));
        if (uy < 0 && st < 0.9) { ux = -ux; uy = -uy; uz = -uz; }
        const w = Math.sin(i * 1.1 - this.t * 7 + tw) * 0.5 * Math.min(1, this.wind.s * 0.09 + 0.1);
        ux = lerp(w * 0.5, ux, st); uy = lerp(1, uy, st); uz = lerp(w * 0.5, uz, st);
        const ul = Math.hypot(ux, uy, uz) || 1;
        // never under a pixel or so, then gone before it would shimmer
        const hw = hid(i) ? 0 : (Math.max(0.044, d * 0.00105) * wide * smooth(SEE - 10, SEE - 90, d)) / ul;
        for (const s of [-1, 1]) { const v = vi * 3, k = vi * 4; const e = s > 0 ? hw * (1 + snow * this.load * 0.55) : -hw; P[v] = x + ux * e; P[v + 1] = y + uy * e; P[v + 2] = z + uz * e; D[k] = along + i * seg; D[k + 1] = s; D[k + 2] = snow; D[k + 3] = 0; vi++; }
      }
    };
    const no = () => false;
    const stake = (at: number, i: number, d2: number) => {
      const l = this.lean.get(i), k = Math.max(1, Math.sqrt(d2) * 0.045);
      // each one was pushed in by hand
      this.q4.setFromEuler(this.e.set((l?.z ?? 0) / TIE + ((i * 37) % 11 - 5) * 0.009, 0, -(l?.x ?? 0) / TIE + ((i * 53) % 13 - 6) * 0.008));
      const fade = smooth(SEE - 10, SEE - 90, Math.sqrt(d2));
      this.poles.setMatrixAt(at, this.m4.compose(this.v3.set(F.px[i], F.py[i], F.pz[i]), this.q4, this.s3.set(k * fade, fade, k * fade)));
    };
    let poles = false;
    for (const [id, slot] of this.slot) {
      const p = F.panels[id], d2 = (F.px[p.a] - cam.x) ** 2 + (F.pz[p.a] - cam.z) ** 2;
      // every frame at arm's length, every other one near by, one in six far off
      if (d2 > 20 * 20 && (d2 > CLOSE * CLOSE ? slot % TURNS !== this.turn : (slot ^ this.turn) & 1) && !this.fresh.has(id)) continue;
      const torn = this.shown(id), snow = 1 - (this.bare.get(id) ?? 0);
      vi = slot * SV; poles = true;
      stake(slot, p.a, d2);
      if (torn) {
        const L = this.loose.get(id) ?? this.fray(torn, false);
        // the middle went with whoever broke it
        put(M, L.p, id * 5, 0.5, 0, (i) => i === L.cut || i === L.cut + 1, id);
      } else {
        this.loose.delete(id);
        for (let i = 0; i < M; i++) this.whole(id, i / (M - 1), tmp, i * 3);
        put(M, tmp, id * 5, 0.5, snow, no, id);
      }
      // the knot's loose end
      const l = this.lean.get(p.a), g = this.wind.s, q = Math.atan2(this.wind.x, this.wind.z), lift = clamp01(g * 0.07);
      for (let i = 0; i < KNOT; i++) {
        const s = i * 0.15, w = Math.sin(this.t * (6 + g * 0.5) - i * 1.4 + id) * 0.05 * i * (this.calm ? 0.3 : 1);
        tmp[i * 3] = F.px[p.a] + (l?.x ?? 0) + Math.sin(q) * s * lift + Math.cos(q) * w; tmp[i * 3 + 1] = F.py[p.a] + TIE - s * (1 - lift * 0.75) + w * 0.4; tmp[i * 3 + 2] = F.pz[p.a] + (l?.z ?? 0) + Math.cos(q) * s * lift - Math.sin(q) * w;
      }
      put(KNOT, tmp, 0.4, 0.15, 0, no, id * 3, 0.8);
    }
    this.fresh.clear();
    this.ends.forEach((id, i) => { const b = F.panels[id].b; stake(this.max + i, b, (F.px[b] - cam.x) ** 2 + (F.pz[b] - cam.z) ** 2); });
    vi = this.max * SV;
    for (const s of this.strips) put(STRIP, s.p, 1.3, STRIP_L, 0, no, 5, clamp01((14 - s.free) * 0.5));
    if (this.strips.length < this.drawn) P.fill(0, vi * 3);
    this.drawn = this.strips.length;
    if (poles || this.strips.length) { this.pos.needsUpdate = true; this.dat.needsUpdate = true; this.poles.instanceMatrix.needsUpdate = true; }
    this.group.visible = this.slot.size > 0 || this.strips.length > 0;
  }
  private drawn = 0;
  private tmp = new Float64Array(Math.max(M, KNOT) * 3);
}
