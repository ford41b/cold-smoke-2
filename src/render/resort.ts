// Builds everything people put on the mountain and keeps the few moving parts
// moving: signs, buildings, rails, park paint, cars, cats, guns.
import { T, THREE } from './tsl.ts';
import { U, finish, lit, mat, terrainSun } from './shade.ts';
import { Solid, cable, solid, solidInstanced, night, lin } from './solid.ts';
import { BUILDINGS, CAVES, HELIPAD, PARKING, type Building, type Resort } from '../world/resort.ts';
import type { World } from '../world/world.ts';
import type { Rating } from '../world/layout.ts';
import { VILLAGE } from '../world/layout.ts';
import { mulberry32 } from '../core/noise.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';

const { uv, vec3, vec4, float, positionWorld, normalWorld, normalize, mix, texture, attribute, positionLocal, smoothstep, clamp: tclamp, dot, cameraPosition, max, fract, abs } = T;
type Mesh = import('three/webgpu').Mesh;
type O3D = import('three/webgpu').Object3D;
const M4 = () => new THREE.Matrix4();

export const RATING_HEX: Record<Rating, number> = { green: 0x1e8a53, blue: 0x1d63c4, black: 0x10181c, double: 0x10181c, park: 0xe8641b, track: 0x7a3f9d };

function building(g: Solid, b: Building) {
  const r = mulberry32(b.id.length * 77 + Math.floor(b.x));
  const W = b.w, D = b.d, H = b.h, trim = 0x2d2119, rh = (D / 2) * b.pitch;
  if (b.kind === 'yurt') {
    g.paint(b.wall).tube(W / 2, W / 2, H, 16, 0, false).paint(b.roof, { snow: 0.9 }).push().move(0, H, 0).tube(W / 2 + 0.35, 0.5, 2, 16).pop();
    g.paint(0x3a2a1c).push().move(0, 0, -W / 2 - 0.02).box(1.1, 1.9, 0.12).pop();
    g.paint(0xffe0a0, { glow: 1, snow: 0 }).push().move(0, H + 2, 0).tube(0.45, 0.35, 0.3, 8).pop();
    return;
  }
  // stone plinth, wall, corner posts
  g.paint(0x6f6d69).box(W + 0.5, 1.1, D + 0.5, -1.2 + 1.2);
  g.paint(b.wall).box(W, H, D, 0);
  g.gableEnds(W, D, rh, H);
  g.paint(trim);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.push().move(sx * W / 2, 0, sz * D / 2).box(0.36, H, 0.36).pop();
  // horizontal boards read as shadow lines
  for (let y = 1.9; y < H - 0.3; y += 1.15) g.push().move(0, 0, 0).box(W + 0.08, 0.07, D + 0.08, y).pop();
  const pane = (x: number, y: number, z: number, w: number, h: number, side: 'n' | 's' | 'e' | 'w', lit_ = true) => {
    g.push();
    if (side === 'n') g.move(x, y, -D / 2); else if (side === 's') g.move(x, y, D / 2).turn(Math.PI); else if (side === 'e') g.move(W / 2, y, z).turn(-Math.PI / 2); else g.move(-W / 2, y, z).turn(Math.PI / 2);
    g.paint(trim).box(w + 0.3, h + 0.3, 0.16, -0.15);
    g.paint(0x2a3a44, { glow: lit_ && r() < 0.8 ? 1 : 0.1, gloss: 1, snow: 0 }).box(w, h, 0.24);
    g.paint(trim).box(0.07, h, 0.28).box(w, 0.07, 0.28, h / 2);
    g.pop();
  };
  const floors = Math.max(1, Math.floor(H / 3));
  const cols = Math.max(2, Math.round(W / 3.6));
  for (let f = 0; f < floors; f++) for (let i = 0; i < cols; i++) {
    const x = ((i + 0.5) / cols - 0.5) * (W - 1.2);
    const door = f === 0 && i === (cols >> 1);
    if (!door) pane(x, 1.05 + f * 3, 0, 1.5, 1.45, 'n');
    pane(x, 1.05 + f * 3, 0, 1.3, 1.35, 's');
  }
  for (let f = 0; f < floors; f++) for (const z of D > 8 ? [-D / 4, D / 4] : [0]) { pane(0, 1.05 + f * 3, z, 1.2, 1.35, 'e'); pane(0, 1.05 + f * 3, z, 1.2, 1.35, 'w'); }
  // door and porch
  const dx = ((cols >> 1) + 0.5) / cols * (W - 1.2) - (W - 1.2) / 2;
  g.paint(0x31241a).push().move(dx, 0, -D / 2).box(1.7, 2.35, 0.3).pop();
  g.paint(0xffcf87, { glow: 1, snow: 0 }).push().move(dx + 1.2, 2.2, -D / 2 - 0.25).box(0.2, 0.3, 0.2).pop();
  if (b.kind === 'lodge' || b.kind === 'midlodge' || b.kind === 'cafe') {
    const pd = b.kind === 'cafe' ? 3 : 5, pw = W * (b.kind === 'cafe' ? 1 : 0.72);
    g.paint(0x7a5a3c, { snow: 0.25 }).push().move(0, 0, -D / 2 - pd / 2).box(pw, 0.45, pd).pop();
    for (let i = 0; i <= 6; i++) g.paint(trim).push().move((i / 6 - 0.5) * pw, 0, -D / 2 - pd + 0.15).box(0.14, 1.35, 0.14).pop();
    g.paint(trim).push().move(0, 1.25, -D / 2 - pd + 0.15).box(pw, 0.1, 0.12).pop();
    for (let i = 0; i < (b.kind === 'cafe' ? 2 : 5); i++) { g.paint(0x8a6a48).push().move((i / 4 - 0.5) * pw * 0.8, 0.45, -D / 2 - pd * 0.55).box(1.7, 0.75, 0.75).pop(); }
  }
  g.paint(b.roof, { snow: 1 }).gable(W, D, rh, 0.95, H, 0.34);
  // a loaf of snow that hangs over the eaves
  g.paint(0xf1f5f8, { snow: 1 }).gable(W - 0.4, D - 0.4, rh + 0.02, 0.95, H + 0.42, 0.5);
  if (b.kind === 'lodge') {
    for (const sx of [-0.28, 0.28]) {
      g.push().move(W * sx, 0, -D / 2 + 2).turn(Math.PI / 2);
      g.paint(b.wall).box(6, H + 1.2, 7.4).gableEnds(6, 7.4, 3.6, H + 1.2);
      g.paint(b.roof, { snow: 1 }).gable(6, 7.4, 3.6, 0.8, H + 1.2, 0.3).paint(0xf1f5f8, { snow: 1 }).gable(5.8, 7.2, 3.6, 0.8, H + 1.6, 0.4);
      g.pop();
      for (let f = 0; f < 3; f++) { g.push().move(W * sx, 1.1 + f * 2.9, -D / 2 - 1.05).paint(trim).box(4.4, 2.3, 0.16, -0.15).paint(0x2a3a44, { glow: 1, gloss: 1, snow: 0 }).box(4, 2, 0.24).paint(trim).box(0.09, 2, 0.3).pop(); }
    }
    // clock tower
    g.push().move(0, 0, 1);
    g.paint(0x7d7a74).box(5, H + 8, 5); g.paint(b.roof, { snow: 1 }).push().move(0, H + 8, 0).tube(4.3, 0.1, 5, 4).pop();
    g.paint(0xf4efe0, { glow: 0.7, snow: 0 }).push().move(0, H + 6, -2.55).tilt(-Math.PI / 2).tube(1.45, 1.45, 0.12, 20).pop();
    g.paint(0x1b1512, { snow: 0 }).push().move(0, H + 5.95, -2.72).box(0.14, 1.1, 0.06).tilt(0, 1.9).box(0.12, 0.8, 0.06).pop();
    g.pop();
  }
  // chimneys
  for (let i = 0; i < (b.kind === 'lodge' ? 3 : 1); i++) g.paint(0x77716a).push().move((i - (b.kind === 'lodge' ? 1 : -0.6)) * W * 0.3, H + rh * 0.35, D * 0.14).box(1.1, rh * 0.9 + 1, 1.1).pop();
  if (b.kind === 'patrol' || (b.kind === 'hut' && b.sign === 'Patrol')) {
    g.push().move(b.kind === 'hut' ? 2.2 : 4.6, H * 0.52, -D / 2 - 0.16).paint(0xf4f8f8, { snow: 0 }).box(1.5, 1.5, 0.08).paint(0xb3201c, { snow: 0 }).box(0.42, 1.2, 0.14, 0.15).box(1.2, 0.42, 0.14, 0.54).pop();
    // toboggans leaning on the wall
    g.paint(0xc93b22).push().move(-W / 2 + 1, 0, -D / 2 - 0.5).tilt(0.2).box(0.7, 2.2, 0.16).move(0.9, 0, 0).box(0.7, 2.2, 0.16).pop();
  }
  if (b.kind === 'shop' || b.kind === 'hut') for (let i = 0; i < 7; i++) g.paint([0xc2542b, 0x2f6f73, 0xe6c04d, 0x30465a, 0xb9c7cc][i % 5], { snow: 0 }).push().move(W / 2 - 0.8 - i * 0.42, 0, -D / 2 - 0.5).tilt(0.16).box(0.27, 1.55, 0.04).pop();
}

export class ResortView {
  group = new THREE.Group();
  w: World;
  r: Resort;
  private cats: Mesh[] = [];
  private beams: Mesh[] = [];
  private carI!: import('three/webgpu').InstancedMesh;
  private carSpots: { x: number; z: number; yaw: number; t: number }[] = [];
  private stormRopes = new Map<string, import('three/webgpu').Group>();
  private atlas!: InstanceType<typeof THREE.CanvasTexture>;
  private uvOf = new Map<string, [number, number, number, number]>();
  guns: { x: number; y: number; z: number; yaw: number }[] = [];
  private lod: { o: O3D; x: number; z: number; r: number }[] = [];

  constructor(w: World, r: Resort) {
    this.w = w;
    this.r = r;
    this.makeAtlas();
    this.buildings();
    this.signs();
    this.ropes();
    this.park();
    this.parking();
    this.machines();
    this.caves();
  }

  private add(g: Solid, x: number, z: number, far = 2600): Mesh | null {
    if (g.empty) return null;
    const o = { x, y: this.w.heightAt(x, z), z };
    const m = new THREE.Mesh(g.build(o), solid());
    m.position.set(o.x, o.y, o.z);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    this.group.add(m);
    this.lod.push({ o: m, x, z, r: far });
    return m;
  }

  private buildings() {
    const cl = new Map<string, Solid>();
    for (const b of BUILDINGS) {
      const key = b.z > 5000 ? `v${Math.floor((b.x - 2700) / 200)}` : b.id;
      let g = cl.get(key);
      if (!g) cl.set(key, (g = new Solid()));
      g.reset().move(b.x, this.w.baseH(b.x, b.z) - 0.35, b.z).turn(-b.yaw);
      building(g, b);
      if (b.sign) this.panel(b.sign, b.x + Math.sin(b.yaw) * (b.d / 2 + (b.kind === 'lodge' ? 2.4 : 0.32)), this.w.baseH(b.x, b.z) + b.h * (b.kind === 'hut' ? 0.93 : 0.86) - (b.kind === 'hut' ? 0.7 : 0.2), b.z - Math.cos(b.yaw) * (b.d / 2 + (b.kind === 'lodge' ? 2.4 : 0.32)), -b.yaw + Math.PI, b.kind === 'lodge' ? 9 : b.kind === 'hut' ? 2.3 : 5.2);
    }
    // village furniture: lamps, benches, board racks, a fire pit, flags
    const v = new Solid();
    for (let i = 0; i < 11; i++) {
      const x = 2830 + i * 38, z = 5158 + (i % 2) * 2, y = this.w.heightAt(x, z);
      v.reset().move(x, y - 0.3, z).paint(0x20282c).tube(0.09, 0.06, 4.3, 6).push().move(0, 4.1, 0).paint(0xffd899, { glow: 1.6, snow: 1 }).box(0.42, 0.5, 0.42).pop();
      v.push().move(0, 3, 0.02).paint(i % 2 ? 0xc2542b : 0x2f6f73, { snow: 0 }).box(0.75, 1.5, 0.03, -0.4).pop();
      this.r.disc({ x, z, r: 0.12, y, h: 4 });
    }
    for (let i = 0; i < 6; i++) {
      const x = 2874 + i * 12, z = 5160, y = this.w.heightAt(x, z);
      v.reset().move(x, y - 0.1, z).paint(0x5a3f28).box(4.2, 0.1, 0.1, 1.05).push().move(-2, 0, 0).box(0.1, 1.2, 0.1).pop().push().move(2, 0, 0).box(0.1, 1.2, 0.1).pop();
      for (let k = 0; k < 9; k++) if ((k * 7 + i * 3) % 5) v.push().move(-1.8 + k * 0.45, 0, 0.18).tilt(-0.12).paint([0xb84a2a, 0x2d6b70, 0xd9b13b, 0x27313a, 0xd8dfe2, 0x7a3f55][(k + i * 2) % 6], { snow: 0.2 }).box(k % 3 ? 0.26 : 0.09, k % 3 ? 1.52 : 1.74, 0.03).pop();
    }
    v.reset().move(2938, this.w.heightAt(2938, 5152) - 0.1, 5152).paint(0x6d6a66).tube(1.6, 1.5, 0.5, 14).paint(0xffa040, { glow: 2.4, snow: 0 }).tube(0.9, 0.2, 0.9, 7, 0.4);
    const c = cl.get('v1') ?? new Solid();
    void c;
    for (const [k, g] of cl) { const b = k.startsWith('v') ? { x: 2800 + Number(k.slice(1)) * 200, z: 5175 } : BUILDINGS.find((q) => q.id === k)!; this.add(g, b.x, b.z, k.startsWith('v') ? 6000 : 3000); }
    this.add(v, 2990, 5158, 900);
  }

  // ------------------------------------------------------------- lettering
  private makeAtlas() {
    const W = 1024, H = 2048, c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d')!;
    const texts: { key: string; text: string; bg: string; mark: Rating | null; fg?: string }[] = [];
    const css = (n: number) => '#' + n.toString(16).padStart(6, '0');
    for (const t of this.w.trails) texts.push({ key: t.def.id, text: t.def.name, bg: css(t.def.rating === 'double' ? 0x10181c : RATING_HEX[t.def.rating]), mark: t.def.rating });
    for (const b of BUILDINGS) if (b.sign) texts.push({ key: b.sign, text: b.sign, bg: '#0f2f38', mark: null });
    for (const l of this.w.lifts) texts.push({ key: l.def.id, text: l.def.name, bg: '#0f2f38', mark: null });
    for (const s of ['CLOSED', 'Slow', 'Avalanche gate', 'Cliff area', 'The Foundry', 'Pipe', 'Race start', 'Finish']) if (!texts.some((t) => t.key === s)) texts.push({ key: s, text: s, bg: s === 'CLOSED' || s === 'Cliff area' ? '#a8201a' : s === 'Slow' || s === 'Avalanche gate' ? '#e8641b' : '#0f2f38', mark: null });
    const cw = 512, ch = 78, rows = Math.floor(H / ch);
    texts.forEach((t, i) => {
      const u = (i / rows | 0) * cw, v = (i % rows) * ch;
      x.fillStyle = t.bg; x.fillRect(u, v, cw, ch);
      x.strokeStyle = 'rgba(244,248,248,.88)'; x.lineWidth = 4; x.strokeRect(u + 7, v + 7, cw - 14, ch - 14);
      let tx = u + 26;
      x.fillStyle = '#f4f8f8';
      if (t.mark) {
        const cx = u + 48, cy = v + ch / 2, s = 17;
        x.beginPath();
        if (t.mark === 'green') x.arc(cx, cy, s, 0, 7);
        else if (t.mark === 'blue') x.rect(cx - s, cy - s, s * 2, s * 2);
        else if (t.mark === 'park') x.roundRect(cx - 24, cy - 13, 48, 26, 13);
        else if (t.mark === 'track') { x.moveTo(cx - 18, cy - 15); x.lineTo(cx + 6, cy - 15); x.lineTo(cx + 20, cy); x.lineTo(cx + 6, cy + 15); x.lineTo(cx - 18, cy + 15); }
        else for (const o of t.mark === 'double' ? [-13, 13] : [0]) { x.moveTo(cx + o, cy - 21); x.lineTo(cx + o + 17, cy); x.lineTo(cx + o, cy + 21); x.lineTo(cx + o - 17, cy); x.closePath(); }
        x.fill();
        tx = u + (t.mark === 'double' ? 94 : 82);
      }
      let fs = 50;
      const font = () => { x.font = `700 ${fs}px Sign, "Arial Narrow", sans-serif`; };
      font();
      while (x.measureText(t.text).width > cw - (tx - u) - 24 && fs > 20) { fs -= 2; font(); }
      x.textBaseline = 'middle';
      if (!t.mark) { x.textAlign = 'center'; x.fillText(t.text, u + cw / 2, v + ch / 2 + 3); x.textAlign = 'left'; } else x.fillText(t.text, tx, v + ch / 2 + 3);
      this.uvOf.set(t.key, [u / W, v / H, (u + cw) / W, (v + ch) / H]);
    });
    this.atlas = new THREE.CanvasTexture(c);
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.atlas.anisotropy = 4;
    this.atlas.flipY = false;
  }
  private pN: number[] = [];
  private pP: number[] = [];
  private pU: number[] = [];
  private pI: number[] = [];
  /** lettered plate, both sides */
  panel(key: string, x: number, y: number, z: number, yaw: number, w: number, arrow = 0) {
    const q = this.uvOf.get(key);
    if (!q) return;
    const h = w * (78 / 512), c = Math.cos(yaw), s = Math.sin(yaw);
    for (const side of [1, -1]) {
      const b = this.pP.length / 3;
      for (const [a, t, u, v] of [[-0.5, 0, 0, 1], [0.5, 0, 1, 1], [0.5, 1, 1, 0], [-0.5, 1, 0, 0]] as const) {
        const lx = a * w * side;
        this.pP.push(x + c * lx + s * 0.035 * side, y + t * h, z - s * lx + c * 0.035 * side);
        this.pN.push(s * side, 0, c * side);
        this.pU.push(lerp(q[0], q[2], u), lerp(q[1], q[3], v));
      }
      this.pI.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    void arrow;
  }

  private signs() {
    const by = new Map<string, Solid>();
    const g = (x: number, z: number) => { const k = `${Math.floor(x / 512)},${Math.floor(z / 512)}`; let s = by.get(k); if (!s) by.set(k, (s = new Solid())); return s; };
    for (const p of this.r.signs) {
      const y = this.w.heightAt(p.x, p.z), s = g(p.x, p.z), n = p.arms.length, top = 1.55 + n * 0.46;
      s.reset().move(p.x, y - 0.5, p.z).paint(0x5b4028).tube(0.085, 0.075, top + 0.75, 7).push().move(0, top + 0.72, 0).paint(0xf4f8f8, { snow: 1 }).ball(0.12, 0, 6, 0.6).pop();
      p.arms.forEach((a, i) => {
        const yy = y + top - 0.42 - i * 0.44, off = a.dir * 0.42, c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
        const px = p.x + c * off + sn * 0.12, pz = p.z - sn * off + c * 0.12;
        this.panel(a.trail ?? a.text, px, yy, pz, p.yaw, 2.5);
        s.reset().move(px, yy - 0.02, pz).turn(p.yaw).paint(0x24323a, { snow: 0.9 }).box(2.54, 0.42, 0.05);
      });
    }
    for (const l of this.w.lifts) {
      if (l.def.kind === 'hike' || l.def.kind === 'heli') continue;
      const dx = l.def.top[0] - l.def.bottom[0], dz = l.def.top[1] - l.def.bottom[1], L = Math.hypot(dx, dz), rx = -dz / L, rz = dx / L;
      const x = l.def.bottom[0] + rx * 9 - (dx / L) * 6, z = l.def.bottom[1] + rz * 9 - (dz / L) * 6, y = this.w.heightAt(x, z), yaw = Math.atan2(-dx, -dz);
      const s = g(x, z);
      s.reset().move(x, y - 0.4, z).turn(yaw).paint(0x5b4028);
      for (const k of [-2.1, 2.1]) s.push().move(k, 0, -0.1).tube(0.1, 0.09, 3.5, 7).pop();
      s.paint(0x24323a, { snow: 0.9 }).push().move(0, 2.62, -0.04).box(4.5, 0.74, 0.07).pop();
      this.panel(l.def.id, x, y + 2.25, z, yaw, 4.4);
    }
    for (const [k, s] of by) { const [i, j] = k.split(',').map(Number); this.add(s, (i + 0.5) * 512, (j + 0.5) * 512, 1100); }
    // one mesh for all lettering
    const gm = new THREE.BufferGeometry(), o = { x: 3000, y: 2000, z: 3000 }, P = new Float32Array(this.pP);
    for (let i = 0; i < P.length; i += 3) { P[i] -= o.x; P[i + 1] -= o.y; P[i + 2] -= o.z; }
    gm.setAttribute('position', new THREE.BufferAttribute(P, 3));
    gm.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.pN), 3));
    gm.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.pU), 2));
    gm.setIndex(this.pI);
    const tx = texture(this.atlas, uv()), wp = positionWorld;
    const m = mat(finish(lit(tx.rgb.mul(0.92), normalize(normalWorld), terrainSun(wp).mul(0.75), 0.5).add(tx.rgb.mul(night).mul(0.35)), wp));
    const mesh = new THREE.Mesh(gm, m);
    mesh.position.set(o.x, o.y, o.z);
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------- rope lines
  /** closed runs: blue rope and red discs. Orange belongs to the cliff tape */
  private ropes() {
    const mk = (pts: [number, number][], closed: boolean) => {
      const g = new THREE.Group(), s = new Solid(), line: { x: number; y: number; z: number }[] = [];
      pts.forEach(([x, z], i) => {
        const y = this.w.heightAt(x, z);
        s.reset().move(x, y - 0.4, z).tilt(0.03 * ((i % 3) - 1), 0.04 * ((i % 2) - 0.5)).paint(0xc9a75c, { snow: 0.3 }).tube(0.022, 0.018, 2.3, 5).push().move(0, 1.75, 0).paint(0x23408c, { snow: 0 }).tube(0.03, 0.03, 0.4, 5).pop();
        if (i) { const p = line[line.length - 1]; for (let k = 1; k < 4; k++) { const t = k / 4; line.push({ x: lerp(p.x, x, t), y: lerp(p.y, y + 1.15, t) - Math.sin(t * Math.PI) * 0.13, z: lerp(p.z, z, t) }); } }
        line.push({ x, y: y + 1.15, z });
      });
      const c = pts[pts.length >> 1], o = { x: c[0], y: this.w.heightAt(c[0], c[1]), z: c[1] };
      if (closed) {
        // red discs along a closed rope
        for (let i = 2; i < line.length; i += 4) { const q = line[i], n = line[i - 1]; s.reset().move(q.x, q.y - 0.3, q.z).turn(Math.atan2(-(q.z - n.z), q.x - n.x)).paint(0xb3201c, { snow: 0 }).tilt(Math.PI / 2).tube(0.26, 0.26, 0.02, 12).move(0, 0.021, 0).paint(0xf4f8f8, { snow: 0 }).box(0.36, 0.004, 0.08).move(0, -0.045, 0).box(0.36, 0.004, 0.08); }
      }
      const m = new THREE.Mesh(s.build(o), solid());
      m.position.set(o.x, o.y, o.z);
      g.add(m, cable([line], 0.014, 0x23408c));
      this.group.add(g);
      this.lod.push({ o: g, x: o.x, z: o.z, r: 480 });
      return g;
    };
    for (const r of this.r.ropes) { const g = mk(r.pts, !!r.storm); if (r.storm) this.stormRopes.set(r.storm, g); }
  }

  // ------------------------------------------------------------- terrain park
  private park() {
    const s = new Solid(), all: { g: Solid; x: number; z: number }[] = [];
    for (const r of this.w.rails) {
      const g = new Solid(), P = r.pts, n = P.length;
      const metal = r.kind === 'rail' || r.kind === 'kink' || r.kind === 'rainbow';
      for (let i = 0; i < n - 1; i++) {
        const a = P[i], b = P[i + 1], yaw = Math.atan2(b[0] - a[0], b[2] - a[2]), L = Math.hypot(b[0] - a[0], b[2] - a[2]), pitch = Math.atan2(b[1] - a[1], L), len = Math.hypot(L, b[1] - a[1]);
        g.reset().move(a[0], a[1], a[2]).turn(yaw).tilt(-pitch);
        if (metal) g.paint(0x2b6f9e, { gloss: 1, snow: 0 }).push().move(0, -0.045, len / 2).box(0.1, 0.05, len + 0.02).pop();
        else if (r.kind === 'log') g.paint(0x6b4a2e, { snow: 0.15 }).push().move(0, -0.22, 0).tilt(Math.PI / 2).tube(0.22, 0.2, len, 9).pop();
        else { g.paint(0xe8641b, { snow: 0 }).push().move(0, -0.42, len / 2).box(r.width - 0.04, 0.38, len).pop(); g.paint(0xe9eef0, { gloss: 0.7, snow: 0.05 }).push().move(0, -0.045, len / 2).box(r.width, 0.05, len + 0.02).pop(); }
      }
      const posts = Math.max(2, Math.round(r.len / 3.5));
      for (let k = 0; k <= posts; k++) {
        const t = clamp((k / posts) * (n - 1), 0, n - 1.0001), i = Math.floor(t), u = t - i, a = P[i], b = P[i + 1], x = lerp(a[0], b[0], u), y = lerp(a[1], b[1], u), z = lerp(a[2], b[2], u), gy = this.w.heightAt(x, z) - 0.5;
        if (r.kind !== 'box') g.reset().move(x, gy, z).paint(r.kind === 'log' ? 0x5a3f28 : 0x3a454b).tube(0.06, 0.06, Math.max(0.1, y - gy - 0.06), 6);
      }
      all.push({ g, x: P[0][0], z: P[0][2] });
    }
    for (const a of all) this.add(a.g, a.x, a.z, 420);
    // dye on the lips and knuckles so the shape reads in flat light
    const V: number[] = [], I: number[] = [], o = { x: 2500, y: 1650, z: 4700 };
    const strip = (x: number, z: number, fx: number, fz: number, hw: number, du: number, wd: number) => {
      const N = 14, b = V.length / 3;
      for (let i = 0; i <= N; i++) for (const e of [0, 1]) { const v = (i / N - 0.5) * 2 * hw, u = du + e * wd, px = x + fx * u - fz * v, pz = z + fz * u + fx * v; V.push(px - o.x, this.w.heightAt(px, pz) + 0.025 - o.y, pz - o.z); }
      for (let i = 0; i < N; i++) { const k = b + i * 2; I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    };
    for (const f of this.w.features) {
      if (f.kind === 'kicker' || f.kind === 'hip') {
        strip(f.x, f.z, f.fx, f.fz, f.width / 2 - 0.2, -0.34, 0.24);
        strip(f.x, f.z, f.fx, f.fz, f.width / 2, f.table - 0.2, 0.3);
        for (const sd of [-1, 1]) for (const u of [-f.len * 0.55, -0.2]) {
          const x = f.x + f.fx * u - f.fz * sd * (f.width / 2 + 0.7), z = f.z + f.fz * u + f.fx * sd * (f.width / 2 + 0.7), y = this.w.heightAt(x, z);
          s.reset().move(x, y - 0.4, z).paint(0xc9a75c, { snow: 0 }).tube(0.02, 0.016, 2.2, 5).push().move(0.24, 1.75, 0).paint(sd < 0 ? 0xe8641b : 0x2f6f73, { snow: 0 }).box(0.46, 0.3, 0.015).pop();
        }
      } else if (f.kind === 'pipe') for (const sd of [-1, 1]) for (let u = 14; u < f.len - 14; u += 12) strip(f.x + f.fx * u - f.fz * sd * (f.width / 2 + 0.05), f.z + f.fz * u + f.fx * sd * (f.width / 2 + 0.05), -f.fz * sd, f.fx * sd, 6, 0.05, 0.16);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(V), 3));
    g.setIndex(I);
    g.computeBoundingSphere();
    const dye = new THREE.Mesh(g, mat(finish(lit(vec3(0.06, 0.24, 0.5), vec3(0, 1, 0), terrainSun(positionWorld), 0.2), positionWorld, float(0.72)), { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide }));
    dye.position.set(o.x, o.y, o.z);
    this.group.add(dye);
    this.add(s, 2500, 4700, 700);
    // park gate
    const t = this.w.trail('foundry').at(14), y = this.w.heightAt(t.x, t.z), yaw = Math.atan2(-t.fx, -t.fz), a = new Solid();
    a.reset().move(t.x, y - 0.5, t.z).turn(yaw).paint(0x5b4028).push().move(-9, 0, 0).tube(0.2, 0.18, 5.8, 8).pop().push().move(9, 0, 0).tube(0.2, 0.18, 5.8, 8).pop().paint(0x24323a).push().move(0, 4.4, 0).box(18, 1.1, 0.14).pop();
    this.add(a, t.x, t.z, 1200);
  }

  // ------------------------------------------------------------- cars
  private parking() {
    const s = new Solid();
    s.paint(0xffffff, { gloss: 0.8, snow: 0.5 }).box(1.82, 0.62, 4.3, 0.42).push().move(0, 1.02, 0.25).box(1.62, 0.56, 2.5).pop();
    s.paint(0x1c262c, { gloss: 1, snow: 0.3 }).push().move(0, 1.05, 0.25).box(1.66, 0.42, 2.2).pop().push().move(0, 1.05, 0.25).box(1.4, 0.42, 2.54).pop();
    s.paint(0x15181a, { snow: 0 });
    for (const x of [-0.82, 0.82]) for (const z of [-1.35, 1.35]) s.push().move(x, 0.34, z).tilt(0, Math.PI / 2).move(0, -0.11, 0).tube(0.34, 0.34, 0.22, 10).pop();
    s.paint(0xfff2cf, { glow: 1.5, snow: 0 }).push().move(-0.62, 0.68, -2.16).box(0.34, 0.14, 0.04).move(1.24, 0, 0).box(0.34, 0.14, 0.04).pop();
    s.paint(0xc0241c, { glow: 0.4, snow: 0 }).push().move(-0.7, 0.72, 2.16).box(0.26, 0.14, 0.04).move(1.4, 0, 0).box(0.26, 0.14, 0.04).pop();
    s.paint(0x20282c).push().move(0, 1.6, 0.25).box(1.5, 0.05, 0.06).move(0, 0, 0.9).box(1.5, 0.05, 0.06).pop();
    s.paint(0xc2542b, { snow: 0.4 }).push().move(-0.3, 1.66, 0.7).box(0.26, 0.05, 1.6).pop();
    const n = 64, tint = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3), pal = [0x7d2a22, 0x25485c, 0xd6d9da, 0x2f3437, 0x5a6b4a, 0xb98d3a, 0x8d9aa0, 0x3c4f73], r = mulberry32(404);
    for (let i = 0; i < n; i++) tint.setXYZ(i, ...lin(pal[Math.floor(r() * pal.length)]));
    this.carI = new THREE.InstancedMesh(s.build(), solidInstanced(tint), n);
    this.carI.frustumCulled = false;
    const P = PARKING;
    let k = 0;
    for (let row = 0; row < 4; row++) for (let c = 0; c < 16; c++) this.carSpots.push({ x: P.x - P.w / 2 + 5 + c * 5.7 + (r() - 0.5) * 0.4, z: P.z - P.d / 2 + 6 + row * 10.5 + (r() - 0.5) * 0.5, yaw: (row % 2 ? Math.PI : 0) + (r() - 0.5) * 0.08, t: 8.1 + ((k++ * 29) % 64) / 64 * 2.3 });
    for (const c of this.carSpots) this.r.disc({ x: c.x, z: c.z, r: 1.5, y: this.w.heightAt(c.x, c.z), h: 1.6 });
    this.group.add(this.carI);
    this.lod.push({ o: this.carI, x: P.x, z: P.z, r: 1500 });
  }
  private carT = -1;
  private cars(hour: number) {
    if (Math.abs(hour - this.carT) < 0.0012) return;
    this.carT = hour;
    const m = M4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    this.carSpots.forEach((c, i) => {
      // drive in along the river road, turn up the aisle, park
      const age = (hour - c.t) * 300, out = (hour - (15.2 + (i % 40) / 22)) * 300;
      let x = c.x, z = c.z, yaw = c.yaw, s = 1;
      const path = (d: number) => {
        // d = metres left to drive
        const aisle = Math.abs(c.z - 5201);
        if (d > aisle) { x = c.x + (d - aisle); z = 5201; yaw = Math.PI / 2; } else { x = c.x; z = 5201 - (aisle - d); yaw = 0; }
        if (d < 3) yaw = lerp(c.yaw > 1 ? 0.001 : c.yaw, yaw, d / 3);
      };
      if (age < 0 || out > 60) s = 0;
      else if (out > 0) path(out * 9);
      else if (age < 60) { const d = Math.max(0, 520 - age * 9.5); if (d > 0) path(d); }
      p.set(x, this.w.heightAt(x, z) - 0.04, z);
      q.setFromAxisAngle(up, yaw);
      m.compose(p, q, s ? one : one.clone().setScalar(0.0001));
      this.carI.setMatrixAt(i, m);
    });
    this.carI.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------- snowcats, guns, heli pad
  private machines() {
    const s = new Solid();
    s.paint(0xc93b22, { gloss: 0.4 }).push().move(0, 1.0, 0.6).box(2.5, 0.9, 4.2).pop();
    s.paint(0xc93b22, { gloss: 0.4 }).push().move(0, 1.9, -0.7).box(2.1, 0.45, 1.9).pop().paint(0x1a262c, { gloss: 1, glow: 0.3, snow: 0 }).push().move(0, 2.3, -0.7).box(2.04, 0.85, 1.84).pop().paint(0xc93b22, { snow: 1 }).push().move(0, 3.1, -0.7).box(2.2, 0.14, 2).pop();
    s.paint(0xfff2cf, { glow: 2.2, snow: 0 }); for (const x of [-0.8, -0.3, 0.3, 0.8]) s.push().move(x, 3.24, -1.6).box(0.28, 0.2, 0.12).pop();
    s.paint(0xff9a1e, { glow: 1.8, snow: 0 }).push().move(0, 3.25, 0).tube(0.12, 0.1, 0.26, 8).pop();
    s.paint(0x17191a, { snow: 0.2 });
    for (const x of [-1.75, 1.75]) { s.push().move(x, 0.08, 0.2).box(1.15, 0.75, 5).pop(); for (let k = 0; k < 11; k++) s.push().move(x, 0, -2.3 + k * 0.5).box(1.3, 0.92, 0.07).pop(); }
    s.paint(0x8c979c, { gloss: 0.6 }).push().move(0, 0.1, -3.7).tilt(-0.16).box(5.2, 1.15, 0.16).pop().paint(0x3a454b).push().move(0, 0.5, -3).box(1.2, 0.2, 1.4).pop().push().move(0, 0.35, 3.4).box(5.1, 0.55, 0.8).pop();
    const geo = s.build();
    // headlights thrown on the snow in front, and a softer pool behind for the tiller
    const beam = new THREE.PlaneGeometry(30, 38, 1, 6).rotateX(-Math.PI / 2).translate(0, 0.35, -13), bu = uv();
    const ax = bu.x.sub(0.5).mul(2), az = bu.y, lobe = (c: number) => smoothstep(float(0.12).add(az.mul(0.4)), 0, abs(ax.sub(float(c).mul(az.mul(0.7).add(0.3)))));
    const bi = lobe(-0.16).add(lobe(0.16)).mul(smoothstep(0.16, 0.3, az)).mul(smoothstep(1, 0.3, az)).add(smoothstep(0.5, 0, max(abs(ax).mul(1.6), abs(az.sub(0.1)).mul(3))).mul(0.35));
    const bm = mat(vec4(vec3(1, 0.86, 0.6).mul(bi).mul(night).mul(0.62), 1), { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(geo, solid()), l = new THREE.Mesh(beam, bm); l.renderOrder = 4; m.add(l); this.beams.push(l); this.cats.push(m); this.group.add(m); }
    const g = new Solid();
    for (const [id, a, b, st] of [['woodsmoke', 120, 1250, 170], ['first_light', 200, 1500, 260], ['foundry', 60, 620, 180]] as const) {
      const t = this.w.trail(id);
      for (let d = a; d < Math.min(b, t.len - 40); d += st) {
        const p = t.at(d, t.def.width / 2 + 3), y = this.w.heightAt(p.x, p.z), yaw = Math.atan2(p.fz, p.fx) + 0.25; // across the run, a touch downhill
        g.reset().move(p.x, y - 0.2, p.z).turn(-yaw).paint(0xe6c04d, { snow: 0.6 }).push().move(0, 0.2, 0).box(1.1, 0.16, 1.7).pop().tube(0.09, 0.09, 1.7, 7, 0.3);
        g.push().move(0, 2.1, 0).tilt(-1.0).paint(0x3c6e8c, { snow: 0.6 }).tube(0.5, 0.42, 1.1, 14, -0.5).paint(0xc9d2d6).tube(0.44, 0.44, 0.08, 14, 0.6).pop();
        this.guns.push({ x: p.x, y: y + 2.5, z: p.z, yaw });
        this.r.disc({ x: p.x, z: p.z, r: 0.6, y, h: 2.4 });
      }
    }
    this.add(g, 2100, 4300, 1200);
    const hp = new Solid(), hy = this.w.heightAt(HELIPAD.x, HELIPAD.z);
    hp.reset().move(HELIPAD.x, hy - 0.25, HELIPAD.z).paint(0x59636a, { snow: 0.35 }).tube(9, 9, 0.35, 24).paint(0xe8641b, { snow: 0.1 }).push().move(-2, 0.36, 0).box(0.9, 0.02, 6).move(4, 0, 0).box(0.9, 0.02, 6).move(-2, 0, 0).box(4, 0.02, 0.9).pop();
    this.add(hp, HELIPAD.x, HELIPAD.z, 900);
    // backcountry gate at the top of the boot pack, avalanche board and beacon check
    const w = this.w, gt = new Solid(), gx = 3806, gz = 2478, gy = w.heightAt(gx, gz);
    gt.reset().move(gx, gy - 0.4, gz).turn(-1.15).paint(0x5b4028).push().move(-2, 0, 0).tube(0.13, 0.12, 3.8, 7).pop().push().move(2, 0, 0).tube(0.13, 0.12, 3.8, 7).pop().paint(0xe8641b, { snow: 0.9 }).push().move(0, 3.05, 0).box(4.4, 0.7, 0.08).pop();
    this.add(gt, gx, gz, 700);
  }

  // ------------------------------------------------------------- caves
  private caves() {
    for (const c of CAVES) {
      const s = new Solid(), N = 18, L = 16, r = mulberry32(c.len * 7);
      const fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw), rx = -fz, rz = fx;
      const wob = Array.from({ length: (N + 1) * (L + 1) }, () => r());
      const pt = (i: number, j: number, out: number): [number, number, number] => {
        const a = (i / N) * Math.PI, u = (j / L - 0.5) * c.len, k = wob[j * (N + 1) + i], R = (c.r + out) * (0.86 + 0.26 * k) * (1 - 0.12 * Math.cos((j / L) * Math.PI * 2));
        const v = Math.cos(a) * R, x = c.x + fx * u + rx * v, z = c.z + fz * u + rz * v;
        return [x, this.w.baseH(c.x + fx * u, c.z + fz * u) - 1.4 + Math.sin(a) * R * 1.08, z];
      };
      s.reset().paint(c.ice ? 0x5aa7c9 : 0x5a5550, { snow: 0.1, glow: c.ice ? 0.0 : 0, gloss: c.ice ? 0.9 : 0.1 });
      for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = pt(i, j, 0), b = pt(i + 1, j, 0), d = pt(i + 1, j + 1, 0), e = pt(i, j + 1, 0); s.face(a, b, d); s.face(a, d, e); }
      s.paint(c.ice ? 0xbfdcea : 0x6a645d, { snow: 1 });
      for (let j = 0; j < L; j++) for (let i = 0; i < N; i++) { const a = pt(i, j, 3), b = pt(i + 1, j, 3), d = pt(i + 1, j + 1, 3), e = pt(i, j + 1, 3); s.face(a, d, b); s.face(a, e, d); }
      for (const j of [0, L]) for (let i = 0; i < N; i++) { const a = pt(i, j, 0), b = pt(i + 1, j, 0), d = pt(i + 1, j, 3), e = pt(i, j, 3); if (j) { s.face(a, b, d); s.face(a, d, e); } else { s.face(a, d, b); s.face(a, e, d); } }
      for (let k = 0; k < 26; k++) { const j = Math.floor(r() * L), i = 5 + Math.floor(r() * 8), p = pt(i, j, -0.2); s.reset().move(p[0], p[1], p[2]).tilt(Math.PI).paint(c.ice ? 0x9fd6ea : 0xbfd6de, { snow: 0, gloss: 1 }).tube(0.12 + r() * 0.12, 0.01, 0.7 + r() * 1.6, 5); }
      s.reset();
      this.add(s, c.x, c.z, 1200);
      for (const sd of [-1, 1]) for (let j = 0, m = Math.ceil(c.len / 2); j <= m; j++) { const u = (j / m - 0.5) * c.len, x = c.x + fx * u + rx * sd * (c.r + 1), z = c.z + fz * u + rz * sd * (c.r + 1); this.r.disc({ x, z, r: 1.5, y: this.w.heightAt(x, z) - 2, h: 9 }); }
    }
  }

  storm(open: boolean) { for (const g of this.stormRopes.values()) g.userData.off = open; this.stormOpen = open; }
  private stormOpen = false;

  private catS = [200, 700, 1200];
  /** resort life that runs on the clock */
  update(dt: number, hour: number, cam: { x: number; y: number; z: number }, early: boolean) {
    void early;
    for (const l of this.lod) l.o.visible = (l.x - cam.x) ** 2 + (l.z - cam.z) ** 2 < l.r * l.r && !l.o.userData.off;
    night.value = Math.max(smooth(15.9, 16.9, hour), smooth(8.4, 7.4, hour));
    if (this.carI.visible) this.cars(hour);
    // cats groom at night and head home as the lifts open; otherwise parked by the shed
    const work = hour < 8.75 || hour > 16.05;
    const ids = ['woodsmoke', 'creekbed', 'first_light'], m = M4(), n = { x: 0, y: 1, z: 0 };
    this.cats.forEach((c, i) => {
      if (work) {
        const t = this.w.trail(ids[i]);
        this.catS[i] = (this.catS[i] + dt * 3.4) % (t.len - 120);
        const p = t.at(60 + this.catS[i], (i - 1) * 7), y = this.w.heightAt(p.x, p.z);
        this.w.normalAt(p.x, p.z, 3, n);
        const F = new THREE.Vector3(p.fx, 0, p.fz), N = new THREE.Vector3(n.x, n.y, n.z);
        F.addScaledVector(N, -F.dot(N)).normalize();
        const R = new THREE.Vector3().crossVectors(F, N);
        m.makeBasis(R, N, F.clone().negate()).setPosition(p.x, y, p.z);
      } else { const x = 2706 + i * 7, z = 5143; m.makeRotationY(Math.PI).setPosition(x, this.w.heightAt(x, z), z); }
      this.beams[i].visible = work && night.value > 0.05;
      c.matrixAutoUpdate = false;
      c.matrix.copy(m);
      c.matrixWorldNeedsUpdate = true;
      c.visible = (m.elements[12] - cam.x) ** 2 + (m.elements[14] - cam.z) ** 2 < 2200 * 2200;
    });
    void this.stormOpen;
  }
  catPos(i: number) { const e = this.cats[i].matrix.elements; return { x: e[12], y: e[13], z: e[14], yaw: Math.atan2(e[8], -e[10]) }; }
}
void vec4; void mix; void attribute; void positionLocal; void smoothstep; void tclamp; void dot; void cameraPosition; void max; void fract; void abs; void VILLAGE; void clamp01; void U;
