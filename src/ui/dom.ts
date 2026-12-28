// A tiny element builder and the sign shop's shared marks.
import type { Rating } from '../world/layout.ts';

type Kid = Node | string | number | null | undefined | false | Kid[];
type Attrs = Record<string, any>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const [t, ...cls] = (tag as string).split('.');
  const e = document.createElement(t) as HTMLElementTagNameMap[K];
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = `${e.className} ${v}`.trim();
    else if (k === 'style' && typeof v === 'object') { for (const [p, q] of Object.entries(v)) e.style.setProperty(p, String(q)); }
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'value') (e as any).value = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  add(e, kids);
  return e;
}
export function add(e: Element, kids: Kid[]) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(e, k); else e.append(k instanceof Node ? k : String(k));
  }
}
export const div = (cls: string, ...kids: Kid[]) => h('div', { class: cls }, ...kids);

const NS = 'http://www.w3.org/2000/svg';
export function svg(vb: string, body: string, cls = ''): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', vb);
  s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  s.innerHTML = body;
  return s;
}

/** Trail ratings are shapes first, colours second. */
export function mark(r: Rating): SVGSVGElement {
  const B: Record<Rating, string> = {
    green: '<circle cx="12" cy="12" r="9.4" fill="#1e8a53" stroke="#fff" stroke-width="1.8"/>',
    blue: '<rect x="3" y="3" width="18" height="18" fill="#1d63c4" stroke="#fff" stroke-width="1.8"/>',
    black: '<path d="M12 1.4 22.6 12 12 22.6 1.4 12Z" fill="#10181c" stroke="#fff" stroke-width="1.8"/>',
    double: '<path d="M8 3 16.6 12 8 21-.6 12Z" fill="#10181c" stroke="#fff" stroke-width="1.6" transform="translate(-.4 0)"/><path d="M16.4 3 25 12l-8.6 9L7.8 12Z" fill="#10181c" stroke="#fff" stroke-width="1.6" transform="translate(-.4 0)"/>',
    park: '<rect x="1.6" y="5" width="20.8" height="14" rx="7" fill="#e8641b" stroke="#fff" stroke-width="1.8"/>',
    track: '<path d="M3 20V4h12l6 8-6 8Z" fill="#7a3f9d" stroke="#fff" stroke-width="1.8"/>',
  };
  const s = svg(r === 'double' ? '-1.6 1 27.6 22' : '0 0 24 24', B[r], 'mark');
  s.setAttribute('aria-hidden', 'false');
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', RATING_NAME[r]);
  return s;
}
export const RATING_NAME: Record<Rating, string> = { green: 'Easy', blue: 'Intermediate', black: 'Expert', double: 'Extreme', park: 'Terrain park', track: 'Boardercross' };

const I: Record<string, string> = {
  pause: '<path d="M7 5h3.4v14H7zM13.6 5H17v14h-3.4z"/>',
  close: '<path d="m6.2 4.6 5.8 5.8 5.8-5.8 1.6 1.6-5.8 5.8 5.8 5.8-1.6 1.6-5.8-5.8-5.8 5.8-1.6-1.6 5.8-5.8-5.8-5.8z"/>',
  back: '<path d="M14.8 4.6 16.6 6.4 11 12l5.6 5.6-1.8 1.8L7.4 12z"/>',
  lift: '<path d="M3 6.2 21 3.4v2L13 6.6V10h5.4v7.6H16V20H8v-2.4H5.6V10H11V7l-8 1.2zM8 12v3.6h8V12z"/>',
  camera: '<path d="M8.4 5 9.8 3h4.4l1.4 2H21v14H3V5zm3.6 3a4.2 4.2 0 1 0 0 8.400 4.200 4.200 0 0 0 0-8.400z"/>',
  map: '<path d="m3 5.400 6-2.400 6 2.400 6-2.400v15.600L15 21l-6-2.400L3 21zM9.800 5.300v11.700l4.400 1.800V7z"/>',
  lock: '<path d="M7 10V7.600a5 5 0 0 1 10 0V10h1.600v10.400H5.400V10zm2.200 0h5.600V7.600a2.800 2.800 0 0 0-5.600 0z"/>',
  check: '<path d="m9.600 18.400-6-6 1.800-1.800 4.200 4.200L18.800 5.600l1.800 1.800z"/>',
  skip: '<path d="M4 5.200 13 12l-9 6.800zM13 5.200 18.600 9.400V5.200H21v13.600h-2.400v-4.200L13 18.800z"/>',
  flag: '<path d="M5 3h2.200v1.400L19 8.200 7.200 12.400V21H5z"/>',
  snow: '<path d="M11 2h2v3.600l2.200-1.400 1 1.700L13 8v2.300l2-1.200.1-3.800h2l.1 2.600 3.100-1.800 1 1.700-3.100 1.800 2.300 1.300-1 1.700-3.400-1.800-2 1.200 2 1.200 3.400-1.800 1 1.700-2.300 1.300 3.100 1.800-1 1.700-3.100-1.800-.1 2.600h-2L15 14.900l-2-1.200V16l3.200 2.100-1 1.700L13 18.400V22h-2v-3.600l-2.200 1.400-1-1.700L11 16v-2.300l-2 1.200-.1 3.800h-2l-.1-2.600-3.100 1.800-1-1.700 3.100-1.800-2.300-1.300 1-1.700 3.400 1.800 2-1.200-2-1.200-3.400 1.800-1-1.700 2.300-1.300-3.100-1.800 1-1.700 3.100 1.800.1-2.600h2l.1 3.800 2 1.200V8L7.800 5.900l1-1.700L11 5.600z"/>',
  wind: '<path d="M3 8h10.600a1.700 1.700 0 1 0-1.700-1.700H9.800A3.800 3.800 0 1 1 13.600 10H3zm0 3.400h15a3.400 3.400 0 1 1-3.400 3.400h2a1.400 1.400 0 1 0 1.400-1.400H3zM3 14.800h7.600a2.900 2.900 0 1 1-2.900 2.900h2a.9.900 0 1 0 .900-.900H3z"/>',
  sun: '<path d="M12 7.400a4.600 4.600 0 1 1 0 9.200 4.600 4.600 0 0 1 0-9.200zM11 1.800h2v3.600h-2zm0 16.800h2v3.600h-2zM1.800 11h3.600v2H1.800zm16.800 0h3.600v2h-3.600zM4.100 5.500l1.400-1.400L8 6.600 6.600 8zM16 17.400l1.400-1.400 2.500 2.500-1.400 1.400zM4.100 18.500 6.600 16 8 17.400l-2.500 2.500zM16 6.600l2.500-2.500 1.400 1.400L17.400 8z"/>',
  cloud: '<path d="M7 18.600a4.600 4.600 0 0 1-.6-9.200 6 6 0 0 1 11.500 1.200A4.100 4.100 0 0 1 17.600 18.600z"/>',
  fog: '<path d="M7 13.200a4 4 0 0 1-.4-8 5.400 5.400 0 0 1 10.300 1.100 3.500 3.500 0 0 1 .3 6.900zM3 15.600h18v2H3zm3 3.600h12v2H6z"/>',
  star: '<path d="m12 2.600 2.900 6.300 6.900.8-5.100 4.700 1.400 6.800-6.100-3.400-6.100 3.400 1.400-6.800L2.200 9.700l6.900-.8z"/>',
  share: '<path d="M12 2.400 17 7.400 15.500 8.900 13 6.400V15h-2V6.400L8.500 8.900 7 7.400zM5 11h3v2H7v6.400h10V13h-1v-2h3v10.400H5z"/>',
  rewind: '<path d="M11.6 4.8v14.4L2.400 12zM21.400 4.800v14.400L12.200 12z"/>',
  play: '<path d="M6 3.600 20 12 6 20.400z"/>',
  pin: '<path d="M12 2a7 7 0 0 1 7 7c0 5-7 13-7 13S5 14 5 9a7 7 0 0 1 7-7zm0 4.400a2.600 2.600 0 1 0 0 5.200 2.600 2.600 0 0 0 0-5.200z"/>',
  cash: '<path d="M2.600 6h18.800v12H2.600zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4.600 8v2a2 2 0 0 0 2-2zm12.800 0a2 2 0 0 0 2 2V8zm-12.800 6v2h2a2 2 0 0 0-2-2zm14.800 0a2 2 0 0 0-2 2h2z"/>',
  gear: '<path d="M4 6h9.300a3 3 0 0 1 5.400 0H20v2.200h-1.300a3 3 0 0 1-5.400 0H4zm0 9.800h1.300a3 3 0 0 1 5.400 0H20V18h-9.300a3 3 0 0 1-5.400 0H4z"/>',
  hand: '<path d="M9 11.600V4.800a1.700 1.700 0 1 1 3.400 0V10l5.400 1.200a2.400 2.400 0 0 1 1.900 2.700l-.9 5.200a3 3 0 0 1-3 2.500h-3.200a4 4 0 0 1-3.200-1.600l-4.300-5.700a1.600 1.600 0 0 1 2.400-2.100z"/>',
};
export const icon = (n: keyof typeof I | string) => svg('0 0 24 24', `<g fill="currentColor">${I[n] ?? ''}</g>`, 'icon');

export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
export const mmss = (t: number) => { const c = Math.max(0, Math.round(t * 100)), m = Math.floor(c / 6000), s = (c % 6000) / 100; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
export const distFmt = (m: number, u: 'metric' | 'imperial', dec = 0) => u === 'imperial' ? `${dec ? (m * 3.28084).toFixed(dec) : fmt(m * 3.28084)} ft` : `${dec ? m.toFixed(dec) : fmt(m)} m`;
export const windFmt = (ms: number, u: 'metric' | 'imperial') => u === 'imperial' ? `${Math.round(ms * 2.23694)} mph` : `${Math.round(ms * 3.6)} km/h`;

/** A button that answers to a tap without waiting, and to the keyboard. */
export function btn(label: Kid, on: (e: Event) => void, cls = 'btn', attrs: Attrs = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: cls, onclick: on, ...attrs }, label);
}
