// Whole-mountain playtests: an ordinary rider on every trail, and the clumsy things beginners do.
import { describe, expect, it } from 'vitest';
import { loadWorld } from './helpers.ts';
import { Autopilot } from '../src/sim/autopilot.ts';
import { noInput, type Assist } from '../src/sim/params.ts';
import { DT, RiderSim } from '../src/sim/rider.ts';
import { wrapPi } from '../src/core/math.ts';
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

describe('getting going', () => {
  it('pushes off from a standstill on the flat, even in deep snow', () => {
    for (const powder of [0, 0.4]) {
      const flat = Object.create(w) as typeof w, snow = new SnowState();
      flat.heightAt = () => 1000;
      flat.normalAt = (_x: number, _z: number, _r: number, n: any) => { n.x = 0; n.y = 1; n.z = 0; return n; };
      const base = snow.surfaceAt.bind(snow);
      snow.surfaceAt = ((a: any, b: number, c: number, o: any) => { base(a, b, c, o); o.powder = powder; return o; }) as any;
      const r = new RiderSim(flat, snow), i = noInput();
      r.place(w.trail('first_light').at(900, 0).x, w.trail('first_light').at(900, 0).z, 0, 0);
      i.weight = 1;
      for (let T = 0; T < 4; T += DT) r.step(i, DT);
      expect(r.speed, `powder ${powder}`).toBeGreaterThan(0.8);
    }
  });
});

describe('steering', () => {
  const spots: [string, number][] = [['first_light', 900], ['woodsmoke', 900], ['wide_open', 500], ['lantern', 700]];
  /** degrees per second of real change of direction over the first second and a bit of a held lean */
  const rate = (id: string, at: number, v: number, lean: number) => {
    const { r } = rider(id, at, v), i = noInput();
    for (let k = 0; k < 40; k++) r.step(i, DT);
    i.lean = lean;
    let last = r.velYaw(), tot = 0, k = 0;
    for (; k < 170 && r.mode === 'snow'; k++) { r.step(i, DT); tot += wrapPi(r.velYaw() - last) * 57.3; last = r.velYaw(); }
    return tot / (k * DT);
  };
  const mid = (v: number, lean: number) => spots.map(([id, at]) => rate(id, at, v, lean)).sort((a, b) => a - b)[2];
  it('answers a light push at speed', () => {
    expect(mid(12, 0.15)).toBeGreaterThan(5);
    expect(mid(12, 0.3)).toBeGreaterThan(17);
    expect(mid(12, 0.5)).toBeGreaterThan(33);
    expect(mid(18, 0.5)).toBeGreaterThan(24);
  });
  it('is not twitchy off centre', () => { expect(mid(12, 0.15)).toBeLessThan(16); expect(mid(7, 0.15)).toBeLessThan(22); });
  it('always turns harder when pushed harder', () => {
    for (const v of [7, 12, 18]) for (const [id, at] of spots) {
      const q = [0.15, 0.3, 0.5, 0.75, 1].map((l) => rate(id, at, v, l));
      for (let k = 1; k < q.length; k++) expect(q[k], `${id} at ${v}: ${q.map((n) => n.toFixed(0))}`).toBeGreaterThan(q[k - 1] * 1.02);
    }
  });
  it('a held turn settles across the hill instead of circling back up it', () => {
    for (const [id, at] of spots) for (const lean of [-0.8, 0.8]) {
      const { r } = rider(id, at, 9), i = noInput();
      i.lean = lean;
      let far = 0;
      for (let T = 0; T < 5; T += DT) { r.step(i, DT); far = Math.max(far, Math.abs(wrapPi(r.yaw - Math.atan2(r.n.x, -r.n.z)))); }
      expect(far, id).toBeGreaterThan(1.2);
      expect(far, id).toBeLessThan(2.4);
    }
  });
  it('legs soak up moguls so the board stays on the snow', () => {
    const t = w.trail('cobblestone'), { r } = rider('cobblestone', 8, 5), ap = new Autopilot(w, t), i = noInput();
    ap.avoid = true; ap.vmax = 12;
    let air = 0, T = 0, at = 8;
    while (at < t.len - 30 && T < 200) {
      at = w.nearestOn(t, r.pos.x, r.pos.z, 120)?.s ?? at;
      Object.assign(i, ap.update(r, DT)); i.pop = false; r.step(i, DT); T += DT;
      if (r.mode === 'bail') { const q = t.at(at + 6, 0); r.place(q.x, q.z, Math.atan2(q.fx, -q.fz), 4); }
      if (r.mode === 'air') air += DT;
    }
    expect(air / T).toBeLessThan(0.12);
  });
});
