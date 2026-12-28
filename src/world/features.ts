// Shaped snow: kickers, halfpipe, cliffs, pillows, rollers. Each feature is an
// analytic height offset so physics and rendering always agree.
import { clamp01, smooth } from '../core/math.ts';

export type FeatureKind = 'kicker' | 'hip' | 'pipe' | 'drop' | 'pillow' | 'roller' | 'sidehit' | 'quarter';
/** how far a landing is cut below the hill, and the length it takes to come back up */
const digOf = (f: { land: number }) => Math.min(2.4, f.land * 0.062);
const runout = (f: { land: number }) => 3 + digOf(f) * 11;

export interface Feature {
  id: string;
  kind: FeatureKind;
  /** origin: the lip for jumps and drops, the top end for the pipe */
  x: number;
  z: number;
  /** unit heading (downhill) */
  fx: number;
  fz: number;
  h: number;
  /** ramp length / uphill run-in */
  len: number;
  width: number;
  table: number;
  land: number;
  name?: string;
  /** cached bounding radius around the box centre */
  cx: number;
  cz: number;
  r: number;
  /** speed the shaper had in mind (m/s) */
  design?: number;
}

const G = 9.81;

/** Table and landing length for a jump on a slope of tangent `slope` hit at speed v. */
export function jumpRange(v: number, h: number, len: number, slope: number, p = 1.8): number {
  const up = (p * h) / len - slope;
  const cos2 = 1 / (1 + up * up);
  const a = G / (2 * v * v * cos2);
  const b = up + slope;
  // a x^2 - b x - h = 0
  return (b + Math.sqrt(b * b + 4 * a * h)) / (2 * a);
}

export function bounds(f: Omit<Feature, 'cx' | 'cz' | 'r'>): Feature {
  let u0 = 0;
  let u1 = 0;
  let hw = f.width / 2 + 3;
  switch (f.kind) {
    case 'kicker':
    case 'hip':
      u0 = -f.len;
      u1 = f.table + f.land + runout(f);
      hw += 3;
      break;
    case 'pipe':
      u0 = 0;
      u1 = f.len;
      hw = f.width / 2 + 18;
      break;
    case 'drop':
      u0 = -f.len;
      u1 = 4;
      hw = f.width / 2 + 8;
      break;
    case 'pillow':
      u0 = -f.len * 2.3;
      u1 = f.len;
      break;
    case 'roller':
      u0 = -f.len;
      u1 = f.len;
      hw += 4;
      break;
    case 'sidehit':
      u0 = -f.len;
      u1 = 2;
      break;
    case 'quarter':
      u0 = -f.len;
      u1 = 5;
      break;
  }
  const mu = (u0 + u1) / 2;
  return { ...f, cx: f.x + f.fx * mu, cz: f.z + f.fz * mu, r: Math.hypot((u1 - u0) / 2 + 1, hw) };
}

/** Height offset of one feature at a world position. */
export function featureHeight(f: Feature, x: number, z: number): number {
  const dx = x - f.x;
  const dz = z - f.z;
  const u = dx * f.fx + dz * f.fz;
  const v = -dx * f.fz + dz * f.fx;
  const av = Math.abs(v);
  switch (f.kind) {
    case 'kicker':
    case 'hip': {
      const out = runout(f);
      if (u < -f.len || u > f.table + f.land + out) return 0;
      const hw = f.width / 2;
      if (u <= 0) {
        const m = 1 - smooth(hw, hw + 1.6, av);
        if (m <= 0) return 0;
        const t = (u + f.len) / f.len;
        return f.h * Math.pow(t, 1.8) * m;
      }
      // a flat deck, a round knuckle, then a landing dug steeper than the hill
      const deck = f.h * 0.82, dig = digOf(f);
      const m = 1 - smooth(hw + 1.5, hw + 5, av);
      if (m <= 0) return 0;
      if (u < 0.8) {
        const t = u / 0.8;
        const ml = 1 - smooth(hw, hw + 1.6, av);
        return f.h * ml + (deck * m - f.h * ml) * t * t * (3 - 2 * t);
      }
      if (u < f.table) return deck * m;
      const t = (u - f.table) / f.land;
      if (t < 1) {
        const q = t < 0.12 ? (t * t) / 0.24 : t - 0.06;
        return (deck - ((deck + dig) * q) / 0.94) * m;
      }
      // then a long run-out, so nobody is launched off the end of their own landing
      return -dig * (1 - smooth(0, 1, (u - f.table - f.land) / out)) * m;
    }
    case 'pipe': {
      if (u < -2 || u > f.len + 2) return 0;
      const env = smooth(-2, 12, u) * (1 - smooth(f.len - 12, f.len + 2, u));
      if (env <= 0) return 0;
      const R = f.h / 0.8;
      const hw = f.width / 2;
      const flat = hw - R * 0.98;
      const cut = f.h * 0.42;
      let h: number;
      if (av < flat) h = -cut;
      else if (av < hw) {
        const t = av - flat;
        h = -cut + R - Math.sqrt(Math.max(0, R * R - t * t));
      } else {
        const deck = f.h - cut;
        h = deck * (1 - smooth(hw + 4.5, hw + 17, av));
      }
      return Math.min(h, f.h - cut) * env;
    }
    case 'drop': {
      if (u < -f.len || u > 3) return 0;
      const hw = f.width / 2;
      const wob = Math.sin(v * 0.9 + f.x) * 0.35 + Math.sin(v * 0.37 + f.z) * 0.6;
      const uu = u + wob;
      const m = 1 - smooth(hw * 0.7, hw + 6, av);
      if (m <= 0) return 0;
      const H = f.h * m;
      if (uu <= 0) return H * smooth(-f.len, -0.5, uu);
      return H * (1 - smooth(0, 0.9, uu));
    }
    case 'pillow': {
      // flush with the hill behind, round and steep in front
      const L = u < 0 ? f.len * 2.3 : f.len;
      const q = (u * u) / (L * L) + (v * v) / ((f.width * f.width) / 4);
      if (q >= 1) return 0;
      const k = 1 - q;
      return f.h * (u < 0 ? smooth(0, 1, k) : Math.min(1, Math.sqrt(k) * 1.1) * smooth(0, 0.18, k));
    }
    case 'roller': {
      if (u < -f.len || u > f.len) return 0;
      const m = 1 - smooth(f.width / 2, f.width / 2 + 5, av);
      const c = Math.cos((u / f.len) * Math.PI * 0.5);
      return f.h * c * c * m;
    }
    case 'sidehit': {
      if (u < -f.len || u > 1.4) return 0;
      const m = 1 - smooth(f.width * 0.32, f.width / 2 + 1, av);
      if (m <= 0) return 0;
      if (u <= 0) return f.h * Math.pow((u + f.len) / f.len, 1.7) * m;
      return f.h * m * (1 - smooth(0, 1.4, u));
    }
    case 'quarter': {
      if (u < -f.len || u > 5) return 0;
      const m = 1 - smooth(f.width / 2, f.width / 2 + 2, av);
      if (m <= 0) return 0;
      if (u <= 0) {
        const t = u + f.len;
        return Math.min(f.h, (t * t) / (2 * f.len * 0.72)) * m;
      }
      return f.h * m * (1 - smooth(2, 5, u));
    }
  }
}

export type RailKind = 'rail' | 'box' | 'log' | 'rainbow' | 'kink' | 'wall';
export interface Rail {
  id: string;
  kind: RailKind;
  name: string;
  /** polyline of the sliding line */
  pts: [number, number, number][];
  len: number;
  width: number;
}
