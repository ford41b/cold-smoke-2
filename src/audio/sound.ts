// Every sound is synthesised. Continuous voices follow the physics; one-shots
// answer events. Three buses so music can duck under the mountain.
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';
import type { RiderSim } from '../sim/rider.ts';

type Ctx = AudioContext;

function noiseBuf(c: Ctx, sec: number, kind: 'white' | 'pink' | 'brown'): AudioBuffer {
  const n = Math.floor(c.sampleRate * sec), b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w * 0.7;
    else if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16; }
    else { br = (br + 0.02 * w) / 1.02; d[i] = br * 3.2; }
  }
  // crossfade the seam
  const f = Math.floor(c.sampleRate * 0.05);
  for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); }
  return b;
}

interface Loop { g: GainNode; f: BiquadFilterNode; v: number }

export class Sound {
  ctx: Ctx | null = null;
  master!: GainNode;
  sfx!: GainNode;
  amb!: GainNode;
  music!: GainNode;
  musicLP!: BiquadFilterNode;
  private white!: AudioBuffer;
  private pink!: AudioBuffer;
  private brown!: AudioBuffer;
  private loops: Record<string, Loop> = {};
  private grind: { g: GainNode; fs: BiquadFilterNode[] } | null = null;
  private iceAm: { o: OscillatorNode; g: GainNode } | null = null;
  private hum: { g: GainNode; p: StereoPannerNode } | null = null;
  vol = { master: 0.9, sfx: 0.9, music: 0.6 };
  private creakT = 0;
  private gust = 0;
  private lastG = 1;

  /** Must be called from a user gesture. */
  start() {
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC({ latencyHint: 'interactive' }));
    void c.resume();
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -9; lim.ratio.value = 8; lim.attack.value = 0.004; lim.release.value = 0.16; lim.knee.value = 8;
    this.master = c.createGain();
    this.master.connect(lim).connect(c.destination);
    const bus = () => { const g = c.createGain(); g.connect(this.master); return g; };
    this.sfx = bus(); this.amb = bus();
    this.musicLP = c.createBiquadFilter(); this.musicLP.type = 'lowpass'; this.musicLP.frequency.value = 18000;
    this.music = c.createGain();
    this.music.connect(this.musicLP).connect(this.master);
    this.setVolumes();
    this.white = noiseBuf(c, 2.3, 'white'); this.pink = noiseBuf(c, 3.1, 'pink'); this.brown = noiseBuf(c, 4.3, 'brown');
    const loop = (name: string, b: AudioBuffer, type: BiquadFilterType, freq: number, q: number, out: AudioNode = this.sfx) => {
      const s = c.createBufferSource(); s.buffer = b; s.loop = true;
      const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = c.createGain(); g.gain.value = 0;
      s.connect(f).connect(g).connect(out);
      s.start(0, Math.random() * 2);
      this.loops[name] = { g, f, v: 0 };
      return s;
    };
    loop('wind', this.pink, 'bandpass', 420, 0.7);
    loop('gale', this.brown, 'lowpass', 240, 0.4);
    loop('whistle', this.pink, 'bandpass', 1500, 6);
    loop('scrape', this.white, 'bandpass', 2300, 0.9);
    loop('carve', this.white, 'bandpass', 5200, 0.6);
    loop('rumble', this.brown, 'lowpass', 160, 0.6);
    loop('hush', this.pink, 'lowpass', 620, 0.3);
    loop('slush', this.pink, 'bandpass', 900, 1.1);
    loop('air', this.pink, 'highpass', 900, 0.3);
    loop('storm', this.pink, 'bandpass', 330, 0.6, this.amb);
    loop('slide', this.brown, 'lowpass', 190, 0.6, this.amb);
    loop('guns', this.white, 'bandpass', 3100, 0.4, this.amb);
    loop('crowd', this.pink, 'bandpass', 760, 0.8, this.amb);
    // ice: two hard resonances, amplitude-chopped by the chatter
    {
      const s = c.createBufferSource(); s.buffer = this.white; s.loop = true;
      const f1 = c.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 2900; f1.Q.value = 7;
      const f2 = c.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 5300; f2.Q.value = 9;
      const am = c.createGain(); am.gain.value = 0.55;
      const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 34;
      const og = c.createGain(); og.gain.value = 0.45;
      o.connect(og).connect(am.gain);
      const g = c.createGain(); g.gain.value = 0;
      s.connect(f1).connect(am); s.connect(f2).connect(am); am.connect(g).connect(this.sfx);
      s.start(); o.start();
      this.loops.ice = { g, f: f1, v: 0 };
      this.iceAm = { o, g: og };
    }
    {
      const s = c.createBufferSource(); s.buffer = this.white; s.loop = true;
      const g = c.createGain(); g.gain.value = 0;
      const fs = [830, 1720, 2950, 4310].map((h, i) => { const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = h; f.Q.value = 14 + i * 5; s.connect(f).connect(g); return f; });
      const boost = c.createGain(); boost.gain.value = 3.2;
      g.connect(boost).connect(this.sfx);
      s.start();
      this.grind = { g, fs };
    }
    {
      const g = c.createGain(); g.gain.value = 0;
      const p = c.createStereoPanner();
      for (const [h, a] of [[49, 0.5], [98.4, 0.3], [147, 0.12], [294, 0.03]]) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = h; const q = c.createGain(); q.gain.value = a; o.connect(q).connect(g); o.start(); }
      g.connect(p).connect(this.amb);
      this.hum = { g, p };
    }
  }
  private tapNode: MediaStreamAudioDestinationNode | null = null;
  /** a copy of the mix for video recording */
  tap(): MediaStreamAudioDestinationNode | null {
    const c = this.ctx as AudioContext | null;
    if (!c || !('createMediaStreamDestination' in c)) return null;
    if (!this.tapNode) { this.tapNode = c.createMediaStreamDestination(); this.master.connect(this.tapNode); }
    return this.tapNode;
  }
  musicDuck = 0;
  setVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master; this.sfx.gain.value = this.vol.sfx; this.amb.gain.value = this.vol.sfx; this.music.gain.value = this.vol.music * 0.55 * (1 - this.musicDuck * 0.55);
  }
  suspend() { void this.ctx?.suspend(); }
  resume() { void this.ctx?.resume(); }

  private set(n: string, v: number, f?: number, t = 0.05) {
    const l = this.loops[n], now = this.ctx!.currentTime;
    if (Math.abs(l.v - v) > 0.002 || (v === 0 && l.v !== 0)) { l.v = v; l.g.gain.setTargetAtTime(v, now, t); }
    if (f !== undefined && v > 0.003) l.f.frequency.setTargetAtTime(f, now, 0.06);
  }

  /** Follow the rider. env: wind speed m/s, 0..1 storminess, lift hum 0..1 and pan */
  update(dt: number, m: RiderSim | null, env: { wind: number; snow: number; hum: number; pan: number; slide: number; crowd: number; guns: number; helmet: boolean; paused: boolean; seated: boolean }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.gust += dt * (0.4 + env.wind * 0.05);
    const gust = 0.6 + 0.4 * Math.sin(this.gust * 1.3) * Math.sin(this.gust * 0.47 + 1);
    this.set('storm', env.paused ? 0.02 : clamp(env.wind * 0.013 * gust + env.snow * 0.03, 0, 0.32), 260 + env.wind * 14 * gust, 0.4);
    this.set('slide', env.paused ? 0 : env.slide * 1.3, 120 + env.slide * 120, 0.2);
    this.set('guns', env.paused ? 0 : env.guns * 0.13, undefined, 0.3);
    this.set('crowd', env.crowd * 0.1, 700 + gust * 160, 0.5);
    this.hum!.g.gain.setTargetAtTime(env.hum * 0.16, this.ctx.currentTime, 0.2);
    this.hum!.p.pan.setTargetAtTime(clamp(env.pan, -1, 1), this.ctx.currentTime, 0.2);
    if (!m || env.paused || env.seated) {
      for (const n of ['wind', 'gale', 'whistle', 'scrape', 'carve', 'rumble', 'hush', 'slush', 'air', 'ice']) this.set(n, env.seated && n === 'wind' ? 0.05 + env.wind * 0.008 : 0, undefined, 0.12);
      this.grind!.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }
    const v = m.speed, s = m.surf, on = m.mode === 'snow' ? 1 : 0, ear = env.helmet ? 0.75 : 1;
    const sp = clamp01(v / 30);
    this.set('wind', (0.015 + Math.pow(sp, 1.6) * 0.62) * ear, 280 + sp * 950 + Math.sin(this.gust * 3) * 60);
    this.set('gale', Math.pow(sp, 2) * 0.7 * ear, 160 + sp * 260);
    this.set('whistle', smooth(16, 32, v) * 0.1 * ear, 1100 + v * 28);
    this.set('air', m.mode === 'air' ? clamp01(m.airTime * 1.6) * (0.05 + sp * 0.14) : 0, undefined, 0.12);
    const pow = clamp01(s.powder / 0.25), ice = s.ice * (1 - pow), sl = s.slush;
    const e = Math.abs(m.edge), hard = (1 - pow) * (1 - sl * 0.8);
    this.set('scrape', on * hard * (1 - ice * 0.6) * clamp01(m.skid * 0.85 + m.braking * 0.35) * smooth(0.8, 9, v) * 0.75, 1500 + v * 75 + e * 700);
    this.set('carve', on * hard * m.carve * smooth(3, 16, v) * 0.34 * clamp(m.gForce, 0.6, 1.8), 3600 + v * 110);
    this.set('rumble', on * hard * smooth(1, 16, v) * (0.24 + s.rough * 1.1 + m.chatter * 0.9), 90 + v * 7 + s.rough * 60);
    this.set('hush', on * pow * smooth(0.5, 10, v) * (0.35 + m.skid * 0.35 + m.carve * 0.3) * 0.95, 380 + v * 26 + e * 260);
    this.set('slush', on * sl * smooth(0.5, 9, v) * (0.3 + m.skid * 0.6 + e * 0.3) * (0.75 + 0.25 * Math.sin(this.gust * 23)), 620 + v * 30);
    this.set('ice', on * ice * smooth(2, 12, v) * (0.08 + m.skid * 0.55 + e * 0.35), 2500 + v * 45);
    this.iceAm!.o.frequency.setTargetAtTime(18 + v * 1.9, this.ctx.currentTime, 0.05);
    const gr = m.mode === 'rail';
    const metal = gr && m.rail?.kind !== 'log' && m.rail?.kind !== 'box';
    this.grind!.g.gain.setTargetAtTime(gr ? (metal ? 0.42 : 0.12) * smooth(1, 8, v) : 0, this.ctx.currentTime, gr ? 0.015 : 0.04);
    if (gr) this.grind!.fs.forEach((f, i) => f.frequency.setTargetAtTime([830, 1720, 2950, 4310][i] * (metal ? 0.86 + v * 0.018 : 0.36 + v * 0.01), this.ctx!.currentTime, 0.05));
    // bindings creak when the load changes
    this.creakT -= dt;
    const dg = Math.abs(m.gForce - this.lastG);
    this.lastG = lerp(this.lastG, m.gForce, 0.2);
    if (on && dg > 0.45 && this.creakT < 0) { this.creakT = 0.5 + Math.random() * 1.2; this.creak(clamp(dg * 0.5, 0.1, 0.6)); }
  }

  // ------------------------------------------------------------- one-shots
  private noise(b: AudioBuffer, type: BiquadFilterType, f0: number, f1: number, q: number, g: number, a: number, d: number, at = 0, out: AudioNode = this.sfx, pan = 0) {
    const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), v = c.createGain();
    s.buffer = b; s.loop = true; f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + a + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(g, t + a); v.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    let n: AudioNode = s.connect(f).connect(v);
    if (pan) { const p = c.createStereoPanner(); p.pan.value = pan; n = n.connect(p); }
    n.connect(out);
    s.start(t, Math.random() * 1.5); s.stop(t + a + d + 0.05);
  }
  tone(type: OscillatorType, f0: number, f1: number, g: number, a: number, d: number, at = 0, out: AudioNode = this.sfx) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), v = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + a + d);
    v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(g, t + a); v.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(v).connect(out);
    o.start(t); o.stop(t + a + d + 0.05);
  }
  creak(g: number) {
    if (!this.ctx) return;
    const b = 180 + Math.random() * 160;
    for (let i = 0; i < 5; i++) this.tone('sawtooth', b * (1 + i * 0.05 + Math.random() * 0.06), b * 0.9, g * 0.022, 0.002, 0.018 + Math.random() * 0.02, i * (0.018 + Math.random() * 0.014));
  }
  pop(v: number) {
    if (!this.ctx) return;
    this.tone('sine', 210, 90, 0.2 * v, 0.002, 0.08);
    this.noise(this.white, 'bandpass', 1700, 600, 1.2, 0.35 * v, 0.001, 0.05);
    this.noise(this.pink, 'lowpass', 1300, 300, 0.5, 0.35 * v, 0.004, 0.16);
  }
  land(vn: number, soft: number) {
    if (!this.ctx) return;
    const k = clamp(vn / 8, 0.12, 1.1);
    this.tone('sine', 120, 42, 0.75 * k, 0.002, 0.16 + k * 0.1);
    this.noise(this.white, 'bandpass', lerp(1900, 700, soft), 420, 0.8, lerp(0.75, 0.2, soft) * k, 0.001, 0.07);
    this.noise(this.pink, 'lowpass', lerp(2600, 1100, soft), 200, 0.4, 0.75 * k, 0.004, 0.2 + soft * 0.35);
    if (k > 0.45) this.creak(0.7);
  }
  clank(kind: string) {
    if (!this.ctx) return;
    if (kind === 'log' || kind === 'box') { this.tone('triangle', 190, 120, 0.35, 0.001, 0.09); this.noise(this.white, 'bandpass', 900, 400, 2, 0.3, 0.001, 0.05); return; }
    for (const h of [412, 1033, 1790, 2741]) this.tone('sine', h, h * 0.992, 0.11, 0.001, 0.32 + Math.random() * 0.2);
    this.noise(this.white, 'bandpass', 3200, 1800, 1.5, 0.35, 0.001, 0.05);
  }
  brush(g = 1) {
    if (!this.ctx) return;
    this.noise(this.white, 'bandpass', 3400, 1500, 0.8, 0.3 * g, 0.01, 0.2);
    this.noise(this.pink, 'lowpass', 900, 220, 0.4, 0.55 * g, 0.08, 0.5, 0.05);
  }
  thump(v: number) {
    if (!this.ctx) return;
    const k = clamp(v / 9, 0.05, 1);
    this.tone('sine', 95 + Math.random() * 30, 40, 0.5 * k, 0.002, 0.13);
    this.noise(this.pink, 'lowpass', 1500, 260, 0.5, 0.6 * k, 0.003, 0.17);
    if (Math.random() < 0.4) this.noise(this.white, 'bandpass', 1300, 700, 1.4, 0.2 * k, 0.001, 0.05);
  }
  wood(v: number) {
    if (!this.ctx) return;
    this.tone('triangle', 240, 110, 0.6 * v, 0.001, 0.12);
    this.noise(this.white, 'bandpass', 1100, 500, 2, 0.4 * v, 0.001, 0.06);
  }
  /** cliff tape: a rattle of canes and plastic, or the crack and rip of it going */
  tape(snap: boolean, g = 1) {
    if (!this.ctx || g <= 0) return;
    if (snap) {
      this.noise(this.white, 'highpass', 5200, 2400, 0.7, 0.55 * g, 0.001, 0.045);
      this.noise(this.white, 'bandpass', 2600, 5200, 1.2, 0.4 * g, 0.012, 0.19, 0.012);
      this.tone('triangle', 640, 210, 0.16 * g, 0.001, 0.07);
    } else this.noise(this.white, 'bandpass', 3000, 4200, 1.6, 0.13 * g, 0.012, 0.12);
    for (let i = 0; i < (snap ? 5 : 4); i++) { const at = 0.01 + i * (0.035 + Math.random() * 0.03), f = 760 + Math.random() * 520; this.tone('triangle', f, f * 0.7, 0.09 * g * (1 - i * 0.17), 0.001, 0.03, at); this.noise(this.white, 'bandpass', 1900, 1200, 4, 0.12 * g * (1 - i * 0.17), 0.001, 0.018, at); }
  }
  /** one clap of a loose strip */
  flap(g = 1) { if (this.ctx) this.noise(this.white, 'bandpass', 2100 + Math.random() * 1600, 1500, 1.8, 0.03 + 0.09 * g, 0.003, 0.028); }
  whoosh(g = 1, pan = 0) {
    if (this.ctx) this.noise(this.pink, 'bandpass', 500, 1900, 1.1, 0.5 * g, 0.09, 0.2, 0, this.sfx, pan);
  }
  tick(f = 1500, g = 0.06) {
    if (this.ctx) this.tone('triangle', f, f * 0.92, g, 0.001, 0.04, 0, this.master);
  }
  /** rising bell for score steps */
  chime(step: number, g = 0.09) {
    if (!this.ctx) return;
    const sc = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24], h = 523.25 * Math.pow(2, sc[Math.min(step, sc.length - 1)] / 12);
    this.tone('sine', h, h, g, 0.002, 0.5, 0, this.master);
    this.tone('sine', h * 2.76, h * 2.76, g * 0.22, 0.001, 0.18, 0, this.master);
  }
  fanfare(big: boolean) {
    if (!this.ctx) return;
    (big ? [0, 4, 7, 12, 16] : [0, 7, 12]).forEach((n, i) => { const h = 392 * Math.pow(2, n / 12); this.tone('triangle', h, h, 0.1, 0.004, 0.55, i * 0.085, this.master); this.tone('sine', h * 2, h * 2, 0.04, 0.004, 0.4, i * 0.085, this.master); });
  }
  beep(final = false) { this.tone('square', final ? 1320 : 880, final ? 1320 : 880, 0.05, 0.002, final ? 0.4 : 0.11, 0, this.master); }
  flowUp(l: number) {
    if (!this.ctx) return;
    this.noise(this.pink, 'bandpass', 300, 2600, 1.6, 0.3, 0.25, 0.3);
    this.chime(3 + l * 2, 0.07);
  }
  flowDown() { this.tone('sine', 330, 120, 0.1, 0.005, 0.5, 0, this.master); }
  cheer(g = 1) {
    if (!this.ctx) return;
    this.noise(this.pink, 'bandpass', 700, 1150, 0.9, 0.4 * g, 0.25, 1.7, 0, this.amb);
    for (let i = 0; i < 9 * g; i++) { const h = 420 + Math.random() * 420, at = Math.random() * 0.7; this.tone('sawtooth', h, h * (1.15 + Math.random() * 0.3), 0.012 * g, 0.08, 0.35 + Math.random() * 0.4, at, this.amb); }
    for (let i = 0; i < 26 * g; i++) this.noise(this.white, 'bandpass', 1500 + Math.random() * 900, 1200, 2, 0.05 * g, 0.001, 0.02, Math.random() * 1.8, this.amb);
  }
  clunk(g = 1) {
    if (!this.ctx) return;
    for (let i = 0; i < 4; i++) { this.tone('triangle', 130 + Math.random() * 40, 70, 0.22 * g, 0.001, 0.07, i * 0.085, this.amb); this.noise(this.white, 'bandpass', 1400, 800, 3, 0.09 * g, 0.001, 0.03, i * 0.085, this.amb); }
  }
  /** someone starts talking next to you */
  chirp(seed: number) {
    if (!this.ctx) return;
    const b = 150 + (seed % 7) * 22;
    for (let i = 0; i < 5; i++) { const h = b * (0.9 + ((seed * (i + 3)) % 11) * 0.03); this.tone('sawtooth', h, h * (i % 2 ? 1.12 : 0.9), 0.014, 0.012, 0.07, i * 0.095, this.amb); }
  }
  boom(g = 1) {
    if (!this.ctx) return;
    this.tone('sine', 68, 26, 0.9 * g, 0.004, 1.3, 0, this.amb);
    this.noise(this.brown, 'lowpass', 420, 60, 0.4, 0.9 * g, 0.01, 2.2, 0, this.amb);
  }
  whumpf() {
    if (!this.ctx) return;
    this.tone('sine', 52, 24, 1, 0.02, 0.8);
    this.noise(this.brown, 'lowpass', 260, 70, 0.6, 1, 0.03, 0.9);
  }
  shutter() {
    if (!this.ctx) return;
    this.noise(this.white, 'highpass', 3000, 2000, 1, 0.25, 0.001, 0.02, 0, this.master);
    this.noise(this.white, 'highpass', 2500, 1500, 1, 0.2, 0.001, 0.03, 0.07, this.master);
  }
}
