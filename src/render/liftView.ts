// Rope geometry and moving carriers for every lift on the hill.
import { THREE } from './tsl.ts';
import { Solid, cable, solid } from './solid.ts';
import { Folk } from './folk.ts';
import type { World } from '../world/world.ts';
import type { LiftDef, LiftKind } from '../world/layout.ts';
import { hash2 } from '../core/noise.ts';
import { clamp, lerp } from '../core/math.ts';

type M4 = import('three/webgpu').Matrix4;
type Mesh = import('three/webgpu').Mesh;

export interface Gear { gauge: number; gap: number; drop: number; seats: number; pitch: number; term: number }
export const GEAR: Partial<Record<LiftKind, Gear>> = {
  quad: { gauge: 5.2, gap: 24, drop: 3.1, seats: 4, pitch: 0.56, term: 3.62 },
  double: { gauge: 4.2, gap: 17, drop: 2.8, seats: 2, pitch: 0.6, term: 3.3 },
  single: { gauge: 3.6, gap: 21, drop: 2.7, seats: 1, pitch: 0, term: 3.2 },
  gondola: { gauge: 5.6, gap: 62, drop: 3.35, seats: 6, pitch: 0.62, term: 3.9 },
  tbar: { gauge: 3.2, gap: 15, drop: 0, seats: 2, pitch: 0.9, term: 4.2 },
  tram: { gauge: 9, gap: 0, drop: 5.2, seats: 0, pitch: 0, term: 8.2 },
};

export interface Rope { x: Float32Array; y: Float32Array; z: Float32Array; n: number; len: number; step: number; up: number }
const STEP = 1.5;

export interface LiftLine {
  def: LiftDef;
  gear: Gear | null;
  /** plan length bottom to top */
  len: number;
  dx: number;
  dz: number;
  rx: number;
  rz: number;
  by: number;
  ty: number;
  rope: Rope | null;
  count: number;
  /** rope travel, metres */
  t: number;
  /** 0..1 how fast it is turning: closes, stops and starts ease through this */
  run: number;
  running: boolean;
  chairs: import('three/webgpu').InstancedMesh | null;
  folk: Folk | null;
  folkSki: Folk | null;
  still: Mesh[];
  towers: number[][];
  near: number;
}

function ropeFor(w: World, l: World['lifts'][number], g: Gear): Rope {
  const d = l.def, L = Math.hypot(d.top[0] - d.bottom[0], d.top[1] - d.bottom[1]), dx = (d.top[0] - d.bottom[0]) / L, dz = (d.top[1] - d.bottom[1]) / L, rx = -dz, rz = dx, hg = g.gauge / 2;
  const nodes: [number, number][] = [[0, w.baseH(d.bottom[0], d.bottom[1]) + g.term]];
  for (const t of l.towers) nodes.push([clamp((t[0] - d.bottom[0]) * dx + (t[1] - d.bottom[1]) * dz, 1, L - 1), t[3] - 0.25]);
  nodes.push([L, w.baseH(d.top[0], d.top[1]) + g.term]);
  // profile along the line, with a little sag in every span
  const prof = (s: number) => {
    let i = 0;
    while (i < nodes.length - 2 && nodes[i + 1][0] < s) i++;
    const a = nodes[i], b = nodes[i + 1], span = Math.max(0.1, b[0] - a[0]), u = clamp((s - a[0]) / span, 0, 1);
    return lerp(a[1], b[1], u) - 4 * u * (1 - u) * Math.min(9, (span * span) / 5200);
  };
  const P: [number, number, number][] = [];
  const line = (s: number, o: number) => P.push([d.bottom[0] + dx * s + rx * o, prof(s), d.bottom[1] + dz * s + rz * o]);
  for (let s = 0; s < L; s += 3) line(s, hg);
  for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; P.push([d.top[0] + dx * Math.sin(a) * hg + rx * Math.cos(a) * hg, prof(L), d.top[1] + dz * Math.sin(a) * hg + rz * Math.cos(a) * hg]); }
  for (let s = L - 3; s > 0; s -= 3) line(s, -hg);
  for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; P.push([d.bottom[0] - dx * Math.sin(a) * hg - rx * Math.cos(a) * hg, prof(0), d.bottom[1] - dz * Math.sin(a) * hg - rz * Math.cos(a) * hg]); }
  // resample evenly so carriers index straight in
  const S = [0];
  for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1], P[i][2] - P[i - 1][2]));
  const T = S[S.length - 1], n = Math.floor(T / STEP), R: Rope = { x: new Float32Array(n + 1), y: new Float32Array(n + 1), z: new Float32Array(n + 1), n, len: T, step: T / n, up: 0 };
  let i = 0;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * T;
    while (i < S.length - 2 && S[i + 1] < s) i++;
    const u = clamp((s - S[i]) / (S[i + 1] - S[i] || 1), 0, 1);
    R.x[k] = lerp(P[i][0], P[i + 1][0], u); R.y[k] = lerp(P[i][1], P[i + 1][1], u); R.z[k] = lerp(P[i][2], P[i + 1][2], u);
  }
  // arc length to the top wheel
  let c = 0;
  for (let k = 1; k <= n; k++) { c += R.step; if ((R.x[k] - d.bottom[0]) * dx + (R.z[k] - d.bottom[1]) * dz >= L - 0.6) break; }
  R.up = c;
  return R;
}

function carrier(kind: LiftKind): Solid {
  const s = new Solid(), F = 0x59656b, C = 0x23353d;
  if (kind === 'quad' || kind === 'double' || kind === 'single') {
    const n = GEAR[kind]!.seats, w = kind === 'single' ? 0.62 : n * GEAR[kind]!.pitch + 0.14, old = kind !== 'quad', D = GEAR[kind]!.drop;
    const col = old ? 0x7a2f24 : F;
    // hanger, from the grip on the rope to the frame
    s.paint(old ? 0x3a454b : 0x59656b, { snow: 0.3, gloss: 0.3 }).bar([0, D, 0], [0, D - 0.35, 0], 0.09).bar([0, D - 0.3, 0], [0, 1.15, -0.42], 0.038).bar([0, 1.15, -0.42], [-w / 2, 0.95, -0.42], 0.03).bar([0, 1.15, -0.42], [w / 2, 0.95, -0.42], 0.03);
    s.paint(0x20282c).push().move(0, D - 0.08, 0).box(0.16, 0.2, 0.5).pop();
    for (const x of [-w / 2, w / 2]) s.paint(col, { gloss: 0.3, snow: 0.2 }).bar([x, 0.95, -0.42], [x, 0.02, -0.3], 0.028).bar([x, 0.02, -0.3], [x, 0.0, 0.24], 0.028).bar([x, 0.3, -0.33], [x, 0.3, 0.18], 0.022);
    if (old) for (let i = 0; i < 4; i++) { s.paint(0x8a6a48, { snow: 0.35 }).push().move(0, -0.045, -0.22 + i * 0.135).box(w, 0.04, 0.11).pop(); if (i < 3) s.push().move(0, 0.2 + i * 0.17, -0.36 - i * 0.02).tilt(-0.12).box(w, 0.12, 0.035).pop(); }
    else { s.paint(C, { snow: 0.3 }).push().move(0, -0.1, -0.03).box(w, 0.1, 0.52).pop().push().move(0, 0.08, -0.35).tilt(-0.14).box(w, 0.6, 0.08).pop(); }
    if (kind !== 'single') {
      // safety bar, footrest
      s.paint(col, { gloss: 0.4, snow: 0.1 }).bar([-w / 2, 0.5, -0.36], [-w / 2, 0.33, 0.52], 0.02).bar([w / 2, 0.5, -0.36], [w / 2, 0.33, 0.52], 0.02).bar([-w / 2, 0.33, 0.52], [w / 2, 0.33, 0.52], 0.026);
      if (!old) s.bar([-w * 0.22, 0.33, 0.52], [-w * 0.22, -0.5, 0.62], 0.016).bar([w * 0.22, 0.33, 0.52], [w * 0.22, -0.5, 0.62], 0.016).bar([-w * 0.42, -0.5, 0.62], [w * 0.42, -0.5, 0.62], 0.022);
    }
  } else if (kind === 'gondola' || kind === 'tram') {
    const T = kind === 'tram', W = T ? 4 : 2, D = T ? 6.4 : 2.1, H = T ? 2.9 : 2.15, dr = GEAR[kind]!.drop, col = T ? 0xc93b22 : 0xe8641b;
    s.paint(0x3a454b, { snow: 0.4 }).bar([0, dr, 0], [0, H, 0], T ? 0.16 : 0.07);
    if (T) s.push().move(0, dr - 0.1, 0).box(0.4, 0.35, 4.4).pop(); else s.push().move(0, dr - 0.08, 0).box(0.2, 0.22, 0.8).pop();
    s.paint(col, { gloss: 0.6, snow: 0.05 }).box(W, T ? 1.05 : 0.8, D, -0.08).box(W, 0.22, D, H - 0.26);
    s.paint(0x1b2429, { snow: 0 }).push().move(0, 0.02, 0).box(W - 0.12, 0.03, D - 0.12).pop();
    s.paint(0x24323a, { gloss: 0.5, snow: 0.05 });
    const z0 = T ? 1.0 : 0.72, zt = H - 0.24;
    for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) for (const z of T ? [-3.1, -1.05, 1.05, 3.1] : [-1, 1]) s.push().move(x, z0, z).box(0.08, zt - z0, 0.08).pop();
    s.paint(0xeef3f5, { snow: 1 }).push().move(0, H - 0.04, 0).box(W + 0.12, 0.16, D + 0.12).pop();
    if (!T) { s.paint(0x3b2f28, { snow: 0 }).push().move(0, 0.42, -0.78).box(W - 0.2, 0.08, 0.42).pop().push().move(0, 0.42, 0.78).box(W - 0.2, 0.08, 0.42).pop(); s.paint(0x9aa7ad).push().move(W / 2 + 0.06, 0.3, 0).box(0.05, 0.9, 0.9).pop(); }
  } else if (kind === 'tbar') {
    s.paint(0x3a454b).push().move(0, 0, 0).box(0.14, 0.2, 0.34, -0.2).pop().paint(0x22292d).push().move(0, -0.42, 0).ball(0.17, 0, 7).pop();
  }
  return s;
}

/** Station: drive housing over the wheel, posts, ramp boards. */
function station(kind: LiftKind, g: Gear, top: boolean): Solid {
  const s = new Solid(), r = g.gauge / 2, H = g.term;
  s.paint(0x3a454b).tube(0.34, 0.3, H + 0.4, 10, -1).paint(0x59656b, { gloss: 0.4 }).push().move(0, H - 0.1, 0).tube(r, r, 0.16, 26).pop();
  if (kind === 'quad') { s.paint(0x18444f, { snow: 1, gloss: 0.4 }).push().move(0, H + 0.55, -3.5).box(g.gauge + 1.6, 1.35, 12.5).pop(); s.paint(0xf4f8f8, { snow: 1 }).push().move(0, H + 1.9, -3.5).box(g.gauge + 1.4, 0.24, 12.3).pop(); s.paint(0x3a454b); for (const z of [-8.2, 1.4]) s.push().move(0, -1, z).tube(0.3, 0.3, H + 1.7, 8).pop(); }
  else if (kind === 'gondola' || kind === 'tram') {
    const W = g.gauge + (kind === 'tram' ? 7 : 5), D = kind === 'tram' ? 18 : 15, HH = kind === 'tram' ? 11 : 6.2;
    s.paint(0x44525a);
    for (const x of [-W / 2, W / 2]) { s.push().move(x, -1.2, 2).box(0.4, HH + 1.2, D - 4).pop(); s.paint(0x2a3a44, { glow: 0.9, gloss: 1, snow: 0 }).push().move(x, 1.6, 2).box(0.46, HH - 3, D - 6).pop().paint(0x44525a); }
    s.push().move(0, -1.2, D / 2).box(W, HH + 1.2, 0.4).pop();
    s.paint(0x33393c, { snow: 1 }).push().move(0, 0, 1).turn(Math.PI / 2).gable(D, W, 2.6, 1, HH, 0.4).paint(0xf1f5f8, { snow: 1 }).gable(D - 0.3, W - 0.3, 2.6, 1, HH + 0.45, 0.45).pop();
    s.paint(0xe8641b, { snow: 0.2 }).push().move(0, HH - 0.9, -D / 2 + 3).box(W, 0.9, 0.25).pop();
  } else { s.paint(kind === 'tbar' ? 0x3a454b : 0x7a2f24, { snow: 0.9 }).push().move(0, H + 0.25, 0).box(0.7, 0.5, g.gauge * 0.9).pop(); }
  // operator's shack
  if (kind !== 'tram' && kind !== 'gondola') { s.paint(top ? 0x4a5a58 : 0x6a2c22).push().move(-r - 3.6, 0, -2).box(2.4, 2.5, 2.4, -0.4).paint(0x2a3a44, { glow: 1, gloss: 1, snow: 0 }).push().move(1.21, 1, 0).box(0.05, 0.9, 1.5).pop().push().move(0, 1, -1.21).box(1.5, 0.9, 0.05).pop().paint(0xeef3f5, { snow: 1 }).box(2.9, 0.34, 2.9, 2.1).pop(); }
  return s;
}

function tower(s: Solid, t: number[], yaw: number, g: Gear, kind: LiftKind) {
  const H = t[3] - t[2], w = g.gauge / 2, old = kind === 'double' || kind === 'single';
  s.reset().move(t[0], t[2] - 1.2, t[1]).turn(yaw);
  if (kind === 'tram') {
    for (const [x, z] of [[-3, -3], [3, -3], [3, 3], [-3, 3]] as const) s.paint(0x59656b).bar([x * 1.5, 0, z * 1.5], [x * 0.5, H + 1, z * 0.5], 0.28);
    for (let y = 4; y < H; y += 7) { const k = lerp(1.5, 0.5, y / H) * 3; s.push().move(0, y, 0).paint(0x59656b).box(k * 2, 0.18, 0.18).box(0.18, 0.18, k * 2).pop(); }
    s.paint(0xc93b22, { snow: 1 }).push().move(0, H + 1, 0).box(g.gauge + 2.4, 0.5, 0.9).pop();
    return;
  }
  s.paint(old ? 0x5b6a62 : 0x8c979c, { gloss: 0.25, snow: 0.2 }).tube(0.42, 0.28, H + 1.25, 10);
  s.paint(old ? 0x5b6a62 : 0x59656b, { snow: 1 }).push().move(0, H + 0.95, 0).box(g.gauge + 0.8, 0.3, 0.36).pop();
  // sheave trains
  for (const x of [-w, w]) { s.paint(0x2b3439, { snow: 0.6 }).push().move(x, H + 0.72, 0).box(0.12, 0.2, 2.6).pop(); for (let k = -3; k <= 3; k++) s.paint(0x1c2225, { snow: 0 }).push().move(x + 0.02, H + 0.84, k * 0.38).tilt(0, Math.PI / 2).tube(0.16, 0.16, 0.07, 8, -0.035).pop(); }
  s.paint(0xe8641b, { snow: 0 }).push().move(0, 1.2, 0).tube(0.62, 0.62, 1.5, 10).pop();
  s.paint(0xf4f8f8, { snow: 0 }).push().move(0, 3.4, 0.36).box(0.42, 0.42, 0.04).pop();
}

export class LiftView {
  group = new THREE.Group();
  lines: LiftLine[] = [];
  private w: World;
  private m = new THREE.Matrix4();
  private q = new THREE.Matrix4();
  time = 0;
  wind = 3;
  windYaw = 0;
  belt: Mesh | null = null;

  constructor(w: World) {
    this.w = w;
    for (const l of w.lifts) {
      const d = l.def, L = Math.hypot(d.top[0] - d.bottom[0], d.top[1] - d.bottom[1]), dx = (d.top[0] - d.bottom[0]) / L, dz = (d.top[1] - d.bottom[1]) / L, gear = GEAR[d.kind] ?? null;
      const line: LiftLine = { def: d, gear, len: L, dx, dz, rx: -dz, rz: dx, by: l.by, ty: l.ty, rope: null, count: 0, t: hash2(d.bottom[0], d.bottom[1]) * 900, run: 1, running: true, chairs: null, folk: null, folkSki: null, still: [], towers: l.towers, near: 1e9 };
      if (gear) {
        const R = (line.rope = ropeFor(w, l, gear)), yaw = Math.atan2(dx, dz);
        const t = new Solid();
        for (const q of l.towers) tower(t, q, yaw, gear, d.kind);
        for (const [e, end] of [[d.bottom, false], [d.top, true]] as const) { t.reset(); const st = station(d.kind, gear, end); this.still_(line, st, e[0], w.baseH(e[0], e[1]), e[1], end ? yaw : yaw + Math.PI); }
        const o = l.towers[l.towers.length >> 1] ?? [d.bottom[0], d.bottom[1], l.by];
        const tm = new THREE.Mesh(t.build({ x: o[0], y: o[2], z: o[1] }), solid());
        tm.position.set(o[0], o[2], o[1]);
        this.group.add(tm);
        line.still.push(tm);
        const pts: { x: number; y: number; z: number }[] = [];
        for (let k = 0; k <= R.n; k += 2) pts.push({ x: R.x[k], y: R.y[k], z: R.z[k] });
        pts.push({ x: R.x[0], y: R.y[0], z: R.z[0] });
        const c = cable([pts], d.kind === 'tram' ? 0.045 : 0.024);
        this.group.add(c);
        line.still.push(c);
        line.count = d.kind === 'tram' ? 2 : Math.max(2, Math.round(R.len / gear.gap));
        line.chairs = new THREE.InstancedMesh(carrier(d.kind).build(), solid(), line.count);
        line.chairs.frustumCulled = false;
        this.group.add(line.chairs);
        if (d.kind === 'quad' || d.kind === 'double' || d.kind === 'single') {
          line.folk = new Folk('sit', false, 120, line.count); line.folkSki = new Folk('sit', true, 120, line.count + 7);
          this.group.add(line.folk.mesh, line.folkSki.mesh);
        } else if (d.kind === 'tbar') { line.folk = new Folk('stand', false, 60, 5); line.folkSki = new Folk('stand', true, 60, 9); this.group.add(line.folk.mesh, line.folkSki.mesh); }
      } else if (d.kind === 'carpet') this.carpet(line);
      this.lines.push(line);
    }
  }
  private still_(line: LiftLine, s: Solid, x: number, y: number, z: number, yaw: number) {
    const m = new THREE.Mesh(s.build(), solid());
    m.position.set(x, y, z);
    m.rotation.y = yaw + Math.PI;
    this.group.add(m);
    line.still.push(m);
  }
  private carpet(l: LiftLine) {
    const s = new Solid(), w = this.w, n = Math.ceil(l.len / 4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * l.len, b = ((i + 1) / n) * l.len, P = (d: number, o: number, h: number): [number, number, number] => { const x = l.def.bottom[0] + l.dx * d + l.rx * o, z = l.def.bottom[1] + l.dz * d + l.rz * o; return [x - l.def.bottom[0], w.heightAt(l.def.bottom[0] + l.dx * d, l.def.bottom[1] + l.dz * d) + h - l.by, z - l.def.bottom[1]]; };
      s.paint(0x23282b, { snow: 0.12 }).face(P(a, -0.42, 0.06), P(b, -0.42, 0.06), P(b, 0.42, 0.06), P(a, 0.42, 0.06));
      for (const o of [-0.5, 0.5]) { const k = Math.sign(o); s.paint(0xe8641b, { snow: 0.7 }).face(P(a, o + 0.1 * -k, 0.16), P(b, o + 0.1 * -k, 0.16), P(b, o + 0.14 * k, 0.16), P(a, o + 0.14 * k, 0.16)); s.face(P(a, o + 0.14 * k, 0.16), P(b, o + 0.14 * k, 0.16), P(b, o + 0.14 * k, -0.4), P(a, o + 0.14 * k, -0.4)); }
      if (i % 3 === 0) s.paint(0x59656b).bar(P(a, 0.8, -0.3), P(a, 0.8, 1.2), 0.03).bar(P(a, 0.8, 1.2), P(b, 0.8, 1.2), 0.012);
    }
    const mt = solid(), m = new THREE.Mesh(s.build(), mt);
    m.position.set(l.def.bottom[0], l.by, l.def.bottom[1]);
    this.group.add(m);
    l.still.push(m);
    l.folkSki = new Folk('stand', true, 26, 3);
    this.group.add(l.folkSki.mesh);
  }

  line(id: string) { return this.lines.find((l) => l.def.id === id)!; }

  /** Carrier frame: +z along travel, +x to the rider's left, origin on the seat. */
  carrierAt(l: LiftLine, i: number, out: M4, swing = true): { s: number; up: boolean; k: number } {
    const R = l.rope!, g = l.gear!;
    let s: number;
    if (l.def.kind === 'tram') {
      // two cabins see-saw: one leaves as the other arrives, with a pause at the docks
      const cyc = R.up * 2 + 420, u = (l.t + (i ? cyc / 2 : 0)) % cyc, half = cyc / 2, w = u < half ? u : cyc - u;
      const v = clamp((w - 105) / (half - 210), 0, 1), e = v * v * (3 - 2 * v);
      s = e * (R.up - 1);
      if (i) { const y0 = this.sample(R, s); this.frame(out, y0.x - l.rx * g.gauge, y0.y - g.drop, y0.z - l.rz * g.gauge, l.dx, l.dz, 0, 0); return { s, up: u < half, k: e }; }
    } else s = (l.t + (i / l.count) * R.len) % R.len;
    const p = this.sample(R, s), up = s < R.up;
    let hx: number, hz: number;
    if (l.def.kind === 'tram') { hx = l.dx; hz = l.dz; }
    else {
      const a = this.sample(R, s + 1.2), b = this.sample(R, s - 1.2);
      hx = a.x - b.x; hz = a.z - b.z;
      const hl = Math.hypot(hx, hz) || 1;
      hx /= hl; hz /= hl;
    }
    const h = hash2(i, l.count), t = this.time;
    const amp = swing ? 0.016 + this.wind * 0.0042 : 0;
    const pitch = Math.sin(t * 1.35 + h * 20) * amp * 1.2 + (l.def.kind === 'tbar' ? 0 : 0.02), roll = Math.sin(t * 0.9 + h * 9) * amp + this.wind * 0.004 * Math.sin(this.windYaw - Math.atan2(hx, -hz));
    this.frame(out, p.x, p.y, p.z, hx, hz, pitch, roll);
    if (g.drop) out.multiply(this.q.makeTranslation(0, -g.drop, 0));
    return { s, up, k: clamp(s / R.up, 0, 1) };
  }
  private frame(out: M4, x: number, y: number, z: number, hx: number, hz: number, pitch: number, roll: number) {
    out.makeRotationFromEuler(new THREE.Euler(pitch, Math.atan2(hx, hz), roll, 'YXZ'));
    out.setPosition(x, y, z);
  }
  private sp = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
  private si = 0;
  sample(R: Rope, s: number) {
    const o = this.sp[(this.si = (this.si + 1) % 3)], f = ((((s / R.len) % 1) + 1) % 1) * R.n, i = Math.min(R.n - 1, Math.floor(f)), u = f - i;
    o.x = lerp(R.x[i], R.x[i + 1], u); o.y = lerp(R.y[i], R.y[i + 1], u); o.z = lerp(R.z[i], R.z[i + 1], u);
    return o;
  }

  /** `busy` 0..1 fills chairs; `skip` keeps the hero's own carrier free of extras. */
  update(dt: number, cam: { x: number; y: number; z: number }, busy: number, skip: { id: string; i: number } | null) {
    this.time += dt;
    for (const l of this.lines) {
      l.run += ((l.running ? 1 : 0) - l.run) * Math.min(1, dt * 0.8);
      l.t += dt * l.def.speed * l.run;
      // distance from the camera to the line
      const px = cam.x - l.def.bottom[0], pz = cam.z - l.def.bottom[1], a = clamp(px * l.dx + pz * l.dz, 0, l.len), D = (l.near = Math.hypot(px - l.dx * a, pz - l.dz * a));
      const vis = D < 3600;
      for (const m of l.still) m.visible = vis;
      if (l.def.kind === 'carpet') { this.carpetFolk(l, D, busy); continue; }
      if (!l.chairs) continue;
      l.chairs.visible = D < 1500;
      const people = D < 420 && busy > 0.02;
      if (l.folk) { l.folk.begin(); l.folkSki!.begin(); }
      if (l.chairs.visible) {
        let n = 0;
        for (let i = 0; i < l.count; i++) {
          const c = this.carrierAt(l, i, this.m, D < 300);
          // past here a chair is smaller than a pixel
          if (l.def.kind !== 'tram' && (this.m.elements[12] - cam.x) ** 2 + (this.m.elements[14] - cam.z) ** 2 > 900 * 900) continue;
          l.chairs.setMatrixAt(n++, this.m);
          if (!people || !l.folk || !c.up || (skip && skip.id === l.def.id && skip.i === i)) continue;
          const g = l.gear!, e = this.m.elements;
          if ((e[12] - cam.x) ** 2 + (e[14] - cam.z) ** 2 > 380 * 380) continue;
          const lap = Math.floor((l.t + (i / l.count) * l.rope!.len) / l.rope!.len);
          for (let k = 0; k < g.seats; k++) {
            if (hash2(i * 9 + k, lap * 3 + l.count) > busy * (k < 2 ? 1.1 : 0.7)) continue;
            const f = hash2(i + k * 31, lap + 5) < 0.55 ? l.folkSki! : l.folk;
            if (l.def.kind === 'tbar') {
              const x = e[12] + (k ? 0.34 : -0.34) * l.rx - l.dx * 1.5, z = e[14] + (k ? 0.34 : -0.34) * l.rz - l.dz * 1.5;
              this.q.makeRotationY(Math.atan2(l.dx, l.dz)).setPosition(x, this.w.heightAt(x, z), z);
            } else this.q.multiplyMatrices(this.m, new THREE.Matrix4().makeTranslation((k - (g.seats - 1) / 2) * g.pitch, 0, 0));
            f.put(this.q, i * 17 + k * 3 + lap * 101);
          }
        }
        l.chairs.count = n;
        l.chairs.instanceMatrix.needsUpdate = true;
      }
      if (l.folk) { l.folk.end(); l.folkSki!.end(); }
    }
  }
  private carpetFolk(l: LiftLine, D: number, busy: number) {
    const f = l.folkSki!;
    f.begin();
    if (D < 350 && busy > 0.02) for (let i = 0; i < 22; i++) {
      if (hash2(i, 77) > busy) continue;
      const s = (l.t + i * 11.2) % (l.len - 3), x = l.def.bottom[0] + l.dx * s, z = l.def.bottom[1] + l.dz * s;
      this.q.makeRotationY(Math.atan2(l.dx, l.dz)).setPosition(x, this.w.heightAt(x, z) + 0.07, z);
      const k = i % 3 ? 0.72 : 1;
      f.put(this.q.multiply(new THREE.Matrix4().makeScale(k, k, k)), i);
    }
    f.end();
  }
}
