// Sculpts the riders as signed distance fields, meshes them with surface nets
// and writes skinned vertices. Rest pose: facing +z, left hand at +x.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { RIG } from '../src/render/skeleton.ts';
import { Simplex } from '../src/core/noise.ts';

const S = new Simplex(77);
const len = Math.hypot;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
/** tapered capsule */
const cone = (x, y, z, a, b, ra, rb, sq = 1) => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = x - a[0], py = y - a[1], pz = z - a[2];
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return len(px - bx * h, py - by * h, (pz - bz * h) * sq) - (ra + (rb - ra) * h);
};
const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz;
  const k0 = len(a, b, c), k1 = len(a / rx, b / ry, c / rz);
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
const box = (x, y, z, cx, cy, cz, hx, hy, hz, r) => {
  const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r;
  return len(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
const R = RIG.rest;
const along = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return clamp(((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1); };

const PART = { jacket: 0, pants: 1, glove: 2, boot: 3, helmet: 4, frame: 5, lens: 6, gaiter: 7, skin: 8, hair: 9 };

function field(variant) {
  const beanie = variant === 'beanie';
  return (x, y, z) => {
    const sx = x < 0 ? -1 : 1, ax = Math.abs(x);
    const p = [ax, y, z];
    // left/right asymmetry only through the folds
    const fold = (f, amp, seed) => (S.n2(x * f + seed, y * f * 1.9 + z * f * 0.8) * 0.65 + S.n2(z * f * 1.7 - seed, y * f * 2.6 + x * f) * 0.45) * amp;

    // ---- jacket
    let j = ell(x, y, z, 0, 1.3, -0.012, 0.205, 0.215, 0.142);
    j = smin(j, box(x, y, z, 0, 1.08, -0.004, 0.17, 0.2, 0.118, 0.11), 0.12);
    j = smin(j, ell(x, y, z, 0, 0.93, -0.012, 0.192, 0.12, 0.15), 0.08);
    j = smin(j, cone(ax, y, z, [0.07, 1.455, -0.015], [0.18, 1.43, -0.01], 0.075, 0.078), 0.07);
    const sh = R.shoulder, el = R.elbow, wr = R.wrist;
    const ta = along(p, sh, el), tf = along(p, el, wr);
    const bunch = Math.exp(-(((ta - 1) * 4.2) ** 2)) + Math.exp(-((tf * 3.8) ** 2));
    let arm = cone(ax, y, z, sh, el, 0.079, 0.064);
    arm = smin(arm, cone(ax, y, z, el, wr, 0.066, 0.053), 0.05);
    arm -= Math.sin((ax * 0.72 - y * 0.7) * 150 + S.n2(x * 7, z * 9) * 4.6) * 0.0033 * bunch;
    j = smin(j, arm, 0.055);
    // hem, cinched hem band and hood
    j = smax(j, 0.838 - y + Math.abs(x) * 0.06, 0.02);
    j -= 0.007 * Math.exp(-(((y - 0.86) / 0.016) ** 2)) - 0.004 * Math.exp(-(((y - 0.885) / 0.012) ** 2));
    const hood = ell(x, y, z, 0, 1.475, -0.115, 0.135, 0.085, 0.085);
    j = smin(j, smax(hood, -ell(x, y, z, 0, 1.53, -0.095, 0.085, 0.06, 0.05), 0.02), 0.035);
    j = smin(j, cone(x, y, z, [0, 1.46, -0.005], [0, 1.52, 0], 0.083, 0.074), 0.04);
    j += fold(6.5, 0.0085, 3) * (0.5 + bunch * 0.5) + fold(17, 0.0026, 9);
    // front pockets
    j -= 0.006 * clamp(1 - box(ax, y, z, 0.1, 1.0, 0.13, 0.05, 0.055, 0.05, 0.01) / 0.012, 0, 1);

    // ---- pants
    const hip = R.hip, kn = R.knee, an = R.ankle;
    const tt = along(p, hip, kn), ts = along(p, kn, an);
    const kb = Math.exp(-(((tt - 1) * 4) ** 2)) + Math.exp(-((ts * 4) ** 2)), cuffB = Math.exp(-(((ts - 0.93) * 6) ** 2));
    let q = cone(ax, y, z, [hip[0], hip[1] - 0.02, hip[2]], kn, 0.118, 0.089);
    q = smin(q, cone(ax, y, z, kn, [an[0], an[1] + 0.03, an[2] - 0.005], 0.09, 0.098), 0.05);
    q -= (Math.sin(y * 105 + S.n2(x * 6, z * 8) * 5.5) * 0.0036 * kb + Math.sin(y * 118 + S.n2(z * 7, x * 9) * 5) * 0.0046 * cuffB);
    q = smin(q, ell(x, y, z, 0, 0.93, -0.014, 0.175, 0.12, 0.132), 0.05);
    q += fold(4.6, 0.012, 21) + fold(12, 0.003, 5);
    q = smax(q, 0.085 - y, 0.015);

    // ---- boots, toes turned out
    const c = Math.cos(0.2), s = Math.sin(0.2);
    const fx = (ax - an[0]) * c - (z - an[2]) * s, fz = (ax - an[0]) * s + (z - an[2]) * c;
    let b = box(fx, y, fz, 0, 0.045, 0.045, 0.053, 0.045, 0.148, 0.04);
    b = smin(b, cone(fx, y, fz, [0, 0.07, -0.03], [0, 0.24, -0.035], 0.063, 0.07), 0.06);
    b = smin(b, ell(fx, y, fz, 0, 0.055, 0.12, 0.05, 0.05, 0.07), 0.04);
    b = smax(b, -y, 0.006);

    // ---- mitts
    const h0 = R.wrist, h1 = R.hand;
    let g = cone(ax, y, z, h0, h1, 0.056, 0.047, 1.25);
    g = smin(g, cone(ax, y, z, [h0[0] + 0.02, h0[1] - 0.02, h0[2] + 0.03], [h1[0] - 0.03, h1[1] + 0.015, h1[2] + 0.075], 0.022, 0.019), 0.025);
    g -= 0.006 * Math.exp(-(((along(p, el, [h1[0], h1[1], h1[2]]) - 0.72) / 0.03) ** 2));

    // ---- head
    const hx = 0, hy = R.head[1], hz = 0.012;
    const face = ell(x, y, z, hx, hy - 0.015, hz + 0.012, 0.079, 0.108, 0.093);
    let nose = ell(x, y, z, 0, hy - 0.024, hz + 0.106, 0.015, 0.022, 0.017);
    let skin = smin(face, nose, 0.02);
    let gait = smax(ell(x, y, z, 0, hy - 0.055, hz + 0.004, 0.09, 0.1, 0.1), y - (hy - 0.038 - clamp(0.09 - Math.abs(x), 0, 0.09) * 0.02), 0.012);
    gait = smin(gait, cone(x, y, z, [0, 1.47, -0.005], [0, 1.56, 0.006], 0.082, 0.074), 0.04) + fold(16, 0.0035, 40);
    let lid;
    if (beanie) {
      lid = ell(x, y, z, 0, hy + 0.055, hz - 0.012, 0.103, 0.098, 0.115);
      lid = smax(lid, hy + 0.032 + (z - hz) * 0.12 - y, 0.01);
      lid -= 0.009 * Math.exp(-(((y - hy - 0.05 - (z - hz) * 0.12) / 0.02) ** 2)) + Math.sin(Math.atan2(x, z - hz) * 46) * 0.0016;
      lid = smin(lid, ell(x, y, z, 0, hy + 0.17, hz - 0.03, 0.028, 0.026, 0.028) + S.n2(x * 60, y * 60 + z * 40) * 0.006, 0.01);
    } else {
      lid = ell(x, y, z, 0, hy + 0.034, hz - 0.016, 0.117, 0.121, 0.138);
      lid = smin(lid, box(ax, y, z, 0.088, hy - 0.035, hz - 0.022, 0.024, 0.05, 0.045, 0.022), 0.03);
      // open the face, lift a small brim over it
      lid = smax(lid, -box(x, y, z, 0, hy - 0.07, hz + 0.14, 0.088, 0.125, 0.115, 0.045), 0.012);
      lid = smin(lid, box(x, y - Math.abs(x) * -0.15, z, 0, hy + 0.064, hz + 0.112, 0.07, 0.007, 0.02, 0.006), 0.014);
      for (const k of [-0.045, 0, 0.045]) lid = smax(lid, -box(x, y, z, k, hy + 0.14, hz - 0.03, 0.009, 0.02, 0.05, 0.008), 0.006);
    }
    const curve = (z - hz) + x * x * 3.6;
    let frame = box(x, y, curve, 0, hy + 0.012, 0.094, 0.086, 0.045, 0.02, 0.018);
    frame = smax(frame, -ell(x, y, z, 0, hy - 0.046, hz + 0.12, 0.022, 0.026, 0.06), 0.012);
    const lens = box(x, y, curve, 0, hy + 0.013, 0.107, 0.076, 0.036, 0.014, 0.013);
    const strap = smax(Math.abs(y - hy - 0.022 - (z - hz) * 0.05) - 0.019, (beanie ? ell(x, y, z, 0, hy + 0.045, hz - 0.012, 0.112, 0.11, 0.124) : ell(x, y, z, 0, hy + 0.034, hz - 0.016, 0.121, 0.125, 0.142)), 0.006);
    const hair = beanie
      ? smin(ell(x, y, z, 0, hy - 0.03, hz - 0.055, 0.094, 0.1, 0.07), ell(ax, y, z, 0.05, hy - 0.13, hz - 0.07, 0.045, 0.09, 0.04), 0.05) + S.n2(x * 90, y * 7) * 0.004
      : 9;
    const all = [j, q, g, b, lid, smin(frame, smax(strap, z - hz - 0.09, 0.01), 0.004), lens, gait, skin, hair];
    let d = 1e9, part = 0;
    for (let i = 0; i < all.length; i++) if (all[i] < d) { d = all[i]; part = i; }
    void sx;
    return [d, part];
  };
}

function mesh(f, cell) {
  const min = [-0.8, -0.03, -0.32], max = [0.8, 1.86, 0.34];
  const n = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / cell) + 1);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const V = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) V[at(i, j, k)] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell)[0];
  const id = new Int32Array(V.length).fill(-1);
  const P = [], I = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let cx = 0, cy = 0, cz = 0, c = 0;
    const g = (a, b, d) => V[at(i + a, j + b, k + d)];
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, u = e & 1, v = (e >> 1) & 1;
      const A = ax === 0 ? [0, u, v] : ax === 1 ? [u, 0, v] : [u, v, 0];
      const B = [...A]; B[ax] = 1;
      const a = g(...A), b = g(...B);
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      cx += A[0] + (B[0] - A[0]) * t; cy += A[1] + (B[1] - A[1]) * t; cz += A[2] + (B[2] - A[2]) * t; c++;
    }
    if (!c) continue;
    id[at(i, j, k)] = P.length;
    P.push([min[0] + (i + cx / c) * cell, min[1] + (j + cy / c) * cell, min[2] + (k + cz / c) * cell]);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const a = V[at(i, j, k)] < 0;
    const q = (b, w) => { if (a === b) return; const [p0, p1, p2, p3] = w; if (a) I.push(p0, p1, p2, p0, p2, p3); else I.push(p0, p2, p1, p0, p3, p2); };
    q(V[at(i + 1, j, k)] < 0, [id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)]]);
    q(V[at(i, j + 1, k)] < 0, [id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)]]);
    q(V[at(i, j, k + 1)] < 0, [id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)]]);
  }
  // drop loose crumbs
  const par = P.map((_, i) => i);
  const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let t = 0; t < I.length; t += 3) { par[find(I[t])] = find(I[t + 1]); par[find(I[t + 1])] = find(I[t + 2]); }
  const cnt = {};
  P.forEach((_, i) => { const r = find(i); cnt[r] = (cnt[r] || 0) + 1; });
  const J = [];
  for (let t = 0; t < I.length; t += 3) if (cnt[find(I[t])] > 40) J.push(I[t], I[t + 1], I[t + 2]);
  const used = new Map();
  const out = [], idx = J.map((v) => { if (!used.has(v)) { used.set(v, out.length); out.push(P[v]); } return used.get(v); });
  // pull vertices onto the surface
  for (const p of out) for (let it = 0; it < 2; it++) {
    const e = 0.002, d = f(...p)[0];
    const gx = f(p[0] + e, p[1], p[2])[0] - f(p[0] - e, p[1], p[2])[0], gy = f(p[0], p[1] + e, p[2])[0] - f(p[0], p[1] - e, p[2])[0], gz = f(p[0], p[1], p[2] + e)[0] - f(p[0], p[1], p[2] - e)[0];
    const l = len(gx, gy, gz) || 1, m = clamp(d, -cell * 0.4, cell * 0.4) * 0.8;
    p[0] -= (gx / l) * m; p[1] -= (gy / l) * m; p[2] -= (gz / l) * m;
  }
  return { P: out, I: idx };
}

function skin(p) {
  const w = [];
  for (let b = 0; b < RIG.segs.length; b++) {
    const [a, c, r] = RIG.segs[b];
    if (a[0] * p[0] < -0.004 && Math.abs(a[0]) > 0.01) continue; // other side of the body
    const t = along(p, a, c);
    const d = Math.max(0.004, len(p[0] - a[0] - (c[0] - a[0]) * t, p[1] - a[1] - (c[1] - a[1]) * t, p[2] - a[2] - (c[2] - a[2]) * t) - r);
    w.push([b, 1 / d ** 3.2]);
  }
  w.sort((a, b) => b[1] - a[1]);
  const top = w.slice(0, 4);
  const cut = top[0][1] * 0.02;
  let s = 0;
  for (const t of top) { t[1] = Math.max(0, t[1] - cut); s += t[1]; }
  return top.map(([b, v]) => [b, v / s]);
}

const files = [];
for (const [name, variant, cell] of [['a', 'helmet', 0.0225], ['b', 'beanie', 0.0225], ['a1', 'helmet', 0.047], ['b1', 'beanie', 0.047]]) {
  const f = field(variant);
  const { P, I } = mesh(f, cell);
  const n = P.length;
  const pos = new Int16Array(n * 4), rest = new Int8Array(n * 4), bi = new Uint8Array(n * 4), bw = new Uint8Array(n * 4);
  P.forEach((p, i) => {
    const e = cell > 0.03 ? 0.012 : 0.0035;
    const gx = f(p[0] + e, p[1], p[2])[0] - f(p[0] - e, p[1], p[2])[0], gy = f(p[0], p[1] + e, p[2])[0] - f(p[0], p[1] - e, p[2])[0], gz = f(p[0], p[1], p[2] + e)[0] - f(p[0], p[1], p[2] - e)[0];
    const l = len(gx, gy, gz) || 1;
    pos.set([Math.round(p[0] * 2000) * 5, Math.round(p[1] * 2000) * 5, Math.round(p[2] * 2000) * 5, 0], i * 4);
    rest.set([Math.round((gx / l) * 127), Math.round((gy / l) * 127), Math.round((gz / l) * 127), f(...p)[1]], i * 4);
    const w = skin(p);
    let left = 255;
    for (let k = 0; k < 4; k++) { const v = k === 3 ? left : Math.min(left, Math.round((w[k]?.[1] ?? 0) * 255)); bi[i * 4 + k] = w[k]?.[0] ?? 0; bw[i * 4 + k] = v; left -= v; }
    bw[i * 4] += left > 0 && w.length < 4 ? left : 0;
  });
  const idx = new Uint16Array(I);
  if (n > 65535) throw new Error('too many vertices');
  files.push({ name, n, tris: I.length / 3, buf: Buffer.concat([pos, rest, bi, bw, idx].map((a) => Buffer.from(a.buffer))) });
  console.log(name, n, 'verts', I.length / 3, 'tris');
}
const head = Buffer.alloc(4 + files.length * 8);
head.writeUInt32LE(files.length, 0);
files.forEach((f, i) => { head.writeUInt32LE(f.n, 4 + i * 8); head.writeUInt32LE(f.tris * 3, 8 + i * 8); });
const out = deflateSync(Buffer.concat([head, ...files.map((f) => (f.buf.length % 4 ? Buffer.concat([f.buf, Buffer.alloc(4 - (f.buf.length % 4))]) : f.buf))]), { level: 9 });
writeFileSync(new URL('../public/world/rider.bin', import.meta.url), out);
console.log('rider.bin', (out.length / 1024) | 0, 'KB');
