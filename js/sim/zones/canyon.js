// The slot canyon, s 364..777. A dark climbing gorge that opens once, in the middle, where the ledge leaves the road
// and runs above a sunken bowl. Reading order for a driver: gate, swinging cage, fork, bowl, double arch, boulder chute, way out.
import { SURF } from '../surfaces.js';
import { noise2, fbm, ridge, smooth, lerp, clamp } from '../noise.js';
import { rim } from './common.js';

/** Where the big set pieces stand. The visual file reads the same numbers. */
export const PLACE = {
  gate: 404,            // raider gate across the road
  swing: 454,           // cage pendulum on the right third of the road: the fast line into the left-hander passes beside it
  // Side canyons in the right wall. They run straight at the low sun, so each one lays a bar of light across the dark road.
  gaps: [{ s: 429, x: 232.3, z: 240.0, half: 5.5 }, { s: 475, x: 259.9, z: 203.5, half: 6.5 }, { s: 672, x: 280.0, z: 31.5, half: 5 }, { s: 716, x: 315.4, z: 5.5, half: 7 }],
  sun: [0.575, 0.818],  // compass direction of the sun (render/shared.js), 21 degrees high: a gap floor must climb less than 0.38
  boards: [[478, 496], [704, 748]],                                // outside of the left-handers: room for the chevron boards (sim/stations.js)
  scaffold: [553, 592], // raider terraces on the outside of the right-hander
  arch: 610,
  chute: 690,           // the boulder comes down here from the right and breaks up in a pocket on the left
  tower: 757,
  slab: 106,            // metres along the ledge where it breaks off
};

const bell = (s, at, half) => { const u = (s - at) / half; return Math.exp(-u * u); };
/** The sunken bowl between the road and the ledge. */
const inBowl = (x, q) => x < 270 && (q.route === 'ledge' ? q.side < 0 : q.side > 0 && q.s > 506 && q.s < 636);
/** Road height beside the bowl. The road climbs evenly there, so z alone tells it, also in the middle where "nearest road" jumps. */
const bowlFloor = (z) => 14.3 + (153 - z) * 0.0729;

export default {
  id: 'canyon', shoulder: 5,

  ground(x, z, q) {
    const n = fbm(x / 21, z / 21, 3), d = q.d;
    if (inBowl(x, q)) return bowlFloor(z) - 0.35 * smooth(1, 6, d) + 0.18 * n;

    const s = q.s, right = q.side > 0, near = 1 - smooth(16, 44, d);     // s and roadY are only trustworthy near the road
    const road = lerp(q.base, q.roadY, near), m = fbm(x / 58 + 3, z / 58, 2);
    // --- how far the sand reaches before the rock starts: alcoves by noise, and by hand where something stands
    let verge = 0.4 + 3.6 * smooth(0.0, 0.55, n) + 7 * (1 - smooth(366, 398, s)) + 5 * smooth(752, 782, s);
    if (q.route === 'main' && !right) verge = lerp(verge, 3.6, smooth(545, 552, s) * (1 - smooth(594, 602, s)));
    if (right) for (const [a, b] of PLACE.boards) verge = Math.max(verge, 2.7 * smooth(a - 8, a, s) * (1 - smooth(b, b + 8, s)));
    if (!right) verge += 5.5 * bell(s, PLACE.chute, 7);
    // --- first wall. The rim stays nearly level while the road climbs, so the gorge is deepest at its mouth
    let open = smooth(368, 408, s) * (1 - 0.45 * smooth(742, 780, s));
    if (q.route === 'main') open *= 1 - 0.28 * bell(s, PLACE.arch, 26);     // keeps the arch on the skyline
    const tier1 = (17.5 - 0.42 * (road - 8) + 4.5 * m) * lerp(1, open, near), e = d - verge, w1 = 3.6;
    const low = right ? bell(z, 146, 40) * (1 - smooth(300, 330, x)) : 0;  // the wall above the ledge stays low: the bowl is the one sunny room
    let h = (1 - 0.2 * low) * tier1 * smooth(0, w1, e) + 0.10 * Math.max(0, e - w1);
    // --- second wall, set back behind a bench of uneven width, then broken mesa country
    const back = w1 + 5 + 7 * smooth(-0.5, 0.5, fbm(x / 33 - 9, z / 33, 2));
    h += (1 - 0.75 * low) * (8 + 5 * ridge(x / 70, z / 70, 3)) * smooth(back, back + 3.4, e) * lerp(1, open, near);
    h += (24 - 12 * low) * smooth(26, 84, d) * ridge(x / 88, z / 88, 4) * (right ? 1 : 0.55) + 3 * n * smooth(6, 30, d);
    // --- the boulder chute: a 43 degree gully down the right wall
    if (right) h = lerp(h, clamp((d - 0.6) * 0.95, 0, h + 1), bell(s, PLACE.chute, 6.4) * near);
    // --- the side canyons
    if (right || d > 30) for (const g of PLACE.gaps) {
      const dx = x - g.x, dz = z - g.z, along = dx * PLACE.sun[0] + dz * PLACE.sun[1]; if (along < 0 || along > 190) continue;
      const across = Math.abs(dx * PLACE.sun[1] - dz * PLACE.sun[0]) - 0.045 * along + 2.2 * n + 3.5 * smooth(20, 45, along) * noise2(x / 19, z / 19), k = 1 - smooth(g.half * 0.8, g.half * 0.8 + 3.8, across);
      if (k > 0) { const floor = 0.25 * Math.max(0, along - 9) + 0.6 * n; if (floor < h) h = lerp(h, floor, k * (1 - smooth(120, 190, along))); }
    }
    return road + h + rim(x, z);
  },

  surface(x, z, q, road) {
    if (road >= 0) return q.route === 'ledge' ? SURF.dirt : -1;            // the shortcut is a dusty track: at the fork you see which way is the road
    if (inBowl(x, q)) return fbm(x / 9, z / 9, 2) > 0.28 ? SURF.dirt : SURF.loose;
    return q.d > 7 && fbm(x / 24, z / 24, 3) > 0.12 ? SURF.dirt : SURF.loose;
  },

  build({ track, at, height, rng }) {
    const props = [], segs = [], hazards = [], ledge = track.shortcuts.find((r) => r.id === 'ledge');
    const put = (kind, p, r, top, more) => { props.push({ kind, x: p.x, z: p.z, yaw: p.yaw, r, top, ...more }); };
    // Middle of the strip between ledge and road, `a` metres along the ledge. f = -1 at the road edge, +1 at the ledge edge.
    const between = (a, f = 0) => {
      const l = at(a, -5, 'ledge'); let b = 1e9, k = 0;
      for (let i = 0; i < track.n; i++) { const q = (track.x[i] - l.x) ** 2 + (track.z[i] - l.z) ** 2; if (q < b) { b = q; k = i; } }
      const m = Math.sqrt(b), t = track.hw[k] / m, u = lerp(t, 1, (f + 1) / 2);
      return { x: lerp(track.x[k], l.x, u), z: lerp(track.z[k], l.z, u), yaw: l.yaw, gap: m - track.hw[k] };
    };

    // --- gate: two rock-ballasted towers
    for (const side of [-1, 1]) { const hw = at(PLACE.gate).hw; put('gatePost', at(PLACE.gate, side * (hw + 3)), 1.5, 9, { side }); }

    // --- bowl: a split rock at the fork, hoodoos that lead the eye round the bend, a wreck, the arch's middle leg
    put('nose', between(45), 2.0, 6);
    { // everybody runs wide here sooner or later: its two faces send a car left or right instead of stopping it
      const p = between(45), sn = Math.sin(p.yaw), cs = Math.cos(p.yaw), tip = [p.x - sn * 4.4, p.z - cs * 4.4];
      for (const side of [-1, 1]) segs.push({ ax: tip[0], az: tip[1], bx: p.x + cs * side * 2.2, bz: p.z - sn * side * 2.2, r: 0.2, top: height(p.x, p.z) + 5, bounce: 0.1, kind: 'rock' });
    }
    put('hoodoo', between(58, 0.05), 1.6, 12, { h: 12.5, v: 0 });
    put('hoodoo', between(83, -0.25), 1.6, 10, { h: 8.5, v: 1 });
    put('wreck', between(70, 0.1), 2.3, 1.8, { yaw: 0.7 });
    put('pillar', between(91.5), 2.5, 12);
    for (const [a, f, r] of [[52, -0.3, 1.1], [64, 0.62, 1.2], [77, 0.55, 1.4], [78.5, 0.28, 0.8], [97, 0, 1.2]]) put('boulder', between(a, f), r, r * 1.5);

    // --- boulders at the foot of the walls: only where an alcove leaves room for them
    for (let s = 384; s < 772; s += 5.5 + rng() * 5) for (const side of [-1, 1]) {
      if (side > 0 && s > 492 && s < 650) continue;                          // the ledge and its mouth stay clear
      if (side < 0 && s > 546 && s < 600) continue;                          // scaffold
      if (side > 0 && PLACE.gaps.some((g) => Math.abs(g.s - s) < g.half + 7)) continue;
      if (Math.abs(s - PLACE.gate) < 7 || Math.abs(s - PLACE.chute) < 11 || Math.abs(s - PLACE.tower) < 8) continue;
      const p = at(s), r = 0.9 + 1.5 * rng() * rng(), lat = side * (p.hw + 1.7 + r + rng() * 0.6), c = at(s, lat), foot = at(s, side * (p.hw + 1.8 + 1.5 * r));
      if (height(foot.x, foot.z) - p.y > 2.2 || rng() < 0.25) continue;
      put('boulder', c, r, r * 1.5);
    }
    // --- the pocket where the rolling boulders end: a heap of broken ones
    const hc = at(PLACE.chute).hw;
    for (const [ds, off, r] of [[-5.5, 4.6, 1.7], [5.2, 4.9, 1.9], [-2.6, 8.4, 2.1], [3.1, 8.8, 2.3]]) put('boulder', at(PLACE.chute + ds, -(hc + off)), r, r * 1.5, { broken: 1 });

    // --- low spiked fences keep cars out of the side canyons and let the light over
    const walls = PLACE.gaps.map((g) => ({ s0: g.s - g.half - 5, s1: g.s + g.half + 5, side: 'R', off: 2.1, top: 1.5, kind: 'palisade' }));

    // --- the foot of the rock as one smooth line. The slope contour of the height grid has 1.5 m teeth that would rattle a car sliding along it,
    //     and the drawn rock bulges out over it.
    const footLine = (s0, s1, side, id, skip = () => false) => {
      const n = Math.round((s1 - s0) / 3), d = [], pts = [];
      for (let i = 0; i <= n; i++) {
        const s = s0 + (s1 - s0) * i / n, hw = at(s, 0, id).hw, e = at(s, side * hw, id), y0 = height(e.x, e.z); let q = 0.8;
        while (q < 9.5) { const p = at(s, side * (hw + q), id); if (height(p.x, p.z) - y0 > 0.7) break; q += 0.2; }
        d.push(skip(s) || q >= 9.5 ? null : q);
      }
      for (let i = 0; i <= n; i++) {
        if (d[i] === null) { pts.push(null); continue; }
        const s = s0 + (s1 - s0) * i / n, a = d[i - 1] ?? d[i], b = d[i + 1] ?? d[i], q = Math.max(0.9, Math.min((a + 2 * d[i] + b) / 4, d[i] + 0.3) - 0.65), p = at(s, side * (at(s, 0, id).hw + q), id);
        pts.push({ x: p.x, z: p.z, y: height(p.x, p.z), nx: side * Math.cos(p.yaw), nz: -side * Math.sin(p.yaw) });
      }
      for (let i = 0; i < n; i++) { const a = pts[i], b = pts[i + 1]; if (a && b) segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 0.1, top: Math.max(a.y, b.y) + 3.5, nx: a.nx, nz: a.nz, bounce: 0.2, kind: 'rock' }); }
    };
    const mouth = (s) => Math.abs(s - PLACE.chute) < 5 || PLACE.gaps.some((g) => Math.abs(s - g.s) < g.half + 3.5);
    footLine(384, 766, -1); footLine(384, 494, 1, undefined, mouth); footLine(12, 118, 1, 'ledge'); footLine(650, 766, 1, undefined, mouth);

    // --- scaffold: one solid line along its front posts
    for (let s = PLACE.scaffold[0]; s < PLACE.scaffold[1]; s += 5) {
      const s1 = Math.min(PLACE.scaffold[1], s + 5), a = at(s, -(at(s).hw + 2)), b = at(s1, -(at(s1).hw + 2));
      segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 0.25, top: height(a.x, a.z) + 4, kind: 'scaffold' });
    }
    put('tower', at(PLACE.tower, at(PLACE.tower).hw + 4.2), 1.7, 14);

    // --- hazards
    const swing = at(PLACE.swing), roll = [];
    hazards.push({ type: 'sway', path: [at(PLACE.swing, swing.hw - 5.4), at(PLACE.swing, swing.hw - 1.0)].map((p) => [p.x, p.z]), r: 1.2, period: 5.6, phase: 0, top: 3.4, look: 'cage' });
    for (const lat of [hc + 14.5, hc + 8, hc + 2, 0, -hc, -(hc + 6.2)]) { const p = at(PLACE.chute, lat); roll.push([p.x, p.z]); }
    hazards.push({ type: 'roll', path: roll, r: 2.4, period: 12, phase: 3, travel: 3.6 });

    const pickups = [-6, -2, 2, 6].map((lat) => ({ kind: 'crate', s: 428, lat }));
    for (const lat of [-4.6, 0, 4.6]) pickups.push({ kind: 'crate', s: 668, lat });
    pickups.push({ kind: 'jerrycan', s: PLACE.swing + 5, lat: swing.hw - 2.4 });      // behind the swinging cage
    pickups.push({ kind: 'jerrycan', s: 62, lat: -3.1, route: 'ledge' });              // on the crumbling side
    pickups.push({ kind: 'jerrycan', s: 566, lat: 19 });                               // beside the wreck in the bowl

    // The ledge ends in a tilted slab: roll off it at any speed and you drop onto the road.
    const ramps = [{ s: PLACE.slab, lat: 0.6, hw: 3.6, len: 9, angle: 4, blend: 5, kind: 'slab', route: 'ledge' }];
    if (ledge.L < PLACE.slab) throw new Error('canyon: the ledge is shorter than its slab');
    return { props, segs, walls, hazards, pickups, ramps };
  },
};
