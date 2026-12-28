// Tileable procedural textures, generated once at start-up.
import { THREE } from './tsl.ts';
import { mulberry32 } from '../core/noise.ts';

/** Periodic value-gradient noise on an n x n lattice. */
function periodic(n: number, cells: number, seed: number): Float32Array {
  const r = mulberry32(seed);
  const gx = new Float32Array(cells * cells), gy = new Float32Array(cells * cells);
  for (let i = 0; i < gx.length; i++) {
    const a = r() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  const out = new Float32Array(n * n);
  const s = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const fx = (x / n) * cells, fy = (y / n) * cells;
      const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j;
      const i1 = (i + 1) % cells, j1 = (j + 1) % cells;
      const d = (a: number, b: number, du: number, dv: number) => gx[b * cells + a] * du + gy[b * cells + a] * dv;
      const a = d(i, j, u, v), b = d(i1, j, u - 1, v), c = d(i, j1, u, v - 1), e = d(i1, j1, u - 1, v - 1);
      const su = s(u), sv = s(v);
      out[y * n + x] = (a + (b - a) * su) * (1 - sv) + (c + (e - c) * su) * sv;
    }
  return out;
}
function fbm(n: number, base: number, oct: number, seed: number, gain = 0.5): Float32Array {
  const out = new Float32Array(n * n);
  let a = 1;
  for (let o = 0; o < oct; o++) {
    const c = base << o;
    if (c > n / 2) break;
    const p = periodic(n, c, seed + o * 13);
    for (let i = 0; i < out.length; i++) out[i] += p[i] * a;
    a *= gain;
  }
  let lo = 1e9, hi = -1e9;
  for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}

/** RG = snow micro normal, B = soft clouds noise, A = white speckle. */
export function noiseTexture(): InstanceType<typeof THREE.DataTexture> {
  const n = 256;
  const h = fbm(n, 6, 6, 11, 0.62);
  const b = fbm(n, 3, 6, 91, 0.55);
  const r = mulberry32(5);
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)];
      const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x];
      d[i * 4] = Math.max(0, Math.min(255, 127.5 + dx * 1500));
      d[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + dy * 1500));
      d[i * 4 + 2] = b[i] * 255;
      d[i * 4 + 3] = r() * 255;
    }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Rock: RG normal, B albedo variation, A crack mask. */
export function rockTexture(): InstanceType<typeof THREE.DataTexture> {
  const n = 256;
  const a = fbm(n, 4, 7, 301, 0.6), b = fbm(n, 7, 6, 555, 0.55), c = fbm(n, 2, 5, 777, 0.5);
  const h = new Float32Array(n * n);
  for (let i = 0; i < h.length; i++) {
    const ridge = 1 - Math.abs(a[i] * 2 - 1), rb = 1 - Math.abs(b[i] * 2 - 1);
    h[i] = ridge * 0.6 + rb * rb * 0.35 + c[i] * 0.4;
  }
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const dx = h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)];
      const dy = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x];
      d[i * 4] = Math.max(0, Math.min(255, 127.5 + dx * 1300));
      d[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + dy * 1300));
      d[i * 4 + 2] = Math.max(0, Math.min(255, h[i] * 190));
      d[i * 4 + 3] = Math.max(0, Math.min(255, (1 - Math.abs(b[i] * 2 - 1)) ** 3 * 255));
    }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
