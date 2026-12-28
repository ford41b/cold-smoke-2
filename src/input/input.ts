// Thumbs first. Left thumb: a stick that appears where you touch; distance is
// edge angle. Right thumb: pull down to load, flick up to pop; in the air
// flicks throw spins and flips, and a held corner is a grab.
import type { RiderInput } from '../sim/params.ts';
import { clamp, clamp01, damp } from '../core/math.ts';

export type Action = 'left' | 'right' | 'nose' | 'tail' | 'crouch' | 'spinL' | 'spinR' | 'flipF' | 'flipB' | 'grab1' | 'grab2' | 'grab3' | 'grab4' | 'camera' | 'pause' | 'use' | 'photo' | 'music';
export const ACTION_NAMES: Record<Action, string> = {
  left: 'Lean left', right: 'Lean right', nose: 'Weight forward', tail: 'Weight back / brake', crouch: 'Load (release to ollie)', spinL: 'Spin left', spinR: 'Spin right', flipF: 'Front flip', flipB: 'Back flip',
  grab1: 'Grab: top left', grab2: 'Grab: bottom left', grab3: 'Grab: top right', grab4: 'Grab: bottom right', camera: 'Switch camera', pause: 'Pause', use: 'Interact', photo: 'Photo mode', music: 'Skip track',
};
export type Binds = Record<Action, string[]>;
export const DEFAULT_KEYS: Binds = {
  left: ['KeyA'], right: ['KeyD'], nose: ['KeyW'], tail: ['KeyS'], crouch: ['Space'], spinL: ['ArrowLeft'], spinR: ['ArrowRight'], flipF: ['ArrowUp'], flipB: ['ArrowDown'],
  grab1: ['KeyU'], grab2: ['KeyJ'], grab3: ['KeyO'], grab4: ['KeyL'], camera: ['KeyC'], pause: ['Escape', 'KeyP'], use: ['Enter', 'KeyE'], photo: ['KeyF'], music: ['KeyM'],
};
/** standard gamepad button index */
export const DEFAULT_PAD: Partial<Record<Action, number>> = { crouch: 0, use: 2, camera: 3, grab1: 4, grab2: 6, grab3: 5, grab4: 7, photo: 8, pause: 9, music: 11 };

export interface InputSettings {
  sens: number;
  swap: boolean;
  tilt: boolean;
  tiltSens: number;
  oneHand: boolean;
  invertFlip: boolean;
  keys: Binds;
  pad: Partial<Record<Action, number>>;
  /** grab id per screen corner: TL, BL, TR, BR */
  corners: [number, number, number, number];
  twoFinger: 'camera' | 'photo' | 'none';
  /** label the grab corners while airborne */
  hints: boolean;
}
export const defaultInputSettings = (): InputSettings => ({ sens: 1, swap: false, tilt: false, tiltSens: 1, oneHand: false, invertFlip: false, keys: structuredClone(DEFAULT_KEYS), pad: { ...DEFAULT_PAD }, corners: [1, 2, 3, 4], twoFinger: 'none', hints: true });

interface Touch { id: number; x0: number; y0: number; x: number; y: number; t0: number; side: 'L' | 'R'; role: 'stick' | 'act' | 'grab'; hx: number; hy: number; ht: number; flicked: number; moved: number; low: number; fresh: boolean }

export class Input {
  s: InputSettings = defaultInputSettings();
  el: HTMLElement;
  touches = new Map<number, Touch>();
  private keys = new Set<string>();
  private padPrev: boolean[] = [];
  private padStick = { x: 0, y: 0, armed: true };
  private queue: { pop?: boolean; fx?: number; fy?: number }[] = [];
  private tiltLean = 0;
  private tiltZero: number | null = null;
  private kLean = 0;
  private kWeight = 0;
  private kCrouch = 0;
  private lastTap = 0;
  private brakeHold = false;
  airborne = false;
  enabled = true;
  usedTouch = false;
  on: (a: Action) => void = () => {};
  /** for HUD hints */
  stick: { x: number; y: number; dx: number; dy: number } | null = null;
  load: { x: number; y: number; v: number } | null = null;

  constructor(el: HTMLElement) {
    this.el = el;
    el.addEventListener('pointerdown', (e) => this.down(e), { passive: false });
    el.addEventListener('pointermove', (e) => this.move(e), { passive: false });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, (e) => this.up(e as PointerEvent, n !== 'pointerup'));
    for (const n of ['touchstart', 'touchmove', 'contextmenu', 'gesturestart']) el.addEventListener(n, (e) => e.preventDefault(), { passive: false });
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); this.touches.clear(); this.lp.clear(); });
    window.addEventListener('deviceorientation', (e) => this.orient(e));
  }

  /** iOS asks for permission from a tap. */
  async askTilt(): Promise<boolean> {
    const D = (window as any).DeviceOrientationEvent;
    if (!D) return false;
    if (typeof D.requestPermission === 'function') { try { return (await D.requestPermission()) === 'granted'; } catch { return false; } }
    return true;
  }
  recentre() { this.tiltZero = null; }
  private orient(e: DeviceOrientationEvent) {
    if (!this.s.tilt || e.beta === null || e.gamma === null) return;
    const R = Math.PI / 180, a = ((screen.orientation?.angle ?? (window as any).orientation ?? 0) as number) * R, b = e.beta * R, c = e.gamma * R;
    // which way is down, measured along the screen's right edge. Raw angles flip when the phone is held upright; gravity does not
    const raw = Math.asin(clamp(Math.cos(b) * Math.sin(c) * Math.cos(a) + Math.sin(b) * Math.sin(a), -1, 1)) / R;
    if (this.tiltZero === null) this.tiltZero = clamp(raw, -12, 12);
    this.tiltLean = clamp(((raw - this.tiltZero) / 24) * this.s.tiltSens, -1, 1);
  }

  get ring() { return this.radius(); }
  private radius() { return clamp(Math.min(innerWidth, innerHeight) * 0.19, 48, 92) / this.s.sens; }

  /** drag to look: lifts, photo mode, menus over the 3D view */
  lookOn = false;
  lookX = 0;
  lookY = 0;
  pinch = 0;
  private lp = new Map<number, { x: number; y: number }>();

  private down(e: PointerEvent) {
    if (this.lookOn) { this.lp.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic */ } }
    if (!this.enabled) return;
    e.preventDefault();
    if (e.pointerType === 'touch') this.usedTouch = true;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    const w = innerWidth, now = performance.now();
    let side: 'L' | 'R' = e.clientX < w * 0.5 ? 'L' : 'R';
    if (this.s.swap) side = side === 'L' ? 'R' : 'L';
    const t: Touch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: now, side, role: 'act', hx: e.clientX, hy: e.clientY, ht: now, flicked: 0, moved: 0, low: e.clientY, fresh: true };
    const stickHeld = [...this.touches.values()].some((q) => q.role === 'stick');
    if (this.s.oneHand) {
      t.role = 'act';
      if (now - this.lastTap < 280) this.brakeHold = true;
      this.lastTap = now;
    } else if (side === 'L' && !stickHeld && !this.airborne) t.role = 'stick';
    else if (side === 'L' && !stickHeld) t.role = 'act';
    this.touches.set(e.pointerId, t);
  }

  private move(e: PointerEvent) {
    const l = this.lp.get(e.pointerId);
    if (l) {
      if (this.lp.size === 2) {
        const o = [...this.lp.entries()].find((q) => q[0] !== e.pointerId)![1];
        this.pinch += Math.hypot(e.clientX - o.x, e.clientY - o.y) - Math.hypot(l.x - o.x, l.y - o.y);
      } else { this.lookX += e.clientX - l.x; this.lookY += e.clientY - l.y; }
      l.x = e.clientX; l.y = e.clientY;
    }
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    e.preventDefault();
    const now = performance.now();
    t.x = e.clientX; t.y = e.clientY;
    t.moved = Math.max(t.moved, Math.hypot(t.x - t.x0, t.y - t.y0));
    t.low = Math.max(t.low, t.y);
    // left touch that started in the air and drags becomes the stick again
    if (t.side === 'L' && t.role === 'act' && !this.s.oneHand && t.moved > 16 && now - t.t0 > 90 && ![...this.touches.values()].some((q) => q.role === 'stick')) { t.role = 'stick'; t.x0 = t.x; t.y0 = t.y; }
    if (t.role !== 'act') return;
    // flick: fast, straight, measured over a short sliding window
    if (now - t.ht > 90) { t.hx = t.x; t.hy = t.y; t.ht = now - 16; }
    const dx = t.x - t.hx, dy = t.y - t.hy, d = Math.hypot(dx, dy), need = clamp(innerHeight * 0.075, 24, 40);
    if (d > need && now - t.flicked > 170) {
      const sp = d / Math.max(8, now - t.ht);
      if (sp > 0.42) {
        t.flicked = now;
        this.flick(dx / d, dy / d);
        t.hx = t.x; t.hy = t.y; t.ht = now;
        t.x0 = t.x; t.y0 = t.y; t.low = t.y;
      }
    }
  }

  private flick(x: number, y: number) {
    if (this.airborne) {
      const fx = Math.abs(x) > 0.42 ? Math.sign(x) : 0, fy = Math.abs(y) > 0.42 ? -Math.sign(y) : 0;
      this.queue.push({ fx, fy: this.s.invertFlip ? -fy : fy });
    } else if (y < -0.6) this.queue.push({ pop: true });
    else if (Math.abs(x) > 0.75) this.queue.push({ fx: Math.sign(x), fy: 0 });
  }

  private up(e: PointerEvent, cancel: boolean) {
    this.lp.delete(e.pointerId);
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    this.touches.delete(e.pointerId);
    const now = performance.now();
    if (this.touches.size === 0) this.brakeHold = false;
    if (cancel) return;
    if (t.moved < 14 && now - t.t0 < 260) {
      const o = [...this.touches.values()].find((q) => q.moved < 14 && Math.abs(q.t0 - t.t0) < 130);
      if (o && this.s.twoFinger !== 'none') { this.touches.delete(o.id); this.on(this.s.twoFinger); return; }
    }
  }

  private key(e: KeyboardEvent, down: boolean) {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (down === this.keys.has(e.code)) return;
    if (down) this.keys.add(e.code); else this.keys.delete(e.code);
    const K = this.s.keys, is = (a: Action) => K[a].includes(e.code);
    if (is('crouch') && this.enabled) { e.preventDefault(); if (!down && !this.airborne) this.queue.push({ pop: true }); }
    if (!down) return;
    for (const a of ['camera', 'pause', 'use', 'photo', 'music'] as const) if (is(a)) this.on(a);
    if (!this.enabled) return;
    if (is('spinL')) this.queue.push({ fx: -1, fy: 0 });
    if (is('spinR')) this.queue.push({ fx: 1, fy: 0 });
    const fl = this.s.invertFlip ? -1 : 1;
    if (is('flipF')) this.queue.push({ fx: 0, fy: fl });
    if (is('flipB')) this.queue.push({ fx: 0, fy: -fl });
    if (e.code.startsWith('Arrow')) e.preventDefault();
  }
  private held(a: Action) { return this.s.keys[a].some((k) => this.keys.has(k)); }
  pad(): Gamepad | null {
    const pads = navigator.getGamepads?.();
    if (!pads) return null;
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }
  padMute = false;
  pollPad() {
    const p = this.pad();
    if (!p) { this.padPrev = []; return; }
    if (this.padMute) { this.padPrev = p.buttons.map((b) => b.pressed); return; }
    const B = this.s.pad;
    for (const a of ['crouch', 'camera', 'pause', 'use', 'photo', 'music'] as const) {
      const b = B[a];
      if (b === undefined) continue;
      const now_ = !!p.buttons[b]?.pressed;
      if (a === 'crouch') { if (this.enabled && !now_ && this.padPrev[b] && !this.airborne) this.queue.push({ pop: true }); }
      else if (now_ && !this.padPrev[b]) this.on(a);
    }
    this.padPrev = p.buttons.map((b) => b.pressed);
  }

  /** Fold every device into one rider input. Returns the grab variant axis. */
  read(out: RiderInput, dt: number, airborne: boolean): number {
    this.airborne = airborne;
    const now = performance.now(), R = this.radius();
    let lean = 0, weight = 0, crouch = 0, grab = 0, alt = 0;
    this.stick = null; this.load = null;
    // keyboard is eased so it can hold a half edge
    const kl = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0), kw = (this.held('nose') ? 1 : 0) - (this.held('tail') ? 1 : 0);
    this.kLean += (kl - this.kLean) * damp(kl ? 5 : 11, dt);
    this.kWeight += (kw - this.kWeight) * damp(9, dt);
    this.kCrouch += ((this.held('crouch') ? 1 : 0) - this.kCrouch) * damp(8, dt);
    lean += this.kLean * 0.95; weight += this.kWeight; crouch = Math.max(crouch, this.kCrouch);
    for (let i = 0; i < 4; i++) if (this.held(('grab' + (i + 1)) as Action)) grab = this.s.corners[i];

    for (const t of this.touches.values()) {
      const dx = t.x - t.x0, dy = t.y - t.y0;
      if (this.s.oneHand) {
        if (airborne) {
          if (t.moved < 16 && now - t.t0 > 130) grab = this.corner(t);
          else if (now - t.flicked > 200) lean += clamp(dx / R, -1, 1);
        } else {
          lean += clamp(dx / R, -1, 1);
          crouch = Math.max(crouch, clamp01((dy - 12) / (R * 0.9)));
          if (this.brakeHold) weight = -1;
          this.stick = { x: t.x0, y: t.y0, dx, dy };
        }
        continue;
      }
      if (t.role === 'stick') {
        lean += clamp(dx / R, -1, 1);
        weight += Math.abs(dy) < R * 0.2 ? 0 : clamp((-dy / R) * 1.05, -1, 1);
        // the anchor trails a thumb that runs past the rim, so reversals are instant
        const d = Math.hypot(dx, dy);
        if (d > R * 1.25) { const k = (d - R * 1.25) / d; t.x0 += dx * k; t.y0 += dy * k; }
        this.stick = { x: t.x0, y: t.y0, dx: t.x - t.x0, dy: t.y - t.y0 };
      } else if (airborne) {
        if ((now - t.t0 > 100 || t.moved < 6) && now - t.flicked > 140 && now - t.t0 > 80) grab = this.corner(t);
      } else {
        const c = clamp01((dy - 6) / (R * 0.85));
        crouch = Math.max(crouch, c);
        this.load = { x: t.x0, y: t.y0, v: c };
      }
    }
    if (this.s.tilt) lean += this.tiltLean;

    const p = this.pad();
    if (p) {
      const dz = (v: number) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
      lean += dz(p.axes[0] ?? 0); weight -= dz(p.axes[1] ?? 0);
      const rx = dz(p.axes[2] ?? 0), ry = dz(p.axes[3] ?? 0), m = Math.hypot(rx, ry);
      const B = this.s.pad, dn = (a: Action) => { const b = B[a]; return b !== undefined && !!p.buttons[b]?.pressed; };
      if (dn('crouch')) crouch = 1;
      if (!airborne) crouch = Math.max(crouch, clamp01(ry));
      if (airborne && m > 0.75 && this.padStick.armed) { this.padStick.armed = false; const fy = Math.abs(ry) > 0.42 ? -Math.sign(ry) : 0; this.queue.push({ fx: Math.abs(rx) > 0.42 ? Math.sign(rx) : 0, fy: this.s.invertFlip ? -fy : fy }); }
      if (!airborne && this.padStick.y > 0.4 && ry < -0.35) this.queue.push({ pop: true });
      if (m < 0.3) this.padStick.armed = true;
      if (Math.abs(ry) > 0.3 || m < 0.2) this.padStick.y = ry;
      for (let i = 0; i < 4; i++) if (dn(('grab' + (i + 1)) as Action)) grab = this.s.corners[i];
    }

    out.lean = clamp(lean, -1, 1);
    out.weight = clamp(weight, -1, 1);
    out.crouch = clamp01(crouch);
    out.grab = airborne ? grab : 0;
    alt = airborne && grab ? out.lean : 0;
    const q = this.queue.shift();
    if (q) { if (q.pop) out.pop = true; if (q.fx) out.flickX = q.fx; if (q.fy) out.flickY = q.fy; }
    return alt;
  }
  private corner(t: Touch): number {
    const L = t.x < innerWidth * 0.5, T = t.y < innerHeight * 0.5;
    return this.s.corners[(L ? 0 : 2) + (T ? 0 : 1)];
  }
  clear() { this.queue.length = 0; this.touches.clear(); this.lp.clear(); this.kLean = this.kWeight = this.kCrouch = 0; this.brakeHold = false; }
}
