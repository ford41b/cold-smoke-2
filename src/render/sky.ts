// Sky dome and the day's light: sun path, colours, weather mood.
import { T, THREE, type Node } from './tsl.ts';
import { U, TEX, display, mat } from './shade.ts';
import { clamp01, lerp, smooth } from '../core/math.ts';

const { vec2, vec3, vec4, float, mix, clamp, max, dot, pow, normalize, smoothstep, positionLocal, uniform, varying, attribute, fract, sin, abs } = T;

export function skyDome(): InstanceType<typeof THREE.Mesh> {
  const g = new THREE.SphereGeometry(1, 40, 24);
  const dir = normalize(varying(positionLocal));
  const up = max(dir.y, 0);
  const s = max(dot(dir, U.sunDir), 0);
  const h = pow(float(1).sub(up), 3.4);
  let col: Node = mix(U.skyZen, U.skyHor, h);
  col = mix(col, U.sunGlow, pow(s, 6).mul(h.mul(0.6).add(0.12)).mul(0.75));
  col = col.add(U.sunGlow.mul(pow(s, 180)).mul(0.9)).add(U.sunCol.mul(smoothstep(0.99985, 0.99993, s)).mul(6).mul(float(1).sub(U.cloud.mul(0.95))));
  // two sheets of cloud on a flat ceiling
  const p = dir.xz.div(max(dir.y.add(0.09), 0.05));
  const w = vec2(U.time.mul(0.0021), U.time.mul(0.0009));
  const c1 = TEX.noise.sample(p.mul(0.085).add(w));
  const c2 = TEX.noise.sample(p.mul(0.21).add(w.mul(1.7)).add(c1.rg.mul(0.05)));
  const c3 = TEX.noise.sample(p.mul(0.62).add(w.mul(2.3)));
  const d = c1.b.mul(0.58).add(c2.b.mul(0.3)).add(c3.b.mul(0.12));
  const lo = float(0.78).sub(U.cloud.mul(0.72));
  const cov = smoothstep(lo, lo.add(0.24), d).mul(smoothstep(0.0, 0.16, dir.y));
  const thick = smoothstep(lo.add(0.08), lo.add(0.42), d);
  const cl = mix(U.ambUp.mul(1.05).add(U.sunCol.mul(float(0.3).add(pow(s, 4).mul(0.5)))), U.ambUp.mul(0.62).add(U.sunCol.mul(0.06)), thick);
  col = mix(col, cl, cov.mul(0.94));
  // stars for the night menu
  const st = fract(sin(dot(dir.mul(170).floor(), vec3(12.99, 78.2, 37.7))).mul(43758.5));
  col = col.add(vec3(smoothstep(0.9975, 1, st).mul(stars).mul(smoothstep(0.05, 0.4, dir.y)).mul(float(1).sub(cov))));
  const m = mat(vec4(display(col), 1), { side: THREE.BackSide, depthWrite: false, depthTest: false });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.scale.setScalar(1000);
  void clamp; void attribute; void abs;
  return mesh;
}
const stars = uniform(0);

export interface Weather {
  cloud: number;
  snow: number;
  wind: number;
  windDir: number;
  fog: number;
  mist: number;
}
const C = (r: number, g: number, b: number) => new THREE.Vector3(r, g, b);

/** Sun elevation for an hour of the day, degrees. */
export function sunElevation(hour: number, maxEl: number): number {
  const t = (hour - 7.5) / (17.2 - 7.5);
  return Math.sin(t * Math.PI) * maxEl * (t < 0 || t > 1 ? 1.4 : 1);
}

export function setLight(hour: number, w: Weather, maxEl: number) {
  const el = sunElevation(hour, maxEl);
  const az = lerp(122, 238, (hour - 7.5) / 9.7) * (Math.PI / 180);
  const e = Math.max(el, 2.2) * (Math.PI / 180);
  U.sunDir.value.set(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e));
  const low = 1 - smooth(3, 24, el);
  const day = smooth(-7, 3, el);
  const direct = smooth(-1, 5, el) * (1 - 0.96 * smooth(0.35, 0.95, w.cloud));
  const warm = C(1, lerp(0.95, 0.52, low), lerp(0.87, 0.24, low * low * 0.9 + low * 0.1));
  U.sunCol.value.copy(warm).multiplyScalar(direct * lerp(2.35, 1.35, low));
  const oc = smooth(0.4, 1, w.cloud);
  const zen = C(0.085, 0.215, 0.52).lerp(C(0.13, 0.2, 0.42), low).lerp(C(0.47, 0.52, 0.58), oc);
  const hor = C(0.52, 0.68, 0.88).lerp(C(0.82, 0.62, 0.5), low * 0.8).lerp(C(0.66, 0.69, 0.73), oc);
  const night = 1 - day;
  zen.multiplyScalar(lerp(1, 0.05, night)).add(C(0.004, 0.008, 0.02).multiplyScalar(night));
  hor.multiplyScalar(lerp(1, 0.07, night)).add(C(0.012, 0.018, 0.04).multiplyScalar(night));
  U.skyZen.value.copy(zen);
  U.skyHor.value.copy(hor);
  U.sunGlow.value.set(1.15, lerp(0.98, 0.56, low), lerp(0.84, 0.28, low)).multiplyScalar(lerp(1, 0.6, oc) * lerp(1, 0.06, night)).lerp(hor, oc * 0.9);
  // blue shade on clear days, soft white light when it is overcast
  U.ambUp.value.set(0.3, 0.42, 0.66).lerp(C(0.66, 0.7, 0.76), oc).lerp(C(0.36, 0.36, 0.52), low * 0.6 * (1 - oc)).multiplyScalar(lerp(1, 0.09, night)).add(C(0.012, 0.018, 0.04).multiplyScalar(night));
  // flat light: ground and sky brightness converge and bumps vanish
  U.ambDown.value.set(0.26, 0.31, 0.42).lerp(C(0.64, 0.68, 0.74), oc * 0.92).multiplyScalar(lerp(1, 0.08, night));
  U.exposure.value = lerp(lerp(lerp(0.56, 1, low), 0.93, oc), 1.55, night);
  U.cloud.value = w.cloud;
  U.fogDen.value = 0.000028 + w.fog * 0.0042 + w.snow * 0.0011;
  U.fogK.value = lerp(0.0011, 0.0002, clamp01(w.fog * 3 + w.snow));
  U.fogH.value = 1700;
  U.mistDen.value = w.mist * 2.4;
  U.wind.value.set(Math.sin(w.windDir) * w.wind, 0, -Math.cos(w.windDir) * w.wind);
  U.drift.value = smooth(6, 16, w.wind) * (1 - U.wet.value);
  U.sat.value = lerp(1.08, 0.92, oc);
  stars.value = smooth(-2, -9, el) * 0.8;
  return { el, direct };
}
