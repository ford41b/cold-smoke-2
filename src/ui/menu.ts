// The screens. One stack, painted over the live mountain.
import type { Game } from '../game/game.ts';
import { btn, distFmt, div, fmt, h, icon, mark, mmss, windFmt } from './dom.ts';
import { DANGER, OPEN, SEASON_DAYS, WEEKDAYS, clockText, makeDay } from '../game/day.ts';
import { DISC, ord, type Result } from '../game/events.ts';
import type { Ticket } from '../game/progress.ts';
import { encodeGhost, type Ghost } from '../game/ghosts.ts';
import { FILTERS } from '../game/photo.ts';
import { shareFile } from '../game/replay.ts';
import { RIVALS, SPONSORS, TREE_NAME, type Tree } from '../game/content.ts';
import { mapScreen } from './map.ts';
import { lockerScreen } from './locker.ts';
import { careerScreen, clipsScreen, eventsScreen } from './career.ts';
import { settingsScreen } from './settings.ts';
import { clamp, damp, lerp } from '../core/math.ts';

export interface Screen { el: HTMLElement; close?: () => void; tick?: (dt: number) => void; back?: () => void; name?: string }
export type Maker = (m: Menu, arg?: any) => Screen;

export class Menu {
  g: Game;
  el: HTMLElement;
  stack: Screen[] = [];
  private made: Record<string, Maker>;
  /** what was running when the first screen opened */
  private under: { scene: Game['scene']; cam: Game['camera'] } | null = null;
  hubT = 0;
  private overlay: LiftOverlay;
  /** hero on show in the locker */
  showcase = false;
  private resT = 0;
  private clearRes() { if (this.resT) { clearTimeout(this.resT); this.resT = 0; } }

  constructor(g: Game, el: HTMLElement) {
    this.g = g;
    this.el = el;
    this.made = { hub, pause: pauseScreen, map: mapScreen, locker: lockerScreen, events: eventsScreen, career: careerScreen, clips: clipsScreen, settings: settingsScreen, result: resultScreen, dayend: dayEnd, photo: photoScreen, race: raceInvite, assist: assistScreen, name: nameScreen, part: careerPart, sponsor: sponsorScreen };
    this.overlay = new LiftOverlay(g, this);
    g.events.onResult = (r) => { g.slow(0.01, 1); this.clearRes(); this.resT = window.setTimeout(() => { this.resT = 0; if (g.scene === 'ride') this.open('result', r); }, g.manual ? 0 : 900); };
    g.hooks.action.push((a) => {
      if (a === 'use' && this.stack.length) return true;
      if (a === 'pause') { if (this.stack.length) this.back(); else if (g.scene === 'ride' || g.scene === 'lift') this.open('pause'); return true; }
      if (a === 'photo' && !this.stack.length && (g.scene === 'ride' || g.scene === 'lift') && !g.hero.ragOn) { this.open('photo'); return true; }
    });
    g.hooks.frame.push((dt) => { this.top?.tick?.(dt); this.overlay.tick(dt); this.closing(); this.pushOff(dt); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { g.snd.resume(); return; }
      g.persist();
      g.snd.suspend();
      if ((g.scene === 'ride' || g.scene === 'lift') && !this.stack.length && !g.tut.on) this.open('pause');
    });
    window.addEventListener('pagehide', () => g.persist());
  }
  get top(): Screen | undefined { return this.stack[this.stack.length - 1]; }

  open(name: string, arg?: any) {
    const g = this.g;
    if (!this.stack.length) { this.under = { scene: g.scene, cam: g.camera }; if (g.scene === 'ride' || g.scene === 'lift') { g.paused = true; g.input.clear(); g.input.enabled = false; } }
    if (this.top) this.top.el.hidden = true;
    const s = this.made[name](this, arg);
    s.name = name;
    this.stack.push(s);
    this.el.append(s.el);
    g.hud.visible(false);
    g.snd.tick(1300, 0.03);
    (s.el.querySelector('[data-first]') as HTMLElement | null)?.focus({ preventScroll: true });
  }
  swap(name: string, arg?: any) { const s = this.stack.pop(); s?.close?.(); s?.el.remove(); this.open(name, arg); }
  back() {
    const s = this.top;
    if (!s) return;
    if (s.back) { s.back(); return; }
    this.pop();
  }
  pop() {
    const s = this.stack.pop();
    if (!s) return;
    s.close?.();
    s.el.remove();
    this.g.snd.tick(1000, 0.03);
    if (this.top) { this.top.el.hidden = false; (this.top as any).refresh?.(); } else this.resume();
  }
  private resume() {
    const g = this.g;
    g.paused = false;
    g.hud.visible(true);
    g.hud.dash(g.save.settings.hud);
    if (g.scene === 'ride') g.input.enabled = true;
    g.input.clear();
    this.under = null;
  }
  /** Leave every screen and be on snow. */
  ride(then: () => void) {
    const g = this.g;
    this.clearRes();
    g.fade(() => {
      while (this.stack.length) { const s = this.stack.pop()!; s.close?.(); s.el.remove(); }
      if (g.lifts.ride) g.lifts.abandon();
      g.camera = null; g.scene = 'ride'; g.seated = false;
      g.hero.puppet = null; g.hero.seat = null; g.hero.mesh.group.visible = true;
      this.showcase = false;
      this.resume();
      g.input.enabled = true; g.input.lookOn = false;
      then();
      g.persist();
    });
  }
  /** Back to the front door. */
  hub() {
    const g = this.g;
    this.clearRes();
    g.fade(() => {
      while (this.stack.length) { const s = this.stack.pop()!; s.close?.(); s.el.remove(); }
      if (g.lifts.ride) g.lifts.abandon();
      g.tut.cancel();
      g.events.cancel();
      g.prog.finishRun();
      g.paused = false;
      this.toHub();
      this.open('hub');
      g.persist();
    });
  }
  toHub() {
    const g = this.g;
    this.clearRes();
    g.tut.cancel();
    g.scene = 'hub'; g.seated = false;
    g.hero.seat = null; g.hero.puppet = null;
    g.input.enabled = false; g.input.lookOn = false; g.input.clear();
    g.prompt('lift', null); g.prompt('day', null); g.prompt('duel', null); g.prompt('walk', null); g.prompt('go', null);
    const v = stand(g);
    g.hero.place(v.x, v.z, v.yaw, 0);
    g.hero.mesh.group.visible = true;
    g.cam.snap(g.hero);
    this.hubT = 0;
    g.camera = (dt) => this.hubCam(dt);
    this.hubCam(0);
  }
  /** Where the hub looks: up the hill from the plaza by day, along with a groomer at night. */
  private hubCam(dt: number) {
    const g = this.g, c = g.eng.camera, night = g.save.hour > 17.6;
    this.hubT += dt;
    const t = this.hubT * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1);
    if (night) {
      const p = g.view.catPos(0), a = p.yaw + Math.PI - 0.85 + Math.sin(t * 0.05) * 0.18, D = 34, x = p.x + Math.sin(a) * D, z = p.z - Math.cos(a) * D;
      c.position.set(x, Math.max(g.world.heightAt(x, z) + 2.5, p.y + 5), z);
      // the groomer sits in the same gap the rider has by day
      const to = Math.atan2(p.x - x, -(p.z - z)), f = to - Math.atan(Math.tan((58 * Math.PI) / 360) * c.aspect) * 0.035;
      c.up.set(0, 1, 0); c.lookAt(x + Math.sin(f) * D, p.y + 2.6, z - Math.cos(f) * D);
    } else {
      const v = stand(g), a = v.yaw + 2.72 + Math.sin(t * 0.045) * 0.1, D = 6.4, x = v.x + Math.sin(a) * D, z = v.z - Math.cos(a) * D;
      c.position.set(x, g.world.heightAt(x, z) + 1.3, z);
      // hold the rider in the gap between the signpost and the report
      const to = Math.atan2(v.x - x, -(v.z - z)), hw = Math.atan(Math.tan((58 * Math.PI) / 360) * c.aspect), f = to - hw * 0.035;
      c.up.set(0, 1, 0); c.lookAt(x + Math.sin(f) * 20, c.position.y + 2.5, z - Math.cos(f) * 20);
    }
    if (c.fov !== 58) { c.fov = 58; c.updateProjectionMatrix(); }
    g.eng.focus.copy(g.hero.pos);
  }

  /** Stopped on the hill for a while: offer a way to get going again. */
  private idle = 0;
  private pushOff(dt: number) {
    const g = this.g, m = g.hero.sim, still = g.scene === 'ride' && !g.locked && !this.stack.length && !g.tut.on && !g.hero.ragOn && !g.events.con && m.mode === 'snow' && m.speed < 0.7 && !g.prompts.has('lift') && !g.prompts.has('rewind');
    this.idle = still ? this.idle + dt : 0;
    const want = this.idle > 2.5;
    if (want === g.prompts.has('go')) return;
    if (want) g.prompt('go', 'Push off', () => { this.idle = 0; m.rest = false; const f = m.fwd(); m.vel.x += f.x * 3.2; m.vel.y += f.y * 3.2; m.vel.z += f.z * 3.2; }, 'play');
    else g.prompt('go', null);
  }

  /** Lifts are shut and the light is going. */
  private endT = 0;
  private closing() {
    const g = this.g;
    if (g.scene !== 'ride' || g.locked || this.stack.length) return;
    const hr = g.hour;
    if (hr >= 16) {
      if (this.endT === 0) { this.endT = 1; g.hud.toast('Lifts are closed', 'Ride it out to the village, or call it a day.'); }
      if (g.hero.sim.speed < 9) g.prompt('day', 'Call it a day', () => this.endDay(), 'check'); else g.prompt('day', null);
      if (hr > 17.05 && !g.hero.ragOn && g.hero.sim.mode === 'snow') this.endDay();
    } else { this.endT = 0; g.prompt('day', null); }
  }
  endDay() {
    const g = this.g;
    if (this.top?.name === 'dayend') return;
    this.clearRes();
    g.fade(() => {
      while (this.stack.length) { const s = this.stack.pop()!; s.close?.(); s.el.remove(); }
      if (g.lifts.ride) g.lifts.abandon();
      g.tut.cancel();
      g.events.cancel();
      g.prog.finishRun();
      g.paused = false;
      this.toHub();
      g.save.hour = 19.6; g.wxT = 0;
      this.open('dayend');
    });
  }
  head(title: string, extra?: HTMLElement | null, onBack?: () => void) {
    return div('head', btn(icon('back'), onBack ?? (() => this.back()), 'btn', { 'aria-label': 'Back' }), h('h2', null, title), extra ?? null);
  }
  purse() {
    const s = this.g.save;
    return div('purse', h('span', { title: 'Level' }, icon('star'), `Level ${this.g.level()}`), h('span', { title: 'Cash' }, icon('cash'), fmt(s.cash)));
  }
}

/** the plaza spot where the rider waits in the menu */
function stand(g: Game) { const t = g.world.trail('woodsmoke'), p = t.at(t.len - 70), q = t.at(t.len - 200); return { x: p.x, z: p.z, yaw: Math.atan2(q.x - p.x, -(q.z - p.z)) }; }

export function startRiding(m: Menu) {
  const g = m.g, s = g.save;
  if (s.hour >= 19) { m.endDay(); return; }
  if (!s.tutorial) { m.ride(() => g.tut.start(() => m.open('assist'))); return; }
  m.ride(() => {
    if (s.hour < OPEN + 0.15 && !s.at) {
      // first chair: at the bottom of the quad, line forming
      g.lifts.line('hearth_quad');
    } else g.lifts.arrive(s.at || 'hearth_quad');
    g.prog.beginRun();
  });
}

// ------------------------------------------------------------------ hub
const hub: Maker = (m) => {
  const g = m.g, s = g.save, d = g.day;
  const arm = (label: string, sub: string, on: () => void, o: { go?: boolean; dot?: boolean } = {}) => h('button', { type: 'button', class: `arm${o.go ? ' go' : ''}`, onclick: on, ...(o.go ? { 'data-first': '' } : {}) }, h('span', null, label), o.dot ? h('span', { class: 'dot', role: 'img', 'aria-label': 'New' }) : null, sub ? h('small', null, sub) : null);
  const free = (['freestyle', 'freeride', 'racing'] as Tree[]).reduce((a, t) => a + g.prog.free(t), 0), wk = g.events.weekly();
  const el = div('screen hub',
    div('post', h('h1', { class: 'wordmark' }, 'Cold Smoke'),
      arm('Ride', !s.tutorial ? 'First lesson, two minutes' : s.hour < OPEN + 0.15 ? 'First chair' : clockText(s.hour), () => startRiding(m), { go: true }),
      div('arms',
        arm('Trail map', '', () => m.open('map')),
        arm('Events', '', () => m.open('events'), { dot: d.powderDay && !s.flags.includes('dash' + s.day) || s.events[`w${d.season}_${wk.week}`] === undefined && g.level() >= 2 }),
        arm('Locker', free ? `${free} to spend` : '', () => m.open('locker'), { dot: free > 0 }),
        arm('Career', '', () => m.open('career'), { dot: g.social.waiting.length > 0 }),
        arm('Clips', '', () => m.open('clips')),
        arm('Settings', '', () => m.open('settings')))),
    report(g));
  return { el, back: () => { /* the front door */ } };
};
export function report(g: Game): HTMLElement {
  const d = g.day, s = g.save, w = g.wx, cm = s.settings.units === 'imperial' ? (v: number) => `${Math.round(v / 2.54)}"` : (v: number) => `${v} cm`, deg = s.settings.units === 'imperial' ? `${Math.round(d.tempC * 1.8 + 32)}°F` : `${d.tempC}°C`;
  const sky = d.powderDay ? 'snow' : d.kind === 'bluebird' ? 'sun' : d.kind === 'fog' ? 'fog' : d.kind === 'wind' ? 'wind' : d.kind === 'storm' || d.kind === 'flurries' ? 'snow' : 'cloud';
  const seasonName = d.phase === 'early' ? 'Early season' : d.phase === 'mid' ? 'Midwinter' : 'Spring';
  return h('section', { class: 'report', 'aria-label': 'Daily Mountain Report' },
    h('header', null, div('row', icon(sky), h('h2', null, d.powderDay ? 'Powder day' : 'Mountain report')), h('p', null, `${WEEKDAYS[d.weekday]}, day ${d.n} of ${SEASON_DAYS}. ${seasonName}. ${d.headline}`)),
    h('dl', { class: 'facts' }, ...([['Overnight', cm(d.newSnow)], ['Base', cm(d.base)], ['Summit', deg], ['Wind', windFmt(Math.max(1, w.wind), s.settings.units)]] as const).map(([a, b]) => h('div', null, h('dt', null, a), h('dd', null, b)))),
    h('ul', { class: 'tasks scroll' }, ...g.prog.daily.map((q, i) => {
      const done = s.daily.done[i], p = s.daily.prog[i];
      return h('li', { class: `task${done ? ' done' : ''}` }, h('span', { class: 'box' }, done ? icon('check') : null), h('span', { class: 't' }, q.text), h('b', null, done ? 'Done' : q.goal > 1 ? `${fmt(Math.min(p, q.goal))}/${fmt(q.goal)}` : ''));
    })),
    div('danger', h('i', { role: 'img', 'aria-label': `${d.danger} of 5` }, ...[1, 2, 3, 4, 5].map((k) => h('u', { class: k <= d.danger ? 'on' : '' }))), `Avalanche danger: ${DANGER[d.danger]}`, d.stormOpen ? h('span', { class: 'mut' }, 'Tongs and Eclipse open') : null));
}

// ------------------------------------------------------------------ pause
const pauseScreen: Maker = (m) => {
  const g = m.g, row = (l: string, on: () => void, cls = 'btn', first = false) => btn(l, on, cls, first ? { 'data-first': '' } : {});
  const inCon = !!g.events.con || !!g.events.trial, onLift = g.scene === 'lift';
  const cut: HTMLElement[] = inCon
    ? [row('Start over', () => { const t = g.events.trial, c = g.events.con; if (t) { const gh = t.ghost?.d ?? null, foe = gh && gh.who !== g.save.name ? gh : null; m.ride(() => (t.type === 'line' ? g.events.startLine(t.id, false, foe) : g.events.startTrail(t.id, foe))); } else if (c) m.ride(() => g.events.contest(c.kind, { stop: c.stop, weekly: c.weekly, powder: c.powder, duel: c.duel, trail: c.trail })); }), row('Leave the event', () => m.ride(() => { g.events.cancel(); g.prog.beginRun(); }))]
    : g.tut.on ? [row('Skip lesson', () => { m.pop(); g.tut.finish(true); })]
    : onLift ? [] : [row(g.lifts.lastLift ? `Back to the top of ${g.lifts.view.line(g.lifts.lastLift).def.name}` : 'Back to the top', () => m.ride(() => { g.prog.finishRun(); g.save.hour = Math.max(g.save.hour, Math.min(16.4, g.save.hour + 0.12)); g.lifts.arrive(g.lifts.lastLift || 'hearth_quad'); g.prog.beginRun(); }))];
  const el = div('screen dim pause', div('head', h('h2', null, 'Paused'), h('span', { class: 'mut' }, `${clockText(g.hour)}, ${WEEKDAYS[g.day.weekday]}`), m.purse()),
    div('cols', div('list', row('Keep riding', () => m.pop(), 'btn go', true), ...cut, inCon || g.tut.on ? null : row('Trail map', () => m.open('map')), btn('Photo mode', () => { if (g.hero.ragOn) return; m.pop(); m.open('photo'); }, 'btn', { disabled: g.hero.ragOn }), inCon || g.tut.on ? null : row('Locker', () => m.open('locker')), row('Settings', () => m.open('settings')), inCon || g.tut.on ? null : row('End the day', () => m.endDay()), row('Main menu', () => m.hub())), report(g)));
  return { el };
};

// ------------------------------------------------------------------ results
const MEDAL = ['No medal', 'Bronze', 'Silver', 'Gold'];
const resultScreen: Maker = (m, r: Result) => {
  const g = m.g, v = (x: number) => (r.unit === 'time' ? mmss(x) : x.toFixed(1));
  const title = r.medal !== undefined ? MEDAL[r.medal] : r.run && r.next ? `${v(r.mine)}` : `${ord(r.place)} place`;
  const top = r.entries.slice(0, r.entries.length > 8 ? 8 : r.entries.length), me = r.entries.find((e) => e.me);
  if (me && !top.includes(me)) top.push(me);
  const cont = () => { if (r.next) m.ride(() => r.next!()); else m.pop(); };
  const share = r.ghost ? btn([icon('share'), 'Share this run'], () => void shareGhost(g, r.ghost!), 'btn') : null;
  const el = div('screen dim', div('cols result',
    div('panel verdict', h('p', { class: 'mut' }, `${r.kind}: ${r.title}`), h('h2', { class: `big m${r.medal ?? ''}` }, title), h('p', { class: 'num time' }, r.unit === 'time' ? v(r.mine) : `${v(Math.max(r.mine, 0))} points`),
      r.best ? h('p', { class: 'good' }, r.prev !== undefined && r.unit === 'time' ? `New best by ${(r.prev - r.mine).toFixed(2)} s` : 'New best') : r.prev !== undefined && r.unit === 'time' ? h('p', { class: 'mut' }, `Best ${v(r.prev)}`) : null,
      r.note ? h('p', null, r.note) : null, r.quote ? h('p', { class: 'quote' }, `“${r.quote.text}”`, h('small', null, r.quote.who)) : null,
      div('row wrap', btn(r.next ? 'Next run' : 'Carry on', cont, 'btn go', { 'data-first': '' }), r.again && !r.next ? btn('Again', () => m.ride(() => r.again!())) : null, share)),
    h('ol', { class: 'board-list scroll' }, ...top.map((e) => h('li', { class: e.me ? 'me' : '' }, h('b', { class: 'num' }, `${r.entries.indexOf(e) + 1}`), h('span', null, e.name), h('b', { class: 'num' }, v(e.score)))))));
  return { el, back: cont };
};

export async function shareGhost(g: Game, d: Ghost) {
  const url = `${location.origin}${location.pathname}#r=${await encodeGhost({ ...d, who: g.save.name })}`, n = navigator as any;
  const text = `Beat my ${mmss(d.time)} in Cold Smoke`;
  if (n.share && matchMedia('(pointer: coarse)').matches) { try { await n.share({ title: 'Cold Smoke', text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); const wasHidden = g.hud.el.hidden; g.hud.visible(true); g.hud.toast('Link copied', 'Anyone who opens it races your ghost.'); setTimeout(() => { if (wasHidden && (g.scene !== 'ride' || g.paused)) g.hud.visible(false); }, 3000); } catch { prompt('Copy this link', url); }
}
/** Someone sent you a run. */
const raceInvite: Maker = (m, d: Ghost) => {
  const g = m.g, t = g.world.trails.find((q) => q.def.id === d.id), nm = t ? t.def.name : d.id;
  return { el: div('screen dim', div('panel invite', h('h2', null, `${d.who} wants a race`), div('row', t ? mark(t.def.rating) : null, h('p', null, `${nm} in ${mmss(d.time)}. Their ghost starts when you cross the flags.`)), div('row wrap', btn('Race them', () => { g.save.tutorial = true; m.ride(() => (t ? g.events.startTrail(d.id, d) : g.events.startLine(d.id, false, d))); }, 'btn go', { 'data-first': '' }), btn('Not now', () => m.pop())))) };
};
/** after the first lesson: how much of it do you want to do yourself? */
const assistScreen: Maker = (m) => {
  const g = m.g, S = g.save.settings, pick = (a: typeof S.assist) => { S.assist = a; g.applySettings(); g.persist(); m.pop(); };
  const row = (a: typeof S.assist, n: string, t: string, first = false) => h('button', { type: 'button', class: 'item two pickrow', onclick: () => pick(a), ...(first ? { 'data-first': '' } : {}) }, h('span', null, h('h3', null, n), h('p', null, t)), h('span', { class: 'right' }, a === 'off' ? 'x1.25' : a === 'light' ? 'x1.0' : 'x0.6'));
  return { el: div('screen dim', div('panel invite', h('h2', null, 'How much help?'), row('full', 'Full assist', 'Holds you up, lines up landings, checks speed before jumps.'), row('light', 'Light assist', 'Balances landings a little. The rest is you.', true), row('off', 'No assist', 'Every caught edge is yours. So is every point.'), h('p', { class: 'mut' }, 'The number is your score multiplier. Change it any time in Settings.'))), back: () => pick('light') };
};
const nameScreen: Maker = (m, then?: () => void) => {
  const g = m.g, i = h('input', { type: 'text', maxlength: '18', 'aria-label': 'Rider name', value: g.save.name === 'Local' ? '' : g.save.name, placeholder: 'Your name', autocomplete: 'nickname' }) as HTMLInputElement;
  const ok = () => { const v = i.value.trim().replace(/[<>&]/g, ''); if (v) g.save.name = v; g.persist(); m.pop(); then?.(); };
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
  return { el: div('screen dim', div('panel invite', h('h2', null, 'What do they call you?'), h('p', { class: 'mut' }, 'Shown on leaderboards here and on runs you share.'), i, div('row', btn('That is me', ok, 'btn go'), btn('Stay anonymous', () => { m.pop(); then?.(); }))))};
};

// ------------------------------------------------------------------ end of the day
const dayEnd: Maker = (m) => {
  const g = m.g, s = g.save, T = g.prog.dayTop, d = g.day, slam = g.replay.slamOfDay(), next = makeDay(s.seed, s.day + 1), lastDay = d.n === SEASON_DAYS;
  const goals = s.daily.done.filter(Boolean).length;
  let playing = false;
  const stopSlam = () => { if (playing) { playing = false; g.replay.stop(); } };
  const go = () => {
    stopSlam();
    if (lastDay && !s.flags.includes('part' + d.season)) { s.flags.push('part' + d.season); s.seasonsDone++; m.open('part', { then: () => sleep() }); return; }
    sleep();
  };
  const sleep = () => {
    g.fade(() => {
      while (m.stack.length) { const q = m.stack.pop()!; q.close?.(); q.el.remove(); }
      s.at = '';
      g.lifts.lastLift = '';
      if (g.day.n === SEASON_DAYS) { s.tour = { stop: s.tour.stop >= 6 ? 0 : s.tour.stop, points: {}, done: s.tour.done }; }
      g.replay.wipe('slam');
      g.startDay(true);
      g.social.offers();
      g.persist();
      m.toHub();
      m.open('hub');
    }, 0.5);
  };
  const line = (a: string, b: string) => div('ln', h('span', null, a), h('b', null, b));
  const slamBox = slam ? div('slam', h('p', { class: 'mut' }, 'Slam of the Day'), h('h3', null, slam.name), h('p', null, slam.place), div('row wrap', btn([icon('play'), 'Watch'], () => { playing = true; g.replay.play([slam], { loop: true }); el.classList.add('watch'); }, 'btn small'), g.replay.canFilm ? btn([icon('share'), 'Share'], () => { stopSlam(); void shareClips(m, [slam], slam.name); }, 'btn small') : null)) : null;
  const el: HTMLElement = div('screen dayend',
    div('ticket sum', h('header', null, h('h3', null, `${WEEKDAYS[d.weekday]}, day ${d.n}`), h('span', { class: 'num' }, `${T.runs} ${T.runs === 1 ? 'run' : 'runs'}`)),
      div('body scroll', line('Best run', fmt(T.score)), line('Best trick', T.best ? T.best.name : 'Still coming'), line('Report goals', `${goals} of 3`), line('Earned', `${fmt(T.xp)} XP, ${fmt(T.cash)} cash`), xpBar(g), slamBox)),
    div('tomorrow panel', h('p', { class: 'mut' }, lastDay ? 'That was the last chair of the season.' : `Tomorrow, ${WEEKDAYS[next.weekday]}`), h('h3', null, lastDay ? 'Your part is ready' : next.powderDay ? 'It is going to dump tonight' : { bluebird: 'Clear skies', 'high cloud': 'High cloud', overcast: 'Grey and quiet', flurries: 'Light snow', storm: 'A storm is coming', fog: 'Fog up high', wind: 'Windy on top' }[next.kind]),
      btn(lastDay ? 'Watch the season part' : 'Sleep', go, 'btn go', { 'data-first': '' })));
  return { el, back: go, close: stopSlam };
};
export function xpBar(g: Game) { const i = h('i'); i.style.transform = `scaleX(${g.prog.levelK.toFixed(3)})`; return div('xpw', div('ln', h('span', null, `Level ${g.level()}`), h('b', null, `${Math.round(g.prog.levelK * 100)}%`)), div('xp', i)); }

// ------------------------------------------------------------------ clips out of the door
export function titles(g: Game, who: string, name: () => string, title: () => number) {
  return (x: CanvasRenderingContext2D, w: number, hh: number) => {
    const u = hh / 100;
    x.textBaseline = 'alphabetic';
    x.fillStyle = '#0f2f38';
    x.fillRect(0, 0, w, 5 * u); x.fillRect(0, hh - 5 * u, w, 5 * u);
    x.fillStyle = '#f4f8f8'; x.font = `700 ${3.4 * u}px Sign, "Arial Narrow", sans-serif`;
    x.fillText('COLD SMOKE', 3 * u, hh - 1.4 * u);
    const s = name(); x.textAlign = 'right'; x.fillText(s, w - 3 * u, hh - 1.4 * u); x.textAlign = 'left';
    const k = title();
    if (k > 0) {
      x.globalAlpha = Math.min(1, k * 3);
      x.fillStyle = '#0f2f38'; x.fillRect(0, 0, w, hh);
      x.fillStyle = '#ffffff'; x.font = `700 ${17 * u}px Sign, "Arial Narrow", sans-serif`;
      x.fillText(who, 8 * u, 56 * u);
      x.fillStyle = '#ff7a2a'; x.fillRect(8 * u, 62 * u, 26 * u, 1.4 * u);
      x.fillStyle = '#b9d0d6'; x.font = `600 ${5 * u}px Text, sans-serif`;
      x.fillText(`Hollow Range, season ${g.day.season}`, 8 * u, 72 * u);
      x.globalAlpha = 1;
    }
  };
}
/** Play once while recording, then hand the file over. */
export async function shareClips(m: Menu, list: import('../game/replay.ts').Clip[], name: string) {
  const g = m.g;
  let label = name;
  const bar = div('screen', div('filming board', icon('camera'), h('span', null, 'Recording. Keep the screen on.')));
  m.el.append(bar);
  const stop: { f: (() => Promise<File | null>) | null } = { f: null };
  await new Promise<void>((res) => { g.replay.play(list, { onClip: (c) => { label = c.name; }, done: res }); stop.f = g.replay.film(titles(g, g.save.name, () => label, () => 0)); if (!stop.f) res(); });
  const f = stop.f ? await stop.f() : null;
  g.replay.stop();
  bar.remove();
  if (!f) { alertCard(m, 'This browser cannot record video', 'You can still watch the clip here, or use your phone\'s screen recorder.'); return; }
  ready(m, f, name);
}
/** Sharing needs a fresh tap, so the finished file waits on a card. */
export function ready(m: Menu, f: File, title: string) {
  const card = div('screen dim', div('panel invite', h('h2', null, 'Clip is ready'), h('p', { class: 'mut' }, `${title}, ${(f.size / 1e6).toFixed(1)} MB`), div('row', btn([icon('share'), 'Share or save'], () => { void shareFile(f, title).then((r) => { if (r !== 'cancelled') card.remove(); }); }, 'btn go'), btn('Close', () => card.remove()))));
  m.el.append(card);
}
export function alertCard(m: Menu, title: string, text: string) { const c = div('screen dim', div('panel invite', h('h2', null, title), h('p', null, text), btn('OK', () => c.remove(), 'btn go'))); m.el.append(c); }

/** Season's end: the best clips cut to music. */
const careerPart: Maker = (m, o: { then?: () => void } = {}) => {
  const g = m.g, best = [...g.replay.clips].sort((a, b) => b.score - a.score).slice(0, 7), order = best.length > 2 ? [best[1], ...best.slice(2).reverse(), best[0]] : best;
  let title = 2.6, t = 0, label = '', over = false;
  const cap = div('partcap'), intro = div('partintro', h('h2', null, g.save.name), h('p', null, `Hollow Range, season ${g.day.season}`));
  const bar = div('row partbar');
  const el = div('screen part', cap, intro, bar);
  let stopFilm: (() => Promise<File | null>) | null = null;
  const lvl = { was: g.music.level };
  const run = (film: boolean) => {
    title = 2.6; over = false; intro.hidden = false;
    g.music.play((g.save.seed + g.day.season) % 6);
    if (!order.length) return;
    g.replay.play(order, { onClip: (c, i) => { label = c.name; cap.textContent = c.name; if (i) title = 0; }, done: () => { over = true; if (stopFilm) { const s = stopFilm; stopFilm = null; void s().then((f) => { if (f) ready(m, f, `${g.save.name}, season ${g.day.season}`); buttons(); }); } else buttons(); } });
    if (film) { stopFilm = g.replay.film(titles(g, g.save.name, () => label, () => title)); }
    bar.replaceChildren(btn('Close', leave, 'btn small'));
  };
  const leave = () => { m.pop(); o.then?.(); };
  const buttons = () => { bar.replaceChildren(btn('Watch again', () => run(false)), g.replay.canFilm ? btn([icon('share'), 'Make the video'], () => run(true)) : '', btn(o.then ? 'Next season' : 'Done', leave, 'btn go')); };
  if (!order.length) { cap.textContent = 'No clips this season. Land something and it saves itself.'; buttons(); } else run(false);
  return { el, back: leave, close: () => { if (stopFilm) { const s = stopFilm; stopFilm = null; void s(); } g.replay.stop(); void lvl; }, tick: (dt) => { t += dt; if (title > 0) { title -= dt; intro.style.opacity = String(clamp(title * 2, 0, 1)); if (title <= 0) intro.hidden = true; } void over; } };
};

const sponsorScreen: Maker = (m, id: string) => {
  const g = m.g, p = SPONSORS.find((q) => q.id === id)!, st = g.save.sponsors[id];
  const body = div('panel letter');
  body.style.setProperty('--c', `#${p.colour.toString(16).padStart(6, '0')}`);
  const draw = () => {
    if (!st.signed) body.replaceChildren(h('h2', null, p.name), h('p', { class: 'mut' }, p.what), h('p', { class: 'quote' }, `“${p.hello}”`, h('small', null, p.contact)), h('p', null, h('b', null, 'On signing: '), `${p.perk}.`), div('row', btn('Sign', () => { g.social.sign(id); draw(); }, 'btn go', { 'data-first': '' }), btn('Think about it', () => m.pop())));
    else { const ms = g.prog.mission(p); body.replaceChildren(h('h2', null, p.name), h('p', { class: 'quote' }, `“${p.signed}”`, h('small', null, p.contact)), ms ? div('', h('h3', null, ms.title), h('p', null, ms.brief), h('p', { class: 'lbl' }, `${ms.text}. Pays ${ms.cash}.`)) : h('p', null, 'Every brief delivered.'), btn('Good', () => m.pop(), 'btn go')); }
  };
  draw();
  return { el: div('screen dim', body) };
};

// ------------------------------------------------------------------ photo
const photoScreen: Maker = (m) => {
  const g = m.g, P = g.photo;
  P.open();
  const range = (label: string, a: number, b: number, st: number, v: number, on: (n: number) => void) => { const i = h('input', { type: 'range', min: a, max: b, step: st, value: v, 'aria-label': label }); i.addEventListener('input', () => on(+i.value)); return div('ctl', h('label', null, label), i); };
  const chips = div('row chips', ...FILTERS.map((f, i) => { const b = btn(f.name, () => { P.filter = i; P.preview(); [...chips.children].forEach((c, j) => c.setAttribute('aria-pressed', String(i === j))); }, 'btn small', { 'aria-pressed': String(i === 0) }); return b; }));
  let busy = false;
  const el = div('screen photo',
    div('head', btn(icon('close'), () => m.pop(), 'btn', { 'aria-label': 'Leave photo mode' }), h('span', { class: 'grow' }), btn('Hide rider', (e) => { P.rider = !P.rider; (e.currentTarget as HTMLElement).textContent = P.rider ? 'Hide rider' : 'Show rider'; }, 'btn small')),
    div('photobar', div('sliders board', range('Lens', 14, 90, 1, P.fov, (v) => { P.fov = v; }), range('Tilt', -0.6, 0.6, 0.01, 0, (v) => { P.roll = v; })), chips, btn([icon('camera'), 'Save photo'], async () => { if (busy) return; busy = true; await P.save(); busy = false; }, 'btn go')));
  // the page itself must let drags through to the camera
  el.style.pointerEvents = 'none';
  return { el, close: () => P.close() };
};

// ------------------------------------------------------------------ on the chair
class LiftOverlay {
  g: Game;
  m: Menu;
  private el = div('liftui');
  private ret = div('reticle');
  private markB: HTMLButtonElement;
  private bar = h('i');
  private tick_: Ticket | null = null;
  private card: HTMLElement | null = null;
  private on = false;
  private hold = 0;
  private up = 0;
  constructor(g: Game, m: Menu) {
    this.g = g; this.m = m;
    this.markB = btn('Drop a pin', () => { g.scout.mark(); }, 'btn');
    this.el.append(this.ret, div('lr', this.markB, btn('Map', () => m.open('map')), btn([icon('skip'), 'Skip ride'], () => g.lifts.skip(), 'btn go')), div('prog', this.bar));
    this.el.hidden = true;
    g.hud.el.append(this.el);
    g.lifts.onBoard.push(() => { this.tick_ = g.prog.last && g.prog.last !== this.shown ? g.prog.last : null; });
    g.lifts.onTop.push(() => this.drop());
  }
  private shown: Ticket | null = null;
  private drop() { this.card?.remove(); this.card = null; }
  tick(dt: number) {
    const g = this.g, on = g.scene === 'lift';
    if (on !== this.on) { this.on = on; this.el.hidden = !on; g.hud.quiet(on); g.hud.el.classList.toggle('onlift', on); if (!on) this.drop(); else { g.prompt('lift', null); g.prompt('day', null); this.hold = 0.5; } }
    if (!on) return;
    const r = g.lifts.ride;
    if (r) this.bar.style.transform = `scaleX(${clamp(r.s, 0, 1).toFixed(3)})`;
    const t = g.scout.target;
    this.ret.classList.toggle('hit', !!t);
    const lb = t ? (t.kind === 'line' ? `Spot ${t.name}` : `Mark ${t.name}`) : 'Drop a pin';
    if (this.markB.textContent !== lb) this.markB.textContent = lb;
    this.markB.classList.toggle('gold', !!t);
    // the ticket has its moment, then the view gets the screen back
    if (this.card && (this.up += dt) > 16) this.drop();
    if (this.tick_) { this.hold -= dt; if (this.hold <= 0) { this.up = 0; this.drop(); this.card = runTicket(g, this.tick_, () => this.drop()); this.shown = this.tick_; this.tick_ = null; this.el.append(this.card); } }
  }
}
export function runTicket(g: Game, t: Ticket, close: () => void): HTMLElement {
  const r = t.run, ln = (a: string, b: string) => div('ln', h('span', null, a), h('b', null, b)), imp = g.save.settings.units === 'imperial';
  const names = [...new Set(r.trails)].map((id) => g.world.trail(id).def.name);
  return div('ticket board-in', h('header', null, h('h3', null, t.record ? 'Best run yet' : `Run ${t.n}`), h('span', { class: 'num' }, fmt(r.score)), btn(icon('close'), close, 'btn small plain x', { 'aria-label': 'Put the ticket away' })),
    div('body', names.length ? h('p', null, names.join(', ')) : null, r.best ? ln('Best trick', r.best.name) : null, ln('Vertical', imp ? `${fmt(r.vert * 3.28)} ft` : `${fmt(r.vert)} m`), ln('Top speed', `${Math.round(r.top * (imp ? 2.237 : 3.6))} ${imp ? 'mph' : 'km/h'}`), r.first >= 8 ? ln('First tracks', distFmt(r.first, g.save.settings.units)) : null, ln('Earned', `${fmt(t.xp)} XP, ${fmt(t.cash)} cash`), ...r.goals.map((q) => div('row goal', icon('check'), h('span', null, q))), xpBar(g)));
}
void DISC; void RIVALS; void TREE_NAME; void damp; void lerp;
