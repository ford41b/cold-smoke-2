// Forest: near trees are real branch geometry, the rest are impostors baked
// from that same geometry at start-up.
import { T, THREE, type Node } from './tsl.ts';
import { TEX, U, aimMask, finish, lit, maskNDC, mat, terrainSun, treeShadow } from './shade.ts';
import { mulberry32 } from '../core/noise.ts';
import type { TreeSet } from '../world/chunk.ts';
import type { Quality } from './engine.ts';

const { attribute, uniform, vec2, vec3, vec4, float, texture, mix, clamp, max, dot, normalize, smoothstep, cameraPosition, varying, sin, cos, fract, length, floor, uv, positionWorld, abs } = T;

type Geo = InstanceType<typeof THREE.BufferGeometry>;

/** Fir bough seen from above. R needle tone, G where snow settles, A cut-out. */
function boughTexture(): InstanceType<typeof THREE.CanvasTexture> {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S * 2;
  c.height = S;
  const g = c.getContext('2d')!;
  const r = mulberry32(8);
  const needle = (x: number, y: number, a: number, l: number, tone: number) => {
    g.strokeStyle = `rgb(${tone},0,${(r() * 80) | 0})`;
    g.lineWidth = 1.7;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  };
  const twig = (x: number, y: number, a: number, len: number) => {
    const n = Math.floor(len / 2.1);
    for (let i = 0; i < n; i++) {
      const t = i / n, px = x + Math.cos(a) * len * t, py = y + Math.sin(a) * len * t;
      const l = 11 * (1 - t * 0.55);
      const tone = 70 + r() * 120;
      needle(px, py, a + 0.75 + r() * 0.3, l, tone);
      needle(px, py, a - 0.75 - r() * 0.3, l, tone);
    }
  };
  // left tile: evergreen bough
  for (let i = 0; i < 26; i++) {
    const t = i / 26, x = 4 + t * 236, spread = Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.86)) * 86 + 10;
    twig(x, S / 2, 0.85 - t * 0.35, spread * (0.8 + r() * 0.35));
    twig(x, S / 2, -0.85 + t * 0.35, spread * (0.8 + r() * 0.35));
  }
  twig(4, S / 2, 0, 246);
  // right tile: bare branch
  g.save();
  g.translate(S, 0);
  const bare = (x: number, y: number, a: number, len: number, w: number, d: number) => {
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    g.strokeStyle = 'rgb(120,0,60)';
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    if (d > 0) for (let k = 0; k < 3; k++) bare(x + (ex - x) * (0.35 + k * 0.3), y + (ey - y) * (0.35 + k * 0.3), a + (r() < 0.5 ? -1 : 1) * (0.4 + r() * 0.5), len * 0.55, w * 0.6, d - 1);
  };
  bare(4, S / 2, 0, 230, 6, 3);
  g.restore();
  const im = g.getImageData(0, 0, S * 2, S);
  // snow settles in lumps along the bough
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < 90; i++) { const t = r(); blobs.push([12 + t * 220, S / 2 + (r() - 0.5) * 150 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.82)), 9 + r() * 20]); }
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S * 2; x++) {
      const o = (y * S * 2 + x) * 4;
      let s = 0;
      if (x < S) for (const [bx, by, br] of blobs) { const d = Math.hypot(x - bx, y - by) / br; if (d < 1) s = Math.max(s, 1 - d * d); }
      else s = 0.5;
      im.data[o + 1] = s * 255;
      // give snow its own soft silhouette
      if (x < S && s > 0.45) im.data[o + 3] = 255;
      if (im.data[o + 3] < 40) { im.data[o] = 110; }
    }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.premultiplyAlpha = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.flipY = false;
  return t;
}

interface B { P: number[]; N: number[]; T: number[]; I: number[] }
function card(b: B, base: [number, number, number], dir: number, len: number, wid: number, pitch: number, droop: number, tile: number, inner: number) {
  // two-segment bough: leaves the trunk, then sags
  const cx = Math.cos(dir), cz = Math.sin(dir), v0 = b.P.length / 3;
  let x = base[0], y = base[1], z = base[2], a = pitch;
  for (let s = 0; s <= 2; s++) {
    const t = s / 2;
    const w = wid * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)));
    for (const sd of [-1, 1]) {
      b.P.push(x - cz * w * sd * 0.5, y - Math.abs(sd) * w * 0.14, z + cx * w * sd * 0.5);
      const up = 0.72, l = Math.hypot(cx * 0.6 - cz * sd * 0.35, up, cz * 0.6 + cx * sd * 0.35);
      b.N.push((cx * 0.6 - cz * sd * 0.35) / l, up / l, (cz * 0.6 + cx * sd * 0.35) / l);
      b.T.push((tile + 0.01 + t * 0.98) / 2, sd < 0 ? 0.02 : 0.98, inner + (1 - inner) * t, 1);
    }
    x += cx * Math.cos(a) * len * 0.5; z += cz * Math.cos(a) * len * 0.5; y += Math.sin(a) * len * 0.5;
    a -= droop;
  }
  b.I.push(v0, v0 + 1, v0 + 2, v0 + 2, v0 + 1, v0 + 3, v0 + 2, v0 + 3, v0 + 4, v0 + 4, v0 + 3, v0 + 5);
}
function trunk(b: B, r0: number, r1: number, h: number, sides = 6) {
  const v0 = b.P.length / 3;
  for (let j = 0; j < 2; j++) for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * Math.PI * 2, r = j ? r1 : r0;
    b.P.push(Math.cos(a) * r, j * h, Math.sin(a) * r);
    b.N.push(Math.cos(a), 0, Math.sin(a));
    b.T.push(0, 0, 0.55, 0);
  }
  for (let i = 0; i < sides; i++) { const v = v0 + i; b.I.push(v, v + sides + 1, v + 1, v + 1, v + sides + 1, v + sides + 2); }
}
function build(kind: number): Geo {
  const b: B = { P: [], N: [], T: [], I: [] };
  const r = mulberry32(40 + kind * 7);
  if (kind <= 1) {
    trunk(b, 0.016, 0.004, 0.94);
    const layers = kind ? 12 : 13, R = kind ? 0.215 : 0.16;
    let da = 0;
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1), y = 0.1 + Math.pow(t, 0.92) * 0.84;
      const len = R * Math.pow(1 - t, 0.82) * (l === 0 ? 0.8 : 1) + 0.022;
      const n = t > 0.85 ? 4 : t > 0.5 ? 5 : 6;
      da += 0.55;
      for (let k = 0; k < n; k++) {
        const a = da + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
        card(b, [0, y + (r() - 0.5) * 0.02, 0], a, len * (0.85 + r() * 0.35), len * (0.95 + r() * 0.2), t > 0.8 ? 0.45 : 0.1 - (1 - t) * 0.22, 0.42 + r() * 0.2, 0, 0.32);
      }
    }
    card(b, [0, 0.92, 0], 0.3, 0.09, 0.035, 1.5, 0, 0, 0.8);
    card(b, [0, 0.92, 0], 1.9, 0.09, 0.035, 1.5, 0, 0, 0.8);
  } else if (kind === 2) {
    trunk(b, 0.02, 0.006, 0.8);
    for (let k = 0; k < 14; k++) card(b, [0, 0.2 + r() * 0.55, 0], r() * 6.28, 0.07 + r() * 0.1, 0.07, 0.2, 0.3, 1, 0.8);
  } else {
    trunk(b, 0.012, 0.004, 0.9);
    for (let k = 0; k < 26; k++) { const t = k / 26; card(b, [0, 0.3 + t * 0.58, 0], k * 2.4, 0.24 * (1 - t * 0.6), 0.2 * (1 - t * 0.5), 0.75, 0.12, 1, 0.9); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
  g.setAttribute('tc', new THREE.Float32BufferAttribute(b.T, 4));
  g.setIndex(b.I);
  return g;
}

class Inst {
  mesh: InstanceType<typeof THREE.Mesh>;
  g: InstanceType<typeof THREE.InstancedBufferGeometry>;
  a: InstanceType<typeof THREE.InstancedBufferAttribute>;
  b: InstanceType<typeof THREE.InstancedBufferAttribute>;
  cap: number;
  constructor(src: Geo, m: InstanceType<typeof THREE.NodeMaterial>, cap: number) {
    this.cap = cap;
    this.g = new THREE.InstancedBufferGeometry();
    this.g.setIndex(src.index);
    for (const k of Object.keys(src.attributes)) this.g.setAttribute(k, src.attributes[k]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.a.setUsage(THREE.DynamicDrawUsage);
    this.b.setUsage(THREE.DynamicDrawUsage);
    this.g.setAttribute('iA', this.a);
    this.g.setAttribute('iB', this.b);
    this.g.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  fill(src: Float32Array, pick: (kind: number) => boolean, load?: (x: number, z: number) => number) {
    const A = this.a.array as Float32Array, B_ = this.b.array as Float32Array;
    let n = 0;
    for (let i = 0; i < src.length && n < this.cap; i += 6) {
      if (!pick(src[i + 5])) continue;
      const o = n * 4;
      A[o] = src[i]; A[o + 1] = src[i + 1]; A[o + 2] = src[i + 2]; A[o + 3] = src[i + 3];
      B_[o] = src[i + 4]; B_[o + 1] = src[i + 5]; B_[o + 2] = load ? load(src[i], src[i + 2]) : 1; B_[o + 3] = (src[i] * 0.137 + src[i + 2] * 0.311) % 1;
      n++;
    }
    this.a.clearUpdateRanges(); this.b.clearUpdateRanges();
    this.a.addUpdateRange(0, n * 4); this.b.addUpdateRange(0, n * 4);
    this.a.needsUpdate = this.b.needsUpdate = true;
    this.g.instanceCount = n;
    this.mesh.visible = n > 0;
  }
}

const iA = () => attribute('iA', 'vec4');
const iB = () => attribute('iB', 'vec4');

export class Forest {
  group = new THREE.Group();
  private near: Inst[] = [];
  private mid: Inst;
  private far: Inst;
  private shadow: Inst;
  private shadowScene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  mask: any;
  private maskAt = new THREE.Vector3(1e9, 0, 0);
  private maskSun = new THREE.Vector3();
  private maskHalf = 78;
  private atlas: any;
  private q: Quality;
  private cx = 1e9;
  private cz = 1e9;
  private pending = false;
  private set: TreeSet | null = null;
  private brushed = new Map<number, number>();
  private post: (m: unknown) => void;
  snowLoad = uniform(0.75);
  count = 0;

  constructor(renderer: InstanceType<typeof THREE.WebGPURenderer>, q: Quality, post: (m: unknown) => void) {
    this.q = q;
    this.post = post;
    const bough = texture(boughTexture());
    const geos = [0, 1, 2, 3].map(build);
    const bark = (n: Node, k: Node) => mix(vec3(0.085, 0.062, 0.05), vec3(0.5, 0.47, 0.43), k).mul(float(0.75).add(n.mul(0.5)));

    // ---- impostor atlas: R tone, G snow, B depth shade, A coverage
    const S = 512;
    this.atlas = new THREE.RenderTarget(S * 2, S, { depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    {
      const sc = new THREE.Scene();
      geos.forEach((g, k) => {
        const tc = varying(attribute('tc', 'vec4'));
        const s = bough.sample(tc.xy);
        const pos = attribute('position', 'vec3');
        const n = varying(attribute('normal', 'vec3'));
        const x = pos.x.div(0.5), y = pos.y.mul(2).sub(1);
        const m = new THREE.NodeMaterial();
        (m as any).vertexNode = vec4(x.mul(0.25).add(-0.75 + k * 0.5), y.mul(0.98), pos.z.mul(-0.4).add(0.5), 1);
        const a = mix(float(1), s.a, tc.w);
        const snow = mix(float(0.12), s.g, tc.w);
        (m as any).fragmentNode = vec4(mix(float(0.35), s.r, tc.w), snow, tc.z.mul(n.y.mul(0.3).add(0.7)), 1);
        (m as any).maskNode = a.greaterThan(0.4);
        m.side = THREE.DoubleSide;
        const me = new THREE.Mesh(g, m);
        me.frustumCulled = false;
        sc.add(me);
      });
      const oc = new THREE.Color();
      renderer.getClearColor(oc);
      const oa = renderer.getClearAlpha();
      renderer.setClearColor(0x6e8040, 0);
      renderer.setRenderTarget(this.atlas);
      renderer.render(sc, this.cam);
      renderer.setRenderTarget(null);
      renderer.setClearColor(oc, oa);
    }
    const atlas = texture(this.atlas.texture);

    // ---- shared look
    const look = (tone: Node, snowM: Node, inner: Node, N: Node, wp: Node, load: Node, kind: Node, rnd: Node, shade: Node): Node => {
      const birch = smoothstep(2.5, 2.6, kind), snag = smoothstep(1.5, 1.6, kind).mul(float(1).sub(birch));
      let green = mix(vec3(0.016, 0.034, 0.026), vec3(0.055, 0.092, 0.058), tone);
      green = green.mul(mix(vec3(0.8, 0.95, 1.05), vec3(1.25, 1.08, 0.8), rnd));
      const base = mix(green, bark(tone, birch), max(birch, snag));
      const sn = smoothstep(float(1).sub(load.mul(this.snowLoad)), float(1.22).sub(load.mul(this.snowLoad)), snowM.add(N.y.mul(0.18)));
      const alb = mix(base, vec3(0.86, 0.9, 0.95), sn.mul(0.95));
      return lit(alb, N, terrainSun(wp).mul(shade), 0.45, inner.mul(0.85).add(0.15));
    };

    // ---- near
    const sway = (p: Node, base: Node) => {
      const w = length(U.wind.xz);
      const ph = base.x.mul(0.13).add(base.z.mul(0.17));
      const a = sin(U.time.mul(1.3).add(ph)).mul(0.6).add(sin(U.time.mul(3.1).add(ph.mul(2.3))).mul(0.25)).add(0.35);
      return U.wind.xz.div(max(w, 0.1)).mul(a.mul(w).mul(0.0011)).mul(p.mul(p));
    };
    const world = () => {
      const p = attribute('position', 'vec3'), A = iA(), B = iB();
      const c = cos(B.x), s = sin(B.x);
      const q = vec3(p.x.mul(c).sub(p.z.mul(s)), p.y, p.x.mul(s).add(p.z.mul(c))).mul(A.w);
      const sw = sway(p.y, A).mul(A.w);
      return vec3(q.x.add(A.x).add(sw.x), q.y.add(A.y), q.z.add(A.z).add(sw.y));
    };
    const nearMat = () => {
      const tc = varying(attribute('tc', 'vec4')), B = varying(iB()), n0 = attribute('normal', 'vec3'), b = iB();
      const c = cos(b.x), s = sin(b.x);
      const N = normalize(varying(vec3(n0.x.mul(c).sub(n0.z.mul(s)), n0.y, n0.x.mul(s).add(n0.z.mul(c)))));
      const tx = bough.sample(tc.xy);
      const wp = positionWorld;
      const tone = mix(TEX.noise.sample(vec2(wp.y.mul(0.31), B.x)).a, tx.r, tc.w);
      const m = mat(null, { side: THREE.DoubleSide });
      (m as any).positionNode = world();
      (m as any).maskNode = mix(float(1), tx.a, tc.w).greaterThan(0.42);
      const near = float(1).sub(treeShadow(wp).mul(0.55));
      (m as any).fragmentNode = finish(look(tone, mix(float(0.0), tx.g, tc.w), tc.z, N, wp, B.z, B.y, B.w, near), wp);
      return m;
    };
    const caps = [420, 420, 90, 200];
    geos.forEach((g, k) => { const i = new Inst(g, nearMat(), caps[k]); this.near.push(i); this.group.add(i.mesh); });

    // ---- impostors. `cross` = two fixed quads, otherwise one that faces the camera
    const quad = (cross: boolean): Geo => {
      const g = new THREE.BufferGeometry();
      const P: number[] = [], I: number[] = [];
      for (let k = 0; k < (cross ? 2 : 1); k++) { const v = k * 4; P.push(-0.5, 0, k, 0.5, 0, k, -0.5, 1, k, 0.5, 1, k); I.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setIndex(I);
      return g;
    };
    const impostor = (cross: boolean) => {
      const p = attribute('position', 'vec3'), A = iA(), b = iB();
      const toC = cameraPosition.xz.sub(A.xz);
      const f = normalize(toC);
      const yawed = b.x.add(p.z.mul(Math.PI / 2));
      const dir = cross ? vec2(cos(yawed), sin(yawed)) : vec2(f.y, f.x.negate());
      const wpos = vec3(A.x.add(dir.x.mul(p.x).mul(A.w)), A.y.add(p.y.mul(A.w)), A.z.add(dir.y.mul(p.x).mul(A.w)));
      const B = varying(b);
      const kind = varying(floor(b.y.add(0.5)));
      const flip = varying(fract(b.w.mul(7.7)).greaterThan(0.5).select(-1, 1));
      const u = varying(vec2(p.x, p.y));
      const s = atlas.sample(vec2(u.x.mul(flip).mul(0.5).add(0.25).add(kind.mul(0.5)).mul(0.5), float(1).sub(u.y.mul(0.98).add(0.01))));
      const side = varying(vec3(dir.x, 0, dir.y)), fr = varying(vec3(f.x, 0, f.y));
      const N = normalize(side.mul(u.x.mul(2.6)).add(fr.mul(0.75)).add(vec3(0, 0.55, 0)));
      const m = mat(null, { side: THREE.DoubleSide });
      const wp = positionWorld;
      (m as any).positionNode = wpos;
      (m as any).maskNode = s.a.greaterThan(cross ? 0.36 : 0.3);
      const alpha = max(s.a, 0.3);
      const low = smoothstep(0, 0.35, u.y).mul(0.45).add(0.55);
      (m as any).fragmentNode = finish(look(s.r.div(alpha), s.g.div(alpha), s.b.div(alpha).mul(low), N, wp, B.z, B.y, B.w, float(1)), wp);
      return m;
    };
    this.mid = new Inst(quad(true), impostor(true), 9000);
    this.far = new Inst(quad(false), impostor(false), q.maxFar);
    this.group.add(this.mid.mesh, this.far.mesh);

    // ---- sun mask
    this.mask = new THREE.RenderTarget(q.mask, q.mask, { depthBuffer: false, format: THREE.RGBAFormat });
    TEX.treeMask.value = this.mask.texture;
    const cone = new THREE.BufferGeometry();
    {
      const P: number[] = [], I: number[] = [];
      const tiers = [[0.1, 0.17, 0.42], [0.3, 0.13, 0.66], [0.52, 0.09, 0.85], [0.7, 0.055, 1]];
      for (const [y0, r, y1] of tiers) { const v = P.length / 3; for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; P.push(Math.cos(a) * r * (i & 1 ? 1 : 0.75), y0, Math.sin(a) * r * (i & 1 ? 1 : 0.75)); } P.push(0, y1, 0); for (let i = 0; i < 7; i++) I.push(v + i, v + 7, v + ((i + 1) % 7)); }
      const v = P.length / 3; P.push(-0.012, 0, 0, 0.012, 0, 0, 0, 0.2, 0.01); I.push(v, v + 1, v + 2);
      cone.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      cone.setIndex(I);
    }
    const sm = new THREE.NodeMaterial();
    const nd = maskNDC(world(), U.treeMask);
    (sm as any).vertexNode = vec4(nd.x, nd.y, 0.5, 1);
    (sm as any).fragmentNode = vec4(1, 1, 1, 1);
    sm.side = THREE.DoubleSide;
    sm.depthTest = false;
    this.shadow = new Inst(cone, sm, 3000);
    this.shadowScene.add(this.shadow.mesh);
    void clamp; void dot; void uv; void abs;
  }

  private key = (x: number, z: number) => Math.floor(x * 2) * 20000 + Math.floor(z * 2);
  private loadAt = (x: number, z: number) => this.brushed.get(this.key(x, z)) ?? 1;
  /** Knock the snow off one tree. */
  brush(x: number, z: number) {
    this.brushed.set(this.key(x, z), 0.12);
    if (this.set) for (let k = 0; k < 4; k++) this.near[k].fill(this.set.near, (q) => q === k, this.loadAt);
  }
  resetSnow() {
    this.brushed.clear();
  }

  update(x: number, z: number) {
    const lim = 9;
    if (!this.pending && Math.hypot(x - this.cx, z - this.cz) > lim) {
      this.pending = true;
      this.cx = x; this.cz = z;
      this.post({ t: 'trees', x, z, near: this.q.treeNear, mid: this.q.treeMid, far: this.q.treeFar, max: this.q.maxFar });
    }
  }
  private farAt = { x: 1e9, z: 1e9 };
  onTrees(s: TreeSet) {
    this.pending = false;
    this.set = s;
    for (let k = 0; k < 4; k++) this.near[k].fill(s.near, (q) => q === k, this.loadAt);
    this.mid.fill(s.mid, () => true, this.brushed.size ? this.loadAt : undefined);
    this.far.fill(s.far, () => true);
    // casters: everything near plus the first part of the mid ring
    const both = new Float32Array(s.near.length + s.mid.length);
    both.set(s.near); both.set(s.mid, s.near.length);
    const R = 130, out: number[] = [];
    for (let i = 0; i < both.length; i += 6) if (both[i + 5] < 2 && Math.hypot(both[i] - s.x, both[i + 2] - s.z) < R) for (let q = 0; q < 6; q++) out.push(both[i + q]);
    this.shadow.fill(new Float32Array(out), () => true);
    this.maskAt.set(1e9, 0, 0);
    this.count = (s.near.length + s.mid.length + s.far.length) / 6;
    this.farAt.x = s.x;
  }
  get ready() {
    return !!this.set;
  }

  renderMask(r: InstanceType<typeof THREE.WebGPURenderer>, focus: { x: number; y: number; z: number }) {
    const s = U.sunDir.value;
    if (Math.hypot(focus.x - this.maskAt.x, focus.z - this.maskAt.z) < 14 && this.maskSun.distanceToSquared(s) < 0.00003) return;
    this.maskAt.set(focus.x, focus.y, focus.z);
    this.maskSun.copy(s);
    aimMask(focus, this.maskHalf, U.treeMask, this.q.mask);
    const oc = new THREE.Color();
    r.getClearColor(oc);
    const oa = r.getClearAlpha();
    r.setClearColor(0, 1);
    r.setRenderTarget(this.mask);
    r.render(this.shadowScene, this.cam);
    r.setRenderTarget(null);
    r.setClearColor(oc, oa);
  }
}
