import { describe, expect, it } from 'vitest';
import { loadWorld } from './helpers.ts';
import { RiderSim, DT } from '../src/sim/rider.ts';
import { Autopilot } from '../src/sim/autopilot.ts';
import { noInput } from '../src/sim/params.ts';
import { SnowState } from '../src/world/snow.ts';
import { Resort } from '../src/world/resort.ts';
import { TAPE, TAPE_STEP } from '../src/world/tape.ts';
import { TapeField, SNAP_V } from '../src/sim/tape.ts';
import { LINE_PTS, smoothLine } from '../src/world/lines.ts';
import { TREE_CELL, type Tree } from '../src/world/world.ts';

const W = loadWorld();
const poles = TAPE.flatMap((r) => r.o.map((o, i) => { const t = W.trail(r.t), p = t.at(r.s0 + i * TAPE_STEP, r.side * o); return { r, i, s: r.s0 + i * TAPE_STEP, o, x: p.x, z: p.z, t }; }));
/** ride straight at a panel: speed, and the angle away from the direction of the run */
function send(f: TapeField, run: number, i: number, v: number, deg: number, secs = 1.6, back = 3, steer = 0) {
  const r = TAPE[run], t = W.trail(r.t), a = t.at(r.s0 + i * TAPE_STEP + 2.5, r.side * (Math.min(r.o[i], r.o[i + 1]) - back)), m = new RiderSim(W, new SnowState()), inp = noInput(), seen: string[] = [];
  m.tape = f; m.assist = 'light';
  m.place(a.x, a.z, Math.atan2(a.fx, -a.fz) + (r.side * deg * Math.PI) / 180, v);
  let before = 0, after = 0, pen = 0;
  m.ev = { onTape: (s) => { seen.push(s ? 'snap' : 'touch'); if (s) after = Math.hypot(m.vel.x, m.vel.z); else before ||= Math.hypot(m.vel.x, m.vel.z); } };
  const path: number[] = [];
  for (let T = 0; T < secs; T += DT) { inp.lean = m.tapeHold.p >= 0 ? -r.side * steer : 0; m.step(inp, DT); pen = Math.max(pen, m.tapeHold.p >= 0 ? m.tapeHold.pen : 0); path.push(m.pos.x, m.pos.z, m.mode === 'air' ? m.heightAbove : 0); }
  return { m, seen, before, after, pen, path };
}
const wide = TAPE.findIndex((r) => r.t === 'slow_burn' && r.o.length > 100);

describe('where the tape is', () => {
  it('is strung on real edges and leaves room to ride', () => {
    expect(TAPE.length).toBeGreaterThan(20);
    for (const r of TAPE) { expect(r.o.length, r.t).toBeGreaterThanOrEqual(4); for (const o of r.o) expect(o, r.t).toBeGreaterThanOrEqual(4.2); }
  });
  it('stands at least six metres back from the lip', () => {
    const near: string[] = [], back: number[] = [];
    for (const p of poles) {
      let lip = 99;
      for (let o = p.o; o < p.o + 20; o += 0.5) { const a = p.t.at(p.s, p.r.side * o), b = p.t.at(p.s, p.r.side * (o + 4)); if (W.baseH(a.x, a.z) - W.baseH(b.x, b.z) > 3.6) { lip = o; break; } }
      if (lip < 99) back.push(lip - p.o);
      if (lip - p.o < 6) near.push(`${p.r.t} ${p.s} ${(lip - p.o).toFixed(1)}`);
    }
    back.sort((a, b) => a - b);
    // a kink in the line can pinch a pole or two
    expect(near.length, near.slice(0, 8).join(', ')).toBeLessThan(poles.length * 0.01);
    expect(back[back.length >> 1]).toBeGreaterThan(6.7);
    expect(back[Math.floor(back.length * 0.95)]).toBeLessThan(13);
  });
  it('never crosses a drop, a side hit, a named line or another run', () => {
    const lines = Object.entries(LINE_PTS).map(([id, p]) => [id, smoothLine(p)] as const), bad: string[] = [];
    for (const p of poles) {
      for (const f of W.featuresAt(p.x, p.z)) {
        const u = (p.x - f.x) * f.fx + (p.z - f.z) * f.fz, v = Math.abs((p.z - f.z) * f.fx - (p.x - f.x) * f.fz);
        if (f.kind !== 'roller' && u > -f.len && u < f.table + f.land + 2 && v < f.width / 2) bad.push(`${p.r.t} ${p.s} on ${f.id}`);
      }
      for (const [id, l] of lines) for (const [x, z] of l) if (Math.hypot(x - p.x, z - p.z) < 8) bad.push(`${p.r.t} ${p.s} on line ${id}`);
      for (const t of W.trails) if (t !== p.t && W.nearestOn(t, p.x, p.z, t.def.width / 2)) bad.push(`${p.r.t} ${p.s} across ${t.def.id}`);
    }
    expect(bad).toEqual([]);
  });
  it('keeps out of trees, signs and buildings', () => {
    const R = new Resort(W), T: Tree = { x: 0, y: 0, z: 0, h: 0, r: 0, kind: 0, rot: 0 }, bad: string[] = [];
    for (const p of poles) {
      if (R.hit(p.x, W.heightAt(p.x, p.z), p.z, 0.5)) bad.push(`${p.r.t} ${p.s} in something solid`);
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (W.treeIn(Math.floor(p.x / TREE_CELL) + i, Math.floor(p.z / TREE_CELL) + j, T) && Math.hypot(T.x - p.x, T.z - p.z) < T.r + 0.3) bad.push(`${p.r.t} ${p.s} in a tree`);
    }
    expect(bad).toEqual([]);
  });
});

describe('hitting it', () => {
  it('bends to a brush and holds', () => {
    // 12 m/s across the hill, drifting out at about 2 m/s
    const f = new TapeField(W), r = send(f, wide, 60, 12, 9, 2.4, 0.9, 0.4);
    expect(r.seen).toContain('touch');
    expect(r.seen).not.toContain('snap');
    expect(r.pen).toBeGreaterThan(0.1);
    expect(f.torn.size).toBe(0);
  });
  it('lets go at speed, and takes very little of it', () => {
    for (const v of [8, 14, 22]) {
      const f = new TapeField(W), r = send(f, wide, 60, v, 60);
      expect(r.seen, `${v} m/s`).toContain('snap');
      expect(r.before - r.after, `${v} m/s`).toBeLessThan(0.9);
      expect(f.torn.size).toBe(1);
      expect(r.m.mode).not.toBe('bail');
    }
  });
  it('is not there for a jump that clears it, or once it is torn', () => {
    const f = new TapeField(W), h = { p: -1, side: 1, pen: 0, u: 0 }, p = f.panels[40], x = f.px[p.a] + p.ux * 2, z = f.pz[p.a] + p.uz * 2, v = { x: -p.nx * 9, z: -p.nz * 9 };
    expect(f.touch(h, x, z, 1.4, v, DT)).toBe(null);
    expect(f.touch(h, x, z, 0.4, v, DT)).toBe('touch');
    f.tear(40, 0.4, 1);
    expect(f.touch(h, x, z, 0.4, v, DT)).toBe(null);
    expect(h.p).toBe(-1);
  });
  it('tears the same way every time, and a recording of the run tears it there too', () => {
    const go = () => { const f = new TapeField(W), r = send(f, wide, 60, 14, 60); return { f, r }; }, a = go(), b = go();
    expect(a.f.pack()).toEqual(b.f.pack());
    // what a ghost keeps: five samples a second, to the decimetre
    const P = a.r.path, n = P.length / 3, f = new TapeField(W), q = (v: number) => Math.round(v * 10) / 10;
    const T = f.trace((t, o) => { const k = t * 5, i = Math.floor(k), u = k - i, A = Math.min(n - 1, i * 24) * 3, B = Math.min(n - 1, (i + 1) * 24) * 3; for (const [c, j] of [['x', 0], ['z', 1], ['up', 2]] as const) o[c] = q(P[A + j]) * (1 - u) + q(P[B + j]) * u; }, 1.5);
    expect(T.map((t) => t.id)).toEqual([...a.f.torn.keys()]);
    expect(Math.abs(T[0].u - [...a.f.torn.values()][0].u)).toBeLessThan(0.12);
    expect(f.torn.size).toBe(0);
  });
  it('a recorded brush does not tear it', () => {
    const f = new TapeField(W), r = send(f, wide, 60, 12, 9, 2.4, 0.9, 0.4), P = r.path, n = P.length / 3;
    expect(f.trace((t, o) => { const i = Math.min(n - 1, Math.floor(t * 120)) * 3; o.x = P[i]; o.z = P[i + 1]; o.up = P[i + 2]; }, 2.3)).toEqual([]);
  });
  it('saves and comes back the same', () => {
    const f = new TapeField(W), g = new TapeField(W);
    f.tear(3, 0.274, 1); f.tear(90, 0.6, -1);
    g.unpack(f.pack());
    expect(g.pack()).toEqual(f.pack());
    g.unpack([99999, 50, -4, 20, 5, 0]);
    expect(g.torn.size).toBe(0);
  });
  it('leaves time for a hard speed check', () => {
    // on the tape already, at the pace people ride that stretch, 35 degrees off line, and then everything on the brake
    const H = (t: (typeof W.trails)[0], s: number) => { const p = t.at(s, 0); return W.baseH(p.x, p.z); };
    let ok = 0, n = 0;
    for (const r of TAPE) {
      const t = W.trail(r.t);
      for (let i = 2; i < r.o.length - 2; i += 8) {
        const s = r.s0 + i * TAPE_STEP, a = t.at(s, r.side * r.o[i]), m = new RiderSim(W, new SnowState()), inp = noInput(), s0 = Math.max(0, s - 90), s1 = Math.min(t.len, s + 20);
        const v = Math.min(20, Math.max(9, 9 + 27 * ((H(t, s0) - H(t, s1)) / (s1 - s0) - 0.12)));
        m.assist = 'light';
        m.place(a.x, a.z, Math.atan2(a.fx, -a.fz) + r.side * 0.61, v);
        inp.weight = -1; inp.lean = -r.side;
        let high = 0;
        for (let T = 0; T < 4; T += DT) { m.step(inp, DT); if (m.mode === 'air') high = Math.max(high, m.heightAbove); }
        n++; if (high < 4 && m.mode !== 'bail') ok++;
      }
    }
    expect(n).toBeGreaterThan(150);
    expect(ok / n, `${ok} of ${n}`).toBeGreaterThan(0.98);
  }, 60000);
  it('a race field stays inside it', () => {
    const f = new TapeField(W), out: string[] = [];
    for (const id of new Set(TAPE.map((r) => r.t))) {
      const t = W.trail(id), k = t.def.width >= 28;
      for (const i of [0, 2]) {
        const m = new RiderSim(W, new SnowState()), ap = new Autopilot(W, t), a = t.at(8, 0), n = f.torn.size;
        ap.offset = (i < 1 ? -1.5 : i) * (k ? 4.5 : 2.1); ap.amp = k ? 2.5 + i : 0; ap.wave = 58 + i * 9; ap.phase = i * 2; ap.vmax = 16; ap.avoid = !t.def.grade;
        m.assist = 'full'; m.tape = f;
        m.place(a.x, a.z, Math.atan2(a.fx, -a.fz), 5);
        for (let T = 0; T < 90 && ap.s < t.len - 30; T += DT) { m.step(ap.update(m, DT), DT); if (m.mode === 'bail') { const q = t.at(ap.s + 6, 0); m.place(q.x, q.z, Math.atan2(q.fx, -q.fz), 4); } }
        if (f.torn.size > n) out.push(`${id} ${i}: ${f.torn.size - n}`);
      }
    }
    // flat out in the outside lane of Cobblestone, somebody still runs wide now and then
    expect(out.length, out.join(', ')).toBeLessThan(2);
  }, 60000);
});
