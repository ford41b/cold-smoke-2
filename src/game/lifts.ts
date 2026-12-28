// Getting up the hill: lines, loading, the seated ride, wind holds, last chair.
import { Matrix4, Mesh, Vector3 } from 'three/webgpu';
import type { Game } from './game.ts';
import { LiftView, type LiftLine } from '../render/liftView.ts';
import { RiderMesh, type Outfit } from '../render/riderMesh.ts';
import { Folk } from '../render/folk.ts';
import { Solid, solid } from '../render/solid.ts';
import { HELIPAD } from '../world/resort.ts';
import { CLOSE, CLOCK, OPEN } from './day.ts';
import { hash2 } from '../core/noise.ts';
import { clamp, clamp01, damp, lerp, smooth, wrapPi } from '../core/math.ts';

export interface Ride { l: LiftLine; i: number; seat: number; t: number; len: number; s: number; done: boolean; stop: number; stopped: number; last: boolean; tower: number }
const V = () => new Vector3();
const m1 = new Matrix4(), m2 = new Matrix4(), m3 = new Matrix4();

export class Lifts {
  g: Game;
  view: LiftView;
  ride: Ride | null = null;
  look = { yaw: 0, pitch: 0 };
  private climb = 0;
  private mates: RiderMesh[] = [];
  mateSeat: (number | null)[] = [null, null];
  private q: Folk;
  private qs: Folk;
  private qT = 0;
  heli = new Mesh();
  private rotor = new Mesh();
  private wasHour = 0;
  onBoard: ((r: Ride) => void)[] = [];
  onTop: ((r: Ride) => void)[] = [];
  /** the last lift the hero got off: where "again" returns to */
  lastLift = '';
  held = new Map<string, boolean>();
  private eye = V();
  private shakeT = 0;
  private hum = 0;

  constructor(g: Game) {
    this.g = g;
    this.view = new LiftView(g.world);
    g.eng.scene.add(this.view.group);
    this.q = new Folk('stand', false, 90, 21);
    this.qs = new Folk('stand', true, 110, 22);
    g.eng.scene.add(this.q.mesh, this.qs.mesh);
    for (const l of this.view.lines) if (l.def.kind === 'gondola' || l.def.kind === 'tram') void l;
    this.makeHeli();
    for (let k = 0; k < 2; k++) {
      const r = new RiderMesh({ outfit: { jacket: [0x2f6f73, 0x7a2f45][k], pants: [0x3d3a34, 0x22303a][k], pattern: k * 2, head: k ? 'beanie' : 'helmet' }, art: { seed: 31 + k, style: 2 + k, a: 0x20303c, b: 0xd9b13b, c: 0xe6d9bd, brand: 'VESPER' } });
      r.group.visible = false;
      g.eng.scene.add(r.group);
      this.mates.push(r);
    }
  }

  // ------------------------------------------------------------- state of each lift
  unlocked(id: string): boolean {
    const l = this.view.line(id), u = l.def.unlock;
    if (!u) return true;
    if (u.flag) return this.g.save.flags.includes(u.flag);
    return this.g.level() >= (u.level ?? 0);
  }
  /** null when you can ride it, otherwise the reason on the board */
  closed(id: string): string | null {
    const l = this.view.line(id), h = this.g.hour, u = l.def.unlock;
    if (!this.unlocked(id)) return u?.flag ? 'Rusted shut' : `Opens at level ${u!.level}`;
    if (l.def.kind === 'hike') return h > 15.2 ? 'Too late in the day' : null;
    if (h >= CLOSE) return 'Closed for the day';
    if (this.held.get(id)) return 'On wind hold';
    if (l.def.kind === 'heli' && this.g.day.danger >= 5) return 'Grounded: avalanche danger';
    return null;
  }
  ridden(id: string) { return this.g.save.lifts.includes(id); }
  busy(): number {
    const h = this.g.hour, d = this.g.day;
    const c = 0.25 + 0.55 * Math.exp(-(((h - 10.6) / 1.1) ** 2)) + 0.5 * Math.exp(-(((h - 13.6) / 1.2) ** 2));
    return clamp01((h > CLOSE ? 0 : h < OPEN + 0.1 ? 0.3 : c) * (d.powderDay ? 1.35 : d.weekday >= 5 ? 1.2 : 0.85) * (d.kind === 'storm' || d.kind === 'fog' ? 0.55 : 1));
  }
  /** minutes in line */
  wait(id: string): number {
    const l = this.view.line(id);
    if (l.def.kind === 'hike' || l.def.kind === 'heli') return 0;
    const pop = { hearth_quad: 1, gondola: 1.2, anvil_express: 0.8, tram: 1.3, halo_quad: 0.6, tbar: 0.3, carpet: 0.2, northlight: 0.35, old_flint: 0.25, thimble_single: 0 }[id] ?? 0.4;
    return Math.max(0, Math.round((this.busy() - 0.35) * 12 * pop));
  }
  rideTime(id: string): number {
    const l = this.view.line(id);
    if (l.def.kind === 'tram') return ((l.rope!.up * 1.5) / l.def.speed) * 0.9;
    if (l.def.kind === 'hike') return 26;
    return (l.rope ? l.rope.up : l.len) / l.def.speed;
  }

  // ------------------------------------------------------------- boarding
  private near(): LiftLine | null {
    const p = this.g.hero.pos;
    let best: LiftLine | null = null, bd = 1e9;
    for (const l of this.view.lines) {
      const b = l.def.kind === 'heli' ? [HELIPAD.x, HELIPAD.z] : l.def.bottom, d = Math.hypot(p.x - b[0], p.z - b[1]);
      const r = l.def.kind === 'carpet' ? 11 : l.def.kind === 'hike' || l.def.kind === 'single' ? 13 : 21;
      if (d < r && d < bd) { bd = d; best = l; }
    }
    return best;
  }
  nearLift: LiftLine | null = null;

  board(id: string) {
    const g = this.g, l = this.view.line(id), why = this.closed(id);
    if (why || this.ride) return;
    const w = this.wait(id);
    g.fade(() => {
      if (this.ride) return;
      if (w > 0) { g.save.hour = Math.max(g.save.hour, Math.min(CLOSE - 0.02, g.save.hour + w / 60)); g.hud.toast(`${w} min in line`, l.def.name); }
      let i = 0;
      if (l.rope && l.def.kind !== 'tram') {
        // the carrier now coming round the bottom wheel
        let best = 1e9;
        for (let k = 0; k < l.count; k++) { const s = (l.t + (k / l.count) * l.rope.len) % l.rope.len, d = Math.abs(s - 3); if (d < best) { best = d; i = k; } }
        l.t -= ((l.t + (i / l.count) * l.rope.len) % l.rope.len) - 3;
      } else if (l.def.kind === 'tram') { l.t = 60; i = 0; }
      const n = l.gear?.seats ?? 0;
      this.ride = { l, i, seat: n >= 4 ? 1 : 0, t: 0, len: this.rideTime(id), s: 0, done: false, stop: Math.random() < (l.def.kind === 'double' || l.def.kind === 'single' ? 0.5 : 0.22) ? lerp(0.25, 0.7, Math.random()) : -1, stopped: 0, last: g.hour > CLOSE - 0.42, tower: 0 };
      this.look.yaw = 0; this.look.pitch = 0;
      g.scene = 'lift';
      g.seated = true;
      g.input.enabled = false;
      g.input.lookOn = true;
      g.input.clear();
      g.hero.sim.mode = 'held';
      g.hero.ragOn = false;
      if (!this.ridden(id)) { g.save.lifts.push(id); g.hud.toast(l.def.name, 'You can fast travel to the top from the map now.', 'gold'); }
      g.snd.clunk(1);
      g.hap.impact(0.2);
      g.stat('lifts', 1);
      for (const f of this.onBoard) f(this.ride);
      g.camera = (dt) => this.cam(dt);
      this.place(0);
    });
  }

  /** Jump to the top; the clock keeps honest time. */
  skip() {
    const r = this.ride;
    if (!r || r.done) return;
    this.g.fade(() => {
      if (!this.ride) return;
      this.g.save.hour = Math.max(this.g.save.hour, Math.min(CLOSE + 0.3, this.g.save.hour + Math.max(0, r.len - r.t) * CLOCK * 0.6));
      this.unload();
    });
  }

  /** Put the hero down at a lift's top (fast travel and unloading). */
  arrive(id: string, speed = 2.6) {
    const g = this.g, l = this.view.line(id), tr = l.def.serves.map((s) => g.world.trail(s)).filter((t) => !t.def.stormOnly || g.day.stormOpen);
    let x = l.def.top[0] + l.dx * 9, z = l.def.top[1] + l.dz * 9;
    const t = tr[0] ?? g.world.trail(l.def.serves[0]);
    const a = t.at(14);
    if (Math.hypot(a.x - l.def.top[0], a.z - l.def.top[1]) < 70) { x = lerp(x, t.at(3).x, 0.55); z = lerp(z, t.at(3).z, 0.55); }
    g.hero.place(x, z, Math.atan2(a.x - x, -(a.z - z)), speed);
    g.cam.snap(g.hero);
    this.lastLift = id;
    g.save.at = id;
  }

  /** Leave the chair without arriving: menus and fast travel. */
  abandon() {
    const r = this.ride, g = this.g;
    if (!r) return;
    r.done = true; r.l.running = true;
    this.ride = null;
    this.mateSeat = [null, null];
    for (const m of this.mates) m.group.visible = false;
    g.hero.seat = null; g.seated = false; g.camera = null; g.input.lookOn = false;
    g.hud.hush();
  }

  private unload() {
    const g = this.g, r = this.ride!;
    r.done = true;
    this.ride = null;
    this.mateSeat = [null, null];
    for (const m of this.mates) m.group.visible = false;
    g.hero.seat = null;
    g.hero.mesh.group.visible = true;
    g.camera = null;
    g.scene = 'ride';
    g.seated = false;
    g.input.enabled = true;
    g.input.lookOn = false;
    g.input.clear();
    g.hud.hush();
    r.l.running = true;
    this.arrive(r.l.def.id);
    g.snd.clunk(0.7);
    if (r.last) { g.award('Last chair', 250); g.stat('lastChair', 1); }
    for (const f of this.onTop) f(r);
    g.persist();
  }

  // ------------------------------------------------------------- the ride
  private place(dt: number) {
    const g = this.g, r = this.ride!, l = r.l, h = g.hero, k = l.def.kind;
    if (l.rope && l.gear) {
      const c = this.view.carrierAt(l, r.i, m1);
      r.s = k === 'tram' ? c.k : clamp01(c.s / l.rope.up);
      if (k === 'tbar') {
        const e = m1.elements, x = e[12] - l.dx * 1.6 + l.rx * 0.36, z = e[14] - l.dz * 1.6 + l.rz * 0.36;
        this.carry(x, z, Math.atan2(l.dx, -l.dz), l.def.speed * l.run, dt);
        return;
      }
      h.mesh.group.visible = k !== 'tram';
      const sx = k === 'gondola' ? -0.45 : ((l.gear.seats - 1) / 2 - r.seat) * l.gear.pitch;
      h.seat = m2.copy(m1).multiply(new Matrix4().makeTranslation(sx, k === 'gondola' ? 0.5 : 0, k === 'gondola' ? -0.72 : 0));
      if (k === 'gondola') h.seat.multiply(new Matrix4().makeRotationY(0));
      const e = h.seat.elements;
      h.sim.pos.x = e[12]; h.sim.pos.z = e[14]; h.sim.pos.y = e[13];
      h.pos.set(e[12], e[13], e[14]);
      // neighbours on the same chair
      this.mates.forEach((m, j) => {
        const s = this.mateSeat[j];
        m.group.visible = s !== null && k !== 'tram';
        if (s === null) return;
        m.root.copy(m1).multiply(new Matrix4().makeTranslation(k === 'gondola' ? 0.45 : ((l.gear!.seats - 1) / 2 - s) * l.gear!.pitch, k === 'gondola' ? 0.5 : 0, k === 'gondola' ? -0.72 : 0));
        m.pose.seat = 1; m.pose.time = this.view.time + j * 7; m.pose.look = this.mateLook[j]; m.pose.ns = j ? -1 : 1;
        m.rig.solve(m.pose, dt);
        m.commit();
      });
      return;
    }
    if (k === 'carpet') { const d = r.t * l.def.speed; r.s = clamp01(d / (l.len - 2)); this.carry(l.def.bottom[0] + l.dx * d, l.def.bottom[1] + l.dz * d, Math.atan2(l.dx, -l.dz) - 1.2, 0, dt); return; }
    if (k === 'hike') {
      r.s = clamp01(r.t / r.len);
      const d = r.s * l.len, x = l.def.bottom[0] + l.dx * d, z = l.def.bottom[1] + l.dz * d;
      this.carry(x, z, Math.atan2(l.dx, -l.dz), 2.2, dt);
      h.sim.skate = 1;
      return;
    }
    if (k === 'heli') {
      r.s = clamp01(r.t / r.len);
      const u = r.s, e = u * u * (3 - 2 * u), x = lerp(HELIPAD.x, l.def.top[0], e), z = lerp(HELIPAD.z, l.def.top[1], e);
      let hi = 0;
      for (const o of [-0.06, 0, 0.06, 0.12]) { const q = clamp01(e + o); hi = Math.max(hi, g.world.baseH(lerp(HELIPAD.x, l.def.top[0], q), lerp(HELIPAD.z, l.def.top[1], q))); }
      const y0 = g.world.baseH(HELIPAD.x, HELIPAD.z), y = lerp(y0 + 1.5, Math.max(hi + 46, lerp(y0, l.ty, e) + 60), smooth(0, 0.16, u)) * 1;
      const end = smooth(0.88, 1, u), yy = lerp(y, l.ty + 2.4, end);
      this.heliY += (yy - this.heliY) * (dt === 0 ? 1 : damp(1.6, dt));
      const bank = Math.sin(r.t * 0.35) * 0.06, nose = -0.12 * smooth(0, 0.2, u) * (1 - end);
      this.heli.visible = true;
      this.heli.matrixAutoUpdate = false;
      this.heli.matrix.makeRotationFromEuler(new (this.heli.rotation.constructor as any)(-nose, Math.atan2(l.dx, l.dz), bank, 'YXZ')).setPosition(x, this.heliY, z);
      this.heli.matrixWorldNeedsUpdate = true;
      h.seat = m2.copy(this.heli.matrix).multiply(new Matrix4().makeTranslation(1.15, 0.42, 0.35)).multiply(new Matrix4().makeRotationY(Math.PI / 2 - 0.35));
      const q = h.seat.elements;
      h.sim.pos.x = q[12]; h.sim.pos.z = q[14]; h.pos.set(q[12], q[13], q[14]);
    }
  }
  private heliY = 0;
  mateLook = [0, 0];

  private carry(x: number, z: number, yaw: number, speed: number, dt: number) {
    const h = this.g.hero, m = h.sim, w = this.g.world;
    h.seat = null;
    m.mode = 'held';
    m.pos.x = x; m.pos.z = z; m.pos.y = w.heightAt(x, z);
    w.normalAt(x, z, 1, m.n);
    m.yaw += wrapPi(yaw - m.yaw) * (dt ? damp(6, dt) : 1);
    m.vel.x = Math.sin(yaw) * speed; m.vel.z = -Math.cos(yaw) * speed; m.vel.y = 0;
    m.speed = speed; m.edge *= 0.8; m.leg = 0.95; m.crouch = 0.1;
    h.mesh.group.visible = true;
  }

  private cam(dt: number) {
    const g = this.g, r = this.ride, c = g.eng.camera;
    if (!r) return;
    const L = this.look, I = g.input;
    L.yaw = clamp(L.yaw - I.lookX * 0.0052, -2.5, 2.5); L.pitch = clamp(L.pitch - I.lookY * 0.0046, -1.25, 0.8);
    I.lookX = I.lookY = 0;
    const k = r.l.def.kind;
    const dolly = k === 'tbar' || k === 'carpet' || k === 'hike';
    if (dolly) {
      const h = g.hero, a = Math.atan2(r.l.dx, -r.l.dz) + (k === 'hike' ? 2.5 + r.s * 0.7 : k === 'carpet' ? 2.7 : 0.42) - L.yaw, D = k === 'hike' ? 8 : 4.6;
      const x = h.pos.x - Math.sin(a) * D, z = h.pos.z + Math.cos(a) * D, y = Math.max(g.world.heightAt(x, z) + 0.7, h.pos.y + (k === 'hike' ? 3.2 : 1.9) - L.pitch * 3);
      this.eye.lerp(new Vector3(x, y, z), r.t < 0.05 ? 1 : damp(3, dt));
      c.position.copy(this.eye);
      c.up.set(0, 1, 0);
      c.lookAt(h.pos.x, h.pos.y + 0.9, h.pos.z);
      this.fov(56);
      return;
    }
    const base = k === 'tram' ? m1 : g.hero.seat;
    if (!base) return;
    if (k === 'tram') this.view.carrierAt(r.l, r.i, m1);
    // seated eyes; heads turn before shoulders so the eye point swings a little
    const lean = Math.sin(L.yaw) * 0.12;
    const p = this.eye.set(k === 'tram' ? 1.1 : lean, k === 'tram' ? 1.72 : 0.83, k === 'tram' ? 2.75 : 0.14 + Math.max(0, -L.pitch) * 0.12).applyMatrix4(base);
    this.shakeT = Math.max(0, this.shakeT - dt * 2.4);
    p.y += Math.sin(this.view.time * 46) * this.shakeT * 0.02 * g.cam.shake;
    const yaw = k === 'heli' ? -L.yaw * 0.8 : L.yaw + (k === 'tram' ? 0.5 : 0), pit = L.pitch - (k === 'heli' ? 0.28 : 0.1) + this.climb;
    // eyes settle along the cable, not level into the hill
    if (r.l.rope && k !== 'heli') {
      const R = r.l.rope, q = this.view.carrierAt(r.l, r.i, m3, false).s, A = this.view.sample(R, Math.min(R.up - 2, q + 26)), ax = A.x, ay = A.y, az = A.z, B = this.view.sample(R, Math.max(0, Math.min(R.up - 40, q - 6)));
      this.climb += (Math.atan2(ay - B.y, Math.hypot(ax - B.x, az - B.z) || 1) * (k === 'tram' ? 0.45 : k === 'gondola' ? 0.62 : 0.88) - this.climb) * (r.t < 0.05 ? 1 : damp(0.9, dt));
    } else this.climb = 0;
    const f = new Vector3(Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)).transformDirection(base);
    const up = new Vector3(0, 1, 0).transformDirection(base).lerp(new Vector3(0, 1, 0), 0.55).normalize();
    c.position.copy(p);
    c.up.copy(up);
    c.lookAt(p.x + f.x, p.y + f.y, p.z + f.z);
    this.fov(68);
  }
  private fov(v: number) { const c = this.g.eng.camera; if (Math.abs(c.fov - v) > 0.01) { c.fov = v; c.updateProjectionMatrix(); } }

  update(dt: number) {
    const g = this.g, V_ = this.view, cam = g.eng.camera.position;
    V_.wind = g.wx.wind; V_.windYaw = g.wx.windDir;
    // wind holds, with some hesitation either way
    for (const l of V_.lines) {
      const lim = l.def.windLimit, was = this.held.get(l.def.id) ?? false, hold = was ? g.wx.wind > lim * 0.86 : g.wx.wind > lim;
      if (hold !== was && g.scene !== 'boot') { this.held.set(l.def.id, hold); if (this.unlocked(l.def.id) && dt > 0 && l.near < 1500) g.hud.toast(hold ? `${l.def.name} on wind hold` : `${l.def.name} is turning again`, hold ? 'Patrol will reopen it when the gusts drop.' : ''); }
      const mine = this.ride?.l === l;
      if (!mine) l.running = !hold && this.unlocked(l.def.id) && g.hour < CLOSE + 0.12;
    }
    V_.update(dt, cam, this.busy(), this.ride && this.ride.l.def.kind !== 'tram' ? { id: this.ride.l.def.id, i: this.ride.i } : null);
    this.queue(dt);
    this.sound(dt);
    const r = this.ride;
    if (!r) {
      this.heli.visible = Math.hypot(cam.x - HELIPAD.x, cam.z - HELIPAD.z) < 900;
      if (this.heli.visible) { this.heli.matrixAutoUpdate = false; this.heli.matrix.makeRotationY(0.4).setPosition(HELIPAD.x, g.world.heightAt(HELIPAD.x, HELIPAD.z) + 0.1, HELIPAD.z); this.heli.matrixWorldNeedsUpdate = true; this.heliY = 0; }
      if (g.scene === 'ride') { this.prompt(); this.walk(dt); } else g.prompt('walk', null);
      return;
    }
    if (r.done) return;
    r.t += dt * r.l.run;
    r.l.running = r.stopped <= 0;
    if (r.stop > 0 && r.s > r.stop) { r.stop = -1; r.stopped = 4 + Math.random() * 4; g.snd.clunk(0.9); g.hud.say('', 'The lift stops. The chair swings.', 3); this.shakeT = 1; }
    if (r.stopped > 0) { r.stopped -= dt; if (r.stopped <= 0) { g.snd.clunk(0.8); this.shakeT = 0.6; } }
    this.place(dt);
    // rollers clatter as the grip passes each tower
    if (r.l.rope && r.l.def.kind !== 'tram') {
      const n = r.l.towers.filter((t) => ((t[0] - r.l.def.bottom[0]) * r.l.dx + (t[1] - r.l.def.bottom[1]) * r.l.dz) < (g.hero.pos.x - r.l.def.bottom[0]) * r.l.dx + (g.hero.pos.z - r.l.def.bottom[1]) * r.l.dz).length;
      if (n !== r.tower) { r.tower = n; g.snd.clunk(0.45); this.shakeT = 0.8; g.hap.impact(0.08); }
    }
    this.rotor.rotation.y += dt * 38;
    const fin = r.l.def.kind === 'tram' ? r.s > 0.995 : r.l.rope ? r.s > 0.996 : r.s >= 1;
    if (fin) { r.done = true; g.fade(() => { if (this.ride) this.unload(); }, 0.18); }
  }

  /** Stand at the bottom of a lift with your board pointing at it. */
  line(id: string) {
    const g = this.g, l = this.view.line(id), b = l.def.kind === 'heli' ? [HELIPAD.x, HELIPAD.z] : l.def.bottom;
    const x = b[0] - l.dx * 10 + l.rx * 2.6, z = b[1] - l.dz * 10 + l.rz * 2.6;
    g.hero.place(x, z, Math.atan2(l.dx, -l.dz), 0);
    g.hero.sim.rest = true;
    g.cam.snap(g.hero);
  }
  /** out of slope: unclip and walk */
  private stuckT = 0;
  private walk(dt: number) {
    const g = this.g, m = g.hero.sim, p = m.pos;
    const slow = m.mode === 'snow' && m.speed < 3.4 && !g.hero.ragOn && !g.locked && !g.events.trial && (g.world.inVillage(p.x, p.z) || Math.hypot(m.n.x, m.n.z) < 0.075);
    this.stuckT = slow ? this.stuckT + dt : 0;
    let best: LiftLine | null = null, bd = 700;
    if (this.stuckT > 1.4 && !this.nearLift && g.hour < CLOSE) for (const l of this.view.lines) {
      const k = l.def.kind, d = Math.hypot(p.x - l.def.bottom[0], p.z - l.def.bottom[1]);
      if (k === 'hike' || k === 'heli' || this.closed(l.def.id) || g.world.heightAt(l.def.bottom[0], l.def.bottom[1]) > p.y + 14) continue;
      if (d < bd) { bd = d; best = l; }
    }
    const to = best;
    if (to) g.prompt('walk', `Walk to ${to.def.name}`, () => g.fade(() => { g.save.hour += bd / 4200; this.stuckT = 0; this.line(to.def.id); }), 'lift');
    else g.prompt('walk', null);
  }

  private prompt() {
    const g = this.g, l = (this.nearLift = this.near());
    if (!l || g.hero.ragOn || g.hero.sim.speed > 6.5 || g.locked || g.events.trial) { g.prompt('lift', null); return; }
    const why = this.closed(l.def.id), w = this.wait(l.def.id);
    if (why) { g.prompt('lift', `${l.def.name}: ${why.toLowerCase()}`, () => g.hud.toast(l.def.name, why)); return; }
    g.prompt('lift', `${l.def.kind === 'hike' ? 'Hike' : 'Ride'} ${l.def.name}${w ? `, ${w} min line` : ''}`, () => this.board(l.def.id), 'lift');
  }

  /** Lift lines: people shuffle forward in the maze. */
  private queue(dt: number) {
    this.qT -= dt;
    if (this.qT > 0) return;
    this.qT = 0.12;
    const g = this.g, c = g.eng.camera.position, b = this.busy();
    this.q.begin(); this.qs.begin();
    for (const l of this.view.lines) {
      const k = l.def.kind;
      if (k === 'hike' || k === 'heli' || l.near > 260 || !l.running) continue;
      const B = l.def.bottom;
      if ((B[0] - c.x) ** 2 + (B[1] - c.z) ** 2 > 230 * 230) continue;
      const n = Math.round(clamp((this.wait(l.def.id) + 1.2) * 5 * Math.max(0.3, b), 0, 70));
      const phase = ((l.t / (l.gear?.gap || 12)) % 1) * 0.9;
      for (let i = 0; i < n; i++) {
        const lane = i % 3, row = Math.floor(i / 3), d = 6 + row * 1.9 - phase * 1.9 + hash2(i, 3) * 0.5;
        const o = (lane - 1) * 1.25 + (l.gear ? 0 : 3) + (hash2(i, 9) - 0.5) * 0.3 + (l.gear?.gauge ?? 4) / 2;
        const x = B[0] - l.dx * d + l.rx * o, z = B[1] - l.dz * d + l.rz * o;
        if ((x - g.hero.pos.x) ** 2 + (z - g.hero.pos.z) ** 2 < 2.2) continue;
        m1.makeRotationY(Math.atan2(l.dx, l.dz) + (hash2(i, 4) - 0.5) * 0.9).setPosition(x, g.world.heightAt(x, z), z);
        (hash2(i, 12) < 0.55 ? this.qs : this.q).put(m1, i + (B[0] | 0));
      }
    }
    // a few people always hanging around the village
    if ((c.x - 2920) ** 2 + (c.z - 5165) ** 2 < 260 * 260) for (let i = 0; i < 36 * (0.3 + b); i++) {
      const x = 2838 + hash2(i, 41) * 240, z = 5152 + hash2(i, 43) * 14;
      if ((x - g.hero.pos.x) ** 2 + (z - g.hero.pos.z) ** 2 < 4) continue;
      m1.makeRotationY(hash2(i, 47) * 6.3 + Math.sin(this.view.time * 0.3 + i) * 0.3).setPosition(x, g.world.heightAt(x, z), z);
      (i % 2 ? this.qs : this.q).put(m1, i + 10000);
    }
    this.q.end(); this.qs.end();
  }

  private sound(dt: number) {
    const g = this.g, p = g.eng.camera.position;
    let h = 0, pan = 0;
    for (const l of this.view.lines) {
      if (l.run < 0.05 || !l.gear) continue;
      for (const e of [l.def.bottom, l.def.top]) {
        const dx = e[0] - p.x, dz = e[1] - p.z, d = Math.hypot(dx, dz), v = l.run / (1 + (d / 26) ** 2);
        if (v > h) { h = v; const c = g.eng.camera.matrixWorld.elements; pan = (dx * c[0] + dz * c[2]) / Math.max(4, d); }
      }
      if (l.near < 60) h = Math.max(h, 0.12 * (1 - l.near / 60));
    }
    if (this.ride?.l.def.kind === 'heli') { h = 1; g.env.slide = 0.3; } else if (this.heliY && !this.ride) g.env.slide = 0;
    this.hum += (h - this.hum) * damp(2, dt || 0.016);
    g.env.hum = this.hum; g.env.pan = pan;
    const c = Math.hypot(p.x - 2930, p.z - 5160);
    g.env.crowd = clamp01(1 - c / 160) * this.busy();
    void this.wasHour;
  }

  setMate(j: 0 | 1, seat: number | null, outfit?: Outfit) {
    this.mateSeat[j] = seat;
    if (outfit) this.mates[j].setOutfit(outfit);
  }

  private makeHeli() {
    const s = new Solid();
    s.paint(0xc93b22, { gloss: 0.7, snow: 0.05 }).push().move(0, 0.35, 0.2).box(2.1, 0.55, 4.6).pop().push().move(0, 1.75, -0.2).box(1.9, 0.35, 3.6).pop();
    s.push().move(0, 0.9, -1.3).box(2, 0.9, 1.4).pop();
    s.paint(0x1b2a33, { gloss: 1, snow: 0 }).push().move(0, 0.75, 2.75).tilt(0.55).box(1.8, 1.15, 0.9).pop();
    s.paint(0xc93b22, { gloss: 0.7, snow: 0.05 }).bar([0, 1.6, -1.8], [0, 1.9, -6.6], 0.24, 8).push().move(0, 1.9, -6.5).box(0.12, 1.5, 0.8).pop().push().move(0, 1.75, -5.7).box(2, 0.08, 0.5).pop();
    s.paint(0x20282c, { snow: 0.1 }).push().move(0, 2.1, -0.1).tube(0.16, 0.12, 0.6, 8).pop();
    for (const x of [-1.05, 1.05]) s.bar([x, -0.35, -1.8], [x, -0.35, 2.4], 0.06).bar([x, -0.35, -1], [x * 0.7, 0.4, -1], 0.045).bar([x, -0.35, 1.4], [x * 0.7, 0.4, 1.4], 0.045);
    this.heli = new Mesh(s.build(), solid());
    const b = new Solid();
    b.paint(0x15191c, { snow: 0 });
    for (let i = 0; i < 4; i++) b.push().turn((i * Math.PI) / 2).move(0, 0, 2.7).box(0.24, 0.035, 5.2).pop();
    this.rotor = new Mesh(b.build(), solid());
    this.rotor.position.set(0, 2.72, -0.1);
    this.heli.add(this.rotor);
    this.g.eng.scene.add(this.heli);
  }
}
