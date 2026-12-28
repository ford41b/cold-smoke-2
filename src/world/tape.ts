// Where patrol strings the orange tape. The edges are found by riding off them
// (tools/bake-tape.ts); this just looks them up.
import baked from './tape.json' with { type: 'json' };

/** one unbroken run of tape: a pole every STEP metres along the trail, `o` metres from its middle */
export interface TapeRun { t: string; side: number; s0: number; o: number[] }
export const TAPE_STEP = 5;
export const TAPE = baked as TapeRun[];

/** How far out from the middle the tape stands here, or Infinity where there is none. */
export function tapeOff(trail: string, side: number, s: number, margin = 0): number {
  let off = Infinity;
  for (const r of TAPE) {
    if (r.t !== trail || r.side !== side) continue;
    const a = (s - margin - r.s0) / TAPE_STEP, b = (s + margin - r.s0) / TAPE_STEP, n = r.o.length - 1;
    if (b < 0 || a > n) continue;
    for (let i = Math.max(0, Math.floor(a)); i <= Math.min(n, Math.ceil(b)); i++) off = Math.min(off, r.o[i]);
  }
  return off;
}
