import { QUALITY, Engine } from './render/engine.ts';
import { loadWorld } from './world/load.ts';
import { SnowState } from './world/snow.ts';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
if (q.has('lab')) import('./dev/lab.ts').then((m) => m.lab(canvas, q));
else {
  const { world, worker } = await loadWorld(() => {});
  const eng = new Engine(canvas, world, worker, QUALITY[(q.get('q') || 'high') as 'high']);
  await eng.init(q.has('gl'));
  (window as any).cs = { eng, world, snow: new SnowState() };
}
