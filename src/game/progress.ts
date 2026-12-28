// Keeps score of everything that lasts: levels, skills, runs, trails, dailies
// and missions. Other systems call `emit`; goals listen.
import type { Game, System } from './game.ts';
import { BASE_PARAMS, type RiderParams } from '../sim/params.ts';
import type { LandInfo } from '../sim/rider.ts';
import type { Feature } from '../world/features.ts';
import { DAILY_POOL, FITS, GEAR, LINES, SKILLS, SPONSORS, gear, levelFor, pointsFor, xpFor, type Ev, type Goal, type Mission, type Sponsor, type Tree } from './content.ts';
import { LIFTS, type PeakId } from '../world/layout.ts';
import type { Judged } from './tricks.ts';
import type { DayInfo } from './day.ts';
import type { Save } from './save.ts';
import { mulberry32 } from '../core/noise.ts';
import { clamp, clamp01 } from '../core/math.ts';
import { distFmt } from '../ui/dom.ts';

export interface RunStats {
  t0: number; time: number; trails: string[]; dist: number; vert: number; top: number; score: number; bails: number; near: number; first: number; rails: number; airs: number; grabbed: number; airtime: number; big: Set<string>; best: Judged | null; storm: boolean; maxY: number; carves: number; drops: number; goals: string[];
}
export interface Ticket { run: RunStats; xp: number; cash: number; from: number; to: number; xp0: number; n: number; record: boolean }

const newRun = (): RunStats => ({ t0: 0, time: 0, trails: [], dist: 0, vert: 0, top: 0, score: 0, bails: 0, near: 0, first: 0, rails: 0, airs: 0, grabbed: 0, airtime: 0, big: new Set(), best: null, storm: false, maxY: 0, carves: 0, drops: 0, goals: [] });

/** Which wax suits today: 1 is neutral, lower is faster. */
export function waxGlide(id: string, d: DayInfo, wet: number): number {
  if (id === 'cold') return d.tempC < -8 ? 0.93 : wet > 0.3 ? 1.14 : 1.0;
  if (id === 'warm') return wet > 0.25 || d.tempC > -1 ? 0.88 : d.tempC < -8 ? 1.1 : 1.0;
  return 1;
}

export function composeParams(save: Save, day: DayInfo, wet: number, g = save.gear, skills = save.skills): RiderParams {
  const p: any = { ...BASE_PARAMS };
  const mul = (m: any, k = 1) => { for (const [a, v] of Object.entries(m ?? {})) p[a] *= k === 1 ? (v as number) : 1 + (v as number) * k; };
  const add = (m: any, k = 1) => { for (const [a, v] of Object.entries(m ?? {})) p[a] += (v as number) * k; };
  for (const id of [g.board, g.boots === 'rental' ? 'rental_boots' : g.boots, g.bindings === 'rental' ? 'rental_bind' : g.bindings, g.wax]) { const q = gear(id); if (q) { mul(q.mul); add(q.add); } }
  for (const s of SKILLS) { const r = skills[s.id] ?? 0; if (r) { if (s.mul) for (const [a, v] of Object.entries(s.mul)) p[a] *= 1 + (v as number) * r; add(s.add, r); } }
  p.glide *= waxGlide(g.wax, day, wet);
  if (save.sponsors.plumb?.signed) p.glide *= 0.98;
  p.damp = clamp(p.damp, 0.05, 0.98); p.butter = clamp01(p.butter); p.maxEdge = Math.min(p.maxEdge, 1.28);
  return p as RiderParams;
}

export class Progress implements System {
  g: Game;
  run = newRun();
  runs: Ticket[] = [];
  last: Ticket | null = null;
  daily: Goal[] = [];
  dayTop: { score: number; best: Judged | null; runs: number; xp: number; cash: number } = { score: 0, best: null, runs: 0, xp: 0, cash: 0 };
  private feat: Feature | null = null;
  private wasCarves = 0;
  private flowMax = 0;
  private trailT = 0;
  private legs = new Map<string, { s0: number; max: number; t: number; bails: number; brush: boolean; top: number; score: number; miss: number; storm: boolean }>();
  private railsToday = new Set<string>();
  private liftsToday = new Set<string>();
  explored = new Map<string, Uint8Array>();
  onTrail: ((d: { id: string; time: number; bails: number; best: boolean; score: number }) => void)[] = [];
  onLevel: ((l: number) => void)[] = [];
  static SEG = 60;

  constructor(g: Game) {
    this.g = g;
    for (const p of g.save.explored.split(';')) { const [id, hex] = p.split(':'); if (hex) this.explored.set(id, Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16))); }
    const j = g.judge, on = j.onTrick;
    j.onTrick = (t) => { on(t); this.trick(t); };
    j.onFlow = (l, up) => { if (up) { g.snd.flowUp(l); if (l > this.flowMax) { this.flowMax = l; this.emit('flow', { level: l }); } } else if (l === 0) g.snd.flowDown(); };
    g.hooks.takeoff.push(() => {
      const p = g.hero.sim.pos;
      this.feat = null;
      for (const f of g.world.featuresAt(p.x, p.z)) { const u = (p.x - f.x) * f.fx + (p.z - f.z) * f.fz, v = -(p.x - f.x) * f.fz + (p.z - f.z) * f.fx; if (Math.abs(v) < f.width / 2 + 1 && u > -3 && u < 3.5 && (f.kind !== 'pipe')) { this.feat = f; if (f.kind === 'kicker' || f.kind === 'hip') break; } }
    });
    g.hooks.land.push((i) => this.landed(i));
    g.hooks.bail.push(() => { this.run.bails++; for (const l of this.legs.values()) l.bails++; this.stat('bails', 1); this.emit('bail', {}); });
    g.hooks.near.push(() => { this.run.near++; this.stat('near', 1); this.craft('freeride', 7); this.emit('near', {}); });
    g.hooks.brush.push(() => { for (const l of this.legs.values()) l.brush = true; });
    g.lifts.onBoard.push((r) => {
      const id = r.l.def.id;
      this.finishRun();
      this.emit('lift', { id, fresh: !this.liftsToday.has(id) });
      this.liftsToday.add(id);
    });
    g.lifts.onTop.push(() => this.beginRun());
    this.ft = g.save.stats.firstTracks ?? 0;
    this.newDay();
    this.apply();
  }

  // ------------------------------------------------------------- levels and money
  get level() { return levelFor(this.g.save.xp); }
  get levelK() { const l = this.level, a = xpFor(l); return (this.g.save.xp - a) / (xpFor(l + 1) - a); }
  stat(k: string, v: number) { this.g.stat(k, v); }
  best(k: string, v: number): boolean { const b = this.g.save.best; if (v > (b[k] ?? 0)) { b[k] = v; return true; } return false; }
  private cashFrac = 0;
  cash(v: number) {
    this.cashFrac += v;
    const whole = Math.trunc(this.cashFrac);
    if (whole) { this.cashFrac -= whole; this.g.save.cash += whole; }
    this.dayTop.cash += v;
  }
  xp(v: number) {
    const s = this.g.save, a = this.level;
    s.xp += Math.round(v);
    this.dayTop.xp += v;
    const b = this.level;
    for (let l = a + 1; l <= b; l++) this.levelUp(l);
  }
  private levelUp(l: number) {
    const g = this.g, news = unlocksAt(l);
    g.hud.toast(`Level ${l}`, news.length ? news.join('. ') + '.' : 'The hill knows your name a little better.', 'gold');
    g.snd.fanfare(true);
    this.onLevel.forEach((f) => f(l));
  }
  craft(t: Tree, v: number) {
    const c = this.g.save.craft, a = pointsFor(c[t]);
    c[t] += v * this.g.judge.assistMul;
    if (pointsFor(c[t]) > a) { this.g.hud.toast('Skill point', `${t[0].toUpperCase() + t.slice(1)}. Spend it in the locker.`, 'gold'); this.g.snd.chime(4); }
  }
  free(t: Tree) { return pointsFor(this.g.save.craft[t]) - this.g.save.spent[t]; }
  buySkill(id: string): boolean {
    const s = SKILLS.find((q) => q.id === id)!, sv = this.g.save, r = sv.skills[id] ?? 0;
    if (r >= s.ranks || this.free(s.tree) < 1 || sv.spent[s.tree] < s.need) return false;
    sv.skills[id] = r + 1; sv.spent[s.tree]++;
    this.apply(); this.g.persist();
    return true;
  }
  private lastWet = -1;
  applyParams() {
    const g = this.g, m = g.hero.sim;
    this.lastWet = g.snow.wet;
    Object.assign(m.p, composeParams(g.save, g.day, g.snow.wet));
  }
  apply() {
    this.applyParams();
    this.g.hero.mesh.setOutfit(this.g.save.outfit);
  }

  // ------------------------------------------------------------- goals
  emit(ev: Ev, d: any) {
    const g = this.g, s = g.save;
    this.daily.forEach((q, i) => {
      if (q.ev !== ev || s.daily.done[i]) return;
      const v = q.test(d);
      s.daily.prog[i] = q.mode === 'max' ? Math.max(s.daily.prog[i], v) : s.daily.prog[i] + v;
      if (s.daily.prog[i] >= q.goal) {
        s.daily.done[i] = true;
        this.run.goals.push(q.text);
        const all = s.daily.done.every(Boolean);
        g.hud.toast(all ? 'Mountain Report cleared' : 'Report goal done', q.text, 'gold');
        g.snd.fanfare(all);
        this.xp(140 + this.level * 10); this.cash(80 + this.level * 6);
        if (all) { this.xp(200); this.cash(150); this.stat('reports', 1); }
      }
    });
    for (const sp of SPONSORS) {
      const st = s.sponsors[sp.id];
      if (!st?.signed) continue;
      const m = this.mission(sp);
      if (!m || m.ev !== ev) continue;
      const k = `ms_${m.id}`;
      const v = m.test(d);
      if (m.id === 'g1' && v && d.peak) {
        const idx = ['hearth', 'anvil', 'halo', 'hollowback', 'thimble'].indexOf(d.peak);
        if (idx < 0) continue;
        const bit = 1 << idx, mask = s.stats.ms_g1_mask ?? 0;
        if (mask & bit) continue;
        if (s.stats.ms_g1_mask === undefined) s.stats[k] = 0;
        s.stats.ms_g1_mask = mask | bit;
      }
      if (!v) continue;
      s.stats[k] = m.mode === 'max' ? Math.max(s.stats[k] ?? 0, v) : (s.stats[k] ?? 0) + v;
      if (s.stats[k] >= m.goal) {
        st.done.push(m.id);
        this.run.goals.push(`${sp.name}: ${m.title}`);
        this.cash(m.cash); this.xp(m.cash * 0.8); s.rep += 12;
        g.hud.toast(`${sp.name}: ${m.title}`, `Paid ${m.cash}. ${this.mission(sp) ? 'Next brief is in.' : 'Contract complete.'}`, 'gold');
        g.snd.fanfare(true);
      }
    }
  }
  mission(sp: Sponsor): Mission | null { const st = this.g.save.sponsors[sp.id]; return sp.missions.find((m) => !st?.done.includes(m.id)) ?? null; }

  newDay() {
    const g = this.g, s = g.save, r = mulberry32(s.seed * 31 + s.day * 977);
    if (s.daily.day === s.day && s.daily.ids && s.daily.ids.length > 0 && s.daily.ids.every((i) => i >= 0 && i < DAILY_POOL.length)) {
      this.daily = s.daily.ids.map((i) => DAILY_POOL[i]);
    } else {
      const pool = DAILY_POOL.filter((q) => (q.level ?? 1) <= this.level && this.level - (q.level ?? 1) < 12);
      const out: Goal[] = [];
      const pickFrom = (src: Goal[]) => {
        while (out.length < 3 && src.length) {
          const q = src.splice(Math.floor(r() * src.length), 1)[0];
          if (out.includes(q)) continue;
          if (out.some((o) => o.ev === q.ev && q.ev !== 'trick' && q.ev !== 'trail')) continue;
          if (out.filter((o) => o.ev === q.ev).length > 1) continue;
          out.push(q);
        }
      };
      pickFrom(pool);
      if (out.length < 3) {
        const fallback = DAILY_POOL.filter((q) => (q.level ?? 1) <= this.level && !out.includes(q)).sort((a, b) => (b.level ?? 1) - (a.level ?? 1));
        pickFrom(fallback);
      }
      this.daily = out;
      const ids = out.map((q) => DAILY_POOL.indexOf(q));
      if (s.daily.day !== s.day) s.daily = { day: s.day, ids, prog: [0, 0, 0], done: [false, false, false] };
      else s.daily.ids = ids;
    }
    this.railsToday.clear(); this.liftsToday.clear(); this.legs.clear();
    this.flowMax = 0;
    this.topK = 0;
    this.runs = [];
    this.dayTop = { score: 0, best: null, runs: 0, xp: 0, cash: 0 };
    this.applyParams();
  }

  // ------------------------------------------------------------- runs
  beginRun() {
    const g = this.g;
    this.run = newRun();
    this.run.t0 = g.now;
    this.run.maxY = g.hero.pos.y;
    this.run.storm = g.wx.snow > 0.3;
    g.judge.resetRun();
    this.legs.clear();
    this.wasCarves = 0;
  }
  finishRun(): Ticket | null {
    const g = this.g, r = this.run;
    r.score = g.judge.score;
    r.best = g.judge.best;
    r.time = g.now - r.t0;
    r.vert = Math.max(0, r.maxY - g.hero.pos.y);
    if (r.vert < 25 && r.score < 60) { this.beginRun(); return null; }
    const x = this.g.save, storm = r.storm && x.sponsors.saltbox?.signed ? 1.25 : 1;
    const xp = Math.round((12 + r.score / 45 + r.vert * 0.12 + r.first * 0.12) * storm), cash = Math.round(6 + r.score / 130 + r.first * (x.sponsors.hollowpine?.signed ? 0.1 : 0.05));
    const t: Ticket = { run: r, xp, cash, xp0: x.xp, from: this.level, to: 0, n: ++this.dayTop.runs, record: false };
    this.stat('runs', 1); this.stat('vert', r.vert); this.stat('dist', r.dist); this.stat('air', r.airtime);
    this.emit('run', { ...r, big: r.big.size });
    this.xp(xp); this.cash(cash);
    t.to = this.level;
    t.record = this.best('run', r.score) && this.dayTop.runs > 1;
    if (r.score > this.dayTop.score) this.dayTop.score = r.score;
    if (r.best && (!this.dayTop.best || r.best.total > this.dayTop.best.total)) this.dayTop.best = r.best;
    this.runs.push(t);
    this.last = t;
    this.beginRun();
    g.persist();
    return t;
  }

  private trick(t: Judged) {
    const g = this.g, r = this.run, d: any = { ...t, feature: this.feat?.id ?? null, hold: g.hero.sim.grabTime };
    if (t.kind === 'air') { r.airs++; if (t.grab) r.grabbed++; if (t.spin >= 540) r.big.add(t.key); r.airtime += t.airTime; if (t.flips) this.stat('flips', t.flips); this.stat('spin', t.spin); }
    if (t.kind === 'rail' && t.grade === 'clean') {
      r.rails++;
      const id = t.key.replace(/^rail\d*/, '');
      const rid = g.world.rails.find((q) => t.key.endsWith(q.id))?.id ?? id;
      this.emit('rail', { id: rid, fresh: !this.railsToday.has(rid), full: t.tags.includes('Full pull') });
      this.railsToday.add(rid);
      this.stat('rails', 1);
    }
    this.craft('freestyle', 6 + t.difficulty * 5 + t.total * 2.5);
    this.stat('tricks', 1);
    if (this.best('trick', t.points)) d.record = true;
    this.best('air', t.airTime); this.best('spin', t.spin);
    if (t.kind === 'butter' || t.kind === 'air' || t.kind === 'rail') this.emit('trick', d);
    if (g.save.sponsors.mudroom?.signed) this.cash(t.points * 0.0008);
  }
  private landed(i: LandInfo) {
    const m = this.g.hero.sim, h = m.takeoff.y - m.pos.y, f = this.feat;
    this.stat('landings', 1);
    if ((f?.kind === 'drop' || (h > 3.5 && f?.kind !== 'kicker' && m.surf.powder > 0.1)) && h > 2.5) {
      this.run.drops++;
      this.stat('drops', 1);
      this.best('drop', h);
      this.craft('freeride', 24 + h * 9);
      this.g.judge.award(70 + h * 34, `${distFmt(h, this.g.save.settings.units, 1)} drop`);
      this.emit('drop', { h, id: f?.id });
    }
    if (i.grade === 'perfect' && i.airTime > 0.5) this.stat('perfect', 1);
  }

  // ------------------------------------------------------------- the hill underfoot
  update(dt: number) {
    const g = this.g;
    if (g.scene !== 'ride' || g.hero.ragOn) return;
    const m = g.hero.sim, r = this.run, v = m.speed;
    r.dist += v * dt;
    if (m.pos.y > r.maxY) r.maxY = m.pos.y;
    if (Math.abs(g.snow.wet - this.lastWet) > 0.04) this.applyParams();
    if (v > r.top) { r.top = v; const k = Math.floor(v * 3.6); if (k > this.topK) { this.topK = k; this.emit('speed', { kmh: k }); this.best('speed', v); } }
    if (g.wx.snow > 0.3) r.storm = true;
    const c = g.judge.carves;
    if (c > this.wasCarves) { r.carves = Math.max(r.carves, c); this.craft('racing', 5 + v * 0.5); this.best('carves', c); this.emit('carves', { n: c, trail: g.hud.hit?.trail.def.id }); }
    this.wasCarves = c;
    if (v > 19) this.craft('racing', dt * (v - 17) * 0.8);
    if (m.surf.powder > 0.14 && v > 5) this.craft('freeride', dt * 4);
    const ft = g.save.stats.firstTracks ?? 0;
    if (ft > this.ft) { const d = ft - this.ft; r.first += d; this.emit('first', { m: d }); this.craft('freeride', d * 0.35); }
    this.ft = ft;
    // which runs am I on, and have I ridden them end to end
    this.trailT -= dt;
    if (this.trailT > 0) return;
    this.trailT = 0.2;
    const p = m.pos, W = g.world;
    for (const t of W.trails) {
      const d = t.def, reach = d.width / 2 + (d.grade ? 26 : 46), h = W.nearestOn(t, p.x, p.z, reach), L = this.legs.get(d.id);
      if (h && Math.abs(h.off) < d.width / 2 + 3) this.mark(d.id, h.s, t.len);
      if (!L) { if (h && h.s < 130) this.legs.set(d.id, { s0: h.s, max: h.s, t: g.now, bails: 0, brush: false, top: v, score: g.judge.score, miss: 0, storm: r.storm }); continue; }
      if (!h) { L.miss += 0.2; if (L.miss > 7) this.legs.delete(d.id); continue; }
      L.miss = 0;
      if (h.s < 60 && L.max < 90) { L.t = g.now; L.score = g.judge.score; L.bails = 0; L.brush = false; }
      if (h.s > L.max) L.max = Math.min(h.s, L.max + 60);
      if (g.wx.snow > 0.3) L.storm = true;
      if (L.max > t.len - Math.min(60, t.len * 0.1)) { this.legs.delete(d.id); this.trailDone(d.id, g.now - L.t, L.bails, L.brush, g.judge.score - L.score, L.storm); }
    }
  }
  private topK = 0;
  private ft = 0;

  private trailDone(id: string, time: number, bails: number, brush: boolean, score: number, storm: boolean) {
    const g = this.g, t = g.world.trail(id), s = g.save, was = s.trails[id], peaks = new Set(Object.keys(s.trails).map((q) => g.world.trail(q).def.peak));
    const st = (s.trails[id] ??= { rides: 0, best: 0, score: 0 });
    st.rides++;
    const best = !bails && (!st.best || time < st.best);
    const had = st.best;
    if (best) st.best = time;
    st.score = Math.max(st.score, score);
    this.run.trails.push(id);
    if (!was) { g.hud.toast(t.def.name, 'First time down. It is on your map now.', 'gold'); this.xp(40 + ({ green: 0, blue: 20, black: 60, double: 120, park: 20, track: 30 } as any)[t.def.rating]); g.snd.chime(3); }
    else if (best && had) g.hud.toast(`${t.def.name}: best time`, `${(had - time).toFixed(1)} s faster`, 'gold');
    this.emit('trail', { id, time, bails, brush, rating: t.def.rating, storm, peak: t.def.peak, freshPeak: !peaks.has(t.def.peak) });
    this.onTrail.forEach((f) => f({ id, time, bails, best, score }));
  }
  private mark(id: string, s: number, len: number) {
    const n = Math.ceil(len / Progress.SEG), k = Math.floor(s / Progress.SEG);
    let b = this.explored.get(id);
    if (!b || b.length < (n + 7) >> 3) this.explored.set(id, (b = new Uint8Array((n + 7) >> 3)));
    if (b[k >> 3] & (1 << (k & 7))) return;
    b[k >> 3] |= 1 << (k & 7);
    this.g.save.explored = [...this.explored].map(([q, a]) => `${q}:${[...a].map((x) => x.toString(16).padStart(2, '0')).join('')}`).join(';');
  }
  seen(id: string, k: number) { const b = this.explored.get(id); return !!b && !!(b[k >> 3] & (1 << (k & 7))); }
  /** share of a peak's marked runs you have ridden */
  coverage(peak?: PeakId): number {
    let a = 0, n = 0;
    for (const t of this.g.world.trails) { if (peak && t.def.peak !== peak) continue; if (!peak && t.def.peak === 'thimble') continue; const N = Math.ceil(t.len / Progress.SEG); for (let k = 0; k < N; k++) { n++; if (this.seen(t.def.id, k)) a++; } }
    return n ? a / n : 0;
  }
}

export function unlocksAt(l: number): string[] {
  const o: string[] = [];
  for (const q of LIFTS) if (q.unlock?.level === l) o.push(`${q.name} opens`);
  const gr = GEAR.filter((q) => q.level === l && q.price).map((q) => q.name);
  if (gr.length) o.push(`${gr.join(', ')} in the shop`);
  const sp = SPONSORS.filter((q) => q.level === l).map((q) => q.name);
  if (sp.length) o.push(`${sp.join(', ')} wants a word`);
  void FITS; void LINES;
  return o;
}
