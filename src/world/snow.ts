// Snow state for the day and the surface you feel under the board at a point.
import { WORLD } from './layout.ts';
import type { World } from './world.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';

export type SnowKind = 'groomed' | 'powder' | 'ice' | 'slush' | 'crud' | 'mogul' | 'rock';
export type Season = 'early' | 'mid' | 'spring';

export interface Surface {
  kind: SnowKind;
  /** unconsolidated depth under the board, metres */
  powder: number;
  /** base friction coefficient */
  mu: number;
  /** edge hold multiplier */
  grip: number;
  /** sliding friction when the board is sideways */
  skid: number;
  /** high-frequency roughness 0..1 */
  rough: number;
  ice: number;
  slush: number;
  rock: number;
  tracked: number;
}

const TYPES: Record<SnowKind, { mu: number; grip: number; skid: number; rough: number }> = {
  groomed: { mu: 0.042, grip: 1, skid: 0.62, rough: 0.05 },
  powder: { mu: 0.05, grip: 0.92, skid: 0.72, rough: 0.0 },
  ice: { mu: 0.022, grip: 0.44, skid: 0.26, rough: 0.5 },
  slush: { mu: 0.105, grip: 0.85, skid: 0.85, rough: 0.12 },
  crud: { mu: 0.064, grip: 0.82, skid: 0.7, rough: 0.6 },
  mogul: { mu: 0.048, grip: 0.9, skid: 0.66, rough: 0.16 },
  rock: { mu: 0.34, grip: 0.5, skid: 0.6, rough: 1 },
};

export const TRACK_N = 768;
export const TRACK_CELL = WORLD.size / TRACK_N;

export class SnowState {
  season: Season = 'mid';
  /** snow that fell since the cats went home, metres */
  fresh = 0.06;
  /** settled soft snow off-piste, metres */
  offpiste = 0.34;
  /** 0..1 refreeze */
  ice = 0.15;
  /** 0..1 wetness, grows on spring afternoons */
  wet = 0;
  /** session + resort traffic, 0..255 per cell */
  tracked = new Uint8Array(TRACK_N * TRACK_N);
  trackedDirty = true;
  private acc = 0;

  surfaceAt(w: World, x: number, z: number, out: Surface): Surface {
    const g = w.map(0, x, z);
    const m = w.map(3, x, z);
    const ex = w.map(6, x, z);
    const rk = w.map(2, x, z);
    const t = this.trackedAt(x, z);
    const y = w.baseH(x, z);
    // south faces soften, north faces freeze; cheap aspect from the base terrain
    const sz = clamp((w.baseH(x, z - 6) - w.baseH(x, z + 6)) / 12, -1, 1);
    const sun = clamp01(0.5 + sz * 1.1);
    const alt = smooth(1500, 2700, y);
    const wild = 1 - Math.max(g, m * 0.9);
    const thin = this.season === 'early' ? 0.55 : 1;
    let powder = wild * (this.offpiste + this.fresh) * (1 - 0.55 * ex) * (1 - 0.8 * t) * thin + (1 - wild) * this.fresh * (1 - 0.92 * t);
    const lake = w.onLake(x, z);
    if (lake) powder = 0.03;
    const slush = clamp01(this.wet * (0.35 + 0.8 * sun) * (1.15 - 0.75 * alt));
    const ice = clamp01((this.ice * (0.35 + 0.9 * ex + 0.75 * (1 - sun)) + t * g * 0.18) * (1 - slush) * (1 - smooth(0.02, 0.12, powder)) + (lake ? 0.85 : 0));
    const rock = smooth(0.62, 0.86, rk + (this.season === 'early' ? 0.14 : 0) - powder * 0.25);
    const pw = smooth(0.04, 0.16, powder);
    const crud = clamp01(wild * smooth(0.25, 0.7, t) * (1 - pw * 0.4));
    let wG = g * (1 - pw) + 0.001;
    let wP = pw * (1 - crud);
    let wC = crud + wild * (1 - pw) * 0.5;
    let wM = m * (1 - pw);
    let wI = 0;
    let wS = 0;
    const s = wG + wP + wC + wM;
    wG /= s; wP /= s; wC /= s; wM /= s;
    for (const k of [0]) void k;
    wS = slush * 0.9;
    wI = ice * (1 - wS);
    const keep = Math.max(0, 1 - wS - wI);
    const T = TYPES;
    const mix = (f: 'mu' | 'grip' | 'skid' | 'rough') =>
      lerp(keep * (wG * T.groomed[f] + wP * T.powder[f] + wC * T.crud[f] + wM * T.mogul[f]) + wI * T.ice[f] + wS * T.slush[f], T.rock[f], rock);
    out.mu = mix('mu');
    out.grip = mix('grip');
    out.skid = mix('skid');
    out.rough = mix('rough');
    out.powder = powder;
    out.ice = wI;
    out.slush = wS;
    out.rock = rock;
    out.tracked = t;
    let best: SnowKind = 'groomed';
    let bv = wG * keep;
    if (wP * keep > bv) { bv = wP * keep; best = 'powder'; }
    if (wC * keep > bv) { bv = wC * keep; best = 'crud'; }
    if (wM * keep > bv) { bv = wM * keep; best = 'mogul'; }
    if (wI > bv) { bv = wI; best = 'ice'; }
    if (wS > bv) { bv = wS; best = 'slush'; }
    if (rock > 0.5) best = 'rock';
    out.kind = best;
    return out;
  }

  trackedAt(x: number, z: number): number {
    const i = clamp(Math.floor(x / TRACK_CELL), 0, TRACK_N - 1);
    const j = clamp(Math.floor(z / TRACK_CELL), 0, TRACK_N - 1);
    return this.tracked[j * TRACK_N + i] / 255;
  }
  /** Ride through a cell: returns true if it was untouched (first tracks). */
  addTrack(x: number, z: number, amount: number): boolean {
    const i = clamp(Math.floor(x / TRACK_CELL), 0, TRACK_N - 1);
    const j = clamp(Math.floor(z / TRACK_CELL), 0, TRACK_N - 1);
    const id = j * TRACK_N + i;
    const was = this.tracked[id];
    this.tracked[id] = Math.min(255, was + amount);
    this.trackedDirty = true;
    return was < 26;
  }
  /** Fresh snowfall slowly fills tracks. metres of new snow. */
  snowfall(d: number) {
    this.fresh += d;
    this.acc += (d / 0.12) * 255;
    if (this.acc >= 1) {
      const k = Math.floor(this.acc);
      this.acc -= k;
      const t = this.tracked;
      for (let i = 0; i < t.length; i++) if (t[i]) t[i] = t[i] > k ? t[i] - k : 0;
      this.trackedDirty = true;
    }
  }
  /** Overnight: cats buff the groomers, snowfall resets the rest. */
  newDay(freshCm: number, w: World) {
    const keep = clamp01(1 - freshCm / 14);
    const t = this.tracked;
    for (let j = 0; j < TRACK_N; j++)
      for (let i = 0; i < TRACK_N; i++) {
        const id = j * TRACK_N + i;
        const g = w.mapA[id * 4] / 255;
        t[id] = t[id] * keep * (1 - g);
      }
    this.trackedDirty = true;
  }
}

export const newSurface = (): Surface => ({ kind: 'groomed', powder: 0, mu: 0.04, grip: 1, skid: 0.6, rough: 0, ice: 0, slush: 0, rock: 0, tracked: 0 });
