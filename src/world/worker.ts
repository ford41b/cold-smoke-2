import { World, type BakedMeta, type WorldBuffers } from './world.ts';
import { buildTile, collectTrees, normalMap, sunMap } from './chunk.ts';

let w: World | null = null;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  switch (m.t) {
    case 'init': {
      w = new World(m.buffers as WorldBuffers, m.meta as BakedMeta);
      const n = normalMap(w, m.normalN);
      post({ t: 'normal', n: m.normalN, data: n }, [n.buffer]);
      break;
    }
    case 'tile': {
      const d = buildTile(w!, m.lv, m.i, m.j);
      post({ t: 'tile', key: m.key, lv: m.lv, i: m.i, j: m.j, d }, [d.pos.buffer, d.nrm.buffer, d.mor.buffer]);
      break;
    }
    case 'trees': {
      const d = collectTrees(w!, m.x, m.z, m.near, m.mid, m.far, m.max);
      post({ t: 'trees', d }, [d.near.buffer, d.mid.buffer, d.far.buffer]);
      break;
    }
    case 'sun': {
      const d = sunMap(w!, m.x, m.y, m.z, m.n);
      post({ t: 'sun', n: m.n, data: d }, [d.buffer]);
      break;
    }
  }
};
