// Finds the edges with no safe landing beyond them and strings tape along each.
// "Deadly" is not a slope angle: real RiderSims are sent over every lip at the
// speeds people ride, and only edges where nearly all of the big falls end in a
// crash are taped. Output: src/world/tape.json. Run: npm run bake:tape
import fs from 'node:fs';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { loadWorld } from '../tests/helpers.ts';
import { RiderSim, DT } from '../src/sim/rider.ts';
import { noInput } from '../src/sim/params.ts';
import { SnowState } from '../src/world/snow.ts';
import { LINE_PTS, smoothLine } from '../src/world/lines.ts';
import { clamp, lerp, smooth } from '../src/core/math.ts';
import type { TrailLine } from '../src/world/world.ts';

/** sampling along the run, pole spacing */
const STEP = 5;
/** a fall this far through the air is the one that matters (the same line Rewind draws) */
const FALL = 6;
/** how far past the groomed edge a lip still belongs to the run */
const REACH = 9;
/** room to keep between the middle of the run and the tape */
const ROOM = 6.6;

const W = loadWorld();
// trees would catch some of the fallers; the question is only what the ground does
const bare = Object.create(W) as typeof W;
bare.treeIn = () => false;

const lines = Object.values(LINE_PTS).map((p) => smoothLine(p));
/** somewhere people are meant to ride: a named line, a built feature or another run */
function ridden(x: number, z: number, own: TrailLine): boolean {
  for (const l of lines) for (const [a, b] of l) if ((a - x) ** 2 + (b - z) ** 2 < 144) return true;
  for (const f of W.features) {
    // rollers go across the whole run, and side hits are built inside the tape (place.ts)
    if (f.kind === 'roller' || f.kind === 'sidehit') continue;
    const u = (x - f.x) * f.fx + (z - f.z) * f.fz, v = Math.abs(-(x - f.x) * f.fz + (z - f.z) * f.fx);
    if (u > -f.len - 25 && u < f.table + f.land + 30 && v < f.width / 2 + 8) return true;
  }
  for (const t of W.trails) if (t !== own) { const h = W.nearestOn(t, x, z, t.def.width / 2 + 4); if (h) return true; }
  return false;
}
const H = (t: TrailLine, s: number, o: number) => { const p = t.at(s, o); return W.baseH(p.x, p.z); };

/** Offset of the lip on one side, or -1. */
function lipAt(t: TrailLine, s: number, sd: number): number {
  const hw = t.def.width / 2;
  for (let o = hw * 0.35; o < hw + REACH; o += 0.5) {
    if (H(t, s, sd * o) - H(t, s, sd * (o + 4)) < 3.6) continue;
    let e = o;
    while (e < o + 80 && H(t, s, sd * e) - H(t, s, sd * (e + 2)) > 1.1) e += 2;
    if (H(t, s, sd * o) - H(t, s, sd * e) >= 9) return o;
  }
  return -1;
}
function deadly(t: TrailLine, s: number, sd: number, lip: number): boolean {
  let fell = 0, hurt = 0;
  for (const v of [11, 13, 15, 17, 19]) for (const ang of [50, 80]) {
    const a = t.at(s, sd * (lip - 3)), r = new RiderSim(bare, new SnowState()), i = noInput();
    let hi = 0, out = false;
    r.place(a.x, a.z, Math.atan2(a.fx, -a.fz) + (sd * ang * Math.PI) / 180, v);
    r.invuln = 0;
    r.ev = { onBail: () => { out = true; } };
    for (let T = 0; T < 6 && !out; T += DT) { r.step(i, DT); if (r.mode === 'air') hi = Math.max(hi, r.heightAbove); else if (hi > FALL) break; }
    if (hi > FALL) { fell++; if (out) hurt++; }
  }
  return fell >= 4 && hurt >= fell * 0.75;
}
/** What people do here, from how steep the last stretch was. */
export function paceAt(t: TrailLine, s: number): number {
  const a = Math.max(0, s - 90), b = Math.min(t.len, s + 20), g = (H(t, a, 0) - H(t, b, 0)) / (b - a);
  return clamp(9 + 27 * (g - 0.12), 9, 20);
}

export interface BakedEdge { t: string; side: number; s: number[]; o: number[] }
function bakeTrail(t: TrailLine): { edges: BakedEdge[]; note: string } {
  const edges: BakedEdge[] = [], hw = t.def.width / 2, n = Math.floor((t.len - 20) / STEP);
  let note = '';
  for (const sd of [-1, 1]) {
    const lip: number[] = [], bad: boolean[] = [];
    for (let k = 0; k <= n; k++) { const s = k * STEP; lip[k] = s < 20 ? -1 : lipAt(t, s, sd); bad[k] = lip[k] > 0 && deadly(t, s, sd, lip[k]); }
    // close short gaps where the lip carries on, then forget scraps
    for (let k = 0; k <= n; k++) if (bad[k]) for (let g = 2; g <= 10; g++) if (bad[k + g] && !bad[k + 1]) { let all = true; for (let q = 1; q < g; q++) all &&= lip[k + q] > 0; if (all) for (let q = 1; q < g; q++) bad[k + q] = true; }
    for (let k = 0; k <= n; ) {
      if (!bad[k]) { k++; continue; }
      let e = k;
      while (bad[e + 1]) e++;
      const a = k;
      k = e + 1;
      if ((e - a) * STEP < 15) continue;
      // start early: a rider drifting out crosses the tape well before the lip
      const i0 = Math.max(4, a - 3), i1 = Math.min(n, e + 1), L = (q: number) => { const c = clamp(q, a, e); return lip[c]; };
      const off: number[] = [];
      for (let q = i0; q <= i1; q++) {
        let near = 1e9;
        for (let d = -2; d <= 2; d++) near = Math.min(near, L(q + d));
        const back = lerp(6.8, 11, smooth(12, 19, paceAt(t, q * STEP)));
        // never beyond the groomed edge, and always leave a run to ride
        // on a narrow ridge the room to ride wins, down to six metres of warning
        off.push(clamp(near - back, Math.max(4.2, Math.min(ROOM, near - 6.2)), hw + 0.5));
      }
      for (let it = 0; it < 3; it++) for (let q = 1; q < off.length - 1; q++) off[q] = Math.min(off[q], (off[q - 1] + 2 * off[q] + off[q + 1]) / 4 + 0.15);
      let run: BakedEdge = { t: t.def.id, side: sd, s: [], o: [] };
      const flush = () => { if (run.s.length >= 4) edges.push(run); run = { t: t.def.id, side: sd, s: [], o: [] }; };
      for (let q = i0; q <= i1; q++) {
        const o = off[q - i0], p = t.at(q * STEP, sd * o), l = t.at(q * STEP, sd * L(q));
        if (ridden(p.x, p.z, t) || ridden(l.x, l.z, t) || ridden((p.x + l.x) / 2, (p.z + l.z) / 2, t)) flush(); else { run.s.push(q * STEP); run.o.push(Math.round(o * 10) / 10); }
      }
      flush();
    }
    const m = edges.filter((e) => e.side === sd).reduce((q, e) => q + (e.s.length - 1) * STEP, 0);
    if (m) note += `${t.def.id} ${sd > 0 ? 'right' : 'left'}: ${m} m in ${edges.filter((e) => e.side === sd).length}  `;
  }
  return { edges, note };
}

if (isMainThread) {
  const ids = [...W.trails].sort((a, b) => b.len - a.len).map((t) => t.def.id);
  const out = new Map<string, BakedEdge[]>(), queue = [...ids], notes: string[] = [];
  await Promise.all(Array.from({ length: Math.min(4, os.cpus().length) }, () => new Promise<void>((ok, no) => {
    const w = new Worker(new URL(import.meta.url), { workerData: 1 });
    const next = () => { const id = queue.shift(); if (id) w.postMessage(id); else { void w.terminate(); ok(); } };
    w.on('message', (m) => { out.set(m.id, m.edges); if (m.note) notes.push(m.note); next(); });
    w.on('error', no);
    next();
  })));
  const all = W.trails.flatMap((t) => out.get(t.def.id) ?? []);
  fs.writeFileSync(new URL('../src/world/tape.json', import.meta.url), JSON.stringify(all.map((e) => ({ t: e.t, side: e.side, s0: e.s[0], o: e.o }))));
  console.log(notes.sort().join('\n'));
  console.log(`${all.length} edges, ${all.reduce((q, e) => q + (e.s.length - 1) * STEP, 0)} m`);
} else {
  parentPort!.on('message', (id: string) => { const r = bakeTrail(W.trail(id)); parentPort!.postMessage({ id, ...r }); });
}
