// Always rolling. Keeps the last few seconds of the rider's body, cuts clips
// out of it, plays them back through filmer cameras and records them to video.
import { Matrix4, Vector3 } from 'three/webgpu';
import type { Game, System } from './game.ts';
import { NB } from '../render/skeleton.ts';
import { clamp, damp, lerp, smooth } from '../core/math.ts';
import type { Judged } from './tricks.ts';
import type { Outfit } from '../render/riderMesh.ts';
import type { BoardArt } from '../render/boardArt.ts';
import type { ClipTape } from './tape.ts';

export const FPS = 30;
const RING = FPS * 20;
const MATS = NB + 1;
const FI = MATS * 12 + 8;

export interface Clip {
  id: string; kind: 'trick' | 'slam' | 'line'; name: string; score: number; day: number; season: number; hour: number; place: string; n: number; mark: number; pos: Float32Array; data: Int16Array; outfit: Outfit; art: BoardArt; ns: number; wx: { cloud: number; snow: number; fog: number }; tape?: ClipTape;
}
const bone = new Matrix4(), inv = new Matrix4(), tmp = new Vector3();

export class Replay implements System {
  g: Game;
  private pos = new Float32Array(RING * 3);
  private data = new Int16Array(RING * FI);
  private head = 0;
  private count = 0;
  private acc = 0;
  private pending: { at: number; tail: number; kind: Clip['kind']; name: string; score: number; mark: number } | null = null;
  clips: Clip[] = [];
  slams: Clip[] = [];
  private slamNow: { t: number; spin: number; v: number; h: number; name: string } | null = null;
  playing: { list: Clip[]; i: number; t: number; loop: boolean; shot: number; done?: () => void; onClip?: (c: Clip, i: number) => void; rate: number; speed: number } | null = null;
  ready: Promise<void>;
  recorder: MediaRecorder | null = null;

  constructor(g: Game) {
    this.g = g;
    const on = g.judge.onTrick;
    g.judge.onTrick = (t) => { on(t); this.trick(t); };
    g.hooks.bail.push((cause, v) => { this.slamNow = { t: 0, spin: 0, v, h: 0, name: slamName(cause, v) }; });
    g.hooks.getUp.push(() => this.keepSlam());
    this.ready = this.load();
  }

  /** The tumble is over: keep it if it was a good one. */
  keepSlam() {
    const s = this.slamNow;
    this.slamNow = null;
    if (!s || s.t < 0.8) return;
    const pts = Math.round(s.v * 14 + s.t * 60 + s.spin * 16 + s.h * 40);
    this.cut('slam', s.name, pts, Math.min(5.2, s.t + 2.4), Math.min(4, s.t));
  }
  /** a copy of the last `sec` seconds, oldest first */
  last(sec: number): Pick<Clip, 'pos' | 'data' | 'n'> {
    const n = Math.min(this.count, Math.round(sec * FPS)), pos = new Float32Array(n * 3), data = new Int16Array(n * FI), s = this.head - n;
    for (let i = 0; i < n; i++) { const j = (s + i + RING) % RING; pos.set(this.pos.subarray(j * 3, j * 3 + 3), i * 3); data.set(this.data.subarray(j * FI, j * FI + FI), i * FI); }
    return { pos, data, n };
  }
  /** forget the last `sec` seconds: they did not happen */
  drop(sec: number) {
    const n = Math.min(this.count, Math.round(sec * FPS));
    this.head = (this.head - n + RING) % RING;
    this.count -= n;
    this.pending = null;
  }

  // ------------------------------------------------------------- recording
  update(dt: number) {
    const g = this.g, h = g.hero;
    if (g.scene !== 'ride' || dt <= 0) return;
    if (this.slamNow) {
      if (!h.ragOn && h.sim.mode !== 'bail') this.slamNow = null;
      else { const s = this.slamNow, R = h.rag; s.t += dt; s.spin += R.speed * dt * 0.25; s.h = Math.max(s.h, h.com.y - g.world.heightAt(h.com.x, h.com.z) - 0.8); }
    }
    this.acc = Math.min(this.acc + dt, 4 / FPS);
    while (this.acc >= 1 / FPS) {
      this.acc -= 1 / FPS;
      this.snap();
      const p = this.pending;
      if (p && --p.tail <= 0) { this.pending = null; this.cut(p.kind, p.name, p.score, p.at, p.mark); }
    }
  }
  private snap() {
    const h = this.g.hero, i = this.head, D = this.data, r = h.mesh.root, e = r.elements, o = i * FI, m = h.sim;
    this.pos[i * 3] = e[12]; this.pos[i * 3 + 1] = e[13]; this.pos[i * 3 + 2] = e[14];
    inv.copy(r).setPosition(0, 0, 0);
    for (let b = 0; b < MATS; b++) {
      bone.multiplyMatrices(inv, b < NB ? h.mesh.rig.bones[b] : h.mesh.rig.board);
      const q = bone.elements, k = o + b * 12;
      for (let c = 0; c < 4; c++) for (let a = 0; a < 3; a++) D[k + c * 3 + a] = clamp(q[c * 4 + a] * (c === 3 ? 6000 : 16000), -32767, 32767);
    }
    const k = o + MATS * 12;
    D[k] = m.edge * 10000; D[k + 1] = m.skid * 10000; D[k + 2] = m.carve * 10000; D[k + 3] = m.surf.powder * 10000; D[k + 4] = h.ragOn ? 2 : m.mode === 'snow' ? 1 : 0; D[k + 5] = m.yaw * 5000; D[k + 6] = m.sink * 10000; D[k + 7] = h.mesh.dust.value * 10000;
    this.head = (i + 1) % RING;
    this.count = Math.min(RING, this.count + 1);
  }

  private trick(t: Judged) {
    if (t.kind === 'butter' || t.total < 3.2) return;
    const back = clamp((t.airTime || 1.2) + 2.2, 3, 7);
    const score = Math.round(t.total * 100);
    if (this.pending && this.pending.score > score) return;
    this.pending = { at: back + 1.9, tail: Math.round(1.9 * FPS), kind: 'trick', name: t.name, score, mark: 1.9 };
  }
  /** Keep the last `sec` seconds. `mark` = how long ago the moment was. */
  cut(kind: Clip['kind'], name: string, score: number, sec: number, mark: number) {
    const g = this.g, n = Math.min(this.count, Math.round(sec * FPS));
    if (n < FPS) return;
    const pool = kind === 'slam' ? this.slams : this.clips, cap = kind === 'slam' ? 6 : 10;
    if (pool.length >= cap && score <= Math.min(...pool.map((c) => c.score))) return;
    const pos = new Float32Array(n * 3), data = new Int16Array(n * FI), s = this.head - n;
    for (let i = 0; i < n; i++) { const j = (s + i + RING) % RING; pos.set(this.pos.subarray(j * 3, j * 3 + 3), i * 3); data.set(this.data.subarray(j * FI, j * FI + FI), i * FI); }
    const hit = g.hud.hit;
    const c: Clip = { id: `${g.save.day}_${Math.floor(g.now * 10)}_${kind}`, kind, name, score, day: g.save.day, season: g.day.season, hour: g.hour, place: hit?.trail.def.name ?? 'Off piste', n, mark: Math.max(0, n - Math.round(mark * FPS)), pos, data, outfit: { ...g.save.outfit }, art: { ...g.save.art }, ns: g.hero.ns, wx: { cloud: g.wx.cloud, snow: g.wx.snow, fog: g.wx.fog }, tape: g.tape.forClip(pos[0], pos[2], n, FPS) };
    pool.push(c);
    pool.sort((a, b) => b.score - a.score);
    for (const d of pool.splice(cap)) this.del(d.id);
    this.put(c);
  }
  slamOfDay(): Clip | null { return this.slams.filter((c) => c.day === this.g.save.day)[0] ?? null; }

  // ------------------------------------------------------------- storage
  private db: IDBDatabase | null = null;
  private load(): Promise<void> {
    return new Promise((res) => {
      if (typeof indexedDB === 'undefined') return res();
      let r: IDBOpenDBRequest;
      try { r = indexedDB.open('coldsmoke', 1); } catch { return res(); }
      r.onupgradeneeded = () => { r.result.createObjectStore('clips', { keyPath: 'id' }); r.result.createObjectStore('ghosts', { keyPath: 'id' }); };
      r.onerror = () => res();
      r.onsuccess = () => {
        this.db = r.result;
        const q = this.db.transaction('clips').objectStore('clips').getAll();
        q.onerror = () => res();
        q.onsuccess = () => {
          for (const c of q.result as Clip[]) { if (c.data.length !== c.n * FI) continue; (c.kind === 'slam' ? this.slams : this.clips).push(c); }
          this.clips.sort((a, b) => b.score - a.score); this.slams.sort((a, b) => b.score - a.score);
          res();
        };
      };
    });
  }
  private put(c: Clip) { try { this.db?.transaction('clips', 'readwrite').objectStore('clips').put(c); } catch { /* storage full: the clip lives until the tab closes */ } }
  private del(id: string) { try { this.db?.transaction('clips', 'readwrite').objectStore('clips').delete(id); } catch { /* ignore */ } }
  wipe(kind?: 'slam'): Promise<void> {
    const list = kind ? this.slams : [...this.clips, ...this.slams];
    this.slams = [];
    if (!kind) this.clips = [];
    if (!this.db || !list.length) return Promise.resolve();
    return new Promise((res) => {
      try {
        const tx = this.db!.transaction('clips', 'readwrite'), st = tx.objectStore('clips');
        for (const c of list) st.delete(c.id);
        tx.oncomplete = () => res();
        tx.onerror = () => res();
        tx.onabort = () => res();
      } catch { res(); }
    });
  }

  // ------------------------------------------------------------- playback
  play(list: Clip[], o: { loop?: boolean; done?: () => void; onClip?: (c: Clip, i: number) => void } = {}) {
    const g = this.g;
    if (!list.length) { o.done?.(); return; }
    this.playing = { list, i: -1, t: 0, loop: !!o.loop, shot: 0, done: o.done, onClip: o.onClip, rate: 1, speed: 1 };
    this.back = this.back ?? { scene: g.scene, hour: g.save.hour, x: g.hero.pos.x, z: g.hero.pos.z, yaw: g.hero.yaw, cam: g.camera, wx: g.wxHold };
    g.scene = 'cut';
    g.camera = (dt) => this.cam(dt);
    g.hero.puppet = () => this.puppet();
    g.hero.tracksOn = false;
    g.crowd.on = false; g.crowd.clear();
    this.next();
  }
  private back: { scene: Game['scene']; hour: number; x: number; z: number; yaw: number; cam: Game['camera']; wx: Game['wxHold'] } | null = null;
  get savedHour(): number | undefined { return this.back?.hour; }
  stop() {
    const g = this.g, b = this.back;
    if (!this.playing) return;
    this.playing = null;
    this.back = null;
    g.tape.play(null);
    g.hero.puppet = null;
    g.hero.tracksOn = true;
    g.crowd.on = true;
    g.hero.mesh.setOutfit(g.save.outfit); g.hero.mesh.setArt(g.save.art);
    if (b) { g.scene = b.scene; g.save.hour = b.hour; g.camera = b.cam; g.wxHold = b.wx; g.wxT = 0; g.hero.place(b.x, b.z, b.yaw); g.cam.snap(g.hero); }
  }
  private next() {
    const P = this.playing!, g = this.g;
    P.i++;
    if (P.i >= P.list.length) { if (P.loop) P.i = 0; else { const d = P.done; P.done = undefined; d?.(); if (this.playing === P) P.i = P.list.length - 1; return; } }
    const c = P.list[P.i];
    P.t = 0; P.shot = -1;
    g.save.hour = c.hour;
    g.wxHold = { cloud: c.wx.cloud, snow: c.wx.snow, fog: c.wx.fog };
    g.wxT = 0;
    g.hero.mesh.setOutfit(c.outfit); g.hero.mesh.setArt(c.art);
    P.onClip?.(c, P.i);
    this.frame(c, 0);
    this.cam(0);
  }
  frame(c: Pick<Clip, 'pos' | 'data' | 'n'>, t: number, quiet = false) {
    const h = this.g.hero, f = clamp(t * FPS, 0, c.n - 1.001), i = Math.floor(f), u = f - i, A = i * FI, B = A + FI, D = c.data, m = h.sim, M = h.mesh;
    const P = (k: number) => lerp(c.pos[i * 3 + k], c.pos[i * 3 + 3 + k], u);
    const x = P(0), y = P(1), z = P(2);
    M.root.makeTranslation(x, y, z);
    for (let b = 0; b < MATS; b++) {
      const e = (b < NB ? M.rig.bones[b] : M.rig.board).elements, k = b * 12;
      for (let q = 0; q < 4; q++) for (let a = 0; a < 3; a++) e[q * 4 + a] = lerp(D[A + k + q * 3 + a], D[B + k + q * 3 + a], u) / (q === 3 ? 6000 : 16000);
      e[3] = e[7] = e[11] = 0; e[15] = 1;
    }
    const k = MATS * 12, S = (j: number, s = 10000) => D[A + k + j] / s;
    m.vel.x = (c.pos[i * 3 + 3] - c.pos[i * 3]) * FPS; m.vel.y = (c.pos[i * 3 + 4] - c.pos[i * 3 + 1]) * FPS; m.vel.z = (c.pos[i * 3 + 5] - c.pos[i * 3 + 2]) * FPS;
    m.speed = Math.hypot(m.vel.x, m.vel.y, m.vel.z);
    m.edge = S(0); m.skid = S(1); m.carve = S(2); m.surf.powder = S(3); m.yaw = S(5, 5000); m.sink = S(6);
    const md = D[A + k + 4];
    m.mode = md === 1 ? 'snow' : 'air';
    const gy = this.g.world.heightAt(x, z);
    h.pos.set(x, md === 2 ? gy : y, z); h.com.set(x, y + (md === 2 ? 0 : 0.75), z);
    m.pos.x = x; m.pos.y = h.pos.y; m.pos.z = z;
    h.fwd.set(Math.sin(m.yaw), 0, -Math.cos(m.yaw)); h.up.set(0, 1, 0);
    M.dust.value = S(7);
    M.commit();
    if (!quiet && md === 2 && y - gy < 0.7 && m.speed > 2 && Math.random() < 0.6) h.burst(this.g.spray, x, gy, z, 1.4, 0.8, 3);
  }
  private puppet() {
    const P = this.playing;
    if (!P) return;
    this.frame(P.list[P.i], P.t);
    this.g.tape.play(P.list[P.i], P.t * FPS);
  }
  private eye = new Vector3();
  private aim = new Vector3();
  private shots: { a: number; eye: Vector3; follow: boolean; side: number }[] = [];
  /** Filmer cameras: a long lens by the lip, then a low one at the landing. */
  private plan(c: Clip) {
    const w = this.g.world, at = (i: number, o: Vector3) => o.set(c.pos[clamp(i, 0, c.n - 1) * 3], c.pos[clamp(i, 0, c.n - 1) * 3 + 1], c.pos[clamp(i, 0, c.n - 1) * 3 + 2]);
    const dir = (i: number) => { const a = at(i - 6, new Vector3()), b = at(i + 6, new Vector3()).sub(a); b.y = 0; return b.lengthSq() < 0.01 ? new Vector3(0, 0, 1) : b.normalize(); };
    const side = c.id.charCodeAt(c.id.length - 6) % 2 ? 1 : -1;
    const spot = (i: number, ahead: number, out: number, up: number, sd: number) => { const p = at(i, new Vector3()), d = dir(i); p.addScaledVector(d, ahead); p.x += -d.z * out * sd; p.z += d.x * out * sd; p.y = Math.max(w.heightAt(p.x, p.z) + up, p.y * 0 + w.heightAt(p.x, p.z) + up); return p; };
    const mk = c.mark;
    this.shots = c.kind === 'slam'
      ? [{ a: 0, eye: spot(Math.max(0, mk - 6), 9, 6.5, 1.4, side), follow: false, side }, { a: Math.min(c.n - 20, mk + 34), eye: spot(Math.min(c.n - 1, mk + 60), 5, 5, 1, -side), follow: false, side }]
      : [{ a: 0, eye: new Vector3(), follow: true, side }, { a: Math.max(12, mk - 52), eye: spot(Math.max(0, mk - 14), 1, 9.5, 1.1, side), follow: false, side }, { a: Math.min(c.n - 14, mk + 26), eye: new Vector3(), follow: true, side: -side }];
  }
  private cam(real: number) {
    const P = this.playing, g = this.g, C = g.eng.camera, h = g.hero;
    if (!P) return;
    const c = P.list[P.i];
    if (P.shot < 0) { this.plan(c); }
    if (real > 0 && !g.paused) {
      // slow down through the moment itself
      const d = (P.t * FPS - c.mark) / FPS, sl = c.kind === 'slam' ? smooth(0.9, 0, Math.abs(d - 0.3)) : smooth(1.0, 0.2, Math.abs(d + 0.45));
      P.speed = lerp(1, 0.4, sl);
      P.t += real * P.speed * P.rate;
      if (P.t * FPS >= c.n - 1) { this.next(); return; }
    }
    const f = P.t * FPS;
    let s = 0;
    while (s < this.shots.length - 1 && f >= this.shots[s + 1].a) s++;
    // the hill got in the way: cut to the next angle early
    if (P.shot > s) s = P.shot;
    if (!this.shots[s].follow && s < this.shots.length - 1 && this.hidden(this.shots[s].eye, h.com)) s++;
    const cut = s !== P.shot;
    P.shot = s;
    const S = this.shots[s];
    tmp.copy(h.com);
    if (S.follow) {
      const v = h.sim.vel, l = Math.hypot(v.x, v.z) || 1, ux = v.x / l, uz = v.z / l;
      const e = new Vector3(h.com.x - ux * 3.6 - uz * 2.3 * S.side, h.com.y + 0.35, h.com.z - uz * 3.6 + ux * 2.3 * S.side);
      e.y = Math.max(e.y, g.world.heightAt(e.x, e.z) + 0.6);
      if (cut) this.eye.copy(e); else this.eye.lerp(e, damp(7, real));
    } else { this.eye.copy(S.eye); this.eye.y = Math.max(this.eye.y, g.world.heightAt(S.eye.x, S.eye.z) + 0.5); }
    if (cut) this.aim.copy(tmp); else this.aim.lerp(tmp, damp(12, real));
    C.position.copy(this.eye);
    C.up.set(0, 1, 0);
    C.lookAt(this.aim);
    const D = this.eye.distanceTo(this.aim), fov = S.follow ? 62 : clamp((Math.atan(2.6 / Math.max(2, D)) * 360) / Math.PI, 14, 60);
    C.fov = cut ? fov : lerp(C.fov, fov, damp(5, real));
    C.updateProjectionMatrix();
    g.eng.focus.copy(h.pos);
  }

  private hidden(a: Vector3, b: Vector3): boolean {
    const w = this.g.world;
    for (let i = 1; i < 14; i++) { const k = i / 14; if (w.heightAt(lerp(a.x, b.x, k), lerp(a.z, b.z, k)) > lerp(a.y, b.y, k) - 0.05) return true; }
    return false;
  }

  // ------------------------------------------------------------- video
  get canFilm() { return typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype; }
  /** Record the picture with sound until the returned stop is called. `over` paints titles onto each frame. */
  film(over?: (x: CanvasRenderingContext2D, w: number, h: number) => void): (() => Promise<File | null>) | null {
    if (!this.canFilm) return null;
    const g = this.g, cv = document.createElement('canvas'), src = g.canvas, k = Math.min(1, 1280 / src.width);
    cv.width = Math.round((src.width * k) / 2) * 2; cv.height = Math.round((src.height * k) / 2) * 2;
    const x = cv.getContext('2d', { alpha: false })!;
    const paint = () => { x.drawImage(src, 0, 0, cv.width, cv.height); over?.(x, cv.width, cv.height); };
    paint();
    const st = (cv as any).captureStream(30) as MediaStream, A = g.snd.tap();
    if (A) for (const t of A.stream.getAudioTracks()) st.addTrack(t);
    const type = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    if (!type) return null;
    const rec = new MediaRecorder(st, { mimeType: type, videoBitsPerSecond: 7_000_000 }), parts: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    rec.start(500);
    this.recorder = rec;
    g.hooks.post.push(paint);
    return () => new Promise((res) => {
      const at = g.hooks.post.indexOf(paint);
      if (at >= 0) g.hooks.post.splice(at, 1);
      rec.onstop = () => { this.recorder = null; const ext = type.includes('mp4') ? 'mp4' : 'webm'; res(parts.length ? new File(parts, `cold-smoke.${ext}`, { type: type.split(';')[0] }) : null); };
      if (rec.state === 'inactive') { res(null); return; }
      rec.stop();
    });
  }
}

/** Share sheet on phones, a download everywhere else. */
export async function shareFile(f: File, title: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const n = navigator as any;
  if (n.canShare?.({ files: [f] }) && matchMedia('(pointer: coarse)').matches) {
    try { await n.share({ files: [f], title }); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f);
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  return 'saved';
}

function slamName(cause: string, v: number): string {
  const big = v > 16, L: Record<string, string[]> = {
    edge: ['The Scorpion', 'Edge of Regret', 'Heel-side Haymaker'], tree: ['Tree Hugger', 'Bark at the Moon', 'A Pine Romance'], landing: ['Flat Landing Society', 'The Accordion', 'Gravity Wins Again'],
    rotation: ['Almost A Trick', 'One-eighty Too Few', 'The Unfinished Sentence'], rail: ['Steel Kiss', 'The Clothes Horse', 'Railroaded'], rock: ['Core Shot', 'Geology Lesson'], nosedive: ['Submarine', 'The Lawn Dart', 'Tip Drill'], object: ['Right Of Way', 'Hello, Lift Tower'], slide: ['Swept Off My Feet'],
  };
  const a = L[cause] ?? ['Yard Sale'];
  return big && Math.random() < 0.4 ? 'Full Yard Sale' : a[Math.floor(Math.random() * a.length)];
}
