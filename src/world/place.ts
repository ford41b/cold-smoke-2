// Places features and rails along trails. Pure data in, pure data out.
import { TRAILS } from './layout.ts';
import { bounds, jumpRange, type Feature, type Rail, type RailKind } from './features.ts';
import { mulberry32 } from '../core/noise.ts';
import { clamp } from '../core/math.ts';
import type { TrailLine } from './world.ts';
import { tapeOff } from './tape.ts';

export interface PlaceCtx {
  trail(id: string): TrailLine;
  base(x: number, z: number): number;
}

export function placeFeatures(c: PlaceCtx): { features: Feature[]; rails: Rail[] } {
  const F: Feature[] = [];
  const R: Rail[] = [];
  const rnd = mulberry32(20261);

  const jump = (id: string, tr: string, s: number, off: number, h: number, len: number, width: number, design: number, name: string, kind: 'kicker' | 'hip' = 'kicker') => {
    const p = c.trail(tr).at(s, off);
    // slope of the hill under the jump
    const g0 = c.base(p.x - p.fx * len, p.z - p.fz * len);
    const g1 = c.base(p.x + p.fx * 22, p.z + p.fz * 22);
    const slope = (g0 - g1) / (22 + len);
    // deck clears at a relaxed speed; the landing still catches a full-speed pop
    const range = jumpRange(design, h, len, slope);
    const table = Math.max(2.5, range * 0.5);
    const land = Math.max(11, range * 1.75);
    F.push(bounds({ id, kind, x: p.x, z: p.z, fx: p.fx, fz: p.fz, h, len, width, table, land, name, design }));
  };
  const rail = (id: string, tr: string, s: number, off: number, len: number, kind: RailKind, name: string, h0 = 0.45, h1 = 0.45, yaw = 0) => {
    const p = c.trail(tr).at(s, off);
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const fx = p.fx * cs - p.fz * sn, fz = p.fx * sn + p.fz * cs;
    const n = kind === 'rail' || kind === 'box' || kind === 'log' ? 1 : 10;
    const pts: [number, number, number][] = [];
    const ya = c.base(p.x, p.z) + h0;
    const yb = c.base(p.x + fx * len, p.z + fz * len) + h1;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      let y = ya + (yb - ya) * t;
      if (kind === 'rainbow') y += Math.sin(t * Math.PI) * len * 0.14;
      if (kind === 'kink') y += (t > 0.35 && t < 0.65 ? 0.35 : t <= 0.35 ? (0.35 * t) / 0.35 : (0.35 * (1 - t)) / 0.35) * 1.4;
      pts.push([p.x + fx * len * t, y, p.z + fz * len * t]);
    }
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
    R.push({ id, kind, name, pts, len: L, width: kind === 'box' ? 0.62 : kind === 'log' ? 0.44 : 0.16 });
    // little snow ramp up to the lip
    F.push(bounds({ id: id + '_r', kind: 'sidehit', x: p.x - fx * 0.7, z: p.z - fz * 0.7, fx, fz, h: Math.max(0.2, h0 * 0.8), len: 3.4, width: 3, table: 0, land: 0 }));
  };

  // ---- The Foundry: left jump line, right rail garden, then the pipe
  jump('fk1', 'foundry', 78, -13, 1.25, 7.5, 7, 14.5, 'Ember');
  jump('fk2', 'foundry', 168, -13, 1.75, 9, 8, 15.5, 'Bellows');
  jump('fk3', 'foundry', 272, -13, 2.5, 11, 9, 16.5, 'Big Kicker');
  rail('fr1', 'foundry', 70, 12, 8, 'box', 'Butter Box', 0.35, 0.35);
  rail('fr2', 'foundry', 108, 17, 10, 'rail', 'Flat Bar', 0.45, 0.45);
  rail('fr3', 'foundry', 118, 8, 12, 'rainbow', 'Rainbow', 0.35, 0.35);
  rail('fr4', 'foundry', 168, 14, 14, 'rail', 'Down Rail', 0.7, 0.5);
  rail('fr5', 'foundry', 212, 9, 16, 'kink', 'Kink', 0.5, 0.5);
  rail('fr6', 'foundry', 214, 18, 9, 'log', 'Foundry Log', 0.5, 0.5);
  rail('fr7', 'foundry', 262, 14, 18, 'box', 'Long Box', 0.45, 0.45);
  {
    const p = c.trail('foundry').at(362, 13);
    F.push(bounds({ id: 'pipe', kind: 'pipe', x: p.x, z: p.z, fx: p.fx, fz: p.fz, h: 5.2, len: 150, width: 18.5, table: 0, land: 0, name: 'The Crucible' }));
  }
  jump('fk4', 'foundry', 402, -17, 2.8, 12, 9, 17, 'Sledgehammer');
  jump('fk5', 'foundry', 530, -15, 2.1, 10, 9, 16, 'Tongs Kicker');
  rail('fr8', 'foundry', 545, 10, 12, 'rail', 'Exit Rail', 0.5, 0.45);

  // ---- Cub Meadow: first jumps
  jump('ck1', 'cub_meadow', 78, 10, 0.5, 4.4, 5, 8, 'Popcorn One');
  jump('ck2', 'cub_meadow', 130, 10, 0.65, 4.8, 5, 9, 'Popcorn Two');
  rail('cr1', 'cub_meadow', 95, -12, 6, 'box', 'Baby Box', 0.25, 0.25);

  // ---- Rattler boardercross
  const bx = c.trail('rattler');
  for (const [s, h, L] of [[70, 0.8, 4], [78.5, 0.8, 4], [87, 0.8, 4], [330, 0.9, 4.5], [340, 0.9, 4.5], [640, 0.9, 4.2], [649, 0.9, 4.2], [658, 0.9, 4.2], [667, 0.9, 4.2], [905, 0.85, 4.2], [914, 0.85, 4.2], [923, 0.85, 4.2]] as const) {
    const p = bx.at(s, 0);
    F.push(bounds({ id: `bxr${s}`, kind: 'roller', x: p.x, z: p.z, fx: p.fx, fz: p.fz, h, len: L, width: 15, table: 0, land: 0 }));
  }
  jump('bxj1', 'rattler', 205, 0, 1.4, 8.5, 14, 15, 'Fang');
  jump('bxj2', 'rattler', 505, 0, 1.6, 9, 14, 15.5, 'Coil');
  jump('bxj3', 'rattler', 1130, 0, 1.9, 10, 14, 16.5, 'Strike');

  // ---- side hits, rollers and logs scattered on the runs so every lap has something to pop off
  for (const t of TRAILS) {
    if (!['first_light', 'woodsmoke', 'lantern', 'creekbed', 'runout', 'slow_burn', 'blacksmith', 'wide_open', 'long_way_home', 'frostbite', 'gallery'].includes(t.id)) continue;
    const L = c.trail(t.id);
    let s = 130 + rnd() * 60;
    let k = 0;
    while (s < L.len - 150) {
      const side = rnd() < 0.5 ? -1 : 1;
      const hw = t.width / 2;
      const pick = rnd();
      if (pick < 0.5) {
        // beside a cliff the bank is built well inside the tape, never at the brink
        const p = L.at(s, side * Math.min(hw - 3.2, Math.max(0.5, tapeOff(t.id, side, s, 12) - 4.8)));
        // side hits kick slightly back toward the run
        const a = -side * 0.12;
        const fx = p.fx * Math.cos(a) - p.fz * Math.sin(a), fz = p.fx * Math.sin(a) + p.fz * Math.cos(a);
        F.push(bounds({ id: `${t.id}_sh${k}`, kind: 'sidehit', x: p.x, z: p.z, fx, fz, h: 0.8 + rnd() * 0.75, len: 5 + rnd() * 2.5, width: 6, table: 0, land: 0, name: 'Side hit' }));
      } else if (pick < 0.8) {
        const p = L.at(s, (rnd() - 0.5) * hw * 0.7);
        F.push(bounds({ id: `${t.id}_ro${k}`, kind: 'roller', x: p.x, z: p.z, fx: p.fx, fz: p.fz, h: 0.7 + rnd() * 0.6, len: 6 + rnd() * 4, width: clamp(t.width * 0.8, 10, 34), table: 0, land: 0 }));
      } else if (t.id !== 'first_light' && t.id !== 'gallery') {
        rail(`${t.id}_log${k}`, t.id, s, side * Math.min(hw - 5, tapeOff(t.id, side, s, 12) - 3), 7 + rnd() * 4, 'log', 'Trailside log', 0.42, 0.42);
      }
      k++;
      s += 120 + rnd() * 130;
    }
  }

  // ---- backcountry
  const drop = (id: string, tr: string, s: number, off: number, h: number, len: number, width: number, name: string) => {
    const p = c.trail(tr).at(s, off);
    // face the real fall line
    const e = 9;
    let gx = c.base(p.x - e, p.z) - c.base(p.x + e, p.z), gz = c.base(p.x, p.z - e) - c.base(p.x, p.z + e);
    const l = Math.hypot(gx, gz) || 1;
    gx /= l; gz /= l;
    const m = Math.hypot(gx + p.fx, gz + p.fz) || 1;
    F.push(bounds({ id, kind: 'drop', x: p.x, z: p.z, fx: (gx + p.fx) / m, fz: (gz + p.fz) / m, h, len, width, table: 0, land: 0, name }));
  };
  drop('cl1', 'cathedral', 330, 6, 5, 18, 26, 'Nave');
  drop('cl2', 'cathedral', 610, -8, 8, 24, 30, 'Transept');
  drop('cl3', 'cathedral', 850, 5, 6.5, 20, 34, 'Organ Loft');
  drop('cl4', 'cathedral', 1090, -4, 4.5, 16, 28, 'Choir');
  drop('ss1', 'smoke_signal', 420, 16, 4, 15, 22, 'First Puff');
  drop('ss2', 'smoke_signal', 760, -18, 6, 20, 26, 'Smoke Stack');
  drop('ss3', 'smoke_signal', 1080, 8, 3.5, 14, 24, 'Last Ember');
  drop('nc1', 'north_chute', 640, 0, 3.2, 13, 16, 'Chockstone');
  drop('tg1', 'tongs', 300, 0, 3, 12, 14, 'Pinch');
  drop('ec1', 'eclipse', 34, 0, 4, 10, 24, 'Eclipse Cornice');
  drop('co1', 'corona', 420, -16, 3.5, 12, 26, 'Rim Drop');
  drop('st1', 'secret_stash', 420, 5, 4, 14, 24, 'Pantry Drop');
  const pt = c.trail('pillow_talk');
  let row = 0;
  for (let s = 330; s < 860; s += 11 + rnd() * 5) {
    const n = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const off = (i - (n - 1) / 2) * 7.5 + (rnd() - 0.5) * 4 + (row % 2) * 3.4;
      const p = pt.at(s + rnd() * 4, off);
      F.push(bounds({ id: `pw${row}_${i}`, kind: 'pillow', x: p.x, z: p.z, fx: p.fx, fz: p.fz, h: 1.3 + rnd() * 1.7, len: 2.9 + rnd() * 1.6, width: 6 + rnd() * 3.5, table: 0, land: 0 }));
    }
    row++;
  }
  return { features: F, rails: R };
}
