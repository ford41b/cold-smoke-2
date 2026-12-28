// Ghosts: a run boiled down to a few kilobytes. Your own best is kept per
// trail or line; a friend's comes in through a link, no accounts anywhere.
import type { Game } from './game.ts';
import { Actor } from './actor.ts';
import { clamp, lerp, wrapPi } from '../core/math.ts';

const HZ = 5;
export interface Ghost { id: string; who: string; time: number; jacket: number; pants: number; b: Uint8Array }
/** 7 bytes a sample: dx, dz (dm), height above snow, yaw, edge, flip, flags */
const S = 7;

export class GhostRecorder {
  private b: number[] = [];
  private acc = 1;
  private lx = 0;
  private lz = 0;
  x0 = 0;
  z0 = 0;
  start(g: Game) { this.b = []; this.acc = 1; this.x0 = this.lx = Math.round(g.hero.pos.x * 10); this.z0 = this.lz = Math.round(g.hero.pos.z * 10); }
  step(g: Game, dt: number) {
    this.acc += dt * HZ;
    if (this.acc < 1 || this.b.length > S * HZ * 420) return;
    this.acc -= 1;
    const h = g.hero, m = h.sim, x = Math.round(h.pos.x * 10), z = Math.round(h.pos.z * 10), dx = clamp(x - this.lx, -127, 127), dz = clamp(z - this.lz, -127, 127);
    this.lx += dx; this.lz += dz;
    const y = clamp(Math.round((h.pos.y - g.world.heightAt(h.pos.x, h.pos.z)) * 10), 0, 255), tau = Math.PI * 2;
    this.b.push(dx + 128, dz + 128, y, Math.round((((m.yaw % tau) + tau) % tau) / tau * 255), Math.round(clamp(m.edge / 1.3, -1, 1) * 127) + 128, Math.round((((m.flip % tau) + tau) % tau) / tau * 255), (m.mode === 'air' ? 1 : 0) | (h.ragOn ? 2 : 0) | (m.switchStance ? 4 : 0) | (m.grab << 3));
  }
  done(g: Game, id: string, time: number): Ghost {
    const head = [this.x0 & 255, this.x0 >> 8, this.z0 & 255, this.z0 >> 8];
    return { id, who: g.save.name, time, jacket: g.save.outfit.jacket, pants: g.save.outfit.pants, b: Uint8Array.from([...head, ...this.b]) };
  }
}

const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 4096) s += String.fromCharCode(...u.subarray(i, i + 4096)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const un64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function pipe(u: Uint8Array, k: 'C' | 'D'): Promise<Uint8Array> {
  const t: any = k === 'C' ? new CompressionStream('deflate-raw') : new DecompressionStream('deflate-raw');
  return new Uint8Array(await new Response(new Blob([u as BlobPart]).stream().pipeThrough(t)).arrayBuffer());
}
export async function encodeGhost(g: Ghost): Promise<string> {
  const z = typeof CompressionStream !== 'undefined' ? await pipe(g.b, 'C') : null;
  const meta = [g.id, encodeURIComponent(g.who.slice(0, 18)), Math.round(g.time * 100).toString(36), g.jacket.toString(36), g.pants.toString(36), z ? 'z' : 'r'].join('~');
  return `${meta}~${b64(z ?? g.b)}`;
}
export async function decodeGhost(s: string): Promise<Ghost | null> {
  try {
    const p = s.split('~');
    if (p.length !== 7) return null;
    const raw = un64(p[6]), b = p[5] === 'z' ? await pipe(raw, 'D') : raw, time = parseInt(p[2], 36) / 100;
    if (b.length < 4 + S * 4 || (b.length - 4) % S || b.length > 20000 || !(time > 1 && time < 3600)) return null;
    // a name is only ever shown as text
    return { id: p[0].replace(/[^a-z_0-9]/g, ''), who: decodeURIComponent(p[1]).replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 18) || 'A friend', time, jacket: parseInt(p[3], 36) & 0xffffff, pants: parseInt(p[4], 36) & 0xffffff, b };
  } catch { return null; }
}
export function saveGhost(g: Ghost) { try { localStorage.setItem('coldsmoke.ghost.' + g.id, JSON.stringify({ ...g, b: b64(g.b) })); } catch { /* full: the time still counts */ } }
export function loadGhost(id: string): Ghost | null { try { const s = localStorage.getItem('coldsmoke.ghost.' + id); if (!s) return null; const o = JSON.parse(s); return { ...o, b: un64(o.b) }; } catch { return null; } }

export class GhostRider {
  g: Game;
  a: Actor;
  d: Ghost;
  n: number;
  private X: Float32Array;
  private Z: Float32Array;
  t = 0;
  dist = 0;
  constructor(g: Game, d: Ghost) {
    this.g = g;
    this.d = d;
    this.a = new Actor(g.world, g.snow, { outfit: { ...g.save.outfit, jacket: d.jacket, pants: d.pants, accent: 0xffffff }, art: { seed: 3, style: 7, a: d.jacket, b: 0xffffff, c: 0xffffff, brand: '' } }, 0.42);
    this.a.tracksOn = false;
    this.n = (d.b.length - 4) / S;
    this.X = new Float32Array(this.n); this.Z = new Float32Array(this.n);
    let x = d.b[0] | (d.b[1] << 8), z = d.b[2] | (d.b[3] << 8);
    for (let i = 0; i < this.n; i++) { x += d.b[4 + i * S] - 128; z += d.b[5 + i * S] - 128; this.X[i] = x / 10; this.Z[i] = z / 10; }
    g.eng.scene.add(this.a.mesh.group);
    this.set(0, 0);
  }
  get over() { return this.t * HZ >= this.n - 1; }
  /** Move to a time on the run. */
  set(t: number, dt: number) {
    this.t = t;
    const f = clamp(t * HZ, 0, this.n - 1.001), i = Math.floor(f), u = f - i, b = this.d.b, A = 4 + i * S, B = A + S, m = this.a.sim, w = this.g.world, tau = Math.PI * 2;
    // smooth through the samples
    const cr = (P: Float32Array) => { const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[Math.min(this.n - 1, i + 1)], p3 = P[Math.min(this.n - 1, i + 2)]; return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u); };
    const x = cr(this.X), z = cr(this.Z), ya = (b[A + 3] / 255) * tau, yb = (b[B + 3] / 255) * tau, fl = (b[A + 5] / 255) * tau, fb = (b[B + 5] / 255) * tau, flags = b[A + 6];
    const j = Math.min(this.n - 1, i + 1);
    m.pos.x = x; m.pos.z = z; m.pos.y = w.heightAt(x, z) + lerp(b[A + 2], b[B + 2], u) / 10;
    m.vel.x = (this.X[j] - this.X[i]) * HZ; m.vel.z = (this.Z[j] - this.Z[i]) * HZ; m.vel.y = 0;
    m.speed = Math.hypot(m.vel.x, m.vel.z);
    m.yaw = ya + wrapPi(yb - ya) * u;
    m.edge = lerp(b[A + 4] - 128, b[B + 4] - 128, u) / 127 * 1.3;
    m.flip = fl + wrapPi(fb - fl) * u;
    m.mode = flags & 1 ? 'air' : 'snow';
    m.airTime = flags & 1 ? m.airTime + dt : 0;
    m.switchStance = !!(flags & 4);
    m.grab = flags >> 3; m.grabBlend = m.grab ? 1 : 0;
    m.leg = flags & 1 ? 0.72 : 0.86 - Math.abs(m.edge) * 0.16;
    m.com = { x, y: m.pos.y + m.leg, z };
    w.normalAt(x, z, 1.2, m.n);
    (this.a as any).take((this.a as any).cur); Object.assign((this.a as any).prev, (this.a as any).cur); (this.a as any).interp(1);
    this.a.animate(Math.max(dt, 0.0001));
  }
  show(v: boolean) { this.a.mesh.group.visible = v; }
  dispose() { this.g.eng.scene.remove(this.a.mesh.group); }
}
