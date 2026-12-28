import { describe, expect, it } from 'vitest';
import { loadWorld } from './helpers.ts';
import { SnowState } from '../src/world/snow.ts';
import { DT, RiderSim } from '../src/sim/rider.ts';
import { Autopilot } from '../src/sim/autopilot.ts';
import { TRAILS } from '../src/world/layout.ts';

const w = loadWorld();
export function rideTrail(id: string, vmax: number, amp: number) {
  const snow = new SnowState();
  const r = new RiderSim(w, snow);
  const t = w.trailById.get(id)!;
  const a = t.at(4);
  r.assist = 'light';
  r.place(a.x, a.z, Math.atan2(a.fx, -a.fz), 3);
  const ap = new Autopilot(w, t);
  ap.vmax = vmax; ap.amp = amp;
  let T = 0, bails = 0, top = 0, stuck = 0, air = 0;
  const causes: string[] = [];
  r.ev.onBail = (c) => { bails++; causes.push(`${c}@${ap.s.toFixed(0)}`); };
  const end = t.len - (t.def.grade ? 14 : 45);
  while (ap.s < end && T < 420) {
    r.step(ap.update(r, DT), DT);
    T += DT;
    top = Math.max(top, r.speed);
    if (r.mode === 'air') air += DT;
    if (r.speed < 0.6) stuck += DT; else stuck = 0;
    if (r.mode === 'bail' || stuck > 6) {
      if (r.mode !== 'bail') causes.push(`stuck@${ap.s.toFixed(0)}`);
      const p = t.at(ap.s + 6);
      ap.s += 6;
      r.place(p.x, p.z, Math.atan2(p.fx, -p.fz), 3);
      stuck = 0;
      if (causes.length > 25) break;
    }
  }
  return { id, T, bails, top, air, causes, avg: t.len / T, done: ap.s >= end };
}
const V: Record<string, number> = { green: 11, blue: 15, black: 16, double: 14, park: 12, track: 14 };
describe('every named run can be ridden top to bottom', () => {
  for (const t of TRAILS)
    it(t.id, () => {
      const r = rideTrail(t.id, V[t.rating], t.grade === false ? 0 : Math.min(8, t.width * 0.2));
      if (process.env.VERBOSE) console.log(t.id.padEnd(14), 'T', r.T.toFixed(0), 'avg', r.avg.toFixed(1), 'top', r.top.toFixed(1), 'air', r.air.toFixed(1), 'bails', r.bails, r.causes.join(' '));
      expect(r.done).toBe(true);
      expect(r.causes.length).toBeLessThanOrEqual(t.snow === 'moguls' ? 4 : t.grade ? 1 : 6);
    });
});
