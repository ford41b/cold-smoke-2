import { QUALITY } from './render/engine.ts';
import { Game } from './game/game.ts';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;
if (q.has('lab')) import('./dev/lab.ts').then((m) => m.lab(canvas, q));
else {
  const g = new Game(canvas, ui);
  (window as any).game = g;
  if (q.has('manual')) g.manual = true;
  await g.boot(QUALITY[(q.get('q') || 'high') as 'high'], q.has('gl'), () => {});
  await g.settle();
  g.scene = 'ride';
  g.start();
  (window as any).ready = true;
}
