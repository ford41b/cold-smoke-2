// Cheap crowds: one low-poly figure, instanced, tinted per person. Good from
// eight metres out; anyone closer is a full rider mesh.
import { THREE } from './tsl.ts';
import { Solid, lin, solidInstanced } from './solid.ts';
import { mulberry32 } from '../core/noise.ts';

export type FolkPose = 'sit' | 'stand' | 'ski';
const JACKETS = [0xc2542b, 0x2f6f73, 0xe6c04d, 0x7a2f45, 0x27445e, 0xd9dcd6, 0x3f6b45, 0x8a4fa0, 0x1f2a30, 0xe08a9a, 0x4aa0c4, 0x9c6b3c];
const cache = new Map<string, import('three/webgpu').BufferGeometry>();

function figure(pose: FolkPose, ski: boolean): import('three/webgpu').BufferGeometry {
  const key = pose + ski, hit = cache.get(key);
  if (hit) return hit;
  const s = new Solid(), P = 0x27313a, H = 0x1b2329;
  const none = { snow: 0.05 };
  const legs = (hip: [number, number, number], knee: [number, number, number], foot: [number, number, number], k: number) => {
    s.paint(P, none).bar([hip[0] * k, hip[1], hip[2]], [knee[0] * k, knee[1], knee[2]], 0.095, 6).bar([knee[0] * k, knee[1], knee[2]], [foot[0] * k, foot[1], foot[2]], 0.08, 6);
    s.paint(0x1a1c1e, none).push().move(foot[0] * k, foot[1] - 0.1, foot[2] + 0.05).box(0.13, 0.16, 0.29).pop();
  };
  const arm = (a: [number, number, number], b: [number, number, number], c: [number, number, number], k: number) => {
    s.paint(0xffffff, none).bar([a[0] * k, a[1], a[2]], [b[0] * k, b[1], b[2]], 0.062, 6).bar([b[0] * k, b[1], b[2]], [c[0] * k, c[1], c[2]], 0.052, 6);
    s.paint(H, none).push().move(c[0] * k, c[1], c[2]).ball(0.065, 0, 6).pop();
  };
  const torso = (y: number, z: number, lean: number) => {
    s.push().move(0, y, z).tilt(lean).paint(0xffffff, none).tube(0.17, 0.21, 0.34, 8, 0, false).tube(0.21, 0.12, 0.17, 8, 0.34);
    s.paint(0xc99070, none).push().move(0, 0.66, 0.02).ball(0.095, 0, 7).pop().paint(H, { gloss: 0.5, snow: 0.1 }).push().move(0, 0.71, -0.005).ball(0.13, 0, 8, 0.95).pop().paint(0xd8842a, { gloss: 1, snow: 0 }).push().move(0, 0.67, 0.1).box(0.17, 0.075, 0.06, -0.03).pop();
    s.pop();
  };
  if (pose === 'sit') {
    for (const k of [-1, 1]) { legs([0.09, 0.1, 0.05], [0.12, 0.12, 0.48], [0.12, -0.32, 0.5], k); arm([0.21, 0.52, 0.05], [0.27, 0.26, 0.12], [0.16, 0.2, 0.4], k); }
    torso(0.08, 0.05, 0.06);
    if (ski) for (const x of [-0.12, 0.12]) s.paint(0xb9c7cc, none).push().move(x, -0.44, 0.56).tilt(0.12).box(0.085, 0.02, 1.65).pop();
    else s.paint(0xffffff, none).push().move(0.12, -0.45, 0.52).turn(1.0).box(0.27, 0.02, 1.52).pop();
  } else if (pose === 'stand') {
    for (const k of [-1, 1]) { legs([0.09, 0.86, 0], [0.11, 0.46, 0.06], [0.12, 0.12, 0], k); arm([0.21, 1.3, 0], [0.29, 1.03, 0.02], [0.25, 0.84, 0.16], k); }
    torso(0.86, 0, 0.04);
    if (ski) for (const x of [-0.12, 0.12]) s.paint(0xc9d2d6, none).push().move(x, 0.005, 0.08).box(0.085, 0.02, 1.68).pop();
    else s.paint(0xffffff, none).push().move(0.1, 0.005, 0.1).turn(1.1).box(0.27, 0.02, 1.52).pop();
  } else {
    for (const k of [-1, 1]) { legs([0.1, 0.72, -0.1], [0.12, 0.44, 0.14], [0.13, 0.12, -0.02], k); arm([0.21, 1.13, 0.08], [0.33, 0.9, 0.2], [0.28, 0.82, 0.44], k); s.paint(0x20282c, none).bar([0.29 * k, 0.84, 0.44], [0.42 * k, 0.12, -0.3], 0.009, 4); }
    torso(0.7, -0.06, 0.32);
    for (const x of [-0.13, 0.13]) s.paint(0xc9d2d6, none).push().move(x, 0.005, 0.08).box(0.085, 0.02, 1.68).pop();
  }
  const g = s.build();
  cache.set(key, g);
  return g;
}

const PAL = JACKETS.map((c) => lin(c));

export class Folk {
  mesh: import('three/webgpu').InstancedMesh;
  cap: number;
  n = 0;
  private tint: InstanceType<typeof THREE.InstancedBufferAttribute>;
  private seed: number;
  constructor(pose: FolkPose, ski: boolean, cap: number, seed = 1) {
    this.cap = cap;
    this.seed = seed;
    const r = mulberry32(seed), tint = (this.tint = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3));
    for (let i = 0; i < cap; i++) tint.setXYZ(i, ...PAL[Math.floor(r() * PAL.length)]);
    this.mesh = new THREE.InstancedMesh(figure(pose, ski), solidInstanced(tint), cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  begin() { this.n = 0; }
  put(m: import('three/webgpu').Matrix4, id?: number) {
    if (this.n >= this.cap) return;
    if (id !== undefined) {
      const k = (Math.imul((id | 0) + this.seed * 31, 2654435761) >>> 0) % PAL.length;
      this.tint.setXYZ(this.n, ...PAL[k]);
    }
    this.mesh.setMatrixAt(this.n++, m);
  }
  end() { this.mesh.count = this.n; this.mesh.visible = this.n > 0; this.mesh.instanceMatrix.needsUpdate = true; this.tint.needsUpdate = true; }
}
