// Seeded 2D/3D gradient noise. Shared by the bake tools (node) and the runtime.

export function hash2(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;
const GX = new Float32Array([1, -1, 1, -1, 1, -1, 0, 0, 0.7071, -0.7071, 0.7071, -0.7071]);
const GY = new Float32Array([1, 1, -1, -1, 0, 0, 1, -1, 0.7071, 0.7071, -0.7071, -0.7071]);

export class Simplex {
  private perm = new Uint8Array(512);
  private pg = new Uint8Array(512);
  constructor(seed: number) {
    const r = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = p[i];
      p[i] = p[j];
      p[j] = t;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
      this.pg[i] = this.perm[i] % 12;
    }
  }
  /** 2D simplex noise in [-1, 1]. */
  n2(x: number, y: number): number {
    const s = (x + y) * F2;
    const i = Math.floor(x + s);
    const j = Math.floor(y + s);
    const t = (i + j) * G2;
    const x0 = x - (i - t);
    const y0 = y - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = 1 - i1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 255;
    const jj = j & 255;
    let n = 0;
    let tt = 0.5 - x0 * x0 - y0 * y0;
    if (tt > 0) {
      const g = this.pg[ii + this.perm[jj]];
      tt *= tt;
      n += tt * tt * (GX[g] * x0 + GY[g] * y0);
    }
    tt = 0.5 - x1 * x1 - y1 * y1;
    if (tt > 0) {
      const g = this.pg[ii + i1 + this.perm[jj + j1]];
      tt *= tt;
      n += tt * tt * (GX[g] * x1 + GY[g] * y1);
    }
    tt = 0.5 - x2 * x2 - y2 * y2;
    if (tt > 0) {
      const g = this.pg[ii + 1 + this.perm[jj + 1]];
      tt *= tt;
      n += tt * tt * (GX[g] * x2 + GY[g] * y2);
    }
    return 70 * n;
  }
  fbm(x: number, y: number, oct: number, lac = 2, gain = 0.5): number {
    let a = 1;
    let f = 1;
    let s = 0;
    let n = 0;
    for (let o = 0; o < oct; o++) {
      s += a * this.n2(x * f + o * 17.3, y * f - o * 9.1);
      n += a;
      a *= gain;
      f *= lac;
    }
    return s / n;
  }
  /** Ridged multifractal in [0, 1]. */
  ridged(x: number, y: number, oct: number, lac = 2.05, gain = 0.5): number {
    let a = 1;
    let f = 1;
    let s = 0;
    let n = 0;
    let w = 1;
    for (let o = 0; o < oct; o++) {
      let v = 1 - Math.abs(this.n2(x * f + o * 31.7, y * f + o * 11.9));
      v *= v * w;
      w = Math.min(1, Math.max(0, v * 1.6));
      s += v * a;
      n += a;
      a *= gain;
      f *= lac;
    }
    return s / n;
  }
}
