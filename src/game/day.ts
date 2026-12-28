// The resort calendar: seasons, weather, the morning report. Everything is
// seeded from the save so a day can be replayed exactly.
import { mulberry32 } from '../core/noise.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';
import type { Season } from '../world/snow.ts';
import type { Weather } from '../render/sky.ts';

export const SEASON_DAYS = 35;
export const OPEN = 8.5, CLOSE = 16, DARK = 17.4;
/** game hours per real second while riding: a full day is about 37 minutes */
export const CLOCK = 12 / 3600;
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export type WeatherKind = 'bluebird' | 'high cloud' | 'overcast' | 'flurries' | 'storm' | 'fog' | 'wind';
export const DANGER = ['', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme'];

export interface DayInfo {
  day: number;
  season: number;
  /** 1..35 within the season */
  n: number;
  weekday: number;
  week: number;
  phase: Season;
  kind: WeatherKind;
  /** overnight snow, cm */
  newSnow: number;
  /** last three days, cm */
  recent: number;
  base: number;
  windBase: number;
  danger: number;
  powderDay: boolean;
  tempC: number;
  maxEl: number;
  /** runs that need a storm are open */
  stormOpen: boolean;
  headline: string;
}

const roll = (seed: number, day: number) => mulberry32((seed * 2654435761 + day * 40503) >>> 0);

function raw(seed: number, day: number): { kind: WeatherKind; snow: number; wind: number; powder: boolean; phase: Season; n: number } {
  const n = ((day - 1) % SEASON_DAYS) + 1, week = Math.floor((day - 1) / 7), wd = (day - 1) % 7;
  const phase: Season = n <= 6 ? 'early' : n <= 24 ? 'mid' : 'spring';
  const w = roll(seed + 991, week);
  // one powder day a week, on a day you cannot predict; the first week's comes early
  const pd = week === 0 ? 2 + Math.floor(w() * 2) : Math.floor(w() * 7);
  const r = roll(seed, day);
  const powder = wd === pd;
  if (powder) return { kind: r() < 0.5 ? 'bluebird' : 'flurries', snow: phase === 'spring' ? 24 + r() * 14 : 30 + r() * 30, wind: 2 + r() * 4, powder, phase, n };
  const q = r();
  const nextPd = wd === 6 ? Math.floor(roll(seed + 991, week + 1)() * 7) : pd;
  const next = wd === 6 ? nextPd === 0 : wd + 1 === pd;
  let kind: WeatherKind = q < 0.34 ? 'bluebird' : q < 0.5 ? 'high cloud' : q < 0.63 ? 'overcast' : q < 0.77 ? 'flurries' : q < 0.86 ? 'fog' : q < 0.93 ? 'wind' : 'storm';
  if (next) kind = 'storm';
  if (day === 1) kind = 'bluebird';
  const snow = kind === 'storm' ? 8 + r() * 14 : kind === 'flurries' ? 3 + r() * 8 : kind === 'overcast' ? r() * 5 : 0;
  return { kind, snow: phase === 'spring' ? snow * 0.6 : snow, wind: kind === 'wind' ? 15 + r() * 8 : kind === 'storm' ? 9 + r() * 9 : 1.5 + r() * 6, powder, phase, n };
}

export function makeDay(seed: number, day: number): DayInfo {
  const t = raw(seed, day);
  let recent = 0;
  for (let k = 0; k < 3; k++) if (day - k > 0) recent += raw(seed, day - k).snow * [1, 0.7, 0.4][k];
  const n = t.n;
  const base = Math.round(t.phase === 'early' ? 42 + n * 9 : t.phase === 'mid' ? 110 + (n - 6) * 6 : 215 - (n - 24) * 11);
  const warm = t.phase === 'spring' ? 1 : 0;
  const danger = clamp(Math.round(1 + recent / 21 + smooth(8, 18, t.wind) * 1.1 + warm * 0.4), 1, 5);
  const heads: Record<WeatherKind, string[]> = {
    bluebird: ['Not a cloud. Wax for speed.', 'Clear, cold, quiet. Get up there.', 'Blue from first chair to last.'],
    'high cloud': ['Thin cloud, good light.', 'Soft sun all day.'],
    overcast: ['Flat light up high. Follow the trees.', 'Grey lid on the range. Snow is good under it.'],
    flurries: ['Light snow on and off.', 'It is snowing. Nobody is complaining.'],
    storm: ['Storm on the hill. Tree runs are the call.', 'Snowing sideways. Bring a second glove.'],
    fog: ['Fog on the upper mountain. Bumps will hide.', 'Can’t see the chair in front. Ride low.'],
    wind: ['Wind holds likely up top.', 'Gusty on the ridges. Upper lifts may stop.'],
  };
  const hr = roll(seed + 7, day);
  const headline = t.powder ? ['Powder day. Tell nobody. Tell everybody.', 'It went off overnight. First tracks are yours.', 'Knee deep at the stake and still cold.'][Math.floor(hr() * 3)] : heads[t.kind][Math.floor(hr() * heads[t.kind].length)];
  return {
    day, season: Math.floor((day - 1) / SEASON_DAYS) + 1, n, weekday: (day - 1) % 7, week: Math.floor((day - 1) / 7), phase: t.phase, kind: t.kind,
    newSnow: Math.round(t.snow), recent: Math.round(recent), base: Math.max(35, base), windBase: t.wind, danger, powderDay: t.powder,
    tempC: Math.round(t.phase === 'spring' ? 3 + hr() * 7 : t.phase === 'early' ? -6 + hr() * 5 : -14 + hr() * 9), maxEl: t.phase === 'spring' ? 46 : t.phase === 'early' ? 26 : 32,
    stormOpen: recent >= 22, headline,
  };
}

/** Weather at an hour of that day. */
export function weatherAt(d: DayInfo, seed: number, hour: number): Weather {
  const r = roll(seed + 31, d.day), p1 = r() * 6.28, p2 = r() * 6.28, dir = r() * 6.28;
  const wob = (f: number, p: number) => 0.5 + 0.5 * Math.sin(hour * f + p);
  let cloud = 0.12, snow = 0, fog = 0, mist = 0, wind = d.windBase * (0.7 + 0.6 * wob(1.1, p2));
  switch (d.kind) {
    case 'bluebird': cloud = 0.06 + 0.12 * wob(0.6, p1); mist = 0.5 * smooth(10.5, 8, hour); break;
    case 'high cloud': cloud = 0.3 + 0.22 * wob(0.8, p1); break;
    case 'overcast': cloud = 0.78 + 0.18 * wob(0.7, p1); fog = 0.01 + 0.02 * wob(0.9, p2); break;
    case 'flurries': cloud = 0.6 + 0.3 * wob(1.4, p1); snow = 0.42 * smooth(0.35, 0.85, wob(1.4, p1)); fog = 0.06 * snow; break;
    case 'storm': cloud = 0.97; snow = 0.6 + 0.4 * wob(1.2, p1); fog = 0.1 + 0.12 * wob(1.7, p2); break;
    case 'fog': cloud = 0.9; fog = 0.2 + 0.3 * wob(1.0, p1); mist = 0.6; break;
    case 'wind': cloud = 0.28 + 0.2 * wob(1, p1); break;
  }
  if (d.powderDay) { mist = 0.35 * smooth(10, 8, hour); if (d.kind === 'flurries') snow *= 0.7; }
  return { cloud: clamp01(cloud), snow: clamp01(snow), wind, windDir: dir + Math.sin(hour * 0.5) * 0.5, fog, mist };
}

export const clockText = (h: number) => {
  const m = Math.floor((h % 1) * 60), H = Math.floor(h);
  return `${((H + 11) % 12) + 1}:${String(m).padStart(2, '0')}${H < 12 ? ' am' : ' pm'}`;
};
void lerp;
