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
    g.hooks.land.push((i) => { if (this.on && i.airTime > 0.32) this.lands++; });
    g.hooks.pop.push(() => { if (this.on) this.pops++; });
  }

  start(then?: () => void) {
    const g = this.g, t = g.world.trail('cub_meadow'), p = t.at(4), q = t.at(18);
    this.on = true; this.i = -1; this.time = 0; this.then = then ?? null; this.helped = 0;
    this.left = this.right = this.pops = this.lands = this.braked = 0; this.spun = false;
    g.scene = 'ride'; g.locked = true;
    g.crowd.on = false; g.crowd.clear();
    g.wxHold = { cloud: 0.12, snow: 0, fog: 0, wind: 2 };
    g.hero.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 0.6);
    g.cam.snap(g.hero);
    g.prog.beginRun();
    this.coach = new Actor(g.world, g.snow, { outfit: { ...g.hero.mesh.outfit, jacket: 0xffc93d, pants: 0x20303c, helmet: 0xffc93d, accent: 0xffffff }, art: { seed: 4, style: 3, a: 0xffc93d, b: 0xffffff, c: 0x20303c, brand: 'CUB SCHOOL' } }, 0.5);
    this.coach.sim.assist = 'full';
    this.ap = new Autopilot(g.world, t);
    this.ap.amp = 5; this.ap.wave = 46; this.ap.offset = 1;
    const c = t.at(17, 3);
    this.coach.place(c.x, c.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 1);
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
    g.hud.say('Marnie', g.input.usedTouch || matchMedia('(pointer: coarse)').matches ? st.say : st.keys, 60);
    g.hud.hint(st.hint);
  }

  finish(skipped: boolean) {
    const g = this.g;
    if (!this.on) return;
    this.on = false;
    this.skipBtn.remove();
    g.hud.hint(null);
    g.hud.hush();
    g.hud.point(null);
    if (this.coach) g.eng.scene.remove(this.coach.mesh.group);
    this.coach = null; this.ap = null;
    g.locked = false; g.crowd.on = true; g.wxHold = null; g.wxT = 0;
    const first = !g.save.tutorial;
    g.save.tutorial = true;
    g.save.best.tutorial = Math.round(this.time);
    if (!skipped) {
      g.snd.fanfare(true);
      if (first) { g.prog.xp(120); g.prog.cash(80); }
      g.hud.say('Marnie', 'That is all I have. The Hearthstone Quad is at the bottom, on the far side of the village. Go up. Come down. Repeat for life.', 8);
    }
    g.persist();
    this.then?.();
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
    ap.vmax = clamp(m.speed + (13 - lead) * 0.45, 1.5, 13);
    if (lead < 38 || C.sim.speed > 2) C.step(dt, () => { Object.assign(C.input, ap.update(C.sim, 1 / 120)); });
    C.animate(dt);
    if (h.ragOn) return;
    if (st?.done() && this.t > (st.min ?? 1.2)) {
      this.wait += dt;
      if (this.wait > 0.35) { g.snd.chime(this.i); g.hap.tick(); g.hud.note(['Edge on', 'Linked', 'Ollie', 'First jump landed', 'Style', 'Stopped'][this.i]); this.next(); }
      return;
    }
    // ran out of hill: back to the top without fuss
    if (s > t.len - 26 && this.on) {
      this.helped++;
      if (this.i >= 4) { this.finish(false); return; }
      g.fade(() => {
        const back = this.i >= 3 ? 48 : 4, p = t.at(back, this.i >= 3 ? 10 : 0), q = t.at(back + 14, this.i >= 3 ? 10 : 0);
        h.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 4); g.cam.snap(h);
        const c = t.at(back + 12, 4); C.place(c.x, c.z, h.yaw, 4); ap.s = back + 12;
      });
    }
    void damp;
  }
  /** seconds and step, for the automated check */
  get state() { return { on: this.on, i: this.i, time: this.time, helped: this.helped }; }
}
