// Everything that survives closing the app. One JSON document, written with a
// rolling backup so an interrupted write never loses a season.
import { defaultInputSettings, type InputSettings } from '../input/input.ts';
import { DEFAULT_OUTFIT, type Outfit } from '../render/riderMesh.ts';
import type { BoardArt } from '../render/boardArt.ts';
import type { Assist } from '../sim/params.ts';

export interface Settings {
  input: InputSettings;
  assist: Assist;
  quality: 'auto' | 'low' | 'medium' | 'high' | 'ultra';
  fps: 60 | 30;
  master: number; sfx: number; music: number;
  haptics: boolean;
  shake: number;
  text: number;
  colorblind: boolean;
  subtitles: boolean;
  goofy: boolean;
  units: 'metric' | 'imperial';
  hud: boolean;
  /** live frame-rate readout */
  meter: boolean;
  camera: 'chase' | 'filmer' | 'helmet';
}
export interface TrailStat { rides: number; best: number; score: number }
export interface Save {
  v: number;
  seed: number;
  name: string;
  day: number;
  hour: number;
  xp: number;
  cash: number;
  rep: number;
  skills: Record<string, number>;
  /** progress toward each tree, earned only by riding that way */
  craft: { freestyle: number; freeride: number; racing: number };
  spent: { freestyle: number; freeride: number; racing: number };
  gear: { board: string; boots: string; bindings: string; wax: string };
  owned: string[];
  outfit: Outfit;
  outfitId: string;
  art: BoardArt;
  arts: Record<string, BoardArt>;
  lifts: string[];
  trails: Record<string, TrailStat>;
  explored: string;
  found: string[];
  spotted: string[];
  lines: Record<string, number>;
  pins: { x: number; z: number; id?: string }[];
  /** lift top to come back to today */
  at: string;
  daily: { day: number; ids?: number[]; prog: number[]; done: boolean[] };
  events: Record<string, number>;
  sponsors: Record<string, { rep: number; done: string[]; signed: boolean }>;
  rivals: Record<string, { met: number; beat: number; lost: number }>;
  tour: { stop: number; points: Record<string, number>; done: boolean };
  flags: string[];
  best: Record<string, number>;
  stats: Record<string, number>;
  tutorial: boolean;
  seasonsDone: number;
  /** cliff tape torn since the last storm, and the day that was settled */
  tape: { rev: string; torn: number[] };
  tapeDay: string;
  settings: Settings;
}

export const DEFAULT_ART: BoardArt = { seed: 7, style: 0, a: 0x16242b, b: 0xd9622b, c: 0xf0e4cf, brand: 'NINTH CHAIR', stickers: 2 };

export const newSave = (): Save => ({
  v: 1, seed: Math.floor(Math.random() * 1e6), name: 'Local', day: 1, hour: 8.5, xp: 0, cash: 120, rep: 0, skills: {}, craft: { freestyle: 0, freeride: 0, racing: 0 }, spent: { freestyle: 0, freeride: 0, racing: 0 },
  gear: { board: 'rental', boots: 'rental', bindings: 'rental', wax: 'universal' }, owned: ['rental', 'universal', 'fit_house'], outfit: { ...DEFAULT_OUTFIT }, outfitId: 'fit_house', art: { ...DEFAULT_ART }, arts: {},
  lifts: ['carpet', 'hearth_quad', 'tbar'], trails: {}, explored: '', found: [], spotted: [], lines: {}, pins: [], at: '', daily: { day: 0, prog: [0, 0, 0], done: [false, false, false] }, events: {}, sponsors: {}, rivals: {},
  tour: { stop: 0, points: {}, done: false }, flags: ['camBehind'], best: {}, stats: {}, tutorial: false, seasonsDone: 0, tape: { rev: '', torn: [] }, tapeDay: '',
  settings: { input: defaultInputSettings(), assist: 'light', quality: 'auto', fps: 60, master: 0.9, sfx: 0.9, music: 0.6, haptics: true, shake: 1, text: 1, colorblind: false, subtitles: true, goofy: false, units: 'metric', hud: true, meter: false, camera: 'chase' },
});

const KEY = 'coldsmoke.save', BAK = 'coldsmoke.save.bak';

function merge<T>(base: T, over: any): T {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined || typeof over !== typeof base || Array.isArray(over) !== Array.isArray(base) ? base : over;
  const o: any = { ...base };
  if (typeof over !== 'object' || over === null) return o;
  for (const k of Object.keys(over)) o[k] = k in o ? merge(o[k], over[k]) : over[k];
  return o;
}

/** one-time fixes for saves from older versions */
function patch(s: Save): Save {
  // two thumbs landing together used to flip the camera, and the flip was kept
  if (!s.flags.includes('camBehind')) { s.flags.push('camBehind'); s.settings.camera = 'chase'; if (s.settings.input.twoFinger === 'camera') s.settings.input.twoFinger = 'none'; }
  return s;
}

export function loadSave(): { save: Save; fresh: boolean } {
  for (const k of [KEY, BAK]) {
    try {
      const s = localStorage.getItem(k);
      if (!s) continue;
      const d = JSON.parse(s);
      if (d && typeof d.day === 'number' && typeof d.seed === 'number') return { save: patch(merge(newSave(), d)), fresh: false };
    } catch { /* try the backup */ }
  }
  return { save: newSave(), fresh: true };
}
export function writeSave(s: Save): boolean {
  try {
    const cur = localStorage.getItem(KEY);
    if (cur) {
      try { const d = JSON.parse(cur); if (d && typeof d.day === 'number' && typeof d.seed === 'number') localStorage.setItem(BAK, cur); } catch { /* do not overwrite backup with corrupt save */ }
    }
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch { return false; }
}
export function wipeSave() { localStorage.removeItem(KEY); localStorage.removeItem(BAK); }
