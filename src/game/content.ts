// Everything with a name: gear, skills, brands, rivals, lines, lost things.
// All of it made up for the Hollow Range.
import { LINE_PTS } from '../world/lines.ts';
import type { RiderParams } from '../sim/params.ts';
import type { BoardArt } from '../render/boardArt.ts';
import type { Outfit } from '../render/riderMesh.ts';

export type Tree = 'freestyle' | 'freeride' | 'racing';
export const TREE_NAME: Record<Tree, string> = { freestyle: 'Freestyle', freeride: 'Freeride', racing: 'Racing' };
export const TREE_HOW: Record<Tree, string> = { freestyle: 'Grows when you land tricks, rails and butters.', freeride: 'Grows in powder, trees and off cliffs.', racing: 'Grows with speed and linked carves.' };

export const xpFor = (level: number) => 100 * level * (level - 1);
export const levelFor = (xp: number) => { let l = 1; while (xpFor(l + 1) <= xp && l < 60) l++; return l; };
/** craft points to earn the nth skill point in a tree */
export const craftFor = (n: number) => 260 * n + 90 * n * n;
export const pointsFor = (craft: number) => { let n = 0; while (craftFor(n + 1) <= craft && n < 24) n++; return n; };

type Mod = Partial<Record<keyof RiderParams, number>>;
export interface Skill { id: string; tree: Tree; name: string; text: string; ranks: number; need: number; mul?: Mod; add?: Mod }
export const SKILLS: Skill[] = [
  { id: 'snap', tree: 'freestyle', name: 'Snap', text: 'More pop from the same load.', ranks: 5, need: 0, mul: { pop: 0.045 } },
  { id: 'spin', tree: 'freestyle', name: 'Quick shoulders', text: 'Spins come around faster.', ranks: 5, need: 0, mul: { spin: 0.055 } },
  { id: 'knees', tree: 'freestyle', name: 'Soft knees', text: 'Landings forgive a little more angle.', ranks: 4, need: 2, mul: { land: 0.07 } },
  { id: 'flip', tree: 'freestyle', name: 'Tuck and roll', text: 'Flips rotate faster.', ranks: 4, need: 4, mul: { flip: 0.055 } },
  { id: 'butter', tree: 'freestyle', name: 'Loose hips', text: 'Presses and butters start easier and spin longer.', ranks: 3, need: 6, add: { butter: 0.1 } },
  { id: 'float', tree: 'freeride', name: 'Weightless', text: 'The nose stays up in deep snow.', ranks: 5, need: 0, mul: { float: 0.06 } },
  { id: 'cliff', tree: 'freeride', name: 'Cliff legs', text: 'Take bigger drops without folding.', ranks: 5, need: 0, mul: { cliff: 0.08 } },
  { id: 'legs', tree: 'freeride', name: 'All-day legs', text: 'The burn sets in later on long runs.', ranks: 4, need: 2, mul: { stamina: 0.12 } },
  { id: 'deep', tree: 'freeride', name: 'Deep glide', text: 'Carry speed through flat powder.', ranks: 4, need: 4, mul: { glide: -0.03 } },
  { id: 'calm', tree: 'freeride', name: 'Quiet board', text: 'Chop and crud rattle you less.', ranks: 3, need: 6, add: { damp: 0.07 } },
  { id: 'grip', tree: 'racing', name: 'Sharp edges', text: 'More hold on hardpack and ice.', ranks: 5, need: 0, mul: { grip: 0.03 } },
  { id: 'tuck', tree: 'racing', name: 'Low tuck', text: 'Less wind to push through when you crouch.', ranks: 5, need: 0, mul: { tuckCda: -0.055 } },
  { id: 'quick', tree: 'racing', name: 'Edge to edge', text: 'The board rolls over faster.', ranks: 4, need: 2, mul: { edgeRate: 0.06 } },
  { id: 'angle', tree: 'racing', name: 'Lay it over', text: 'Reach a higher edge angle.', ranks: 3, need: 4, mul: { maxEdge: 0.025 } },
  { id: 'iron', tree: 'racing', name: 'Iron legs', text: 'Hold deep carves longer.', ranks: 3, need: 6, mul: { stamina: 0.1 } },
];

export interface Gear { id: string; slot: 'board' | 'boots' | 'bindings' | 'wax'; name: string; brand: string; price: number; level: number; text: string; mul: Mod; add?: Mod; art?: BoardArt; sponsor?: string }
const art = (style: number, seed: number, a: number, b: number, c: number, brand: string): BoardArt => ({ style, seed, a, b, c, brand, stickers: 0 });
export const GEAR: Gear[] = [
  { id: 'rental', slot: 'board', name: 'Shed Rental 156', brand: 'Board Shed', price: 0, level: 1, text: 'Everyone starts on one. Dull edges, honest heart.', mul: { grip: 0.95, pop: 0.95, glide: 1.06 } },
  { id: 'porchlight', slot: 'board', name: 'Porchlight 154', brand: 'Ninth Chair', price: 380, level: 2, text: 'All-mountain twin. Does everything a little better than you do.', mul: { grip: 1, pop: 1.02, spin: 1.03 }, art: art(4, 12, 0x1a2f3a, 0xe0a13c, 0xf1e6d0, 'NINTH CHAIR') },
  { id: 'noodle', slot: 'board', name: 'Noodle 150', brand: 'Mudroom', price: 620, level: 4, text: 'Soft as a slipper. Butters for days, chatters the moment you point it.', mul: { spin: 1.12, pop: 0.97, grip: 0.92, land: 1.06, glide: 1.04 }, add: { butter: 0.35, damp: -0.25 }, art: art(3, 5, 0xe8c9b0, 0xc9566b, 0x2b2f4a, 'MUDROOM') },
  { id: 'level', slot: 'board', name: 'Level 162', brand: 'Plumb', price: 980, level: 6, text: 'Stiff, damp and fast. Holds a line like a rail, hates to spin.', mul: { grip: 1.1, spin: 0.86, flip: 0.92, tuckCda: 0.96, sidecut: 1.18, glide: 0.95, edgeRate: 0.93 }, add: { damp: 0.3, butter: -0.25 }, art: art(5, 9, 0xe9edf0, 0xb8291f, 0x14181b, 'PLUMB') },
  { id: 'longshadow', slot: 'board', name: 'Longshadow 164', brand: 'Hollowpine', price: 1240, level: 8, text: 'Big nose, tapered tail. Floats over anything and feels like a door in the park.', mul: { float: 1.32, spin: 0.84, flip: 0.9, pop: 0.95, edgeRate: 0.88, cliff: 1.12, glide: 0.97 }, add: { damp: 0.12 }, art: art(6, 21, 0x20342c, 0xd8cda4, 0x7fa38c, 'HOLLOWPINE') },
  { id: 'regular', slot: 'board', name: 'Regular 153', brand: 'Ninth Chair', price: 1500, level: 10, text: 'Contest twin. Loud pop, quick shoulders, thin on ice.', mul: { pop: 1.12, spin: 1.08, flip: 1.08, land: 1.04, grip: 0.97 }, add: { butter: 0.08 }, art: art(2, 33, 0x111a1f, 0xe8641b, 0x37b0a7, 'NINTH CHAIR') },
  { id: 'splitter', slot: 'board', name: 'Splitter 160', brand: 'Hollowpine', price: 1900, level: 13, text: 'Built for the far side. Stomps cliffs, eats crud, heavy underfoot.', mul: { cliff: 1.25, float: 1.18, grip: 1.05, spin: 0.92, flip: 0.94, stamina: 0.94 }, add: { damp: 0.28 }, art: art(0, 44, 0x27414e, 0xf0efe6, 0xd46a3a, 'HOLLOWPINE') },
  { id: 'straightedge', slot: 'board', name: 'Straightedge 166', brand: 'Plumb', price: 2400, level: 16, text: 'A race board with number plates in its past. One job.', mul: { grip: 1.17, sidecut: 1.35, glide: 0.88, tuckCda: 0.93, spin: 0.72, flip: 0.82, edgeRate: 0.88, maxEdge: 1.05 }, add: { damp: 0.42, butter: -0.35 }, art: art(1, 50, 0xb8291f, 0xf4f4ee, 0x14181b, 'PLUMB') },
  { id: 'heirloom', slot: 'board', name: 'Heirloom 157', brand: 'Grayling & Sons', price: 4200, level: 20, text: 'Hand pressed behind the shop. No weakness, no hurry.', mul: { grip: 1.06, pop: 1.08, spin: 1.05, flip: 1.05, float: 1.08, cliff: 1.08, glide: 0.95, land: 1.05 }, add: { damp: 0.15, butter: 0.05 }, art: art(1, 70, 0x5b3a22, 0xe9c98a, 0x2a1a10, 'GRAYLING') },

  { id: 'rental_boots', slot: 'boots', name: 'Rental boots', brand: 'Board Shed', price: 0, level: 1, text: 'Warm from the last person.', mul: { edgeRate: 0.97 } },
  { id: 'slipper', slot: 'boots', name: 'Slouch', brand: 'Mudroom', price: 210, level: 3, text: 'Soft. Easy to tweak, slow to steer.', mul: { spin: 1.03, land: 1.04, edgeRate: 0.96 }, add: { butter: 0.08 } },
  { id: 'trail', slot: 'boots', name: 'Trailhead', brand: 'Hollowpine', price: 340, level: 6, text: 'Medium flex with a real sole. Saves your legs.', mul: { stamina: 1.12, cliff: 1.05 } },
  { id: 'rebar', slot: 'boots', name: 'Rebar', brand: 'Plumb', price: 520, level: 10, text: 'Stiff. The board moves the instant you do.', mul: { edgeRate: 1.12, grip: 1.03, spin: 0.96, land: 0.96 } },

  { id: 'rental_bind', slot: 'bindings', name: 'Rental straps', brand: 'Board Shed', price: 0, level: 1, text: 'They creak. They hold.', mul: {} },
  { id: 'drift', slot: 'bindings', name: 'Drift', brand: 'Vesper', price: 240, level: 4, text: 'Surfy highbacks. Presses feel natural.', mul: { spin: 1.03, edgeRate: 0.98 }, add: { butter: 0.1 } },
  { id: 'anchor', slot: 'bindings', name: 'Anchor', brand: 'Vesper', price: 430, level: 8, text: 'Carbon backs. Every bit of pressure reaches the edge.', mul: { edgeRate: 1.06, grip: 1.03 }, add: { butter: -0.08 } },
  { id: 'cloud', slot: 'bindings', name: 'Hush', brand: 'Vesper', price: 560, level: 12, text: 'Deep cushioning for big landings.', mul: { land: 1.05, cliff: 1.1 }, add: { damp: 0.12 } },

  { id: 'universal', slot: 'wax', name: 'Universal', brand: 'Board Shed', price: 0, level: 1, text: 'Fine in everything, great in nothing.', mul: {} },
  { id: 'cold', slot: 'wax', name: 'Blue Hour', brand: 'Quarry', price: 60, level: 2, text: 'Hard wax. Quick below -8, sticky in slush.', mul: {} },
  { id: 'warm', slot: 'wax', name: 'Sugar', brand: 'Quarry', price: 60, level: 2, text: 'Soft spring wax. Beats the suction of wet snow.', mul: {} },
  { id: 'race', slot: 'wax', name: 'Nine Coats', brand: 'Plumb', price: 180, level: 9, text: 'Fast on groomers. Wears off in powder.', mul: { glide: 0.93 } },
];
export const gear = (id: string) => GEAR.find((g) => g.id === id)!;

export interface Fit { id: string; name: string; brand: string; price: number; level: number; o: Partial<Outfit>; sponsor?: string }
export const FITS: Fit[] = [
  { id: 'fit_house', name: 'House colours', brand: 'Cold Smoke', price: 0, level: 1, o: { jacket: 0xc2542b, accent: 0x20303c, pants: 0x2e3a3a, pattern: 1, head: 'helmet' } },
  { id: 'fit_pines', name: 'Evergreen', brand: 'Hollowpine', price: 180, level: 2, o: { jacket: 0x2f5a44, accent: 0xd8cda4, pants: 0x5a4a38, helmet: 0x20342c, gaiter: 0x7a5a3c, pattern: 0 } },
  { id: 'fit_salt', name: 'Harbour slicker', brand: 'Saltbox', price: 260, level: 3, o: { jacket: 0xe0b32c, accent: 0x1b2a3a, pants: 0x1f2d3a, helmet: 0xe8e4d8, frame: 0x1b2a3a, lens: 0x3a7ba0, pattern: 0 } },
  { id: 'fit_dusk', name: 'Alpenglow', brand: 'Vesper', price: 320, level: 5, o: { jacket: 0x9a4a68, accent: 0xe89a5a, pants: 0x33314a, helmet: 0x33314a, lens: 0xd8567a, gaiter: 0xe89a5a, pattern: 2 } },
  { id: 'fit_shop', name: 'Shop hand', brand: 'Mudroom', price: 300, level: 6, o: { jacket: 0x8c7b62, accent: 0x3c4a50, pants: 0x3c4a50, head: 'beanie', helmet: 0xb84a2a, gloves: 0x8a6a48, pattern: 3 } },
  { id: 'fit_patrol', name: 'Volunteer', brand: 'Hollow Range', price: 450, level: 8, o: { jacket: 0xb3241c, accent: 0xf0f2f2, pants: 0x15191c, helmet: 0xb3241c, pattern: 1 } },
  { id: 'fit_ice', name: 'Meltwater', brand: 'Saltbox', price: 480, level: 9, o: { jacket: 0x9ccad6, accent: 0x235a70, pants: 0xdde5e6, helmet: 0xf2f5f5, frame: 0xf2f5f5, lens: 0x35c0c8, pattern: 2 } },
  { id: 'fit_race', name: 'Start list', brand: 'Plumb', price: 620, level: 12, o: { jacket: 0x14181b, accent: 0xe03a24, pants: 0x14181b, helmet: 0xe03a24, frame: 0x14181b, lens: 0xe8b23c, pattern: 3 } },
  { id: 'fit_heir', name: 'Sunday best', brand: 'Grayling & Sons', price: 900, level: 15, o: { jacket: 0x4a3626, accent: 0xb88a4a, pants: 0x6a6456, head: 'beanie', helmet: 0x6a2c22, gloves: 0x5a3f28, gaiter: 0x6a2c22, pattern: 1 } },
  { id: 'fit_night', name: 'Last chair', brand: 'Ninth Chair', price: 1100, level: 18, o: { jacket: 0x1a2440, accent: 0xf0d060, pants: 0x0f1526, helmet: 0x1a2440, lens: 0xf0d060, gaiter: 0xf0d060, pattern: 2 } },
];
export const LENSES: [string, number][] = [['Amber', 0xd8842a], ['Rose', 0xd8567a], ['Glacier', 0x35a8c8], ['Moss', 0x6aa06a], ['Mirror', 0xc9d4d8], ['Smoke', 0x2c3438], ['Sunrise', 0xe8b23c], ['Violet', 0x7a58b8]];

// ------------------------------------------------------------------ challenges
export type Ev = 'trick' | 'bail' | 'run' | 'trail' | 'near' | 'first' | 'speed' | 'drop' | 'rail' | 'lift' | 'find' | 'contest' | 'carves' | 'flow' | 'distance' | 'line' | 'photo';
export interface Goal { text: string; ev: Ev; goal: number; mode?: 'sum' | 'max'; test: (d: any) => number; level?: number; reward?: number }
const yes = (b: boolean) => (b ? 1 : 0);
export const DAILY_POOL: Goal[] = [
  { text: 'Land a 360 off Big Kicker', ev: 'trick', goal: 1, test: (d) => yes(d.feature === 'fk3' && d.spin >= 360) },
  { text: 'Land a 540 off Big Kicker', ev: 'trick', goal: 1, level: 5, test: (d) => yes(d.feature === 'fk3' && d.spin >= 540) },
  { text: 'Land a 720 off Big Kicker', ev: 'trick', goal: 1, level: 9, test: (d) => yes(d.feature === 'fk3' && d.spin >= 720) },
  { text: 'Ride North Chute without touching a tree', ev: 'trail', goal: 1, level: 11, test: (d) => yes(d.id === 'north_chute' && !d.brush && !d.bails) },
  { text: 'Top to bottom on Woodsmoke, no bails', ev: 'trail', goal: 1, test: (d) => yes(d.id === 'woodsmoke' && !d.bails) },
  { text: 'Finish First Light in under 3:30', ev: 'trail', goal: 1, test: (d) => yes(d.id === 'first_light' && d.time < 210) },
  { text: 'Finish Lantern in under 1:50', ev: 'trail', goal: 1, level: 3, test: (d) => yes(d.id === 'lantern' && d.time < 110) },
  { text: 'Link 12 carves without a skid', ev: 'carves', goal: 12, mode: 'max', test: (d) => d.n },
  { text: 'Link 20 carves without a skid', ev: 'carves', goal: 20, mode: 'max', level: 4, test: (d) => d.n },
  { text: 'Thread 10 trees', ev: 'near', goal: 10, test: () => 1 },
  { text: 'Lay 400 m of first tracks', ev: 'first', goal: 400, test: (d) => d.m },
  { text: 'Hit 80 km/h', ev: 'speed', goal: 80, mode: 'max', test: (d) => d.kmh },
  { text: 'Hit 100 km/h', ev: 'speed', goal: 100, mode: 'max', level: 6, test: (d) => d.kmh },
  { text: 'Grab every air on one run, four or more', ev: 'run', goal: 1, test: (d) => yes(d.grabbed >= 4) },
  { text: 'Slide three different rails or boxes', ev: 'rail', goal: 3, test: (d) => yes(d.fresh) },
  { text: 'Land a backflip', ev: 'trick', goal: 1, level: 3, test: (d) => yes(d.flips > 0) },
  { text: 'Score 8,000 in one run', ev: 'run', goal: 8000, mode: 'max', test: (d) => d.score },
  { text: 'Score 25,000 in one run', ev: 'run', goal: 25000, mode: 'max', level: 7, test: (d) => d.score },
  { text: 'Drop a cliff and ride away', ev: 'drop', goal: 1, level: 14, test: () => 1 },
  { text: 'Butter a 360 on the flats', ev: 'trick', goal: 1, test: (d) => yes(d.kind === 'butter' && d.spin >= 360) },
  { text: 'Fill the Flow meter', ev: 'flow', goal: 4, mode: 'max', test: (d) => d.level },
  { text: 'Hold a grab for a full second', ev: 'trick', goal: 1, test: (d) => yes(d.hold >= 1) },
  { text: 'Ride two different lifts', ev: 'lift', goal: 2, test: (d) => yes(d.fresh) },
  { text: 'Cross the finish on Rattler without falling', ev: 'trail', goal: 1, test: (d) => yes(d.id === 'rattler' && !d.bails) },
  { text: 'Survive Hammerfall top to bottom', ev: 'trail', goal: 1, level: 11, test: (d) => yes(d.id === 'hammerfall' && !d.bails) },
  { text: 'Carve Wide Open edge to edge, 16 linked', ev: 'carves', goal: 16, mode: 'max', level: 8, test: (d) => (d.trail === 'wide_open' ? d.n : 0) },
];

export interface Mission extends Goal { id: string; title: string; brief: string; cash: number }
export interface Sponsor { id: string; name: string; what: string; level: number; rep: number; colour: number; contact: string; hello: string; signed: string; missions: Mission[]; perk: string }
export const SPONSORS: Sponsor[] = [
  { id: 'mudroom', name: 'Mudroom', what: 'Boots and soft boards', level: 2, rep: 0, colour: 0xc9566b, contact: 'Pim', perk: 'Noodle 150 and 10% extra trick cash', hello: 'We make boots for people who miss the last bus. Show us you can press.', signed: 'You are on the shelf now. Boots are in the post.',
    missions: [
      { id: 'm1', title: 'Shop video', brief: 'Film a butter for the shop screen.', text: 'Butter a 180 anywhere', ev: 'trick', goal: 1, cash: 90, test: (d) => yes(d.kind === 'butter') },
      { id: 'm2', title: 'Rail jam', brief: 'Win the Tuesday rail jam: five slides, no slams, one run.', text: 'Five rails in one run without a bail', ev: 'run', goal: 1, cash: 160, test: (d) => yes(d.rails >= 5 && !d.bails) },
      { id: 'm3', title: 'Long box, long day', brief: 'Pull the Long Box end to end.', text: 'Full pull on the Long Box', ev: 'rail', goal: 1, cash: 160, test: (d) => yes(d.id === 'fr7' && d.full) },
    ] },
  { id: 'hollowpine', name: 'Hollowpine', what: 'Freeride boards', level: 5, rep: 20, colour: 0x2f5a44, contact: 'Marit', perk: 'Longshadow 164 and double first-track cash', hello: 'Our boards come from trees that fell on their own. We want riders who listen.', signed: 'Good. Go somewhere quiet and tell us about it later.',
    missions: [
      { id: 'h1', title: 'Clip in the trees', brief: 'We need twelve seconds of someone weaving Tinderbox Glades.', text: 'Thread 6 trees in one run', ev: 'run', goal: 6, mode: 'max', cash: 200, test: (d) => d.near },
      { id: 'h2', title: 'Quiet morning', brief: 'Be the first one there.', text: 'Lay 600 m of first tracks', ev: 'first', goal: 600, cash: 220, test: (d) => d.m },
      { id: 'h3', title: 'Off the map edge', brief: 'Step off something tall and stay standing.', text: 'Land a drop of 4 m or more', ev: 'drop', goal: 4, mode: 'max', cash: 320, test: (d) => d.h },
    ] },
  { id: 'plumb', name: 'Plumb', what: 'Race boards', level: 7, rep: 45, colour: 0xb8291f, contact: 'Ansel', perk: 'Level 162 and faster wax', hello: 'I have a stopwatch and an opinion. Bring me numbers.', signed: 'Adequate. Which is the best word I own.',
    missions: [
      { id: 'p1', title: 'Baseline', brief: 'One clean carve set.', text: 'Link 18 carves', ev: 'carves', goal: 18, mode: 'max', cash: 220, test: (d) => d.n },
      { id: 'p2', title: 'Terminal', brief: 'Blacksmith is groomed at four in the morning for exactly this.', text: 'Reach 110 km/h', ev: 'speed', goal: 110, mode: 'max', cash: 280, test: (d) => d.kmh },
      { id: 'p3', title: 'Against the clock', brief: 'Take a gold on any legendary line.', text: 'Earn a gold line time', ev: 'line', goal: 1, cash: 400, test: (d) => yes(d.medal >= 3) },
    ] },
  { id: 'saltbox', name: 'Saltbox Outerwear', what: 'Jackets for bad weather', level: 9, rep: 80, colour: 0xe0b32c, contact: 'Odile', perk: 'Meltwater kit and storm-day XP', hello: 'Anyone looks good in sunshine. Call me when the lifts are icing up.', signed: 'You smell like a wet dog. Perfect. Welcome.',
    missions: [
      { id: 's1', title: 'Weather window', brief: 'Ride when nobody else will.', text: 'Finish 3 runs in falling snow', ev: 'run', goal: 3, cash: 260, test: (d) => yes(d.storm) },
      { id: 's2', title: 'Cover shot', brief: 'Take a photo while it is dumping.', text: 'Photo in a storm', ev: 'photo', goal: 1, cash: 200, test: (d) => yes(d.storm) },
      { id: 's3', title: 'Rime line', brief: 'Something steep, something white, no falls.', text: 'Clean double black in falling snow', ev: 'trail', goal: 1, cash: 420, test: (d) => yes(d.rating === 'double' && d.storm && !d.bails) },
    ] },
  { id: 'ninth', name: 'Ninth Chair', what: 'The board you wanted at twelve', level: 12, rep: 140, colour: 0xe8641b, contact: 'Lou', perk: 'Regular 153 and a pro model graphic', hello: 'We watched your clips. Twice. Do you have a third trick?', signed: 'Your name is going on a topsheet. Do not make it weird.',
    missions: [
      { id: 'n1', title: 'Three hits', brief: 'Something different on every jump.', text: 'Three different 540s or bigger in one run', ev: 'run', goal: 3, mode: 'max', cash: 380, test: (d) => d.big },
      { id: 'n2', title: 'Podium', brief: 'Any contest. Any step.', text: 'Finish top three in a contest', ev: 'contest', goal: 1, cash: 420, test: (d) => yes(d.place <= 3) },
      { id: 'n3', title: 'Ender', brief: 'Give the editor an ending.', text: 'Land a trick worth 9.0 or more', ev: 'trick', goal: 9, mode: 'max', cash: 600, test: (d) => d.total },
    ] },
  { id: 'grayling', name: 'Grayling & Sons', what: 'Hand-pressed since before the lifts', level: 18, rep: 240, colour: 0x8a6a48, contact: 'Old Grayling', perk: 'Heirloom 157', hello: 'My father skied to the post office. What have you done today?', signed: 'I pressed this one with my own hands. Bring it back scratched.',
    missions: [
      { id: 'g1', title: 'All four', brief: 'Know the range before you represent it.', text: 'Ride a full run on every peak', ev: 'trail', goal: 4, cash: 600, test: (d) => yes(d.freshPeak) },
      { id: 'g2', title: 'The long quiet', brief: 'Cathedral, top to bottom, on your feet.', text: 'Cathedral without a bail', ev: 'trail', goal: 1, cash: 800, test: (d) => yes(d.id === 'cathedral' && !d.bails) },
      { id: 'g3', title: 'World final', brief: 'You know the one.', text: 'Win the tour final', ev: 'contest', goal: 1, cash: 1500, test: (d) => yes(d.final && d.place === 1) },
    ] },
];

// ------------------------------------------------------------------ rivals
export interface Rival { id: string; name: string; tag: string; style: Tree; base: number; grow: number; o: Partial<Outfit>; art: BoardArt; lines: { hi: string[]; chat: string[]; win: string[]; lose: string[] } }
export const RIVALS: Rival[] = [
  { id: 'juno', name: 'Juno Vance', tag: 'Park regular, professional sceptic', style: 'freestyle', base: 0.3, grow: 0.03, o: { jacket: 0x7a2f55, accent: 0xe8c23c, pants: 0x22262e, head: 'beanie', helmet: 0xe8c23c, lens: 0xd8567a, pattern: 2, skin: 0x8a5a3c, hair: 0x15100d }, art: art(3, 81, 0x7a2f55, 0xe8c23c, 0xf0e4cf, 'MUDROOM'),
    lines: { hi: ['Oh good, a witness.', 'You again. The hill has other chairs, you know.', 'Is that a rental? It is brave to be this public about it.'], chat: ['Big Kicker is running fast today. You could borrow some of my speed. You will need it.', 'I landed it nine times yesterday. I counted because nobody else was there.', 'You carve like someone reading instructions.', 'If you squint, your last run was almost a run.', 'The Crucible is icy on the left wall. I am telling you because I want to beat you, not visit you.'], win: ['Write that down. Date and time.', 'You were close. In the sense that we were on the same mountain.'], lose: ['The sun was in my eyes. The sun is always in my eyes when you win.', 'Fine. Once. That is a one-time thing.'] } },
  { id: 'bram', name: 'Bram Tolliver', tag: 'Fifty-one winters, zero airtime', style: 'racing', base: 0.38, grow: 0.022, o: { jacket: 0x1f4a6a, accent: 0xe8e4d8, pants: 0x1a1d20, helmet: 0xe8e4d8, lens: 0xe8b23c, pattern: 3, skin: 0xd8a888, hair: 0xb8b4aa }, art: art(1, 82, 0xb8291f, 0xf4f4ee, 0x14181b, 'PLUMB'),
    lines: { hi: ['Mind the bar. Mind it properly.', 'Morning. Corduroy lasts until ten. After that it is jazz.', 'I had this chair before you were waxed.'], chat: ['You are standing on your back foot. The back foot is where runs go to die.', 'Frostbite never gets sun. Neither do I. We understand each other.', 'They took out the rope tow in my day. Best thing they ever did. I miss it terribly.', 'Speed is only good manners at a steep angle.', 'There used to be a chair out past the lake. One seat. Nobody took it down. Nobody took it, either.'], win: ['Slow is smooth. Smooth was faster.', 'Good effort. Terrible line.'], lose: ['Well. That was carved, not skidded. I will allow it.', 'I shall be telling people I taught you.'] } },
  { id: 'wren', name: 'Wren Okoro', tag: 'Goes where the signs stop', style: 'freeride', base: 0.34, grow: 0.028, o: { jacket: 0x3a5a4a, accent: 0xd88a3c, pants: 0x4a4238, helmet: 0x2a3a34, lens: 0x35a8c8, pattern: 0, skin: 0x5a3826, hair: 0x120d0a }, art: art(6, 83, 0x20342c, 0xd8cda4, 0x7fa38c, 'HOLLOWPINE'),
    lines: { hi: ['Shh. Listen. It is still falling up top.', 'You look like someone who follows signs.', 'Hey. Snow is good today. Do not tell anyone.'], chat: ['See that shadow left of the towers? There is a line in it. Mark it before we pass.', 'Wind came from the west all night. So the good stuff is on the east side. Obviously.', 'If the snow says whumpf, you say goodbye.', 'I found a goggle strap in a tree last week. No goggles. Just the strap, waving.', 'Hush Glade fills in while you sleep. It is very polite like that.'], win: ['The mountain liked my way better. No hard feelings.', 'You rode the map. I rode the snow.'], lose: ['Okay. Show me where you turned.', 'That was a good line. I am a little annoyed at how good.'] } },
  { id: 'dax', name: 'Dax Fennimore', tag: 'Always filming, mostly himself', style: 'freestyle', base: 0.26, grow: 0.036, o: { jacket: 0xe8e4d8, accent: 0x35c0c8, pants: 0xe8641b, helmet: 0x35c0c8, frame: 0xffffff, lens: 0xc9d4d8, pattern: 1, skin: 0xe0b090, hair: 0xc89a50 }, art: art(5, 84, 0x35c0c8, 0xe8e4d8, 0xe8641b, 'VESPER'),
    lines: { hi: ['You are in my shot. No, stay, you are great for scale.', 'What is up, mountain. And you. You too.', 'Say something for the clip. Not that.'], chat: ['I am calling it the Dax Attack. It is a method, but I say it louder.', 'My last video has eleven views. Quality views.', 'Do you ever just feel the brand? Like, in your knees?', 'My board has a name. It is also Dax.', 'If I bail, you saw nothing. If I land, you saw everything.'], win: ['Clip it. Clip it. Tell me you were filming.', 'I would like to thank me.'], lose: ['We are cutting that part.', 'You got lucky and also you were better. Mostly the first one.'] } },
];
export const rival = (id: string) => RIVALS.find((r) => r.id === id)!;
export const EXTRAS = ['Ines Calloway', 'Rook Ambler', 'Tamsin Verity', 'Oskar Pinder', 'Lio Marchbanks', 'Fern Attwater', 'Koji Bellweather', 'Saskia Drum', 'Percy Holt', 'Nell Garrity', 'Ansa Brightwell', 'Milo Quist'];

// ------------------------------------------------------------------ Line Hunter
export interface Line { id: string; name: string; rating: 'black' | 'double' | 'blue'; level: number; text: string; pts: [number, number][]; gold: number; silver: number; bronze: number }
/** gates in riding order; the times come from tools/time-lines.ts */
export const LINES: Line[] = [
  { id: 'tinder', name: 'Tinderbox', rating: 'blue', level: 2, text: 'In at Woodsmoke, out at Lantern, nothing but trunks between.', pts: LINE_PTS.tinder, gold: 38, silver: 52, bronze: 70 },
  { id: 'splitrail', name: 'Split Rail', rating: 'black', level: 3, text: 'Off the back of Hearth, over the old fence line.', pts: LINE_PTS.splitrail, gold: 40, silver: 50, bronze: 66 },
  { id: 'sparrow', name: 'Sparrow Drop', rating: 'black', level: 5, text: 'The trees that swallow the Anvil Express.', pts: LINE_PTS.sparrow, gold: 46, silver: 60, bronze: 78 },
  { id: 'halfmoon', name: 'Half Moon', rating: 'black', level: 8, text: 'A long left arc under the Halo rim.', pts: LINE_PTS.halfmoon, gold: 40, silver: 50, bronze: 64 },
  { id: 'anviledge', name: 'Hot Iron', rating: 'double', level: 11, text: 'Between the tram towers. Everyone in the cabin will see.', pts: LINE_PTS.anviledge, gold: 48, silver: 59, bronze: 78 },
  { id: 'coldcase', name: 'Cold Case', rating: 'double', level: 11, text: 'North Chute, skier\'s right, where the sun has never been.', pts: LINE_PTS.coldcase, gold: 58, silver: 74, bronze: 98 },
  { id: 'eastwing', name: 'East Wing', rating: 'double', level: 14, text: 'From the boot pack, down the pillows to the lake.', pts: LINE_PTS.eastwing, gold: 64, silver: 84, bronze: 112 },
  { id: 'signal', name: 'Signal Fire', rating: 'double', level: 16, text: 'A thousand vertical metres in a single thought.', pts: LINE_PTS.signal, gold: 62, silver: 84, bronze: 110 },
  { id: 'nave', name: 'High Mass', rating: 'double', level: 16, text: 'Every cliff on Cathedral, in order.', pts: LINE_PTS.nave, gold: 70, silver: 88, bronze: 116 },
  { id: 'stash', name: 'The Rumour', rating: 'black', level: 1, text: 'Past the end of the last sign.', pts: LINE_PTS.stash, gold: 58, silver: 73, bronze: 95 },
];

// ------------------------------------------------------------------ lost things
export interface Find { id: string; kind: 'goggles' | 'sign' | 'part'; x: number; z: number; name: string; text: string; from?: string }
export const FINDS: Find[] = [
  { id: 'g1', kind: 'goggles', x: 2238, z: 4108, name: 'Orange goggles', text: 'Strap says R. AMBLER. They have been cold for years.' },
  { id: 'g2', kind: 'goggles', x: 1932, z: 4040, name: 'Cracked lens', text: 'Someone met a pine here and lost the argument.' },
  { id: 'g3', kind: 'goggles', x: 2545, z: 4680, name: 'Kid goggles', text: 'Sticker of a bear on the frame.', from: 'hearth_quad' },
  { id: 'g4', kind: 'goggles', x: 2330, z: 4300, name: 'Mirrored pair', text: 'Still reflecting. Still smug.', from: 'hearth_quad' },
  { id: 'g5', kind: 'goggles', x: 1640, z: 4170, name: 'Fogged pair', text: 'Permanently fogged. A museum piece.' },
  { id: 'g6', kind: 'goggles', x: 2914, z: 4286, name: 'Creek goggles', text: 'They floated once.', from: 'gondola' },
  { id: 'g7', kind: 'goggles', x: 2450, z: 3560, name: 'Welding goggles', text: 'From the lift crew, presumably.', from: 'old_flint' },
  { id: 'g8', kind: 'goggles', x: 3192, z: 3620, name: 'Birdwatcher\'s pair', text: 'Sparrow Trees, naturally.', from: 'anvil_express' },
  { id: 'g9', kind: 'goggles', x: 3930, z: 3730, name: 'Lakeside pair', text: 'One lens amber, one lens rose.' },
  { id: 'g10', kind: 'goggles', x: 2130, z: 2160, name: 'Halo pair', text: 'Sun-bleached to the colour of toast.', from: 'halo_quad' },
  { id: 'g11', kind: 'goggles', x: 3120, z: 2960, name: 'Tram goggles', text: 'Dropped from forty metres. Not a scratch.', from: 'tram' },
  { id: 'g12', kind: 'goggles', x: 3420, z: 1830, name: 'Frozen pair', text: 'You had to chip them out.', from: 'northlight' },
  { id: 'g13', kind: 'goggles', x: 4562, z: 2700, name: 'Hush pair', text: 'Wrapped around a branch, very carefully.' },
  { id: 'g14', kind: 'goggles', x: 4590, z: 3006, name: 'Blue Room pair', text: 'Everything looks blue through them. Everything is blue.' },
  { id: 's1', kind: 'sign', x: 2120, z: 4300, name: 'Sign: KINDLING ROPE TOW', text: 'Hearth had a tow before it had a chair.' },
  { id: 's2', kind: 'sign', x: 1560, z: 3920, name: 'Sign: LADIES MUST TELEMARK', text: 'The Hollow Range has apologised.' },
  { id: 's3', kind: 'sign', x: 2640, z: 3700, name: 'Sign: OLD FLINT, 5 CENTS', text: 'It has gone up since.', from: 'old_flint' },
  { id: 's4', kind: 'sign', x: 3700, z: 3560, name: 'Sign: NO DOGS PAST LAKE', text: 'There are tooth marks on it.' },
  { id: 's5', kind: 'sign', x: 1920, z: 2020, name: 'Sign: HALO CLUB, MEMBERS', text: 'The club was four people.', from: 'halo_quad' },
  { id: 's6', kind: 'sign', x: 3268, z: 1990, name: 'Sign: BEWARE OF SHADE', text: 'Frostbite, before it had a name.', from: 'northlight' },
  { id: 'p1', kind: 'part', x: 3010, z: 4760, name: 'Brass lift token', text: 'Stamped THIMBLE. There is no Thimble on the map.', from: 'gondola' },
  { id: 'p2', kind: 'part', x: 2700, z: 2600, name: 'Lift crew logbook', text: '"Greased the single. Locked the hut. Key where it always is." 14 March, a long time ago.', from: 'anvil_express' },
  { id: 'p3', kind: 'part', x: 4632, z: 3190, name: 'Rusted key', text: 'It was under the mat of the Lost Cabin. Of course it was.' },
];
