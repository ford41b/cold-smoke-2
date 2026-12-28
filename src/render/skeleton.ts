// Rest pose and bone list shared by the sculpting tool and the animation rig.
type P3 = [number, number, number];
const rest = {
  pelvis: [0, 0.95, 0] as P3,
  spine: [0, 1.07, 0] as P3,
  chest: [0, 1.24, 0] as P3,
  neck: [0, 1.5, -0.005] as P3,
  head: [0, 1.65, 0.01] as P3,
  // left side; mirror x for the right
  shoulder: [0.185, 1.425, -0.008] as P3,
  elbow: [0.395, 1.215, -0.012] as P3,
  wrist: [0.58, 1.02, 0.005] as P3,
  hand: [0.655, 0.93, 0.015] as P3,
  hip: [0.098, 0.92, 0] as P3,
  knee: [0.18, 0.51, 0.012] as P3,
  ankle: [0.25, 0.105, -0.005] as P3,
};
const m = (p: P3): P3 => [-p[0], p[1], p[2]];
const toe = (p: P3, s: number): P3 => [p[0] + 0.03 * s, 0.05, 0.13];

export const BONES = ['pelvis', 'spine', 'chest', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'] as const;
export const NB = BONES.length;

export const RIG = {
  rest,
  /** bone segments with an approximate flesh radius, for skin weights */
  segs: [
    [[0, 0.88, 0], [0, 0.99, 0], 0.07],
    [[0, 1.05, 0], [0, 1.17, 0], 0.07],
    [[0, 1.25, 0], [0, 1.45, 0], 0.09],
    [[0, 1.58, 0.01], [0, 1.72, 0.01], 0.05],
    [rest.shoulder, rest.elbow, 0.03],
    [rest.elbow, rest.wrist, 0.03],
    [rest.wrist, rest.hand, 0.03],
    [m(rest.shoulder), m(rest.elbow), 0.03],
    [m(rest.elbow), m(rest.wrist), 0.03],
    [m(rest.wrist), m(rest.hand), 0.03],
    [rest.hip, rest.knee, 0.05],
    [rest.knee, rest.ankle, 0.05],
    [[rest.ankle[0], 0.12, 0], toe(rest.ankle, 1), 0.04],
    [m(rest.hip), m(rest.knee), 0.05],
    [m(rest.knee), m(rest.ankle), 0.05],
    [[-rest.ankle[0], 0.12, 0], toe(m(rest.ankle), -1), 0.04],
  ] as [P3, P3, number][],
  thigh: Math.hypot(rest.hip[0] - rest.knee[0], rest.hip[1] - rest.knee[1], rest.hip[2] - rest.knee[2]),
  shin: Math.hypot(rest.knee[0] - rest.ankle[0], rest.knee[1] - rest.ankle[1], rest.knee[2] - rest.ankle[2]),
  uarm: Math.hypot(rest.shoulder[0] - rest.elbow[0], rest.shoulder[1] - rest.elbow[1], rest.shoulder[2] - rest.elbow[2]),
  farm: Math.hypot(rest.elbow[0] - rest.wrist[0], rest.elbow[1] - rest.wrist[1], rest.elbow[2] - rest.wrist[2]),
};
