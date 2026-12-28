import { QUALITY } from './render/engine.ts';
import { Game } from './game/game.ts';

const q = new URLSearchParams(location.search);
const canvas = document.getElementById('view') as HTMLCanvasElement;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const ui = { touch: $('touch'), hud: $('hud'), menu: $('menu') };
if (q.has('lab')) import('./dev/lab.ts').then((m) => m.lab(canvas, q));
else {
  const g = new Game(canvas, ui);
  (window as any).game = g;
  if (q.has('manual')) g.manual = true;
  await g.boot(QUALITY[(q.get('q') || 'high') as 'high'], q.has('gl'), () => {});
  await g.settle();
  g.scene = 'ride';
  g.start();
  $('boot').remove();
  (window as any).ready = true;
}
