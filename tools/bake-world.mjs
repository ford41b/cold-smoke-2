// Bakes the Hollow Range: macro shape -> erosion -> snow cover -> trail grading -> maps.
// Output: public/world/*.bin + src/world/baked.json. Run: npm run bake
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { Simplex } from '../src/core/noise.ts';
import { WORLD, RIDGES, DRAINS, TRAILS, LIFTS, PADS, VILLAGE, LAKE, GLADES } from '../src/world/layout.ts';

const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);
const N = WORLD.n, C = WORLD.cell, S = WORLD.size;
const sd = new Simplex(913);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- base terrain (cached; see bake-base.mjs)
const cacheKey = crypto.createHash('sha1').update(fs.readFileSync(new URL('./bake-base.mjs', import.meta.url))).update(JSON.stringify([RIDGES, DRAINS, WORLD])).digest('hex').slice(0, 12);
const cacheFile = `node_modules/.cache/cold-smoke-base-${cacheKey}.bin`;
const BN = WORLD.backN, BC = WORLD.backCell;
const run = (d) => new Promise((ok, no) => { const w = new Worker(new URL('./bake-base.mjs', import.meta.url), { workerData: d }); w.on('error', no); w.on('exit', ok); });
const bufH = new SharedArrayBuffer(N * N * 4), bufB = new SharedArrayBuffer(BN * BN * 4);
const H = new Float32Array(bufH), HB = new Float32Array(bufB);
if (fs.existsSync(cacheFile)) {
  const c = fs.readFileSync(cacheFile);
  const f = new Float32Array(c.buffer.slice(c.byteOffset, c.byteOffset + c.length));
  H.set(f.subarray(0, N * N)); HB.set(f.subarray(N * N));
  log('base terrain from cache');
} else {
  log('macro + backdrop');
  const HN = N / 2 + 3, bufM = new SharedArrayBuffer(HN * HN * 4), Mh = new Float32Array(bufM);
  const back = run({ job: 'back', buf: bufB });
  const parts = 3, st = Math.ceil(HN / parts);
  await Promise.all(Array.from({ length: parts }, (_, k) => run({ job: 'macro', buf: bufM, a: k * st, b: Math.min(HN, (k + 1) * st) })));
  const w4 = [[0, 1, 0, 0], [-0.0625, 0.5625, 0.5625, -0.0625]];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const wi = w4[i & 1], wj = w4[j & 1], bi = i >> 1, bj = j >> 1; let v = 0;
    for (let q = 0; q < 4; q++) if (wj[q]) for (let r = 0; r < 4; r++) if (wi[r]) v += wj[q] * wi[r] * Mh[Math.min(HN - 1, bj + q) * HN + Math.min(HN - 1, bi + r)];
    H[j * N + i] = v;
  }
  log('erosion');
  const { thermal } = await import('./bake-base.mjs');
  for (const cuts of [[0, 384, 768, 1152, N], [0, 192, 576, 960, 1344, N]])
    await Promise.all(cuts.slice(1).map((e, k) => run({ job: 'erode', buf: bufH, a: cuts[k], b: e, seed: 5 + cuts[k] })));
  thermal(H, N, C, 12, 1.15);
  await back;
  fs.mkdirSync('node_modules/.cache', { recursive: true });
  fs.writeFileSync(cacheFile, Buffer.concat([Buffer.from(bufH), Buffer.from(bufB)].map((b) => Buffer.from(b))));
}
function blur(src, n, r) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const k = []; let kw = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp((-i * i) / (0.5 * r * r)); k.push(w); kw += w; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let o = -r; o <= r; o++) s += src[j * n + clamp(i + o, 0, n - 1)] * k[o + r]; tmp[j * n + i] = s / kw; }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0; for (let o = -r; o <= r; o++) s += tmp[clamp(j + o, 0, n - 1) * n + i] * k[o + r]; out[j * n + i] = s / kw; }
  return out;
}
log('snow cover');
// Snow fills hollows and rounds everything that is not steep.
const Hb = blur(H, N, 4), Hb2 = blur(H, N, 9);
const rockRaw = new Float32Array(N * N);
for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
  const id = j * N + i;
  const sl = Math.hypot(H[id + 1] - H[id - 1], H[id + N] - H[id - N]) / (2 * C);
  const conv = H[id] - Hb2[id];
  rockRaw[id] = smooth(0.92, 1.35, sl + conv * 0.018 + sd.fbm(i / 9, j / 9, 3) * 0.18);
}
for (let id = 0; id < N * N; id++) {
  const k = rockRaw[id];
  const sm = Math.max(lerp(H[id], Hb[id], 0.86), 0);
  H[id] = lerp(sm + 1.2, H[id], k * 0.75);
}

// ---------- grading helpers
const at = (h, x, z) => {
  const fx = clamp(x / C, 0, N - 1.001), fz = clamp(z / C, 0, N - 1.001);
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, id = j * N + i;
  return (h[id] * (1 - u) + h[id + 1] * u) * (1 - v) + (h[id + N] * (1 - u) + h[id + N + 1] * u) * v;
};
const groom = new Float32Array(N * N), mogul = new Float32Array(N * N), clearing = new Float32Array(N * N);
const dirX = new Float32Array(N * N), dirZ = new Float32Array(N * N);
function catmull(pts, step) {
  const P = [pts[0], ...pts, pts[pts.length - 1]], out = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const m = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2));
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push([...pts[pts.length - 1]]);
  // resample evenly
  const res = [out[0]]; let acc = 0;
  for (let i = 1; i < out.length; i++) {
    let [ax, az] = out[i - 1]; const [bx, bz] = out[i];
    let d = Math.hypot(bx - ax, bz - az);
    while (acc + d >= step) { const t = (step - acc) / d; ax += (bx - ax) * t; az += (bz - az) * t; res.push([ax, az]); d = Math.hypot(bx - ax, bz - az); acc = 0; }
    acc += d;
  }
  const last = out[out.length - 1], rl = res[res.length - 1];
  if (Math.hypot(last[0] - rl[0], last[1] - rl[1]) > step * 0.4) res.push(last);
  return res;
}

// ---------- pads, village, lake
function flatten(cx, cz, rx, rz, h, soft, slopeX = 0, slopeZ = 0, keep = 0) {
  const Rx = rx + soft + 8, Rz = rz + soft + 8;
  for (let j = clamp(Math.floor((cz - Rz) / C), 0, N - 1); j <= clamp(Math.ceil((cz + Rz) / C), 0, N - 1); j++)
    for (let i = clamp(Math.floor((cx - Rx) / C), 0, N - 1); i <= clamp(Math.ceil((cx + Rx) / C), 0, N - 1); i++) {
      const x = i * C - cx, z = j * C - cz;
      const q = Math.hypot(x / rx, z / rz);
      const d = q > 1 ? Math.hypot(x, z) * (1 - 1 / q) : -1;
      const w = 1 - smooth(0, soft, d);
      if (w <= 0) continue;
      const id = j * N + i;
      H[id] = lerp(H[id], h + x * slopeX + z * slopeZ + keep, w);
    }
}
const padH = new Map();
function doPads() { for (const p of PADS) { const h = padH.get(p) ?? p.h ?? at(blur1, p.x, p.z); padH.set(p, h); flatten(p.x, p.z, p.r, p.r, h, p.soft); } }
const blur1 = blur(H, N, 6);
doPads();
flatten(VILLAGE.x, VILLAGE.z, VILLAGE.rx, VILLAGE.rz, VILLAGE.h, 170, 0, -0.035);
flatten(LAKE.x, LAKE.z, LAKE.rx, LAKE.rz, LAKE.h, 170);

// ---------- trails
log('trails');
const minGrade = { green: 0.09, blue: 0.14, black: 0.22, double: 0.28, park: 0.2, track: 0.18 };
const outTrails = [];
for (const t of TRAILS) t._P = catmull(t.pts, 6);
function profile(t, h) {
  const step = 6, P = t._P, n = P.length;
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = at(h, P[i][0], P[i][1]);
  const y0 = y[0], y1 = y[n - 1];
  const s = Float32Array.from(y);
  const nat = !t.grade;
  for (let k = 0; k < (nat ? 22 : 90); k++) { const q = Float32Array.from(s); for (let i = 1; i < n - 1; i++) s[i] = (q[i - 1] + 2 * q[i] + q[i + 1]) / 4; }
  const mean = (y0 - y1) / ((n - 1) * step);
  const mg = Math.min(nat ? 0.17 : minGrade[t.rating], mean * 0.62);
  const maxG = Math.max(mean * (nat ? 2.4 : 1.5), mg * 2);
  const g = new Float32Array(n - 1);
  for (let i = 0; i < n - 1; i++) g[i] = clamp((s[i] - s[i + 1]) / step, mg, maxG);
  for (let it = 0; it < 30; it++) {
    let sum = 0; for (const v of g) sum += v * step;
    const err = (y0 - y1 - sum) / ((n - 1) * step);
    if (Math.abs(err) < 1e-5) break;
    for (let i = 0; i < n - 1; i++) g[i] = clamp(g[i] + err, mg, maxG);
  }
  for (let k = 0; k < (nat ? 5 : 16); k++) { const q = Float32Array.from(g); for (let i = 1; i < n - 2; i++) g[i] = (q[i - 1] + 2 * q[i] + q[i + 1]) / 4; }
  y[0] = y0; for (let i = 1; i < n; i++) y[i] = y[i - 1] - g[i - 1] * step;
  return y;
}
// per-cell nearest-segment info is geometry only, so compute it once per trail
for (const t of TRAILS) {
  const P = t._P, n = P.length, hw = t.width / 2, soft = t.grade ? (t.snow === 'track' ? 18 : 36) : 30, R = hw + soft;
  t._hw = hw; t._soft = soft;
  const best = new Map();
  for (let i = 0; i < n - 1; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    for (let j = clamp(Math.floor((Math.min(az, bz) - R) / C), 1, N - 2); j <= clamp(Math.ceil((Math.max(az, bz) + R) / C), 1, N - 2); j++)
      for (let k = clamp(Math.floor((Math.min(ax, bx) - R) / C), 1, N - 2); k <= clamp(Math.ceil((Math.max(ax, bx) + R) / C), 1, N - 2); k++) {
        const x = k * C, z = j * C, u = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1);
        const d = Math.hypot(x - ax - dx * u, z - az - dz * u);
        if (d > R) continue;
        const id = j * N + k, w = 1 / (0.6 + d * d);
        let b = best.get(id);
        if (!b) best.set(id, (b = { d, dx, dz, l: [] }));
        else if (d < b.d) { b.d = d; b.dx = dx; b.dz = dz; }
        b.l.push(i, u, w);
      }
  }
  t._cells = best;
}
const avgH = (x, z, r) => { let s = 0; for (let a = 0; a < 12; a++) s += at(H, x + Math.cos(a / 1.9) * r, z + Math.sin(a / 1.9) * r); return s / 12; };
const H0 = Float32Array.from(H);
for (let pass = 0; pass < 4; pass++) {
  const wS = new Float32Array(N * N), yS = new Float32Array(N * N), eM = new Float32Array(N * N);
  for (const t of TRAILS) {
    const y = profile(t, H), n = y.length;
    if (pass === 3) {
      // gentle natural rollers keep groomers interesting
      const roll = t.snow === 'groomed' && t.rating !== 'green' ? 1 : t.rating === 'green' ? 0.35 : 0.15;
      for (let i = 0; i < n; i++) { const env = smooth(4, 22, i) * smooth(4, 22, n - 1 - i); y[i] += env * roll * (sd.n2(i / 13, t.width) * 1.4 + sd.n2(i / 6.5, 90 + t.width) * 0.5); }
    }
    for (const [id, c] of t._cells) {
      let w = 0, wy = 0;
      for (let q = 0; q < c.l.length; q += 3) { const i = c.l[q], u = c.l[q + 1], ww = c.l[q + 2]; w += ww; wy += ww * lerp(y[i], y[i + 1], u); }
      const edge = (1 - smooth(t._hw * (t.grade ? 0.9 : 0.35), t._hw + t._soft, c.d)) * (t.grade ? 1 : 0.88);
      const k = edge * edge * (0.02 + 1 / (1 + c.d * c.d * 0.02));
      wS[id] += k; yS[id] += (k * wy) / w; eM[id] = 1 - (1 - eM[id]) * (1 - edge);
    }
  }
  for (let id = 0; id < N * N; id++) {
    if (wS[id] <= 0) { H[id] = H0[id]; continue; }
    const target = yS[id] / wS[id];
    H[id] = lerp(H0[id], target + clamp((H0[id] - target) * 0.06, -0.8, 0.8), eM[id]);
  }
  // only re-level the core of each pad so runs can leave it at their own grade
  for (const p of PADS) { const h = p.h ?? avgH(p.x, p.z, p.r * 0.5); flatten(p.x, p.z, p.r * 0.45, p.r * 0.45, h, p.r * 0.7); }
  flatten(VILLAGE.x, VILLAGE.z, VILLAGE.rx * 0.5, VILLAGE.rz * 0.75, VILLAGE.h, 40, 0, -0.035);
  flatten(LAKE.x, LAKE.z, LAKE.rx, LAKE.rz, LAKE.h, 60);
}
for (const t of TRAILS) for (const [id, c] of t._cells) {
  const hw = t._hw, d = c.d, inside = 1 - smooth(hw - 2, hw + 4, d);
  clearing[id] = Math.max(clearing[id], t.grade ? 1 - smooth(hw, hw + 7, d) : (1 - smooth(hw * 0.75, hw * 1.35, d)) * 0.93);
  if (inside <= 0) continue;
  const l = Math.hypot(c.dx, c.dz) || 1;
  if (t.snow === 'groomed' || t.snow === 'park' || t.snow === 'track') {
    if (inside > groom[id]) { dirX[id] = c.dx / l; dirZ[id] = c.dz / l; }
    groom[id] = Math.max(groom[id], inside);
  } else if (t.snow === 'moguls') {
    const m = inside * (1 - smooth(hw - 7, hw - 1, d));
    if (m > mogul[id]) { mogul[id] = m; if (groom[id] < 0.5) { dirX[id] = c.dx / l; dirZ[id] = c.dz / l; } }
  }
}
for (let id = 0; id < N * N; id++) mogul[id] *= 1 - groom[id];
// de-crease: light blur on graded snow
{
  const b = blur(H, N, 2);
  for (let id = 0; id < N * N; id++) { const k = Math.max(groom[id], clearing[id] * 0.6); H[id] = lerp(H[id], b[id], k * 0.9); }
}
for (const t of TRAILS) {
  const P = t._P;
  outTrails.push({ id: t.id, p: P.map(([x, z]) => [Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(at(H, x, z) * 10) / 10]).flat() });
}

// ---------- lifts: towers and clearings
log('lifts');
const outLifts = [];
for (const l of LIFTS) {
  const [bx, bz] = l.bottom, [tx, tz] = l.top;
  const len = Math.hypot(tx - bx, tz - bz);
  const towers = [];
  if (l.kind !== 'heli' && l.kind !== 'hike') {
    const wclr = l.kind === 'carpet' || l.kind === 'tbar' ? 7 : l.kind === 'tram' ? 6 : 10;
    for (let s = 0; s < len; s += 2) {
      const x = lerp(bx, tx, s / len), z = lerp(bz, tz, s / len);
      const r = Math.ceil((wclr + 5) / C);
      const ci = Math.round(x / C), cj = Math.round(z / C);
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const id = clamp(cj + j, 0, N - 1) * N + clamp(ci + i, 0, N - 1);
        const d = Math.hypot((ci + i) * C - x, (cj + j) * C - z);
        clearing[id] = Math.max(clearing[id], 1 - smooth(wclr - 1, wclr + 5, d));
      }
    }
    // cable profile: place towers so the rope clears the ground
    const clear = { carpet: 0.3, tbar: 6.5, quad: 9, double: 7.5, single: 7, gondola: 13, tram: 18 }[l.kind];
    const spacing = { carpet: 9999, tbar: 55, quad: 75, double: 60, single: 55, gondola: 120, tram: 420 }[l.kind];
    if (l.kind !== 'carpet') {
      const st = l.kind === 'tram' ? 20 : 14;
      const nT = Math.max(1, Math.round((len - 2 * st) / spacing));
      for (let k = 0; k <= nT; k++) {
        const s = st + ((len - 2 * st) * k) / nT;
        const x = lerp(bx, tx, s / len), z = lerp(bz, tz, s / len);
        const g = at(H, x, z);
        const end = k === 0 || k === nT;
        towers.push([+x.toFixed(1), +z.toFixed(1), +g.toFixed(1), +(g + (end ? Math.min(clear, l.kind === 'tbar' ? 6 : 7.5) : clear)).toFixed(1)]);
      }
      // raise towers where the span dips into terrain
      for (let it = 0; it < 80; it++) {
        let worst = 0, wi = -1;
        for (let k = 0; k < towers.length - 1; k++) {
          const a = towers[k], b = towers[k + 1], span = Math.hypot(b[0] - a[0], b[1] - a[1]);
          for (let q = 0.06; q < 1; q += 0.06) {
            const sag = span * 0.028 * 4 * q * (1 - q);
            const y = lerp(a[3], b[3], q) - sag, g = at(H, lerp(a[0], b[0], q), lerp(a[1], b[1], q));
            const need = (l.kind === 'tbar' ? 4.6 : l.kind === 'tram' ? 11 : l.kind === 'gondola' ? 8 : 6.2) - (y - g);
            if (need > worst) { worst = need; wi = q < 0.5 ? k : k + 1; }
          }
        }
        if (wi < 0) break;
        const isEnd = wi === 0 || wi === towers.length - 1;
        if (isEnd) wi = wi === 0 ? 1 : towers.length - 2;
        if (wi < 0 || wi >= towers.length) break;
        towers[wi][3] = +(towers[wi][3] + Math.max(0.5, worst)).toFixed(1);
      }
    }
  }
  outLifts.push({ id: l.id, len: +len.toFixed(1), by: +at(H, bx, bz).toFixed(1), ty: +at(H, tx, tz).toFixed(1), towers });
}

// ---------- maps at 8 m
// soften the masks so bilinear sampling at 8 m never shows stair steps
for (const m of [groom, mogul, clearing]) m.set(blur(m, N, 3));
log('maps');
const M = WORLD.mapN, MC = WORLD.mapCell;
const mapA = new Uint8Array(M * M * 4), mapB = new Uint8Array(M * M * 4);
const slopeOf = (x, z) => Math.hypot(at(H, x + 8, z) - at(H, x - 8, z), at(H, x, z + 8) - at(H, x, z - 8)) / 16;
const Hw = blur(H, N, 14);
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
  const id = (j * 2) * N + i * 2, q = (j * M + i) * 4;
  const x = i * MC, z = j * MC, h = H[id];
  const sl = slopeOf(x, z);
  const conv = h - Hw[id];
  let gr = 0, mo = 0, cl = 0, dx = 0, dz = 0, ro = 0, c = 0;
  for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const k = id + a + b * N; if (j * 2 + b >= N || i * 2 + a >= N) continue; gr += groom[k]; mo += mogul[k]; cl = Math.max(cl, clearing[k]); dx += dirX[k]; dz += dirZ[k]; ro += rockRaw[k]; c++; }
  gr /= c; mo /= c; ro /= c;
  // exposure: 1 on scoured ridges, 0 in sheltered hollows
  const exposure = clamp(0.42 + conv * 0.05 + smooth(2150, 2700, h) * 0.28, 0, 1);
  const rock = clamp(ro * 1.05 * (1 - gr) * (1 - mo) + smooth(1.0, 1.3, sl) * 0.6 * (1 - gr) - smooth(0.3, 0.8, cl) * 1.1, 0, 1);
  // trees
  const tl = WORLD.treeline + sd.fbm(x / 260, z / 260, 3) * 110 + (sd.n2(x / 90, z / 90)) * 25;
  let tr = 1 - smooth(tl - 170, tl + 10, h);
  tr *= 1 - smooth(0.82, 1.08, sl);
  tr *= clamp(0.72 + sd.fbm(x / 130 + 5, z / 130, 3) * 0.75, 0, 1);
  // natural meadows
  tr *= 1 - smooth(0.3, 0.62, sd.fbm(x / 420 + 50, z / 420, 4)) * 0.8;
  for (const [gx, gz, rx, rz, dens] of GLADES) {
    const g = 1 - smooth(0.75, 1.1, Math.hypot((x - gx) / rx, (z - gz) / rz));
    if (g > 0) tr = lerp(tr, dens * (1 - smooth(tl, tl + 80, h)), g);
  }
  tr *= 1 - smooth(0.25, 0.75, cl);
  tr *= 1 - rock;
  for (const p of PADS) tr *= smooth(p.r + 4, p.r + 22, Math.hypot(x - p.x, z - p.z));
  tr *= smooth(1.0, 1.16, Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz));
  tr *= smooth(0.95, 1.15, Math.hypot((x - VILLAGE.x) / VILLAGE.rx, (z - VILLAGE.z) / VILLAGE.rz));
  // valley floor road and fields
  tr *= lerp(1, clamp(0.25 + sd.n2(x / 120, z / 200) * 0.6, 0, 1), (1 - smooth(1500, 1540, h)));
  mapA[q] = gr * 255; mapA[q + 1] = clamp(tr, 0, 1) * 255; mapA[q + 2] = rock * 255; mapA[q + 3] = mo * 255;
  const dl = Math.hypot(dx, dz) || 1;
  mapB[q] = 127.5 + (dx / dl) * 127; mapB[q + 1] = 127.5 + (dz / dl) * 127; mapB[q + 2] = exposure * 255; mapB[q + 3] = cl * 255;
}

// ---------- encode: 16-bit, second-order delta, split bytes, deflate
function enc16(h, n, lo, hi) {
  const q = new Uint16Array(n * n);
  for (let i = 0; i < n * n; i++) q[i] = Math.round(clamp((h[i] - lo) / (hi - lo), 0, 1) * 65535);
  const a = new Uint8Array(n * n), b = new Uint8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const id = j * n + i;
    const w = i > 0 ? q[id - 1] : 0, u = j > 0 ? q[id - n] : 0, uw = i > 0 && j > 0 ? q[id - n - 1] : 0;
    let p = i > 0 && j > 0 ? w + u - uw : w + u;
    let d = (q[id] - p) & 0xffff;
    d = d > 32767 ? d - 65536 : d;
    const zz = d >= 0 ? d * 2 : -d * 2 - 1;
    a[id] = zz & 255; b[id] = (zz >> 8) & 255;
  }
  return Buffer.concat([a, b]);
}
const outDir = path.resolve('public/world');
fs.mkdirSync(outDir, { recursive: true });
const wr = (name, buf) => { const z = zlib.deflateSync(buf, { level: 9 }); fs.writeFileSync(path.join(outDir, name), z); log(name, (z.length / 1024).toFixed(0) + ' KB'); };
let lo = 1e9, hi = -1e9; for (const v of H) { if (v < lo) lo = v; if (v > hi) hi = v; }
log('height range', lo.toFixed(0), hi.toFixed(0));
// 12.5 mm steps are plenty and compress far better than full 16 bit
const quant = (h, n) => { const o = new Float32Array(n * n); for (let i = 0; i < n * n; i++) o[i] = Math.round(h[i] / 0.03) * 0.03; return o; };
wr('height.bin', enc16(quant(H, N), N, WORLD.minH, WORLD.maxH));
wr('back.bin', enc16(HB, BN, 1000, 4200));
const planar = (m, n) => { const o = new Uint8Array(m.length); for (let c = 0; c < 4; c++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const id = (j * n + i) * 4 + c; o[c * n * n + j * n + i] = (m[id] - (i ? m[id - 4] : 0)) & 255; } return Buffer.from(o); };
// quantise maps a little for size
for (let i = 0; i < mapA.length; i++) { mapA[i] = Math.min(255, Math.round(mapA[i] / 3) * 3); mapB[i] = Math.min(255, Math.round(mapB[i] / 4) * 4); }
wr('mapa.bin', planar(mapA, M));
wr('mapb.bin', planar(mapB, M));
fs.writeFileSync('src/world/baked.json', JSON.stringify({ trails: outTrails, lifts: outLifts }));
log('trail stats');
for (const t of TRAILS) {
  const P = t._P; let len = 0, mx = 0; const ys = P.map((p) => at(H, p[0], p[1]));
  let up = 0;
  for (let i = 1; i < P.length; i++) { const d = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); len += d; const g = (ys[i - 1] - ys[i]) / d; if (i > 2) mx = Math.max(mx, (ys[i - 3] - ys[i]) / (d * 3)); if (g < 0) up++; }
  const drop = ys[0] - ys[ys.length - 1];
  console.log(t.id.padEnd(16), t.rating.padEnd(7), 'len', len.toFixed(0).padStart(5), 'drop', drop.toFixed(0).padStart(5), 'avg', (Math.atan(drop / len) * 57.3).toFixed(1).padStart(5) + '°', 'max', (Math.atan(mx) * 57.3).toFixed(1) + '°', 'uphill', up);
}

// ---------- preview image (hillshade + trails) for humans
if (process.argv.includes('--preview')) {
  const out = Buffer.alloc(N * N * 3);
  const maxCol = { green: [40, 170, 70], blue: [40, 100, 230], black: [20, 20, 20], double: [150, 20, 120], park: [240, 130, 0], track: [230, 60, 0] };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const id = j * N + i, i0 = Math.min(i + 1, N - 1), j0 = Math.min(j + 1, N - 1);
    const gx = (H[j * N + i0] - H[id]) / C, gz = (H[j0 * N + i] - H[id]) / C, l = Math.hypot(gx, gz, 1);
    const sh = clamp((-gx * -0.55 + -gz * 0.45 * -1 + 0.7) / l, 0, 1) * 235 + 15;
    const m = ((j >> 1) * M + (i >> 1)) * 4, tr = mapA[m + 1] / 255, ro = mapA[m + 2] / 255, gr = mapA[m] / 255, mo = mapA[m + 3] / 255;
    let r = sh, g = sh, b = sh * 1.03;
    r = lerp(r, sh * 0.25, tr * 0.8); g = lerp(g, sh * 0.42, tr * 0.8); b = lerp(b, sh * 0.32, tr * 0.8);
    r = lerp(r, sh * 0.5, ro); g = lerp(g, sh * 0.45, ro); b = lerp(b, sh * 0.42, ro);
    r = lerp(r, sh * 0.95, gr * 0.5); g = lerp(g, sh * 0.98, gr * 0.5); b = lerp(b, 255, gr * 0.3); r = lerp(r, 255, mo * 0.4);
    out[id * 3] = clamp(r, 0, 255); out[id * 3 + 1] = clamp(g, 0, 255); out[id * 3 + 2] = clamp(b, 0, 255);
  }
  const dot = (x, z, c, s = 1) => { const ci = Math.round(x / C), cj = Math.round(z / C); for (let j = -s; j <= s; j++) for (let i = -s; i <= s; i++) { const id = (clamp(cj + j, 0, N - 1) * N + clamp(ci + i, 0, N - 1)) * 3; out[id] = c[0]; out[id + 1] = c[1]; out[id + 2] = c[2]; } };
  for (const t of TRAILS) for (const p of t._P) dot(p[0], p[1], maxCol[t.rating]);
  for (const l of LIFTS) for (let s = 0; s <= 1; s += 0.004) dot(lerp(l.bottom[0], l.top[0], s), lerp(l.bottom[1], l.top[1], s), [230, 30, 30], 0);
  // write PNG
  const raw = Buffer.alloc((N * 3 + 1) * N); for (let j = 0; j < N; j++) { out.copy(raw, j * (N * 3 + 1) + 1, j * N * 3, (j + 1) * N * 3); }
  const crcT = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.mkdirSync('artifacts', { recursive: true });
  fs.writeFileSync('artifacts/range.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
log('done');
