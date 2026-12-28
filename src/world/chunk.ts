// Terrain tile geometry, tree instance lists and sun visibility: the heavy
// lifting the world worker does off the main thread.
import { WORLD } from './layout.ts';
import { TREE_CELL, type Tree, type World } from './world.ts';
import { clamp, clamp01 } from '../core/math.ts';

export const SEG = 32;
export const LEAF = 16;
export const LEVELS = 8; // 16 m .. 2048 m
export const tileSize = (lv: number) => LEAF * 2 ** lv;

export interface TileData {
  pos: Float32Array;
  nrm: Int8Array;
  /** morph: y offset to the parent level's surface */
  mor: Float32Array;
  minY: number;
  maxY: number;
}

const VN = SEG + 3; // one skirt vertex on each side

export function buildTile(w: World, lv: number, i: number, j: number): TileData {
  const size = tileSize(lv), st = size / SEG, x0 = i * size, z0 = j * size;
  const G = SEG + 3;
  // heights with a one-cell apron for normals
  const h = new Float32Array(G * G);
  const useFull = lv <= 4;
  for (let b = 0; b < G; b++)
    for (let a = 0; a < G; a++) {
      const x = x0 + (a - 1) * st, z = z0 + (b - 1) * st;
      h[b * G + a] = useFull ? w.heightAt(x, z) : w.baseH(x, z);
    }
  const n = VN * VN;
  const pos = new Float32Array(n * 3), nrm = new Int8Array(n * 4), mor = new Float32Array(n);
  let minY = 1e9, maxY = -1e9;
  const skirt = Math.max(0.6, st * 1.6);
  for (let b = 0; b < VN; b++)
    for (let a = 0; a < VN; a++) {
      const ca = clamp(a - 1, 0, SEG), cb = clamp(b - 1, 0, SEG);
      const edge = a === 0 || b === 0 || a === VN - 1 || b === VN - 1;
      const id = (cb + 1) * G + ca + 1;
      const y = h[id];
      const k = b * VN + a;
      pos[k * 3] = ca * st;
      pos[k * 3 + 1] = edge ? y - skirt : y;
      pos[k * 3 + 2] = cb * st;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      const nx = h[id - 1] - h[id + 1], nz = h[id - G] - h[id + G], ny = 2 * st;
      const l = 127 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nrm[k * 4] = nx * l;
      nrm[k * 4 + 1] = ny * l;
      nrm[k * 4 + 2] = nz * l;
      // where the parent tile (every other vertex) would put this point
      const oa = ca & 1, ob = cb & 1;
      let py = y;
      if (oa && ob) py = (h[id - G - 1] + h[id + G + 1]) / 2;
      else if (oa) py = (h[id - 1] + h[id + 1]) / 2;
      else if (ob) py = (h[id - G] + h[id + G]) / 2;
      mor[k] = clamp(py - y, -st * 1.5, st * 1.5);
    }
  return { pos, nrm, mor, minY, maxY };
}

/** Index buffer shared by all tiles. */
export function tileIndex(): Uint16Array {
  const q = VN - 1;
  const idx = new Uint16Array(q * q * 6);
  let k = 0;
  for (let b = 0; b < q; b++)
    for (let a = 0; a < q; a++) {
      const v = b * VN + a;
      if ((a + b) & 1) {
        idx[k++] = v; idx[k++] = v + VN; idx[k++] = v + 1;
        idx[k++] = v + 1; idx[k++] = v + VN; idx[k++] = v + VN + 1;
      } else {
        idx[k++] = v; idx[k++] = v + VN; idx[k++] = v + VN + 1;
        idx[k++] = v; idx[k++] = v + VN + 1; idx[k++] = v + 1;
      }
    }
  return idx;
}

export interface TreeSet {
  /** per LOD: x, y, z, height, rot, kind(+rand) */
  near: Float32Array;
  mid: Float32Array;
  far: Float32Array;
  x: number;
  z: number;
}

/** Collect trees around a point into three detail rings. */
export function collectTrees(w: World, cx: number, cz: number, rNear: number, rMid: number, rFar: number, maxFar: number): TreeSet {
  const near: number[] = [], mid: number[] = [], far: number[] = [];
  const t: Tree = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 };
  const cells = Math.ceil(rFar / TREE_CELL);
  const ci = Math.floor(cx / TREE_CELL), cj = Math.floor(cz / TREE_CELL);
  const nMax = Math.floor(WORLD.size / TREE_CELL);
  // skip empty 48 m blocks quickly
  const B = 8;
  for (let bj = Math.floor((cj - cells) / B); bj <= Math.floor((cj + cells) / B); bj++)
    for (let bi = Math.floor((ci - cells) / B); bi <= Math.floor((ci + cells) / B); bi++) {
      const bx = (bi + 0.5) * B * TREE_CELL, bz = (bj + 0.5) * B * TREE_CELL;
      const bd = Math.hypot(bx - cx, bz - cz);
      if (bd > rFar + 40) continue;
      if (bx < 0 || bz < 0 || bx > WORLD.size || bz > WORLD.size) continue;
      if (w.map(1, bx, bz) < 0.02 && w.map(1, bx - 20, bz - 20) < 0.02 && w.map(1, bx + 20, bz + 20) < 0.02 && w.map(1, bx + 20, bz - 20) < 0.02 && w.map(1, bx - 20, bz + 20) < 0.02) continue;
      // thin distant forest: keep every other tree and draw it larger
      const thin = bd > rFar * 0.5 ? 2 : 1;
      for (let j = Math.max(0, bj * B); j < Math.min(nMax, (bj + 1) * B); j++)
        for (let i = Math.max(0, bi * B); i < Math.min(nMax, (bi + 1) * B); i++) {
          if (thin === 2 && ((i + j) & 1)) continue;
          if (!w.treeIn(i, j, t)) continue;
          const d = Math.hypot(t.x - cx, t.z - cz);
          if (d > rFar) continue;
          const o = d < rNear ? near : d < rMid ? mid : far;
          const y = d < rMid ? w.heightAt(t.x, t.z) : t.y;
          o.push(t.x, y - 0.25, t.z, t.h * (thin === 2 ? 1.22 : 1), t.rot, t.kind);
        }
    }
  let farOut: Float32Array;
  const farN = far.length / 6;
  if (farN > maxFar) {
    farOut = new Float32Array(maxFar * 6);
    const step = farN / maxFar;
    for (let k = 0; k < maxFar; k++) {
      const src = Math.floor(k * step) * 6, dst = k * 6;
      for (let c = 0; c < 6; c++) farOut[dst + c] = far[src + c];
    }
  } else {
    farOut = new Float32Array(far);
  }
  return { near: new Float32Array(near), mid: new Float32Array(mid), far: farOut, x: cx, z: cz };
}

/** Sun visibility over the range: march the height field toward the sun. */
export function sunMap(w: World, dx: number, dy: number, dz: number, n: number): Uint8Array {
  const out = new Uint8Array(n * n * 4);
  const cell = WORLD.size / n;
  const hl = Math.hypot(dx, dz) || 1e-4;
  const sx = dx / hl, sz = dz / hl, sl = dy / hl;
  const H = w.h, N = WORLD.n, C = WORLD.cell;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cell, z = (j + 0.5) * cell;
      let id = Math.min(N - 1, (z / C) | 0) * N + Math.min(N - 1, (x / C) | 0);
      const y = H[id] + 1.5;
      let vis = 1;
      let d = 14;
      while (d < 3200) {
        const px = x + sx * d, pz = z + sz * d;
        if (px < 0 || pz < 0 || px >= WORLD.size || pz >= WORLD.size) break;
        const ry = y + sl * d;
        if (ry > 2900) break;
        id = ((pz / C) | 0) * N + ((px / C) | 0);
        const c = (ry - H[id]) / d; // angular clearance
        const s = clamp01(c / 0.03 + 0.5);
        if (s < vis) { vis = s; if (vis <= 0) break; }
        d *= 1.09;
        d += 3;
      }
      const o = (j * n + i) * 4;
      out[o] = out[o + 1] = out[o + 2] = vis * 255;
      out[o + 3] = 255;
    }
  return out;
}

/** World normal + ambient occlusion texture, RGBA8 at n x n. */
export function normalMap(w: World, n: number): Uint8Array {
  const N = WORLD.n, st = N / n, H = w.h;
  const out = new Uint8Array(n * n * 4);
  // summed-area table for a cheap wide average
  const S = new Float64Array((N + 1) * (N + 1));
  for (let j = 0; j < N; j++) {
    let r = 0;
    for (let i = 0; i < N; i++) {
      r += H[j * N + i] - 2000;
      S[(j + 1) * (N + 1) + i + 1] = S[j * (N + 1) + i + 1] + r;
    }
  }
  const avg = (i: number, j: number, R: number) => {
    const a = Math.max(0, i - R), b = Math.min(N, i + R + 1), c = Math.max(0, j - R), d = Math.min(N, j + R + 1);
    return (S[d * (N + 1) + b] - S[c * (N + 1) + b] - S[d * (N + 1) + a] + S[c * (N + 1) + a]) / ((b - a) * (d - c)) + 2000;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = Math.min(N - 2, Math.max(1, Math.round(i * st))), b = Math.min(N - 2, Math.max(1, Math.round(j * st)));
      const id = b * N + a;
      const nx = (H[id - 1] - H[id + 1]) / 8, nz = (H[id - N] - H[id + N]) / 8;
      const l = 1 / Math.sqrt(nx * nx + nz * nz + 1);
      const o = (j * n + i) * 4;
      out[o] = 127.5 + nx * l * 127;
      out[o + 1] = 127.5 + nz * l * 127;
      const c1 = H[id] - avg(a, b, 4), c2 = H[id] - avg(a, b, 16);
      out[o + 2] = clamp(200 + c1 * 9 + c2 * 1.5, 70, 255);
      out[o + 3] = clamp(128 + c1 * 24, 0, 255);
    }
  return out;
}
