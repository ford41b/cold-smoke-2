// The locker: what you ride, what you wear, what you have learned.
import type { Maker, Menu } from './menu.ts';
import { btn, div, fmt, h, icon } from './dom.ts';
import { FITS, GEAR, LENSES, SKILLS, TREE_HOW, TREE_NAME, craftFor, pointsFor, gear, type Gear, type Tree } from '../game/content.ts';
import { composeParams, waxGlide } from '../game/progress.ts';
import { ART_STYLES, drawBoard, type BoardArt } from '../render/boardArt.ts';
import { DEFAULT_ART } from '../game/save.ts';
import { DEFAULT_OUTFIT } from '../render/riderMesh.ts';
import type { RiderParams } from '../sim/params.ts';
import { clamp, clamp01, damp } from '../core/math.ts';

const TABS = ['Skills', 'Boards', 'Graphics', 'Boots', 'Bindings', 'Wax', 'Outfits'] as const;
type Tab = (typeof TABS)[number];
const SLOT: Partial<Record<Tab, Gear['slot']>> = { Boards: 'board', Boots: 'boots', Bindings: 'bindings', Wax: 'wax' };
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
const PALETTE = [0x14181b, 0xf4f4ee, 0x1a2f3a, 0x27445e, 0x37b0a7, 0x9ccad6, 0x2f5a44, 0x7fa38c, 0xd8cda4, 0xe0a13c, 0xffc93d, 0xe8641b, 0xb8291f, 0xc9566b, 0x7a2f55, 0x5b3a22];

/** what the sim numbers mean to a rider, 0..1 */
const STATS: [string, (p: RiderParams) => number][] = [
  ['Speed', (p) => clamp01(1.6 - p.glide * 0.75 - p.tuckCda * 0.9 / 0.3 * 0.12)],
  ['Edge grip', (p) => clamp01((p.grip - 0.72) / 0.62)],
  ['Pop', (p) => clamp01((p.pop - 0.72) / 0.72)],
  ['Spin', (p) => clamp01((p.spin - 0.55) / 0.95)],
  ['Float', (p) => clamp01((p.float - 0.7) / 1.0)],
  ['Stability', (p) => clamp01(p.damp)],
  ['Butter', (p) => clamp01(p.butter)],
  ['Big landings', (p) => clamp01((p.cliff - 0.7) / 1.0)],
];

export const lockerScreen: Maker = (m: Menu, first?: Tab) => {
  const g = m.g, s = g.save;
  let tab: Tab = first ?? 'Skills', pick = '';
  const body = div('lockbody'), tabs = div('tabs', ...TABS.map((t) => h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(t === tab), onclick: () => { tab = t; pick = ''; draw(); } }, t))), purse = div('');
  const el = div('screen locker', m.head('Locker', purse), tabs, body);
  // the rider turns on the spot while you choose
  const was = { cam: g.camera, look: g.input.lookOn, art: s.art, vis: g.hero.mesh.group.visible };
  let yaw = 0.5, pit = 0.12, dist = 3.9, t = 0;
  g.input.lookOn = true;
  g.hero.mesh.group.visible = true;
  g.camera = (dt) => {
    const C = g.eng.camera, i = g.input;
    yaw -= i.lookX * 0.008; pit = clamp(pit + i.lookY * 0.005, -0.15, 0.9); dist = clamp(dist * Math.exp(-i.pinch * 0.006), 2.2, 7); i.lookX = i.lookY = i.pinch = 0;
    t += dt;
    const c = g.hero.com, a = g.hero.yaw + Math.PI / 2 + yaw, cp = Math.cos(pit), y0 = c.y - 0.12;
    C.position.set(c.x + Math.sin(a) * cp * dist, y0 + Math.sin(pit) * dist, c.z - Math.cos(a) * cp * dist);
    C.position.y = Math.max(C.position.y, g.world.heightAt(C.position.x, C.position.z) + 0.25);
    C.fov = 44; C.updateProjectionMatrix();
    // keep the rider in the clear right-hand part of the frame
    const off = Math.tan((C.fov * Math.PI) / 360) * C.aspect * dist * 0.56, rx = Math.cos(a), rz = Math.sin(a);
    C.up.set(0, 1, 0); C.lookAt(c.x + rx * off, y0, c.z + rz * off);
  };
  const buy = (price: number, id: string, then: () => void) => { if (s.cash < price) { g.snd.tick(300, 0.08); return; } s.cash -= price; s.owned.push(id); g.snd.chime(3); then(); g.persist(); draw(); };
  const barsFor = (a: RiderParams, b: RiderParams) => h('div', { class: 'bars' }, ...STATS.flatMap(([n, f]) => { const x = f(a), y = f(b), i = h('i', { role: 'img', 'aria-label': `${Math.round(y * 100)} of 100` }); i.style.setProperty('--v', `${Math.min(x, y) * 100}%`); i.style.setProperty('--d', `${Math.abs(y - x) * 100}%`); if (y > x + 0.01) i.className = 'up'; else if (y < x - 0.01) i.className = 'down'; return [h('span', null, n), i]; }));
  const wear = (q: Gear) => {
    const id = q.id === 'rental_boots' || q.id === 'rental_bind' ? 'rental' : q.id;
    s.gear[q.slot] = id;
    if (q.slot === 'board') { s.art = { ...(s.arts[q.id] ?? q.art ?? DEFAULT_ART) }; g.hero.mesh.setArt(s.art); }
    g.prog.apply(); g.snd.clunk(0.5); g.persist(); draw();
  };
  const inUse = (q: Gear) => s.gear[q.slot] === (q.id.startsWith('rental_') ? 'rental' : q.id);

  const gearTab = (slot: Gear['slot']) => {
    const list = GEAR.filter((q) => q.slot === slot), cur = list.find(inUse) ?? list[0], sel = list.find((q) => q.id === pick) ?? cur, own = !sel.price || s.owned.includes(sel.id), lock = g.level() < sel.level && !own;
    const now = composeParams(s, g.day, g.snow.wet), would = composeParams(s, g.day, g.snow.wet, { ...s.gear, [slot]: sel.id.startsWith('rental_') ? 'rental' : sel.id });
    const row = (q: Gear) => h('button', { type: 'button', class: `item two${q === sel ? ' sel' : ''}`, 'aria-pressed': String(q === sel), onclick: () => { pick = q.id; if (q.slot === 'board') g.hero.mesh.setArt(s.arts[q.id] ?? q.art ?? DEFAULT_ART); draw(); } }, h('span', null, h('h3', null, q.name), h('p', null, q.brand)), h('span', { class: 'right' }, inUse(q) ? 'Riding' : !q.price || s.owned.includes(q.id) ? 'Owned' : g.level() < q.level ? h('small', null, `Level ${q.level}`) : fmt(q.price)));
    const wax = slot === 'wax' ? waxGlide(sel.id, g.day, g.snow.wet) : 1;
    return [div('list scroll', ...list.map(row)), div('panel detail scroll', h('h2', null, sel.name), h('p', null, sel.text), slot === 'wax' ? h('p', { class: 'lbl' }, wax < 0.97 ? 'Good call for today.' : wax > 1.03 ? 'Wrong for today. It will drag.' : 'Neutral today.') : null, barsFor(now, would),
      own ? (inUse(sel) ? h('p', { class: 'lbl' }, 'On your feet right now') : btn('Ride this', () => wear(sel), 'btn go')) : lock ? btn(`Unlocks at level ${sel.level}`, () => { /* locked */ }, 'btn', { disabled: true }) : btn(s.cash < sel.price ? `${fmt(sel.price - s.cash)} short` : `Buy for ${fmt(sel.price)}`, () => buy(sel.price, sel.id, () => wear(sel)), 'btn go', { disabled: s.cash < sel.price }))];
  };
  const skillsTab = () => [div('trees scroll', ...(['freestyle', 'freeride', 'racing'] as Tree[]).map((tr) => {
    const free = g.prog.free(tr), c = s.craft[tr], n = pointsFor(c), i = h('i');
    i.style.transform = `scaleX(${clamp01((c - craftFor(n)) / (craftFor(n + 1) - craftFor(n))).toFixed(3)})`;
    return h('section', { class: 'tree' }, div('ln', h('h3', null, TREE_NAME[tr]), h('b', { class: free ? 'pts on' : 'pts' }, free ? `${free} to spend` : '')), h('p', { class: 'mut' }, TREE_HOW[tr]), div('xp', i),
      ...SKILLS.filter((q) => q.tree === tr).map((q) => {
        const r = s.skills[q.id] ?? 0, shut = s.spent[tr] < q.need, can = free > 0 && r < q.ranks && !shut;
        return h('button', { type: 'button', class: `skill${shut ? ' shut' : ''}`, disabled: !can, 'aria-label': `${q.name}, rank ${r} of ${q.ranks}. ${q.text}`, onclick: () => { if (g.prog.buySkill(q.id)) { g.snd.chime(r); draw(); } } }, h('b', null, q.name), h('span', { class: 'pips' }, ...Array.from({ length: q.ranks }, (_, k) => h('u', { class: k < r ? 'on' : '' }))), h('small', null, shut ? `Spend ${q.need} in ${TREE_NAME[tr]} first` : q.text));
      }));
  }))];
  const outfitTab = () => {
    const fits = FITS.map((f) => { const own = !f.price || s.owned.includes(f.id), on = s.outfitId === f.id, lock = g.level() < f.level && !own; return h('button', { type: 'button', class: `item${pick === f.id || (!pick && on) ? ' sel' : ''}`, onclick: () => { pick = f.id; g.hero.mesh.setOutfit({ ...DEFAULT_OUTFIT, ...f.o, skin: s.outfit.skin, lens: own ? s.outfit.lens : f.o.lens ?? DEFAULT_OUTFIT.lens }); draw(); } }, h('span', { class: 'duo' }, chip(f.o.jacket!), chip(f.o.pants!), chip(f.o.accent!)), h('span', null, h('h3', null, f.name), h('p', null, f.brand)), h('span', { class: 'right' }, on ? 'Wearing' : own ? 'Owned' : lock ? h('small', null, `Level ${f.level}`) : fmt(f.price))); });
    const f = FITS.find((q) => q.id === pick), own = f && (!f.price || s.owned.includes(f.id)), put = () => { s.outfitId = f!.id; s.outfit = { ...DEFAULT_OUTFIT, ...f!.o, skin: s.outfit.skin, lens: s.outfit.lens }; g.prog.apply(); g.persist(); draw(); };
    return [div('list scroll', ...fits), div('panel detail scroll', f ? h('h2', null, f.name) : h('h2', null, 'Goggles'), f && s.outfitId !== f.id ? (own ? btn('Wear it', put, 'btn go') : g.level() < f.level ? btn(`Unlocks at level ${f.level}`, () => { /* locked */ }, 'btn', { disabled: true }) : btn(s.cash < f.price ? `${fmt(f.price - s.cash)} short` : `Buy for ${fmt(f.price)}`, () => buy(f.price, f.id, put), 'btn go', { disabled: s.cash < f.price })) : null,
      h('p', { class: 'lbl' }, 'Lens'), div('swatches', ...LENSES.map(([n, c]) => sw(c, s.outfit.lens === c, n, () => { s.outfit.lens = c; g.prog.apply(); draw(); }))), h('p', { class: 'lbl' }, 'Headgear'), seg([['Helmet', s.outfit.head === 'helmet'], ['Beanie', s.outfit.head === 'beanie']], (i) => { s.outfit.head = i ? 'beanie' : 'helmet'; g.prog.apply(); draw(); }),
      h('p', { class: 'lbl' }, 'Skin'), div('swatches', ...[0xf0cdb0, 0xe2b596, 0xc98f6a, 0xa06a46, 0x7a4c32, 0x4a2e20].map((c, i) => sw(c, s.outfit.skin === c, `Tone ${i + 1}`, () => { s.outfit.skin = c; g.prog.apply(); draw(); }))))];
  };
  const artTab = () => {
    const a = s.art, cv = h('canvas', { width: '900', height: '300', class: 'topsheet', role: 'img', 'aria-label': 'Your board, top sheet and base' }) as HTMLCanvasElement;
    const sheet = document.createElement('canvas'); sheet.width = 900; sheet.height = 280;
    const paint = () => { drawBoard(sheet, a); outline(cv, sheet); g.hero.mesh.setArt(a); s.arts[s.gear.board] = { ...a }; };
    const set = (o: Partial<BoardArt>) => { Object.assign(a, o); paint(); draw(); };
    paint();
    const text = h('input', { type: 'text', maxlength: '12', value: a.text ?? '', placeholder: a.brand, 'aria-label': 'Base lettering' }) as HTMLInputElement;
    text.addEventListener('input', () => { a.text = text.value.toUpperCase().replace(/[^A-Z0-9 '!.&-]/g, ''); paint(); });
    text.addEventListener('blur', () => g.persist());
    const cols = (k: 'a' | 'b' | 'c', n: string) => [h('p', { class: 'lbl' }, n), div('swatches', ...PALETTE.map((c) => sw(c, a[k] === c, hex(c), () => set({ [k]: c }))))];
    const proUnlocked = !!s.sponsors.ninth?.signed;
    return [div('panel detail wide scroll', cv, h('p', { class: 'lbl' }, 'Design'), div('row wrap', ...ART_STYLES.map((n, i) => i === 8 && !proUnlocked ? null : btn(n, () => set({ style: i }), 'btn small', { 'aria-pressed': String(a.style === i) })), btn('Shuffle', () => set({ seed: Math.floor(Math.random() * 9999) }), 'btn small')), ...cols('a', 'Top sheet'), ...cols('b', 'Second colour'), ...cols('c', 'Ink'), h('p', { class: 'lbl' }, 'Base lettering'), text,
      h('p', { class: 'lbl' }, 'Stickers'), seg([0, 2, 4, 7].map((n) => [n ? String(n) : 'None', (a.stickers ?? 0) === n] as [string, boolean]), (i) => set({ stickers: [0, 2, 4, 7][i] })), btn('Factory graphic', () => { delete s.arts[s.gear.board]; Object.assign(a, { text: undefined, stickers: 0 }, gear(s.gear.board)?.art ?? DEFAULT_ART); set({}); }, 'btn small'))];
  };
  function draw() {
    const keep = [...body.querySelectorAll('.scroll')].map((e) => e.scrollTop);
    [...tabs.children].forEach((c, i) => c.setAttribute('aria-selected', String(TABS[i] === tab)));
    purse.replaceChildren(m.purse());
    purse.className = 'grow';
    const slot = SLOT[tab];
    body.className = `lockbody t-${tab.toLowerCase()}`;
    body.replaceChildren(...(slot ? gearTab(slot) : tab === 'Skills' ? skillsTab() : tab === 'Graphics' ? artTab() : outfitTab()));
    if (drawn === tab) [...body.querySelectorAll('.scroll')].forEach((e, i) => { e.scrollTop = keep[i] ?? 0; });
    drawn = tab;
  }
  let drawn = '';
  draw();
  void damp; void icon;
  return { el, close: () => { g.camera = was.cam; g.input.lookOn = was.look; g.hero.mesh.group.visible = was.vis; g.hero.mesh.setArt(s.art); g.prog.apply(); g.persist(); } };
};
/** cut the printed sheet into a top and a base, sidecut and all */
function outline(cv: HTMLCanvasElement, sheet: HTMLCanvasElement) {
  const x = cv.getContext('2d')!, W = cv.width, B = 135, wd = 60, waist = 51, r = 78;
  x.clearRect(0, 0, W, cv.height);
  for (const i of [0, 1]) {
    const y = i * (cv.height - B) + B / 2;
    x.save();
    x.beginPath(); x.moveTo(r + 12, y - wd); x.quadraticCurveTo(W / 2, y - 2 * waist + wd, W - r - 12, y - wd); x.bezierCurveTo(W + 18, y - wd, W + 18, y + wd, W - r - 12, y + wd); x.quadraticCurveTo(W / 2, y + 2 * waist - wd, r + 12, y + wd); x.bezierCurveTo(-18, y + wd, -18, y - wd, r + 12, y - wd); x.closePath();
    x.save(); x.clip(); x.drawImage(sheet, 0, (i * sheet.height) / 2, sheet.width, sheet.height / 2, 0, y - B / 2, W, B); x.restore();
    x.lineWidth = 3; x.strokeStyle = '#1c2a30'; x.stroke();
    x.restore();
  }
}
const chip = (c: number) => { const e = h('i'); e.style.background = hex(c); return e; };
function sw(c: number, on: boolean, label: string, f: () => void) { const b = h('button', { type: 'button', class: 'sw', 'aria-pressed': String(on), 'aria-label': label, onclick: f }); b.style.background = hex(c); return b; }
export function seg(o: [string, boolean][], f: (i: number) => void) { return div('seg', ...o.map(([n, on], i) => h('button', { type: 'button', 'aria-pressed': String(on), onclick: () => f(i) }, n))); }
