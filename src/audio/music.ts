// Original generative score. Each tune is a tempo, a harmony and a set of
// patterns; Flow decides how many layers are playing. Also renders into the
// video part, so it only needs a context and an output node.
import type { Sound } from './sound.ts';
import { mulberry32 } from '../core/noise.ts';

export interface Tune {
  name: string;
  by: string;
  bpm: number;
  root: number;
  scale: number[];
  /** chord roots as scale degrees, one per bar */
  prog: number[];
  swing: number;
  kick: string;
  snare: string;
  hat: string;
  bass: string;
  arp: string;
  lead: string;
  tone: { bass: OscillatorType; arp: OscillatorType; pad: OscillatorType; lead: OscillatorType; cut: number; drive: number };
}
const MIN = [0, 2, 3, 5, 7, 8, 10], DOR = [0, 2, 3, 5, 7, 9, 10], MIX = [0, 2, 4, 5, 7, 9, 10], MAJ = [0, 2, 4, 5, 7, 9, 11];
// pattern digits: velocity or scale step in 16ths, '.' rests
export const TUNES: Tune[] = [
  { name: 'First Chair', by: 'The Lamplighters', bpm: 92, root: 45, scale: DOR, prog: [0, 0, 3, 4], swing: 0.16, kick: '9..5..8.9.....4.', snare: '....9..2....9...', hat: '6363646363636467', bass: '0..0..4.0.....2.', arp: '0.4.7.4.2.4.7.9.', lead: '7...9.7.4.......', tone: { bass: 'triangle', arp: 'triangle', pad: 'sine', lead: 'sine', cut: 1500, drive: 0.1 } },
  { name: 'Wax Room Radio', by: 'Marlow Vane', bpm: 148, root: 40, scale: MIX, prog: [0, 3, 0, 4], swing: 0, kick: '9...9...9...9.7.', snare: '....9.......9..5', hat: '9.6.9.6.9.6.9.6.', bass: '0.0.0.0.0.0.2.4.', arp: '0.4.0.4.7.4.2.4.', lead: '9.9.7.4...7.4.2.', tone: { bass: 'sawtooth', arp: 'square', pad: 'sawtooth', lead: 'sawtooth', cut: 1900, drive: 0.7 } },
  { name: 'Alpenglow Drive', by: 'Neon Larch', bpm: 108, root: 42, scale: MIN, prog: [0, 5, 2, 6], swing: 0, kick: '9...9...9...9...', snare: '....9.......9...', hat: '..7...7...7...75', bass: '0000000000000000', arp: '0247247902472479', lead: '9.....7.....4...', tone: { bass: 'sawtooth', arp: 'sawtooth', pad: 'sawtooth', lead: 'square', cut: 1100, drive: 0.25 } },
  { name: 'Slow Double', by: 'Old Flint Sound System', bpm: 74, root: 43, scale: MIN, prog: [0, 0, 3, 3], swing: 0.08, kick: '9.......9.......', snare: '........9.......', hat: '..5.6.5...5.6.5.', bass: '0..0.0..4...2...', arp: '....7.......7...', lead: '7..4........2...', tone: { bass: 'sine', arp: 'square', pad: 'triangle', lead: 'triangle', cut: 900, drive: 0.15 } },
  { name: 'North Chute', by: 'Cold Harbour Choir', bpm: 172, root: 38, scale: DOR, prog: [0, 5, 3, 6], swing: 0, kick: '9.........9.....', snare: '....9.......9..3', hat: '7575757575757575', bass: '0.....0.....4...', arp: '0.4.7.9.7.4.2.4.', lead: '9.......7...9...', tone: { bass: 'triangle', arp: 'sine', pad: 'sawtooth', lead: 'sine', cut: 1300, drive: 0.2 } },
  { name: 'Woodsmoke', by: 'Hollis & the Pines', bpm: 98, root: 48, scale: MAJ, prog: [0, 4, 5, 3], swing: 0.1, kick: '9.....7.9.......', snare: '....7.......7...', hat: '5.6.5.6.5.6.5.64', bass: '0...4...0...4...', arp: '0247420202474247', lead: '4.7.9...7.4.2...', tone: { bass: 'triangle', arp: 'triangle', pad: 'sine', lead: 'triangle', cut: 2400, drive: 0 } },
];

export class Music {
  private snd: Sound | null;
  private ctx: BaseAudioContext | null = null;
  private out: AudioNode | null = null;
  tune: Tune = TUNES[0];
  index = 0;
  playing = false;
  /** 0..4, smoothed in whole bars so layers enter on the one */
  level = 1;
  private want = 1;
  private step = 0;
  private next = 0;
  private bar = 0;
  private duck = 0;
  private noise: AudioBuffer | null = null;
  private echo: DelayNode | null = null;
  private bus: GainNode | null = null;
  private rnd = mulberry32(5);
  onTune?: (t: Tune) => void;

  constructor(s: Sound | null) {
    this.snd = s;
  }

  attach(ctx: BaseAudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.out = out;
    const n = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;
    this.bus = ctx.createGain();
    this.bus.connect(out);
    this.echo = ctx.createDelay(1);
    const fb = ctx.createGain(), lp = ctx.createBiquadFilter();
    fb.gain.value = 0.36; lp.type = 'lowpass'; lp.frequency.value = 2200;
    this.echo.connect(lp).connect(fb).connect(this.echo);
    lp.connect(this.bus);
  }

  play(i = this.index) {
    if (!this.ctx) { if (!this.snd?.ctx) return; this.attach(this.snd.ctx, this.snd.music); }
    this.index = ((i % TUNES.length) + TUNES.length) % TUNES.length;
    this.tune = TUNES[this.index];
    this.echo!.delayTime.value = (60 / this.tune.bpm) * 0.75;
    this.step = this.bar = 0;
    this.next = Math.max(this.ctx!.currentTime + 0.08, this.playing ? this.next : 0);
    this.playing = true;
    this.onTune?.(this.tune);
  }
  stop() { this.playing = false; }
  skip() { this.play(this.index + 1); }
  flow(l: number) { this.want = l; }

  /** 0 open .. 1 underwater: big airs, bails, the last second before a drop */
  setDuck(v: number) {
    if (!this.snd?.ctx || Math.abs(v - this.duck) < 0.02) return;
    this.duck = v;
    this.snd.musicDuck = v;
    const t = this.snd.ctx.currentTime;
    this.snd.musicLP.frequency.setTargetAtTime(18000 * Math.pow(0.022, v), t, v > 0.1 ? 0.09 : 0.18);
    this.snd.music.gain.setTargetAtTime(this.snd.vol.music * 0.55 * (1 - v * 0.55), t, 0.1);
  }

  update() {
    if (!this.playing || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.next < now - 0.5) this.next = now + 0.05;
    this.until(now + 0.16);
  }
  /** Schedule everything up to a context time (also used offline). */
  until(t: number) {
    const s16 = 60 / this.tune.bpm / 4;
    while (this.next < t) {
      const sw = this.step & 1 ? this.tune.swing * s16 : 0;
      this.hit(this.step, this.next + sw);
      this.next += s16;
      if (++this.step >= 16) {
        this.step = 0;
        this.bar++;
        this.level += Math.sign(this.want - this.level);
        if (this.bar >= 72 && this.snd) { this.play(this.index + 1); return; }
      }
    }
  }

  private freq(deg: number, oct = 0) {
    const s = this.tune.scale, n = s.length, o = Math.floor(deg / n);
    return 440 * Math.pow(2, (this.tune.root + s[((deg % n) + n) % n] + (o + oct) * 12 - 69) / 12);
  }
  private v(type: OscillatorType, f: number, t: number, a: number, d: number, g: number, cut: number, send = 0, det = 0) {
    const c = this.ctx!, o = c.createOscillator(), q = c.createBiquadFilter(), e = c.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = det;
    q.type = 'lowpass'; q.frequency.setValueAtTime(cut, t); q.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.35), t + a + d);
    e.gain.setValueAtTime(0.0001, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(q).connect(e).connect(this.bus!);
    if (send) { const s = c.createGain(); s.gain.value = send; e.connect(s).connect(this.echo!); }
    o.start(t); o.stop(t + a + d + 0.03);
  }
  private n(t: number, hp: number, d: number, g: number, bp = 0) {
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), e = c.createGain();
    s.buffer = this.noise; f.type = bp ? 'bandpass' : 'highpass'; f.frequency.value = bp || hp; f.Q.value = bp ? 0.8 : 0.5;
    e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(f).connect(e).connect(this.bus!);
    s.start(t, Math.random() * 0.5); s.stop(t + d + 0.02);
  }

  private hit(i: number, t: number) {
    const T = this.tune, L = this.level, ch = T.prog[this.bar % T.prog.length], fill = this.bar % 8 === 7 && i >= 12;
    const s16 = 60 / T.bpm / 4, num = (p: string) => (p[i] === '.' ? -1 : +p[i]);
    // pad: always there, breathing
    if (i === 0) for (const [k, d] of [[0, 0], [2, 4], [4, -5]]) for (const x of [-6, 6]) this.v(T.tone.pad, this.freq(ch + k, 1), t, s16 * 5, s16 * 13, T.tone.pad === 'sawtooth' ? 0.014 : 0.034, T.tone.cut * (0.5 + L * 0.14), 0.12, d + x);
    if (L >= 1) {
      const b = num(T.bass);
      if (b >= 0) this.v(T.tone.bass, this.freq(ch + b, 0), t, 0.005, s16 * 2.2, T.tone.bass === 'sine' ? 0.3 : 0.17, 260 + T.tone.cut * 0.45 + L * 80);
      const h = num(T.hat);
      if (h >= 0) this.n(t, 7800, i % 4 === 2 ? 0.075 : 0.03, 0.007 * h * (0.8 + this.rnd() * 0.4));
    }
    if (L >= 2) {
      const k = num(T.kick);
      if (k >= 0) { const c = this.ctx!, o = c.createOscillator(), e = c.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.09); e.gain.setValueAtTime(0.052 * k, t); e.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); o.connect(e).connect(this.bus!); o.start(t); o.stop(t + 0.26); }
      const s = num(T.snare);
      if (s >= 0 || fill) { const g = fill ? 3 + (i - 12) * 2 : s; this.n(t, 0, 0.15, 0.03 * g, 1900); this.v('triangle', 196, t, 0.001, 0.09, 0.018 * g, 1200); }
    }
    if (L >= 3) {
      const a = num(T.arp);
      if (a >= 0) this.v(T.tone.arp, this.freq(ch + a, 2), t, 0.004, s16 * 1.8, T.tone.arp === 'sine' || T.tone.arp === 'triangle' ? 0.07 : 0.026, T.tone.cut * 1.6, 0.3);
    }
    if (L >= 4) {
      const l = num(T.lead);
      if (l >= 0 && (this.bar % 2 === 0 || this.rnd() < 0.7)) { const f = this.freq(ch + l, 2); this.v(T.tone.lead, f, t, 0.02, s16 * 4.5, 0.05, T.tone.cut * 2.4, 0.42, 5); if (T.tone.drive > 0.4) this.v('sawtooth', f * 1.498, t, 0.02, s16 * 3.5, 0.02, T.tone.cut * 2); }
      if (i % 4 === 2) this.n(t, 9500, 0.12, 0.022);
    }
  }
}
