// Rider, board, skis: geometry, cloth and hard-goods shading.
import { T, THREE, cut, type Node } from './tsl.ts';
import { TEX, U, aimMask, finish, lit, maskNDC, mat, terrainSun, treeShadow, fogAt } from './shade.ts';
import { NB } from './skeleton.ts';
import { Rig, newPose, type PoseIn } from './rig.ts';
import { drawBoard, type BoardArt } from './boardArt.ts';

const { attribute, uniform, uniformArray, vec2, vec3, vec4, float, int, texture, mix, clamp, max, dot, normalize, smoothstep, cameraPosition, varying, abs, pow, reflect, positionWorld, modelWorldMatrix, fract, step, sin, length } = T;

type G = import('three/webgpu').BufferGeometry;
export type BodyKind = 'helmet' | 'beanie';

let bodies: { helmet: [G, G]; beanie: [G, G] } | null = null;

/** Decode the sculpted bodies baked by tools/bake-rider.mjs */
export function loadBodies(buf: ArrayBuffer) {
  const d = new DataView(buf), n = d.getUint32(0, true);
  let o = 4 + n * 8;
  const gs: G[] = [];
  for (let m = 0; m < n; m++) {
    const nv = d.getUint32(4 + m * 8, true), ni = d.getUint32(8 + m * 8, true);
    const p = new Int16Array(buf, o, nv * 4); o += nv * 8;
    const q = new Int8Array(buf, o, nv * 4); o += nv * 4;
    const bi = new Uint8Array(buf.slice(o, o + nv * 4)); o += nv * 4;
    const bw = new Uint8Array(buf.slice(o, o + nv * 4)); o += nv * 4;
    const ix = new Uint16Array(buf.slice(o, o + ni * 2)); o += ni * 2;
    if (o % 4) o += 4 - (o % 4);
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 4);
    for (let i = 0; i < nv; i++) {
      for (let k = 0; k < 3; k++) { P[i * 3 + k] = p[i * 4 + k] / 10000; N[i * 4 + k] = q[i * 4 + k] / 127; }
      N[i * 4 + 3] = q[i * 4 + 3];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('np', new THREE.BufferAttribute(N, 4));
    g.setAttribute('bi', new THREE.BufferAttribute(bi, 4));
    g.setAttribute('bw', new THREE.BufferAttribute(bw, 4, true));
    g.setIndex(new THREE.BufferAttribute(ix, 1));
    gs.push(g);
  }
  bodies = { helmet: [gs[0], gs[2]], beanie: [gs[1], gs[3]] };
}

export interface Outfit {
  jacket: number; accent: number; pants: number; gloves: number; boots: number; helmet: number; frame: number; lens: number; gaiter: number; skin: number; hair: number;
  /** 0 plain, 1 yoke, 2 chest band, 3 sleeves, 4 split, 5 flannel, 6 camo */
  pattern: number;
  head: BodyKind;
}
export const DEFAULT_OUTFIT: Outfit = { jacket: 0xc2542b, accent: 0x20303c, pants: 0x2e3a3a, gloves: 0x1c1a19, boots: 0x3a332d, helmet: 0x1b2329, frame: 0x14181b, lens: 0xd8842a, gaiter: 0x3b4a50, skin: 0xc99070, hair: 0x3a2618, pattern: 1, head: 'helmet' };

// ------------------------------------------------------------- board
export interface BoardShape { len: number; nose: number; waist: number; tail: number; rise: number }
export const BOARD_SHAPE: BoardShape = { len: 1.56, nose: 0.298, waist: 0.25, tail: 0.294, rise: 0.075 };

function boardGeo(s: BoardShape): G {
  const NX = 44, NZ = 6, P: number[] = [], N: number[] = [], UV: number[] = [], K: number[] = [], I: number[] = [];
  const L = s.len / 2, tip = 0.15;
  const half = (x: number) => {
    const a = Math.abs(x), wide = (x > 0 ? s.nose : s.tail) / 2, c = L - tip;
    if (a < c) return s.waist / 2 + (wide - s.waist / 2) * Math.pow(a / c, 2);
    const t = Math.min(1, (a - c) / tip);
    return wide * Math.pow(Math.max(0, 1 - Math.pow(t, 2.3)), 0.5);
  };
  const rise = (x: number) => { const t = Math.max(0, (Math.abs(x) - (L - 0.2)) / 0.2); return s.rise * t * t + 0.004 * Math.cos((x / L) * 2.2); };
  const thick = (x: number) => 0.011 - 0.005 * Math.pow(Math.abs(x) / L, 3);
  const sheet = (top: boolean) => {
    const v0 = P.length / 3;
    for (let i = 0; i <= NX; i++) {
      const u = i / NX, x = -L + 2 * L * (0.5 - 0.5 * Math.cos(Math.PI * u) * (0.35) - (0.5 - u) * 0.65);
      const h = half(x), y = rise(x) + (top ? thick(x) : 0);
      const sl = (rise(x + 0.004) - rise(x - 0.004)) / 0.008;
      for (let j = 0; j <= NZ; j++) {
        const v = j / NZ;
        P.push(x, y, (v * 2 - 1) * h);
        const l = Math.hypot(sl, 1), sg = top ? 1 : -1;
        N.push((-sl / l) * sg, sg / l, 0);
        UV.push((x + L) / (2 * L), 0.5 + (((v * 2 - 1) * h) / 0.31) * (top ? 1 : -1));
        K.push(top ? 0 : 1);
      }
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const a = v0 + i * (NZ + 1) + j, b = a + NZ + 1;
      if (top) I.push(a, a + 1, b, b, a + 1, b + 1); else I.push(a, b, a + 1, b, b + 1, a + 1);
    }
  };
  sheet(true);
  sheet(false);
  // sidewall with a steel edge
  for (const sd of [-1, 1]) {
    const v0 = P.length / 3;
    for (let i = 0; i <= NX; i++) {
      const u = i / NX, x = -L + 2 * L * (0.5 - 0.5 * Math.cos(Math.PI * u) * 0.35 - (0.5 - u) * 0.65), h = half(x) * sd, y = rise(x);
      for (const [yy, k] of [[0, 2], [0.0035, 2], [0.0036, 3], [thick(x), 3]] as const) { P.push(x, y + yy, h); N.push(0, 0, sd); UV.push(u, 0.5); K.push(k); }
    }
    for (let i = 0; i < NX; i++) for (const j of [0, 2]) {
      const a = v0 + i * 4 + j, b = a + 4;
      if (sd > 0) I.push(a, b, a + 1, b, b + 1, a + 1); else I.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // bindings: base plate, highback, straps
  const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, ry: number, rx: number, k: number, foot: number) => {
    const c = Math.cos(ry), sn = Math.sin(ry), cp = Math.cos(rx), sp = Math.sin(rx);
    const tr = (x: number, y: number, z: number, w: number) => {
      const y1 = y * cp - z * sp, z1 = y * sp + z * cp;
      const x2 = x + cx * w, y2 = y1 + cy * w, z2 = z1 + cz * w;
      return [x2 * c + z2 * sn + foot * w, y2 + 0.012 * w, -x2 * sn + z2 * c];
    };
    for (const [ax, s1] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]] as const) {
      const v0 = P.length / 3, h = [hx, hy, hz], n = [0, 0, 0];
      n[ax] = s1;
      const u = (ax + 1) % 3, w = (ax + 2) % 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 0, 0];
        p[ax] = h[ax] * s1; p[u] = h[u] * a; p[w] = h[w] * b;
        P.push(...tr(p[0], p[1], p[2], 1)); N.push(...tr(n[0], n[1], n[2], 0)); UV.push(0, 0); K.push(k);
      }
      if (s1 > 0) I.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3); else I.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
    }
  };
  for (const f of [1, -1]) {
    const X = 0.25 * f, a = 0.2 * f;
    box(0, 0.006, 0.02, 0.06, 0.007, 0.14, a, 0, 4, X);
    box(0, 0.16, -0.118, 0.052, 0.1, 0.008, a, -0.16, 4, X);
    box(0, 0.21, -0.128, 0.043, 0.035, 0.007, a, -0.16, 4, X);
    box(0.062, 0.04, 0.0, 0.006, 0.035, 0.09, a, 0, 4, X);
    box(-0.062, 0.04, 0.0, 0.006, 0.035, 0.09, a, 0, 4, X);
    box(0, 0.137, 0.052, 0.066, 0.024, 0.007, a, -0.55, 5, X);
    box(0, 0.088, 0.142, 0.056, 0.016, 0.02, a, 0.3, 5, X);
    box(0.064, 0.1, 0.045, 0.004, 0.045, 0.014, a, 0.5, 5, X);
    box(-0.064, 0.1, 0.045, 0.004, 0.045, 0.014, a, 0.5, 5, X);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('k', new THREE.Float32BufferAttribute(K, 1));
  g.setIndex(I);
  return g;
}

function skiGeo(): G {
  const P: number[] = [], N: number[] = [], I: number[] = [], K: number[] = [];
  const L = 0.86, n = 20;
  for (const top of [1, 0]) {
    const v0 = P.length / 3;
    for (let i = 0; i <= n; i++) {
      const z = -L + (i / n) * L * 2, t = Math.max(0, (z - 0.62) / 0.24), y = t * t * 0.1 + (top ? 0.012 : 0), w = 0.045 + 0.012 * (z / L) ** 2 - Math.max(0, t - 0.6) * 0.09;
      P.push(-w, y, z, w, y, z); N.push(0, top ? 1 : -1, 0, 0, top ? 1 : -1, 0); K.push(top ? 6 : 7, top ? 6 : 7);
    }
    for (let i = 0; i < n; i++) { const a = v0 + i * 2; if (top) I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const b = new THREE.BoxGeometry(0.07, 0.035, 0.3).translate(0, 0.028, 0.02);
  const v0 = P.length / 3, bp = b.attributes.position, bn = b.attributes.normal;
  for (let i = 0; i < bp.count; i++) { P.push(bp.getX(i), bp.getY(i), bp.getZ(i)); N.push(bn.getX(i), bn.getY(i), bn.getZ(i)); K.push(4); }
  for (const i of b.index!.array) I.push(v0 + i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  g.setAttribute('k', new THREE.Float32BufferAttribute(K, 1));
  g.setIndex(I);
  return g;
}
function poleGeo(): G {
  const g = new THREE.CylinderGeometry(0.007, 0.005, 1.12, 5).translate(0, -0.5, 0);
  const b = new THREE.CylinderGeometry(0.045, 0.045, 0.006, 7).translate(0, -0.99, 0);
  const n = g.attributes.position.count, P = [...g.attributes.position.array, ...b.attributes.position.array], N = [...g.attributes.normal.array, ...b.attributes.normal.array];
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  o.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  o.setAttribute('k', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3).fill(4), 1));
  o.setIndex([...g.index!.array, ...[...b.index!.array].map((i) => i + n)]);
  return o;
}

let G_BOARD: G | null = null, G_SKI: G, G_POLE: G;

// ------------------------------------------------------------- shading
const lin = (hex: number) => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };
const skyIn = (d: Node): Node => {
  const up = clamp(d.y, -1, 1);
  const s = mix(U.skyHor, U.skyZen, smoothstep(0, 0.7, up));
  // a ragged white horizon so visors read as mountains
  const ridge = TEX.noise.sample(vec2(d.x.mul(0.35).add(d.z.mul(0.21)), 0.3)).r.mul(0.22).sub(0.04);
  const land = mix(U.ambUp.mul(0.35), U.sunCol.mul(0.32), smoothstep(0.35, 0.6, TEX.noise.sample(d.xz.mul(0.8)).g));
  return mix(land, s, smoothstep(ridge, ridge.add(0.03), up)).add(U.sunCol.mul(pow(max(dot(d, U.sunDir), 0), 220).mul(4)));
};

export interface RiderOpts { ski?: boolean; hero?: boolean; art?: BoardArt; outfit?: Partial<Outfit>; scale?: number }

export class RiderMesh {
  group = new THREE.Group();
  rig = new Rig();
  pose: PoseIn = newPose();
  root = new THREE.Matrix4();
  outfit: Outfit;
  dust = uniform(0);
  hideHead = uniform(0);
  /** 1 = solid, lower = ghost */
  ghost: number;
  scale: number;
  private pal = Array.from({ length: 11 }, () => new THREE.Vector3());
  private pattern = uniform(0);
  private bonesU: Node;
  private flexU = uniform(new THREE.Vector3());
  private body: [InstanceType<typeof THREE.Mesh>, InstanceType<typeof THREE.Mesh>];
  private gear: InstanceType<typeof THREE.Mesh>[] = [];
  private shadows: InstanceType<typeof THREE.Mesh>[] = [];
  private artTex: InstanceType<typeof THREE.CanvasTexture> | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private skiCol = uniform(new THREE.Vector3(0.6, 0.1, 0.1));
  ski: boolean;

  constructor(o: RiderOpts = {}, ghost = 1) {
    if (!bodies) throw new Error('bodies not loaded');
    if (!G_BOARD) { G_BOARD = boardGeo(BOARD_SHAPE); G_SKI = skiGeo(); G_POLE = poleGeo(); }
    this.ghost = ghost;
    this.ski = this.pose.ski = !!o.ski;
    this.scale = o.scale ?? 1;
    this.outfit = { ...DEFAULT_OUTFIT, ...o.outfit };
    this.bonesU = uniformArray(this.rig.bones as any, 'mat4');
    const body = this.bodyMat();
    const g = bodies[this.outfit.head];
    this.body = [new THREE.Mesh(g[0], body), new THREE.Mesh(g[1], body)];
    this.group.add(...this.body);
    const gm = this.gearMat(o.art);
    if (this.ski) for (const q of [G_SKI, G_SKI, G_POLE, G_POLE]) this.gear.push(new THREE.Mesh(q, gm));
    else this.gear.push(new THREE.Mesh(G_BOARD, gm));
    this.group.add(...this.gear);
    for (const m of [...this.body, ...this.gear]) { m.matrixAutoUpdate = false; m.frustumCulled = false; }
    this.setOutfit(this.outfit);
    this.lod(o.hero ? 0 : 1);
  }

  lod(l: 0 | 1) {
    this.body[0].visible = l === 0;
    this.body[1].visible = l === 1;
  }

  setOutfit(o: Outfit) {
    this.outfit = o;
    const list = [o.jacket, o.pants, o.gloves, o.boots, o.helmet, o.frame, o.lens, o.gaiter, o.skin, o.hair, o.accent];
    list.forEach((h, i) => this.pal[i].copy(lin(h)));
    this.pattern.value = o.pattern;
    this.skiCol.value.copy(lin(o.accent)).lerp(lin(o.jacket), 0.5);
    if (bodies) {
      this.body[0].geometry = bodies[o.head][0];
      this.body[1].geometry = bodies[o.head][1];
      if (this.shadows.length) this.shadows[0].geometry = bodies[o.head][1];
    }
  }
  setArt(a: BoardArt) {
    if (!this.canvas || !this.artTex) return;
    drawBoard(this.canvas, a);
    this.artTex.needsUpdate = true;
  }
  dispose() {
    (this.body[0]?.material as any)?.dispose?.();
    (this.gear[0]?.material as any)?.dispose?.();
    this.artTex?.dispose();
    this.artTex = null;
    for (const s of this.shadows) (s.material as any)?.dispose?.();
    this.shadows = [];
  }

  private skinned(): { p: Node; n: Node } {
    const bi = attribute('bi', 'uvec4'), bw = attribute('bw', 'vec4');
    const m = (c: Node) => this.bonesU.element(c);
    const M = m(bi.x).mul(bw.x).add(m(bi.y).mul(bw.y)).add(m(bi.z).mul(bw.z)).add(m(bi.w).mul(bw.w));
    return { p: M.mul(vec4(attribute('position', 'vec3'), 1)).xyz, n: M.mul(vec4(attribute('np', 'vec4').xyz, 0)).xyz };
  }

  private bodyMat() {
    const m = mat(null, { side: THREE.FrontSide });
    const s = this.skinned();
    const np = attribute('np', 'vec4');
    const part = np.w;
    const P = uniformArray(this.pal as any, 'vec3');
    const base = varying(P.element(int(part.add(0.5))));
    const rest = varying(attribute('position', 'vec3'));
    const is = (k: number) => varying(float(1).sub(clamp(abs(part.sub(k)), 0, 1)));
    const jk = is(0), pt = is(1), lid = is(4), lens = is(6), sk = is(8), fr = is(5), head = varying(step(3.5, part));
    const Nw = normalize(varying(modelWorldMatrix.mul(vec4(s.n, 0)).xyz));
    const wp = positionWorld;
    m.positionNode = s.p;
    m.fragmentNode = T.Fn(() => {
      this.hideHead.greaterThan(0.5).and(head.greaterThan(0.5).or(rest.y.greaterThan(1.5))).discard();
      const uvw = vec2(rest.x.add(rest.z.mul(0.7)), rest.y);
      const nz = TEX.noise.sample(uvw.mul(3.1)), weave = TEX.noise.sample(uvw.mul(23));
      const V = normalize(cameraPosition.sub(wp));
      const cloth = clamp(jk.add(pt), 0, 1);
      const N = normalize(Nw.add(vec3(nz.r.sub(0.5), nz.g.sub(0.5), nz.b.sub(0.5)).mul(cloth.mul(0.32))));
      // ---- jacket design
      const acc = P.element(10), ax = abs(rest.x), y = rest.y;
      const arm = smoothstep(0.21, 0.23, ax);
      const pid = this.pattern;
      const pick = (k: number) => float(1).sub(clamp(abs(pid.sub(k)), 0, 1));
      const yoke = step(1.33, y.add(ax.mul(0.25)));
      const band = step(1.16, y).mul(step(y, 1.27)).mul(float(1).sub(arm));
      const split = step(0, rest.x);
      const pl = step(0.5, fract(rest.x.add(rest.z.mul(0.5)).mul(9))).add(step(0.5, fract(y.mul(9)))).mul(0.5);
      const camo = smoothstep(0.5, 0.53, TEX.noise.sample(uvw.mul(1.9)).a);
      const design = clamp(pick(1).mul(yoke).add(pick(2).mul(band)).add(pick(3).mul(arm)).add(pick(4).mul(split)).add(pick(5).mul(pl)).add(pick(6).mul(camo)), 0, 1).mul(jk);
      const col = mix(base, acc, design).toVar();
      // zip, seams, pocket lines
      const zip = smoothstep(0.009, 0.005, ax).mul(step(0, rest.z)).mul(jk);
      const seam = smoothstep(0.004, 0.001, abs(y.add(ax.mul(0.25)).sub(1.33))).add(smoothstep(0.004, 0.0015, abs(y.sub(1.075))).mul(step(ax, 0.16)).mul(step(0.035, ax)).mul(step(0, rest.z))).mul(jk);
      col.mulAssign(float(1).sub(clamp(zip.mul(0.6).add(seam.mul(0.45)), 0, 1)));
      col.mulAssign(mix(1, weave.a.mul(0.5).add(0.74), cloth));
      col.mulAssign(mix(1, nz.a.mul(0.5).add(0.76), cloth));
      // ---- occlusion where layers meet
      const ao = mix(1, smoothstep(0.9, 0.79, y).mul(0.55).add(0.45), pt)
        .mul(mix(1, smoothstep(0.03, 0.12, ax).mul(0.45).add(0.55), pt.mul(step(y, 0.9))))
        .mul(mix(1, smoothstep(0.84, 0.95, y).mul(0.3).add(0.7), jk))
        .mul(mix(1, smoothstep(0.015, 0.1, abs(ax.sub(0.19))).mul(0.4).add(0.6), jk.mul(smoothstep(1.36, 1.3, y))))
        .mul(mix(1, 0.72, sk));
      // ---- snow stuck to the fabric
      const d = smoothstep(float(1).sub(this.dust), float(1.25).sub(this.dust), nz.a.mul(0.75).add(N.y.mul(0.22)).add(0.12)).mul(float(1).sub(lens.mul(0.8)));
      const alb = mix(col, vec3(0.86, 0.9, 0.95), d.mul(0.95));
      const sun = terrainSun(wp).mul(float(1).sub(treeShadow(wp)));
      const c = lit(alb, N, sun, mix(0.22, 0.4, sk), ao).toVar();
      const F = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 4);
      c.addAssign(U.ambUp.mul(F).mul(mix(0.1, 0.24, cloth)).mul(ao));
      const H = normalize(V.add(U.sunDir));
      const sp = pow(max(dot(N, H), 0), 60).mul(lid.add(fr.mul(0.6))).mul(0.5).add(pow(max(dot(N, H), 0), 14).mul(cloth).mul(0.035));
      c.addAssign(U.sunCol.mul(sp).mul(sun));
      const R = reflect(V.negate(), Nw);
      const mirror = skyIn(R).mul(mix(vec3(0.32), base.mul(1.35), 0.75)).mul(F.mul(0.6).add(0.72));
      c.assign(mix(c, mirror, lens.mul(float(1).sub(d))));
      if (this.ghost < 1) {
        const e = pow(float(1).sub(clamp(dot(Nw, V), 0, 1)), 1.6);
        // deep glass: pale ghosts vanish against snow
        return vec4(T.pow(mix(base, vec3(0.03, 0.22, 0.34), 0.42), vec3(1 / 2.2)), e.mul(0.45).add(0.5).mul(this.ghost));
      }
      return finish(c, wp);
    })();
    if (this.ghost < 1) { m.transparent = true; m.depthWrite = true; }
    void sin; void cut;
    return m;
  }

  private gearPos(): Node {
    const p = attribute('position', 'vec3');
    if (this.ski) return p;
    const a = max(abs(p.x).sub(0.2), 0).div(0.58);
    const f = mix(this.flexU.y, this.flexU.x, step(0, p.x));
    return vec3(p.x, p.y.add(f.mul(a).mul(a)).add(p.x.mul(p.z).mul(this.flexU.z)), p.z);
  }
  private gearMat(art?: BoardArt) {
    const m = mat(null, {});
    m.positionNode = this.gearPos();
    const k = varying(attribute('k', 'float')), u = varying(attribute('uv', 'vec2'));
    const N = normalize(varying(modelWorldMatrix.mul(vec4(attribute('normal', 'vec3'), 0)).xyz));
    const wp = positionWorld;
    let tex: Node = null;
    if (!this.ski) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 512; this.canvas.height = 256;
      drawBoard(this.canvas, art ?? { seed: 1, style: 0, a: 0x18222a, b: 0xd9622b, c: 0xf0e4cf, brand: 'NINTH CHAIR' });
      this.artTex = new THREE.CanvasTexture(this.canvas);
      this.artTex.colorSpace = THREE.SRGBColorSpace;
      this.artTex.flipY = false;
      this.artTex.anisotropy = 4;
      this.artTex.generateMipmaps = true;
      this.artTex.minFilter = THREE.LinearMipmapLinearFilter;
      tex = texture(this.artTex);
    }
    m.fragmentNode = T.Fn(() => {
      const is = (q: number) => float(1).sub(clamp(abs(k.sub(q)), 0, 1));
      const top = is(0), base = is(1), steel = is(2), wall = is(3), bind = is(4), strap = is(5), st = is(6), sb = is(7);
      let col: Node = vec3(0.05).mul(wall).add(vec3(0.035, 0.037, 0.04).mul(bind)).add(vec3(0.07, 0.068, 0.065).mul(strap)).add(vec3(0.42, 0.44, 0.47).mul(steel)).add(this.skiCol.mul(st)).add(vec3(0.03).mul(sb));
      if (tex) col = col.add(tex.sample(vec2(u.x, u.y.mul(0.5))).rgb.mul(top)).add(tex.sample(vec2(u.x, u.y.mul(0.5).add(0.5))).rgb.mul(base));
      const V = normalize(cameraPosition.sub(wp));
      const sun = terrainSun(wp).mul(float(1).sub(treeShadow(wp)));
      const nz = TEX.noise.sample(u.mul(vec2(2.4, 0.6)).add(wp.xz.mul(0))).a;
      const d = smoothstep(0.62, 0.8, nz.add(this.dust.mul(0.5)).add(0.02)).mul(top.add(bind)).mul(0.75);
      const c = lit(mix(col, vec3(0.86, 0.9, 0.95), d), N, sun, 0.1);
      const H = normalize(V.add(U.sunDir));
      const gloss = top.add(base).mul(0.5).add(steel).add(st.mul(0.4));
      const sp = pow(max(dot(N, H), 0), 90).mul(gloss).mul(1.2).mul(sun);
      const F = pow(float(1).sub(clamp(dot(N, V), 0, 1)), 5).mul(0.5).add(0.03).mul(gloss);
      const o = c.add(U.sunCol.mul(sp)).add(mix(U.skyHor, U.skyZen, 0.4).mul(F));
      if (this.ghost < 1) return vec4(vec3(0.08, 0.34, 0.44), 0.85 * this.ghost);
      return finish(o, wp);
    })();
    if (this.ghost < 1) m.transparent = true;
    return m;
  }

  /** Flattened copies for the sun mask. */
  shadowMeshes(): InstanceType<typeof THREE.Mesh>[] {
    if (this.shadows.length) return this.shadows;
    const mk = (geo: G, pos: Node) => {
      const m = new THREE.NodeMaterial();
      const nd = maskNDC(modelWorldMatrix.mul(vec4(pos, 1)).xyz, U.riderMask);
      (m as any).vertexNode = vec4(nd.x, nd.y, 0.5, 1);
      (m as any).fragmentNode = vec4(1, 1, 1, 1);
      m.side = THREE.DoubleSide;
      m.depthTest = false;
      const q = new THREE.Mesh(geo, m);
      q.matrixAutoUpdate = false;
      q.frustumCulled = false;
      return q;
    };
    this.shadows = [mk(bodies![this.outfit.head][1], this.skinned().p), ...this.gear.map((g) => mk(g.geometry as G, this.gearPos()))];
    return this.shadows;
  }

  /** Push rig matrices to the GPU objects. */
  commit() {
    const r = this.root;
    const all = [this.body[0], this.body[1]];
    for (const b of all) { b.matrix.copy(r); b.matrixWorldNeedsUpdate = true; }
    if (this.ski) {
      this.gear[0].matrix.multiplyMatrices(r, this.rig.skis[0]); this.gear[1].matrix.multiplyMatrices(r, this.rig.skis[1]);
      this.gear[2].matrix.multiplyMatrices(r, this.rig.poles[0]); this.gear[3].matrix.multiplyMatrices(r, this.rig.poles[1]);
    } else this.gear[0].matrix.multiplyMatrices(r, this.rig.board);
    for (const g of this.gear) g.matrixWorldNeedsUpdate = true;
    this.flexU.value.set(this.pose.ns > 0 ? this.rig.flexN : this.rig.flexT, this.pose.ns > 0 ? this.rig.flexT : this.rig.flexN, this.rig.twist);
    if (this.shadows.length) {
      this.shadows[0].matrix.copy(r);
      this.shadows[0].matrixWorldNeedsUpdate = true;
      this.gear.forEach((g, i) => { this.shadows[i + 1].matrix.copy(g.matrix); this.shadows[i + 1].matrixWorldNeedsUpdate = true; });
    }
  }
  get boardMesh() { return this.gear[0]; }
}

/** The hero's own high-resolution sun mask. */
export class RiderShadow {
  scene = new THREE.Scene();
  cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  rt: any;
  size: number;
  constructor(r: RiderMesh, size = 256) {
    this.size = size;
    this.rt = new THREE.RenderTarget(size, size, { depthBuffer: false });
    this.scene.add(...r.shadowMeshes());
    TEX.riderMask.value = this.rt.texture;
  }
  render(r: InstanceType<typeof THREE.WebGPURenderer>, at: { x: number; y: number; z: number }, on = true) {
    aimMask(at, 1.7, U.riderMask, this.size);
    this.scene.visible = on;
    const oc = new THREE.Color(), oa = r.getClearAlpha();
    r.getClearColor(oc);
    r.setClearColor(0, 1);
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.cam);
    r.setRenderTarget(null);
    r.setClearColor(oc, oa);
  }
}
void NB; void fogAt; void length;
