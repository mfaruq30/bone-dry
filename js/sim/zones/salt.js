// The salt flat: a dead sea floor. Wide, white and flat out, with the wreck of the tanker "Last Tide" on the outside of the
// next bend, a launch ramp in the middle of the road and two dust devils. Shapes shared with world/zones/salt.js are exported.
import { SURF } from '../surfaces.js';
import { clamp, fbm, lerp, noise2, smooth } from '../noise.js';
import { rim } from './common.js';

// ---------------------------------------------------------------- the tanker
// Ship space: +z towards the bow, +y up from the keel, +x to port, metres. t = z / L.
export const HULL = { L: 200, B: 34, D: 22, wl: 9.5 /* paint waterline */ };
/** Half the hull's width at t (0 stern .. 1 bow) and height y above the keel. */
export function hullHalf(t, y) {
  const h = clamp(y / HULL.D, 0, 1), W = HULL.B / 2;
  const f = clamp((1 - t) / lerp(0.24, 0.17, h), 0, 1), fore = Math.pow(1 - Math.pow(1 - f, lerp(1.9, 2.6, h)), lerp(1.0, 0.72, h));
  const a = clamp(t / 0.23, 0, 1), aft = lerp(0.04 + 0.96 * smooth(0, 1, a), 0.80 + 0.20 * smooth(0, 1, a), smooth(0.18, 0.72, h));
  const r = 0.16 + 0.10 * (1 - fore), b = h < r ? Math.sqrt(Math.max(0, 1 - ((r - h) / r) ** 2)) * 0.24 + 0.76 : 1;   // rounded bilge
  return W * Math.max(0.015, fore) * aft * b;
}
/** Sheer: the deck edge sweeps up towards the bow and a little towards the stern. */
export const deckY = (t) => HULL.D + 3.6 * smooth(0.80, 1, t) + 0.9 * smooth(0.14, 0, t);

// She broke in two. Each piece is placed by the ship-space point `o` that sits at world (x, z), `sink` metres above the ground there.
// Rotation order is yaw, then pitch, then roll (three.js 'YXZ'). Negative roll lays the deck over towards the road.
export const WRECK_SCALE = 1.28;
export const WRECKS = [
  { id: 'aft',  t0: 0,    t1: 0.55, o: [0, 11, 52],  x: -146, z: -384, rise: 7,  yaw: -1.27, pitch: 0.03, roll: -1.05 },
  { id: 'fore', t0: 0.56, t1: 1,    o: [0, 11, 146], x: -268, z: -346, rise: 18, yaw: -0.86, pitch: -0.62, roll: -0.36 },
];
/** Deckhouse blocks in ship space: [x0, x1, y0, y1, z0, z1], y above the deck line. */
export const HOUSE = [[-14, 14, 0, 6.2, 9, 31], [-12, 12, 6.2, 12.4, 10, 28], [-10.5, 10.5, 12.4, 15.4, 11, 26], [-16.4, 16.4, 15.4, 18.6, 18, 27]];

/** Turns ship space into world space for one piece. `y` is the world height of its anchor point. */
export function wreckMatrix(w, y) {
  const cy = Math.cos(w.yaw), sy = Math.sin(w.yaw), cx = Math.cos(w.pitch), sx = Math.sin(w.pitch), cz = Math.cos(w.roll), sz = Math.sin(w.roll);
  return (p) => {
    const a = (p[0] - w.o[0]) * WRECK_SCALE, b = (p[1] - w.o[1]) * WRECK_SCALE, c = (p[2] - w.o[2]) * WRECK_SCALE;
    const x1 = a * cz - b * sz, y1 = a * sz + b * cz, y2 = y1 * cx - c * sx, z2 = y1 * sx + c * cx;
    return [w.x + x1 * cy + z2 * sy, y + y2, w.z - x1 * sy + z2 * cy];
  };
}
/** Convex outline (xz) of points. Used as the collision footprint of a wreck. */
export function outline(pts) {
  const P = pts.map((p) => [p[0], p[2]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list) => {
    const h = []; for (const p of list) { while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return P.length < 3 ? [] : [...half(P), ...half([...P].reverse())];
}
const ring = (pts, top, kind) => pts.map((a, i) => { const b = pts[(i + 1) % pts.length]; return { ax: a[0], az: a[1], bx: b[0], bz: b[1], r: 0.4, top, kind }; });

/** Rectangle of wall pieces round something long. */
export function boxSegs(x, z, yaw, halfL, halfW, top, kind) {
  const s = Math.sin(yaw), c = Math.cos(yaw), q = (l, w) => [x + s * l + c * w, z + c * l - s * w];
  return ring([q(halfL, halfW), q(halfL, -halfW), q(-halfL, -halfW), q(-halfL, halfW)], top, kind);
}

// ---------------------------------------------------------------- layout (metres along the lap, metres right of the centre)
export const RAMP = { s: 1250, lat: 0, hw: 7, len: 19, angle: 20, blend: 9, kind: 'launch' };
export const STAYS = [-12.5, 4.5];               // where the gate's stay cables meet the ground, metres along the road from the towers
export const LIGHTHOUSE = { x: -62, z: -212, r: 6.6, h: 25, lean: 0.075 };
export const BOATS = [   // s, lat, turn against the road, heel, scale, sink
  { s: 1186, lat: -36, turn: 0.55, roll: 0.42, scale: 1.0, sink: 0.6 },
  { s: 1296, lat: 47, turn: -0.35, roll: -0.36, scale: 1.18, sink: 0.7 },
  { s: 1352, lat: -44, turn: 2.45, roll: 0.62, scale: 0.92, sink: 0.4 },
  { s: 1440, lat: -39, turn: 0.95, roll: -0.30, scale: 1.05, sink: 1.1 },
];
export const ANCHOR = { s: 1322, lat: 39.5, turn: 0.5 };
export const BUNTING = { s: 1404, off: 4.5, h: 15.5 };   // two derrick masts with a line of signal flags across the road
const BERM = [1142, 1476];                      // ploughed salt along both road edges

/** Distance past a surface border at `s0` along the lap, torn up by noise so that no straight line crosses the road. */
export const ragged = (s, s0, x, z) => s - s0 - 13 * fbm(x / 17, z / 17, 3) - 5 * noise2(x / 4.5, z / 4.5);

export default {
  id: 'salt',
  shoulder: 34,
  ground: (x, z, q) => {
    const reef = 1 - smooth(5, 21, Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) + 4 * noise2(x / 9, z / 9));
    return q.base - 0.6 + 0.35 * fbm(x / 80, z / 80, 2) + 2.3 * reef + rim(x, z);
  },
  surface: (x, z, q, road) => {
    if (road >= 0) return road === SURF.salt && q.route === 'main' && ragged(q.s, 1130, x, z) < 0 ? SURF.tar : road;       // tar runs out in tongues
    if (Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z) + 4 * noise2(x / 9, z / 9) < 13) return SURF.rock;
    return q.d < 96 + 26 * fbm(x / 50, z / 50, 2) ? SURF.salt : SURF.loose;
  },
  build: ({ track, terrain, at, height, rng }) => {
    ploughBerms(track, terrain);
    const props = [], segs = [], put = (kind, s, lat, o = {}) => { const p = at(s, lat); props.push({ kind, x: p.x, z: p.z, yaw: p.yaw, s, lat, ...o }); return p; };

    // Channel buoys mark the edges: rust red on the right, sea green on the left, as in a harbour entrance.
    for (let s = 1146, i = 0; s < 1486; s += 34, i++) for (const side of [-1, 1]) {
      const p = at(s), lat = side * (p.hw + 3.4 + rng() * 1.4);
      if (side > 0 && s > 1470) continue;
      put('buoy', s + (rng() - 0.5) * 6, lat, { r: 1.0, top: 2.6, bounce: 0.45, yaw: rng() * 6.28, tilt: 0.12 + rng() * 0.34, scale: 0.88 + rng() * 0.32, side, burn: i % 3 === 1 });
    }
    // Pennant poles between the buoys. Thin cane: nothing to hit.
    for (let s = 1129; s < 1486; s += 17) for (const side of [-1, 1]) { const p = at(s); put('pennant', s, side * (p.hw + 2.1), { side, scale: 0.92 + rng() * 0.2, lean: (rng() - 0.5) * 0.22 }); }

    // The launch ramp's gate, fire pots and run-up
    for (const side of [-1, 1]) {
      put('gate', RAMP.s - 1.2, side * 9.3, { side, r: 1.25, top: 17, bounce: 0.35 });
      for (const d of STAYS) put('stay', RAMP.s - 1.2 + d, side * 10.9, { r: 0.6, top: 0.9 });
      put('firepot', RAMP.s - RAMP.len - 1.5, side * 8.6, { r: 0.62, top: 1.5, scale: 1 });
      put('firepot', RAMP.s - 44, side * 10.4, { r: 0.62, top: 1.5, scale: 0.9 });
      put('firepot', RAMP.s - 70, side * 12.4, { r: 0.62, top: 1.5, scale: 0.8 });
    }

    for (const side of [-1, 1]) put('derrick', BUNTING.s, side * (at(BUNTING.s).hw + BUNTING.off), { side, r: 0.9, top: 14 });

    for (const b of BOATS) { const p = at(b.s, b.lat), yaw = p.yaw + b.turn; props.push({ ...b, kind: 'boat', x: p.x, z: p.z, yaw }); segs.push(...boxSegs(p.x, p.z, yaw, 7.6 * b.scale, 2.5 * b.scale, height(p.x, p.z) + 3.4, 'hull')); }
    { const p = at(ANCHOR.s, ANCHOR.lat); props.push({ kind: 'anchor', x: p.x, z: p.z, yaw: p.yaw + ANCHOR.turn, r: 1.5, top: 7 }); }
    props.push({ kind: 'lighthouse', x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, yaw: 0.6, r: LIGHTHOUSE.r + 0.5, top: 20 });

    // Both halves of the tanker: cut the hull just above the ground and wall off that outline.
    for (const w of WRECKS) {
      const y = height(w.x, w.z) + w.rise, M = wreckMatrix(w, y), hit = [], house = [];
      props.push({ kind: 'wreck', id: w.id, x: w.x, z: w.z, y, yaw: w.yaw });
      const test = (p, list) => { const q = M(p), g = height(q[0], q[2]); if (q[1] > g - 1.2 && q[1] < g + 5) list.push(q); };
      for (let i = 0; i <= 60; i++) { const t = lerp(w.t0, w.t1, i / 60), top = deckY(t); for (let j = 0; j <= 14; j++) for (const sd of [-1, 1]) test([sd * hullHalf(t, HULL.D * j / 14), top * j / 14, t * HULL.L], hit); for (let k = -6; k <= 6; k++) test([hullHalf(t, HULL.D) * k / 6, top, t * HULL.L], hit); }
      if (w.id === 'aft') for (const [x0, x1, y0, y1, z0, z1] of HOUSE) for (let a = 0; a <= 12; a++) for (let b = 0; b <= 6; b++) for (const z of [z0, (z0 + z1) / 2, z1]) test([lerp(x0, x1, a / 12), HULL.D + lerp(y0, y1, b / 6), z], house);
      for (const list of [hit, house]) if (list.length > 2) segs.push(...ring(outline(list), y + 14, 'hull'));
    }

    const across = (s, lat, wide) => [-1, -0.4, 0.4, 1].map((k) => { const p = at(s + 6 * k, lat + wide * k); return [p.x, p.z]; });
    return {
      props, segs, ramps: [RAMP],
      hazards: [
        { type: 'devil', path: across(1196, 0, 24), r: 5.0, period: 15 },
        { type: 'devil', path: across(1408, 2, 27).reverse(), r: 6.0, period: 19 },
      ],
      pickups: [
        ...[-11, -4, 4, 11].map((lat) => ({ kind: 'crate', s: 1172, lat })),
        ...[-12, -4, 4, 12].map((lat) => ({ kind: 'crate', s: 1432, lat })),
        { kind: 'jerrycan', s: 1300, lat: 24 }, { kind: 'jerrycan', s: 1262, lat: -19 }, { kind: 'jerrycan', s: 1372, lat: -34 }, { kind: 'jerrycan', s: 1462, lat: 38 },
      ],
    };
  },
};

// Low ridges of ploughed salt, 0.4 m high and 7 m wide, just outside both edges. The baker keeps the road strip flat, so they go in afterwards.
function ploughBerms(track, T) {
  const seen = new Set(), o = {};
  for (let s = BERM[0]; s <= BERM[1]; s += 0.7) for (const side of [-1, 1]) {
    const p = track.at(s); track.at(s, side * (p.hw + 5), undefined, o);
    const X = Math.round((o.x - T.min) / T.cell), Z = Math.round((o.z - T.min) / T.cell);
    for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) seen.add((Z + b) * T.n + X + a);
  }
  let hint = null;
  for (const c of seen) {
    const x = T.min + (c % T.n) * T.cell, z = T.min + Math.floor(c / T.n) * T.cell; hint = track.locate(x, z, null, hint || {});
    const d = Math.abs(hint.lat) - hint.hw - 1.2, k = d / 7; if (k <= 0 || k >= 1) continue;
    const ends = smooth(BERM[0], BERM[0] + 22, hint.s) * (1 - smooth(BERM[1] - 26, BERM[1], hint.s));
    T.H[c] += 0.42 * Math.sin(Math.PI * k) ** 2 * ends * (0.75 + 0.5 * noise2(x / 13, z / 13));
  }
}
