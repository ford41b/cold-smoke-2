// People. Rivals sit down next to you and talk, strangers offer opinions, and
// brands get in touch when they have seen enough.
import type { Game, System } from './game.ts';
import { RIVALS, SPONSORS, rival, type Rival } from './content.ts';
import { DEFAULT_OUTFIT } from '../render/riderMesh.ts';
import { strangerOutfit } from './crowd.ts';

const STRANGERS = [
  'They rebuilt Big Kicker overnight. It throws you now.',
  'My legs gave up two runs ago. Nobody has told my friends.',
  'See the flags at the top of the trees? Somebody is keeping time in there.',
  'If the light goes flat, stay near the trees. You can see the bumps.',
  'I lost my goggles off this chair last year. If you find them, they are yours.',
  'Patrol says the bowl sits on something soft today. I am going to believe them.',
  'Put your weight on the front foot. Trust me. I read it on a mug.',
  'Corduroy first, coffee second. That is the order.',
  'Somebody told me there is a fifth peak. Somebody also told me he was a dentist.',
  'The left side of Lantern holds snow longer. Do not tell the left side I told you.',
  'Ice sounds like a zipper. If you hear a zipper, stay off your edges.',
  'You can hear the cats at night from the village. Like whales, but grumpier.',
  'My son is in that ski school line. The one going the other way.',
  'After a storm they open Tongs and Eclipse. Bring somebody who knows you.',
];
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)];

export class Social implements System {
  g: Game;
  who: Rival | null = null;
  private plan: { at: number; who: string; text: string }[] = [];
  private t = 0;
  private told = new Set<string>();
  duelT = 0;
  duelist: { r: Rival; trail: string } | null = null;

  constructor(g: Game) {
    this.g = g;
    g.lifts.onBoard.push((r) => this.board(r.l.def.id, r.l.gear?.seats ?? 0, r.l.def.kind, r.len));
    g.lifts.onTop.push((r) => {
      this.plan = [];
      const w = this.who;
      this.who = null;
      if (w && !g.locked) {
        const open = r.l.def.serves.map((s) => g.world.trail(s)).filter((t) => t.def.rating !== 'park' && t.def.rating !== 'track' && (!t.def.stormOnly || g.day.stormOpen));
        const t = open[Math.floor(Math.random() * Math.min(2, open.length))];
        if (t) { this.duelist = { r: w, trail: t.def.id }; this.duelT = 14; }
      }
    });
    g.prog.onLevel.push(() => this.offers());
    this.offers();
  }

  private board(id: string, seats: number, kind: string, len: number) {
    const g = this.g, L = g.lifts;
    this.plan = []; this.t = 0; this.who = null; this.duelist = null;
    g.prompt('duel', null);
    this.offers();
    if (kind === 'tbar' || (seats < 2 && kind !== 'gondola')) return;
    if (len < 40) return;
    const roll = Math.random(), first = !g.save.stats.lifts || g.save.stats.lifts < 3;
    if (!first && roll < 0.42) {
      const fit = RIVALS.filter((r) => !(id === 'carpet')), r = fit[(g.save.stats.lifts + Math.floor(Math.random() * 2)) % fit.length], q = (g.save.rivals[r.id] ??= { met: 0, beat: 0, lost: 0 });
      this.who = r;
      L.setMate(0, kind === 'gondola' ? 1 : seats >= 4 ? 2 : 1, { ...DEFAULT_OUTFIT, ...r.o });
      const said = new Set<string>(), line = (a: string[]) => { const f = a.filter((x) => !said.has(x) && !this.told.has(x)), t = pick(f.length ? f : a); said.add(t); this.told.add(t); if (this.told.size > 30) this.told.clear(); return t; };
      this.plan.push({ at: 2.5, who: r.name, text: q.met === 0 ? `${line(r.lines.hi)}` : line(r.lines.hi) });
      q.met++;
      let at = 10;
      while (at < Math.min(len - 14, 75)) { this.plan.push({ at, who: r.name, text: line(r.lines.chat) }); at += 15 + Math.random() * 6; }
      if (len > 34) this.plan.push({ at: Math.min(len - 9, at + 2), who: r.name, text: pick(['Race you down. Loser buys the cocoa.', 'First to the bottom. Go when I go. Or before. You will need it.', 'One run. You and me. Bring your edges.']) });
      return;
    }
    if (seats >= 4 || kind === 'gondola') {
      if (roll < 0.86) L.setMate(0, kind === 'gondola' ? 1 : 2, strangerOutfit(Math.floor(Math.random() * 900)));
      if (seats >= 4 && roll > 0.6 && roll < 0.8) L.setMate(1, 3, strangerOutfit(Math.floor(Math.random() * 900)));
    } else if (roll < 0.7) L.setMate(0, 1, strangerOutfit(Math.floor(Math.random() * 900)));
    if (roll < 0.74) this.plan.push({ at: 7 + Math.random() * 6, who: 'Stranger', text: pick(STRANGERS) });
  }

  update(dt: number) {
    const g = this.g;
    if (g.scene === 'lift') {
      this.t += dt;
      const n = this.plan[0];
      if (n && this.t > n.at) {
        this.plan.shift();
        g.hud.say(n.who, n.text);
        this.babble(n.who, n.text);
        g.lifts.mateLook[0] = 0.9;
      }
      g.lifts.mateLook[0] *= 1 - Math.min(1, dt * 0.12);
      return;
    }
    if (this.duelT > 0 && g.scene === 'ride') {
      this.duelT -= dt;
      const d = this.duelist;
      if (this.duelT <= 0 || g.locked || g.events.trial || !d) { g.prompt('duel', null); this.duelT = 0; return; }
      const t = g.world.trail(d.trail);
      g.prompt('duel', `Race ${d.r.name.split(' ')[0]} down ${t.def.name}`, () => { g.prompt('duel', null); this.duelT = 0; g.fade(() => g.events.contest('boardercross', { duel: d.r.id, trail: d.trail })); }, 'flag');
    }
  }
  /** a voice made of tones: pitch belongs to the person, rhythm to the words */
  private babble(who: string, text: string) {
    const g = this.g, base = { 'Juno Vance': 240, 'Bram Tolliver': 120, 'Wren Okoro': 205, 'Dax Fennimore': 168 }[who] ?? 180, n = Math.min(22, Math.round(text.length / 5));
    for (let i = 0; i < n; i++) { const f = base * (0.88 + ((text.charCodeAt((i * 5) % text.length) * 7) % 30) / 100) * (i === n - 1 ? 0.85 : 1); g.snd.tone('triangle', f, f * 0.94, 0.028, 0.01, 0.075, i * 0.105); }
  }

  // ------------------------------------------------------------- sponsors
  offers() {
    const g = this.g, s = g.save;
    for (const p of SPONSORS) {
      if (s.sponsors[p.id] || g.level() < p.level || s.rep < p.rep) continue;
      s.sponsors[p.id] = { rep: 0, done: [], signed: false };
      g.hud?.toast(`${p.name} wants a word`, 'They left a message. It is in Career.', 'gold');
    }
  }
  get waiting() { return SPONSORS.filter((p) => this.g.save.sponsors[p.id] && !this.g.save.sponsors[p.id].signed); }
  sign(id: string) {
    const g = this.g, s = g.save, p = SPONSORS.find((q) => q.id === id)!;
    s.sponsors[id].signed = true;
    const gift: Record<string, string[]> = { mudroom: ['noodle'], hollowpine: ['longshadow'], plumb: ['level'], saltbox: ['fit_ice'], ninth: ['regular'], grayling: ['heirloom'] };
    for (const q of gift[id] ?? []) if (!s.owned.includes(q)) s.owned.push(q);
    if (id === 'ninth' && !s.arts.regular) {
      s.arts.regular = { seed: 99, style: 8, a: 0x161a1e, b: 0xe8641b, c: 0xf4e8c8, brand: 'NINTH CHAIR', text: (s.name || 'LOCAL').toUpperCase(), stickers: 0 };
    }
    g.prog.cash(100); g.prog.apply();
    g.snd.fanfare(true);
    g.persist();
    return p;
  }
  record(id: string) { return this.g.save.rivals[id] ?? { met: 0, beat: 0, lost: 0 }; }
  static name(id: string) { return rival(id).name; }
}
