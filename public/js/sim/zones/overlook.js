// The Overlook: the road climbs along a cliff. Left is a butte, right is open air and the whole map.
import { SURF } from '../surfaces.js';
import { fbm, noise2, smooth, lerp } from '../noise.js';
import { rim, terrace } from './common.js';

// The lip of the cliff, east to west as you drive it. It hugs the road for the climb, then swings out so that a
// boosted jump off the plank ramp (which flies straight on while the road bends left) still finds ground to land on.
const LIP = [[-60, 82], [-106, 70], [-136, 64], [-168, 62], [-206, 64], [-238, 70], [-262, 76], [-288, 79], [-314, 89], [-341, 112], [-362, 148], [-374, 191], [-376, 240], [-372, 320]];

/** Signed metres to the cliff lip: positive on top (the road's side), negative over the valley. */
export function lipDistance(x, z) {
  let best = 1e18, sign = 1;
  for (let i = 0; i < LIP.length - 1; i++) {
    const [ax, az] = LIP[i], [bx, bz] = LIP[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = x - ax - dx * t, pz = z - az - dz * t, d = px * px + pz * pz;
    if (d < best - 1e-9) { best = d; sign = dx * pz - dz * px < 0 ? 1 : -1; }
  }
  return Math.sqrt(best) * sign;
}

/** The butte inside the loop: extra height above the plain. Shared with the scrapyard, whose zone it reaches into. */
export function butte(x, z) {
  const u = x + 200 + 0.35 * (z - 165), v = z - 165 - 0.12 * (x + 200);                // leaning oval
  const d = (Math.hypot(u / 1.7, v) - 33) + 13 * fbm(x / 44 + 3, z / 44, 2) + 4 * fbm(x / 15, z / 15, 2);
  if (d > 7) return 0;
  return terrace(14.5 * smooth(6, -13, d) + 0.001, 4.8, 0.7) + 1.2 * smooth(0, -20, d) * (1 + noise2(x / 14, z / 14));
}

// How deep the valley is cut, faded out where the lagoon shore and the scrapyard take over.
const cut = (x, z) => smooth(-92, -150, x) * (1 - smooth(196, 262, z));

export default {
  id: 'overlook',
  // A short shoulder on the cliff side keeps the drop a drop; the hill side blends gently.
  shoulder: (q) => (q.side > 0 ? 18 - 11 * smooth(2424, 2452, q.s) * (1 - smooth(2556, 2590, q.s)) : 16),
  ground: (x, z, q) => {
    const c = lipDistance(x, z) + 3.4 * fbm(x / 26, z / 26, 3) + 1.1 * noise2(x / 7, z / 7);
    const top = q.base + 0.9 + 1.1 * fbm(x / 60, z / 60, 2) + 1.9 * smooth(15, 5, c) * smooth(-250, -300, x)   // a kerb of rock round the landing shelf
      + butte(x, z) + rim(x, z);
    const k = cut(x, z); if (k <= 0 || c > 1) return top;
    const floor = -1.0 + 0.9 * fbm(x / 48, z / 48, 3) + 0.09 * Math.max(0, -c - 60) + rim(x, z);
    const h = lerp(floor, top, smooth(-13, 0, c));                                     // rock steps on the way down
    const step = 2.6 * smooth(-14, -9, c) * smooth(1, -2, c) * (fbm(x / 9, z / 9, 2));
    return lerp(top, h + step, k);
  },
  surface: (x, z, q, road) => {
    if (road >= 0) return road;
    if (q.route === 'main' && q.side > 0 && q.s > 2556 && q.s < 2672 && q.d < 15) return SURF.rock;   // swept landing shelf: firm, so a long jump is not punished
    const c = lipDistance(x, z); if (c < 4.5 + 2 * noise2(x / 9, z / 9) && c > -17 && cut(x, z) > 0.4) return SURF.rock;    // the bare edge of the cliff
    if (c < -19 + 5 * fbm(x / 22, z / 22, 2) && c > -88 && rim(x, z) < 0.6 && cut(x, z) > 0.5 + 0.3 * fbm(x / 30, z / 30, 2)) return SURF.salt;   // a dried lake far below: bright, so the drop reads at a glance
    return -1;
  },
  build: ({ at, height, rng }) => {
    const props = [];
    const put = (kind, s, lat, o = {}) => { const p = at(s, lat); props.push({ kind, x: p.x, z: p.z, yaw: p.yaw, ...o }); };
    // Wind turbines: one on the butte whose shadow sweeps the road, four along the lip straight ahead of the climb.
    props.push({ kind: 'turbine', x: -251, z: 149, yaw: -1.15, scale: 1, r: 2.1, top: 40, blades: 3, spin: 0.62, phase: 0.4 });
    props.push({ kind: 'turbine', x: -290, z: 86, yaw: -1.55, scale: 1.12, r: 2.1, top: 40, blades: 3, spin: 0.85, phase: 1.9 });
    props.push({ kind: 'turbine', x: -320, z: 99, yaw: -1.35, scale: 1, r: 2.1, top: 40, blades: 2, spin: -0.12, phase: 0.75 });
    props.push({ kind: 'turbine-broken', x: -354, z: 143, yaw: -1.2, scale: 1.05, r: 2.1, top: 22 });
    props.push({ kind: 'turbine', x: -367, z: 193, yaw: -0.95, scale: 1.15, r: 2.1, top: 40, blades: 3, spin: 0.7, phase: 3.1 });
    // Rock columns. Two make a gate where the climb meets the ramp; the rest stand in the valley with their heads near road level, which is what makes the drop feel deep.
    const column = (x, z, girth, tall) => props.push({ kind: 'column', x, z, yaw: rng() * 6.28, girth, tall, r: girth * 0.95, top: tall });
    for (const [s, lat, girth, tall] of [[2511, -21, 3.6, 13], [2519, -27, 3.0, 9], [2424, 21, 2.6, 8.5], [2694, 24, 3.4, 12], [2704, 29, 2.6, 8]]) { const p = at(s, lat); column(p.x, p.z, girth, tall); }
    for (const [x, z, girth, tall] of [[-178, 34, 3.4, 11], [-196, 18, 5.2, 17], [-224, 38, 3.0, 13], [-232, 12, 6.0, 21], [-262, 40, 3.6, 12], [-281, 16, 5.4, 19], [-305, 48, 3.8, 14], [-332, 22, 6.4, 23], [-352, 74, 4.4, 15], [-378, 52, 6.0, 22], [-392, 118, 4.8, 17], [-152, 12, 4.4, 14], [-250, -14, 5.0, 15]]) column(x, z, girth, tall);
    // Watch posts: one at the crest by the drop, one on the inside where the crusher alley splits off.
    put('watchpost', 2508, 15.6, { r: 2.4, top: 7, yaw: at(2508, 0).yaw });
    put('watchpost', 2682, 17.5, { r: 2.4, top: 7, yaw: at(2682, 0).yaw });
    // Cairns beside the road: waist high at the edge, taller further out.
    for (const [s, lat, scale] of [[2418, 13.4, 1.1], [2434, 14.2, 0.8], [2508, -13.4, 1.15], [2519, -14.8, 0.85], [2533, -13, 1.3], [2562, 14, 1.35], [2578, 20, 0.9], [2606, 27, 1.5], [2632, 14.5, 1.05], [2640, 25, 1.7], [2664, 14.2, 1.25], [2676, 23, 0.9], [2690, 13.6, 0.95]])
      put('cairn', s, lat, { scale, yaw: rng() * 6.28, r: 0.75 * scale, top: 1.9 * scale });
    // Poles that carry the prayer-flag lines (the world file strings the flags between consecutive poles of a line).
    const pole = (line, x, z, h, y) => props.push({ kind: 'flagpole', line, x, z, h, r: 0.16, top: h, ...(y !== undefined && { y }) });
    const onRoad = (line, s, lat, h) => { const p = at(s, lat); pole(line, p.x, p.z, h); };
    onRoad(0, 2503, -14.2, 8.4); onRoad(0, 2503, 13.2, 7.4);                             // over the road before the jump
    onRoad(1, 2612, -12.8, 7.4); onRoad(1, 2618, 13.6, 8.2); onRoad(1, 2630, 31, 7);      // over the road after it, on to the lip
    onRoad(2, 2430, 14, 5); onRoad(2, 2449, 13.8, 5); onRoad(2, 2468, 13.8, 5); onRoad(2, 2486, 13.8, 5.4);   // along the drop
    onRoad(3, 2512, 13.2, 9.4); onRoad(3, 2524, 13.8, 4.6); onRoad(3, 2542, 14.2, 4.8);
    pole(4, -222, 133, 7); pole(4, -205, 141, 6); pole(4, -188, 138, 6.5); pole(4, -170, 142, 6);                // along the rim of the butte, seen from the pumps
    // Loose rock fallen from the butte and lying along the lip. Only the big ones are solid.
    for (let i = 0; i < 46; i++) {
      const s = 2424 + rng() * 262, right = rng() < 0.62, far = 5.5 + rng() * (right ? 26 : 9), p = at(s, (right ? 1 : -1) * (at(s, 0).hw + far));
      if (!right && (s < 2500 || s > 2544)) continue;                                    // forecourt and alley mouth stay clear
      const onApron = right && s > 2552 && s < 2656 && far < 24; if (onApron) continue;   // landing shelf stays clear
      const scale = 0.5 + rng() * rng() * 1.9;
      if (props.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < (q.r || 0) + scale + 1.4)) continue;
      props.push({ kind: 'boulder', x: p.x, z: p.z, yaw: rng() * 6.28, scale, r: scale > 0.8 ? scale * 0.85 : 0, top: scale * 1.1 });
    }
    // Tumbleweeds cross the road with the wind: over the lip, across the tar, up against the butte.
    const lane = (...list) => list.map(([s, lat]) => { const p = at(s, lat); return [p.x, p.z]; });
    return {
      props,
      ramps: [{ s: 2524, lat: -3.4, hw: 4.4, len: 12, angle: 13, blend: 6, kind: 'plank' }],
      walls: [
        { s0: 2424, s1: 2500, side: 'R', off: 2.4, top: 1.0, kind: 'guard', bounce: 0.35 },
        { s0: 2514, s1: 2560, side: 'R', off: 2.4, top: 1.0, kind: 'guard', bounce: 0.35 },
      ],
      hazards: [
        { type: 'tumble', path: lane([2598, 34], [2606, 12], [2622, -4], [2640, -13]), r: 0.95, period: 11, phase: 2, count: 3 },
        { type: 'tumble', path: lane([2462, 12], [2476, 3], [2492, -6], [2506, -14]), r: 0.85, period: 13, phase: 8, count: 2 },
      ],
      pickups: [
        { kind: 'crate', s: 2676, lat: -6 }, { kind: 'crate', s: 2676, lat: -2 }, { kind: 'crate', s: 2676, lat: 2 }, { kind: 'crate', s: 2676, lat: 6 },
        { kind: 'jerrycan', s: 2513, lat: 9.6 },                                         // hard against the guard rail
        { kind: 'jerrycan', s: 2602, lat: 18.5 },                                        // where a boosted jump comes down
        { kind: 'jerrycan', s: 2640, lat: -9 },
      ],
    };
  },
};
