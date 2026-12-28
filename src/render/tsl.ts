// Loosely typed TSL access. The node graph types in @types/three fight with
// composition-heavy shader code, so shaders import from here.
import * as TSL from 'three/tsl';
import * as THREE_ from 'three/webgpu';
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Node = any;
export const THREE = THREE_;

const S: any = TSL;
/** Works in both directions; the built-in is undefined when the edges are reversed. */
const smoothstep = (a: Node, b: Node, x: Node): Node => {
  const num = typeof a === 'number' && typeof b === 'number';
  const t = S.clamp(num ? S.float(x).sub(a).mul(1 / (b - a)) : S.float(x).sub(a).div(S.float(b).sub(a)), 0, 1).toVar();
  return t.mul(t).mul(S.float(3).sub(t.mul(2)));
};
export const T: any = new Proxy(S, { get: (o, k) => (k === 'smoothstep' ? smoothstep : o[k]) });

/** Alpha-tested fragment. NodeMaterial.maskNode is ignored when fragmentNode is set. */
export const cut = (keep: Node, col: () => Node): Node =>
  T.Fn(() => {
    keep.not().discard();
    return col();
  })();
