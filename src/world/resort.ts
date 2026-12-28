// Where the man-made things stand: buildings, towers, signs, ropes, parked
// machines. Pure data plus the collision lookup the board uses.
import { LAKE, type Rating } from './layout.ts';
import type { World, TrailLine } from './world.ts';
import { mulberry32 } from '../core/noise.ts';

export type BuildKind = 'lodge' | 'shop' | 'chalet' | 'cafe' | 'patrol' | 'hut' | 'yurt' | 'school' | 'midlodge' | 'hangar';
export interface Building { id: string; kind: BuildKind; name: string; x: number; z: number; yaw: number; w: number; d: number; h: number; wall: number; roof: number; pitch: number; sign?: string }

/** yaw 0 faces north, toward the hill */
export const BUILDINGS: Building[] = [
  { id: 'lodge', kind: 'lodge', name: 'Hearthstone Lodge', x: 2905, z: 5178, yaw: 0, w: 46, d: 17, h: 8.4, wall: 0x6d4a30, roof: 0x3a4448, pitch: 0.75, sign: 'Hearthstone Lodge' },
  { id: 'rental', kind: 'shop', name: 'Board Shed', x: 2852, z: 5180, yaw: 0, w: 20, d: 12, h: 5.2, wall: 0x8c3b2a, roof: 0x33393c, pitch: 0.7, sign: 'Board Shed' },
  { id: 'cafe', kind: 'cafe', name: 'Tin Lantern Cafe', x: 3044, z: 5181, yaw: 0, w: 16, d: 11, h: 4.6, wall: 0xb58a3c, roof: 0x30373a, pitch: 0.8, sign: 'Tin Lantern Cafe' },
  { id: 'grayling', kind: 'shop', name: 'Grayling & Sons', x: 2957, z: 5184, yaw: 0, w: 13, d: 10, h: 6.4, wall: 0x35576a, roof: 0x2f3538, pitch: 0.95, sign: 'Grayling & Sons' },
  { id: 'school', kind: 'school', name: 'Cub School', x: 3158, z: 5128, yaw: -0.2, w: 13, d: 8, h: 3.8, wall: 0xc9742c, roof: 0x3a4145, pitch: 0.7, sign: 'Cub School' },
  { id: 'patrol', kind: 'patrol', name: 'Ski Patrol', x: 3204, z: 5172, yaw: 0, w: 15, d: 10, h: 5, wall: 0x44525a, roof: 0x8c1f22, pitch: 0.7, sign: 'Ski Patrol' },
  { id: 'hangar', kind: 'hangar', name: 'Kestrel Heli', x: 3148, z: 5190, yaw: 0, w: 18, d: 12, h: 6, wall: 0x59656b, roof: 0x2c3336, pitch: 0.3, sign: 'Kestrel Heli' },
  { id: 'ch1', kind: 'chalet', name: 'Row House', x: 2995, z: 5190, yaw: 0, w: 11, d: 10, h: 7.6, wall: 0x7a5232, roof: 0x333b3f, pitch: 1 },
  { id: 'ch2', kind: 'chalet', name: 'Row House', x: 3011, z: 5191, yaw: 0, w: 10, d: 10, h: 6.6, wall: 0x9c9384, roof: 0x3b3230, pitch: 1.05 },
  { id: 'ch3', kind: 'chalet', name: 'Row House', x: 3076, z: 5188, yaw: 0.06, w: 12, d: 10, h: 7.2, wall: 0x3f5a4a, roof: 0x343c40, pitch: 0.95 },
  { id: 'ch4', kind: 'chalet', name: 'Row House', x: 3094, z: 5194, yaw: -0.05, w: 11, d: 9, h: 6.2, wall: 0x7d4a36, roof: 0x30383b, pitch: 1 },
  { id: 'ch5', kind: 'chalet', name: 'Creek House', x: 3244, z: 5186, yaw: 0.2, w: 12, d: 10, h: 6.4, wall: 0x6b5038, roof: 0x353d41, pitch: 0.95 },
  { id: 'ch6', kind: 'chalet', name: 'Creek House', x: 2824, z: 5193, yaw: -0.1, w: 11, d: 9, h: 6.8, wall: 0x54646b, roof: 0x3a3230, pitch: 1 },
  { id: 'midway', kind: 'midlodge', name: 'Midway House', x: 2768, z: 3478, yaw: 0.1, w: 30, d: 13, h: 6, wall: 0x5d4230, roof: 0x34403f, pitch: 0.7, sign: 'Midway House' },
  { id: 'hut_hearth', kind: 'hut', name: 'Hearth Patrol Hut', x: 1993, z: 3628, yaw: -1.9, w: 7, d: 5.4, h: 3, wall: 0x6a2c22, roof: 0x3a4246, pitch: 0.8, sign: 'Patrol' },
  { id: 'hut_anvil', kind: 'hut', name: 'Anvil Patrol Hut', x: 3458, z: 2654, yaw: 0.6, w: 7.5, d: 5.6, h: 3, wall: 0x6a2c22, roof: 0x3a4246, pitch: 0.8, sign: 'Patrol' },
  { id: 'hut_halo', kind: 'hut', name: 'Halo Warming Hut', x: 2430, z: 2512, yaw: 2.4, w: 10, d: 7, h: 3.4, wall: 0x5a4a38, roof: 0x3a4246, pitch: 0.8, sign: 'Halo Hut' },
  { id: 'hut_north', kind: 'hut', name: 'Northlight Cabin', x: 3594, z: 1420, yaw: -0.5, w: 9, d: 6.5, h: 3.2, wall: 0x4a5a58, roof: 0x3a4246, pitch: 0.85, sign: 'Northlight' },
  { id: 'yurt', kind: 'yurt', name: 'Kestrel Yurt', x: 4425, z: 3222, yaw: 0, w: 8, d: 8, h: 2.4, wall: 0xb9a57e, roof: 0x8f8367, pitch: 0.6, sign: 'Lake Yurt' },
  { id: 'cabin', kind: 'chalet', name: 'The Lost Cabin', x: 4655, z: 3206, yaw: 1.2, w: 7, d: 6, h: 3.2, wall: 0x4d3a2a, roof: 0x3d3a34, pitch: 1.1 },
];

export const PARKING = { x: 2742, z: 5172, w: 96, d: 44 };
export const HELIPAD = { x: 3110, z: 5168 };

/** An ice tunnel under the seracs at the head of the lake, and a rock arch below the Thimble. */
export const CAVES = [
  { id: 'blue_room', name: 'The Blue Room', x: 4590, z: 3006, yaw: 2.42, len: 46, r: 6.2, ice: true },
  { id: 'throat', name: 'The Throat', x: 5075, z: 4040, yaw: -1.96, len: 34, r: 6.5, ice: false },
];
/** 0 in the open, 1 well inside a cave */
export function inCave(x: number, z: number): number {
  let k = 0;
  for (const c of CAVES) {
    const dx = x - c.x, dz = z - c.z, fx = Math.sin(c.yaw), fz = -Math.cos(c.yaw), u = Math.abs(dx * fx + dz * fz), v = Math.abs(-dx * fz + dz * fx);
    if (v < c.r + 1) k = Math.max(k, Math.min(1, Math.max(0, (c.len / 2 + 1 - u) / 5)));
  }
  return k;
}

export interface SignPost { x: number; z: number; yaw: number; arms: { trail?: string; text: string; rating: Rating | null; dir: number; closed?: boolean }[] }
export interface RopeLine { id: string; pts: [number, number][]; storm?: string }
export interface Disc { x: number; z: number; r: number; y: number; h: number; soft?: boolean }
interface Obb { x: number; z: number; c: number; s: number; hw: number; hd: number; y: number; h: number }

const GC = 32;

export class Resort {
  w: World;
  signs: SignPost[] = [];
  ropes: RopeLine[] = [];
  private discs = new Map<number, Disc[]>();
  private boxes: Obb[] = [];
  /** moving people, refreshed by the crowd */
  people: Disc[] = [];
  onPerson: ((d: Disc) => void) | null = null;

  constructor(w: World) {
    this.w = w;
    for (const b of BUILDINGS) this.boxes.push({ x: b.x, z: b.z, c: Math.cos(b.yaw), s: Math.sin(b.yaw), hw: b.w / 2 + 0.3, hd: b.d / 2 + 0.3, y: w.heightAt(b.x, b.z) - 2, h: b.h + 8 });
    for (const l of w.lifts) for (const t of l.towers) if (l.def.kind !== 'heli') this.disc({ x: t[0], z: t[1], r: l.def.kind === 'tram' ? 1.6 : 0.55, y: t[2] - 2, h: t[3] - t[2] + 2 });
    this.placeSigns();
    this.placeRopes();
  }

  disc(d: Disc) {
    for (let j = Math.floor((d.z - d.r - 1) / GC); j <= Math.floor((d.z + d.r + 1) / GC); j++)
      for (let i = Math.floor((d.x - d.r - 1) / GC); i <= Math.floor((d.x + d.r + 1) / GC); i++) {
        const k = j * 4096 + i;
        let a = this.discs.get(k);
        if (!a) this.discs.set(k, (a = []));
        a.push(d);
      }
  }

  hit(x: number, y: number, z: number, r: number): { nx: number; nz: number; depth: number; soft?: boolean } | null {
    const L = this.discs.get(Math.floor(z / GC) * 4096 + Math.floor(x / GC));
    if (L) for (const d of L) {
      const dx = x - d.x, dz = z - d.z, q = dx * dx + dz * dz, R = d.r + r;
      if (q < R * R && y > d.y - 0.5 && y < d.y + d.h) { const l = Math.sqrt(q) || 0.01; return { nx: dx / l, nz: dz / l, depth: R - l, soft: d.soft }; }
    }
    for (const b of this.boxes) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx) + Math.abs(dz) > 60 || y > b.y + b.h) continue;
      const u = dx * b.c + dz * b.s, v = -dx * b.s + dz * b.c, pu = b.hw + r - Math.abs(u), pv = b.hd + r - Math.abs(v);
      if (pu <= 0 || pv <= 0) continue;
      const su = Math.sign(u) || 1, sv = Math.sign(v) || 1;
      return pu < pv ? { nx: b.c * su, nz: b.s * su, depth: pu } : { nx: -b.s * sv, nz: b.c * sv, depth: pv };
    }
    for (const d of this.people) {
      const dx = x - d.x, dz = z - d.z, q = dx * dx + dz * dz, R = d.r + r;
      if (q < R * R && y < d.y + 1.6 && y > d.y - 1) { const l = Math.sqrt(q) || 0.01; this.onPerson?.(d); return { nx: dx / l, nz: dz / l, depth: (R - l) * 0.5, soft: true }; }
    }
    return null;
  }

  /** Every place where a run begins gets a post; so does every lift top. */
  private placeSigns() {
    const w = this.w;
    const posts: SignPost[] = [];
    const near = (x: number, z: number, r: number) => posts.find((p) => Math.hypot(p.x - x, p.z - z) < r);
    for (const t of w.trails) {
      if (t.def.peak === 'thimble') continue;
      const p = t.at(16, 0), d = t.def;
      let post = near(p.x, p.z, 34);
      if (!post) {
        const q = t.at(20, -(d.width / 2 + 1.2));
        // reads to someone riding down toward it
        post = { x: q.x, z: q.z, yaw: Math.atan2(-q.fx, -q.fz), arms: [] };
        posts.push(post);
      }
      post.arms.push({ trail: d.id, text: d.name, rating: d.rating, dir: 1 });
      // forks part-way down another run
      for (const u of w.trails) {
        if (u === t) continue;
        const h = w.nearestOn(u, p.x, p.z, 40);
        if (!h || h.s < 90 || h.s > u.len - 60) continue;
        const q = u.at(h.s - 26, Math.sign(h.off || 1) * (u.def.width / 2 + 1));
        if (near(q.x, q.z, 22)) continue;
        posts.push({ x: q.x, z: q.z, yaw: Math.atan2(-q.fx, -q.fz), arms: [{ trail: d.id, text: d.name, rating: d.rating, dir: Math.sign(h.off || 1) }, { trail: u.def.id, text: u.def.name, rating: u.def.rating, dir: -Math.sign(h.off || 1) }] });
      }
    }
    // long runs repeat their own name
    for (const t of w.trails) if (t.def.grade) for (let s = 520; s < t.len - 200; s += 620) {
      const q = t.at(s, t.def.width / 2 + 1);
      if (!near(q.x, q.z, 60)) posts.push({ x: q.x, z: q.z, yaw: Math.atan2(-q.fx, -q.fz), arms: [{ trail: t.def.id, text: t.def.name, rating: t.def.rating, dir: 0 }] });
    }
    for (const p of posts) { if (p.arms.length > 5) p.arms.length = 5; this.disc({ x: p.x, z: p.z, r: 0.1, y: w.heightAt(p.x, p.z), h: 3 }); }
    this.signs = posts;
  }

  private placeRopes() {
    const w = this.w;
    const across = (t: TrailLine, s: number, storm?: string) => {
      const n = Math.max(4, Math.round(t.def.width / 5)), pts: [number, number][] = [];
      for (let i = 0; i <= n; i++) { const q = t.at(s, (i / n - 0.5) * (t.def.width + 14)); pts.push([q.x, q.z]); }
      this.ropes.push({ id: t.def.id, pts, storm });
    };
    for (const t of w.trails) if (t.def.stormOnly) across(t, 26, t.def.id);
    // catch lines on the outside of cat-track corners and above steep edges
    const rnd = mulberry32(88);
    for (const t of w.trails) {
      if (!t.def.grade || t.def.rating === 'park' || t.def.id === 'cub_meadow') continue;
      let run: [number, number][] = [];
      const flush = () => { if (run.length > 3) this.ropes.push({ id: t.def.id + '_edge', pts: run }); run = []; };
      for (let s = 60; s < t.len - 40; s += 7) {
        const k = t.curvature(s), side = -Math.sign(k), q = t.at(s, side * (t.def.width / 2 + 2.4)), o = t.at(s, side * (t.def.width / 2 + 26));
        const fall = w.baseH(q.x, q.z) - w.baseH(o.x, o.z);
        if (Math.abs(k) > 0.0055 && fall > 8.5 && w.treeDensity(q.x, q.z) < 0.5 && run.length < 16) run.push([q.x, q.z]); else flush();
      }
      flush();
      void rnd;
    }
    void LAKE;
  }
}
