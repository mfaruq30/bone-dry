// The dunes: wind-shaped sand with crisp crests, the skeleton of a leviathan over the road at s 1640, whoops underneath it,
// and the rib cut shortcut full of sand geysers. Shapes shared with world/zones/dunes.js are exported.
import { clamp, fbm, noise2, smooth } from '../noise.js';
import { SURF } from '../surfaces.js';
import { rim } from './common.js';
import { ragged } from './salt.js';

// Crests lie across W. They also lie across the sun, so one face of every dune is bright and the other in shade, with a knife edge between.
export const WIND = { x: 0.72, z: 0.694 }, WAVE = 82, CREST = 0.60, PHASE = 0.78;
/** Where dune number k has its crest: distance along W for a point `along` metres down the crest line. */
export const crestLine = (k, along) => (k + CREST - PHASE) * WAVE + bend(along, k * WAVE);
const bend = (along, across) => 21 * noise2(along / 105 + 3.1, across / 420) + 5 * noise2(along / 37, across / 260 + 9);
/** Height of the big dunes above the inter-dune floor. */
export function duneHeight(x, z) {
  const along = -x * WIND.z + z * WIND.x, across = x * WIND.x + z * WIND.z, u = (across - bend(along, across)) / WAVE + PHASE, k = Math.floor(u), f = u - k;
  const amp = 16.5 * clamp(0.74 + 0.75 * noise2(along / 88 + k * 5.3, k * 2.7), 0.20, 1.12), p = f < CREST ? f / CREST : (1 - f) / (1 - CREST);
  return amp * Math.pow(p, f < CREST ? 1.5 : 1.25);
}

// ---------------------------------------------------------------- the leviathan. It lies belly down along the road, head towards the drivers.
export const RIBS = Array.from({ length: 10 }, (_, i) => {
  const t = i / 9, swell = Math.sin(Math.PI * (0.20 + 0.66 * t));
  return { i, s: 1613 + i * 7.1, h: 10.5 + 11.5 * swell, out: 2.9 + 0.9 * swell, rad: 0.62 + 0.42 * swell, sweep: -2.2 - 1.6 * t,
    brokenL: i === 6 ? 0.42 : 0, brokenR: i === 8 ? 0.5 : i === 3 ? 0.86 : 0 };   // broken: how much of that side is left standing, 0 = whole
});
export const SKULL = { s: 1586, lat: 25.5, turn: 0.20, scale: 1 };
/** Smaller arches (a calf, or the same beast's fins) that frame the shortcut. s in metres along `ribcut`. */
export const CUT_ARCHES = [{ s: 77, h: 9.5 }, { s: 91, h: 10.5 }, { s: 105, h: 8.5 }];

export const WHOOPS = { s: [1590, 1625, 1660], h: 0.6, len: 31 };      // low enough that only a boosting car leaves the ground
export const PYLONS = [   // x, z, turn, lean (rad), lean direction, how much is left
  { x: -438, z: -52, lean: 0.03 }, { x: -386, z: -74, lean: 0.10 }, { x: -333, z: -98, lean: 0.05 },
  { x: -233, z: -148, lean: -0.07 }, { x: -168, z: -186, lean: 0.20 }, { x: -92, z: -214, lean: 0.04 }, { x: -8, z: -238, lean: -0.32 },
];
/** Where the spine runs outside the rib cage: [s, lat, height above the road or, with `true`, above the sand]. */
export const NECK = [[1596.5, 24.5, 6.4], [1601, 23, 9.8], [1605.5, 15.5, 14.0], [1608.5, 6.5, 16.6], [1612, 0.5, 17.6]];
export const TAIL = [[1680, 0, 15.2], [1688, 3, 13.2], [1697, 10, 10.4], [1706, 18.5, 6.8, true], [1715, 26, 3.0, true], [1725, 33, 0.7, true], [1737, 41, -0.5, true], [1750, 49, -1.6, true]];
/** Boards with arrows on the outside of the bend. */
export const BOARDS = [1512, 1526, 1540, 1568, 1692, 1706];
export const TRUCKS = [   // s, lat, turn, pitch, roll, sink
  { s: 1553, lat: 29, turn: 2.2, pitch: -0.34, roll: 0.16, sink: 1.5 },
  { s: 1692, lat: -19.8, turn: 0.35, pitch: -0.42, roll: 0.16, sink: 1.0 },
  { s: 1752, lat: 22.5, turn: -0.8, pitch: 0.12, roll: -0.5, sink: 1.3 },
  { s: 1800, lat: 25, turn: 2.75, pitch: 0.20, roll: 0.34, sink: 1.9 },
];

export default {
  id: 'dunes',
  shoulder: (q) => (q.side > 0 ? 24 : 27),      // the outside of the bend rises sooner: dunes stand over the road there
  ground: (x, z, q) => {
    const far = smooth(22, 60, q.d);
    const chop = 0.75 * noise2(x / 15 + z / 41, z / 26 - x / 60) + 0.5 * noise2(x / 8, z / 19);     // small cross-dunes, only out of reach of the road
    return q.base + 0.6 + duneHeight(x, z) * (0.74 + 0.26 * far) + far * chop + 1.2 * fbm(x / 90, z / 90, 2) + rim(x, z);
  },
  surface: (x, z, q, road) => (q.route === 'main' && q.d < 40 && Math.abs(q.s - 1490) < 40 && ragged(q.s, 1482, x, z) < 0 ? SURF.salt : road),
  build: ({ track, terrain, at, rng }) => {
    rollWhoops(track, terrain);
    const props = [], put = (kind, s, lat, o = {}, route) => { const p = at(s, lat, route); props.push({ kind, x: p.x, z: p.z, yaw: p.yaw, s, lat, ...o }); return p; };

    for (const r of RIBS) { const hw = at(r.s).hw; for (const side of [-1, 1]) put('ribfoot', r.s, side * (hw + r.out), { r: r.rad + 0.25, top: 7, bounce: 0.35 }); }
    for (const a of CUT_ARCHES) for (const side of [-1, 1]) put('cutfoot', a.s, side * (6.5 + 2.1), { r: 0.75, top: 6, bounce: 0.35 }, 'ribcut');
    { const p = at(SKULL.s, SKULL.lat), f = p.yaw + Math.PI + SKULL.turn; props.push({ kind: 'skull', x: p.x, z: p.z, yaw: f, scale: SKULL.scale, r: 0 });
      for (const [l, r] of [[-7, 5.6], [0, 5.4], [7, 4.4], [13, 3.2]]) props.push({ kind: 'skullbody', x: p.x + Math.sin(f) * l, z: p.z + Math.cos(f) * l, yaw: f, r, top: 9, bounce: 0.3 }); }

    for (const t of TRUCKS) { const p = at(t.s, t.lat), yaw = p.yaw + t.turn; props.push({ kind: 'truck', x: p.x, z: p.z, ...t, yaw });
      for (const l of [-3.4, 0, 3.4]) props.push({ kind: 'truckbody', x: p.x + Math.sin(yaw) * l, z: p.z + Math.cos(yaw) * l, yaw, r: 1.7, top: 3, bounce: 0.3 }); }
    PYLONS.forEach((p, i) => props.push({ kind: 'pylon', ...p, i, yaw: Math.atan2(83, -45), r: 3.6, top: 12, bounce: 0.2 }));

    for (const s of BOARDS) put('board', s, at(s).hw + 4.6, { r: 0.5, top: 3 });
    { const p = at(58, 7.6, 'ribcut'); props.push({ kind: 'nose', x: p.x, z: p.z, yaw: at(1598).yaw, r: 0.35, top: 3 }); }

    // Leaning marker posts with rags on the inside, where there is no tyre wall
    for (let s = 1494; s < 1600; s += 13) put('post', s, at(s).hw + 2.2 + rng() * 0.6, { lean: (rng() - 0.5) * 0.4, scale: 0.9 + rng() * 0.35 });
    for (let s = 1688; s < 1864; s += 13) put('post', s, at(s).hw + 2.2 + rng() * 0.6, { lean: (rng() - 0.5) * 0.4, scale: 0.9 + rng() * 0.35 });
    for (let s = 1488; s < 1548; s += 13) put('post', s, -(at(s).hw + 2.2 + rng() * 0.6), { lean: (rng() - 0.5) * 0.4, scale: 0.9 + rng() * 0.35 });

    const spot = (s, lat) => { const p = at(s, lat, 'ribcut'); return { x: p.x, z: p.z }; };
    return {
      props,
      walls: [{ s0: 1606, s1: 1684, side: 'R', off: 0.95, top: 1.1, r: 0.45, bounce: 0.3, kind: 'tyres' }],
      hazards: [
        { type: 'geyser', ...spot(70, -2.6), r: 2.3, period: 3.5, phase: 0, active: 1.0 },
        { type: 'geyser', ...spot(98, 2.6), r: 2.3, period: 3.5, phase: 1.2, active: 1.0 },
        { type: 'geyser', ...spot(127, -1.4), r: 2.5, period: 3.5, phase: 2.4, active: 1.0 },
      ],
      pickups: [
        ...[-7.5, -2.5, 2.5, 7.5].map((lat) => ({ kind: 'crate', s: 1748, lat })),
        { kind: 'jerrycan', s: 1524, lat: 20 }, { kind: 'jerrycan', s: 84, lat: -9.5, route: 'ribcut' }, { kind: 'jerrycan', s: 1704, lat: 17.5 },
      ],
    };
  },
};

// Three smooth rolls under the ribs. The baker keeps the road strip exactly on the centreline, so they are added to the finished grid.
// Raised cosines: full height in the middle of the road, gone a little outside it, so both edges stay a calmer line.
function rollWhoops(track, T) {
  const { s: list, h, len } = WHOOPS, o = {}, s0 = list[0] - len, s1 = list[list.length - 1] + len, seen = new Set(), R = Math.ceil(17 / T.cell);
  for (let s = s0; s <= s1; s += 6) { track.at(s, 0, undefined, o); const X = Math.round((o.x - T.min) / T.cell), Z = Math.round((o.z - T.min) / T.cell); for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) seen.add((Z + b) * T.n + X + a); }
  const near = { mi: Math.round((s0 + s1) / 2 / track.main.ds) };
  for (const c of seen) {
    const x = T.min + (c % T.n) * T.cell, z = T.min + Math.floor(c / T.n) * T.cell, main = track.main; let b = 1e9, k = 0;
    for (let i = near.mi - 40; i <= near.mi + 40; i++) { const d = (x - main.x[i]) ** 2 + (z - main.z[i]) ** 2; if (d < b) { b = d; k = i; } }
    const al = (x - main.x[k]) * main.tx[k] + (z - main.z[k]) * main.tz[k], s = k * main.ds + al, lat = Math.abs(-(x - main.x[k]) * main.tz[k] + (z - main.z[k]) * main.tx[k]), hw = main.hw[k];
    for (const w of list) { const u = Math.abs(s - w) / (len / 2); if (u < 1) T.H[c] += h * (0.5 + 0.5 * Math.cos(Math.PI * u)) * (1 - smooth(hw - 5, hw + 1.6, lat)); }
  }
}
