import type { Maker } from './menu.ts';
import { alertCard } from './menu.ts';
import { btn, div, h } from './dom.ts';
import { seg } from './locker.ts';
import { ACTION_NAMES, DEFAULT_KEYS, DEFAULT_PAD, type Action } from '../input/input.ts';
import { grabName } from '../game/tricks.ts';
import { loadSave, wipeSave, writeSave } from '../game/save.ts';
import type { Assist } from '../sim/params.ts';

const TABS = ['Riding', 'Controls', 'Sound', 'Accessibility', 'Picture', 'Saved data'] as const;
let at = 0;
const keyName = (c: string) => c.replace(/^Key|^Digit/, '').replace('Arrow', '') .replace('Space', 'Space bar');

export const settingsScreen: Maker = (m, first?: number) => {
  const g = m.g, S = g.save.settings, I = S.input;
  if (first !== undefined) at = first;
  const body = div('scroll tabbody setlist'), tabs = div('tabs', ...TABS.map((t, i) => h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(i === at), onclick: () => { at = i; draw(); } }, t)));
  let listening: { a: Action; pad: boolean } | null = null;
  const done = () => { g.applySettings(); applyLook(g.save.settings); g.persist(); };
  const row = (l: string, note: string, c: Node) => div('set', div('', h('span', { class: 'l' }, l), note ? h('p', null, note) : null), c);
  const pick = <T extends string | number | boolean>(l: string, note: string, o: [string, T][], get: () => T, set: (v: T) => void) => row(l, note, seg(o.map(([n, v]) => [n, get() === v]), (i) => { set(o[i][1]); done(); draw(); }));
  const sw = (l: string, note: string, get: () => boolean, set: (v: boolean) => void) => pick(l, note, [['Off', false], ['On', true]], get, set);
  const range = (l: string, note: string, a: number, b: number, st: number, get: () => number, set: (v: number) => void, show = (v: number) => `${Math.round(v * 100)}%`) => { const out = h('b', { class: 'num val' }, show(get())), i = h('input', { type: 'range', min: a, max: b, step: st, value: get(), 'aria-label': l }); i.addEventListener('input', () => { set(+i.value); out.textContent = show(+i.value); done(); }); return row(l, note, div('row', i, out)); };
  const pages: (() => Node[])[] = [
    () => [
      pick<Assist>('Assist', { off: 'All you. Scores pay 25% more.', light: 'Balances landings a little.', full: 'Holds you up and lines up landings. Scores pay 40% less.' }[S.assist], [['Off', 'off'], ['Light', 'light'], ['Full', 'full']], () => S.assist, (v) => { S.assist = v; }),
      pick('Stance', 'Which foot goes first.', [['Regular', false], ['Goofy', true]], () => S.goofy, (v) => { S.goofy = v; }),
      pick('Camera', { chase: 'Always right behind you.', filmer: 'Riding alongside.', helmet: 'Through your goggles.' }[S.camera], [['Behind', 'chase'], ['Filmer', 'filmer'], ['Helmet', 'helmet']], () => S.camera, (v) => { S.camera = v; }),
      pick('Units', '', [['km/h', 'metric'], ['mph', 'imperial']], () => S.units, (v) => { S.units = v; }),
      sw('Show the dashboard', 'Speed, score and Flow while riding.', () => S.hud, (v) => { S.hud = v; }),
      row('Lesson', 'Two minutes with Marnie on Cub Meadow.', btn('Ride it again', () => m.ride(() => g.tut.start()), 'btn small', { disabled: g.locked || !!g.events.trial })),
    ],
    () => [
      range('Thumb sensitivity', 'Higher means a shorter push for full edge.', 0.6, 1.8, 0.05, () => I.sens, (v) => { I.sens = v; }),
      sw('Swap sides', 'Lean with the right thumb, tricks with the left.', () => I.swap, (v) => { I.swap = v; }),
      sw('One-handed mode', 'One thumb does it all: slide to lean, pull down to load, flick to pop. Double tap and hold to brake.', () => I.oneHand, (v) => { I.oneHand = v; }),
      sw('Tilt steering', 'Lean the phone to lean the board.', () => I.tilt, (v) => { I.tilt = v; if (v) { g.input.recentre(); void g.input.askTilt().then((ok) => { if (!ok) { I.tilt = false; done(); draw(); alertCard(m, 'No tilt sensor access', 'Your browser said no. You can allow motion access for this site in its settings.'); } }); } }),
      ...(I.tilt ? [range('Tilt sensitivity', '', 0.5, 2, 0.05, () => I.tiltSens, (v) => { I.tiltSens = v; })] : []),
      pick('Two-finger tap', 'Both thumbs tapping together counts, so it is off unless you want it.', [['Nothing', 'none'], ['Camera', 'camera'], ['Photo mode', 'photo']], () => I.twoFinger, (v) => { I.twoFinger = v; }),
      sw('Flip direction reversed', 'Flick up for a backflip instead.', () => I.invertFlip, (v) => { I.invertFlip = v; }),
      sw('Label the grab corners', 'Shown while you are in the air.', () => I.hints, (v) => { I.hints = v; }),
      ...['Top left', 'Bottom left', 'Top right', 'Bottom right'].map((n, i) => row(`${n} corner`, '', seg([1, 2, 3, 4].map((k) => [grabName(k, false, false), I.corners[i] === k]), (k) => { const j = I.corners.indexOf(k + 1); if (j >= 0) I.corners[j] = I.corners[i]; I.corners[i] = k + 1; done(); draw(); }))),
      h('h3', null, 'Keyboard and gamepad'),
      ...(Object.keys(ACTION_NAMES) as Action[]).map((a) => row(ACTION_NAMES[a], '', div('row', btn(listening?.a === a && !listening.pad ? 'Press a key' : I.keys[a].map(keyName).join(' or ') || 'None', () => listen(a, false), 'btn small'), a in DEFAULT_PAD ? btn(listening?.a === a && listening.pad ? 'Press a button (Esc cancels)' : I.pad[a] !== undefined ? `Button ${I.pad[a]}` : 'None', () => listen(a, true), 'btn small', { 'aria-label': `Gamepad button for ${ACTION_NAMES[a]}` }) : h('span', { class: 'mut' }, 'Stick')))),
      btn('Reset controls', () => { I.keys = structuredClone(DEFAULT_KEYS); I.pad = { ...DEFAULT_PAD }; I.corners = [1, 2, 3, 4]; I.sens = 1; I.swap = false; done(); draw(); }, 'btn small'),
    ],
    () => [
      range('Everything', '', 0, 1, 0.05, () => S.master, (v) => { S.master = v; }), range('Mountain and board', '', 0, 1, 0.05, () => S.sfx, (v) => { S.sfx = v; }), range('Music', 'Layers come in as your Flow builds.', 0, 1, 0.05, () => S.music, (v) => { S.music = v; }),
      row('Now playing', `${g.music.tune.name} by ${g.music.tune.by}`, btn('Skip track', () => { g.music.skip(); draw(); }, 'btn small')),
      sw('Vibration', 'vibrate' in navigator ? 'Snow, landings and rails through your hands.' : 'This browser offers little or no vibration control.', () => S.haptics, (v) => { S.haptics = v; }),
    ],
    () => [
      range('Text size', '', 0.85, 1.4, 0.05, () => S.text, (v) => { S.text = v; }),
      sw('Colourblind-safe colours', 'Swaps red and green cues for blue and amber. Trail ratings always use shapes.', () => S.colorblind, (v) => { S.colorblind = v; }),
      sw('Subtitles', 'For rivals, strangers and Marnie.', () => S.subtitles, (v) => { S.subtitles = v; }),
      range('Camera shake', '', 0, 1.2, 0.1, () => S.shake, (v) => { S.shake = v; }),
      sw('One-handed mode', 'Play the whole game with one thumb.', () => I.oneHand, (v) => { I.oneHand = v; }),
    ],
    () => [
      pick('Quality', g.save.settings.quality === 'auto' ? 'Auto watches frame time and adjusts resolution, shadows, snow and distance.' : 'Takes full effect the next time you open the game.', [['Auto', 'auto'], ['Low', 'low'], ['Medium', 'medium'], ['High', 'high'], ['Ultra', 'ultra']], () => S.quality, (v) => { S.quality = v; }),
      pick('Frame rate', g.steady && S.quality === 'auto' && S.fps === 60 ? 'This phone settled on an even 30. Tap 60 to let it try again.' : '30 runs cooler and saves battery.', [['60', 60], ['30', 30]], () => (g.goal > 20 ? 30 : 60), (v) => { S.fps = v; g.steady = false; g.restoreQuality(); try { localStorage.removeItem('coldsmoke.steady'); } catch { /* private mode */ } }),
      sw('Show frame rate', 'A live readout while you ride: frames per second, slowest frame and the quality in use.', () => S.meter, (v) => { S.meter = v; }),
      row('Right now', '', h('b', { class: 'num val' }, `${Math.round(1000 / Math.max(1, g.avgMs))} fps, ${g.eng.isWebGPU ? 'WebGPU' : 'WebGL 2'}, ${g.canvas.width} x ${g.canvas.height}`)),
    ],
    () => {
      const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true }) as HTMLInputElement;
      file.addEventListener('change', () => { const f = file.files?.[0]; if (!f || f.size > 4e6) return; void f.text().then((t) => { try { const d = JSON.parse(t); if (typeof d.seed !== 'number' || typeof d.day !== 'number' || typeof d.gear !== 'object') throw 0; writeSave(d); (window as any).noPersist = true; location.reload(); } catch { alertCard(m, 'That is not a Cold Smoke save', 'Pick a file you exported from here.'); } }); });
      return [
        row('Rider name', g.save.name, btn('Change', () => m.open('name'), 'btn small')),
        row('Back up', 'Your progress lives on this device only. Save a copy somewhere safe.', btn('Export save', () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(g.save)], { type: 'application/json' })); a.download = `cold-smoke-day-${g.save.day}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); }, 'btn small')),
        row('Restore', 'Replaces everything here.', div('', file, btn('Import save', () => file.click(), 'btn small'))),
        row('Start over', 'Deletes progress, clips and ghosts on this device.', btn('Erase everything', (e) => { const b = e.currentTarget as HTMLButtonElement; if (b.dataset.sure) { b.disabled = true; (window as any).noPersist = true; wipeSave(); for (const k of Object.keys(localStorage)) if (k.startsWith('coldsmoke')) localStorage.removeItem(k); void g.replay.wipe().finally(() => location.reload()); } else { b.dataset.sure = '1'; b.textContent = 'Tap again to erase'; setTimeout(() => { b.textContent = 'Erase everything'; delete b.dataset.sure; }, 4000); } }, 'btn small')),
      ];
    },
  ];
  const setListen = (v: { a: Action; pad: boolean } | null) => { listening = v; g.input.padMute = !!v?.pad; };
  const listen = (a: Action, pad: boolean) => { setListen(listening?.a === a && listening.pad === pad ? null : { a, pad }); draw(); };
  const onKey = (e: KeyboardEvent) => {
    if (!listening) return;
    if (listening.pad) { if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setListen(null); draw(); } return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code !== 'Escape' || listening.a === 'pause') { for (const k of Object.keys(I.keys) as Action[]) if (k !== listening.a) I.keys[k] = I.keys[k].filter((c) => c !== e.code); I.keys[listening.a] = [e.code]; done(); }
    listening = null; draw();
  };
  window.addEventListener('keydown', onKey, true);
  const draw = () => { const y = body.scrollTop; [...tabs.children].forEach((c, i) => c.setAttribute('aria-selected', String(i === at))); body.replaceChildren(...pages[at]()); body.scrollTop = drawn === at ? y : 0; drawn = at; };
  let drawn = at;
  draw();
  const el = div('screen solid', m.head('Settings'), tabs, body);
  return { el, back: () => { if (listening) { setListen(null); draw(); } else m.pop(); }, close: () => { g.input.padMute = false; window.removeEventListener('keydown', onKey, true); }, tick: () => { if (listening?.pad) { const p = g.input.pad(), i = p?.buttons.findIndex((b) => b.pressed) ?? -1; if (i >= 0) { for (const k of Object.keys(I.pad) as Action[]) if (k !== listening.a && I.pad[k] === i) delete I.pad[k]; I.pad[listening.a] = i; setListen(null); done(); draw(); } } } };
};
export function applyLook(s: { text: number; colorblind: boolean }) {
  document.documentElement.style.setProperty('--text', String(s.text));
  document.documentElement.classList.toggle('cb', s.colorblind);
  document.documentElement.classList.toggle('big', s.text > 1.15);
}
void loadSave;
