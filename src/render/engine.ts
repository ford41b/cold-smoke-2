// Owns the renderer and everything that is drawn. Game code talks to this.
import { THREE } from './tsl.ts';
import { TEX, U } from './shade.ts';
import { noiseTexture, rockTexture } from './textures.ts';
import { SnowPatch, Terrain, backdrop, terrainTextures, type TerrainTextures } from './terrain.ts';
import { Tracks } from './tracks.ts';
import { Forest } from './trees.ts';
import { skyDome, setLight, type Weather } from './sky.ts';
import { TRACK_N, type SnowState } from '../world/snow.ts';
import type { World } from '../world/world.ts';
import { WORLD } from '../world/layout.ts';

export interface Quality {
  name: 'low' | 'medium' | 'high' | 'ultra';
  scale: number;
  maxPx: number;
  split: number;
  detail: number;
  treeNear: number;
  treeMid: number;
  treeFar: number;
  maxFar: number;
  mask: number;
  tracks: number;
  particles: number;
  snowfall: number;
  back: number;
  npcs: number;
  msaa: boolean;
}
export const QUALITY: Record<Quality['name'], Quality> = {
  low: { name: 'low', scale: 1, maxPx: 0.62e6, split: 1.05, detail: 0, treeNear: 26, treeMid: 170, treeFar: 700, maxFar: 7000, mask: 512, tracks: 512, particles: 420, snowfall: 1900, back: 256, npcs: 6, msaa: false },
  medium: { name: 'medium', scale: 1.5, maxPx: 1.05e6, split: 1.25, detail: 1, treeNear: 36, treeMid: 230, treeFar: 1000, maxFar: 13000, mask: 768, tracks: 768, particles: 800, snowfall: 3800, back: 192, npcs: 9, msaa: false },
  high: { name: 'high', scale: 2, maxPx: 1.9e6, split: 1.55, detail: 1, treeNear: 50, treeMid: 300, treeFar: 1350, maxFar: 24000, mask: 1024, tracks: 1024, particles: 1400, snowfall: 6200, back: 160, npcs: 14, msaa: true },
  ultra: { name: 'ultra', scale: 2, maxPx: 3.6e6, split: 1.9, detail: 2, treeNear: 64, treeMid: 380, treeFar: 1700, maxFar: 36000, mask: 1024, tracks: 1024, particles: 2200, snowfall: 9000, back: 128, npcs: 18, msaa: true },
};

export type Updatable = (dt: number, t: number) => void;

export class Engine {
  renderer!: InstanceType<typeof THREE.WebGPURenderer>;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.12, 30000);
  world: World;
  worker: Worker;
  q: Quality;
  tex!: TerrainTextures;
  tracks!: Tracks;
  terrain!: Terrain;
  patch!: SnowPatch;
  sky!: InstanceType<typeof THREE.Mesh>;
  back!: InstanceType<typeof THREE.Mesh>;
  /** extra passes to run before the main render */
  pre: ((r: InstanceType<typeof THREE.WebGPURenderer>) => void)[] = [];
  onWorker: ((m: any) => void)[] = [];
  focus = new THREE.Vector3();
  time = 0;
  dynScale = 1;
  canvas: HTMLCanvasElement;
  isWebGPU = false;
  private sunPending = false;
  private lastSun = new THREE.Vector3(9, 9, 9);
  private trackedT = 0;
  private trackedTex!: InstanceType<typeof THREE.DataTexture>;
  patchOn = true;
  forest!: Forest;

  constructor(canvas: HTMLCanvasElement, world: World, worker: Worker, q: Quality) {
    this.canvas = canvas;
    this.world = world;
    this.worker = worker;
    this.q = q;
  }

  async init(forceWebGL: boolean) {
    const r = new THREE.WebGPURenderer({ canvas: this.canvas, antialias: this.q.msaa, forceWebGL, powerPreference: 'high-performance', alpha: false, stencil: false } as any);
    // materials tone-map and encode themselves; the canvas is written directly
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    await r.init();
    this.renderer = r;
    this.isWebGPU = !!(r.backend as any).isWebGPUBackend;
    TEX.noise.value = noiseTexture();
    this.tex = terrainTextures(this.world, rockTexture());
    this.tracks = new Tracks(this.q.tracks);
    this.worker.onmessage = (e) => this.message(e.data);
    this.terrain = new Terrain(this.world, this.tex, this.tracks, { level: this.q.detail }, { low: 96, medium: 112, high: 176, ultra: 256 }[this.q.name], (m) => this.worker.postMessage(m));
    this.terrain.setSplit(this.q.split);
    this.scene.add(this.terrain.group);
    this.patch = new SnowPatch(this.world, this.terrain, this.tracks, { level: this.q.detail });
    this.scene.add(this.patch.mesh);
    this.sky = skyDome();
    this.scene.add(this.sky);
    this.back = backdrop(this.world, this.q.back, this.tex);
    this.scene.add(this.back);
    this.forest = new Forest(r, this.q, (m) => this.worker.postMessage(m));
    this.scene.add(this.forest.group);
    this.onWorker.push((m) => m.t === 'trees' && this.forest.onTrees(m.d));
    this.resize();
    // turned phones, browser bars, full screen, split view: the picture follows the glass
    const changed = () => { this.stale = true; };
    new ResizeObserver(changed).observe(this.canvas);
    for (const e of ['resize', 'orientationchange']) window.addEventListener(e, () => { changed(); setTimeout(changed, 350); });
  }
  /** the canvas may have changed shape since the last frame */
  private stale = false;

  private message(m: any) {
    if (m.t === 'normal') {
      const t = new THREE.DataTexture(m.data, m.n, m.n, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      this.tex.normal.value = t;
      this.normalReady = true;
    } else if (m.t === 'tile') this.terrain.onTile(m.key, m.d);
    else if (m.t === 'sun') {
      const t = new THREE.DataTexture(m.data, m.n, m.n, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      const old = TEX.sun.value;
      TEX.sun.value = t;
      this.sunData = m.data;
      this.sunN = m.n;
      old?.dispose?.();
      this.sunPending = false;
    } else for (const f of this.onWorker) f(m);
  }
  normalReady = false;
  private sunData: Uint8Array | null = null;
  private sunN = 0;
  /** how much sun reaches a point, 0..1 */
  sunAt(x: number, z: number): number {
    if (!this.sunData) return 1;
    const n = this.sunN, i = Math.min(n - 1, Math.max(0, Math.floor((x / WORLD.size) * n))), j = Math.min(n - 1, Math.max(0, Math.floor((z / WORLD.size) * n)));
    return this.sunData[(j * n + i) * 4] / 255;
  }

  setDay(hour: number, w: Weather, maxEl: number) {
    const l = setLight(hour, w, maxEl);
    const s = U.sunDir.value;
    if (!this.sunPending && this.lastSun.distanceToSquared(s) > 0.0004) {
      this.lastSun.copy(s);
      this.sunPending = true;
      this.worker.postMessage({ t: 'sun', x: s.x, y: s.y, z: s.z, n: 512 });
    }
    return l;
  }

  syncTracked(snow: SnowState, force = false) {
    if (!snow.trackedDirty || (!force && this.time - this.trackedT < 3)) return;
    this.trackedT = this.time;
    snow.trackedDirty = false;
    if (!this.trackedTex) {
      this.trackedTex = new THREE.DataTexture(snow.tracked as Uint8Array<ArrayBuffer>, TRACK_N, TRACK_N, THREE.RedFormat, THREE.UnsignedByteType);
      this.trackedTex.minFilter = this.trackedTex.magFilter = THREE.LinearFilter;
      this.tex.tracked.value = this.trackedTex;
    }
    this.trackedTex.needsUpdate = true;
  }

  private w = 0;
  private h = 0;
  private dpr = 0;
  resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.w = w; this.h = h; this.dpr = devicePixelRatio || 1;
    let pr = Math.min(devicePixelRatio || 1, this.q.scale);
    const px = w * h * pr * pr;
    if (px > this.q.maxPx) pr *= Math.sqrt(this.q.maxPx / px);
    pr *= this.dynScale;
    this.renderer.setPixelRatio(Math.max(0.35, pr));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Give up one thing at a time when the phone cannot keep pace. */
  shed(step: number) {
    const q = (this.q = { ...this.q });
    if (step === 1) { q.maxPx *= 0.8; q.treeFar *= 0.8; }
    if (step === 2) { q.split *= 0.85; this.terrain.setSplit(q.split); q.treeNear *= 0.7; }
    if (step === 3) { q.maxPx *= 0.8; q.treeMid *= 0.75; }
    if (step === 4) { q.split = Math.max(0.95, q.split * 0.85); this.terrain.setSplit(q.split); q.treeFar *= 0.75; }
    if (step === 5) { q.maxPx *= 0.75; this.patchOn = false; }
    this.forest.retune(q);
    this.dynScale = 0.9;
    this.resize();
  }
  restore() {
    const base = QUALITY[this.q.name];
    if (!base) return;
    this.q = { ...base };
    this.terrain.setSplit(this.q.split);
    this.patchOn = true;
    this.forest.retune(this.q);
    this.dynScale = 1;
    this.resize();
  }

  /** stream terrain without drawing (loading screen) */
  stream(x: number, y: number, z: number) {
    this.terrain.update(x, y, z);
    this.forest.update(x, z);
  }

  render(dt: number) {
    // done here, not in the event, so a cleared canvas is never shown
    if (this.stale || (devicePixelRatio || 1) !== this.dpr) {
      this.stale = false;
      const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
      if (w > 0 && h > 0 && (w !== this.w || h !== this.h || (devicePixelRatio || 1) !== this.dpr)) this.resize();
    }
    this.time += dt;
    U.time.value = this.time;
    const c = this.camera.position;
    U.focus.value.copy(this.focus);
    this.sky.position.copy(c);
    this.terrain.update(c.x, c.y, c.z, this.camera);
    this.patch.update(this.focus.x, this.focus.z, this.patchOn && c.distanceToSquared(this.focus) < 90 * 90 && this.focus.x > 10 && this.focus.x < WORLD.size - 10);
    this.tracks.render(this.renderer, this.focus.x, this.focus.z, this.time);
    this.forest.update(c.x, c.z);
    this.forest.renderMask(this.renderer, this.focus);
    for (const f of this.pre) f(this.renderer);
    this.renderer.render(this.scene, this.camera);
  }
}
