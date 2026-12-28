// Snow in the air: spray thrown by the board, plumes, chips, falling flakes and
// spindrift. The CPU only writes a birth record; flight is solved in the shader.
import { T, THREE, cut, type Node } from './tsl.ts';
import { TEX, U, display, atmosphere, mat, terrainSun, treeShadow } from './shade.ts';

const { attribute, uniform, vec2, vec3, vec4, float, mix, clamp, max, dot, normalize, smoothstep, cameraPosition, varying, exp, sin, cos, fract, length, abs, pow, cross, cameraViewMatrix, step, floor } = T;

export const Puff = { Powder: 0, Grain: 1, Chip: 2, Slush: 3, Mist: 4 } as const;

/** ring buffer of ballistic, dragged billboards */
export class Spray {
  mesh: InstanceType<typeof THREE.Mesh>;
  cap: number;
  private a: InstanceType<typeof THREE.InstancedBufferAttribute>;
  private b: InstanceType<typeof THREE.InstancedBufferAttribute>;
  private c: InstanceType<typeof THREE.InstancedBufferAttribute>;
  private head = 0;
  private lo = 1e9;
  private hi = -1;
  private wrapped = false;
  emitted = 0;

  constructor(cap: number) {
    this.cap = cap;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    const mk = (n: string) => { const q = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); q.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, q); return q; };
    this.a = mk('sA'); // pos, birth
    this.b = mk('sB'); // vel, life
    this.c = mk('sC'); // size, drag, type, seed
    (this.a.array as Float32Array).fill(-1e6);
    g.instanceCount = cap;

    const q = attribute('position', 'vec3'), A = attribute('sA', 'vec4'), B = attribute('sB', 'vec4'), C = attribute('sC', 'vec4');
    const age = max(U.time.sub(A.w), 0), t = clamp(age.div(B.w), 0, 1);
    const alive = step(age, B.w).mul(step(0.0001, B.w));
    const kd = C.y, gr = mix(9.81, 1.1, clamp(abs(C.z.sub(0)).lessThan(0.5).select(1, 0).add(abs(C.z.sub(4)).lessThan(0.5).select(1, 0)), 0, 1));
    const ek = float(1).sub(exp(kd.mul(age).negate())).div(kd);
    // closed form: drag toward the wind, gravity as terminal fall
    const wind = U.wind.mul(0.55);
    const vt = vec3(wind.x, gr.negate().div(kd), wind.z);
    const p = A.xyz.add(vt.mul(age)).add(B.xyz.sub(vt).mul(ek));
    const vel = vt.add(B.xyz.sub(vt).mul(exp(kd.mul(age).negate())));
    const soft = clamp(abs(C.z.sub(0)).lessThan(0.5).select(1, 0).add(abs(C.z.sub(4)).lessThan(0.5).select(1, 0)), 0, 1);
    const size = C.x.mul(mix(float(1), float(0.55).add(pow(t, 0.55).mul(2.1)), soft)).mul(alive);
    const V = normalize(cameraPosition.sub(p));
    const right0 = normalize(cross(vec3(0, 1, 0), V)), up0 = cross(V, right0);
    // chips and grains streak along their screen velocity
    const sv = vel.sub(V.mul(dot(vel, V))), sl = max(length(sv), 0.001);
    const along = mix(up0, sv.div(sl), float(1).sub(soft)), side = normalize(cross(along, V));
    const st = mix(float(1), clamp(sl.mul(0.16), 1, 3.2), float(1).sub(soft));
    const rot = C.w.mul(6.28).add(age.mul(C.w.sub(0.5)).mul(1.4)).mul(soft);
    const qx = q.x.mul(cos(rot)).sub(q.y.mul(sin(rot))), qy = q.x.mul(sin(rot)).add(q.y.mul(cos(rot)));
    const wp = p.add(side.mul(qx).mul(size)).add(along.mul(qy).mul(size).mul(st));
    const m = mat(null, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.positionNode = wp;
    const uvv = varying(q.xy), vt_ = varying(t), vs = varying(C.w), vk = varying(C.z), vsoft = varying(soft), vp = varying(p);
    const near = varying(smoothstep(0.35, 1.6, length(cameraPosition.sub(p))));
    const sun = varying(terrainSun(p).mul(float(1).sub(treeShadow(p).mul(0.7))));
    const back = varying(pow(max(dot(normalize(p.sub(cameraPosition)), U.sunDir), 0), 5));
    m.fragmentNode = T.Fn(() => {
      const r = length(uvv);
      r.greaterThan(1).discard();
      const n = TEX.noise.sample(uvv.mul(0.16).add(vec2(vs.mul(7.3), vs.mul(3.1))).add(vec2(0, vt_.mul(0.05))));
      const body = smoothstep(1, 0.1, r.add(n.a.sub(0.5).mul(0.9)).add(n.r.sub(0.5).mul(0.5)));
      const puff = body.mul(smoothstep(1, 0.75, r)).mul(pow(float(1).sub(vt_), 1.5)).mul(mix(0.62, 0.2, vk.div(4)));
      const grain = smoothstep(1, 0.45, r).mul(smoothstep(1, 0.7, vt_)).mul(0.92);
      const a = mix(grain, puff, vsoft).mul(near);
      const thick = mix(float(1), body, vsoft);
      const lobe = clamp(n.b.sub(0.5).mul(1.5).add(uvv.y.mul(0.45)).add(0.42), 0, 1);
      const shade = U.sunCol.mul(sun).mul(mix(float(0.72), mix(float(0.12), float(0.74), lobe), vsoft.mul(thick))).add(U.sunCol.mul(back).mul(sun).mul(0.8)).add(mix(U.ambDown, U.ambUp, 0.75).mul(0.88));
      const col = shade.mul(vec3(0.86, 0.9, 0.96)).mul(mix(vec3(1), vec3(0.72, 0.8, 0.88), abs(vk.sub(3)).lessThan(0.5).select(1, 0)));
      return vec4(display(atmosphere(col, vp)), a);
    })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    void cut; void cameraViewMatrix; void fract; void floor; void uniform;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, drag: number, type: number) {
    const i = this.head, o = i * 4;
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array, C = this.c.array as Float32Array;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = U.time.value;
    B[o] = vx; B[o + 1] = vy; B[o + 2] = vz; B[o + 3] = life;
    C[o] = size; C[o + 1] = drag; C[o + 2] = type; C[o + 3] = Math.random();
    this.lo = Math.min(this.lo, i);
    this.hi = Math.max(this.hi, i);
    this.head = (i + 1) % this.cap;
    if (this.head === 0) this.wrapped = true;
    this.emitted++;
  }

  flush() {
    if (this.hi < 0) return;
    for (const q of [this.a, this.b, this.c]) {
      q.clearUpdateRanges();
      if (!this.wrapped) q.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4);
      q.needsUpdate = true;
    }
    this.lo = 1e9; this.hi = -1; this.wrapped = false;
  }
}

/** Flakes in a box that travels with the camera, stretched by relative speed. */
export class Snowfall {
  mesh: InstanceType<typeof THREE.Mesh>;
  amount = uniform(0);
  camVel = uniform(new THREE.Vector3());
  windOff = uniform(new THREE.Vector3());
  private cap: number;
  private g: InstanceType<typeof THREE.InstancedBufferGeometry>;
  constructor(cap: number) {
    this.cap = cap;
    const g = (this.g = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    const s = new Float32Array(cap * 4);
    for (let i = 0; i < s.length; i++) s[i] = Math.random();
    g.setAttribute('sd', new THREE.InstancedBufferAttribute(s, 4));
    const q = attribute('position', 'vec3'), S = attribute('sd', 'vec4');
    const L = mix(float(11), float(38), step(0.5, S.w));
    const fall = float(1.1).add(S.w.mul(0.9));
    const vel = vec3(U.wind.x, fall.negate(), U.wind.z);
    const sway = vec3(sin(U.time.mul(1.7).add(S.x.mul(40))), 0, cos(U.time.mul(1.3).add(S.z.mul(40)))).mul(0.35);
    const p0 = S.xyz.mul(L).add(vec3(this.windOff.x, fall.negate().mul(U.time), this.windOff.z)).add(sway);
    const rel = fract(p0.sub(cameraPosition).div(L).add(0.5)).sub(0.5).mul(L);
    const p = cameraPosition.add(rel);
    const V = normalize(rel.negate());
    const rv = vel.sub(this.camVel).mul(0.016);
    const sv = rv.sub(V.mul(dot(rv, V))), sl = length(sv);
    const along = sv.div(max(sl, 0.0001)), side = normalize(cross(along, V));
    // a few fat wet clumps among the fine stuff, and never thinner than a pixel can show
    const size = mix(float(0.013), float(0.03), S.x.mul(S.x)).mul(float(1).add(length(rel).mul(0.05)));
    const wp = p.add(side.mul(q.x).mul(size)).add(along.mul(q.y).mul(size.add(sl.mul(0.5))));
    const m = mat(null, { transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.positionNode = wp;
    const uvv = varying(q.xy), d = length(rel);
    const fade = varying(smoothstep(0.5, 0.36, max(max(abs(rel.x), abs(rel.y)), abs(rel.z)).div(L)).mul(smoothstep(0.4, 1.4, d)).mul(size.div(size.add(sl.mul(0.3))).mul(0.45).add(0.55)));
    m.fragmentNode = T.Fn(() => {
      const r = dot(uvv, uvv);
      r.greaterThan(1).discard();
      return vec4(display(U.sunCol.mul(0.5).add(U.ambUp).mul(1.45)), float(1).sub(r).mul(fade).mul(0.95));
    })();
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
    this.set(0);
  }
  step(dt: number) {
    if (dt > 0) this.windOff.value.addScaledVector(U.wind.value, dt);
  }
  set(v: number) {
    this.amount.value = v;
    this.g.instanceCount = Math.floor(this.cap * Math.min(1, v));
    this.mesh.visible = v > 0.01;
  }
}
export type { Node };
