import { loadWorld } from './world/load.ts';
import { Engine, QUALITY } from './render/engine.ts';
import { SnowState } from './world/snow.ts';
const q = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const { world, worker } = await loadWorld(() => {});
const eng = new Engine(canvas, world, worker, QUALITY[(q.get('q') as 'high') || 'high']);
await eng.init(q.get('gl') === '1');
(window as any).cs = { eng, world, snow: new SnowState() };
