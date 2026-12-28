// Terrain base stage: macro shape and erosion. Runs in worker threads and is cached by input hash.
import { parentPort, workerData, isMainThread } from 'node:worker_threads';
import { Simplex, mulberry32 } from '../src/core/noise.ts';
import { WORLD, RIDGES, DRAINS } from '../src/world/layout.ts';
const N = WORLD.n, C = WORLD.cell, S = WORLD.size;
const sx = new Simplex(4401), sw = new Simplex(77);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- macro shape
const segs = [];
for (const r of RIDGES) for (let i = 0; i < r.pts.length - 1; i++) segs.push([...r.pts[i], ...r.pts[i + 1], r.s]);
const HN = N / 2 + 3;
const dsegs = [];
for (const d of DRAINS) for (let i = 0; i < d.length - 1; i++) dsegs.push([...d[i], ...d[i + 1]]);
function valley(x, z) {
  let acc = 0, n = 0;
  const K = 0.03;
  let lo = 1e9;
  const v = [];
  for (const [ax, az, ah, bx, bz, bh] of dsegs) {
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const de = Math.sqrt(d * d + 60 * 60) - 60;
    const h = lerp(ah, bh, t) + 210 * (1 - Math.exp(-de / 620)) + de * 0.05;
    v.push(h); if (h < lo) lo = h;
  }
  for (const h of v) acc += Math.exp(-K * (h - lo));
  return lo - Math.log(acc) / K + 14;
}
function macro(x0, z0) {
  const wx = x0 + sw.fbm(x0 / 620, z0 / 620, 3) * 85 + sw.n2(x0 / 170, z0 / 170) * 14;
  const wz = z0 + sw.fbm(x0 / 620 + 40, z0 / 620 - 20, 3) * 85 + sw.n2(x0 / 170 + 9, z0 / 170) * 14;
  const V = valley(wx, wz);
  let acc = 0;
  const K = 0.05;
  for (const [ax, az, ah, bx, bz, bh, s] of segs) {
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((wx - ax) * dx + (wz - az) * dz) / (dx * dx + dz * dz), 0, 1);
    const px = wx - ax - dx * t, pz = wz - az - dz * t;
    const d = Math.sqrt(px * px + pz * pz);
    const dH = lerp(ah, bh, t) - V;
    if (dH <= 5) continue;
    // north sides (point lies north of the crest) are steeper
    const north = clamp(-pz / (d + 30), 0, 1);
    const st = s * (1 + 0.22 * north);
    const u = 1 - (st * d) / dH / 1.5;
    if (u <= 0) continue;
    const c = dH * u * Math.sqrt(u);
    acc += Math.exp(K * c) - 1;
  }
  const lift = Math.log(1 + acc) / K;
  const up = clamp(lift / 700, 0, 1.2);
  const ridge = sx.ridged(x0 / 820, z0 / 820, 5, 2.05, 0.46) - 0.42;
  const h = V + lift + ridge * (10 + 120 * up) + sx.fbm(x0 / 260, z0 / 260, 4) * (3 + 9 * up);
  return h;
}

// ---------- outer backdrop, 32 km square
const BN = WORLD.backN, BC = WORLD.backCell;
const backOrigin = S / 2 - (BN * BC) / 2;
function outer(x, z) {
  const w1 = sw.fbm(x / 5200, z / 5200, 3) * 900, w2 = sw.fbm(x / 5200 + 7, z / 5200 + 3, 3) * 900;
  const m = sx.ridged((x + w1) / 6200, (z + w2) / 6200, 6, 2.1, 0.52);
  const b = sx.fbm(x / 9000, z / 9000, 3) * 0.5 + 0.5;
  return 1430 + m * (900 + 1150 * b);
}
function edgeDist(x, z) { // >0 outside
  return Math.max(-x, x - S, -z, z - S);
}
function full(x, z) {
  const e = edgeDist(x, z);
  if (e < -700) return macro(x, z);
  const t = smooth(-700, 900, e);
  const cx = clamp(x, -400, S + 400), cz = clamp(z, -400, S + 400);
  return lerp(macro(cx, cz), outer(x, z), t);
}

// ---------- hydraulic erosion (droplets)
function erode(h, n, cell, drops, seed, strength, rows = n) {
  const rnd = mulberry32(seed);
  const R = 3, brush = [];
  let bw = 0;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const d = Math.hypot(x, y); if (d < R) { brush.push([y * n + x, R - d]); bw += R - d; } }
  for (const b of brush) b[1] /= bw;
  const inertia = 0.06, capK = 3.2, minSlope = 0.01, evap = 0.018, g = 4;
  for (let k = 0; k < drops; k++) {
    let x = 4 + rnd() * (n - 9), y = 4 + rnd() * (rows - 9), dx = 0, dy = 0, sp = 1, water = 1, sed = 0;
    for (let life = 0; life < 64; life++) {
      const ix = x | 0, iy = y | 0, u = x - ix, v = y - iy, id = iy * n + ix;
      const a = h[id], b = h[id + 1], c = h[id + n], d = h[id + n + 1];
      const gx = (b - a) * (1 - v) + (d - c) * v, gy = (c - a) * (1 - u) + (d - b) * u;
      const h0 = a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
      dx = dx * inertia - gx * (1 - inertia); dy = dy * inertia - gy * (1 - inertia);
      const l = Math.hypot(dx, dy);
      if (l < 1e-6) break;
      dx /= l; dy /= l;
      const nx = x + dx, ny = y + dy;
      if (nx < 4 || ny < 4 || nx > n - 5 || ny > rows - 5) break;
      const jx = nx | 0, jy = ny | 0, uu = nx - jx, vv = ny - jy, jd = jy * n + jx;
      const h1 = h[jd] * (1 - uu) * (1 - vv) + h[jd + 1] * uu * (1 - vv) + h[jd + n] * (1 - uu) * vv + h[jd + n + 1] * uu * vv;
      const dh = (h1 - h0) / cell;
      const cap = Math.max(-dh, minSlope) * sp * water * capK;
      if (sed > cap || dh > 0) {
        const amt = dh > 0 ? Math.min(dh * cell, sed) : (sed - cap) * 0.25;
        sed -= amt;
        h[id] += amt * (1 - u) * (1 - v); h[id + 1] += amt * u * (1 - v); h[id + n] += amt * (1 - u) * v; h[id + n + 1] += amt * u * v;
      } else {
        const amt = Math.min((cap - sed) * 0.3, -dh * cell) * strength;
        for (const [o, w] of brush) h[id + o] -= amt * w;
        sed += amt;
      }
      sp = Math.sqrt(Math.max(0, sp * sp - dh * g));
      water *= 1 - evap;
      x = nx; y = ny;
    }
  }
}
function thermal(h, n, cell, iters, talus) {
  const m = talus * cell;
  for (let k = 0; k < iters; k++) {
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const id = j * n + i, c = h[id];
      let best = 0, bi = -1;
      for (const o of [1, -1, n, -n]) { const d = c - h[id + o]; if (d > best) { best = d; bi = id + o; } }
      if (best > m) { const mv = (best - m) * 0.25; h[id] -= mv; h[bi] += mv; }
    }
  }
}

export { HN, full, erode, thermal, backOrigin };
if (!isMainThread && workerData?.job) {
  const { job, buf, a, b, seed } = workerData;
  if (job === 'macro') {
    const H = new Float32Array(buf);
    // half resolution; bake-world upsamples with a cubic filter
    for (let j = a; j < b; j++) for (let i = 0; i < HN; i++) H[j * HN + i] = full((i - 1) * C * 2, (j - 1) * C * 2);
  } else if (job === 'back') {
    const HB = new Float32Array(buf);
    for (let j = 0; j < BN; j++) for (let i = 0; i < BN; i++) HB[j * BN + i] = full(backOrigin + i * BC, backOrigin + j * BC);
    erode(HB, BN, BC, 200000, 9, 0.9);
    thermal(HB, BN, BC, 6, 1.0);
  } else if (job === 'erode') {
    // a strip of rows [a, b); droplets never leave it, so strips run in parallel deterministically
    erode(new Float32Array(buf, a * N * 4, (b - a) * N), N, C, Math.round((700000 / 2) * ((b - a) / N)), seed, 0.85, b - a);
  }
  parentPort.postMessage('done');
}
