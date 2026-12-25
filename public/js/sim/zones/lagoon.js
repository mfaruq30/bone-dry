// Lagoon, s 2136-2407. A drowned fairground around an oasis: the road runs down the beach, fords the neck between
// the deep pool on the inside and the shallow pond on the outside, and climbs out again.
import { WATER_Y } from '../track.js';
import { SURF } from '../surfaces.js';
import { fbm, noise2, smooth } from '../noise.js';
import { rim } from './common.js';

const SHELF = WATER_Y - 0.72;                                    // clear shallows: still drivable
/** Shorelines as rings: centre, stretch along x, radii where the beach ends / the shelf is reached, and where the deep part starts / is flat. */
export const POOL = { x: 4, z: 17, k: 1.12, shore: [64, 47], drop: [41, 27], deep: 4.1 };
export const POND = { x: 9, z: 125, k: 1.42, shore: [46, 33], drop: [24, 13], deep: 2.6 };
/** The ferris wheel: axle position, radius, direction of its plane and lean. The visual file draws it from this. */
export const WHEEL = { x: -1, z: 131, y: 3.2, r: 27, yaw: 0.17, lean: 0.12 };
const ISLET = { x: -14, z: 4, r: 21 };

const ring = (b, x, z) => Math.hypot((x - b.x) / b.k, z - b.z) + 5.5 * fbm(x / 34 + b.z, z / 34, 2);

export default {
  id: 'lagoon',
  shoulder: (q) => 15 - 7 * smooth(2222, 2250, q.s) * (1 - smooth(2305, 2335, q.s)),       // the ford has no raised banks: both pools touch the road
  ground: (x, z, q) => {
    let y = q.base + 0.9 * smooth(6, 30, q.d) + 2 * fbm(x / 60, z / 60, 3) * smooth(3, 26, q.d);
    y += 3.5 * smooth(150, 200, z);                               // a low ridge behind the wheel
    for (const b of [POOL, POND]) {
      const c = ring(b, x, z), wet = 1 - smooth(b.shore[1], b.shore[0], c); if (wet <= 0) continue;
      y += (SHELF + 0.16 * noise2(x / 7, z / 7) - y) * wet;
      y -= b.deep * (1 - smooth(b.drop[1], b.drop[0], c)) * smooth(5, 17, q.d);   // never deep right beside the road
    }
    const i = Math.hypot(x - ISLET.x, z - ISLET.z) + 3 * noise2(x / 11, z / 11);
    return y + 8.7 * (1 - smooth(3, ISLET.r, i)) + rim(x, z);
  },

  build: ({ track, terrain, rng, at, height }) => {
    const props = [], pier = track.shortcuts.find((r) => r.id === 'pier'), taken = [], tau = Math.PI * 2, R = (a, b) => a + (b - a) * rng();
    const nearPier = (x, z) => { let d = 1e9; for (let i = 0; i < pier.n; i++) d = Math.min(d, Math.hypot(pier.x[i] - x, pier.z[i] - z)); return d - 6; };
    const loc = {}, offRoad = (x, z) => { track.locate(x, z, null, loc); return loc.route === track.main ? loc.d - loc.hw : 99; };
    const add = (kind, x, z, more = {}) => { const o = { kind, x, z, ...more }; props.push(o); taken.push([x, z, more.keep ?? (more.r ?? 0.5) + 0.8]); return o; };
    const put = (kind, s, lat, more = {}) => { const p = at(s, lat); return add(kind, p.x, p.z, { yaw: p.yaw, s, lat, ...more }); };
    const free = (x, z, r) => !taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + r);

    // LIDO arch over the road, the gate of the old fairground
    for (const g of [-1, 1]) put('arch', 2166, g * 14.3, { r: 1.25, top: 12, side: g, keep: 4 });
    put('booth', 2158, -20.5, { yaw: at(2158).yaw + 1.15, r: 1.9, top: 3, keep: 4 });
    // pier gate, where the planks leave the main road
    for (const g of [-1, 1]) { const p = at(40, g * 7.1, 'pier'); add('piergate', p.x, p.z, { yaw: p.yaw, r: 0.55, top: 8, side: g, keep: 2 }); }

    // the wheel: only what stands at the waterline can be hit
    const ux = Math.cos(WHEEL.yaw), uz = Math.sin(WHEEL.yaw), nx = -uz, nz = ux;
    add('wheel', WHEEL.x, WHEEL.z, { yaw: WHEEL.yaw, r: 2.2, top: 8, keep: 9 });
    for (const g of [-1, 1]) { add('wheelfoot', WHEEL.x + ux * g * 26, WHEEL.z + uz * g * 26, { r: 1.4, top: 8, keep: 6 }); add('wheelfoot', WHEEL.x + nx * g * 5.6, WHEEL.z + nz * g * 5.6, { r: 1.2, top: 5, keep: 3 }); }
    add('carousel', 47, 119, { yaw: 0.5, r: 5.6, top: 5, keep: 9, lean: 0.24 });
    // school bus that rolled off the beach
    const b = put('bus', 2206, 21.5, { r: 1.7, top: 2.4, keep: 6 }); b.yaw = at(2206).yaw - 0.6;
    for (const g of [-1, 1]) add('busend', b.x + Math.sin(b.yaw) * g * 3.4, b.z + Math.cos(b.yaw) * g * 3.4, { r: 1.6, top: 2.2, keep: 3 });

    // bumper cars: a trail of them from the beach into the shallows. Nothing in the landing strip of the ford jump (left of s 2250-2340).
    for (const [s, lat, sink] of [[2152, -17.5, 0.1], [2177, 16.5, 0.12], [2184, 18.5, 0.2], [2192, 21, 0.1], [2221, 20, 0.12], [2229, 24, 0], [2237, 18.5, 0.1], [2247, 21.5, 0], [2256, 18, 0], [2205, -17, 0.15], [2222, -21, 0.2], [2268, -33, 0], [2283, -38, 0]])
      put('dodgem', s, lat, { yaw: R(0, tau), r: 1.0, top: 0.9, sink, pitch: R(-0.22, 0.22), roll: R(-0.3, 0.3), hue: Math.floor(rng() * 5), keep: 2 });

    // depth poles along both edges of the ford
    for (let s = 2222; s <= 2312; s += 15) for (const g of [-1, 1]) { const h = at(s).hw; put('marker', s, g * (h + 1.9), { r: 0.2, top: 1.6, side: g, lean: R(-0.12, 0.12), tip: R(-0.12, 0.12) }); }

    // fairground lights along the outside of the bend, down to the ford and up again behind it
    for (const [a, b] of [[2134, 2214], [2336, 2384]]) for (let s = a; s <= b; s += 16) put('lightpole', s, -(at(s).hw + 2.5), { r: 0.2, top: 4, lean: R(-0.08, 0.08), tip: R(-0.08, 0.08), run: a, keep: 1.6 });

    // palms: a grove on the left that opens on the ford, a few on the right that frame the pool, the islet, the far banks
    const grove = (n, s0, s1, l0, l1, min = 4.2) => { for (let i = 0, t = 0; i < n && t < 400; t++) { const p = at(R(s0, s1), R(l0, l1)); if (height(p.x, p.z) < WATER_Y + 0.35 || offRoad(p.x, p.z) < min || nearPier(p.x, p.z) < 3 || !free(p.x, p.z, 1.9)) continue; palm(p.x, p.z); i++; } };
    const palm = (x, z, big = 1) => terrain.surface(x, z) !== SURF.mud && add('palm', x, z, { yaw: R(0, tau), scale: R(0.78, 1.18) * big, r: 0.36, top: 6, v: Math.floor(rng() * 3), tone: rng(), keep: 1.1 });
    const clump = (cx, cz, r, n) => { for (let i = 0, t = 0; i < n && t < 200; t++) { const a = R(0, tau), d = r * Math.sqrt(rng()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (height(x, z) < WATER_Y + 0.15 || offRoad(x, z) < 4 || nearPier(x, z) < 2 || !free(x, z, 1.6)) continue; palm(x, z); i++; } };
    grove(17, 2126, 2232, -46, -14.6); grove(4, 2140, 2200, 14.8, 17.5); grove(9, 2322, 2404, 14, 34); grove(8, 2330, 2390, -36, -14.5);
    clump(ISLET.x, ISLET.z, 8, 6); clump(-58, 18, 13, 6); clump(-42, 52, 11, 4); clump(-46, 134, 13, 5); clump(52, 146, 14, 6); clump(4, 172, 20, 6); clump(20, -44, 12, 5);

    // boulders. Dry ones and big ones stop a car; the ones under the surface are for looking at.
    for (let i = 0, t = 0; i < 58 && t < 900; t++) {
      const a = R(0, tau), pond = rng() < 0.36, c = pond ? POND : POOL, d = R(c.drop[1] + 6, c.shore[0] + 5), x = c.x + Math.cos(a) * d * c.k, z = c.z + Math.sin(a) * d, y = height(x, z), e = offRoad(x, z);
      const scale = R(0.5, 1) * (rng() < 0.22 ? 2.3 : 1), high = y + scale * 0.95 > WATER_Y - 0.05;
      if (e < 3.4 + scale || nearPier(x, z) < 1.5 + scale || !free(x, z, scale)) continue;
      if (high && loc.s > 2246 && loc.s < 2345 && loc.lat < 0 && e < 24) continue;                    // landing strip
      add('rock', x, z, { yaw: R(0, tau), scale, r: high || scale > 0.8 ? scale * 1.0 : 0, top: scale * 0.9, v: Math.floor(rng() * 2), tone: rng(), keep: scale }); i++;
    }

    // a swan boat drifts over the inside line of the ford
    const p0 = at(2287, 16.5), p1 = at(2283, 8.2);
    return {
      props,
      ramps: [
        { s: 2236, lat: 6.4, hw: 3.6, len: 15, angle: 15, blend: 7, kind: 'plank' },
        { route: 'pier', s: pier.gap[0], lat: 0, hw: 4.6, len: 11, angle: 13, blend: 5, kind: 'plank' }],
      hazards: [{ type: 'sway', path: [[p0.x, p0.z], [p1.x, p1.z]], r: 2.2, period: 8, top: 2.6, kind: 'swan' }],
      pickups: [
        ...[-7, -2.4, 2.4, 7].map((lat) => ({ kind: 'crate', s: 2196, lat })), ...[-6, -2, 2, 6].map((lat) => ({ kind: 'crate', s: 2350, lat })),
        { kind: 'jerrycan', s: 2180, lat: 14.2 }, { kind: 'jerrycan', s: 2362, lat: -14.5 }, { kind: 'jerrycan', route: 'pier', s: 152, lat: 3.4 },
      ],
    };
  },
};
