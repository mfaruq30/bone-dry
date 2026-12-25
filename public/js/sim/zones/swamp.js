// Toxic swamp, s 1867-2136. A causeway of mud across a tar bog. One firm line weaves through the mud;
// everything beside the road is either a black pool or a soft bank.
import { SURF } from '../surfaces.js';
import { clamp, fbm, noise2, smooth } from '../noise.js';
import { rim } from './common.js';

/** Lateral position of the dry line through the mud, in metres right of the centre. */
export const dryLine = (s) => 5.2 * Math.sin((s - 1880) / 21) + 1.4 * Math.sin((s - 1880) / 9);
/** The road is mud between these distances, with `DRY` metres of firm ground either side of the dry line. */
export const MUD = { s0: 1893, s1: 2118 }, DRY = 3.1;

// Tar pools in road coordinates: distance, metres right of the centre, half length along the road, half width, depth.
// They follow the bends, so from the driver's seat the road edge is always a line between pale mud and black mirror.
export const POOLS = [
  [1899, -24, 17, 8.5, 1.3], [1937, -20.5, 14, 6.5, 1.2], [1980, -26, 21, 11, 1.5], [2022, -20.5, 15, 6.5, 1.2], [2064, -29, 21, 12, 1.5], [2107, -21, 16, 7.5, 1.3],
  [1886, 20, 12, 6, 1.1], [1921, 23, 16, 9, 1.4], [1961, 20, 14, 6.5, 1.2], [2004, 27, 18, 12, 1.5], [2043, 20.5, 12, 6.5, 1.2], [2076, 25, 13, 9, 1.3],
  [1948, -56, 30, 17, 1.8], [2040, -58, 34, 18, 1.8], [1976, 54, 26, 13, 1.6],
];
/** 0 in the middle of a pool, 1 on its shore. The noise makes the outline ragged. */
const poolReach = (p, s, lat, x, z) => Math.hypot((s - p[0]) / p[2], (lat - p[1]) / p[3]) + 0.17 * noise2(x / 9 + p[0], z / 9);

const GEYSERS = [[1913, 0], [1945, 1], [1979, 2], [2011, 0], [2046, 1], [2078, 2], [2107, 0]];   // distance, beat
const PERIOD = 3.4;

export default {
  id: 'swamp', shoulder: 8, dryLine,
  ground: (x, z, q) => {
    const far = smooth(2, 14, q.d);
    let y = q.base - 0.75 * far + 0.5 * fbm(x / 24, z / 24, 3) * far + 1.5 * fbm(x / 70, z / 70, 2) * smooth(20, 60, q.d);
    y += 7 * smooth(58, 120, q.d) * smooth(-70, -135, z);        // a low rise in the north hides the salt flat behind dead trees
    if (q.d > 0 && q.d < 70) for (const p of POOLS) {
      if (Math.abs(q.s - p[0]) > p[2] * 1.3 || Math.abs(q.lat - p[1]) > p[3] * 1.3) continue;
      y -= p[4] * (1 - smooth(0.45, 1.06, poolReach(p, q.s, q.lat, x, z)));
    }
    if (y < -2.0) y = -2.0 - 0.7 * (1 - Math.exp((y + 2.0) / 0.7));  // stays above the lagoon's water plane
    return y + rim(x, z);
  },
  surface: (x, z, q, road) => {
    if (road < 0) return q.d + 16 * noise2(x / 17, z / 17) < 66 && fbm(x / 26, z / 26, 2) > -0.62 + 0.4 * smooth(26, 60, q.d) - 0.5 * (1 - smooth(4, 26, q.d)) ? SURF.mud : SURF.loose;
    if (q.route !== 'main' || q.s < MUD.s0 || q.s > MUD.s1) return road;
    return Math.abs(q.lat - dryLine(q.s)) < DRY + 0.5 * noise2(x / 5, z / 5) ? SURF.dirt : SURF.mud;
  },

  build: ({ track, rng, at, height }) => {
    const props = [], hazards = [], pier = track.shortcuts.find((r) => r.id === 'pier'), taken = [];
    const R = (a, b) => a + (b - a) * rng(), tau = Math.PI * 2;
    const nearPier = (x, z) => { let d = 1e9; for (let i = 0; i < pier.n; i++) d = Math.min(d, Math.hypot(pier.x[i] - x, pier.z[i] - z)); return d; };
    const put = (kind, s, lat, more = {}) => {
      const p = at(s, lat), o = { kind, x: p.x, z: p.z, yaw: p.yaw, s, lat, ...more }; props.push(o);
      if (more.keep !== 0) taken.push([o.x, o.z, (more.keep ?? more.r ?? 1) + 1.2]); return o;
    };

    // the pools' level: just under the lowest point of their rim, so the sheet never hangs over a bank
    for (const p of POOLS) {
      let low = 1e9;
      for (let i = 0; i < 40; i++) { const a = i / 40 * tau, s = p[0] + Math.cos(a) * p[2] * 1.16, l = p[1] + Math.sin(a) * p[3] * 1.16, c = at(s, l); low = Math.min(low, height(c.x, c.z)); }
      const c = at(p[0], p[1]); props.push({ kind: 'pool', x: c.x, z: c.z, y: Math.min(low - 0.04, height(c.x, c.z) + p[4] * 0.8), yaw: c.yaw, s: p[0], lat: p[1], a: p[2], b: p[3] });
    }

    // gate posts of the causeway
    for (const g of [-1, 1]) put('gatepost', 1880, g * 13.1, { r: 0.75, top: 9, side: g });
    // the radio mast stands outside the bend, dead ahead for everybody coming off the dunes, and leans over the road
    const mast = put('mast', 2046, -35, { r: 3.2, top: 6, keep: 8 });
    for (const [s, lat] of [[2030, 27], [2070, 31], [2066, -62], [2010, -52]]) put('anchor', s, lat, { r: 1.3, top: 1.2, keep: 3 });
    mast.lean = 0.27;
    // stilt huts
    for (const [s, lat, v, turn] of [[1917, -21, 0, 0.12], [1984, 21.5, 1, 2.9], [1996, -23.5, 1, -0.2], [2036, 26, 0, 3.3], [2087, -22.5, 0, 0.3]]) {
      const p = at(s, lat); put('hut', s, lat, { yaw: p.yaw + turn, r: 2.7, top: 3.2, v, keep: 5.5 });
    }
    // cars that missed the dry line
    for (const [s, lat, v] of [[1904, 15.6, 0], [1931, -16.4, 1], [1966, 18, 1], [1970, -19, 0], [2016, 17.5, 0], [2027, -16, 1], [2063, 19, 1], [2072, -18, 0], [2099, -16.5, 1]])
      put('wreck', s, lat, { yaw: R(0, tau), r: 1.75, top: 1.1, v, pitch: R(-0.42, 0.3), roll: R(-0.45, 0.45), sink: R(0.25, 0.7), keep: 3.4 });
    // telegraph poles along the outside of the bend: their line shows where the road goes
    for (let i = 0; i < 12; i++) put('pole', 1862 + i * 25, -(15.6 + 1.2 * Math.sin(i * 2.1)), { r: 0.32, top: 7, lean: R(-0.1, 0.1), tip: R(-0.13, 0.13), keep: 1.4 });

    // leaking drums, in pairs and threes
    for (const [s, lat, m] of [[1896, -14.4, 3], [1926, 14.6, 2], [1950, -15, 2], [1990, 15.2, 3], [2009, -15.2, 2], [2040, 15, 3], [2066, -14.8, 2], [2085, 15, 2], [2112, -15, 3]])
      for (let i = 0; i < m; i++) { const a = i * 2.2 + s, p = at(s + Math.cos(a) * 0.85, lat + Math.sin(a) * 0.75 * (i ? 1 : 0)); props.push({ kind: 'drum', x: p.x, z: p.z, s, lat, yaw: R(0, tau), r: 0.38, top: 0.9, tip: i === m - 1 && m > 2 ? 1 : 0, lean: R(-0.25, 0.25), tone: rng(), bounce: 0.5 }); if (!i) taken.push([p.x, p.z, 2.2]); }

    // dead mangroves. A few giants reach over the road, a loose avenue stands beside it, a thicket closes the view behind.
    const nature = (s, lat, scale, gap, far) => {
      const p = at(s, lat); if (nearPier(p.x, p.z) < 11 || taken.some((t) => Math.hypot(t[0] - p.x, t[1] - p.z) < t[2] + gap)) return 0;
      const near = track.locate(p.x, p.z, null); if (near.route === track.main && Math.abs(near.lat) < near.hw + 3.4 + scale) return 0;
      put('tree', s, lat, { yaw: R(0, tau), scale, v: Math.floor(rng() * 4), far, r: 0.62 * scale, top: 5 * scale, tone: rng(), keep: 0.5 * scale }); return 1;
    };
    for (const [s, lat] of [[1892, -17.6], [1951, 17.4], [2010, -19.5], [2051, 17.2], [2097, -18.6], [2121, -20]]) nature(s, lat, R(1.75, 2.15), 0.4, 0);
    for (let i = 0, t = 0; i < 68 && t < 900; t++) { const u = rng(); i += nature(R(1858, 2146), (rng() < 0.52 ? -1 : 1) * (15.4 + 17 * u * u), R(0.75, 1.3), 3.2, 0); }
    for (let i = 0, t = 0; i < 104 && t < 1200; t++) i += nature(R(1852, 2150), (rng() < 0.6 ? -1 : 1) * R(32, 72), R(1.0, 1.75), 2.6, 1);

    // tar bubbles sit in the mud just off the firm line, on the side a driver would cut across
    for (const [s, beat] of GEYSERS) {
      const dl = dryLine(s), lat = clamp(dl > 0 ? dl - 6 : dl + 6, -7, 7), p = at(s, lat);
      hazards.push({ type: 'geyser', x: p.x, z: p.z, r: 2.3, period: PERIOD, phase: beat * PERIOD / 3, active: 0.7, s, lat });
    }
    return {
      props, hazards,
      pickups: [
        ...[-6, -2, 2, 6].map((lat) => ({ kind: 'crate', s: 1888, lat })), ...[-6.5, -2.2, 2.2, 6.5].map((lat) => ({ kind: 'crate', s: 2126, lat })),
        { kind: 'jerrycan', s: 1945, lat: -8.4 }, { kind: 'jerrycan', s: 1984, lat: 14.4 }, { kind: 'jerrycan', s: 2062, lat: -13.6 },
      ],
    };
  },
};
