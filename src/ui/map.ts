// The trail map: painted terrain, real runs. Gold is what you have not ridden.
import type { Maker, Menu } from './menu.ts';
import { startRiding } from './menu.ts';
import { btn, div, fmt, h, icon, mark, mmss, RATING_NAME } from './dom.ts';
import { WORLD, PEAKS, LAKE, VILLAGE, GLADES, type Rating } from '../world/layout.ts';
import type { World } from '../world/world.ts';
import { Progress } from '../game/progress.ts';
import { FINDS, LINES } from '../game/content.ts';
import { lineKnown, medal } from '../game/events.ts';
import { loadGhost } from '../game/ghosts.ts';
import { clamp, clamp01, lerp, smooth } from '../core/math.ts';
import { BUILDINGS } from '../world/resort.ts';

const SIZE = 1024;
let art: HTMLCanvasElement | null = null;
/** Paint the mountain once: shaded relief, forest, contours. Done in slices so nothing stalls. */
export function paintMap(w: World): () => boolean {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  const x = cv.getContext('2d')!, k = WORLD.size / SIZE, W1 = SIZE + 1;
  // height at full size, forest on a coarser grid so stands read as stands
  const F = 256, forest = new Float32Array((F + 1) * (F + 1)), H = [new Float32Array(W1), new Float32Array(W1), new Float32Array(W1)];
  let phase = 0, j = 0;
  const row = (r: number, o: Float32Array) => { const z = clamp(r * k, 2, WORLD.size - 2); for (let i = 0; i <= SIZE; i++) o[i] = w.baseH(clamp(i * k, 2, WORLD.size - 2), z); };
  const fk = WORLD.size / F, tree = (px: number, pz: number) => {
    const u = clamp(px / fk, 0, F - 0.001), v = clamp(pz / fk, 0, F - 0.001), a = Math.floor(u), b = Math.floor(v), s = u - a, t = v - b, o = b * (F + 1) + a;
    return (forest[o] * (1 - s) + forest[o + 1] * s) * (1 - t) + (forest[o + F + 1] * (1 - s) + forest[o + F + 2] * s) * t;
  };
  return () => {
    if (phase === 0) {
      for (let q = 0; q < 12 && j <= F; q++, j++) for (let i = 0; i <= F; i++) {
        let a = 0;
        for (const [ox, oz] of [[0, 0], [-15, -9], [13, -14], [-10, 15], [16, 10]]) a += w.treeDensity(clamp(i * fk + ox, 3, WORLD.size - 3), clamp(j * fk + oz, 3, WORLD.size - 3));
        forest[j * (F + 1) + i] = a / 5;
      }
      if (j > F) { phase = 1; j = 0; row(0, H[0]); }
      return false;
    }
    const n = 24, im = x.createImageData(SIZE, n), d = im.data;
    for (let q = 0; q < n && j + q < SIZE; q++) {
      row(j + q + 1, H[1]);
      const a = H[0], b = H[1];
      for (let i = 0; i < SIZE; i++) {
        const y = a[i], gx = (a[i + 1] - y) / k, gz = (b[i] - y) / k, l = Math.sqrt(gx * gx + gz * gz + 1);
        // light from the north-west, the way maps have always been lit
        const s = smooth(0.12, 0.92, 0.6 + ((0.62 * gx + 0.62 * gz) / l) * 1.05 + (1 / l - 0.85) * 0.25);
        const px = i * k, pz = (j + q) * k, tr = smooth(0.12, 0.62, tree(px, pz)), st = smooth(1.0, 1.7, Math.hypot(gx, gz));
        // snow, forest, rock
        let r = lerp(142, 252, s), g = lerp(176, 253, s), bl = lerp(206, 253, s);
        r = lerp(r, lerp(106, 158, s), st * 0.85); g = lerp(g, lerp(116, 166, s), st * 0.85); bl = lerp(bl, lerp(130, 176, s), st * 0.85);
        const fo = tr * (1 - st * 0.6) * 0.86;
        r = lerp(r, lerp(44, 126, s), fo); g = lerp(g, lerp(88, 168, s), fo); bl = lerp(bl, lerp(88, 150, s), fo);
        const c = Math.floor(y / 100);
        if (c !== Math.floor(a[i + 1] / 100) || c !== Math.floor(b[i] / 100)) { r *= 0.87; g *= 0.88; bl *= 0.9; }
        if (w.onLake(px, pz)) { r = 158; g = 203; bl = 222; }
        const o = (q * SIZE + i) * 4;
        d[o] = r; d[o + 1] = g; d[o + 2] = bl; d[o + 3] = 255;
      }
      H[0].set(H[1]);
    }
    x.putImageData(im, 0, j);
    j += n;
    if (j >= SIZE) { art = cv; return true; }
    return false;
  };
}
const COL: Record<Rating, string> = { green: '#167a45', blue: '#1558b8', black: '#10181c', double: '#10181c', park: '#c9500c', track: '#7a3f9d' };
type Pick = { k: 'trail' | 'lift' | 'line' | 'pin' | 'me'; id: string };

export const mapScreen: Maker = (m: Menu) => {
  const g = m.g, W = g.world, s = g.save, cv = h('canvas', { class: 'map', role: 'img', 'aria-label': 'Trail map of the Hollow Range' }) as HTMLCanvasElement, side = div('mapside scroll'), wrap = div('mapwrap', cv);
  if (!art) { const step = paintMap(W); while (!step()) { /* painted at boot; this is the fallback */ } }
  const hike = g.level() >= 14 || s.flags.includes('secretLift'), secret = s.flags.includes('secretLift') || s.lifts.includes('thimble_single');
  const free = !g.locked && !g.events.trial;
  let cx = clamp(g.hero.pos.x, 1200, 4800), cz = clamp(g.hero.pos.z, 1500, 4600), z = 0, sel: Pick | null = null;
  const onHub = g.scene === 'hub';
  if (onHub) { cx = 2720; cz = 3560; }
  let dpr = 1, cw = 1, ch = 1, dirty = true;
  const fit = () => { cw = wrap.clientWidth || innerWidth * 0.6; ch = wrap.clientHeight || innerHeight; dpr = Math.min(2, devicePixelRatio || 1); cv.width = cw * dpr; cv.height = ch * dpr; if (!z) z = onHub ? ch / 3900 : ch / 2300; dirty = true; };
  const zmin = () => Math.max(ch / WORLD.size, cw / WORLD.size) * 1.0;
  const X = (x: number) => (x - cx) * z + cw / 2, Y = (y: number) => (y - cz) * z + ch / 2;
  const hits: { p: Pick; x: number; y: number; r: number }[] = [];

  const draw = () => {
    if (!dirty) return;
    dirty = false;
    const c = cv.getContext('2d')!;
    z = clamp(z, zmin(), 0.9);
    cx = clamp(cx, cw / 2 / z, WORLD.size - cw / 2 / z); cz = clamp(cz, ch / 2 / z, WORLD.size - ch / 2 / z);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.imageSmoothingQuality = 'high';
    c.drawImage(art!, X(0), Y(0), WORLD.size * z, WORLD.size * z);
    hits.length = 0;
    const T = s.settings.text, font = (px: number, w = 700) => `${w} ${px * T}px Sign, "Arial Narrow", sans-serif`;
    const label = (t: string, x: number, y: number, px: number, col = '#0c2128', al: CanvasTextAlign = 'center') => { c.font = font(px); c.textAlign = al; c.lineWidth = 3.4; c.lineJoin = 'round'; c.strokeStyle = 'rgba(244,248,248,.92)'; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
    // names wait until the end so nothing is drawn over them, and give way to each other
    const names: [number, string, number, number, number, string][] = [], say = (rank: number, t: string, x: number, y: number, px: number, col = '#0c2128') => { names.push([rank, t, x, y, px, col]); };
    c.lineCap = 'round'; c.lineJoin = 'round';
    // runs
    for (const t of W.trails) {
      const d = t.def;
      if (d.peak === 'thimble' && !secret) continue;
      const shut = d.stormOnly && !g.day.stormOpen, w = clamp(d.width * z * 0.42, 2.6, 9) * (sel?.k === 'trail' && sel.id === d.id ? 1.7 : 1), N = Math.ceil(t.len / Progress.SEG);
      const path = (a: number, b: number) => { c.beginPath(); for (let q = a; q <= b; q += 24) { const p = t.at(Math.min(q, t.len)); q === a ? c.moveTo(X(p.x), Y(p.z)) : c.lineTo(X(p.x), Y(p.z)); } const e = t.at(Math.min(b, t.len)); c.lineTo(X(e.x), Y(e.z)); };
      path(0, t.len); c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = w + 2.6; c.stroke();
      for (let k = 0; k < N;) {
        const on = g.prog.seen(d.id, k); let e = k; while (e < N && g.prog.seen(d.id, e) === on) e++;
        path(k * Progress.SEG, Math.min(t.len, e * Progress.SEG));
        c.strokeStyle = on ? COL[d.rating] : '#d79400'; c.lineWidth = w; c.setLineDash(on ? [] : [w * 2.2, w * 1.6]); c.stroke(); c.setLineDash([]);
        k = e;
      }
      if (shut) { path(0, t.len); c.strokeStyle = '#b23a16'; c.lineWidth = 1.6; c.setLineDash([3, 5]); c.stroke(); c.setLineDash([]); }
      const p = t.at(t.len * 0.4);
      badge(c, d.rating, X(p.x), Y(p.z), 8.5);
      if (z > 0.13) say(sel?.id === d.id ? 0 : 3, d.name, X(p.x), Y(p.z) + 21, 13);
      for (let q = 40; q < t.len; q += 90) { const e = t.at(q); hits.push({ p: { k: 'trail', id: d.id }, x: X(e.x), y: Y(e.z), r: 20 }); }
    }
    // lifts
    for (const l of g.lifts.view.lines) {
      const d = l.def;
      if (d.id === 'thimble_single' && !secret) continue;
      const why = g.lifts.closed(d.id), a = [X(d.bottom[0]), Y(d.bottom[1])], b = [X(d.top[0]), Y(d.top[1])], air = d.kind === 'heli' || d.kind === 'hike';
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
      c.strokeStyle = '#fff'; c.lineWidth = 4.4; c.stroke(); c.strokeStyle = why ? '#7b8c93' : '#c22a1c'; c.lineWidth = sel?.k === 'lift' && sel.id === d.id ? 3.6 : 2; c.setLineDash(air ? [2, 5] : []); c.stroke(); c.setLineDash([]);
      for (const [i, e] of [a, b].entries()) { c.beginPath(); c.arc(e[0], e[1], i ? 7.5 : 5, 0, 7); c.fillStyle = why ? '#7b8c93' : g.lifts.ridden(d.id) && i ? '#c22a1c' : '#fff'; c.fill(); c.strokeStyle = why ? '#fff' : '#c22a1c'; c.lineWidth = 2; c.stroke(); hits.push({ p: { k: 'lift', id: d.id }, x: e[0], y: e[1], r: 24 }); }
      if (z > 0.16) say(sel?.id === d.id ? 0 : 4, d.name, b[0], b[1] - 13, 12, '#8d1d12');
      hits.push({ p: { k: 'lift', id: d.id }, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, r: 18 });
    }
    // names of places
    for (const p of PEAKS) if (p.id !== 'thimble' || secret) say(1, p.name, X(p.x), Y(p.z) - 24, 18);
    say(1, 'Village', X(VILLAGE.x), Y(VILLAGE.z) + 22, 15);
    if (z > 0.2) { say(2, 'Hollow Lake', X(LAKE.x), Y(LAKE.z) + 5, 13, '#1f5a74'); for (const q of GLADES) if (q[5] !== 'Thimble Trees' || secret) say(5, q[5], X(q[0]), Y(q[1]), 12, '#1c4a35'); }
    if (z > 0.36) for (const b of BUILDINGS) if (b.name && b.id !== 'cabin') { c.fillStyle = '#5b3a22'; c.fillRect(X(b.x) - 3, Y(b.z) - 3, 6, 6); say(6, b.name, X(b.x), Y(b.z) - 8, 11); }
    const taken: number[][] = [];
    for (const [, t, x, y, px, col] of names.sort((a, b) => a[0] - b[0])) {
      c.font = font(px);
      const w = c.measureText(t).width / 2 + 4, bx = [x - w, y - px * T, x + w, y + 4];
      if (bx[2] < 0 || bx[0] > cw || bx[3] < 0 || bx[1] > ch || taken.some((q) => bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1])) continue;
      taken.push(bx); label(t, x, y, px, col);
    }
    // lines, pins
    for (const l of LINES) if (lineKnown(g, l)) {
      c.beginPath(); l.pts.forEach((p, i) => (i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1])))); c.strokeStyle = '#0c2128'; c.lineWidth = 3.6; c.stroke(); c.strokeStyle = '#ffc93d'; c.lineWidth = 2; c.stroke();
      flag(c, X(l.pts[0][0]), Y(l.pts[0][1])); hits.push({ p: { k: 'line', id: l.id }, x: X(l.pts[0][0]) + 5, y: Y(l.pts[0][1]) - 8, r: 22 });
    }
    s.pins.forEach((p, i) => { pinAt(c, X(p.x), Y(p.z)); hits.push({ p: { k: 'pin', id: String(i) }, x: X(p.x), y: Y(p.z) - 10, r: 22 }); });
    if (!onHub) { const p = g.hero.pos, x = X(p.x), y = Y(p.z), a = g.hero.yaw; c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.moveTo(0, -13); c.lineTo(9, 10); c.lineTo(0, 5); c.lineTo(-9, 10); c.closePath(); c.fillStyle = '#ff7a2a'; c.strokeStyle = '#0c2128'; c.lineWidth = 2.4; c.stroke(); c.fill(); c.restore(); }
  };
  const info = () => {
    const k: (Node | null)[] = [];
    const go = (l: string, on: () => void, first = true) => btn(l, on, first ? 'btn go' : 'btn');
    const travel = (id: string) => m.ride(() => { g.prog.finishRun(); s.hour = Math.max(s.hour, Math.min(16.4, s.hour + (g.lifts.rideTime(id) * 0.6 + 20) / 300)); g.lifts.arrive(id); g.prog.beginRun(); });
    const reach = (id: string) => g.lifts.view.lines.find((l) => l.def.serves.includes(id) && g.lifts.ridden(l.def.id) && !g.lifts.closed(l.def.id));
    if (!sel) {
      k.push(h('h2', null, 'Trail map'), h('p', { class: 'mut' }, `${Math.round(g.prog.coverage() * 100)}% of the runs ridden. Dashed gold is still waiting for you.`));
      k.push(h('ul', { class: 'cover' }, ...PEAKS.filter((p) => p.id !== 'thimble' || secret).map((p) => { const v = g.prog.coverage(p.id), i = h('i'); i.style.setProperty('--v', `${v * 100}%`); return h('li', null, h('span', null, p.name), i, h('b', null, `${Math.round(v * 100)}%`)); })));
      k.push(h('h3', null, 'Lifts'), h('ul', { class: 'lifts' }, ...g.lifts.view.lines.filter((l) => l.def.id !== 'thimble_single' || secret).map((l) => { const why = g.lifts.closed(l.def.id), w = g.lifts.wait(l.def.id); return h('li', null, btn([h('span', null, l.def.name), h('small', null, why ?? (g.lifts.ridden(l.def.id) ? (w ? `${w} min line` : 'No line') : 'Not ridden yet'))], () => { sel = { k: 'lift', id: l.def.id }; cx = (l.def.bottom[0] + l.def.top[0]) / 2; cz = (l.def.bottom[1] + l.def.top[1]) / 2; dirty = true; info(); }, `liftrow${why ? ' shut' : ''}`)); })));
      k.push(h('p', { class: 'mut' }, `Lost things found: ${s.found.length} of ${FINDS.length}`));
    } else if (sel.k === 'trail') {
      const t = W.trail(sel.id), d = t.def, st = s.trails[d.id], drop = Math.round(t.y[0] - t.y[t.n - 1]), l = reach(d.id), shut = d.stormOnly && !g.day.stormOpen, imp = s.settings.units === 'imperial', gh = loadGhost(d.id);
      k.push(div('row', mark(d.rating), h('h2', null, d.name)), h('p', { class: 'mut' }, `${RATING_NAME[d.rating]}, ${imp ? `${fmt(drop * 3.28)} ft` : `${drop} m`} drop, ${imp ? `${(t.len / 1609).toFixed(1)} mi` : `${(t.len / 1000).toFixed(1)} km`}`), h('p', null, d.note ?? ''));
      if (shut) k.push(h('p', { class: 'warn' }, 'Closed. Opens after a storm.'));
      k.push(st ? h('p', { class: 'lbl' }, `Ridden ${st.rides} ${st.rides === 1 ? 'time' : 'times'}. ${st.best ? `Best ${mmss(st.best)}.` : ''}`) : h('p', { class: 'lbl' }, 'Never ridden top to bottom.'));
      if (free && !shut) {
        if (l) k.push(go('Drop in', () => m.ride(() => { const p = t.at(6), q = t.at(20); g.prog.finishRun(); s.hour = Math.max(s.hour, Math.min(16.4, s.hour + (g.lifts.rideTime(l.def.id) * 0.6 + 20) / 300)); g.hero.place(p.x, p.z, Math.atan2(q.x - p.x, -(q.z - p.z)), 2); g.cam.snap(g.hero); g.lifts.lastLift = l.def.id; s.at = l.def.id; g.prog.beginRun(); })), st && d.rating !== 'park' ? go(gh ? `Race your ${mmss(gh.time)}` : 'Set a time', () => m.ride(() => g.events.startTrail(d.id)), false) : null);
        else k.push(h('p', { class: 'mut' }, 'Ride a lift that serves it to unlock fast travel.'));
      }
    } else if (sel.k === 'lift') {
      const l = g.lifts.view.line(sel.id), d = l.def, why = g.lifts.closed(d.id), w = g.lifts.wait(d.id);
      k.push(h('h2', null, d.name), h('p', { class: 'mut' }, `${{ gondola: 'Gondola', quad: 'High-speed quad', double: 'Slow double chair', tbar: 'T-bar', carpet: 'Magic carpet', tram: 'Tram', single: 'Single chair', heli: 'Helicopter', hike: 'On foot' }[d.kind]}, ${Math.max(1, Math.round(g.lifts.rideTime(d.id) / 60 * 10) / 10)} min up`), h('p', null, why ?? (w ? `${w} minute line` : 'Walk right on')), h('ul', { class: 'serves' }, ...d.serves.map((q) => h('li', null, mark(W.trail(q).def.rating), W.trail(q).def.name))));
      if (free) k.push(g.lifts.ridden(d.id) && !why ? go('Go to the top', () => travel(d.id)) : why ? null : h('p', { class: 'mut' }, 'Ride it once and you can jump to the top from here.'));
    } else if (sel.k === 'line') {
      const l = LINES.find((q) => q.id === sel!.id)!, b = s.lines[l.id];
      k.push(div('row', mark(l.rating), h('h2', null, l.name)), h('p', { class: 'mut' }, 'Line Hunter'), h('p', null, l.text), times(l, b));
      if (free) k.push(go(b === undefined ? 'Drop in' : 'Run it again', () => m.ride(() => g.events.startLine(l.id))));
    } else if (sel.k === 'pin') {
      const i = +sel.id, p = s.pins[i], f = p?.id ? FINDS.find((q) => q.id === p.id) : null;
      if (p) k.push(h('h2', null, f ? 'Spotted something' : 'Your pin'), h('p', null, `${s.settings.units === 'imperial' ? `${fmt(W.heightAt(p.x, p.z) * 3.28084)} ft` : `${Math.round(W.heightAt(p.x, p.z))} m`} up${W.trailAt(p.x, p.z, 40) ? `, near ${W.trailAt(p.x, p.z, 40)!.trail.def.name}` : ''}`), btn('Remove pin', () => { s.pins.splice(i, 1); sel = null; dirty = true; g.persist(); info(); }));
    }
    if (sel) k.push(btn('All lifts', () => { sel = null; dirty = true; info(); }, 'btn small'));
    side.replaceChildren(...k.filter((q): q is Node => !!q));
    side.scrollTop = 0;
  };
  // drag, pinch, tap
  const P = new Map<number, { x: number; y: number; x0: number; y0: number }>();
  let pinched = false;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect(); P.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top, x0: e.clientX - r.left, y0: e.clientY - r.top }); if (P.size >= 2) pinched = true; });
  cv.addEventListener('pointermove', (e) => {
    const q = P.get(e.pointerId); if (!q) return;
    const r = cv.getBoundingClientRect(), nx = e.clientX - r.left, ny = e.clientY - r.top;
    if (P.size >= 2) { const o = [...P.entries()].find((k) => k[0] !== e.pointerId)![1], a = Math.hypot(q.x - o.x, q.y - o.y), b = Math.hypot(nx - o.x, ny - o.y); zoom(b / Math.max(10, a), (nx + o.x) / 2, (ny + o.y) / 2); }
    cx -= (nx - q.x) / z / (P.size >= 2 ? 2 : 1); cz -= (ny - q.y) / z / (P.size >= 2 ? 2 : 1);
    q.x = nx; q.y = ny; dirty = true;
  });
  const up = (e: PointerEvent) => {
    const q = P.get(e.pointerId); P.delete(e.pointerId);
    const wasPinch = pinched;
    if (P.size === 0) pinched = false;
    if (!q || wasPinch || e.type !== 'pointerup' || Math.hypot(q.x - q.x0, q.y - q.y0) > 9) return;
    let best: Pick | null = null, bd = 1e9;
    const rank = { pin: 0.5, line: 0.6, lift: 0.8, trail: 1, me: 1 };
    for (const t of hits) { const d = Math.hypot(t.x - q.x, t.y - q.y); if (d < t.r && d * rank[t.p.k] < bd) { bd = d * rank[t.p.k]; best = t.p; } }
    if (best) g.snd.tick(1400, 0.04);
    sel = best; dirty = true; info();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  const zoom = (k: number, x: number, y: number) => { const wx = (x - cw / 2) / z + cx, wz = (y - ch / 2) / z + cz; z = clamp(z * k, zmin(), 0.9); cx = wx - (x - cw / 2) / z; cz = wz - (y - ch / 2) / z; dirty = true; };
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const ro = new ResizeObserver(fit); ro.observe(wrap);
  info();
  const el = div('screen solid mapscreen', wrap, div('mapcol', side), div('mapbtns', btn(icon('back'), () => m.back(), 'btn', { 'aria-label': 'Back' }), btn('+', () => zoom(1.5, cw / 2, ch / 2), 'btn', { 'aria-label': 'Zoom in' }), btn('−', () => zoom(1 / 1.5, cw / 2, ch / 2), 'btn', { 'aria-label': 'Zoom out' })));
  void startRiding;
  return { el, tick: () => draw(), close: () => ro.disconnect() };
};
export function times(l: (typeof LINES)[number], b?: number) {
  const md = b === undefined ? 0 : medal(l, b);
  return h('ul', { class: 'medals' }, ...([['Gold', l.gold, 3], ['Silver', l.silver, 2], ['Bronze', l.bronze, 1]] as const).map(([n, t, k]) => h('li', { class: `m${k}${md >= k ? ' got' : ''}` }, h('i', null, md >= k ? icon('check') : null), h('span', null, n), h('b', { class: 'num' }, mmss(t)))), b !== undefined ? h('li', { class: 'you' }, h('i'), h('span', null, 'You'), h('b', { class: 'num' }, mmss(b))) : null);
}
function badge(c: CanvasRenderingContext2D, r: Rating, x: number, y: number, s: number) {
  c.save(); c.translate(x, y); c.lineWidth = 2; c.strokeStyle = '#fff'; c.fillStyle = COL[r];
  const dia = (ox: number) => { c.beginPath(); c.moveTo(ox, -s); c.lineTo(ox + s, 0); c.lineTo(ox, s); c.lineTo(ox - s, 0); c.closePath(); c.fill(); c.stroke(); };
  if (r === 'green') { c.beginPath(); c.arc(0, 0, s * 0.85, 0, 7); c.fill(); c.stroke(); } else if (r === 'blue') { c.fillRect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6); c.strokeRect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6); } else if (r === 'black') dia(0); else if (r === 'double') { dia(-s * 0.55); dia(s * 0.55); } else if (r === 'park') { c.beginPath(); c.roundRect(-s, -s * 0.65, s * 2, s * 1.3, s * 0.65); c.fill(); c.stroke(); } else { c.beginPath(); c.moveTo(-s, -s * 0.8); c.lineTo(s * 0.3, -s * 0.8); c.lineTo(s, 0); c.lineTo(s * 0.3, s * 0.8); c.lineTo(-s, s * 0.8); c.closePath(); c.fill(); c.stroke(); }
  c.restore();
}
function flag(c: CanvasRenderingContext2D, x: number, y: number) { c.strokeStyle = '#0c2128'; c.lineWidth = 2.4; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 19); c.stroke(); c.fillStyle = '#ffc93d'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x, y - 19); c.lineTo(x + 14, y - 14); c.lineTo(x, y - 9); c.closePath(); c.fill(); c.stroke(); }
function pinAt(c: CanvasRenderingContext2D, x: number, y: number) { c.fillStyle = '#ff7a2a'; c.strokeStyle = '#0c2128'; c.lineWidth = 2; c.beginPath(); c.arc(x, y - 14, 7.5, Math.PI * 0.85, Math.PI * 0.15); c.lineTo(x, y); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y - 14, 2.6, 0, 7); c.fill(); }
