import fs from 'node:fs';
import zlib from 'node:zlib';
import { World } from '../src/world/world.ts';
import baked from '../src/world/baked.json' with { type: 'json' };
let w: World | null = null;
export function loadWorld(): World {
  if (w) return w;
  const r = (n: string) => new Uint8Array(zlib.inflateSync(fs.readFileSync(`public/world/${n}.bin`)));
  w = new World({ height: r('height'), back: r('back'), mapA: r('mapa'), mapB: r('mapb') }, baked as never);
  return w;
}
