// Photo mode: stop time, walk the camera around, grade it, keep it.
import { Vector3 } from 'three/webgpu';
import type { Game } from './game.ts';
import { shareFile } from './replay.ts';
import { clamp } from '../core/math.ts';

/** 4x5 colour matrices, one definition for the live preview and the export */
type Mat = number[];
const I: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const sat = (s: number): Mat => [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0];
const gain = (r: number, g: number, b: number, o = 0, og = o, ob = o): Mat => [r, 0, 0, o, 0, g, 0, og, 0, 0, b, ob];
const mul = (a: Mat, b: Mat): Mat => { const o: Mat = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o.push(a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0)); return o; };
const con = (k: number): Mat => gain(k, k, k, 0.5 - 0.5 * k);
export const FILTERS: { name: string; m: Mat; vig: number; grain: number }[] = [
  { name: 'Clean', m: I, vig: 0, grain: 0 },
  { name: 'Golden hour', m: mul(gain(1.09, 1.0, 0.84, 0.015), sat(1.12)), vig: 0.18, grain: 0.02 },
  { name: 'Cold front', m: mul(gain(0.9, 0.99, 1.1, 0.005), sat(0.82)), vig: 0.22, grain: 0.02 },
  { name: 'Shop video', m: mul(mul(gain(1.05, 1.0, 0.92, 0.05, 0.035, 0.05), con(0.86)), sat(0.78)), vig: 0.3, grain: 0.09 },
  { name: 'Newsprint', m: mul(con(1.24), sat(0)), vig: 0.26, grain: 0.07 },
  { name: 'Slide film', m: mul(con(1.12), sat(1.32)), vig: 0.14, grain: 0.03 },
];

export class Photo {
  g: Game;
  on = false;
  filter = 0;
  yaw = 0;
  pitch = 0.18;
  dist = 5;
  roll = 0;
  fov = 48;
  rider = true;
  private c = new Vector3();
  private back: { scene: Game['scene']; cam: Game['camera']; paused: boolean; lookOn: boolean; enabled: boolean } | null = null;
  private vigEl: HTMLElement | null = null;

  constructor(g: Game) { this.g = g; }

  open() {
    const g = this.g;
    if (this.on) return;
    this.on = true;
    this.back = { scene: g.scene, cam: g.camera, paused: g.paused, lookOn: g.input.lookOn, enabled: g.input.enabled };
    const c = g.eng.camera, t = g.hero.com;
    const d = c.position.clone().sub(t);
    this.dist = clamp(d.length(), 1.4, 30); this.yaw = Math.atan2(d.x, d.z); this.pitch = Math.asin(clamp(d.y / d.length(), -1, 1)); this.roll = 0; this.fov = c.fov; this.filter = 0; this.rider = true;
    this.c.copy(t);
    g.scene = 'photo'; g.paused = true;
    g.input.enabled = false; g.input.lookOn = true; g.input.lookX = g.input.lookY = g.input.pinch = 0;
    g.camera = () => this.cam();
    this.preview();
  }
  close() {
    const g = this.g, b = this.back;
    if (!this.on || !b) return;
    this.on = false;
    g.scene = b.scene; g.camera = b.cam; g.paused = b.paused;
    g.input.lookOn = b.lookOn; g.input.enabled = b.enabled; g.input.clear();
    g.eng.camera.up.set(0, 1, 0);
    g.hero.mesh.group.visible = true;
    g.canvas.style.filter = '';
    this.vigEl?.remove(); this.vigEl = null;
    this.back = null;
  }
  private cam() {
    const g = this.g, i = g.input, C = g.eng.camera, w = g.world;
    this.yaw -= i.lookX * 0.006; this.pitch = clamp(this.pitch + i.lookY * 0.005, -0.5, 1.45); this.dist = clamp(this.dist * Math.exp(-i.pinch * 0.006), 1.1, 60);
    i.lookX = i.lookY = i.pinch = 0;
    const cp = Math.cos(this.pitch);
    C.position.set(this.c.x + Math.sin(this.yaw) * cp * this.dist, this.c.y + Math.sin(this.pitch) * this.dist, this.c.z + Math.cos(this.yaw) * cp * this.dist);
    C.position.y = Math.max(C.position.y, w.heightAt(C.position.x, C.position.z) + 0.28);
    C.up.set(0, 1, 0); C.lookAt(this.c); C.rotateZ(this.roll);
    C.fov = this.fov; C.updateProjectionMatrix();
    g.hero.mesh.group.visible = this.rider;
  }
  /** live preview through one SVG colour matrix */
  preview() {
    const F = FILTERS[this.filter];
    let s = document.getElementById('photo-filter') as unknown as SVGSVGElement | null;
    if (!s) {
      s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.id = 'photo-filter'; s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.style.position = 'absolute';
      s.innerHTML = '<filter id="pf" color-interpolation-filters="sRGB"><feColorMatrix type="matrix"/></filter>';
      document.body.append(s);
    }
    const m = F.m;
    s.querySelector('feColorMatrix')!.setAttribute('values', [m.slice(0, 3).join(' '), 0, m[3], m.slice(4, 7).join(' '), 0, m[7], m.slice(8, 11).join(' '), 0, m[11], '0 0 0 1 0'].join(' '));
    this.g.canvas.style.filter = this.filter ? 'url(#pf)' : '';
    if (F.vig > 0 || F.grain > 0) {
      if (!this.vigEl) {
        const el = document.createElement('div');
        el.style.cssText = 'position:fixed;inset:0;pointer-events:none;';
        const gr = document.createElement('div');
        const noise = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>';
        gr.style.cssText = 'position:absolute;inset:0;mix-blend-mode:overlay;';
        gr.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(noise)}")`;
        el.append(gr);
        this.g.canvas.after(el);
        this.vigEl = el;
      }
      this.vigEl.style.background = `radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(0,0,0,${F.vig.toFixed(2)}) 100%)`;
      (this.vigEl.firstElementChild as HTMLElement).style.opacity = (F.grain * 3).toFixed(2);
    } else if (this.vigEl) {
      this.vigEl.remove(); this.vigEl = null;
    }
  }

  /** Full-size grab with the grade burned in. */
  async shoot(): Promise<Blob | null> {
    const g = this.g, src = g.canvas, cv = document.createElement('canvas'), F = FILTERS[this.filter];
    const dyn = g.eng.dynScale;
    g.eng.dynScale = 1; g.eng.resize();
    g.tick(0);
    cv.width = src.width; cv.height = src.height;
    const x = cv.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(src, 0, 0);
    g.eng.dynScale = dyn; g.eng.resize();
    const W = cv.width, H = cv.height;
    if (this.filter) {
      const im = x.getImageData(0, 0, W, H), d = im.data, m = F.m;
      let k = 17;
      for (let j = 0, i = 0; j < H; j++) for (let q = 0; q < W; q++, i += 4) {
        const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255, u = q / W - 0.5, v = j / H - 0.5, vg = 1 - F.vig * Math.min(1, (u * u + v * v) * 2.1);
        k = (Math.imul(k, 1103515245) + 12345) & 0x7fffffff;
        const n = (k / 0x7fffffff - 0.5) * F.grain;
        d[i] = ((m[0] * r + m[1] * gg + m[2] * b + m[3]) * vg + n) * 255;
        d[i + 1] = ((m[4] * r + m[5] * gg + m[6] * b + m[7]) * vg + n) * 255;
        d[i + 2] = ((m[8] * r + m[9] * gg + m[10] * b + m[11]) * vg + n) * 255;
      }
      x.putImageData(im, 0, 0);
    }
    g.snd.shutter(); g.hap.tick();
    g.stat('photos', 1);
    g.prog.emit('photo', { storm: g.wx.snow > 0.3 });
    return new Promise((r) => cv.toBlob((b) => r(b), 'image/jpeg', 0.93));
  }
  async save() {
    const b = await this.shoot();
    if (!b) return 'cancelled' as const;
    return shareFile(new File([b], `cold-smoke-day-${this.g.save.day}.jpg`, { type: 'image/jpeg' }), 'Cold Smoke');
  }
}
