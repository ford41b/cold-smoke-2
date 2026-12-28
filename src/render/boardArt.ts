// Board graphics are drawn, never loaded: top sheet in the upper half of the
// canvas, base in the lower half. Styles are shared by the shop and the editor.
import { mulberry32 } from '../core/noise.ts';

export interface BoardArt { seed: number; style: number; a: number; b: number; c: number; brand: string; text?: string; stickers?: number }
export const ART_STYLES = ['Ridgeline', 'Contour', 'Ember', 'Stripes', 'Moonrise', 'Shards', 'Pines', 'Plain', 'Pro model'] as const;

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export function drawBoard(cv: HTMLCanvasElement, art: BoardArt) {
  const g = cv.getContext('2d')!, W = cv.width, H = cv.height / 2;
  g.save();
  panel(g, W, H, art, false);
  g.translate(0, H);
  panel(g, W, H, art, true);
  g.restore();
}

function panel(g: CanvasRenderingContext2D, W: number, H: number, art: BoardArt, base: boolean) {
  const r = mulberry32(art.seed * 7919 + 13), A = hex(base ? art.b : art.a), B = hex(base ? art.a : art.b), C = hex(art.c);
  g.save();
  g.beginPath(); g.rect(0, 0, W, H); g.clip();
  g.fillStyle = A; g.fillRect(0, 0, W, H);
  if (base) {
    // big die-cut letters across the running base
    g.fillStyle = C;
    g.font = `900 ${H * 0.62}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const t = art.text || art.brand, w = g.measureText(t).width;
    g.translate(W / 2, H * 0.53); g.scale(Math.min(1.5, (W * 0.86) / w), 1);
    g.fillText(t, 0, 0);
    g.restore();
    return;
  }
  switch (art.style % ART_STYLES.length) {
    case 0:
      for (let l = 0; l < 4; l++) {
        g.fillStyle = l === 1 ? B : l === 2 ? C : l === 3 ? B : 'rgba(255,255,255,.12)';
        g.globalAlpha = l === 3 ? 0.75 : 1;
        g.beginPath(); g.moveTo(0, H);
        let y = H * (0.2 + l * 0.2);
        for (let x = 0; x <= W; x += 14) { y += (r() - 0.5) * 26; y = Math.max(H * (0.05 + l * 0.18), Math.min(H * (0.45 + l * 0.18), y)); g.lineTo(x, y); }
        g.lineTo(W, H); g.fill();
      }
      g.globalAlpha = 1;
      break;
    case 1:
      g.lineWidth = 2.5;
      for (let i = 0; i < 26; i++) {
        g.strokeStyle = i % 5 ? B : C;
        g.beginPath();
        for (let x = 0; x <= W; x += 6) { const y = H * (i / 13 - 0.5) + Math.sin(x * 0.011 + i * 0.22 + art.seed) * 30 + Math.sin(x * 0.027 + i * 0.13) * 13; x ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
      break;
    case 2: {
      const q = g.createLinearGradient(0, 0, W, 0);
      q.addColorStop(0, A); q.addColorStop(0.55, B); q.addColorStop(1, C);
      g.fillStyle = q; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 240; i++) { const t = r(); g.fillStyle = r() < 0.5 ? C : A; g.globalAlpha = 0.25 + r() * 0.7; const s = 1 + r() * 5 * (1 - t); g.fillRect(W * (0.25 + t * 0.7), r() * H, s * 2.4, s); }
      g.globalAlpha = 1;
      break;
    }
    case 3:
      for (let i = 0; i < 9; i++) { g.fillStyle = i % 3 === 0 ? C : B; const x = W * (0.12 + i * 0.09); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 24 - i, 0); g.lineTo(x + 74 - i, H); g.lineTo(x + 50, H); g.fill(); }
      break;
    case 4:
      g.fillStyle = B; g.beginPath(); g.arc(W * 0.7, H * 0.5, H * 0.38, 0, 7); g.fill();
      g.fillStyle = A; for (let i = 0; i < 6; i++) g.fillRect(W * 0.55, H * (0.52 + i * 0.065), W * 0.3, 1 + i * 0.9);
      g.fillStyle = C; for (let i = 0; i < 60; i++) g.fillRect(r() * W, r() * H, 1.6, 1.6);
      break;
    case 5:
      for (let i = 0; i < 26; i++) { g.fillStyle = [B, C, 'rgba(255,255,255,.16)', 'rgba(0,0,0,.22)'][i % 4]; const x = r() * W, y = r() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.3) * 150, y + (r() - 0.5) * 90); g.lineTo(x + (r() - 0.3) * 120, y + (r() - 0.5) * 120); g.fill(); }
      break;
    case 6:
      for (let i = 0; i < 34; i++) { const x = (i / 34) * W + r() * 12, h = H * (0.35 + r() * 0.5); g.fillStyle = i % 3 ? B : C; g.beginPath(); g.moveTo(x, H - h); for (let k = 1; k < 6; k++) { g.lineTo(x + k * 3.4 - 1.5, H - h + (h * k) / 5); g.lineTo(x + k * 2, H - h + (h * k) / 5); } g.lineTo(x - 10, H); g.lineTo(x - 17, H); g.fill(); }
      break;
    case 8: {
      const q = g.createLinearGradient(0, 0, W, H);
      q.addColorStop(0, A); q.addColorStop(0.5, B); q.addColorStop(1, A);
      g.fillStyle = q; g.fillRect(0, 0, W, H);
      g.strokeStyle = C; g.lineWidth = 3;
      g.strokeRect(W * 0.04, H * 0.12, W * 0.92, H * 0.76);
      g.fillStyle = C; g.globalAlpha = 0.18;
      for (let i = 0; i < 5; i++) { const x = W * (0.14 + i * 0.18); g.beginPath(); g.moveTo(x, H * 0.12); g.lineTo(x + 36, H * 0.12); g.lineTo(x - 16, H * 0.88); g.lineTo(x - 52, H * 0.88); g.fill(); }
      g.globalAlpha = 1;
      break;
    }
    default:
      g.fillStyle = B; g.fillRect(W * 0.06, H * 0.46, W * 0.88, H * 0.08);
  }
  // brand mark behind the front binding and grain under everything
  g.fillStyle = C; g.font = `800 ${H * 0.19}px "Arial Narrow", "Roboto Condensed", Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(art.brand, W * 0.5, H * 0.5);
  if (art.text) { g.font = `700 ${H * 0.13}px Arial, sans-serif`; g.fillText(art.text, W * 0.5, H * 0.7); }
  for (let i = 0; i < (art.stickers ?? 0); i++) {
    const x = W * (0.12 + r() * 0.76), y = H * (0.28 + r() * 0.44), s = 9 + r() * 7;
    g.save(); g.translate(x, y); g.rotate(r() * 2 - 1);
    g.fillStyle = ['#f4efe2', '#e7b321', '#2f7f86', '#b8402a'][i % 4];
    if (i & 1) { g.beginPath(); g.arc(0, 0, s, 0, 7); g.fill(); } else g.fillRect(-s * 1.5, -s * 0.7, s * 3, s * 1.4);
    g.fillStyle = '#1b1f22'; g.fillRect(-s * 0.8, -1.5, s * 1.6, 3);
    g.restore();
  }
  g.restore();
}
