// Touch feedback. Android gets textures through navigator.vibrate; iOS Safari
// has no vibration API, so only discrete ticks are attempted there.
import type { RiderSim } from '../sim/rider.ts';
import { clamp, clamp01, smooth } from '../core/math.ts';

export class Haptics {
  on = true;
  private next = 0;
  private hold = 0;
  private sw: HTMLLabelElement | null = null;
  readonly supported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  private buzz(p: number | number[]) {
    try { navigator.vibrate(p); } catch { /* blocked until the first gesture */ }
  }
  private tickIOS() {
    if (!this.sw) {
      const l = document.createElement('label'), i = document.createElement('input');
      i.type = 'checkbox'; i.setAttribute('switch', ''); i.tabIndex = -1;
      l.ariaHidden = 'true'; l.style.cssText = 'position:fixed;left:-99px;top:0;opacity:0;pointer-events:none';
      l.append(i); document.body.append(l);
      this.sw = l;
    }
    this.sw.click();
  }
  impact(k: number) {
    if (!this.on) return;
    if (this.supported) { this.buzz(k > 0.75 ? [Math.round(40 + k * 45), 30, 24] : Math.round(12 + k * 60)); this.hold = 0.16; }
    else if (k > 0.2) this.tickIOS();
  }
  tick() {
    if (!this.on) return;
    if (this.supported) this.buzz(8); else this.tickIOS();
  }
  bail() {
    if (!this.on) return;
    if (this.supported) { this.buzz([70, 40, 45, 60, 30, 90, 20]); this.hold = 0.6; } else this.tickIOS();
  }
  /** Surface texture as short pulse trains, re-issued a few times a second. */
  update(dt: number, m: RiderSim) {
    if (!this.on || !this.supported) return;
    this.hold -= dt;
    this.next -= dt;
    if (this.next > 0 || this.hold > 0) return;
    const v = m.speed, s = m.surf;
    if (m.mode === 'rail') { this.buzz([9, 11, 9, 11, 9, 11, 9, 11]); this.next = 0.15; return; }
    if (m.mode !== 'snow' || v < 2.5) { this.next = 0.08; return; }
    const w = clamp01(m.skid + m.braking * 0.6 + m.carve * 0.5) * smooth(2, 14, v);
    if (s.ice > 0.5) { const p = Math.round(4 + w * 9); this.buzz([p, 13, p, 13, p, 13, p]); this.next = 0.12; }
    else if (s.powder > 0.14) { if (w > 0.35) this.buzz(Math.round(4 + w * 8)); this.next = 0.24; }
    else if (s.slush > 0.4) { this.buzz([Math.round(14 + w * 16), 46]); this.next = 0.15; }
    else if (s.kind === 'crud' || s.kind === 'mogul') { this.buzz(Math.round(clamp(6 + Math.random() * 22 * smooth(3, 14, v), 5, 30))); this.next = 0.07 + Math.random() * 0.1; }
    else { if (w > 0.22) this.buzz([Math.round(3 + w * 8), 34, Math.round(3 + w * 8)]); this.next = 0.11; }
  }
}
