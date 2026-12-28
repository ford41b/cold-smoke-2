// Snow that remembers. Every pass of a board is stored as ribbon points for the
// session; two top-down render targets around the player turn them into relief.
import { T, THREE, type Node } from './tsl.ts';

const { attribute, uniform, vec4, vec2, float, smoothstep, abs, clamp, max } = T;

const CAP = 48000;
const STRIDE = 8; // x z nx nz halfWidth depth comp start
const CELL = 24;

export class Tracks {
  private p = new Float32Array(CAP * STRIDE);
  private prev = new Int32Array(CAP).fill(-1);
  private next = new Int32Array(CAP).fill(-1);
  private gen = new Uint32Array(CAP);
  private n = 0;
  private total = 0;
  private grid = new Map<number, number[]>();
  near: any;
  far: any;
  /** xz centre, 1/half size */
  uNear = uniform(new THREE.Vector4(0, 0, 1 / 18, 0));
  uFar = uniform(new THREE.Vector4(0, 0, 1 / 180, 0));
  nearHalf = 18;
  farHalf = 180;
  private pass = uniform(new THREE.Vector4(0, 0, 1, 1));
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private geo = new THREE.BufferGeometry();
  private aPos: InstanceType<typeof THREE.BufferAttribute>;
  private aDat: InstanceType<typeof THREE.BufferAttribute>;
  private maxQ = 5000;
  private farAt = { x: 1e9, z: 1e9, t: 0 };
  private farCount = -1;
  readonly nearTex: Node;
  readonly farTex: Node;

  constructor(size: number) {
    const o = { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false };
    this.near = new THREE.RenderTarget(size, size, o);
    this.far = new THREE.RenderTarget(size, size, o);
    this.nearTex = T.texture(this.near.texture);
    this.farTex = T.texture(this.far.texture);
    const Q = this.maxQ;
    this.aPos = new THREE.BufferAttribute(new Float32Array(Q * 4 * 3), 3);
    this.aDat = new THREE.BufferAttribute(new Float32Array(Q * 4 * 4), 4);
    this.aPos.setUsage(THREE.DynamicDrawUsage);
    this.aDat.setUsage(THREE.DynamicDrawUsage);
    const idx = new Uint16Array(Q * 6);
    for (let i = 0; i < Q; i++) idx.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6);
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo.setAttribute('position', this.aPos);
    this.geo.setAttribute('dat', this.aDat);
    const m = new THREE.NodeMaterial();
    const dat = attribute('dat', 'vec4');
    const pos = attribute('position', 'vec3');
    const c = pos.xy.sub(this.pass.xy).mul(this.pass.z);
    (m as any).vertexNode = vec4(c.x, c.y.negate(), 0.5, 1);
    const u = abs(dat.x);
    const inside = smoothstep(1.02, 0.72, u);
    const rim = smoothstep(0.85, 1.12, u).mul(smoothstep(1.6, 1.2, u));
    const depth = dat.y, comp = dat.z;
    (m as any).fragmentNode = vec4(clamp(depth.mul(inside).mul(2), 0, 1), clamp(comp.mul(inside), 0, 1), clamp(depth.mul(rim).mul(1.1).add(comp.mul(rim).mul(0.05)), 0, 1), max(inside, rim.mul(0.4)));
    m.depthTest = false;
    m.depthWrite = false;
    m.transparent = true;
    m.blending = THREE.CustomBlending;
    m.blendEquation = THREE.MaxEquation;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneFactor;
    m.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(this.geo, m);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    void vec2; void float;
  }

  clear() {
    this.n = this.total = 0;
    this.prev.fill(-1);
    this.next.fill(-1);
    this.grid.clear();
    this.last.clear();
    this.farCount = -1;
  }

  /** Append a point; start = true breaks the ribbon. */
  add(x: number, z: number, nx: number, nz: number, hw: number, depth: number, comp: number, start: boolean, from = -1): number {
    const i = this.n;
    const o = i * STRIDE, p = this.p;
    if (this.total >= CAP) {
      const oldKey = Math.floor(p[o + 1] / CELL) * 1024 + Math.floor(p[o] / CELL);
      const og = this.grid.get(oldKey);
      if (og) {
        const idx = og.indexOf(i);
        if (idx >= 0) og.splice(idx, 1);
        if (!og.length) this.grid.delete(oldKey);
      }
      const nx_ = this.next[i];
      if (nx_ >= 0 && this.prev[nx_] === i) { this.prev[nx_] = -1; p[nx_ * STRIDE + 7] = 1; }
      this.next[i] = -1;
    }
    const prevIdx = start ? -1 : from >= 0 ? from : i > 0 ? i - 1 : -1;
    const link = prevIdx >= 0 && prevIdx !== i ? prevIdx : -1;
    this.prev[i] = link;
    this.next[i] = -1;
    if (link >= 0) this.next[link] = i;
    this.gen[i] = ++this.total;
    p[o] = x; p[o + 1] = z; p[o + 2] = nx; p[o + 3] = nz; p[o + 4] = hw; p[o + 5] = depth; p[o + 6] = comp; p[o + 7] = link < 0 ? 1 : 0;
    const key = Math.floor(z / CELL) * 1024 + Math.floor(x / CELL);
    let g = this.grid.get(key);
    if (!g) this.grid.set(key, (g = []));
    g.push(i);
    this.n = (i + 1) % CAP;
    return i;
  }

  private fill(cx: number, cz: number, half: number): number {
    const p = this.p, P = this.aPos.array as Float32Array, D = this.aDat.array as Float32Array;
    let q = 0;
    const c0 = Math.floor((cx - half - 1) / CELL), c1 = Math.floor((cx + half + 1) / CELL), d0 = Math.floor((cz - half - 1) / CELL), d1 = Math.floor((cz + half + 1) / CELL);
    outer: for (let d = d0; d <= d1; d++)
      for (let c = c0; c <= c1; c++) {
        const g = this.grid.get(d * 1024 + c);
        if (!g) continue;
        for (let k = g.length - 1; k >= 0; k--) {
          const i = g[k];
          const o = i * STRIDE, pi = this.prev[i];
          if (pi < 0) continue;
          const a = pi * STRIDE;
          for (let e = 0; e < 2; e++) {
            const s = e ? o : a;
            const w = p[s + 4] * 1.6;
            for (let sd = 0; sd < 2; sd++) {
              const v = q * 4 + e * 2 + sd, sg = sd ? 1 : -1;
              P[v * 3] = p[s] + p[s + 2] * w * sg;
              P[v * 3 + 1] = p[s + 1] + p[s + 3] * w * sg;
              D[v * 4] = 1.6 * sg;
              D[v * 4 + 1] = p[s + 5];
              D[v * 4 + 2] = p[s + 6];
              D[v * 4 + 3] = w;
            }
          }
          if (++q >= this.maxQ) break outer;
        }
      }
    this.aPos.needsUpdate = true;
    this.aDat.needsUpdate = true;
    this.geo.setDrawRange(0, q * 6);
    return q;
  }

  /** Draw relief around the player. Call before the main render. */
  render(r: InstanceType<typeof THREE.WebGPURenderer>, x: number, z: number, now: number) {
    const oldA = r.getClearAlpha();
    const oldC = new THREE.Color();
    r.getClearColor(oldC);
    r.setClearColor(0x000000, 0);
    // snap to texels so relief does not shimmer
    const snap = (v: number, half: number, size: number) => { const t = (half * 2) / size; return Math.round(v / t) * t; };
    const nx = snap(x, this.nearHalf, this.near.width), nz = snap(z, this.nearHalf, this.near.width);
    this.uNear.value.set(nx, nz, 1 / this.nearHalf, 0);
    this.pass.value.copy(this.uNear.value);
    this.fill(nx, nz, this.nearHalf);
    r.setRenderTarget(this.near);
    r.render(this.scene, this.cam);
    const moved = Math.hypot(x - this.farAt.x, z - this.farAt.z);
    if (moved > 45 || (now - this.farAt.t > 1.5 && this.total !== this.farCount)) {
      const fx = snap(x, this.farHalf, this.far.width), fz = snap(z, this.farHalf, this.far.width);
      this.uFar.value.set(fx, fz, 1 / this.farHalf, 0);
      this.pass.value.copy(this.uFar.value);
      this.fill(fx, fz, this.farHalf);
      r.setRenderTarget(this.far);
      r.render(this.scene, this.cam);
      this.farAt = { x, z, t: now };
      this.farCount = this.total;
    }
    r.setRenderTarget(null);
    r.setClearColor(oldC, oldA);
  }

  sampleNear(wp: Node): Node {
    const uv = wp.xz.sub(this.uNear.xy).mul(this.uNear.z).mul(0.5).add(0.5);
    return this.nearTex.sample(uv);
  }
  nearMask(wp: Node): Node {
    const q = abs(wp.xz.sub(this.uNear.xy).mul(this.uNear.z));
    return smoothstep(1, 0.86, max(q.x, q.y));
  }
  sampleFar(wp: Node): Node {
    const uv = wp.xz.sub(this.uFar.xy).mul(this.uFar.z).mul(0.5).add(0.5);
    const q = abs(uv.sub(0.5));
    return this.farTex.sample(uv).mul(smoothstep(0.5, 0.45, max(q.x, q.y)));
  }
  private last = new Map<object, { x: number; z: number; on: boolean; idx: number; gen: number }>();
  /** Lay track for a rider when it has moved far enough. */
  lay(id: object, on: boolean, x: number, z: number, yaw: number, slip: number, edge: number, depth: number, comp: number) {
    let l = this.last.get(id);
    if (!l) this.last.set(id, (l = { x, z, on: false, idx: -1, gen: 0 }));
    if (!on) { l.on = false; return; }
    const d = Math.hypot(x - l.x, z - l.z);
    if (l.on && d < 0.24) return;
    const valid = l.idx >= 0 && this.gen[l.idx] === l.gen;
    const brk = !l.on || !valid || d > 4;
    // ribbon normal is perpendicular to travel
    let tx = x - l.x, tz = z - l.z;
    if (brk || d < 0.01) { tx = Math.sin(yaw + slip); tz = -Math.cos(yaw + slip); }
    const tl = Math.hypot(tx, tz) || 1;
    const sl = Math.min(1, Math.abs(Math.sin(slip)));
    const e = Math.min(1, Math.abs(edge) / 0.7);
    // a railed edge is a thin line; a skid sweeps the length of the board
    const hw = Math.max((1 - e) * 0.13 + e * 0.045 + depth * 0.45, sl * 0.7);
    l.idx = this.add(x, z, -tz / tl, tx / tl, hw, depth, comp, brk, l.idx);
    l.gen = this.gen[l.idx];
    l.x = x; l.z = z; l.on = true;
  }
}
