// Quadtree terrain fed by the world worker, plus the snow surface shader.
import { T, THREE, type Node } from './tsl.ts';
import { U, TEX, finish, lit, mat, riderShadow, terrainSun, treeShadow, worldUV } from './shade.ts';
import { WORLD, LAKE } from '../world/layout.ts';
import { LEVELS, SEG, tileIndex, tileSize, type TileData } from '../world/chunk.ts';
import type { World } from '../world/world.ts';
import type { Tracks } from './tracks.ts';

const { attribute, uniform, vec2, vec3, vec4, float, texture, mix, clamp, max, min, dot, pow, length, normalize, smoothstep, cameraPosition, positionWorld, positionLocal, modelWorldMatrix, sin, cos, abs, fwidth, varying, floor, fract, step, exp } = T;

export interface TerrainTextures {
  mapA: Node;
  mapB: Node;
  normal: Node;
  rock: Node;
  tracked: Node;
}

const mapTex = (data: Uint8Array, n: number) => {
  const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
};

export function terrainTextures(w: World, rock: InstanceType<typeof THREE.Texture>): TerrainTextures {
  const flat = new Uint8Array(16).fill(128);
  return {
    mapA: texture(mapTex(w.mapA, WORLD.mapN)),
    mapB: texture(mapTex(w.mapB, WORLD.mapN)),
    normal: texture(mapTex(flat, 2)),
    rock: texture(rock),
    tracked: texture(new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat, THREE.UnsignedByteType)),
  };
}

export interface SnowDetail {
  /** 0 low, 1 medium, 2 high */
  level: number;
}

/** Everything that makes a snow pixel. Nv = interpolated geometry normal. */
export function snowColor(wp: Node, Nv: Node, tx: TerrainTextures, tracks: Tracks, detail: SnowDetail): Node {
  const uvW = worldUV(wp.add(vec3(-2, 0, -2)));
  const A = tx.mapA.sample(uvW);
  const B = tx.mapB.sample(uvW);
  const G = tx.normal.sample(worldUV(wp));
  const toCam = cameraPosition.sub(wp);
  const dist = length(toCam);
  const V = toCam.div(max(dist, 0.001));
  const groom = smoothstep(0.35, 0.7, A.r);
  const trees = A.g;
  const mog = A.a;
  const expo = B.b;
  const nXZ = G.rg.mul(2).sub(1);
  const Nm = vec3(nXZ.x, max(float(1).sub(dot(nXZ, nXZ)), 0.02).sqrt(), nXZ.y);
  const farK = smoothstep(70, 260, dist);
  const N0 = normalize(mix(normalize(Nv), Nm, farK)).toVar();

  const n1 = TEX.noise.sample(wp.xz.mul(1 / 7.3)).toVar();
  const n2 = TEX.noise.sample(wp.xz.mul(1 / 46)).toVar();
  const rockN = tx.rock.sample(wp.xz.mul(1 / 13).add(vec2(wp.y.mul(0.045), wp.y.mul(0.03))));
  const rockN2 = tx.rock.sample(vec2(wp.y.mul(1 / 21).add(n2.b.mul(0.12)), wp.x.add(wp.z.mul(0.7)).mul(1 / 47)));

  // ---- rock where snow cannot hold
  const steep = float(1).sub(N0.y);
  const rk = A.b.add(U.thin.mul(0.2)).add(rockN2.b.sub(0.5).mul(0.55)).add(steep.sub(0.32).mul(0.9));
  const rockMask = smoothstep(0.6, 0.78, rk).mul(float(1).sub(groom)).mul(float(1).sub(smoothstep(0.02, 0.4, B.a))).toVar();

  // ---- tracked-out powder (session + resort traffic)
  const wild = float(1).sub(groom).mul(float(1).sub(mog));
  const trk = tx.tracked.sample(worldUV(wp)).r;
  const near = smoothstep(90, 12, dist);
  const close = smoothstep(26, 5, dist);
  const mid = smoothstep(420, 60, dist);

  // detail slope, xz
  let d = n1.rg.sub(0.5).mul(mix(float(0.14), float(0.3), wild)).mul(near)
    .add(n2.rg.sub(0.5).mul(mix(float(0.1), float(0.34), wild)).mul(mid));
  // chopped-up powder: crossed ruts
  const ruts = TEX.noise.sample(vec2(wp.x.mul(1 / 3.1).add(wp.z.mul(0.13)), wp.z.mul(1 / 17).sub(wp.x.mul(0.05)))).rg.sub(0.5);
  d = d.add(ruts.mul(trk).mul(wild).mul(1.5).mul(mid));
  // wind ripples on exposed snow
  const wdir = normalize(U.wind.xz.add(vec2(0.001, 0)));
  const rip = sin(dot(wp.xz, wdir).mul(3.4).add(n2.b.mul(26)).add(n1.b.mul(3)));
  d = d.add(wdir.mul(rip).mul(smoothstep(0.55, 0.95, expo)).mul(wild).mul(0.12).mul(near));
  // corduroy
  const gd = normalize(B.rg.mul(2).sub(1).add(vec2(0.0001, 0)));
  const across = dot(wp.xz, vec2(gd.y.negate(), gd.x));
  const cPh = across.mul(2 * Math.PI / 0.105);
  const cFade = smoothstep(2.4, 0.5, fwidth(cPh));
  const cord = groom.mul(float(1).sub(clamp(trk.mul(0.55), 0, 1))).mul(cFade).mul(float(1).sub(U.fresh.mul(5).clamp(0, 0.85)));
  // grooming passes read as broad stripes from a distance
  const pass = smoothstep(0.46, 0.5, abs(fract(across.div(5.2)).sub(0.5))).mul(groom).mul(mid);

  // ---- the player's own tracks
  const tn = tracks.sampleNear(wp).mul(tracks.nearMask(wp)).toVar();
  const e = 0.05;
  const hgt = (o: Node) => { const s = tracks.sampleNear(wp.add(o)); return s.b.mul(0.5).sub(s.r.mul(0.5)); };
  const h0 = tn.b.mul(0.5).sub(tn.r.mul(0.5));
  const tdx = hgt(vec3(e, 0, 0)).sub(h0).div(e), tdz = hgt(vec3(0, 0, e)).sub(h0).div(e);
  const tmask = tracks.nearMask(wp).mul(smoothstep(24, 6, dist));
  const tf = tracks.sampleFar(wp).mul(float(1).sub(tmask)).toVar();
  const fresh1 = float(1).sub(clamp(tn.g.mul(1.6).add(tn.r.mul(4)), 0, 1));
  d = d.add(vec2(gd.y.negate(), gd.x).mul(cos(cPh)).mul(cord).mul(0.34).mul(fresh1));
  const slope = d.sub(vec2(tdx, tdz).negate().mul(tmask).mul(-1).mul(0.95));
  const Ns = normalize(N0.sub(vec3(slope.x, 0, slope.y)));

  // ---- rock shading normal
  const Nr = normalize(N0.add(vec3(rockN.r.sub(0.5), rockN2.r.sub(0.5).mul(0.6), rockN.g.sub(0.5)).mul(1.5)));

  // ---- light
  const vis = terrainSun(wp).mul(float(1).sub(treeShadow(wp).mul(0.86))).mul(float(1).sub(riderShadow(wp).mul(0.92)));
  const canopy = tx.mapA.sample(uvW.add(U.sunDir.xz.mul(7 / WORLD.size))).g;
  const treeDark = canopy.mul(smoothstep(30, 110, dist)).mul(0.62);
  const visT = vis.mul(float(1).sub(treeDark));
  const ao = G.b.mul(float(1).sub(trees.mul(0.35))).mul(float(1).sub(tn.r.mul(0.35)));

  const iceK = clamp(U.ice.mul(smoothstep(0.35, 0.9, expo).add(0.25)).add(tn.g.mul(U.ice)), 0, 1).mul(float(1).sub(U.wet));
  let snow = vec3(0.9, 0.925, 0.955);
  snow = snow.mul(float(1).sub(n1.b.sub(0.5).mul(0.05).mul(near))).mul(float(1).sub(n2.b.sub(0.5).mul(0.05)));
  snow = snow.sub(pass.mul(0.035)).sub(clamp(trk.mul(wild), 0, 1).mul(0.045));
  snow = mix(snow, vec3(0.72, 0.8, 0.88), iceK.mul(0.55));
  snow = mix(snow, vec3(0.8, 0.83, 0.85), U.wet.mul(0.4));
  snow = snow.mul(float(1).sub(clamp(tn.g.mul(0.1).add(tn.r.mul(0.16)).add(tf.g.mul(0.11)).add(tf.r.mul(0.12)), 0, 0.3)));

  let col = lit(snow, Ns, visT, 0.16, ao);
  // light that comes back out of the snowpack: cool in shade, warm at grazing sun
  const nl = dot(Ns, U.sunDir);
  const sss = smoothstep(-0.25, 0.25, nl).mul(smoothstep(0.55, 0.0, nl));
  col = col.add(U.sunCol.mul(vec3(0.1, 0.055, 0.04)).mul(sss).mul(visT));
  col = col.add(U.ambUp.mul(vec3(0.0, 0.03, 0.08)).mul(tn.r));
  // sheen on ice, wet snow and polished tracks
  const H = normalize(V.add(U.sunDir));
  const gl = clamp(iceK.mul(0.9).add(U.wet.mul(0.5)).add(tn.g.mul(0.12)), 0, 1);
  const nh = max(dot(Ns, H), 0);
  col = col.add(U.sunCol.mul(pow(nh, mix(float(18), float(160), iceK)).mul(gl).mul(0.55).mul(visT)));
  const fres = pow(float(1).sub(max(dot(Ns, V), 0)), 4);
  col = col.add(U.skyHor.mul(fres).mul(gl.mul(0.5).add(0.05)));
  // crystals catching the sun
  if (detail.level > 0) {
    const cell = wp.xz.mul(38);
    const g1 = TEX.noise.sample(floor(cell).add(0.5).div(256));
    const g2 = TEX.noise.sample(floor(cell.mul(0.37)).add(0.5).div(256));
    const tw = fract(g1.a.add(dot(V, vec3(7.1, 3.3, 5.7))).add(g2.a.mul(3)));
    const spark = smoothstep(0.965, 1, tw).mul(smoothstep(0.62, 0.95, g2.a.add(g1.r.mul(0.35)))).mul(close).mul(pow(nh, 3));
    col = col.add(U.sunCol.mul(spark).mul(3.2).mul(visT).mul(float(1).sub(U.wet)));
    const farS = smoothstep(0.93, 1, TEX.noise.sample(wp.xz.mul(1 / 2.7).add(V.xz.mul(0.4))).a).mul(smoothstep(140, 20, dist)).mul(pow(nh, 10));
    col = col.add(U.sunCol.mul(farS).mul(0.5).mul(visT));
  }

  // ---- rock
  const rb = rockN.b.mul(0.55).add(rockN2.b.mul(0.6));
  let rockC = mix(vec3(0.075, 0.07, 0.07), vec3(0.25, 0.225, 0.205), rb);
  rockC = mix(rockC, vec3(0.2, 0.135, 0.09), smoothstep(0.6, 0.85, rockN2.a).mul(0.45));
  const ledge = smoothstep(0.72, 0.86, Nr.y.add(rockN2.b.mul(0.12)));
  const rockL = lit(mix(rockC, snow, ledge.mul(0.92)), Nr, visT, 0.05, ao.mul(0.95));
  col = mix(col, rockL, rockMask);

  // ---- far forest: the tint takes over where individual trees stop
  const ft = smoothstep(900, 1500, dist).mul(smoothstep(0.16, 0.5, trees.add(n2.b.sub(0.5).mul(0.35))));
  const tN = normalize(N0.add(vec3(n1.r.sub(0.5), 0.1, n1.g.sub(0.5)).mul(1.4)));
  const forest = lit(mix(vec3(0.028, 0.045, 0.036), vec3(0.42, 0.46, 0.48), clamp(U.fresh.mul(2.2), 0, 0.5).add(n1.b.mul(0.14))), tN, terrainSun(wp), 0.3, ao);
  col = mix(col, forest, ft.mul(0.9));

  // ---- spindrift racing over ridges in the wind
  const wl = length(U.wind.xz);
  const s1 = TEX.noise.sample(vec2(dot(wp.xz, wdir).mul(1 / 60).sub(U.time.mul(wl).mul(1 / 62)), across.mul(1 / 13).add(wp.y.mul(0.02)))).b;
  const dr = smoothstep(0.58, 0.9, s1).mul(U.drift).mul(smoothstep(0.35, 0.9, expo)).mul(smoothstep(400, 30, dist));
  col = mix(col, U.skyHor.mul(0.75).add(U.sunCol.mul(0.22).mul(vis)), dr.mul(0.6));
  void vec4; void min; void step; void exp; void positionLocal; void modelWorldMatrix; void varying; void uniform; void smoothstep;
  return col;
}

interface Tile {
  lv: number;
  i: number;
  j: number;
  /** place in the height atlas, or -1 while the worker is still on it */
  slot: number;
  asked: boolean;
  used: number;
  r: number;
  y: number;
  d: number;
}

const VN = SEG + 3, CELLS = 2, SIDE = VN * CELLS;

/**
 * Every tile is the same grid, so all of them go out in one instanced draw.
 * Heights, morph targets and normals live in a float texture array, four tiles
 * to a layer; a new tile uploads one layer and nothing else moves.
 */
export class Terrain {
  group = new THREE.Group();
  mesh: InstanceType<typeof THREE.Mesh>;
  private tiles = new Map<string, Tile>();
  private slots: (Tile | null)[];
  private free: number[] = [];
  private data: Float32Array;
  private atlas: InstanceType<typeof THREE.DataArrayTexture>;
  private geo: InstanceType<typeof THREE.InstancedBufferGeometry>;
  private iT: InstanceType<typeof THREE.InstancedBufferAttribute>;
  private iS: InstanceType<typeof THREE.InstancedBufferAttribute>;
  private mtl: InstanceType<typeof THREE.NodeMaterial>;
  private post: (m: unknown) => void;
  private frame = 0;
  private inflight = 0;
  private w: World;
  private fr = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sp = new THREE.Sphere();
  tex: TerrainTextures;
  splitK = uniform(1.55);
  /** patch rectangle that replaces the terrain near the rider: x, z, half size, drop */
  patchRect = uniform(new THREE.Vector4(0, 0, 0, 0));
  ready = false;
  tris = 0;

  constructor(w: World, tex: TerrainTextures, tracks: Tracks, detail: SnowDetail, layers: number, post: (m: unknown) => void) {
    this.w = w;
    this.tex = tex;
    this.post = post;
    const count = layers * CELLS * CELLS;
    this.slots = new Array(count).fill(null);
    for (let k = count - 1; k >= 0; k--) this.free.push(k);
    this.data = new Float32Array(SIDE * SIDE * 4 * layers);
    const A = (this.atlas = new THREE.DataArrayTexture(this.data as Float32Array<ArrayBuffer>, SIDE, SIDE, layers));
    A.format = THREE.RGBAFormat; A.type = THREE.FloatType;
    A.minFilter = A.magFilter = THREE.NearestFilter;
    A.generateMipmaps = false;
    A.needsUpdate = true;
    const g = (this.geo = new THREE.InstancedBufferGeometry()), P = new Float32Array(VN * VN * 3);
    for (let j = 0; j < VN; j++) for (let i = 0; i < VN; i++) { P[(j * VN + i) * 3] = i; P[(j * VN + i) * 3 + 2] = j; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setIndex(new THREE.BufferAttribute(tileIndex(), 1));
    this.iT = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.iS = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    this.iT.setUsage(THREE.DynamicDrawUsage); this.iS.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iT', this.iT);
    g.setAttribute('iS', this.iS);
    g.instanceCount = 0;

    const pos = attribute('position', 'vec3'), it = attribute('iT', 'vec4'), is = attribute('iS', 'vec3');
    const h = T.textureLoad(A, T.ivec2(pos.xz.add(is.xy).add(0.5))).depth(T.int(is.z.add(0.5))).toVar();
    const size = it.z;
    const wxz = clamp(pos.xz.sub(1), 0, SEG).mul(it.w).add(it.xy).toVar();
    const d = length(wxz.sub(cameraPosition.xz));
    const k = smoothstep(size.mul(this.splitK).mul(1.45), size.mul(this.splitK).mul(1.92), d);
    // duck under the detail patch
    const pr = this.patchRect;
    const q = max(abs(wxz.x.sub(pr.x)), abs(wxz.y.sub(pr.y)));
    const duck = smoothstep(pr.z.sub(0.55), pr.z.sub(1.1), q).mul(pr.w);
    const y = h.x.add(h.y.mul(k)).sub(duck);
    const N = varying(vec3(h.z, max(float(1).sub(h.z.mul(h.z)).sub(h.w.mul(h.w)), 0.0004).sqrt(), h.w));
    this.mtl = mat(null, {});
    (this.mtl as any).positionNode = vec3(wxz.x, y, wxz.y);
    (this.mtl as any).fragmentNode = finish(snowColor(positionWorld, N, tex, tracks, detail));
    this.mesh = new THREE.Mesh(g, this.mtl);
    this.mesh.name = 'terrain';
    this.mesh.frustumCulled = false;
    // the dearest pixels on screen: let everything standing in front go first
    this.mesh.renderOrder = 1;
    this.group.add(this.mesh);
  }

  setSplit(k: number) {
    this.splitK.value = k;
  }

  onTile(key: string, d: TileData) {
    this.inflight--;
    const t = this.tiles.get(key);
    if (!t) return;
    const s = this.take();
    if (s < 0) { t.asked = false; return; }
    this.slots[s] = t;
    const layer = s >> 2, ox = (s & 1) * VN, oy = ((s >> 1) & 1) * VN, D = this.data, base = layer * SIDE * SIDE * 4;
    for (let b = 0; b < VN; b++) for (let a = 0; a < VN; a++) {
      const k = b * VN + a, o = base + ((oy + b) * SIDE + ox + a) * 4;
      D[o] = d.pos[k * 3 + 1]; D[o + 1] = d.mor[k]; D[o + 2] = d.nrm[k * 4] / 127; D[o + 3] = d.nrm[k * 4 + 2] / 127;
    }
    this.atlas.addLayerUpdate(layer);
    this.atlas.needsUpdate = true;
    const z = tileSize(t.lv);
    t.slot = s; t.y = (d.minY + d.maxY) / 2; t.r = Math.hypot(z * 0.7072, (d.maxY - d.minY) / 2 + 2);
  }
  /** a free place in the atlas, giving up whatever has gone longest without being looked at */
  private take(): number {
    const f = this.free.pop();
    if (f !== undefined) return f;
    let at = -1, old = this.frame - 20;
    for (let k = 0; k < this.slots.length; k++) { const t = this.slots[k]!; if (t.used < old && t.lv < LEVELS - 2) { old = t.used; at = k; } }
    if (at >= 0) { const t = this.slots[at]!; this.tiles.delete(`${t.lv}_${t.i}_${t.j}`); this.slots[at] = null; }
    return at;
  }

  private get(lv: number, i: number, j: number): Tile {
    const key = `${lv}_${i}_${j}`;
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, (t = { lv, i, j, slot: -1, asked: false, used: 0, r: 0, y: 0, d: 0 }));
    t.used = this.frame;
    return t;
  }
  private want: { t: Tile; pri: number }[] = [];

  private visit(lv: number, i: number, j: number, cx: number, cy: number, cz: number, show: Tile[]): boolean {
    const s = tileSize(lv);
    const dx = Math.max(i * s - cx, 0, cx - (i + 1) * s), dz = Math.max(j * s - cz, 0, cz - (j + 1) * s);
    const gy = lv > 4 ? 0 : Math.max(0, cy - this.w.baseH((i + 0.5) * s, (j + 0.5) * s) - s * 0.5) * 0.7;
    const d = Math.hypot(dx, dz, gy);
    const t = this.get(lv, i, j);
    t.d = d;
    if (t.slot < 0 && !t.asked) this.want.push({ t, pri: d / s - lv * 0.5 });
    if (lv > 0 && d < s * this.splitK.value) {
      const at = show.length;
      let ok = true;
      for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) ok = this.visit(lv - 1, i * 2 + a, j * 2 + b, cx, cy, cz, show) && ok;
      if (ok) return true;
      show.length = at;
    }
    if (t.slot >= 0) { show.push(t); return true; }
    return false;
  }

  update(cx: number, cy: number, cz: number, cam?: InstanceType<typeof THREE.Camera>) {
    this.frame++;
    this.want.length = 0;
    const show: Tile[] = [];
    const n = Math.ceil(WORLD.size / tileSize(LEVELS - 1));
    let ok = true;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) ok = this.visit(LEVELS - 1, i, j, cx, cy, cz, show) && ok;
    this.ready = ok;
    if (cam) {
      cam.updateMatrixWorld();
      this.fr.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), cam.coordinateSystem);
      // near tiles first, so the ones behind a ridge cost nothing to shade
      show.sort((a, b) => a.d - b.d);
      const A = this.iT.array as Float32Array, B = this.iS.array as Float32Array, sp = this.sp;
      let k = 0;
      for (const t of show) {
        const z = tileSize(t.lv), x0 = t.i * z, z0 = t.j * z;
        sp.center.set(x0 + z / 2, t.y, z0 + z / 2); sp.radius = t.r;
        if (!this.fr.intersectsSphere(sp)) continue;
        A[k * 4] = x0; A[k * 4 + 1] = z0; A[k * 4 + 2] = z; A[k * 4 + 3] = z / SEG;
        B[k * 3] = (t.slot & 1) * VN; B[k * 3 + 1] = ((t.slot >> 1) & 1) * VN; B[k * 3 + 2] = t.slot >> 2;
        k++;
      }
      this.geo.instanceCount = k;
      this.mesh.visible = k > 0;
      this.iT.clearUpdateRanges(); this.iS.clearUpdateRanges();
      this.iT.addUpdateRange(0, k * 4); this.iS.addUpdateRange(0, k * 3);
      this.iT.needsUpdate = this.iS.needsUpdate = true;
      this.tris = k * SEG * SEG * 2;
    }
    this.want.sort((a, b) => a.pri - b.pri);
    for (const { t } of this.want) {
      if (this.inflight > 5) break;
      t.asked = true;
      this.inflight++;
      this.post({ t: 'tile', key: `${t.lv}_${t.i}_${t.j}`, lv: t.lv, i: t.i, j: t.j });
    }
  }
  get pending() {
    return this.inflight + this.want.length;
  }
}

/** Fine grid that follows the rider so boards carve real trenches in the mesh. */
export class SnowPatch {
  mesh: InstanceType<typeof THREE.Mesh>;
  readonly n = 112;
  readonly st = 0.14;
  private data: Float32Array;
  private htex: InstanceType<typeof THREE.DataTexture>;
  private oi = 1 << 30;
  private oj = 1 << 30;
  private origin = uniform(new THREE.Vector4(0, 0, 0, 0));
  private w: World;
  private t: Terrain;
  constructor(w: World, terrain: Terrain, tracks: Tracks, detail: SnowDetail) {
    this.w = w;
    this.t = terrain;
    const n = this.n, st = this.st;
    this.data = new Float32Array(n * n);
    this.htex = new THREE.DataTexture(this.data as Float32Array<ArrayBuffer>, n, n, THREE.RedFormat, THREE.FloatType);
    this.htex.minFilter = this.htex.magFilter = THREE.NearestFilter;
    this.htex.wrapS = this.htex.wrapT = THREE.RepeatWrapping;
    const g = new THREE.BufferGeometry();
    const P = new Float32Array(n * n * 3);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { P[(j * n + i) * 3] = i; P[(j * n + i) * 3 + 1] = i === 0 || j === 0 || i === n - 1 || j === n - 1 ? 1 : 0; P[(j * n + i) * 3 + 2] = j; }
    const idx = new Uint16Array((n - 1) * (n - 1) * 6);
    let k = 0;
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const v = j * n + i; idx[k++] = v; idx[k++] = v + n; idx[k++] = v + 1; idx[k++] = v + 1; idx[k++] = v + n; idx[k++] = v + n + 1; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const pos = attribute('position', 'vec3');
    const o = this.origin;
    const gi = pos.xz.add(o.xy);
    const wxz = gi.mul(st);
    const ht = texture(this.htex);
    const at = (dx: number, dz: number) => ht.sample(gi.add(vec2(dx, dz)).add(0.5).div(n)).level(0).r;
    const h = at(0, 0);
    // clamp neighbours to the grid so the toroidal seam never leaks in
    const lx = clamp(pos.x, 1, n - 2).sub(pos.x), lz = clamp(pos.z, 1, n - 2).sub(pos.z);
    const s = (dx: Node, dz: Node) => ht.sample(gi.add(vec2(lx.add(dx), lz.add(dz))).add(0.5).div(n)).level(0).r;
    const nx = s(-1, 0).sub(s(1, 0)), nz = s(0, -1).sub(s(0, 1));
    const N = varying(normalize(vec3(nx, 2 * st, nz)));
    const wp0 = vec3(wxz.x, h, wxz.y);
    const tr = tracks.nearTex.sample(wp0.xz.sub(tracks.uNear.xy).mul(tracks.uNear.z).mul(0.5).add(0.5)).level(0);
    const rim = smoothstep(0, 3, min(min(pos.x, float(n - 1).sub(pos.x)), min(pos.z, float(n - 1).sub(pos.z))));
    const y = h.add(tr.b.mul(0.42).sub(tr.r.mul(0.5)).mul(rim)).sub(pos.y.mul(0.25)).add(0.004);
    const m = mat(null, {});
    (m as any).positionNode = vec3(wxz.x, y, wxz.y);
    (m as any).fragmentNode = finish(snowColor(positionWorld, N, terrain.tex, tracks, detail));
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }
  update(x: number, z: number, on: boolean) {
    this.mesh.visible = on;
    if (!on) { this.t.patchRect.value.w = 0; return; }
    const n = this.n, st = this.st;
    const ni = Math.round(x / st) - (n >> 1), nj = Math.round(z / st) - (n >> 1);
    if (ni === this.oi && nj === this.oj) { this.t.patchRect.value.w = 0.7; return; }
    const full = Math.abs(ni - this.oi) >= n || Math.abs(nj - this.oj) >= n;
    const mod = (a: number) => ((a % n) + n) % n;
    const D = this.data, w = this.w;
    if (full) for (let j = nj; j < nj + n; j++) for (let i = ni; i < ni + n; i++) D[mod(j) * n + mod(i)] = w.heightAt(i * st, j * st);
    else {
      // only the freshly uncovered columns and rows
      for (let i = ni; i < ni + n; i++) {
        if (i >= this.oi && i < this.oi + n) continue;
        for (let j = nj; j < nj + n; j++) D[mod(j) * n + mod(i)] = w.heightAt(i * st, j * st);
      }
      for (let j = nj; j < nj + n; j++) {
        if (j >= this.oj && j < this.oj + n) continue;
        for (let i = ni; i < ni + n; i++) D[mod(j) * n + mod(i)] = w.heightAt(i * st, j * st);
      }
    }
    this.htex.needsUpdate = true;
    this.oi = ni;
    this.oj = nj;
    this.origin.value.set(ni, nj, 0, 0);
    this.t.patchRect.value.set((ni + (n - 1) / 2) * st, (nj + (n - 1) / 2) * st, ((n - 1) / 2) * st, 0.7);
  }
}

/** Mountains beyond the playable range. */
export function backdrop(w: World, step: number, tex: TerrainTextures): InstanceType<typeof THREE.Mesh> {
  const half = WORLD.size / 2, R = 14500;
  const n = Math.floor((R * 2) / step) + 1;
  const P = new Float32Array(n * n * 3), Nn = new Float32Array(n * n * 3);
  const inside = (x: number, z: number) => x > 120 && z > 120 && x < WORLD.size - 120 && z < WORLD.size - 120;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = half - R + i * step, z = half - R + j * step, k = (j * n + i) * 3;
      const e = Math.max(-x, x - WORLD.size, -z, z - WORLD.size);
      P[k] = x;
      P[k + 1] = w.backH(x, z) - (e < 0 ? 60 : Math.max(0, 40 - e * 0.2));
      P[k + 2] = z;
      const s = 64;
      const nx = w.backH(x - s, z) - w.backH(x + s, z), nz = w.backH(x, z - s) - w.backH(x, z + s), l = 1 / Math.hypot(nx, 2 * s, nz);
      Nn[k] = nx * l; Nn[k + 1] = 2 * s * l; Nn[k + 2] = nz * l;
    }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++)
    for (let i = 0; i < n - 1; i++) {
      const v = j * n + i;
      const x = P[v * 3], z = P[v * 3 + 2];
      if (inside(x, z) && inside(x + step, z + step)) continue;
      idx.push(v, v + n, v + 1, v + 1, v + n, v + n + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(Nn, 3));
  g.setIndex(idx);
  const wp = positionWorld;
  const N0 = normalize(varying(attribute('normal', 'vec3')));
  const r1 = tex.rock.sample(wp.xz.mul(1 / 900).add(vec2(wp.y.mul(0.0011), 0)));
  const r2 = tex.rock.sample(wp.xz.mul(1 / 260));
  const N = normalize(N0.add(vec3(r1.r.sub(0.5), 0, r1.g.sub(0.5)).mul(0.9)).add(vec3(r2.r.sub(0.5), 0, r2.g.sub(0.5)).mul(0.5)));
  const rock = smoothstep(0.24, 0.42, float(1).sub(N.y).add(r2.b.sub(0.5).mul(0.2)));
  const tl = smoothstep(2250, 1950, wp.y.add(r1.b.sub(0.5).mul(500))).mul(smoothstep(0.35, 0.2, float(1).sub(N0.y)));
  let alb = mix(vec3(0.88, 0.91, 0.95), vec3(0.16, 0.15, 0.15), rock.mul(0.85));
  alb = mix(alb, vec3(0.05, 0.075, 0.065), tl.mul(0.85));
  const c = TEX.noise.sample(wp.xz.mul(1 / 5200).add(vec2(U.time.mul(0.0006), 0))).b;
  const vis = float(1).sub(smoothstep(float(0.8).sub(U.cloud.mul(0.4)), 1, c).mul(0.6));
  const m = new THREE.Mesh(g, mat(finish(lit(alb, N, vis, 0.1))));
  m.frustumCulled = false;
  return m;
}
export { LAKE };
