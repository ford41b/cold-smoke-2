// The first two minutes. A ghost coach rides ahead of you down Cub Meadow and
// each step waits until your thumbs have actually done the thing.
import type { Game, System } from './game.ts';
import { Actor } from './actor.ts';
import { Autopilot } from '../sim/autopilot.ts';
import type { Judged } from './tricks.ts';
import { btn } from '../ui/dom.ts';
import { clamp, damp } from '../core/math.ts';

type Hint = 'lean' | 'brake' | 'load' | 'spin' | 'grab' | null;
interface Step { id: string; say: string; keys: string; hint: Hint; done: () => boolean; enter?: () => void; min?: number }

export class Tutorial implements System {
  g: Game;
  on = false;
  i = 0;
  time = 0;
  private coach: Actor | null = null;
  private ap: Autopilot | null = null;
  private steps: Step[] = [];
  private t = 0;
  private left = 0;
  private right = 0;
  private pops = 0;
  private lands = 0;
  private fromJump = false;
  private braked = 0;
  private spun = false;
  private wait = 0;
  private skipBtn: HTMLButtonElement;
  private then: (() => void) | null = null;
  private helped = 0;

  constructor(g: Game) {
    this.g = g;
    this.skipBtn = btn('Skip lesson', () => this.finish(true), 'btn small');
    const on = g.judge.onTrick;
    g.judge.onTrick = (t: Judged) => { on(t); if (this.on && t.kind === 'air' && (t.spin >= 180 || t.grab || t.flips)) this.spun = true; };
    g.hooks.land.push((i) => { if (this.on && i.airTime > 0.25 && this.fromJump) this.lands++; });
    g.hooks.takeoff.push(() => { const p = g.hero.sim.pos; this.fromJump = g.world.features.some((f) => f.kind === 'kicker' && Math.hypot(f.x - p.x, f.z - p.z) < f.width * 0.5 + 3.5); });
    g.hooks.pop.push(() => { if (this.on) this.pops++; });
  }

  start(then?: () => void) {
    if (this.on || this.coach) this.cancel();
    const g = this.g, t = g.world.trail('cub_meadow'), p = t.at(16), q = t.at(30);
    this.on = true; this.i = -1; this.time = 0; this.then = then ?? null; this.helped = 0;
    this.left = this.right = this.pops = this.lands = this.braked = 0; this.spun = false; this.resetT = 0;
    g.scene = 'ride'; g.locked = true;
    g.hero.sim.assist = 'full';
    g.crowd.on = false; g.crowd.clear();
    g.wxHold = { cloud: 0.12, snow: 0, fog: 0, wind: 2 };
    g.hero.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 2.5);
    g.cam.snap(g.hero);
    g.prog.beginRun();
    this.coach = new Actor(g.world, g.snow, { outfit: { ...g.hero.mesh.outfit, jacket: 0xffc93d, pants: 0x20303c, helmet: 0xffc93d, accent: 0xffffff }, art: { seed: 4, style: 3, a: 0xffc93d, b: 0xffffff, c: 0x20303c, brand: 'CUB SCHOOL' } }, 0.8);
    this.coach.sim.assist = 'full';
    this.ap = new Autopilot(g.world, t);
    this.ap.amp = 5; this.ap.wave = 46; this.ap.offset = 1;
    const c = t.at(29, 3);
    this.coach.place(c.x, c.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 3);
    g.eng.scene.add(this.coach.mesh.group);
    g.hud.extra.append(this.skipBtn);
    const s = g.hero.sim;
    this.steps = [
      { id: 'lean', say: 'Hi, I am Marnie. Left thumb: touch, then push right. The further you push, the harder the edge bites.', keys: 'Hi, I am Marnie. Press D to roll onto your right edge. Hold it longer for more edge.', hint: 'lean', done: () => this.right > 0.7 },
      { id: 'link', say: 'Now push left. That is a carve. Link a few and the Flow meter starts to fill.', keys: 'Now A for the other edge. That is a carve. Link a few and the Flow meter fills.', hint: 'lean', done: () => this.left > 0.7 && this.right > 1.1 },
      { id: 'pop', say: 'Right thumb: pull down to load your legs, then flick up. That is an ollie.', keys: 'Hold Space to load your legs, then let go. That is an ollie.', hint: 'load', done: () => this.pops > 0 && s.mode === 'snow', enter: () => { this.pops = 0; } },
      { id: 'jump', say: 'Little jump ahead, follow my line. Load on the ramp and flick up at the top.', keys: 'Little jump ahead, follow my line. Load on the ramp, release at the top.', hint: 'load', enter: () => { this.lands = 0; this.ap!.amp = 0; this.ap!.offset = 10; this.ap!.jump = true; }, done: () => this.lands > 0 && s.mode === 'snow' },
      { id: 'spin', say: 'You landed it. In the air, flick sideways to spin, or hold a corner of the screen to grab. Try one off the next bump, or off an ollie.', keys: 'You landed it. In the air, use the arrow keys to spin and U, J, O or L to grab. Try one off the next bump.', hint: 'spin', enter: () => { this.spun = false; }, done: () => this.spun, min: 3 },
      { id: 'brake', say: 'Last one. Pull the left thumb straight back to slide the board sideways and stop.', keys: 'Last one. Hold S to slide the board sideways and stop.', hint: 'brake', enter: () => { this.braked = 0; }, done: () => this.braked > 0.55 || s.speed < 1.2 },
    ];
    this.next();
  }

  private next() {
    const g = this.g;
    this.i++;
    this.t = 0; this.wait = 0;
    const st = this.steps[this.i];
    if (!st) { this.finish(false); return; }
    st.enter?.();
    const I = g.save.settings.input;
    let say = g.input.usedTouch || matchMedia('(pointer: coarse)').matches ? st.say : st.keys;
    if (I.oneHand) say = say.replace(/(Left|Right) thumb/, 'Your thumb').replace(/the left thumb/, 'your thumb').replace('Pull your thumb straight back', 'Tap twice and hold');
    else if (I.swap) say = say.replace(/Left thumb|Right thumb|the left thumb/, (q) => ({ 'Left thumb': 'Right thumb', 'Right thumb': 'Left thumb', 'the left thumb': 'the right thumb' })[q]!);
    g.hud.say('Marnie', say, 60);
    g.hud.hint(st.hint);
  }

  cancel() {
    const g = this.g;
    if (!this.on && !this.coach) return;
    this.on = false;
    this.resetT = 0;
    this.skipBtn.remove();
    g.hud.hint(null);
    g.hud.hush();
    g.hud.point(null);
    if (this.coach) { g.eng.scene.remove(this.coach.mesh.group); this.coach.mesh.dispose(); }
    this.coach = null; this.ap = null; this.then = null;
    g.locked = false; g.crowd.on = true; g.wxHold = null; g.wxT = 0;
    g.applySettings();
  }

  finish(skipped: boolean) {
    const g = this.g;
    if (!this.on) return;
    const then = this.then;
    this.cancel();
    const first = !g.save.tutorial;
    g.applySettings();
    g.save.tutorial = true;
    g.save.best.tutorial = Math.round(this.time);
    if (!skipped) {
      g.snd.fanfare(true);
      if (first) { g.prog.xp(120); g.prog.cash(80); }
    }
    g.persist();
    const line = skipped ? '' : 'That is all I have. This is the Hearthstone Quad. Go up. Come down. Repeat for life.';
    // walk over to the quad together
    g.fade(() => { if (g.scene !== 'ride') return; g.lifts.line('hearth_quad'); g.prog.beginRun(); if (line) g.hud.say('Marnie', line, 7); then?.(); }, 0.3);
  }

  update(dt: number) {
    if (!this.on) return;
    const g = this.g, h = g.hero, m = h.sim, st = this.steps[this.i], C = this.coach!, ap = this.ap!, t = g.world.trail('cub_meadow');
    if (g.scene !== 'ride') return;
    this.time += dt; this.t += dt;
    if (m.mode === 'snow') { if (h.input.lean > 0.35) this.right += dt; if (h.input.lean < -0.35) this.left += dt; }
    if (m.braking > 0.5 || (h.input.weight < -0.7 && m.speed > 1)) this.braked += dt;
    // the coach keeps a dozen metres in front of you
    if (C.ragOn) C.getUp();
    const mine = g.world.nearestOn(t, h.pos.x, h.pos.z, 200), s = mine?.s ?? 0, lead = ap.s - s;
    ap.vmax = clamp(m.speed + (10 - lead) * 0.5, 1.5, 13);
    if (lead < 38 || C.sim.speed > 2) C.step(dt, () => { Object.assign(C.input, ap.update(C.sim, 1 / 120)); });
    C.animate(dt);
    if (h.ragOn) return;
    if (st?.id === 'jump') {
      const j = g.world.features.find((f) => (f.id === 'ck1' || f.id === 'ck2') && (g.world.nearestOn(t, f.x, f.z, 60)?.s ?? 0) > s + 1);
      g.hud.point(j ? { x: j.x, y: g.world.heightAt(j.x, j.z) + 1.4, z: j.z } : null, 'Jump', j ? Math.hypot(j.x - h.pos.x, j.z - h.pos.z) : 0);
      // rode past both: another go
      if (!j && m.mode === 'snow' && s > 150 && !this.lands) { this.again(48, 10); return; }
    } else g.hud.point(null);
    if (st?.done() && this.t > (st.min ?? 1.2)) {
      this.wait += dt;
      if (this.wait > 0.35) { g.snd.chime(this.i); g.hap.tick(); g.hud.note(['Edge on', 'Linked', 'Ollie', 'First jump landed', 'Style', 'Stopped'][this.i]); this.next(); }
      return;
    }
    // ran out of hill: back to the top without fuss
    if (s > t.len - 26 && this.on) {
      this.helped++;
      if (this.i >= 4) { this.finish(false); return; }
      this.again(this.i >= 3 ? 48 : 16, this.i >= 3 ? 10 : 0);
    }
    void damp;
  }
  private again(back: number, off: number) {
    const g = this.g, h = g.hero, t = g.world.trail('cub_meadow'), C = this.coach!, ap = this.ap!;
    if (this.resetT > 0) return;
    this.resetT = 1;
    g.fade(() => {
      this.resetT = 0;
      if (!this.on || !this.coach) return;
      const p = t.at(back, off), q = t.at(back + 14, off);
      h.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 4); g.cam.snap(h);
      const c = t.at(back + 12, 4); C.place(c.x, c.z, h.yaw, 4); ap.s = back + 12;
    });
  }
  private resetT = 0;
  /** seconds and step, for the automated check */
  get state() { return { on: this.on, i: this.i, time: this.time, helped: this.helped }; }
}
