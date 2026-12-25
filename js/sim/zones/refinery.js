// Refinery: downhill esses on black tar between a tank farm and a working process unit, ending at the Flare Gate.
// The road runs north past spheres, west at the furnace, north again between the pipe rack and the tanks, then bends into the gate.
import { SURF } from '../surfaces.js';
import { fbm, smooth, lerp } from '../noise.js';
import { rim } from './common.js';

/** Everything that stands in one place. World metres. The world file draws from the same numbers. */
export const LAYOUT = {
  // Levelled yards: half sizes hx/hz round the centre, y = height, e = metres of slope round them.
  pads: [
    { id: 'core',    x: 199, z: -177, hx: 21, hz: 29, y: 15.6, e: 12 },
    { id: 'furnace', x: 219, z: -124, hx: 9,  hz: 9,  y: 19.4, e: 12 },
    { id: 'tanks',   x: 298, z: -184, hx: 26, hz: 36, y: 17.2, e: 14 },
    { id: 'spheres', x: 342, z: -143, hx: 22, hz: 14, y: 21.6, e: 14 },
    { id: 'flares',  x: 250, z: -343, hx: 36, hz: 16, y: 9.0,  e: 22 },
  ],
  // Floating-roof storage tanks: R radius, H shell height.
  tanks: [
    { x: 287, z: -163, R: 11.5, H: 11.5 }, { x: 288, z: -196, R: 13, H: 13.5 }, { x: 313, z: -180, R: 9.5, H: 16 }, { x: 312, z: -205, R: 8.5, H: 10 },
    { x: 344, z: -196, R: 14, H: 14 }, { x: 372, z: -168, R: 12, H: 12 }, { x: 160, z: -206, R: 12, H: 13 }, { x: 157, z: -176, R: 9, H: 16 }, { x: 139, z: -340, R: 9.5, H: 11 },
  ],
  spheres: [{ x: 329, z: -143, R: 9.2 }, { x: 353, z: -138, R: 8.4 }],
  // Distillation columns, tallest first.
  columns: [{ x: 212, z: -166, R: 2.5, H: 46 }, { x: 205, z: -180, R: 1.9, H: 37 }, { x: 213, z: -191, R: 1.5, H: 29 }, { x: 196, z: -167, R: 3.1, H: 22 }],
  drums: [{ x: 194, z: -186, R: 2.2, L: 13, yaw: 0 }, { x: 203, z: -199, R: 1.7, L: 11, yaw: Math.PI / 2 }],
  furnace: { x: 221, z: -124, w: 9, d: 8, h: 11, yaw: 1.4 },
  flares: [{ x: 228, z: -338, H: 68 }, { x: 250, z: -351, H: 74 }, { x: 272, z: -335, H: 64 }],
  pumpjacks: [{ x: 197, z: -309, yaw: 2.2, size: 1.5 }, { x: 169, z: -321, yaw: 2.5, size: 1.7 }, { x: 216, z: -293, yaw: 2.0, size: 1.3 }],
  // The long rack beside the straight: frames every `bay` metres going north.
  rack: { x: 233.2, z0: -156, bay: 7, n: 7, half: 2 },
  // Rail tankers dumped in the sand left of the furnace approach.
  tankcars: [{ x: 262, z: -97, yaw: 1.25, roll: 0 }, { x: 247, z: -104, yaw: 1.55, roll: 0 }, { x: 253, z: -84, yaw: 0.6, roll: 0.42 }],
  // Racks of new pipe that never got welded in.
  stacks: [{ x: 264, z: -245, yaw: 0.5 }, { x: 274, z: -259, yaw: 0.7 }, { x: 262, z: -286, yaw: 0.1 }, { x: 211, z: -223, yaw: 1.3 }, { x: 306, z: -131, yaw: 1.9 }, { x: 232, z: -309, yaw: 2.6 }],
  // Leaning power poles, metres along the lap, on the right.
  poles: [801, 820, 838, 856, 1042, 1063, 1084, 1105, 1126],
  // Pipe bridges over the road. l / r = lateral position of the outer legs.
  bridges: [{ s: 795, l: -12, r: 12, h: 7.4 }, { s: 868, l: -12, r: 12, h: 8.2 }, { s: 947, l: -14, r: 12, h: 9.4 }],
  manifold: { s: 868, lat: -19.5 },
  gate: { s: 1026, l: -27.5, r: 13.6, h: 10.5 },
  // Concrete bunds. The one round the tank farm stops the straight cut through the esses, the other keeps cars out of the pumps.
  bunds: [[[285, -143], [272, -152], [269, -164], [269, -208], [277, -222], [322, -222], [325, -190], [325, -160], [318, -146]], [[220, -148.5], [220, -205.5], [178, -205.5], [178, -148.5]]],
  // Flare header: a fat pipe on sleepers from the gate to the stacks.
  header: [[237.6, -260.1], [245, -274], [250, -325], [250, -339]],
  // Spilled crude beside the inside line: deep and slow.
  pool: { x: 262.5, z: -178, a: 3.6, b: 9 },
  jets: [{ s: 886, side: 1 }, { s: 912, side: -1 }, { s: 938, side: 1 }, { s: 964, side: -1 }, { s: 990, side: 1 }],
};
const { pads, pool, rack } = LAYOUT;

export default {
  id: 'refinery', shoulder: 20,
  ground(x, z, q) {
    let y = q.base + 1.5 * fbm(x / 64, z / 64, 3) + 2.4 * smooth(45, 120, q.d) * fbm(x / 41 + 7, z / 41, 3);
    for (const p of pads) {
      const d = Math.hypot(Math.max(0, Math.abs(x - p.x) - p.hx), Math.max(0, Math.abs(z - p.z) - p.hz));
      if (d < p.e) y = lerp(y, p.y, 1 - smooth(0, p.e, d));
    }
    return y + rim(x, z);
  },
  surface(x, z, q, road) {
    if (road >= 0) return -1;
    const wob = 2.2 * fbm(x / 9, z / 9, 2);
    if (Math.hypot((x - pool.x) / pool.a, (z - pool.z) / pool.b) < 1 + 0.12 * wob) return SURF.mud;
    // the service alley behind the pipe rack: firm, narrow, a jerrycan at the far end
    if (x > 219 + wob * 0.4 && x < rack.x - 1.5 && z < -146 && z > -226 && q.d > 1) return SURF.dirt;
    for (const p of pads) if (Math.abs(x - p.x) < p.hx + wob - 1 && Math.abs(z - p.z) < p.hz + wob - 1 && q.d > 8) return SURF.dirt;
    return -1;
  },
  build(ctx) {
    const { at, rng } = ctx, props = [], segs = [], L = LAYOUT;
    const put = (kind, x, z, o) => props.push({ kind, x, z, ...o });
    const beside = (kind, s, side, off, o = {}) => { const h = at(s).hw, p = at(s, side * (h + off)); put(kind, p.x, p.z, { yaw: p.yaw, side, ...o }); };

    for (const t of L.tanks) put('tank', t.x, t.z, { R: t.R, H: t.H, r: t.R + 0.4, top: t.H, yaw: rng() * 6.28, tint: rng() });
    for (const t of L.spheres) put('sphere', t.x, t.z, { R: t.R, r: t.R, top: 22, yaw: rng() * 6.28 });
    for (const t of L.columns) put('column', t.x, t.z, { R: t.R, H: t.H, r: t.R + 0.5, top: t.H });
    for (const t of L.flares) put('flare', t.x, t.z, { H: t.H, r: 5.2, top: t.H, yaw: rng() * 6.28 });
    for (const t of L.pumpjacks) put('pumpjack', t.x, t.z, { r: 2 * t.size, top: 5 * t.size, yaw: t.yaw, size: t.size });
    // horizontal drums and the furnace are long: walls round their footprint
    const box = (x, z, hx, hz, yaw, h) => {
      const c = Math.cos(yaw), n = Math.sin(yaw), y = ctx.height(x, z) + h, P = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([a, b]) => [x + a * c + b * n, z - a * n + b * c]);
      P.forEach((a, i) => { const b = P[(i + 1) % 4]; segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], r: 0.3, top: y, kind: 'steel' }); });
    };
    for (const d of L.drums) box(d.x, d.z, d.R, d.L / 2, d.yaw, 6);
    for (const t of L.tankcars) { put('tankcar', t.x, t.z, { yaw: t.yaw, roll: t.roll }); box(t.x, t.z, 1.7, 6.2, t.yaw, 4.5); }
    for (const t of L.stacks) { put('pipestack', t.x, t.z, { yaw: t.yaw }); box(t.x, t.z, 1.7, 5, t.yaw, 2.2); }
    { const f = L.furnace; box(f.x, f.z, f.w / 2 + 0.4, f.d / 2 + 0.4, f.yaw, f.h); }
    const wall = (a, b, r, h, kind) => segs.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1], r, top: Math.max(ctx.height(...a), ctx.height(...b)) + h, kind });
    for (const ring of L.bunds) ring.forEach((a, i) => wall(a, ring[(i + 1) % ring.length], 0.35, 1.3, 'concrete'));
    L.header.slice(1).forEach((b, i) => wall(L.header[i], b, 0.7, 1.4, 'steel'));
    for (const [s, a, b] of [[795, -12, -15], [795, 12, 15], [868, 12, 15]]) { const p = at(s, a), q = at(s, b); wall([p.x, p.z], [q.x, q.z], 0.6, 7, 'steel'); }   // down-pipes at the ends of the bridges

    for (let i = 0; i < rack.n; i++) for (const e of [-1, 1]) put('rackleg', rack.x + e * rack.half, rack.z0 - i * rack.bay, { r: 0.35, top: 9 });
    for (const b of L.bridges) for (const lat of [b.l, b.r]) { const p = at(b.s, lat); if (lat === b.l && b.s === 947) continue; put('bridgeleg', p.x, p.z, { yaw: p.yaw, r: 0.75, top: b.h }); }   // the third bridge rests on the rack
    { const p = at(L.manifold.s, L.manifold.lat); put('manifold', p.x, p.z, { yaw: p.yaw, r: 2.6, top: 2.6 }); }
    for (const lat of [L.gate.l, L.gate.r]) { const p = at(L.gate.s, lat); put('gateleg', p.x, p.z, { yaw: p.yaw, r: 1.7, top: L.gate.h }); }

    // lamps follow the outside of the road, behind the rails
    for (const [s, side] of [[811, 1], [832, 1], [853, 1], [884, -1], [902, -1], [980, 1], [1004, 1], [1052, 1], [1078, 1], [1104, 1]]) beside('lamp', s, side, 3.1, { r: 0.25, top: 7 });
    for (const s of L.poles) beside('pole', s, 1, 7.5 + rng() * 1.5, { r: 0.3, top: 9, s, lean: (rng() - 0.5) * 0.14, tall: 0.92 + rng() * 0.16 });
    // drums: loose families beside the road, never on it
    const family = (s, side, off, n, spread) => { for (let i = 0; i < n; i++) beside('drum', s + (rng() - 0.5) * spread, side, off + rng() * spread * 0.5, { r: 0.36, top: 0.95, yaw: rng() * 6.28, bounce: 0.45, tint: rng(), lying: rng() < 0.25 }); };
    family(822, -1, 3.6, 5, 5); family(874, 1, 3.4, 6, 5); family(928, 1, 4.2, 5, 6); family(1016, -1, 4.5, 6, 6); family(1040, 1, 3.4, 5, 5); family(1122, 1, 4, 5, 6);
    for (const [x, z, n] of [[222.5, -172, 5], [221, -198, 4], [276, -178, 5], [230, -139, 5], [262, -330, 6], [333, -126, 5]]) for (let i = 0; i < n; i++) put('drum', x + (rng() - 0.5) * 3, z + (rng() - 0.5) * 4, { r: 0.36, top: 0.95, yaw: rng() * 6.28, bounce: 0.45, tint: rng(), lying: rng() < 0.3 });

    // Flame jets. Each one licks across exactly half the road, sides alternate, and the phases run down the hill as a wave.
    const hazards = L.jets.map((j, i) => {
      const h = at(j.s).hw, p = at(j.s, j.side * (h + 1.5));
      beside('burner', j.s, j.side, 2.9, { r: 0.9, top: 1.8, jet: i });
      return { type: 'jet', x: p.x, z: p.z, yaw: p.yaw + j.side * Math.PI / 2, len: h + 1.2, r: 1.3, period: 4, phase: (i * 0.62) % 4, active: 1.2, jet: i };
    });

    return {
      props, segs, hazards,
      walls: [
        { s0: 760, s1: 816, side: 'R', off: 0.9, top: 1, kind: 'rail' }, { s0: 816, s1: 848, side: 'R', off: 1.1, top: 1.3, kind: 'tyres', bounce: 0.45, r: 0.5 }, { s0: 848, s1: 872, side: 'R', off: 0.9, top: 1, kind: 'rail' },
        { s0: 772, s1: 812, side: 'L', off: 0.9, top: 1, kind: 'rail' },                      // keeps cars that cut the corner early off the bridge leg
        { s0: 816, s1: 860, side: 'L', off: 7.5, top: 1.1, kind: 'pipes', r: 0.45 },
        { s0: 876, s1: 894, side: 'L', off: 0.9, top: 1, kind: 'rail' }, { s0: 894, s1: 920, side: 'L', off: 1.1, top: 1.3, kind: 'tyres', bounce: 0.45, r: 0.5 },
        { s0: 920, s1: 1004, side: 'L', off: 0.9, top: 1, kind: 'rail' }, { s0: 972, s1: 1020, side: 'R', off: 0.9, top: 1, kind: 'rail' }, { s0: 1046, s1: 1114, side: 'R', off: 0.9, top: 1, kind: 'rail' },
      ],
      pickups: [
        { kind: 'jerrycan', s: 969, lat: -20 }, { kind: 'jerrycan', s: 922, lat: 14 }, { kind: 'jerrycan', s: 836, lat: -12.5 }, { kind: 'jerrycan', s: 1036, lat: 14.5 },
        ...[-5.4, -1.8, 1.8, 5.4].map((lat) => ({ kind: 'crate', s: 860, lat })), ...[-5.4, -1.8, 1.8, 5.4].map((lat) => ({ kind: 'crate', s: 1010, lat })),
      ],
    };
  },
};
