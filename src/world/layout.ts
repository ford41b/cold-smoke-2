// Hand-authored layout of the Hollow Range. Coordinates are metres:
// x = east, z = south (so -z is north), heights are metres above sea level.
// The bake tool (tools/bake-world.mjs) turns this into terrain; the runtime
// imports it for names, ratings and feature placement.

export const WORLD = {
  size: 6144,
  cell: 4,
  n: 1536,
  mapN: 768,
  mapCell: 8,
  minH: 1300,
  maxH: 3100,
  backN: 512,
  backCell: 64,
  treeline: 2330,
} as const;

export type Rating = 'green' | 'blue' | 'black' | 'double' | 'park' | 'track';
export type PeakId = 'hearth' | 'anvil' | 'halo' | 'hollowback' | 'thimble';

/** Ridge polylines [x, z, height]. `s` = flank steepness (tan of crest slope). */
export const RIDGES: { pts: [number, number, number][]; s: number }[] = [
  // Halo cirque and the north arc to the Anvil
  { s: 0.8, pts: [[1650, 1700, 2800], [1950, 1330, 2640], [2350, 1200, 2500], [2750, 1380, 2400], [3010, 1760, 2370], [3180, 2250, 2430], [3450, 2650, 2610]] },
  { s: 0.74, pts: [[1650, 1700, 2800], [1480, 2150, 2620], [1560, 2650, 2430], [1780, 3150, 2230], [2010, 3640, 2130]] },
  { s: 0.7, pts: [[1650, 1700, 2800], [1150, 1550, 2450], [700, 1700, 2200], [250, 1900, 2050]] },
  { s: 0.75, pts: [[1650, 1700, 2800], [1500, 1250, 2480], [1300, 800, 2250], [1100, 300, 2150]] },
  // Hearth Hill
  { s: 0.5, pts: [[2010, 3640, 2130], [2150, 4000, 1975], [2250, 4350, 1800], [2330, 4650, 1650]] },
  { s: 0.5, pts: [[2010, 3640, 2130], [1650, 3850, 1990], [1400, 4150, 1830], [1450, 4600, 1650]] },
  { s: 0.55, pts: [[1650, 3850, 1990], [1100, 3700, 1900], [600, 3950, 1800]] },
  // The Anvil
  { s: 0.68, pts: [[3450, 2650, 2610], [3430, 3060, 2400], [3500, 3500, 2200], [3450, 3950, 1990], [3350, 4400, 1760]] },
  { s: 0.85, pts: [[3450, 2650, 2610], [3800, 2480, 2430], [4200, 2250, 2300], [4560, 1950, 2480], [5000, 1650, 2890]] },
  // Hollowback
  { s: 0.8, pts: [[5000, 1650, 2890], [5250, 2150, 2700], [5380, 2750, 2450], [5420, 3350, 2270], [5480, 3850, 2340], [5500, 4400, 2050], [5400, 4900, 1750]] },
  { s: 0.85, pts: [[5000, 1650, 2890], [5000, 1150, 2700], [4850, 650, 2400], [4200, 450, 2180], [3600, 420, 2080], [3000, 600, 2200], [2350, 1200, 2500]] },
  { s: 0.8, pts: [[5000, 1650, 2890], [5450, 1450, 2600], [5950, 1300, 2350]] },
  { s: 0.7, pts: [[5380, 2750, 2450], [5850, 2850, 2250]] },
  // South side of the valley: the view from every lift
  { s: 0.75, pts: [[300, 6350, 2150], [1200, 6260, 2050], [2200, 6400, 2300], [3300, 6300, 2150], [4300, 6420, 2380], [5400, 6300, 2200], [6300, 6200, 2100]] },
];

/** Drainage lines [x, z, height]: the creeks and rivers everything runs down to. */
export const DRAINS: [number, number, number][][] = [
  // the valley river
  [[-300, 5420, 1460], [900, 5300, 1478], [1700, 5215, 1488], [2990, 5215, 1497], [3700, 5290, 1510], [4500, 5340, 1525], [6500, 5520, 1552]],
  // Ember Creek, out of Halo Bowl
  [[2180, 1880, 2270], [2400, 2480, 2160], [2580, 3020, 2005], [2800, 3450, 1888], [2960, 3890, 1775], [3030, 4400, 1640], [2990, 5140, 1500]],
  // the lake creek
  [[4620, 2550, 2040], [4490, 3080, 1890], [4340, 3500, 1840], [4330, 3800, 1775], [4120, 4350, 1668], [3700, 4850, 1556], [3400, 5215, 1505]],
  // North Basin
  [[4350, 1330, 1990], [3950, 1360, 1880], [3600, 1400, 1820], [3560, 900, 1800]],
  [[2950, 900, 1960], [3560, 900, 1800]],
  // back of Hearth
  [[1000, 3000, 1880], [620, 4300, 1640], [350, 5380, 1466]],
  [[1720, 4500, 1625], [1680, 5215, 1488]],
  [[2560, 4300, 1700], [2700, 5000, 1512]],
  // outer valleys
  [[600, 900, 1980], [-400, 1300, 1900]],
  [[2100, 500, 1980], [2300, -400, 1850]],
  [[5700, 800, 2050], [6600, 300, 1950]],
  [[5950, 2100, 1980], [6120, 3500, 1810], [5950, 4700, 1610], [5900, 5500, 1546]],
  [[4950, 3500, 1980], [4800, 4500, 1700], [4700, 5340, 1528]],
  [[3850, 3300, 2010], [3800, 4100, 1790], [3500, 4900, 1545]],
];

export interface TrailDef {
  id: string;
  name: string;
  rating: Rating;
  peak: PeakId;
  /** groomed corduroy, moguls, natural snow, or park shaping */
  snow: 'groomed' | 'moguls' | 'natural' | 'park' | 'track';
  width: number;
  /** false = keep the raw mountain, only map the line */
  grade: boolean;
  pts: [number, number][];
  /** starts closed until a storm drops enough snow */
  stormOnly?: boolean;
  note?: string;
}

export const TRAILS: TrailDef[] = [
  // ---- Hearth Hill
  { id: 'first_light', name: 'First Light', rating: 'green', peak: 'hearth', snow: 'groomed', width: 40, grade: true,
    pts: [[2010, 3645], [1700, 3760], [1420, 4000], [1480, 4260], [1780, 4330], [2020, 4430], [2010, 4640], [1830, 4820], [1960, 5010], [2280, 5070], [2560, 5090], [2850, 5090]],
    note: 'The long way down. Wide, mellow and the first run most locals ever rode.' },
  { id: 'woodsmoke', name: 'Woodsmoke', rating: 'blue', peak: 'hearth', snow: 'groomed', width: 36, grade: true,
    pts: [[2010, 3650], [2038, 3800], [2100, 3990], [2055, 4180], [2190, 4370], [2430, 4520], [2480, 4720], [2660, 4900], [2855, 5080]],
    note: 'Rolling corduroy through the pines. Holds its edge all morning.' },
  { id: 'lantern', name: 'Lantern', rating: 'blue', peak: 'hearth', snow: 'groomed', width: 32, grade: true,
    pts: [[2025, 3645], [2250, 3780], [2420, 3960], [2400, 4180], [2580, 4350], [2610, 4560], [2740, 4760], [2870, 5075]],
    note: 'Steeper than it looks from the chair.' },
  { id: 'cobblestone', name: 'Cobblestone', rating: 'black', peak: 'hearth', snow: 'moguls', width: 30, grade: true,
    pts: [[2030, 3640], [2210, 3670], [2430, 3740], [2640, 3800], [2850, 3870], [2950, 3920]],
    note: 'Bumps, top to bottom. Bring knees.' },
  { id: 'foundry', name: 'The Foundry', rating: 'park', peak: 'hearth', snow: 'park', width: 58, grade: true,
    pts: [[2020, 4430], [2150, 4600], [2270, 4790], [2400, 4960], [2520, 5080]],
    note: 'Terrain park: jump line, rail garden and the halfpipe.' },
  { id: 'rattler', name: 'Rattler Boardercross', rating: 'track', peak: 'hearth', snow: 'track', width: 20, grade: true,
    pts: [[2470, 3990], [2620, 4080], [2720, 4200], [2690, 4340], [2790, 4450], [2750, 4590], [2850, 4710], [2880, 4870], [2920, 5050]],
    note: 'Berms, rollers and a finish-line jump. Four riders, one line.' },
  // ---- Beginner area
  { id: 'cub_meadow', name: 'Cub Meadow', rating: 'green', peak: 'hearth', snow: 'groomed', width: 60, grade: true,
    pts: [[3260, 4850], [3215, 4960], [3130, 5080]],
    note: 'Magic carpet and a small jump line. Everyone starts here.' },
  // ---- Creek
  { id: 'creekbed', name: 'Creekbed', rating: 'green', peak: 'anvil', snow: 'groomed', width: 32, grade: true,
    pts: [[2810, 3470], [2870, 3650], [2965, 3890], [2930, 4150], [3035, 4400], [3050, 4700], [3052, 4900], [3032, 5070]],
    note: 'Follows Ember Creek from Midway to the village.' },
  { id: 'runout', name: 'The Runout', rating: 'blue', peak: 'halo', snow: 'groomed', width: 34, grade: true,
    pts: [[2400, 2490], [2500, 2760], [2580, 3020], [2690, 3260], [2795, 3440]],
    note: 'Halo Bowl to Midway in one breath.' },
  // ---- The Anvil
  { id: 'blacksmith', name: 'Blacksmith', rating: 'black', peak: 'anvil', snow: 'groomed', width: 34, grade: true,
    pts: [[3450, 2665], [3420, 2860], [3440, 3060], [3500, 3260], [3330, 3430], [3080, 3400], [2830, 3455]],
    note: 'Groomed, steep and fast. The tram queue starts here.' },
  { id: 'hammerfall', name: 'Hammerfall', rating: 'double', peak: 'anvil', snow: 'moguls', width: 28, grade: true,
    pts: [[3425, 2655], [3288, 2800], [3140, 2975], [2985, 3195], [2830, 3430]],
    note: 'Straight down the fall line, directly under the tram.' },
  { id: 'slow_burn', name: 'Slow Burn', rating: 'blue', peak: 'anvil', snow: 'groomed', width: 38, grade: true,
    pts: [[3440, 3085], [3690, 3120], [3890, 3300], [3820, 3540], [3600, 3620], [3620, 3840], [3860, 3960], [3980, 4180], [3800, 4380], [3540, 4420], [3420, 4600], [3520, 4790], [3340, 4900], [3190, 5060], [3050, 5100]],
    note: 'Three and a half kilometres. Your legs will know.' },
  { id: 'gallery', name: 'The Gallery', rating: 'blue', peak: 'anvil', snow: 'groomed', width: 20, grade: true,
    pts: [[3420, 3080], [3240, 2960], [3060, 2810], [2880, 2650], [2640, 2540], [2410, 2485]],
    note: 'High traverse to Halo Bowl with the best view on the hill.' },
  { id: 'north_chute', name: 'North Chute', rating: 'double', peak: 'anvil', snow: 'natural', width: 18, grade: false,
    pts: [[3455, 2640], [3480, 2480], [3510, 2250], [3540, 1980], [3570, 1700], [3610, 1400]],
    note: 'The line you can see from the village. Cold, steep and shaded.' },
  { id: 'frostbite', name: 'Frostbite', rating: 'black', peak: 'anvil', snow: 'groomed', width: 32, grade: true,
    pts: [[3160, 2235], [3178, 2080], [3140, 1900], [3290, 1720], [3450, 1560], [3600, 1395]],
    note: 'North facing groomer. Never sees sun, always sees ice.' },
  { id: 'tongs', name: 'Tongs', rating: 'double', peak: 'anvil', snow: 'natural', width: 16, grade: false, stormOnly: true,
    pts: [[3015, 1765], [3160, 1665], [3350, 1530], [3580, 1400]],
    note: 'Twin rock walls. Opens after storms.' },
  { id: 'backdoor', name: 'Backdoor', rating: 'blue', peak: 'anvil', snow: 'groomed', width: 24, grade: true,
    pts: [[3170, 2262], [3040, 2390], [2860, 2470], [2640, 2505], [2410, 2480]],
    note: 'The way home from the north side.' },
  // ---- Mount Halo
  { id: 'wide_open', name: 'Wide Open', rating: 'blue', peak: 'halo', snow: 'groomed', width: 70, grade: true,
    pts: [[1745, 1850], [1880, 1730], [2070, 1690], [2250, 1820], [2300, 2060], [2300, 2270], [2405, 2460]],
    note: 'Above the trees. Carve it edge to edge.' },
  { id: 'corona', name: 'Penumbra', rating: 'black', peak: 'halo', snow: 'natural', width: 40, grade: false,
    pts: [[1745, 1845], [1800, 1650], [1980, 1420], [2200, 1400], [2360, 1600], [2400, 1900], [2400, 2200], [2400, 2470]],
    note: 'Ride the rim, drop where you dare.' },
  { id: 'eclipse', name: 'Eclipse', rating: 'double', peak: 'halo', snow: 'natural', width: 16, grade: false, stormOnly: true,
    pts: [[1655, 1710], [1750, 1960], [1900, 2180], [2120, 2370], [2390, 2480]],
    note: 'Cornice entry, then a couloir that hides the sun.' },
  // ---- Hollowback (backcountry)
  { id: 'smoke_signal', name: 'Smoke Signal', rating: 'double', peak: 'hollowback', snow: 'natural', width: 60, grade: false,
    pts: [[4995, 1665], [4930, 1900], [4800, 2200], [4680, 2550], [4570, 2850], [4490, 3050]],
    note: 'A thousand metres of untracked south-west face.' },
  { id: 'pillow_talk', name: 'Pillow Talk', rating: 'double', peak: 'hollowback', snow: 'natural', width: 40, grade: false,
    pts: [[4570, 1955], [4540, 2150], [4470, 2400], [4450, 2700], [4470, 2980]],
    note: 'Stacked pillows, one soft landing after another.' },
  { id: 'cathedral', name: 'Cathedral', rating: 'double', peak: 'hollowback', snow: 'natural', width: 40, grade: false,
    pts: [[5010, 1670], [5130, 1930], [5080, 2280], [4900, 2620], [4660, 2920]],
    note: 'Big cliffs, big silence.' },
  { id: 'long_way_home', name: 'Long Way Home', rating: 'green', peak: 'hollowback', snow: 'groomed', width: 16, grade: true,
    pts: [[4430, 3235], [4310, 3500], [4330, 3800], [4200, 4080], [4120, 4350], [3930, 4600], [3680, 4830], [3400, 5030], [3080, 5110]],
    note: 'Cat track from the lake back to a warm lodge.' },
  // ---- The Thimble (hidden)
  { id: 'secret_stash', name: 'Cold Storage', rating: 'black', peak: 'thimble', snow: 'natural', width: 44, grade: false,
    pts: [[5450, 3845], [5250, 3960], [5000, 4070], [4700, 4150], [4400, 4160], [4210, 4100]],
    note: 'You found it. Tell nobody.' },
];

export type LiftKind = 'gondola' | 'quad' | 'double' | 'tbar' | 'carpet' | 'tram' | 'single' | 'heli' | 'hike';
export interface LiftDef {
  id: string;
  name: string;
  kind: LiftKind;
  bottom: [number, number];
  top: [number, number];
  speed: number;
  /** resort level or story flag needed */
  unlock?: { level?: number; flag?: string };
  /** closes when wind exceeds this (m/s) */
  windLimit: number;
  serves: string[];
}

export const LIFTS: LiftDef[] = [
  { id: 'carpet', name: 'Cub Carpet', kind: 'carpet', bottom: [3165, 5085], top: [3290, 4870], speed: 1.6, windLimit: 40, serves: ['cub_meadow'] },
  { id: 'hearth_quad', name: 'Hearthstone Quad', kind: 'quad', bottom: [2835, 5065], top: [2030, 3665], speed: 6, windLimit: 19, serves: ['first_light', 'woodsmoke', 'lantern', 'cobblestone', 'foundry', 'rattler'] },
  { id: 'tbar', name: 'Foundry T-Bar', kind: 'tbar', bottom: [2560, 5058], top: [2085, 4398], speed: 3.4, windLimit: 32, serves: ['foundry'] },
  { id: 'gondola', name: 'Ember Gondola', kind: 'gondola', bottom: [2995, 5135], top: [2795, 3475], speed: 6.2, windLimit: 22, serves: ['creekbed'], unlock: { level: 3 } },
  { id: 'old_flint', name: 'Old Flint Double', kind: 'double', bottom: [2745, 3440], top: [2045, 3618], speed: 2.6, windLimit: 17, serves: ['cobblestone', 'lantern'], unlock: { level: 3 } },
  { id: 'anvil_express', name: 'Anvil Express', kind: 'quad', bottom: [2860, 3425], top: [3420, 3070], speed: 5.6, windLimit: 18, serves: ['slow_burn', 'gallery', 'blacksmith'], unlock: { level: 5 } },
  { id: 'halo_quad', name: 'Halo Quad', kind: 'quad', bottom: [2415, 2500], top: [1755, 1868], speed: 5.6, windLimit: 16, serves: ['wide_open', 'corona', 'eclipse'], unlock: { level: 8 } },
  { id: 'tram', name: 'Summit Tram', kind: 'tram', bottom: [2830, 3400], top: [3435, 2680], speed: 9, windLimit: 24, serves: ['blacksmith', 'hammerfall', 'north_chute'], unlock: { level: 11 } },
  { id: 'northlight', name: 'Northlight Quad', kind: 'quad', bottom: [3625, 1385], top: [3185, 2262], speed: 5.6, windLimit: 17, serves: ['frostbite', 'tongs', 'backdoor'], unlock: { level: 11 } },
  { id: 'hike_hollow', name: 'Hollowback Boot Pack', kind: 'hike', bottom: [3800, 2482], top: [4566, 1950], speed: 1.3, windLimit: 30, serves: ['pillow_talk'], unlock: { level: 14 } },
  { id: 'heli', name: 'Kestrel Heli Drop', kind: 'heli', bottom: [3110, 5175], top: [4998, 1655], speed: 45, windLimit: 14, serves: ['smoke_signal', 'cathedral'], unlock: { level: 16 } },
  { id: 'thimble_single', name: 'The Forgotten Single', kind: 'single', bottom: [4690, 3170], top: [5445, 3838], speed: 2.4, windLimit: 20, serves: ['secret_stash'], unlock: { flag: 'secretLift' } },
];

/** Areas levelled off by the bake. [x, z, radius, height|null(auto)] */
export const PADS: { x: number; z: number; r: number; h?: number; soft: number }[] = [
  { x: 3262, z: 4846, r: 46, h: 1537, soft: 95 }, // top of Cub Meadow: a real bunny hill, one in seven
  { x: 2790, z: 3440, r: 75, h: 1892, soft: 90 }, // Midway lodge
  { x: 2010, z: 3640, r: 34, soft: 60 }, // Hearth summit
  { x: 3440, z: 2662, r: 26, soft: 50 }, // Anvil summit
  { x: 3430, z: 3072, r: 28, soft: 50 }, // Anvil shoulder
  { x: 2405, z: 2490, r: 34, soft: 70 }, // Halo quad base
  { x: 1750, z: 1855, r: 24, soft: 50 }, // Halo quad top
  { x: 3610, z: 1390, r: 40, soft: 70 }, // North basin
  { x: 3180, z: 2253, r: 24, soft: 50 }, // Northlight top
  { x: 4998, z: 1655, r: 16, soft: 40 }, // Hollowback summit
  { x: 4568, z: 1952, r: 14, soft: 40 }, // Hollowback west shoulder
  { x: 3800, z: 2482, r: 14, soft: 40 }, // boot pack gate
  { x: 5450, z: 3842, r: 18, soft: 50 }, // Thimble
];

export const VILLAGE = { x: 2990, z: 5140, rx: 330, rz: 95, h: 1500 };
export const LAKE = { x: 4480, z: 3080, rx: 185, rz: 130, h: 1890 };

export const PEAKS: { id: PeakId; name: string; x: number; z: number; blurb: string }[] = [
  { id: 'hearth', name: 'Hearth Hill', x: 2010, z: 3640, blurb: 'The friendly front side.' },
  { id: 'anvil', name: 'The Anvil', x: 3450, z: 2650, blurb: 'Steep, cold north face.' },
  { id: 'halo', name: 'Mount Halo', x: 1650, z: 1700, blurb: 'Open bowl above the trees.' },
  { id: 'hollowback', name: 'Hollowback', x: 5000, z: 1650, blurb: 'Remote. Hike or heli only.' },
  { id: 'thimble', name: 'The Thimble', x: 5480, z: 3850, blurb: 'Not on the map.' },
];

/** Glade zones: thinner, rideable forest. [x, z, rx, rz, density 0..1, name] */
export const GLADES: [number, number, number, number, number, string][] = [
  [2300, 4180, 90, 260, 0.34, 'Tinderbox Glades'],
  [1950, 4080, 110, 190, 0.3, 'Kindling'],
  [3200, 3700, 150, 280, 0.32, 'Sparrow Trees'],
  [3950, 3760, 130, 170, 0.34, 'Lakeside Trees'],
  [4550, 2700, 150, 220, 0.24, 'Hush Glade'],
  [5050, 4080, 260, 90, 0.26, 'Thimble Trees'],
];
