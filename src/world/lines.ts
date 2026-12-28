// The gates of the ten Line Hunter lines, and the narrow gaps the locals have
// kept open along them. Trees never stand in those gaps.
import { hash2 } from '../core/noise.ts';

export type Pt = [number, number];
export const LINE_PTS: Record<string, Pt[]> = {
  tinder: [[2098, 3962], [2222, 4066], [2300, 4172], [2322, 4290], [2392, 4400], [2520, 4500]],
  splitrail: [[1994, 3680], [1950, 3800], [1920, 3930], [1950, 4060], [1985, 4190], [1990, 4330]],
  sparrow: [[3372, 3140], [3300, 3290], [3225, 3440], [3180, 3600], [3140, 3760], [3080, 3900]],
  halfmoon: [[1822, 1926], [1890, 1985], [1990, 2080], [2100, 2190], [2230, 2310], [2360, 2430]],
  anviledge: [[3420, 2700], [3300, 2860], [3190, 2985], [3070, 3110], [2960, 3240], [2850, 3390]],
  coldcase: [[3462, 2610], [3492, 2440], [3528, 2230], [3556, 1990], [3584, 1740], [3610, 1480]],
  eastwing: [[4562, 1985], [4538, 2160], [4478, 2390], [4452, 2620], [4462, 2830], [4475, 2990]],
  signal: [[4984, 1700], [4922, 1920], [4800, 2205], [4690, 2530], [4590, 2800], [4500, 3030]],
  nave: [[5022, 1700], [5122, 1930], [5082, 2280], [4990, 2480], [4850, 2690], [4670, 2910]],
  stash: [[5420, 3862], [5250, 3960], [5080, 4038], [4880, 4100], [4640, 4150], [4400, 4160]],
};

/** Catmull-Rom through the gates, a point every couple of metres. */
export function smoothLine(pts: Pt[], step = 24): Pt[] {
  const out: Pt[] = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(n - 1, i + 2)]];
    for (let k = 0; k < step; k++) {
      const u = k / step, c = (q: 0 | 1) => 0.5 * (2 * p[1][q] + (p[2][q] - p[0][q]) * u + (2 * p[0][q] - 5 * p[1][q] + 4 * p[2][q] - p[3][q]) * u * u + (3 * p[1][q] - p[0][q] - 3 * p[2][q] + p[3][q]) * u * u * u);
      out.push([c(0), c(1)]);
    }
  }
  out.push([...pts[n - 1]]);
  return out;
}

/** Tree cells left empty, as i * 65536 + j. */
export function lineGaps(cell: number, wide = 3.1): Set<number> {
  const S = new Set<number>();
  for (const pts of Object.values(LINE_PTS)) {
    const a = pts[0], b = pts[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]), run: Pt[] = [[a[0] - ((b[0] - a[0]) / l) * 26, a[1] - ((b[1] - a[1]) / l) * 26], ...pts];
    const c = smoothLine(run, 60);
    for (const [x, z] of c) {
      const ci = Math.floor(x / cell), cj = Math.floor(z / cell);
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
        const tx = (i + 0.18 + 0.64 * hash2(i + 7919, j)) * cell, tz = (j + 0.18 + 0.64 * hash2(i, j + 7919)) * cell;
        if (Math.hypot(tx - x, tz - z) < wide) S.add(i * 65536 + j);
      }
    }
  }
  return S;
}
