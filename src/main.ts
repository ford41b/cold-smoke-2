import { QUALITY, type Quality } from './render/engine.ts';
import { Game } from './game/game.ts';
import { Menu } from './ui/menu.ts';
import { paintMap } from './ui/map.ts';
import { applyLook } from './ui/settings.ts';
import { decodeGhost } from './game/ghosts.ts';
import { LINES } from './game/content.ts';

const q = new URLSearchParams(location.search), $ = (id: string) => document.getElementById(id) as HTMLElement;
const canvas = $('view') as HTMLCanvasElement, ui = { touch: $('touch'), hud: $('hud'), menu: $('menu') };

/** First guess at a tier; frame times correct it from there. */
function tier(saved: string): Quality['name'] {
  if (saved !== 'auto' && saved in QUALITY) return saved as Quality['name'];
  let learned: Quality['name'] | null = null;
  try { learned = localStorage.getItem('coldsmoke.tier') as Quality['name'] | null; } catch { /* private mode */ }
  if (learned && learned in QUALITY) return learned;
  const n = navigator as any, cores = n.hardwareConcurrency ?? 4, mem = n.deviceMemory ?? 6, phone = matchMedia('(pointer: coarse)').matches;
  if (mem <= 3 || cores <= 4 && phone && mem <= 4) return 'low';
  return phone && (cores < 8 && !/iPhone|iPad|Mac/.test(n.userAgent) || mem <= 4) ? 'medium' : 'high';
}

/** Browsers drop taps while another finger is down, and here one thumb usually is. Press buttons ourselves. */
function multiTouchTaps(root: HTMLElement) {
  const held = new Map<number, { b: HTMLButtonElement; x: number; y: number }>();
  let lastT = -1e9, lastB: Element | null = null;
  root.addEventListener('pointerdown', (e) => { const b = (e.target as Element).closest('button'); if (b && e.pointerType === 'touch') held.set(e.pointerId, { b, x: e.clientX, y: e.clientY }); }, true);
  root.addEventListener('pointercancel', (e) => held.delete(e.pointerId), true);
  window.addEventListener('pointerup', (e) => {
    const q = held.get(e.pointerId);
    held.delete(e.pointerId);
    if (!q || q.b.disabled || !q.b.isConnected || Math.hypot(e.clientX - q.x, e.clientY - q.y) > 24) return;
    lastT = performance.now(); lastB = q.b;
    q.b.click();
  }, true);
  // the browser's own click for the same tap, if it sends one, may now land on whatever took the button's place
  window.addEventListener('click', (e) => { if (e.isTrusted && performance.now() - lastT < 450 && (e as PointerEvent).pointerType !== 'mouse' && (lastB === e.target || lastB?.contains(e.target as Node) || (e.target as Element).closest?.('button'))) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

/** set once loading has failed, so downloads still running cannot write over the message */
let failed = false;
async function boot() {
  const g = new Game(canvas, ui);
  multiTouchTaps(ui.hud); multiTouchTaps(ui.menu);
  (window as any).game = g;
  if (q.has('manual')) g.manual = true;
  const fill = $('boot-fill'), text = $('boot-text');
  let shown = 0;
  const show = (p: number, what: string) => { if (failed) return; shown = Math.max(shown, p); fill.style.transform = `scaleX(${shown.toFixed(3)})`; if (text.textContent !== what) text.textContent = what; };
  const S = g.save.settings;
  applyLook(S);
  (window as any).applyLook = applyLook;
  const qTier = q.get('q');
  const picked: Quality['name'] = qTier && qTier in QUALITY ? (qTier as Quality['name']) : tier(S.quality);
  await g.boot(QUALITY[picked], q.has('gl'), show);
  const menu = new Menu(g, ui.menu);
  (window as any).menu = menu;
  if (q.has('ride')) { g.scene = 'ride'; }
  else menu.toHub();
  g.tick(0);
  await g.settle(9000, (p) => show(0.75 + p * 0.25, p < 1 ? 'Grooming the snow' : 'Lifts are turning'));
  // the first frame compiles shaders; hide that behind the board
  g.tick(1 / 60);
  await new Promise((r) => requestAnimationFrame(() => r(0)));
  g.start();
  if (!q.has('ride')) menu.open(g.save.hour >= 19 ? 'dayend' : 'hub');
  const b = $('boot');
  b.classList.add('gone');
  setTimeout(() => b.remove(), 500);
  (window as any).ready = true;

  // sound, full screen and landscape need a finger on the glass first
  let kept = false, askedFs = false, askedTilt = false;
  const wake = () => {
    g.snd.start();
    if (!g.music.playing) g.music.play(Math.floor(g.save.day + g.save.seed) % 6);
    if (!kept) { kept = true; navigator.storage?.persist?.().catch(() => {}); } // ask the browser not to clear the save when space runs low
    if (!askedTilt && g.save.settings.input.tilt) { askedTilt = true; g.input.askTilt(); }
    if (!askedFs) {
      askedFs = true;
      const el = document.documentElement as any, phone = matchMedia('(pointer: coarse)').matches, app = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
      if (phone && !app && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(() => (screen.orientation as any)?.lock?.('landscape').catch(() => {})).catch(() => {});
    }
  };
  for (const e of ['pointerup', 'keydown'] as const) window.addEventListener(e, wake, { once: e === 'keydown', capture: true });

  // a chairlift can go minutes without a touch: keep the screen on while riding
  let lock: any = null, asking = false;
  setInterval(async () => {
    const want = !document.hidden && !g.paused && (g.scene === 'ride' || g.scene === 'lift'), wl = (navigator as any).wakeLock;
    if (!wl || asking) return;
    asking = true;
    try { if (want && (!lock || lock.released)) lock = await wl.request('screen'); else if (!want && lock && !lock.released) await lock.release(); } catch { /* low battery or not allowed: the phone decides */ }
    asking = false;
  }, 3000);

  // paint the trail map while nobody is looking
  const step = paintMap(g.world), idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 60)), more = () => { if (!step()) idle(more); };
  idle(more);

  const hash = location.hash.match(/^#r=(.+)$/);
  if (hash) { history.replaceState(null, '', location.pathname + location.search); const d = await decodeGhost(hash[1]); if (d && (g.world.trails.some((t) => t.def.id === d.id) || LINES.some((l) => l.id === d.id))) menu.open('race', d); }
  if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('./sw.js').catch(() => {});
  setInterval(() => { if (!document.hidden && g.scene !== 'boot') g.persist(); }, 20000);
}

if (q.has('lab')) import('./dev/lab.ts').then((m) => m.lab(canvas, q));
else boot().catch((e) => {
  failed = true;
  console.error(e);
  const t = $('boot-text');
  if (t) t.textContent = !(window as any).WebGL2RenderingContext ? 'This browser has no WebGL 2, which the mountain needs. Try an up-to-date Chrome, Safari or Firefox.' : 'Something went wrong opening the mountain. Reload to try again.';
});
