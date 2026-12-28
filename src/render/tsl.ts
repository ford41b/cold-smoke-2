// Loosely typed TSL access. The node graph types in @types/three fight with
// composition-heavy shader code, so shaders import from here.
import * as TSL from 'three/tsl';
import * as THREE_ from 'three/webgpu';
/* eslint-disable @typescript-eslint/no-explicit-any */
export const T: any = TSL;
export const THREE = THREE_;
export type Node = any;

/** Alpha-tested fragment. NodeMaterial.maskNode is ignored when fragmentNode is set. */
export const cut = (keep: Node, col: () => Node): Node =>
  T.Fn(() => {
    keep.not().discard();
    return col();
  })();
