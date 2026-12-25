// The Scrapyard: home stadium, start and finish. A canyon whose walls are stacked, crushed cars.
import { fbm, noise2, smooth } from '../noise.js';
import { butte } from './overlook.js';
import { rim } from './common.js';

const LAP = 2914.81;                                                     // s may run past the lap end, track.at wraps it

/**
 * Runs of stacked cars. off = metres from the road edge to the face, rows deep, low..high cars tall, `ends` how far each end steps down.
 * The world file draws them; build() below turns the same list into walls.
 */
export const STACKS = [
  { id: 'corner-out', s0: 2712, s1: 2846, side: 'R', off: 8.5, rows: 2, low: 4, high: 8 },
  { id: 'island',     s0: 2712, s1: 2772, side: 'L', off: 5.5, rows: 1, low: 3, high: 6 },
  { id: 'gate-out',   s0: 2850, s1: LAP + 2, side: 'R', off: 6, rows: 2, low: 5, high: 8 },
  { id: 'gate-in',    s0: 2846, s1: LAP + 40, side: 'L', off: 6, rows: 2, low: 4, high: 8 },
  { id: 'pit-back',   s0: 48, s1: 162, side: 'L', off: 37, rows: 1, low: 4, high: 8 },
  { id: 'jump-out',   s0: 173, s1: 292, side: 'R', off: 6, rows: 2, low: 4, high: 8 },
  { id: 'crane-yard', s0: 254, s1: 338, side: 'L', off: 6.5, rows: 1, low: 2, high: 5 },
  { id: 'alley-in',   s0: 14, s1: 200, side: 'L', off: 1.5, rows: 1, low: 4, high: 7, route: 'crusher', skip: [[117, 139]] },
  { id: 'alley-out',  s0: 66, s1: 186, side: 'R', off: 1.5, rows: 1, low: 4, high: 7, route: 'crusher', skip: [[117, 139]] },
];
/** Grandstands: 12 m bays of bus and scaffold. */
export const BAY = 12.2;
export const STANDS = [
  { id: 'south', s0: 3, bays: 12, side: 'R', off: 6.5 },
  { id: 'north', s0: 174, bays: 6, side: 'L', off: 6.5 },
];
/** A gap in the southern rim, where the low sun looks straight down on the grid and the stands. */
const notch = (x, z) => 1 - 0.72 * smooth(-190, -90, x) * (1 - smooth(190, 300, x)) * smooth(330, 400, z);
/** Bus bridge over the road at the mouth of the stadium. */
export const BRIDGE = { s: 2872, reach: 17.6 };
/** Where the crane stands, what it can reach, and where it lets go. */
export const CRANE = { s: 290, lat: -45, height: 60, jib: 56, pile: { s: 262, lat: -40 }, drop: { s: 322, lat: -6.6 } };
/** The jaws in the alley: metres along the shortcut, lane width they span, thickness along the lane. */
export const CRUSHER = { s: 128, span: 12, thick: 5 };

export default {
  id: 'scrapyard', shoulder: 24,
  ground: (x, z, q) => q.base + 1.0 * fbm(x / 60, z / 60, 3) + 2.6 * smooth(16, 40, q.d) * (0.6 + 0.6 * noise2(x / 45, z / 45)) + butte(x, z) + rim(x, z) * notch(x, z),
  build: ({ at, track, rng }) => {
    const props = [], walls = [], pt = (s, lat, id) => at(s, lat, id);
    const put = (kind, s, lat, o = {}, id) => { const p = pt(s, lat, id); props.push({ kind, x: p.x, z: p.z, yaw: p.yaw, ...o }); return p; };
    for (const k of STACKS) {
      const cuts = [k.s0, ...(k.skip || []).flat(), k.s1];
      for (let i = 0; i < cuts.length; i += 2) walls.push({ s0: cuts[i], s1: cuts[i + 1], side: k.side, off: k.off + 0.5, r: 0.6, top: 6, kind: 'stack', bounce: 0.22, route: k.route });
    }
    for (const g of STANDS) walls.push({ s0: g.s0, s1: g.s0 + g.bays * BAY, side: g.side, off: g.off - 1.6, r: 0.35, top: 1.1, kind: 'barrier', bounce: 0.3 });
    // Tyre walls take the sting out of the two places everybody runs wide.
    walls.push({ s0: 2708, s1: 2838, side: 'R', off: 2.6, r: 0.6, top: 1.25, kind: 'tyres', bounce: 0.55 });
    walls.push({ s0: 296, s1: 356, side: 'R', off: 2.6, r: 0.6, top: 1.25, kind: 'tyres', bounce: 0.55 });
    // The nose where the alley splits off, and the one where it comes back.
    walls.push({ s0: 56, s1: 66, side: 'R', off: 1.4, r: 0.6, top: 1.25, kind: 'tyres', bounce: 0.55, route: 'crusher' });
    // Crusher housing: solid posts either side of the lane.
    for (const lat of [-7.4, 7.4]) for (const ds of [-3.6, 3.6]) put('crusher-post', CRUSHER.s + ds, lat, { r: 1.0, top: 9 }, 'crusher');

    for (const side of [-1, 1]) for (const ds of [-2.4, 2.4]) put('bridge-leg', BRIDGE.s + ds, side * BRIDGE.reach, { r: 1.5, top: 7, side });
    put('crane', CRANE.s, CRANE.lat, { r: 3.4, top: 50 });
    // Floodlight masts lean over the straight.
    for (const [s, lat] of [[2852, 22], [2852, -22.5], [2902, -23], [44, -23], [160, 31], [166, -29], [252, 23], [250, -28], [300, 21]]) put('floodlight', s, lat, { r: 0.7, top: 16, face: Math.sign(-lat) });
    // Buses stood on their noses mark the outside of the last corner, seen all the way from the overlook.
    for (const [s, lat, lean] of [[2734, 16.9, -0.09], [2752, 17.1, 0.06], [2771, 17.2, -0.05], [2790, 17.2, 0.08]]) put('bus-pylon', s, lat, { r: 1.5, top: 9, lean });
    // Fires in drums: in pairs at the gate, along the verge elsewhere.
    for (const [s, lat] of [[2866, -15.1], [2866, 15.1], [2896, 17], [2700, -14], [2736, 13.6], [246, -17], [172, 16.8], [292, 17], [332, -15.5], [350, 14.4]]) put('fire-drum', s, lat, { r: 0.36, top: 1, yaw: rng() * 6.28 });
    for (const s of [14, 100]) put('fire-drum', s, -7.4 * (s === 14 ? 1.5 : 1), { r: 0.36, top: 1 }, 'crusher');
    // War banners on tall poles.
    for (const s of [2858, 2886, 2905, 14, 36]) put('banner', s, -(at(s, 0).hw + 4.6), { r: 0.2, top: 8, tint: 0 });
    for (const s of [2858, 2886, 2905]) put('banner', s, at(s, 0).hw + 4.6, { r: 0.2, top: 8, tint: 1 });
    for (const s of [178, 200, 262, 284]) put('banner', s, 17.6, { r: 0.2, top: 8, tint: s % 4 ? 0 : 1 });
    for (const s of [254, 276, 300, 340]) put('banner', s, -17.6, { r: 0.2, top: 8, tint: s % 4 ? 1 : 0 });
    // Hoardings. text = index into the sign atlas in the world file.
    for (const [s, lat, sign, turn] of [[2722, 17, 0, 0.55], [2812, 17.6, 1, 0.5], [2836, 17.8, 0, 0.6], [2538, -14, 2, -0.35], [312, 17.5, 3, 0.6], [342, 17, 0, 0.6], [244, -20.5, 4, -0.4]]) put('hoarding', s, lat, { r: 0, sign, turn });

    const cr = track.shortcuts.find((r) => r.id === 'crusher'), jaw = track.at(CRUSHER.s, 0, cr), drop = at(CRANE.drop.s, CRANE.drop.lat);
    return {
      props, walls,
      ramps: [{ s: 215, lat: 5.5, hw: 5, len: 11, angle: 13, blend: 5, kind: 'scrap' }],
      hazards: [
        { type: 'crusher', x: jaw.x, z: jaw.z, yaw: jaw.yaw, len: CRUSHER.span, wid: CRUSHER.thick, period: 6.5, phase: 1, shut: 1.1 },
        { type: 'drop', x: drop.x, z: drop.z, yaw: drop.yaw, r: 2.7, height: 30, period: 11, phase: 8 },
      ],
      pickups: [
        ...[-7.5, -2.5, 2.5, 7.5].map((lat) => ({ kind: 'crate', s: 2898, lat })),
        ...[-9, -5.5, -2].map((lat) => ({ kind: 'crate', s: 268, lat })),
        { kind: 'jerrycan', s: 2752, lat: 9.2 },                          // far outside of the last corner
        { kind: 'jerrycan', s: 206, lat: -11.2 },                         // the price of skipping the kicker
        { kind: 'jerrycan', s: 152, lat: 0, route: 'crusher' },           // reward behind the jaws
        { kind: 'jerrycan', s: 40, lat: 11.4 },
      ],
    };
  },
};
