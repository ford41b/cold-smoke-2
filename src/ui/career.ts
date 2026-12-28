// Events, career and clips.
import type { Maker, Menu, Screen } from './menu.ts';
import { shareClips, shareGhost } from './menu.ts';
import { times } from './map.ts';
import { btn, div, fmt, h, icon, mark, mmss } from './dom.ts';
import { DISC, TOUR, lineKnown, ord } from '../game/events.ts';
import { FINDS, LINES, RIVALS, SPONSORS, xpFor } from '../game/content.ts';
import { SEASON_DAYS, WEEKDAYS } from '../game/day.ts';
import { loadGhost } from '../game/ghosts.ts';
import { xpBar } from './menu.ts';

function tabbed(m: Menu, title: string, tabs: [string, () => (Node | null)[]][], first = 0): Screen & { refresh: () => void } {
  let at = first;
  const body = div('scroll tabbody'), bar = div('tabs', ...tabs.map(([n], i) => h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(i === at), onclick: () => { at = i; draw(); } }, n))), purse = div('grow');
  const draw = () => { [...bar.children].forEach((c, i) => c.setAttribute('aria-selected', String(i === at))); purse.replaceChildren(m.purse()); body.replaceChildren(...tabs[at][1]().filter((q): q is Node => !!q)); body.scrollTop = 0; };
  draw();
  return { el: div('screen solid', m.head(title, purse), bar, body), refresh: draw } as Screen & { refresh: () => void };
}
const table = (E: { name: string; score: number; me?: boolean }[], f: (n: number) => string) => h('ol', { class: 'board-list plain' }, ...E.map((e, i) => h('li', { class: e.me ? 'me' : '' }, h('b', { class: 'num' }, `${i + 1}`), h('span', null, e.name), h('b', { class: 'num' }, f(e.score)))));

export const eventsScreen: Maker = (m, first?: number) => {
  const g = m.g, s = g.save, d = g.day;
  const start = (f: () => void) => m.ride(() => { g.save.tutorial = true; f(); });
  const week = () => {
    const w = g.events.weekly(), D = DISC[w.kind], B = g.events.board(), late = g.hour >= 16.2;
    const dash = s.flags.includes('dash' + s.day);
    return [
      d.powderDay ? div('panel feature powder', div('', h('h2', null, 'First Tracks Dash'), h('p', null, `Fresh snow top to bottom and three riders who also set an alarm. ${g.events.dash().def.name}, first to the flags.`)), btn(dash ? 'Again' : 'Race for it', () => start(() => g.events.contest('boardercross', { powder: true })), 'btn go', { disabled: late })) : null,
      div('split', div('panel', h('p', { class: 'mut' }, `This week, ends ${WEEKDAYS[6]}`), h('h2', null, D.name), h('p', null, D.how), h('p', { class: 'lbl' }, s.events[`w${d.season}_${w.week}`] !== undefined ? `Your best: ${w.kind === 'boardercross' ? mmss(s.events[`w${d.season}_${w.week}`]) : s.events[`w${d.season}_${w.week}`].toFixed(1)}` : 'You have not entered yet.'), btn('Enter', () => start(() => g.events.contest(w.kind, { weekly: true })), 'btn go', { disabled: late }), late ? h('p', { class: 'mut' }, 'The course is closed for tonight.') : null), table(B.slice(0, 12), w.kind === 'boardercross' ? mmss : (v) => v.toFixed(1))),
      h('p', { class: 'mut note-local' }, 'The board is the locals of the Hollow Range. Race friends by sharing a ghost link.'),
    ];
  };
  const tour = () => {
    const T = s.tour, late = g.hour >= 16.2, P = Object.entries(T.points).map(([id, v]) => ({ name: id === 'me' ? s.name : RIVALS.find((r) => r.id === id)?.name ?? id.slice(2), score: v, me: id === 'me' })).sort((a, b) => b.score - a.score).slice(0, 8);
    return [div('split', h('ol', { class: 'stops' }, ...TOUR.map((t, i) => { const done = i < T.stop, open = i <= T.stop && g.level() >= t.level; return h('li', { class: done ? 'done' : open ? 'open' : 'shut' }, h('span', { class: 'pin' }, done ? icon('check') : String(i + 1)), div('grow', h('h3', null, t.name), h('p', null, `${DISC[t.kind].name}. ${fmt(t.purse)} to win.`)), open ? btn(done ? 'Ride again' : 'Enter', () => start(() => g.events.contest(t.kind, { stop: t })), done ? 'btn small' : 'btn go', { disabled: late }) : h('small', null, g.level() < t.level ? `Level ${t.level}` : 'Top five at the last stop')); })),
      div('', h('h3', null, 'Season standings'), P.length ? table(P, (v) => fmt(v)) : h('p', { class: 'mut' }, 'Enter a stop to get on the table.')))];
  };
  const lines = () => [h('p', { class: 'mut' }, 'Spot them from the chairlift, or find the gold flags yourself. Times start and stop at the flags; a missed gate costs three seconds.'), h('ul', { class: 'cards' }, ...LINES.map((l) => {
    const k = lineKnown(g, l), b = s.lines[l.id], gh = loadGhost(l.id);
    return h('li', { class: `panel${k ? '' : ' unknown'}` }, div('row', mark(l.rating), h('h3', null, k ? l.name : 'Unfound line')), h('p', null, k ? l.text : l.id === 'stash' ? 'Nobody can see this one from a chair that is on the map.' : `Somewhere on ${where(l.pts[0])}.`), k ? times(l, b) : null, k ? div('row wrap', btn('Drop in', () => start(() => g.events.startLine(l.id)), 'btn small go'), gh ? btn([icon('share'), 'Share'], () => void shareGhost(g, gh), 'btn small') : null) : null);
  }))];
  const ghosts = () => {
    const L = g.world.trails.filter((t) => s.trails[t.def.id] && t.def.rating !== 'park');
    return [h('p', { class: 'mut' }, 'Every timed run saves a ghost. Send one as a link and whoever opens it races you, no accounts needed.'), L.length ? h('ul', { class: 'list' }, ...L.map((t) => { const gh = loadGhost(t.def.id); return h('li', { class: 'item' }, mark(t.def.rating), h('span', null, h('h3', null, t.def.name), h('p', null, gh ? `Your ghost: ${mmss(gh.time)}` : 'No ghost yet')), div('row', btn(gh ? 'Race it' : 'Set a time', () => start(() => g.events.startTrail(t.def.id)), 'btn small'), gh ? btn(icon('share'), () => void shareGhost(g, gh), 'btn small', { 'aria-label': `Share your ${t.def.name} run` }) : null)); })) : h('p', null, 'Ride a run top to bottom first.')];
  };
  return tabbed(m, 'Events', [['This week', week], ['Tour', tour], ['Line Hunter', lines], ['Ghosts', ghosts]], first);
};
const where = (p: [number, number]) => (p[0] > 4300 ? 'Hollowback' : p[1] < 2650 && p[0] > 2900 ? 'the Anvil\'s north side' : p[1] < 2600 ? 'Mount Halo' : p[0] > 2900 ? 'the Anvil' : 'Hearth Hill');

export const careerScreen: Maker = (m, first?: number) => {
  const g = m.g, s = g.save;
  const sponsors = () => [h('ul', { class: 'cards' }, ...SPONSORS.map((p) => {
    const st = s.sponsors[p.id], ms = st?.signed ? g.prog.mission(p) : null, k = ms ? s.stats[`ms_${ms.id}`] ?? 0 : 0;
    const c = h('li', { class: `panel sponsor${st ? '' : ' unknown'}` }, h('h3', null, p.name), h('p', { class: 'mut' }, p.what), !st ? h('p', null, g.level() < p.level ? `They look at riders from level ${p.level}.` : 'They want to see more of you first.') : !st.signed ? div('', h('p', null, `${p.contact} left you a message.`), btn('Read it', () => m.open('sponsor', p.id), 'btn go')) : ms ? div('', h('p', null, h('b', null, `${ms.title}. `), ms.brief), h('p', { class: 'lbl' }, `${ms.text}${ms.goal > 1 ? ` (${fmt(Math.min(k, ms.goal))} of ${fmt(ms.goal)})` : ''}`), h('p', { class: 'mut' }, `Pays ${ms.cash}. ${st.done.length} of ${p.missions.length} delivered.`)) : h('p', null, 'All briefs delivered. They have your photo in the shop.'));
    c.style.setProperty('--c', `#${p.colour.toString(16).padStart(6, '0')}`);
    return c;
  }))];
  const rivals = () => [h('ul', { class: 'cards' }, ...RIVALS.map((r) => { const q = s.rivals[r.id], k = Math.round(g.events.skill(r.id) * 100), i = h('i'); i.style.setProperty('--v', `${k}%`); const c = h('li', { class: `panel sponsor${q ? '' : ' unknown'}` }, h('h3', null, q ? r.name : 'Someone you have not met'), h('p', { class: 'mut' }, q ? r.tag : 'They will sit next to you sooner or later.'), q ? h('div', { class: 'bars' }, h('span', null, 'Form'), i) : null, q ? h('p', { class: 'lbl' }, `You ${q.beat}, ${r.name.split(' ')[0]} ${q.lost}`) : null, q ? btn('Challenge', () => m.ride(() => g.events.contest('boardercross', { duel: r.id, trail: g.level() >= 5 ? (r.style === 'racing' ? 'blacksmith' : r.style === 'freeride' ? 'lantern' : 'rattler') : 'woodsmoke' })), 'btn small', { disabled: g.hour >= 16.2 }) : null); c.style.setProperty('--c', `#${(r.o.jacket ?? 0).toString(16).padStart(6, '0')}`); return c; })), h('p', { class: 'mut' }, 'They get better as you do.')];
  const season = () => {
    const st = s.stats, b = s.best, imp = s.settings.units === 'imperial', L = (a: string, v: string) => h('li', null, h('span', null, a), h('b', { class: 'num' }, v));
    const next = SPONSORS.find((p) => !s.sponsors[p.id]);
    return [div('split', div('panel', h('h2', null, s.name), xpBar(g), h('p', { class: 'mut' }, `${fmt(xpFor(g.level() + 1) - s.xp)} XP to level ${g.level() + 1}`), h('p', null, `Season ${g.day.season}, day ${g.day.n} of ${SEASON_DAYS}. Your best clips get cut into a part when the lifts stop for the year.`), h('p', { class: 'lbl' }, `${g.replay.clips.length} clips in the bag. Reputation ${s.rep}.`), next && g.level() >= next.level ? h('p', { class: 'mut' }, `${next.name} is watching.`) : null, div('row wrap', btn([icon('play'), 'Rough cut'], () => m.open('part', {}), 'btn'), btn('Change name', () => m.open('name'), 'btn small'))),
      h('ul', { class: 'stats' }, L('Runs', fmt(st.runs ?? 0)), L('Vertical', imp ? `${fmt((st.vert ?? 0) * 3.28)} ft` : `${fmt((st.vert ?? 0) / 1000)} km`), L('Top speed', `${Math.round((b.speed ?? 0) * (imp ? 2.237 : 3.6))} ${imp ? 'mph' : 'km/h'}`), L('Longest air', `${(b.air ?? 0).toFixed(1)} s`), L('Biggest drop', `${((b.drop ?? 0) * (imp ? 3.28 : 1)).toFixed(1)} ${imp ? 'ft' : 'm'}`), L('Best spin', `${Math.round((b.spin ?? 0) / 180) * 180}°`), L('Best run', fmt(b.run ?? 0)), L('First tracks', imp ? `${fmt((st.firstTracks ?? 0) * 3.28084)} ft` : `${fmt(st.firstTracks ?? 0)} m`), L('Trees threaded', fmt(st.near ?? 0)), L('Slams', fmt(st.bails ?? 0)), L('Slides outrun', fmt(st.escaped ?? 0)), L('Podiums', fmt(st.podiums ?? 0))))];
  };
  const lost = () => [h('p', { class: 'mut' }, `${s.found.length} of ${FINDS.length} found. Some only show themselves from the right chair.`), h('ul', { class: 'finds' }, ...FINDS.map((f) => { const k = s.found.includes(f.id); return h('li', { class: k ? 'got' : '' }, h('h3', null, k ? f.name : f.kind === 'goggles' ? 'Goggles' : f.kind === 'sign' ? 'Old sign' : 'Something odd'), h('p', null, k ? f.text : f.from ? `Seen from the ${g.lifts.view.line(f.from).def.name}` : 'Out there somewhere')); }))];
  return tabbed(m, 'Career', [['Sponsors', sponsors], ['Rivals', rivals], ['Season', season], ['Lost and found', lost]], first);
};

export const clipsScreen: Maker = (m) => {
  const g = m.g, slam = g.replay.slamOfDay(), list = g.replay.clips;
  let bar: HTMLElement | null = null;
  const stopWatch = () => { g.replay.stop(); bar?.remove(); bar = null; el.hidden = false; };
  const watch = (c: (typeof list)[number]) => { stopWatch(); bar = div('screen watchbar', div('partcap', c.name), div('row partbar', btn('Close', stopWatch, 'btn go'))); g.paused = false; g.replay.play([c], { loop: true }); el.hidden = true; m.el.append(bar); };
  const card = (c: (typeof list)[number], tag: string) => h('li', { class: 'item' }, icon(c.kind === 'slam' ? 'snow' : c.kind === 'line' ? 'flag' : 'star'), h('span', null, h('h3', null, c.name), h('p', null, `${tag}${c.place}, day ${((c.day - 1) % SEASON_DAYS) + 1}`)), div('row', btn([icon('play'), 'Watch'], () => watch(c), 'btn small'), g.replay.canFilm ? btn(icon('share'), () => { g.paused = false; void shareClips(m, [c], c.name); }, 'btn small', { 'aria-label': `Share ${c.name}` }) : null));
  const el = div('screen solid', m.head('Clips', m.purse()), div('scroll tabbody', slam ? h('h3', null, 'Slam of the Day') : null, slam ? h('ul', { class: 'list' }, card(slam, '')) : null, h('h3', null, 'Best of the season'), list.length ? h('ul', { class: 'list' }, ...list.map((c) => card(c, c.kind === 'line' ? 'Line, ' : ''))) : h('p', { class: 'mut' }, 'Land something good and the last few seconds are kept here for you.')));
  const paused = g.paused;
  return { el, back: () => { if (bar) stopWatch(); else m.pop(); }, close: () => { stopWatch(); g.paused = paused; } };
};
void ord;
