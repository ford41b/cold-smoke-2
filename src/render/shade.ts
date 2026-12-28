// One lighting model for the whole mountain: sun with terrain-scale and local
// shadows, sky/ground ambient, height fog with aerial blue shift, and tone
// mapping in the material so phones never pay for a post pass.
import { T, THREE, type Node } from './tsl.ts';
import { WORLD } from '../world/layout.ts';

const { uniform, vec2, vec3, vec4, float, texture, mix, clamp, max, dot, exp, pow, length, normalize, smoothstep, cameraPosition, positionWorld, sin, abs } = T;

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const U = {
  time: uniform(0),
  sunDir: uniform(V3(0.4, 0.5, 0.6)),
  sunCol: uniform(V3(3, 2.8, 2.5)),
  ambUp: uniform(V3(0.55, 0.7, 1)),
  ambDown: uniform(V3(0.5, 0.52, 0.6)),
  skyZen: uniform(V3(0.12, 0.28, 0.62)),
  skyHor: uniform(V3(0.6, 0.72, 0.88)),
  sunGlow: uniform(V3(1, 0.8, 0.55)),
  fogDen: uniform(0.00006),
  fogK: uniform(0.0025),
  fogH: uniform(1500),
  /** extra low valley fog */
  mistDen: uniform(0),
  mistH: uniform(1540),
  exposure: uniform(1),
  cloud: uniform(0.2),
  wind: uniform(V3(3, 0, 1)),
  drift: uniform(0),
  wet: uniform(0),
  thin: uniform(0),
  fresh: uniform(0.1),
  ice: uniform(0.1),
  /** light-space axes shared by both shadow masks */
  maskA: uniform(V3(1, 0, 0)),
  maskB: uniform(V3(0, 0, 1)),
  /** centre in light space and 1/half size */
  treeMask: uniform(new THREE.Vector4(0, 0, 1 / 80, 0)),
  riderMask: uniform(new THREE.Vector4(0, 0, 1 / 3, 0)),
  focus: uniform(V3()),
  sat: uniform(1),
};

const white = (w: number, h: number, v = 255) => {
  const t = new THREE.DataTexture(new Uint8Array(w * h * 4).fill(v), w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.needsUpdate = true;
  return t;
};
/** Texture slots shared between materials; .value is swapped once data arrives. */
export const TEX = {
  sun: texture(white(2, 2)),
  noise: texture(white(4, 4, 128)),
  treeMask: texture(white(2, 2, 0)),
  riderMask: texture(white(2, 2, 0)),
};

export const worldUV = (wp: Node) => wp.xz.div(WORLD.size);

/** Sunlight visibility from the mountains and drifting clouds. */
export const terrainSun = (wp: Node): Node => {
  const s = TEX.sun.sample(worldUV(wp)).r;
  const c = TEX.noise.sample(wp.xz.mul(1 / 1900).add(vec2(U.time.mul(0.0016), U.time.mul(0.0007)))).b;
  const cl = smoothstep(float(0.86).sub(U.cloud.mul(0.55)), float(0.98).sub(U.cloud.mul(0.35)), c);
  return s.mul(float(1).sub(cl.mul(0.72)));
};

/** Casters are flattened along the sun ray into single-channel masks. */
export const maskNDC = (wp: Node, m: Node): Node => vec2(dot(wp, U.maskA), dot(wp, U.maskB)).sub(m.xy).mul(m.z);
const maskFetch = (tex: Node, wp: Node, m: Node): Node => {
  const p = maskNDC(wp, m);
  const e = smoothstep(1, 0.86, max(abs(p.x), abs(p.y)));
  return tex.sample(p.mul(vec2(0.5, -0.5)).add(0.5)).r.mul(e);
};
export const treeShadow = (wp: Node): Node => maskFetch(TEX.treeMask, wp, U.treeMask);
export const riderShadow = (wp: Node): Node => maskFetch(TEX.riderMask, wp, U.riderMask);

/** Point the mask axes along the current sun and centre a mask on a point. */
export function aimMask(target: { x: number; y: number; z: number }, half: number, u: Node, size: number) {
  const s = U.sunDir.value, A = U.maskA.value, B = U.maskB.value;
  A.set(-s.z, 0, s.x).normalize();
  B.crossVectors(A, s).normalize();
  const t = (half * 2) / size;
  const a = target.x * A.x + target.z * A.z, b = target.x * B.x + target.y * B.y + target.z * B.z;
  u.value.set(Math.round(a / t) * t, Math.round(b / t) * t, 1 / half, 0);
}

export const lit = (albedo: Node, N: Node, vis: Node, wrap: Node = float(0.15), ao: Node = float(1)): Node => {
  const nl = dot(N, U.sunDir);
  const diff = clamp(nl.add(wrap).div(float(1).add(wrap)), 0, 1);
  const amb = mix(U.ambDown, U.ambUp, N.y.mul(0.5).add(0.5)).mul(ao);
  return albedo.mul(U.sunCol.mul(diff.mul(vis)).add(amb));
};

export const fogAt = (dir: Node, d: Node): { t: Node; c: Node } => {
  const cy = cameraPosition.y;
  const dy = dir.y.mul(d);
  const kd = U.fogK.mul(dy);
  // (1 - e^-k)/k loses all its digits near k = 0 and drew a line at eye level, so use the series there
  const flat = kd.abs().lessThan(0.05), safe = flat.select(float(1), kd);
  const f = exp(U.fogK.mul(U.fogH.sub(cy))).mul(flat.select(float(1).sub(kd.mul(float(0.5).sub(kd.mul(1 / 6)))), float(1).sub(exp(safe.negate())).div(safe)));
  let od = U.fogDen.mul(clamp(f, 0, 40)).mul(d);
  // valley mist: a thin dense layer
  const y0 = cy.sub(U.mistH), y1 = cy.add(dy).sub(U.mistH);
  const inMist = smoothstep(60, -40, y1).mul(smoothstep(40, 900, d)).add(smoothstep(30, -30, y0).mul(0.6));
  od = od.add(U.mistDen.mul(inMist).mul(clamp(d.div(1400), 0, 1)));
  const g = pow(max(dot(dir, U.sunDir), 0), 7);
  const c = mix(U.skyHor, U.sunGlow, g.mul(0.65));
  return { t: exp(vec3(od.mul(0.82), od, od.mul(1.22)).negate()), c };
};

export const atmosphere = (col: Node, wp: Node = positionWorld): Node => {
  const v = wp.sub(cameraPosition);
  const d = length(v);
  const { t, c } = fogAt(v.div(max(d, 0.001)), d);
  return col.mul(t).add(c.mul(vec3(1).sub(t)));
};

/** Filmic curve and sRGB encode. */
export const display = (col: Node): Node => {
  const x = col.mul(U.exposure);
  const a = x.mul(x.mul(2.35).add(0.05)).div(x.mul(x.mul(2.2).add(0.72)).add(0.16));
  const c = clamp(a, 0, 1);
  const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  const s = clamp(mix(vec3(l), c, U.sat), 0, 1);
  return pow(s, vec3(1 / 2.2));
};

export const finish = (col: Node, wp: Node = positionWorld, a: Node = 1): Node => vec4(display(atmosphere(col, wp)), a);

/** Basic material whose whole fragment is ours. */
export function mat(fragment: Node, opts: Record<string, unknown> = {}) {
  const m = new THREE.NodeMaterial() as InstanceType<typeof THREE.NodeMaterial> & { [k: string]: any };
  m.fragmentNode = fragment;
  m.fog = false;
  m.lights = false;
  Object.assign(m, opts);
  return m;
}
void normalize; void sin; void vec4;
