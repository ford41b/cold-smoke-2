// Rides every Line Hunter line with the autopilot at several paces and prints
// medal times. node tools/time-lines.ts [lineId]
import { loadWorld } from '../tests/helpers.ts';
import { TrailLine } from '../src/world/world.ts';
import { RiderSim, DT } from '../src/sim/rider.ts';
import { Autopilot } from '../src/sim/autopilot.ts';
import { SnowState } from '../src/world/snow.ts';
import { smoothLine, type Pt } from '../src/world/lines.ts';
import { LINES } from '../src/game/content.ts';
const w = loadWorld(), only = process.argv[2];
for (const l of LINES) {
  if (only && l.id !== only) continue;
  const P = l.pts, a0 = P[0], b0 = P[1], L0 = Math.hypot(b0[0] - a0[0], b0[1] - a0[1]), n = P.length;
  const ext: Pt[] = [[a0[0] - ((b0[0] - a0[0]) / L0) * 24, a0[1] - ((b0[1] - a0[1]) / L0) * 24], ...P, [P[n - 1][0] * 2 - P[n - 2][0], P[n - 1][1] * 2 - P[n - 2][1]]];
  const out = smoothLine(ext).flatMap(([x, z]) => [x, z, w.baseH(x, z)]);
  const t = new TrailLine({ id: l.id, name: l.name, rating: 'black', peak: 'hearth', snow: 'natural', width: 14, grade: false, pts: [] } as any, out);
  const res: string[] = [];
  let best = 1e9;
  for (const v of [11, 14, 17, 21, 25]) {
    const s = new RiderSim(w, new SnowState()), A = new Autopilot(w, t), p = t.at(4), q = t.at(14);
    s.assist = 'light';
    let bails = 0, T = -1, tm = 0, hits: string[] = [];
    s.ev = { onBail: (c) => { bails++; hits.push(`${c}@${s.pos.x.toFixed(0)},${s.pos.z.toFixed(0)}`); } };
    s.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 2);
    A.vmax = v; A.avoid = true;
    const end = P[P.length - 1], pre = P[P.length - 2];
    for (let i = 0; i < 240 / DT; i++) {
      s.step(A.update(s, DT), DT);
      if (T >= 0) tm += DT; else if ((s.pos.x - a0[0]) * (b0[0] - a0[0]) + (s.pos.z - a0[1]) * (b0[1] - a0[1]) > 0) T = 0;
      if (s.mode === 'bail') { tm += 3; s.place(s.pos.x + (Math.random() - 0.5) * 3, s.pos.z, s.velYaw(), 3); s.invuln = 1; }
      if (T >= 0 && (s.pos.x - end[0]) * (end[0] - pre[0]) + (s.pos.z - end[1]) * (end[1] - pre[1]) > 0 && Math.hypot(s.pos.x - end[0], s.pos.z - end[1]) < 60) break;
    }
    res.push(`${v}: ${tm.toFixed(1)}s b${bails}${hits.length ? ' ' + hits.slice(0, 2).join(' ') : ''}`);
    if (bails < 2) best = Math.min(best, tm);
  }
  let drop = w.heightAt(a0[0], a0[1]) - w.heightAt(P[P.length - 1][0], P[P.length - 1][1]);
  console.log(`${l.id.padEnd(10)} drop ${drop.toFixed(0)}m len ${t.len.toFixed(0)}m | ${res.join(' | ')} | best ${best.toFixed(1)}`);
}
