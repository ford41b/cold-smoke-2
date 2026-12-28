// Whole-mountain playtests: an ordinary rider on every trail, and the clumsy things beginners do.
import { describe, expect, it } from 'vitest';
import { loadWorld } from './helpers.ts';
import { Autopilot } from '../src/sim/autopilot.ts';
import { noInput, type Assist } from '../src/sim/params.ts';
import { DT, RiderSim } from '../src/sim/rider.ts';
import { SnowState } from '../src/world/snow.ts';

const w = loadWorld();
const rider = (id: string, s: number, v: number, assist: Assist = 'light', snow = new SnowState()) => {
  const r = new RiderSim(w, snow), a = w.trail(id).at(s, 0), falls: string[] = [];
  r.assist = assist;
  r.place(a.x, a.z, Math.atan2(a.fx, -a.fz), v);
  r.ev = { onBail: (c: string) => { falls.push(c); } } as any;
  return { r, falls };
};

describe('every trail', () => {
  for (const t of w.trails) it(`${t.def.name} rides top to bottom`, () => {
    const { r, falls } = rider(t.def.id, 8, 5), ap = new Autopilot(w, t), inp = noInput();
    ap.avoid = ap.jump = true;
    ap.vmax = ({ green: 12, blue: 17, black: 18, double: 17, park: 15, track: 16 } as Record<string, number>)[t.def.rating] ?? 15;
    let at = 8, T = 0, down = 0, stalled = 0;
    while (T < 420 && at < t.len - 30) {
      at = w.nearestOn(t, r.pos.x, r.pos.z, 120)?.s ?? at;
      T += DT;
      if (down > 0) { down -= DT; if (down <= 0) { const q = t.at(at + 6, 0); r.place(q.x, q.z, Math.atan2(q.fx, -q.fz), 4); } continue; }
      const k = falls.length;
      Object.assign(inp, ap.update(r, DT));
      r.step(inp, DT);
      if (falls.length > k) down = 2.5;
      if (r.speed < 0.6 && T > 3) stalled += DT;
    }
    expect(at).toBeGreaterThanOrEqual(t.len - 30);
    expect(stalled).toBeLessThan(8);
    expect(falls.length).toBeLessThanOrEqual(t.def.rating === 'green' ? 0 : 3);
  });
});

describe('beginner mistakes', () => {
  it('sliding the thumb across while braking does not throw you', () => {
    for (const a of ['off', 'light', 'full'] as const) for (let k = 0; k < 20; k++) {
      const { r, falls } = rider('woodsmoke', 200 + k * 60, 9 + (k % 7), a), i = noInput(), d = k % 2 ? 1 : -1, hold = 0.5 + ((k * 7) % 10) / 10;
      for (let T = 0; T < 4; T += DT) { i.lean = T < 0.4 ? 0 : T < 0.4 + hold / 2 ? d * 0.6 : T < 2.2 ? -d * 0.55 : 0; i.weight = T > 0.4 && T < 0.4 + hold ? -1 : 0; r.step(i, DT); }
      expect(falls).toEqual([]);
    }
  });
  it('a rider who brakes to a stop stays stopped, even on ice', () => {
    const snow = new SnowState();
    snow.ice = 0.5;
    const { r } = rider('woodsmoke', 500, 8, 'light', snow), i = noInput();
    i.weight = -1;
    for (let T = 0; T < 6; T += DT) r.step(i, DT);
    i.weight = 0;
    for (let T = 0; T < 4; T += DT) r.step(i, DT);
    expect(r.speed).toBeLessThan(0.3);
    i.lean = 0.5;
    for (let T = 0; T < 3; T += DT) r.step(i, DT);
    expect(r.speed).toBeGreaterThan(2);
  });
  it('dropping onto the wrong edge mid-slide can still catch', () => {
    let n = 0;
    for (let k = 0; k < 40; k++) {
      const { r, falls } = rider('woodsmoke', 200 + k * 30, 10 + (k % 6), 'off'), i = noInput(), d = k % 2 ? 1 : -1;
      for (let T = 0; T < 3 && !falls.length; T += DT) { i.lean = T < 0.9 ? d * 0.5 : -d; i.weight = T > 0.2 && T < 0.9 ? -1 : 0; r.step(i, DT); }
      if (falls[0] === 'edge') n++;
    }
    expect(n).toBeGreaterThan(3);
  });
});
