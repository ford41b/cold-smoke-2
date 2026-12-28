// What you see while riding. Everything lives on small painted plates because
// the background is snow; nothing sits where the thumbs work.
import { Vector3 } from 'three/webgpu';
import { btn, distFmt, div, fmt, h, icon, mark, mmss, svg } from './dom.ts';
import type { Judged } from '../game/tricks.ts';
import { grabName } from '../game/tricks.ts';
import type { Game } from '../game/game.ts';
import { clockText } from '../game/day.ts';
import type { TrailHit } from '../world/world.ts';
import { clamp, clamp01, smooth } from '../core/math.ts';

export class Hud {
  g: Game;
  el: HTMLElement;
  private trail = div('trail board');
  private tName = h('b');
  private tSub = h('small');
  private tMark = h('span');
  private pts = h('span', { class: 'pts num' }, '0');
  private mult = h('b', null, 'x1');
  private combo = h('span');
  private segs = [0, 1, 2, 3].map(() => h('i'));
  private flowEl = div('flow', this.segs);
  private score = div('score board', this.pts, div('fl', this.combo, this.mult), this.flowEl);
  private tc = div('tc');
  private air = div('air board');
  private notes = div('notes');
  private trick: HTMLElement | null = null;
  private trickT = 0;
  private spd = h('span', { class: 'spd num' }, '0');
  private unit = h('small', null, 'km/h');
  private clock = h('span', { class: 'num' });
  private legs = h('i');
  private legsBox = div('legs', this.legs);
  private useBtn: HTMLButtonElement;
  private bc: HTMLElement;
  private toasts = div('toasts');
  private sub = div('sub');
  private subT = 0;
  private stick = div('stick', h('i'));
  private loadb = div('loadbar', h('i'));
  private corners = div('corners', h('span'), h('span'), h('span'), h('span'));
  private flashEl = div('flash');
  private shown = 0;
  private useOn: (() => void) | null = null;
  private last = '';
  private trailT = 0;
  hit: TrailHit | null = null;
  extra = div('extra');
  pauseBtn: HTMLButtonElement;

  constructor(g: Game, el: HTMLElement) {
    this.g = g;
    this.el = el;
    this.trail.append(this.tMark, div('', this.tName, this.tSub));
    this.pauseBtn = btn(icon('pause'), () => g.action('pause'), 'pausebtn board', { 'aria-label': 'Pause' });
    this.useBtn = btn('', () => this.useOn?.(), 'btn go use');
    this.useBtn.hidden = true;
    const dials = div('dials board', h('span', null, this.spd, this.unit), this.legsBox, this.clock);
    this.bc = div('bc', this.useBtn, dials);
    this.air.hidden = true;
    this.sub.hidden = this.stick.hidden = this.loadb.hidden = true;
    this.raceEl.hidden = this.ptr.hidden = true;
    this.tc.append(this.raceEl, this.air, this.notes);
    this.tc.append(this.sub);
    el.append(div('tl', this.pauseBtn, this.trail), div('tr', this.score, this.extra), this.tc, this.toasts, this.bc, this.corners, this.stick, this.loadb, this.ptr, this.bigEl, this.flashEl);
    this.legsBox.setAttribute('aria-label', 'Leg strength');
    g.judge.onTrick = (t) => this.showTrick(t);
    g.judge.onNote = (s, p) => this.note(s, p);
    this.corners.classList.toggle('on', false);
  }

  /** Large contextual button above the dials. */
  use(label: string | null, on?: () => void, ic = 'lift') {
    const key = label ?? '';
    if (key === this.last) { this.useOn = on ?? null; return; }
    this.last = key;
    this.useBtn.hidden = !label;
    this.useOn = on ?? null;
    if (label) this.useBtn.replaceChildren(icon(ic), label);
  }
  private spool: HTMLElement | null = null;
  /** the tape is running backwards */
  rewinding(on: boolean) {
    this.spool?.remove();
    this.spool = on ? div('spool board', icon('rewind'), 'Rewinding') : null;
    if (this.spool) { this.spool.setAttribute('role', 'status'); this.el.parentElement!.append(this.spool); }
  }
  pressUse(): boolean { if (!this.useOn || this.useBtn.hidden) return false; this.useOn(); return true; }

  private showTrick(t: Judged) {
    this.trick?.remove();
    const cell = (n: string, v: number) => h('li', null, h('b', null, v.toFixed(1)), n);
    const good = t.grade === 'perfect' ? 'Perfect landing' : t.grade === 'sketchy' ? 'Sketchy' : t.tags[0] ?? '';
    this.trick = div('trick board in', h('div', { class: 'nm' }, t.name), h('div', { class: 'pt' }, `+${fmt(t.points)} `, h('span', null, `x${t.mult.toFixed(1)}${good ? `  ${good}` : ''}`)),
      t.kind === 'butter' ? null : h('ul', null, cell('Amplitude', t.amplitude), cell('Difficulty', t.difficulty), cell('Execution', t.execution), cell('Style', t.style), cell('Variety', t.variety)));
    this.tc.insertBefore(this.trick, this.air);
    this.trickT = 2.1;
  }
  note(text: string, pts = 0) {
    const n = div('note', text, pts ? h('b', null, `+${fmt(pts)}`) : null);
    this.notes.append(n);
    while (this.notes.children.length > 2) this.notes.firstChild!.remove();
    setTimeout(() => n.remove(), 1700);
  }
  toast(title: string, body = '', kind = '') {
    const t = div(`toast board ${kind}`, h('b', null, title), body ? h('p', null, body) : null);
    this.toasts.append(t);
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    setTimeout(() => t.remove(), 2600 + body.length * 38);
  }
  say(who: string, text: string, sec = 0) {
    if (!this.g.save.settings.subtitles && who && !this.g.tut.on) return;
    this.sub.hidden = false;
    if (who) this.sub.replaceChildren(h('b', null, who), ' ', text);
    else this.sub.replaceChildren(text);
    this.subT = sec || 1.6 + text.length * 0.055;
  }
  hush() { this.subT = 0; this.sub.hidden = true; }
  flash(a = 0.8) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.flashEl.animate([{ opacity: a }, { opacity: 0 }], { duration: 260 });
  }
  time(t: number) { return mmss(Math.max(0, t)); }
  // ---- races: a clock, a place, a gap, and an arrow to the next gate
  private raceB = h('b', { class: 'num' });
  private raceS = h('span');
  private raceG = h('i');
  private raceEl = div('race board', this.raceB, div('', this.raceS, this.raceG));
  race(r: { big: string; sub: string; gap: string | null } | null) {
    this.raceEl.hidden = !r;
    if (!r) return;
    set(this.raceB, r.big); set(this.raceS, r.sub); set(this.raceG, r.gap ?? '');
    this.raceG.classList.toggle('neg', !!r.gap?.startsWith('-'));
  }
  private bigEl = div('count num');
  big(s: string) {
    this.bigEl.textContent = s;
    this.bigEl.animate([{ opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.7 }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 950, fill: 'forwards' });
  }
  private ptr = div('ptr', svg('0 0 24 24', '<path d="M12 21 3 9h18z" fill="currentColor"/>'), h('span', { class: 'num' }));
  private pv = new Vector3();
  point(p: { x: number; y: number; z: number } | null, label = '', dist = 0) {
    this.ptr.hidden = !p;
    if (!p) return;
    const c = this.g.eng.camera, v = this.pv.set(p.x, p.y, p.z).project(c), W = innerWidth, H = innerHeight, back = v.z > 1;
    let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H, off = back || x < 60 || x > W - 60 || y < 70 || y > H - 90;
    if (off) { if (back) { x = W - x; y = H; } x = clamp(x, W * 0.12, W * 0.88); y = clamp(y, H * 0.28, H * 0.62); }
    this.ptr.style.transform = `translate(${x.toFixed(0)}px, ${y.toFixed(0)}px)`;
    this.ptr.classList.toggle('off', off);
    this.ptr.style.setProperty('--rot', off ? `${(Math.atan2(y - H / 2, x - W / 2) * 180) / Math.PI - 90}deg` : '0deg');
    set(this.ptr.lastElementChild as HTMLElement, label || distFmt(dist, this.g.save.settings.units));
  }
  // ---- control hints: a thumb showing the move, until you have made it
  private hintEl: HTMLElement | null = null;
  hint(k: 'lean' | 'brake' | 'load' | 'spin' | 'grab' | null) {
    this.hintEl?.remove();
    this.hintEl = null;
    const touch = this.g.input.usedTouch || matchMedia('(pointer: coarse)').matches;
    if (!k || !touch) return;
    const left = (k === 'lean' || k === 'brake') !== this.g.save.settings.input.swap;
    this.hintEl = div(`hint ${left ? 'l' : 'r'} h-${k}`, div('pad'), h('i'));
    this.el.append(this.hintEl);
  }
  /** dip to white-out and back; the swap happens while the view is hidden */
  private veil = div('veil');
  cover(swap: () => void, t = 0.22) {
    const v = this.veil, ms = t * 1000;
    if (!v.isConnected) document.body.append(v);
    v.style.transition = `opacity ${ms}ms linear`;
    void v.offsetWidth;
    v.style.opacity = '1';
    setTimeout(() => { swap(); setTimeout(() => { v.style.opacity = '0'; }, 60); }, ms + 20);
  }
  quiet(v: boolean) { this.el.classList.toggle('quiet', v); }
  dash(v: boolean) { this.el.classList.toggle('nodash', !v); }
  visible(v: boolean) { this.el.hidden = !v; }

  private meter = div('meter num');
  private mt = { n: 0, t: 0, w: 0 };
  /** for tuning on a real phone: average and worst frame each half second, and what Auto has picked */
  private readout(dt: number) {
    const on = this.g.save.settings.meter, M = this.mt, e = this.g.eng;
    if (on !== !!this.meter.parentElement) { if (on) this.el.append(this.meter); else this.meter.remove(); }
    if (!on) return;
    M.n++; M.t += dt; M.w = Math.max(M.w, dt);
    if (M.t < 0.5) return;
    this.meter.textContent = `${Math.round(M.n / M.t)} fps, worst ${Math.round(M.w * 1000)} ms, ${e.q.name} ${Math.round(e.dynScale * 100)}%, ${e.isWebGPU ? 'WebGPU' : 'WebGL 2'}`;
    M.n = M.t = M.w = 0;
  }
  update(dt: number) {
    const g = this.g, m = g.hero.sim, J = g.judge, S = g.save.settings;
    this.readout(dt);
    if (this.subT > 0) { this.subT -= dt; if (this.subT <= 0) this.sub.hidden = true; }
    if (this.trickT > 0) { this.trickT -= dt; if (this.trickT < 0.2) this.trick?.classList.add('out'); if (this.trickT <= 0) { this.trick?.remove(); this.trick = null; } }
    if (g.scene !== 'ride') { this.stick.hidden = this.loadb.hidden = this.air.hidden = true; this.corners.classList.remove('on'); }
    // score counts up instead of snapping
    if (this.shown !== J.score) {
      const d = J.score - this.shown;
      this.shown = Math.abs(d) < 3 || d < 0 ? J.score : this.shown + Math.ceil(d * Math.min(1, dt * 9));
      this.pts.textContent = fmt(this.shown);
    }
    set(this.mult, `x${J.mult.toFixed(1)}`);
    set(this.combo, J.combo > 1 ? `${J.combo} chain` : ['Flow', 'Rolling', 'Linked', 'Locked in', 'Cold smoke'][J.flowLevel]);
    const st = [0, 18, 45, 72, 100, 112];
    for (let i = 0; i < 4; i++) this.segs[i].style.setProperty('--f', clamp01((J.flow - st[i]) / (st[i + 1] - st[i])).toFixed(2));
    this.flowEl.classList.toggle('max', J.flowLevel >= 4);
    const imp = S.units === 'imperial';
    set(this.spd, String(Math.round(m.speed * (imp ? 2.237 : 3.6))));
    set(this.unit, imp ? 'mph' : 'km/h');
    set(this.clock, clockText(g.hour));
    const f = 1 - clamp01(m.fatigue);
    this.legs.style.transform = `scaleX(${f.toFixed(2)})`;
    this.legsBox.classList.toggle('hot', f < 0.35);
    if (g.scene !== 'ride') return;
    // where am I
    this.trailT -= dt;
    if (this.trailT <= 0) {
      this.trailT = 0.25;
      const p = m.pos, t = (this.hit = g.world.trailAt(p.x, p.z, 10));
      if (t) {
        const d = t.trail.def;
        if (this.tName.textContent !== d.name) { this.tName.textContent = d.name; this.tMark.replaceChildren(mark(d.rating)); }
        const s = m.surf;
        const left = Math.max(0, t.trail.len - t.s);
        set(this.tSub, `${snowWord(s.kind, s.powder)}, ${S.units === 'imperial' ? `${fmt(Math.round((left * 3.28084) / 10) * 10)} ft` : `${Math.round(left / 10) * 10} m`} to go`);
      } else {
        const gl = g.gladeAt(p.x, p.z);
        set(this.tName, gl ?? 'Off piste');
        this.tMark.replaceChildren();
        set(this.tSub, `${snowWord(m.surf.kind, m.surf.powder)}, ${distFmt(p.y, S.units)}`);
      }
    }
    // airborne readout
    const air = m.mode === 'air' && m.airTime > 0.35;
    if (air) {
      const deg = Math.round((Math.abs(m.spin) * 180) / Math.PI / 10) * 10, fl = Math.round((Math.abs(m.flip) * 180) / Math.PI / 10) * 10;
      const parts = [deg >= 90 ? `${deg}°` : '', fl >= 90 ? `flip ${fl}°` : '', J.airGrab].filter(Boolean);
      this.air.hidden = !parts.length || !!this.trick;
      set(this.air, parts.join('  '));
    } else this.air.hidden = true;
    // thumbs
    const I = g.input, sk = I.stick, ld = I.load;
    this.stick.hidden = !sk;
    if (sk) {
      const R = I.ring, l = Math.hypot(sk.dx, sk.dy), k = l > R ? R / l : 1;
      this.stick.style.cssText = `left:${sk.x}px;top:${sk.y}px;--r:${R * 2}px;--x:${(sk.dx * k).toFixed(0)}px;--y:${(sk.dy * k).toFixed(0)}px`;
    }
    this.loadb.hidden = !ld || ld.v < 0.02;
    if (ld) this.loadb.style.cssText = `left:${ld.x}px;top:${ld.y - 42}px;--v:${ld.v.toFixed(2)}`;
    const co = air && I.usedTouch && S.input.hints;
    this.corners.classList.toggle('on', co);
    if (co) for (let i = 0; i < 4; i++) {
      const e = this.corners.children[i] as HTMLElement, id = S.input.corners[i];
      set(e, grabName(id, false, false));
      e.classList.toggle('hold', m.grab === id && m.grabBlend > 0.3);
    }
    void smooth;
  }
}
const set = (e: HTMLElement, s: string) => { if (e.textContent !== s) e.textContent = s; };
export const snowWord = (k: string, p: number) => (k === 'powder' ? (p > 0.3 ? 'Deep powder' : 'Powder') : k === 'groomed' ? 'Corduroy' : k === 'ice' ? 'Ice' : k === 'slush' ? 'Slush' : k === 'crud' ? 'Chopped up' : k === 'mogul' ? 'Bumps' : 'Rock');
