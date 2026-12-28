// Fetch + inflate the baked range with progress, then start the world worker.
import { World, type BakedMeta, type WorldBuffers } from './world.ts';
import baked from './baked.json';

const SIZES: Record<string, number> = { height: 1350, back: 332, mapa: 470, mapb: 324, rider: 413 };

async function inflate(url: string, on: (kb: number) => void): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`Could not load ${url} (${r.status})`);
  const counted = r.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(c, ctl) { on(c.byteLength / 1024); ctl.enqueue(c); } }));
  const out = await new Response(counted.pipeThrough(new DecompressionStream('deflate') as unknown as ReadableWritablePair<Uint8Array<ArrayBuffer>, Uint8Array>)).arrayBuffer();
  return new Uint8Array(out);
}

export async function loadWorld(progress: (p: number) => void): Promise<{ world: World; worker: Worker; buffers: WorldBuffers; rider: ArrayBuffer }> {
  const total = Object.values(SIZES).reduce((a, b) => a + b, 0);
  let got = 0;
  const on = (kb: number) => progress(Math.min(1, (got += kb) / total));
  const base = import.meta.env.BASE_URL + 'world/';
  const [height, back, mapA, mapB, rider] = await Promise.all(['height', 'back', 'mapa', 'mapb', 'rider'].map((n) => inflate(`${base}${n}.bin`, on)));
  const buffers = { height, back, mapA, mapB };
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  worker.postMessage({ t: 'init', buffers, meta: baked, normalN: 1536 });
  const world = new World(buffers, baked as unknown as BakedMeta);
  return { world, worker, buffers, rider: rider.buffer as ArrayBuffer };
}
