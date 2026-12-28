// Forest: near trees are real branch geometry, the rest are impostors baked
// from that same geometry at start-up.
import { T, THREE, cut, type Node } from './tsl.ts';
import { TEX, U, aimMask, finish, lit, maskNDC, mat, terrainSun, treeShadow } from './shade.ts';
import { mulberry32 } from '../core/noise.ts';
import type { TreeSet } from '../world/chunk.ts';
import type { Quality } from './engine.ts';

const { attribute, uniform, vec2, vec3, vec4, float, texture, mix, clamp, max, dot, normalize, smoothstep, cameraPosition, varying, sin, cos, fract, length, floor, uv, positionWorld, abs } = T;

type Geo = import('three/webgpu').BufferGeometry;

/** Boughs seen from above; evergreen in the top half, bare wood below.
 *  R needle tone, G how readily snow settles, A cut-out. */
export function boughTexture(): InstanceType<typeof THREE.CanvasTexture> {
  const W = 512, H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H * 2;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const r = mulberry32(8);
  g.lineCap = 'round';
  const twig = (x: number, y: number, a: number, len: number, w: number) => {
    // dense body first, then loose needles that break the outline
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    const body = 34 + r() * 30;
    g.strokeStyle = `rgb(${body},0,0)`;
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo((x + ex) / 2 + 5, (y + ey) / 2, ex, ey); g.stroke();
    const n = Math.floor(len / 1.5);
    for (let i = 0; i < n; i++) {
      const t = i / n, px = x + (ex - x) * t, py = y + (ey - y) * t;
      const l = (w * 0.62 + 5) * (1 - t * 0.4);
      for (const s of [-1, 1]) {
        const q = a + s * (0.7 + r() * 0.45);
        g.strokeStyle = `rgb(${60 + r() * 150},0,0)`;
        g.lineWidth = 1.5 + r();
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(q) * l, py + Math.sin(q) * l); g.stroke();
      }
    }
  };
  const half = (t: number) => (Math.pow(Math.min(1, t * 3.2), 0.6) * (1 - Math.pow(t, 2.4)) * 0.92 + 0.05) * (H / 2 - 10);
  for (let i = 0; i < 24; i++) {
    const t = i / 24, x = 4 + t * 480;
    for (const s of [-1, 1]) {
      const a = s * (1.0 - t * 0.55 + (r() - 0.5) * 0.2);
      twig(x, H / 2, a, (half(t) / Math.abs(Math.sin(a))) * (0.72 + r() * 0.36), 15 - t * 6);
    }
  }
  twig(4, H / 2, 0, 492, 13);
  // bare wood
  const bare = (x: number, y: number, a: number, len: number, w: number, d: number) => {
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    g.strokeStyle = 'rgb(120,0,0)';
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    if (d > 0) for (let k = 0; k < 4; k++) { const t = 0.25 + k * 0.23; bare(x + (ex - x) * t, y + (ey - y) * t, a + (k & 1 ? -1 : 1) * (0.45 + r() * 0.35), len * 0.46, w * 0.62, d - 1); }
  };
  bare(4, H * 1.5, 0, 480, 11, 3);
  const im = g.getImageData(0, 0, W, H * 2);
  const blobs: [number, number, number, number][] = [];
  for (let i = 0; i < 70; i++) {
    const t = Math.pow(r(), 0.8), y = (r() - 0.5) * 2;
    blobs.push([14 + t * 480, H / 2 + y * half(t) * 0.86, 12 + r() * 30 * (1 - Math.abs(y) * 0.5), 0.55 + r() * 0.45]);
  }
  for (let y = 0; y < H * 2; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      let s = 0;
      if (y < H) {
        for (const [bx, by, br, bh] of blobs) { const d = Math.hypot((x - bx) * 0.8, y - by) / br; if (d < 1) s = Math.max(s, bh * Math.sqrt(1 - d * d)); }
      } else s = 0.55;
      if (y < H && s > 0.72) im.data[o + 3] = Math.max(im.data[o + 3], 255);
      if (im.data[o + 3] < 60) { im.data[o] = 90; s *= 0.6; }
      im.data[o + 1] = s * 255;
      // stay clear of alpha 0 so the canvas does not drop colour
      im.data[o + 3] = Math.max(1, im.data[o + 3]);
    }
  const t = new THREE.DataTexture(new Uint8Array(im.data.buffer), W, H * 2, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t as any;
}

interface B { P: number[]; N: number[]; T: number[]; I: number[] }
function card(b: B, base: [number, number, number], dir: number, len: number, wid: number, pitch: number, droop: number, tile: number, inner: number) {
  // a bough is a little roof: it leaves the trunk, sags along its length, and its branchlets hang to both sides
  const cx = Math.cos(dir), cz = Math.sin(dir), v0 = b.P.length / 3, hang = tile ? 0.14 : 0.42;
  let x = base[0], y = base[1], z = base[2], a = pitch;
  for (let s = 0; s <= 2; s++) {
    const t = s / 2;
    const w = wid * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)));
    for (const sd of [-1, 0, 1]) {
      b.P.push(x - cz * w * sd * 0.5, y - Math.abs(sd) * w * hang * (0.7 + 0.6 * t), z + cx * w * sd * 0.5);
      const up = sd ? 0.55 : 0.85, o = sd * 0.6, l = Math.hypot(cx * 0.5 - cz * o, up, cz * 0.5 + cx * o);
      b.N.push((cx * 0.5 - cz * o) / l, up / l, (cz * 0.5 + cx * o) / l);
      b.T.push(0.01 + t * 0.98, (tile + 0.5 + sd * 0.48) / 2, inner + (1 - inner) * t, 1);
    }
    x += cx * Math.cos(a) * len * 0.5; z += cz * Math.cos(a) * len * 0.5; y += Math.sin(a) * len * 0.5;
    a -= droop;
  }
  for (let s = 0; s < 2; s++) for (let i = 0; i < 2; i++) { const v = v0 + s * 3 + i; b.I.push(v, v + 1, v + 3, v + 3, v + 1, v + 4); }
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
    trunk(b, 0.015, 0.004, 0.94);
    const layers = kind ? 19 : 22, R = kind ? 0.225 : 0.165;
    const rad = (t: number) => R * (Math.pow(1 - t, 0.74) * (0.9 + 0.1 * Math.sin(t * 21)) * Math.min(1, 0.72 + t * 3)) + 0.018;
    // dark heart, so the tree never looks see-through
    {
      const v0 = b.P.length / 3, n = 7;
      for (let j = 0; j < 4; j++) for (let i = 0; i <= n; i++) {
        const t = j / 3, a = (i / n) * Math.PI * 2, q = rad(t) * 0.26 * (i & 1 ? 1 : 0.8);
        b.P.push(Math.cos(a) * q, 0.1 + t * 0.78, Math.sin(a) * q);
        b.N.push(Math.cos(a) * 0.9, 0.3, Math.sin(a) * 0.9);
        b.T.push((i / n) * 1.5, t * 2.6, 0.12 + t * 0.2, 2);
      }
      for (let j = 0; j < 3; j++) for (let i = 0; i < n; i++) { const v = v0 + j * (n + 1) + i; b.I.push(v, v + n + 1, v + 1, v + 1, v + n + 1, v + n + 2); }
    }
    let da = 0;
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1), y = 0.085 + Math.pow(t, 0.95) * 0.85;
      const len = rad(t);
      const n = t > 0.6 ? 5 : t > 0.3 ? 6 : 7;
      da += 0.62 + r() * 0.2;
      for (let k = 0; k < n; k++) {
        const a = da + (k / n) * Math.PI * 2 + (r() - 0.5) * 0.5, q = len * (0.8 + r() * 0.42);
        card(b, [0, y + (r() - 0.5) * 0.03, 0], a, q, q * (0.92 + r() * 0.25), t > 0.85 ? 0.55 : 0.02 - (1 - t) * 0.3 + (r() - 0.5) * 0.2, 0.36 + r() * 0.25, 0, 0.3);
      }
    }
    for (const a of [0.3, 1.9]) card(b, [0, 0.9, 0], a, 0.1, 0.03, 1.52, 0, 0, 0.8);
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

/** the inner mass is ragged, not a smooth cone */
const heartCut = (tc: Node): Node => mix(float(1), smoothstep(0.38, 0.52, TEX.noise.sample(tc.xy).a), clamp(tc.w.sub(1), 0, 1));

class Inst {
  mesh: InstanceType<typeof THREE.Mesh>;
  g: InstanceType<typeof THREE.InstancedBufferGeometry>;
  a: InstanceType<typeof THREE.InstancedBufferAttribute>;
  b: InstanceType<typeof THREE.InstancedBufferAttribute>;
  cap: number;
  constructor(src: any, m: InstanceType<typeof THREE.NodeMaterial>, cap: number) {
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
  snowLoad = uniform(0.42);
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
        const isCard = float(1).sub(clamp(abs(tc.w.sub(1)), 0, 1));
        const a = mix(heartCut(tc), s.a, isCard);
        const snow = mix(float(0.05), s.g, isCard);
        (m as any).fragmentNode = cut(a.greaterThan(0.4), () => vec4(mix(float(0.12), s.r, isCard), snow, tc.z.mul(n.y.mul(0.3).add(0.7)), 1));
        m.side = THREE.DoubleSide;
        const me = new THREE.Mesh(g as any, m);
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
    const look = (tone: Node, snowM: Node, inner: Node, N: Node, wp: Node, load: Node, kind: Node, rnd: Node, shade: Node, wood: Node = float(0)): Node => {
      const birch = smoothstep(2.5, 2.6, kind), snag = smoothstep(1.5, 1.6, kind).mul(float(1).sub(birch));
      let green = mix(vec3(0.018, 0.037, 0.027), vec3(0.075, 0.122, 0.07), tone);
      green = green.mul(mix(vec3(0.8, 0.95, 1.05), vec3(1.25, 1.08, 0.8), rnd));
      const base = mix(green, bark(tone, birch), max(max(birch, snag), wood));
      const k = float(1).sub(load.mul(this.snowLoad));
      const sn = smoothstep(k, k.add(0.16), snowM.add(N.y.sub(0.6).mul(0.25)));
      const alb = mix(base, vec3(0.86, 0.9, 0.95), sn.mul(0.95));
      return lit(alb, N, terrainSun(wp).mul(shade), 0.45, inner.mul(0.85).add(0.15));
    };

    /** 0 where a branch or trunk would hide the rider from the camera, 1 everywhere else */
    const seeThrough = (wp: Node): Node => {
      const a = U.focus.add(vec3(0, 0.9, 0)).sub(cameraPosition), w = wp.sub(cameraPosition);
      const t = clamp(dot(w, a).div(max(dot(a, a), 0.01)), 0, 0.9);
      return smoothstep(mix(1.5, 0.8, t), mix(3.2, 1.8, t), length(w.sub(a.mul(t))));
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
      const isCard = float(1).sub(clamp(abs(tc.w.sub(1)), 0, 1)), isTrunk = float(1).sub(clamp(tc.w, 0, 1));
      const tone = mix(TEX.noise.sample(vec2(wp.x.add(wp.z).mul(1.7), wp.y.mul(0.9))).a.mul(0.45), tx.r, isCard);
      const thr = mix(0.5, 0.2, clamp(length(wp.sub(cameraPosition)).div(45), 0, 1));
      const m = mat(null, { side: THREE.DoubleSide });
      (m as any).positionNode = world();
      const near = float(1).sub(treeShadow(wp).mul(0.55));
      (m as any).fragmentNode = cut(mix(heartCut(tc), tx.a, isCard).greaterThan(mix(float(1.01), thr, seeThrough(wp))), () => finish(look(tone, mix(float(0.05), tx.g, isCard), tc.z, N, wp, B.z, B.y, B.w, near, isTrunk), wp));
      return m;
    };
    const caps = [260, 260, 60, 120];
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
      const alpha = max(s.a, 0.3);
      const low = smoothstep(0, 0.35, u.y).mul(0.45).add(0.55);
      (m as any).fragmentNode = cut(s.a.greaterThan(cross ? 0.36 : 0.3), () => finish(look(s.r.div(alpha), s.g.div(alpha), s.b.div(alpha).mul(low), N, wp, B.z, B.y, B.w, float(1)), wp));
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
    if (this.set) {
      for (let k = 0; k < 4; k++) this.near[k].fill(this.set.near, (q) => q === k, this.loadAt);
      this.mid.fill(this.set.mid, () => true);
    }
  }

  retune(q: Quality) {
    this.q = { ...q, mask: this.q.mask, maxFar: this.q.maxFar };
    this.cx = 1e9;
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
