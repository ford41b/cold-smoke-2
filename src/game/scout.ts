// Lost things on the hill, and what you can pick out from the chair.
import { Mesh, Vector3 } from 'three/webgpu';
import type { Game, System } from './game.ts';
import { FINDS, LINES, type Find } from './content.ts';
import { lineKnown } from './events.ts';
import { Solid, solid } from '../render/solid.ts';
import { Puff } from '../render/particles.ts';
import { lerp } from '../core/math.ts';
import { distFmt } from '../ui/dom.ts';

export interface Target { kind: 'line' | 'find' | 'pin'; id: string; name: string; x: number; y: number; z: number }
const MAX_PINS = 12;

export class Scout implements System {
  g: Game;
  private items: { f: Find; m: Mesh; y: number }[] = [];
  private T = 0;
  target: Target | null = null;
  private dir = new Vector3();
  private seen = new Set<string>();

  constructor(g: Game) {
    this.g = g;
    for (const f of FINDS) {
      const y = g.world.heightAt(f.x, f.z), m = new Mesh(model(f), solid());
      m.position.set(f.x, y, f.z);
      m.rotation.y = (f.x * 7 + f.z * 3) % 6.28;
      m.visible = false;
      g.eng.scene.add(m);
      this.items.push({ f, m, y });
    }
  }
  count(kind?: Find['kind']) { return FINDS.filter((f) => (!kind || f.kind === kind) && this.g.save.found.includes(f.id)).length; }

  update(dt: number) {
    const g = this.g, p = g.hero.pos;
    this.T -= dt;
    if (g.scene === 'lift') { this.fromLift(dt); return; }
    this.target = null;
    if (g.scene === 'ride') for (const o of this.items) {
      if (!o.m.visible) continue;
      const d = Math.hypot(p.x - o.f.x, p.z - o.f.z);
      if (d < 2.9 && p.y - o.y < 2.6 && !g.hero.ragOn) this.take(o.f);
      else if (d < 90 && Math.random() < dt * 1.6) g.spray.emit(o.f.x + (Math.random() - 0.5) * 0.5, o.y + 1.2 + Math.random() * 0.6, o.f.z + (Math.random() - 0.5) * 0.5, 0, 0.25, 0, 0.8, 0.05, 0.5, Puff.Grain);
    }
    if (this.T > 0) return;
    this.T = 0.4;
    this.refreshVis();
  }

  private refreshVis() {
    const g = this.g, c = g.eng.camera.position;
    for (const o of this.items) o.m.visible = !g.save.found.includes(o.f.id) && (c.x - o.f.x) ** 2 + (c.z - o.f.z) ** 2 < 620 * 620;
  }

  private take(f: Find) {
    const g = this.g, s = g.save;
    s.found.push(f.id);
    s.pins = s.pins.filter((q) => q.id !== f.id);
    this.items.find((o) => o.f === f)!.m.visible = false;
    g.snd.chime(5); g.hap.impact(0.3);
    g.hud.toast(f.name, f.text, 'gold');
    g.prog.xp(f.kind === 'part' ? 160 : 70); g.prog.cash(f.kind === 'part' ? 0 : 45);
    g.prog.emit('find', { id: f.id, kind: f.kind });
    if (f.kind === 'part' && this.count('part') === 3 && !s.flags.includes('secretLift')) {
      s.flags.push('secretLift');
      g.snd.fanfare(true);
      g.hud.toast('The Forgotten Single', 'Token, logbook, key. There is a hut past the Lake Yurt with a very old chair in it.', 'gold');
    }
    g.persist();
  }

  // ------------------------------------------------------------- from the chair
  private clear(x: number, y: number, z: number): boolean {
    const c = this.g.eng.camera.position, w = this.g.world;
    for (let i = 1; i < 16; i++) { const k = i / 16; if (w.heightAt(lerp(c.x, x, k), lerp(c.z, z, k)) > lerp(c.y, y, k) + 0.4) return false; }
    return true;
  }
  private fromLift(dt: number) {
    void dt;
    if (this.T > 0) return;
    this.T = 0.15;
    this.refreshVis();
    const g = this.g, c = g.eng.camera, f = this.dir.set(0, 0, -1).transformDirection(c.matrixWorld);
    let best: Target | null = null, bs = 0;
    const test = (kind: Target['kind'], id: string, name: string, x: number, z: number, far: number, cone: number) => {
      const y = g.world.heightAt(x, z) + 1, dx = x - c.position.x, dy = y - c.position.y, dz = z - c.position.z, d = Math.hypot(dx, dy, dz);
      if (d > far) return;
      const k = (dx * f.x + dy * f.y + dz * f.z) / d;
      if (k < cone || k < bs) return;
      if (!this.clear(x, y, z)) return;
      bs = k; best = { kind, id, name, x, y, z };
    };
    const onSecret = g.lifts.ride?.l.def.id === 'thimble_single';
    for (const l of LINES) if (!lineKnown(g, l) && (l.id !== 'stash' || onSecret)) for (const p of l.pts) test('line', l.id, l.name, p[0], p[1], 900, 0.955);
    for (const o of FINDS) if (!g.save.found.includes(o.id) && !this.seen.has(o.id)) test('find', o.id, o.kind === 'goggles' ? 'something shiny' : o.kind === 'sign' ? 'an old sign' : 'something odd', o.x, o.z, 400, 0.965);
    this.target = best;
  }
  /** Mark whatever is in the middle of the view. */
  mark(): boolean {
    const g = this.g, s = g.save, t = this.target;
    if (t?.kind === 'line') {
      s.spotted.push(t.id);
      const l = LINES.find((q) => q.id === t.id)!;
      g.hud.toast(`Spotted: ${l.name}`, `${l.text} Gold flags mark the start.`, 'gold');
      g.snd.chime(4); g.prog.xp(30); g.persist();
      this.target = null;
      return true;
    }
    if (t) {
      this.seen.add(t.id);
      this.pin(t.x, t.z, t.id);
      g.hud.toast('Marked on your map', `${t.name[0].toUpperCase()}${t.name.slice(1)}, ${distFmt(Math.hypot(t.x - g.hero.pos.x, t.z - g.hero.pos.z), g.save.settings.units)} away.`, 'gold');
      this.target = null;
      return true;
    }
    // nothing named there: pin the snow you are looking at
    const c = g.eng.camera.position, f = this.dir.set(0, 0, -1).transformDirection(g.eng.camera.matrixWorld);
    for (let d = 8; d < 1400; d *= 1.035) {
      const x = c.x + f.x * d, z = c.z + f.z * d;
      if (g.world.heightAt(x, z) > c.y + f.y * d) { this.pin(x, z); g.hud.note('Pinned on the map'); g.snd.tick(); return true; }
    }
    return false;
  }
  pin(x: number, z: number, id?: string) {
    const P = this.g.save.pins;
    if (id && P.some((q) => q.id === id)) return;
    P.push({ x: Math.round(x), z: Math.round(z), ...(id ? { id } : {}) });
    while (P.length > MAX_PINS) P.shift();
    this.g.persist();
  }
}

function model(f: Find) {
  const s = new Solid();
  if (f.kind === 'goggles') {
    const c = [0xd8842a, 0xc9d4d8, 0xd8567a, 0x35a8c8][Number(f.id.slice(1)) % 4];
    s.paint(0xc9a860, { snow: 0.05 }).tube(0.022, 0.016, 1.75, 6);
    s.push().move(0, 1.6, 0.03).tilt(0.2, 0.18).paint(0x14181b, { snow: 0.05 }).box(0.27, 0.15, 0.1, -0.075).paint(c, { gloss: 1, snow: 0, glow: 0.15 }).push().move(0, 0, 0.04).box(0.24, 0.12, 0.05, -0.06).pop().paint(0xe8641b, { snow: 0 }).push().move(0, -0.02, -0.09).box(0.25, 0.05, 0.02).pop().pop();
    s.paint(0xe8641b, { snow: 0 }).push().move(0.1, 1.42, 0).box(0.2, 0.05, 0.012).pop();
  } else if (f.kind === 'sign') {
    s.paint(0x6b5138, { snow: 0.3 }).push().move(-0.5, -0.3, 0).tube(0.05, 0.045, 1.7, 6).pop().push().move(0.5, -0.3, 0).tube(0.05, 0.045, 1.5, 6).pop();
    s.push().move(0, 0.92, 0.05).tilt(-0.08, 0.07).paint(0x8a6a45, { snow: 0.5 }).box(1.35, 0.2, 0.05).push().move(0, 0.22, 0).box(1.3, 0.2, 0.05).pop().paint(0xe9dfc4, { snow: 0 });
    for (let i = 0; i < 6; i++) s.push().move(-0.48 + i * 0.19, 0.25, 0.03).box(0.1, 0.12, 0.012).pop();
    s.pop();
  } else {
    s.paint(0x7f878a, { snow: 0.5 });
    for (let i = 0; i < 5; i++) s.push().move((i % 3) * 0.16 - 0.16, i * 0.17, (i % 2) * 0.12 - 0.06).turn(i * 1.3).box(0.5 - i * 0.07, 0.17, 0.42 - i * 0.06).pop();
    s.paint(0xd9a83c, { gloss: 1, glow: 0.5, snow: 0 }).push().move(0, 0.95, 0).turn(0.6).tilt(1.4).tube(0.11, 0.11, 0.03, 12).pop();
  }
  return s.build();
}
