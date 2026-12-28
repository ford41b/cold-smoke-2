// Low-poly building kit for everything man-made: vertex-coloured solids that
// collect snow on their top faces and light up at dusk.
import { T, THREE, type Node } from './tsl.ts';
import { U, TEX, finish, lit, mat, terrainSun, treeShadow, riderShadow } from './shade.ts';

const { attribute, positionWorld, normalWorld, vec3, float, mix, clamp, smoothstep, normalize, max, dot, cameraPosition, length, instancedBufferAttribute, uniform, varying, fract, sin, step } = T;

export const night = uniform(0);
export const lin = (c: number): [number, number, number] => {
  const f = (v: number) => Math.pow(v / 255, 2.2);
  return [f((c >> 16) & 255), f((c >> 8) & 255), f(c & 255)];
};

/** Material flags per vertex: x = snow catch, y = glow at night, z = gloss */
export interface Look { snow?: number; glow?: number; gloss?: number }

export class Solid {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  flag: number[] = [];
  idx: number[] = [];
  private m = new THREE.Matrix4();
  private stack: InstanceType<typeof THREE.Matrix4>[] = [];
  private nm = new THREE.Matrix3();
  private v = new THREE.Vector3();
  color: [number, number, number] = [1, 1, 1];
  look: Look = {};

  paint(c: number, look: Look = {}) { this.color = lin(c); this.look = look; return this; }
  push() { this.stack.push(this.m.clone()); return this; }
  pop() { this.m.copy(this.stack.pop()!); return this; }
  reset() { this.m.identity(); return this; }
  move(x: number, y: number, z: number) { this.m.multiply(new THREE.Matrix4().makeTranslation(x, y, z)); return this; }
  turn(y: number) { this.m.multiply(new THREE.Matrix4().makeRotationY(y)); return this; }
  tilt(x: number, z = 0) { this.m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, 0, z))); return this; }
  scale(x: number, y = x, z = x) { this.m.multiply(new THREE.Matrix4().makeScale(x, y, z)); return this; }

  private vert(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    const i = this.pos.length / 3;
    this.v.set(x, y, z).applyMatrix4(this.m);
    this.pos.push(this.v.x, this.v.y, this.v.z);
    this.v.set(nx, ny, nz).applyMatrix3(this.nm.getNormalMatrix(this.m)).normalize();
    this.nor.push(this.v.x, this.v.y, this.v.z);
    this.col.push(...this.color);
    this.flag.push(this.look.snow ?? 0.6, this.look.glow ?? 0, this.look.gloss ?? 0);
    return i;
  }
  /** flat polygon, counter-clockwise from outside */
  face(...p: [number, number, number][]) {
    const a = p[0], b = p[1], c = p[2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
    const i = p.map((q) => this.vert(q[0], q[1], q[2], nx / l, ny / l, nz / l));
    for (let k = 1; k < i.length - 1; k++) this.idx.push(i[0], i[k], i[k + 1]);
    return this;
  }
  /** box centred on x/z with its base at y=0 */
  box(w: number, h: number, d: number, y = 0) {
    const x = w / 2, z = d / 2, a = y, b = y + h;
    this.face([-x, a, z], [x, a, z], [x, b, z], [-x, b, z]);
    this.face([x, a, -z], [-x, a, -z], [-x, b, -z], [x, b, -z]);
    this.face([x, a, z], [x, a, -z], [x, b, -z], [x, b, z]);
    this.face([-x, a, -z], [-x, a, z], [-x, b, z], [-x, b, -z]);
    this.face([-x, b, z], [x, b, z], [x, b, -z], [-x, b, -z]);
    this.face([-x, a, -z], [x, a, -z], [x, a, z], [-x, a, z]);
    return this;
  }
  /** upright tube, optionally tapered */
  tube(r0: number, r1: number, h: number, n = 8, y = 0, cap = true) {
    const ring: [number, number][] = [];
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; ring.push([Math.cos(a), Math.sin(a)]); }
    const slope = (r0 - r1) / h, l = Math.hypot(1, slope);
    const a = ring.map(([c, s]) => this.vert(c * r0, y, s * r0, c / l, slope / l, s / l)), b = ring.map(([c, s]) => this.vert(c * r1, y + h, s * r1, c / l, slope / l, s / l));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.idx.push(a[i], b[i], a[j], a[j], b[i], b[j]); }
    if (cap) { const t = ring.map(([c, s]) => this.vert(c * r1, y + h, s * r1, 0, 1, 0)); for (let i = 1; i < n - 1; i++) this.idx.push(t[0], t[i + 1], t[i]); }
    return this;
  }
  /** round bar between two points */
  bar(a: [number, number, number], b: [number, number, number], r: number, n = 6) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), L = d.length();
    this.push();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    this.m.multiply(new THREE.Matrix4().compose(A, q, new THREE.Vector3(1, 1, 1)));
    this.tube(r, r, L, n);
    return this.pop();
  }
  ball(r: number, y = 0, n = 8, sy = 1) {
    const rows: number[][] = [];
    const m = Math.max(3, n >> 1);
    for (let j = 0; j <= m; j++) {
      const p = (j / m) * Math.PI, row: number[] = [];
      for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, s = Math.sin(p); const nx = Math.cos(a) * s, ny = Math.cos(p), nz = Math.sin(a) * s; row.push(this.vert(nx * r, y + ny * r * sy, nz * r, nx, ny / sy, nz)); }
      rows.push(row);
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1]; this.idx.push(a, b, c, b, d, c); }
    return this;
  }
  /** gable block: ridge along x */
  gable(w: number, d: number, h: number, over = 0.6, y = 0, thick = 0.25) {
    const x = w / 2 + over, z = d / 2 + over, k = h / (d / 2), dy = over * k;
    const e = y - dy, r = y + h;
    this.face([-x, e, z], [x, e, z], [x, r, 0], [-x, r, 0]);
    this.face([x, e, -z], [-x, e, -z], [-x, r, 0], [x, r, 0]);
    this.face([-x, e - thick, z], [x, e - thick, z], [x, e, z], [-x, e, z]);
    this.face([x, e - thick, -z], [-x, e - thick, -z], [-x, e, -z], [x, e, -z]);
    this.face([x, e - thick, z], [x, r - thick, 0], [x, r, 0], [x, e, z]); this.face([x, r - thick, 0], [x, e - thick, -z], [x, e, -z], [x, r, 0]);
    this.face([-x, r - thick, 0], [-x, e - thick, z], [-x, e, z], [-x, r, 0]); this.face([-x, e - thick, -z], [-x, r - thick, 0], [-x, r, 0], [-x, e, -z]);
    this.face([x, e - thick, z], [-x, e - thick, z], [-x, r - thick, 0], [x, r - thick, 0]); this.face([-x, e - thick, -z], [x, e - thick, -z], [x, r - thick, 0], [-x, r - thick, 0]);
    return this;
  }
  /** triangular end walls under a gable */
  gableEnds(w: number, d: number, h: number, y: number) {
    const x = w / 2, z = d / 2;
    this.face([x, y, z], [x, y, -z], [x, y + h, 0]);
    this.face([-x, y, -z], [-x, y, z], [-x, y + h, 0]);
    return this;
  }
  get empty() { return this.idx.length === 0; }
  /** Bake relative to an origin so far-away coordinates keep their precision. */
  build(o?: { x: number; y: number; z: number }): import('three/webgpu').BufferGeometry {
    const g = new THREE.BufferGeometry(), p = new Float32Array(this.pos);
    if (o) for (let i = 0; i < p.length; i += 3) { p[i] -= o.x; p[i + 1] -= o.y; p[i + 2] -= o.z; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('flag', new THREE.BufferAttribute(new Float32Array(this.flag), 3));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.idx), 1) : new THREE.BufferAttribute(new Uint16Array(this.idx), 1));
    g.computeBoundingSphere();
    return g;
  }
}

const snowLook = (N: Node, k: Node, alb: Node): Node => {
  const n = TEX.noise.sample(positionWorld.xz.mul(0.55)).b;
  return mix(alb, vec3(0.86, 0.9, 0.95), smoothstep(0.42, 0.66, N.y.add(n.sub(0.5).mul(0.35))).mul(k));
};

/** Shared material for static props. */
let solidMat: any = null;
export function solid(): any {
  if (solidMat) return solidMat;
  const c = attribute('color', 'vec3'), f = attribute('flag', 'vec3');
  solidMat = mat(shade(c, f), { side: THREE.FrontSide });
  return solidMat;
}
function shade(c: Node, f: Node, tint?: Node): Node {
  const N = normalize(normalWorld), wp = positionWorld;
  const alb0 = tint ? c.mul(tint) : c;
  const grain = TEX.noise.sample(wp.xy.add(wp.zz.mul(0.7)).mul(0.33)).b.sub(0.5).mul(0.22);
  const alb = snowLook(N, f.x.mul(clamp(float(1).sub(U.wet.mul(0.5)), 0, 1)), alb0.mul(float(1).add(grain)));
  const vis = terrainSun(wp).mul(float(1).sub(treeShadow(wp).mul(0.7))).mul(float(1).sub(riderShadow(wp).mul(0.8)));
  let col = lit(alb, N, vis, 0.05);
  const V = normalize(cameraPosition.sub(wp)), H = normalize(V.add(U.sunDir));
  col = col.add(U.sunCol.mul(T.pow(max(dot(N, H), 0), 60).mul(f.z).mul(vis)));
  col = col.add(mix(U.skyHor, U.skyZen, clamp(N.y, 0, 1)).mul(f.z).mul(T.pow(float(1).sub(max(dot(N, V), 0)), 3)).mul(0.5));
  // windows and lamps come on in the evening
  col = mix(col, vec3(2.4, 1.35, 0.52), f.y.mul(clamp(night.add(U.cloud.mul(0.18)), 0, 1)).mul(0.85));
  return finish(col, wp);
}
/** Instanced variant with a per-instance tint. */
export function solidInstanced(tint: InstanceType<typeof THREE.InstancedBufferAttribute> | null): any {
  const c = attribute('color', 'vec3'), f = attribute('flag', 'vec3');
  // only parts painted white take the tint
  const t = tint ? varying(instancedBufferAttribute(tint)) : null;
  const w = step(0.97, c.x.mul(c.y).mul(c.z));
  return mat(shade(t ? mix(c, t, w) : c, f), {});
}

/** Cables: camera-facing ribbons that never fall below a pixel wide. */
export function cable(lines: { x: number; y: number; z: number }[][], r = 0.025, color = 0x15191c): import('three/webgpu').Mesh {
  const P: number[] = [], D: number[] = [], S: number[] = [], I: number[] = [];
  const o = lines[0][0];
  for (const L of lines) {
    const b = P.length / 3;
    L.forEach((p, i) => {
      const a = L[Math.max(0, i - 1)], c = L[Math.min(L.length - 1, i + 1)], l = Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z) || 1;
      for (const s of [-1, 1]) { P.push(p.x - o.x, p.y - o.y, p.z - o.z); D.push((c.x - a.x) / l, (c.y - a.y) / l, (c.z - a.z) / l); S.push(s); }
      if (i) { const k = b + i * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('dir', new THREE.BufferAttribute(new Float32Array(D), 3));
  g.setAttribute('side', new THREE.BufferAttribute(new Float32Array(S), 1));
  g.setIndex(P.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(I), 1) : new THREE.BufferAttribute(new Uint16Array(I), 1));
  g.computeBoundingSphere();
  const O = uniform(new THREE.Vector3(o.x, o.y, o.z)), wp = attribute('position', 'vec3').add(O);
  const toC = cameraPosition.sub(wp), d = length(toC), side = normalize(T.cross(attribute('dir', 'vec3'), toC));
  const w = max(float(r), d.mul(0.00095));
  const m = mat(null, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.positionNode = attribute('position', 'vec3').add(side.mul(attribute('side', 'float')).mul(w));
  const a = varying(clamp(float(r).div(w), 0.16, 1).mul(smoothstep(2600, 900, d)));
  m.fragmentNode = finish(vec3(...lin(color)).mul(U.ambUp.mul(0.6).add(U.sunCol.mul(0.25))), varying(wp), a);
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(o.x, o.y, o.z);
  mesh.renderOrder = 2;
  return mesh;
}
void fract; void sin;
