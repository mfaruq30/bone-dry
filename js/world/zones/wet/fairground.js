// The drowned fairground of the lagoon. Every function returns one merged geometry (one Kit.build()).
import { Kit, MAT, KIND, paint, skin } from '../../../cars/kit.js';
import { WOOD, lantern, corrugated } from './hardware.js';

const PI = Math.PI, TAU = PI * 2, CREAM = paint(0xd6c6a0, 0.55, 0.7), REDP = paint(0xa62d1c, 0.5, 0.75), TEAL = paint(0x2f7d78, 0.5, 0.75), YEL = paint(0xd39a22, 0.5, 0.75), CONC = { c: 0x8b8374, r: 0.95, m: 0, w: 0.3 };
const lamp = (c) => ({ c, r: 0.2, m: 0, w: 0, k: KIND.LAMP }), WARM = lamp(0xffb455), ROSE = lamp(0xff5a3c), DEAD = paint(0x4a4238, 0.3, 0.3);
const jit = (seed) => { let a = seed * 7919 + 13; return (lo, hi) => { a = (a * 16807) % 2147483647; return lo + (hi - lo) * (a / 2147483647); }; };

/** One tower of the arch, 12 m; stands beside the road, header along x. */
export function archTower() {
  const k = new Kit(); k.taper([2.6, 2.6], [2.2, 2.2], 1.7, CONC, [0, 0.1, 0], undefined, false, 0.1);
  k.truss([0, 0.8, 0], [0, 6.4, 0], 1.5, REDP, { bay: 1.45, chord: 0.09, lace: 0.045 }); k.truss([0, 6.4, 0], [0, 12.4, 0], 1.3, CREAM, { bay: 1.4, chord: 0.085, lace: 0.045 });
  for (let i = 0; i < 6; i++) k.cyl(0.62, 0.62, 0.30, 14, MAT.rubber, [0, 1.1 + i * 0.29, -0.95 + (i % 3) * 0.05], undefined, false, 0.09);
  k.thorn([0, 12.4, 0], [0, 14.6, 0], 0.16, MAT.rust); k.ball(0.32, YEL, [0, 12.75, 0], undefined, false, 10); return k.build({ ground: null });
}

const GLYPH = { L: [[[0, 1], [0, 0]], [[0, 0], [0.8, 0]]], I: [[[0.4, 1], [0.4, 0]]], D: [[[0, 0], [0, 1]], [[0, 1], [0.5, 1]], [[0.5, 1], [0.85, 0.7]], [[0.85, 0.7], [0.85, 0.3]], [[0.85, 0.3], [0.5, 0]], [[0.5, 0], [0, 0]]],
  O: [[[0.27, 1], [0.6, 1]], [[0.6, 1], [0.87, 0.7]], [[0.87, 0.7], [0.87, 0.3]], [[0.87, 0.3], [0.6, 0]], [[0.6, 0], [0.27, 0]], [[0.27, 0], [0, 0.3]], [[0, 0.3], [0, 0.7]], [[0, 0.7], [0.27, 1]]] };
/** Header of the arch, 28.6 m along x, letters facing -z. The lamps that still work are listed in ARCH_LAMPS. */
export const ARCH_LAMPS = [];
export function archHeader() {
  const k = new Kit(), R = jit(4), W = 14.3; ARCH_LAMPS.length = 0;
  for (const y of [-0.55, 0.55]) for (const z of [-0.5, 0.5]) k.bar([-W, y, z], [W, y, z], 0.085, CREAM, false, 6);
  for (let i = 0; i < 18; i++) { const a = -W + i * W / 9, b = a + W / 9; for (const z of [-0.5, 0.5]) k.bar([a, i & 1 ? 0.55 : -0.55, z], [b, i & 1 ? -0.55 : 0.55, z], 0.045, REDP, false, 4, false); k.bar([b, -0.55, -0.5], [b, -0.55, 0.5], 0.04, REDP, false, 4, false); }
  k.box(17.6, 0.85, 0.12, TEAL, [0, 0, -0.66], [0, 0, 0.006], false, 0.03);
  for (let i = 0; i < 22; i++) { const on = R(0, 1) < 0.6, x = -8.5 + i * 17 / 21; k.ball(0.095, on ? (i % 3 ? WARM : ROSE) : DEAD, [x, 0.30, -0.76], undefined, false, 6); if (on) ARCH_LAMPS.push([x, 0.30, -0.8, 0.8]); }
  [...'LIDO'].forEach((ch, n) => {
    const H = 3.3, WD = 3.0, x0 = 7.9 - n * 4.15, tilt = n === 3 ? 0.30 : n === 1 ? -0.05 : 0, y0 = n === 3 ? 0.35 : 0.72, body = n & 1 ? CREAM : REDP;
    const at = (u, v, z) => { const x = -u * WD, y = v * H, c = Math.cos(tilt), s = Math.sin(tilt); return [x0 + x * c - y * s, y0 + x * s + y * c, z]; };       // x runs right to left: that is left to right for the driver
    for (const [a, b] of GLYPH[ch]) {
      const A = at(a[0], a[1], -0.2), B = at(b[0], b[1], -0.2), L = Math.hypot(B[0] - A[0], B[1] - A[1]), ang = Math.atan2(B[1] - A[1], B[0] - A[0]), m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, -0.2];
      k.box(L + 0.52, 0.56, 0.42, body, m, [0, 0, ang], false, 0.05); k.box(L + 0.36, 0.36, 0.10, MAT.void, [m[0], m[1], -0.42], [0, 0, ang], false, 0.01);
      const q = Math.max(2, Math.round(L / 0.42)); for (let i = 0; i < q; i++) { const t = (i + 0.5) / q, p = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, -0.50], on = R(0, 1) < (n === 3 ? 0.35 : 0.85); k.ball(0.10, on ? WARM : DEAD, p, undefined, false, 6); if (on) ARCH_LAMPS.push([p[0], p[1], -0.56, 1.0]); }
    }
    for (const u of [0.15, 0.7]) { const p = at(u, 0.05, 0.1); k.bar([p[0], 0.5, 0.35], [p[0], p[1] + 1.2, 0.0], 0.05, MAT.rust, false, 5); }
  });
  k.chain([-8.8, 0.5, -0.3], [-5.3, 1.6, -0.3], 0.5, MAT.iron, false, 0.14); return k.build({ ground: null });
}

/** Ticket booth, front towards -z. */
export function booth() {
  const k = new Kit(), stripes = (i, j) => ((j >> 1) & 1 ? CREAM : REDP), oct = (r, y) => [...Array(16)].map((_, i) => { const a = (i + 0.5) / 16 * TAU; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
  k.lathe([[0, -0.4], [1.75, -0.4], [1.75, 0.18], [1.6, 0.22], [0, 0.22]], 8, WOOD.dark, [0, 0, 0]); k.lathe([[1.42, 0.2], [1.42, 1.15]], 8, REDP, [0, 0, 0]); k.lathe([[1.36, 1.1], [1.36, 2.25]], 8, MAT.void, [0, 0, 0]); k.lathe([[1.55, 1.1], [1.62, 1.16], [1.62, 1.22], [1.4, 1.24]], 8, CREAM, [0, 0, 0]);
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; k.bar([Math.cos(a) * 1.42, 1.1, Math.sin(a) * 1.42], [Math.cos(a) * 1.42, 2.35, Math.sin(a) * 1.42], 0.06, CREAM, false, 5); }
  k.add(skin([oct(2.05, 2.15), oct(2.05, 2.32), oct(1.25, 3.0), oct(0.25, 3.85), oct(0.05, 4.0)], { mats: stripes, crease: 0.35, caps: [true, true] }), REDP, [0, 0, 0], [0.05, 0, -0.07]);
  k.ball(0.17, YEL, [0.27, 4.1, 0.2], undefined, false, 8); lantern(k, [0, 2.2, -1.72], 1.5); k.box(1.5, 0.45, 0.06, CREAM, [0, 0.72, -1.36], [0, 0, 0.05], false, 0.01); return k.build({ warp: 0.03 });
}

/** The ferris wheel without its cars, in the xy plane round the origin. */
export function wheel(R, n) {
  const k = new Kit(), r = jit(9), flat = [PI / 2, 0, 0];
  for (const z of [-1.05, 1.05]) { k.ring(R, 0.17, CREAM, [0, 0, z], flat, false, 64, 5); k.ring(R * 0.94, 0.07, MAT.rust, [0, 0, z], flat, false, 48, 4); k.ring(R * 0.60, 0.10, REDP, [0, 0, z], flat, false, 40, 4); k.ring(1.9, 0.14, MAT.iron, [0, 0, z * 0.9], flat, false, 20, 5); }
  k.cyl(0.62, 0.62, 3.6, 12, MAT.rust, [0, 0, 0], flat); k.cyl(1.25, 1.25, 0.25, 14, REDP, [0, 0, -1.25], flat); k.cyl(1.25, 1.25, 0.25, 14, REDP, [0, 0, 1.25], flat);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU, b = (i + 0.5) / n * TAU, c = Math.cos(a), s = Math.sin(a);
    k.bar([c * R, s * R, -1.15], [c * R, s * R, 1.15], 0.10, MAT.iron, false, 6);
    for (const z of [-1, 1]) {
      if (!(i === 3 && z > 0)) k.bar([c * 1.6, s * 1.6, z * 0.95], [c * R, s * R, z * 1.05], 0.085, i & 1 ? REDP : CREAM, false, 5, false);
      k.bar([c * R * 0.60, s * R * 0.60, z], [Math.cos(b) * R, Math.sin(b) * R, z * 1.05], 0.045, MAT.rust, false, 4, false); k.bar([c * R * 0.60, s * R * 0.60, z], [Math.cos(b - TAU / n) * R, Math.sin(b - TAU / n) * R, z * 1.05], 0.045, MAT.rust, false, 4, false);
      for (let j = 0; j < 4; j++) { const q = (i + (j + 0.5) / 4) / n * TAU; k.ball(0.17, r(0, 1) < 0.62 ? ((i + j) % 3 ? WARM : ROSE) : DEAD, [Math.cos(q) * (R + 0.22), Math.sin(q) * (R + 0.22), z * 1.05], undefined, false, 6); }
    }
  }
  k.bar([Math.cos(3 / n * TAU) * R, Math.sin(3 / n * TAU) * R, 1.05], [Math.cos(3.3 / n * TAU) * R * 0.55, Math.sin(3.3 / n * TAU) * R * 0.55, 2.6], 0.08, REDP, false, 5); return k.build({ ground: null, cell: 0.45 });
}
/** A-frames that carry the axle; feet `drop` metres below it. */
export function wheelStand(drop) {
  const k = new Kit(); for (const z of [-1, 1]) { for (const x of [-7.5, 7.5]) k.bar([x, -drop, z * 5.2], [0, 0.1, z * 1.75], 0.24, z > 0 ? TEAL : MAT.rust, false, 8); k.bar([-3.4, -drop * 0.45, z * 3.35], [3.4, -drop * 0.45, z * 3.35], 0.13, MAT.rust, false, 6); k.bar([-5.4, -drop * 0.72, z * 4.25], [5.4, -drop * 0.72, z * 4.25], 0.13, MAT.rust, false, 6); k.box(1.1, 1.0, 0.7, MAT.iron, [0, 0, z * 1.85], undefined, false, 0.08); }
  return k.build({ ground: null, cell: 0.4 });
}
/** Wheel car, hanging from the origin. Paint is white so instance colours can dye it. */
export function gondola() {
  const k = new Kit(), W = paint(0xe8e2d4, 0.5, 0.8), oct = (r, y) => [...Array(12)].map((_, i) => { const a = i / 12 * TAU; return [Math.cos(a) * r, y, Math.sin(a) * r * 0.9]; });
  k.add(skin([oct(0.55, -2.65), oct(1.05, -2.45), oct(1.16, -1.75), oct(1.10, -1.70), oct(0.98, -2.3)], { crease: 0.6, caps: [true, true] }), W); k.add(skin([oct(1.30, -0.42), oct(1.30, -0.32), oct(0.7, 0.02), oct(0.06, 0.18)], { crease: 0.5, mats: (i, j) => ((j >> 1) & 1 ? null : CREAM) }), W);
  for (const [x, z] of [[0.9, 0.5], [-0.9, 0.5], [0.9, -0.5], [-0.9, -0.5]]) k.bar([x, -1.75, z], [x * 0.95, -0.38, z * 0.95], 0.035, MAT.iron, false, 5); k.ring(1.17, 0.05, MAT.iron, [0, -1.7, 0], undefined, false, 12, 4); k.box(1.4, 0.10, 0.4, WOOD.dark, [0, -2.02, -0.5]); return k.build({ ground: null });
}

function horse(k, p, yaw, coat) {
  const c = Math.cos(yaw), s = Math.sin(yaw), at = (x, y, z) => [p[0] + x * c + z * s, p[1] + y, p[2] - x * s + z * c];
  k.pipe([at(0, 0.05, -0.62), at(0, 0.12, -0.3), at(0, 0.04, 0.1), at(0, 0.12, 0.5)], 0.27, coat, false, 5, 8, { rad2: 0.23, cap: true }); k.pipe([at(0, 0.18, 0.42), at(0, 0.55, 0.66), at(0, 0.86, 0.72)], 0.19, coat, false, 4, 7, { rad2: 0.11 });
  k.pipe([at(0, 0.88, 0.66), at(0, 0.82, 0.90), at(0, 0.66, 1.08)], 0.13, coat, false, 3, 6, { rad2: 0.075, cap: true }); k.pipe([at(0, 0.96, 0.60), at(0, 0.62, 0.46), at(0, 0.32, 0.34)], 0.07, YEL, false, 3, 4);
  for (const [x, z, a] of [[0.14, 0.42, 0.45], [-0.14, 0.46, 0.75], [0.14, -0.5, -0.5], [-0.14, -0.46, -0.2]]) k.pipe([at(x, -0.05, z), at(x, -0.42, z + a * 0.45), at(x, -0.72, z + a * 0.15)], 0.075, coat, false, 3, 5, { rad2: 0.045, cap: true });
  k.pipe([at(0, 0.15, -0.68), at(0, 0.1, -0.95), at(0, -0.35, -1.0)], 0.07, YEL, false, 3, 4, { rad2: 0.02 }); k.box(0.42, 0.06, 0.42, REDP, at(0, 0.36, -0.05), [0, yaw, 0], false, 0.02); k.bar(at(0, -1.5, 0), at(0, 2.4, 0), 0.035, MAT.brass, false, 6);
}
/** Carousel, floor at y = 0, canopy at 5-7 m. */
export function carousel() {
  const k = new Kit(), n = 32, circ = (r, y, sag = 0) => [...Array(n)].map((_, i) => { const a = i / n * TAU; return [Math.cos(a) * r, y - sag * (i & 1), Math.sin(a) * r]; }), band = (i, j) => ((j >> 1) & 1 ? CREAM : REDP);
  k.lathe([[0, -0.6], [5.1, -0.6], [5.3, -0.4], [5.3, -0.05], [5.1, 0.05], [0, 0.05]], 20, WOOD.warm, [0, 0, 0]);
  k.lathe([[1.35, 0], [1.35, 0.7], [1.2, 0.8], [1.2, 3.4], [1.45, 3.6], [1.45, 4.4]], 10, TEAL, [0, 0, 0]); for (let i = 0; i < 10; i++) { const a = (i + 0.5) / 10 * TAU; k.box(0.52, 2.0, 0.04, i % 4 === 1 ? MAT.void : MAT.chrome, [Math.cos(a) * 1.18, 2.05, Math.sin(a) * 1.18], [0, PI / 2 - a, 0], false, 0.01); }
  k.add(skin([circ(5.75, 4.05, 0.28), circ(5.8, 4.55), circ(3.9, 5.45), circ(1.8, 6.5), circ(0.25, 7.4)], { mats: (i, j) => (i === 0 ? (((j >> 1) & 1) ? YEL : TEAL) : band(i, j)), crease: 0.35, caps: [false, true] }), REDP); k.add(skin([circ(5.72, 4.5), circ(3.8, 4.7), circ(1.4, 4.75)].reverse(), { crease: 0.4, caps: [false, false] }), WOOD.dark);
  k.bar([0, 7.3, 0], [0, 9.0, 0], 0.07, MAT.iron); k.ball(0.28, YEL, [0, 7.65, 0], undefined, false, 9);
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; k.ball(0.09, i % 3 ? WARM : DEAD, [Math.cos(a) * 5.86, 4.55, Math.sin(a) * 5.86], undefined, false, 6); }
  for (let i = 0; i < 9; i++) { if (i === 4) continue; const a = i / 9 * TAU + 0.2, r = i & 1 ? 4.2 : 3.1; horse(k, [Math.cos(a) * r, 1.35 + 0.45 * Math.sin(i * 2.4), Math.sin(a) * r], -a, [CREAM, paint(0x4a3226, 0.5, 0.6), paint(0xb7a58c, 0.5, 0.6)][i % 3]); }
  return k.build({ ground: null, cell: 0.16 });
}

/** School bus, 9.4 m, wheels at y = 0, nose to +z. */
export function bus() {
  const k = new Kit(), Y = paint(0xc98a14, 0.55, 0.95), B = paint(0x1b1814, 0.6, 0.6);
  const sec = (z, w, y0, h) => ({ z, pts: [[0, y0], [w * 0.96, y0], [w, y0 + 0.12], [w, y0 + h * 0.55], [w * 0.95, y0 + h * 0.80], [w * 0.72, y0 + h * 0.96], [0, y0 + h]] });
  k.loft([sec(-4.7, 1.12, 0.55, 2.45), sec(-4.55, 1.2, 0.5, 2.55), sec(-1.5, 1.2, 0.5, 2.55), sec(1.6, 1.2, 0.5, 2.55), sec(2.95, 1.2, 0.5, 2.5), sec(3.1, 1.14, 0.55, 2.4)], Y, { seamZ: [0, 1, 2, 3, 4, 5], seamP: [2, 3, 5] });
  k.loft([sec(3.05, 1.0, 0.5, 1.25), sec(4.4, 0.94, 0.52, 1.12), sec(4.72, 0.84, 0.6, 0.85)], Y, { seamZ: [0, 1, 2], seamP: [2, 4] });
  for (let i = 0; i < 8; i++) k.box(2.44, 0.62, 0.66, MAT.glass, [0, 2.12, -4.0 + i * 0.86], undefined, false, 0.03); for (const y of [1.15, 1.55]) k.box(2.45, 0.07, 7.4, B, [0, y, -0.85], undefined, false, 0.015);
  k.box(2.0, 0.72, 0.06, MAT.glass, [0, 2.12, 3.13], [-0.05, 0, 0]); k.box(1.5, 0.75, 0.06, MAT.void, [0, 2.1, -4.72]); k.box(1.1, 0.5, 0.08, B, [0, 0.98, 4.74]); k.slats(0.95, 0.42, 5, MAT.steel, [0, 0.98, 4.79]); k.box(2.3, 0.22, 0.14, B, [0, 0.5, 4.86], [0, 0, 0.05], false, 0.04); k.box(2.3, 0.22, 0.14, B, [0, 0.55, -4.8], undefined, false, 0.04);
  for (const [x, z] of [[1.05, 3.55], [-1.05, 3.55], [1.05, -2.7], [-1.05, -2.7]]) { k.cyl(0.5, 0.5, 0.3, 14, MAT.rubber, [x, 0.42, z], [0, 0, PI / 2], false, 0.05); k.cyl(0.24, 0.24, 0.33, 10, MAT.rust, [x, 0.42, z], [0, 0, PI / 2]); }
  for (const x of [-0.72, 0.72]) k.cyl(0.13, 0.13, 0.06, 9, MAT.glass, [x, 1.05, 4.70], [PI / 2, 0, 0]); for (const x of [-0.85, 0.85]) k.ball(0.11, paint(0xb3401a, 0.3, 0.4), [x, 3.0, 2.9], undefined, false, 7); return k.build({ ground: null, warp: 0.03 });
}

/** Bumper car, 2 m. White paint takes the instance colour. */
export function dodgem() {
  const k = new Kit(), W = paint(0xece6d8, 0.35, 0.55), oval = (rx, rz, y, z0 = 0) => [...Array(16)].map((_, i) => { const a = i / 16 * TAU; return [Math.cos(a) * rx, y, Math.sin(a) * rz + z0]; });
  k.add(skin([oval(0.62, 0.90, 0.05), oval(0.70, 0.98, 0.22), oval(0.68, 0.96, 0.44), oval(0.56, 0.82, 0.60, 0.05), oval(0.44, 0.62, 0.62, -0.08), oval(0.38, 0.52, 0.28, -0.10)], { crease: 0.7 }), W); k.add(skin([oval(0.70, 0.98, 0.12), oval(0.84, 1.12, 0.14), oval(0.86, 1.14, 0.24), oval(0.84, 1.12, 0.34), oval(0.70, 0.98, 0.36)], { crease: 1.2, caps: [false, false] }), MAT.rubber);
  k.box(0.72, 0.50, 0.12, MAT.leather, [0, 0.66, -0.52], [-0.18, 0, 0], false, 0.04); k.box(0.70, 0.10, 0.42, MAT.leather, [0, 0.36, -0.30], undefined, false, 0.03); k.taper([0.5, 0.34], [0.36, 0.2], 0.16, W, [0, 0.66, 0.50], undefined, false, 0.04);
  k.ring(0.16, 0.022, MAT.black, [0, 0.72, 0.18], [0.9, 0, 0], false, 12, 4); for (const x of [-0.3, 0.3]) k.cyl(0.08, 0.08, 0.05, 8, MAT.chrome, [x, 0.46, 0.93], [PI / 2, 0, 0]);
  k.bar([0, 0.5, -0.78], [0.08, 2.5, -0.9], 0.028, MAT.iron, false, 5); k.pipe([[0.08, 2.5, -0.9], [0.1, 2.66, -0.95], [0.12, 2.62, -1.15]], 0.02, MAT.copper, false, 3, 4); return k.build({ ground: null });
}

/** Depth pole at the edge of the ford: red and white bands, a lamp cage on top. */
export function marker() {
  const k = new Kit(); for (let i = 0; i < 7; i++) k.cyl(0.085, 0.085, 0.42, 8, i & 1 ? REDP : CREAM, [0, -0.45 + i * 0.42, 0], undefined, false, 0.008); k.cyl(0.13, 0.13, 0.05, 8, MAT.rust, [0, 2.31, 0]); k.cyl(0.075, 0.075, 0.20, 8, WARM, [0, 2.43, 0]); k.lathe([[0.15, 0], [0.03, 0.12], [0, 0.13]], 8, MAT.rust, [0, 2.54, 0]); return k.build({ ground: null });
}

/** Pole for the strings of lights, 4.6 m; wires hang from y = 4.45. */
export function lightPole() {
  const k = new Kit(); k.bar([0, -0.7, 0], [0, 4.5, 0], 0.075, WOOD.grey, false, 6); for (let i = 0; i < 3; i++) k.cyl(0.092, 0.092, 0.34, 7, i & 1 ? CREAM : REDP, [0, 1.0 + i * 0.35, 0], undefined, false, 0.008); k.ring(0.10, 0.022, MAT.iron, [0, 4.4, 0], undefined, false, 7, 3); k.ball(0.10, YEL, [0, 4.6, 0], undefined, false, 6); return k.build({ ground: null });
}
/** Wire with bulbs through points [x, y, z]; returns the bulbs that work. */
export function lightString(k, P, seed) {
  const R = jit(seed), on = []; k.pipe(P, 0.016, MAT.black, false, P.length * 2, 3);
  for (let i = 0; i + 1 < P.length; i++) for (const t of [0.25, 0.75]) { const p = [0, 1, 2].map((a) => N3(P[i][a], P[i + 1][a], t)); p[1] -= 0.10; const live = R(0, 1) < 0.8; k.ball(0.075, live ? (i % 3 ? WARM : ROSE) : DEAD, p, undefined, false, 5); if (live) on.push(p); }
  return on;
}

/** Swan pedal boat, 4.6 m, waterline at y = 0, looking towards +z. */
export function swan() {
  const k = new Kit(), W = paint(0xdcd5c2, 0.5, 0.75), sec = (z, w, b, t) => ({ z, pts: [[0, b], [w * 0.55, b + 0.05], [w * 0.95, b + 0.34], [w, t - 0.06], [w * 0.92, t], [0, t]] });
  k.loft([sec(-2.35, 0.10, 0.25, 0.95), sec(-1.9, 0.62, -0.18, 0.80), sec(-0.9, 1.05, -0.38, 0.62), sec(0.5, 1.08, -0.38, 0.62), sec(1.5, 0.72, -0.25, 0.72), sec(2.05, 0.22, 0.05, 0.84)], W, { seamZ: [0, 2, 3, 5], seamP: [2, 3, 5] });
  k.pipe([[0, 0.5, 1.55], [0, 1.15, 2.15], [0, 1.95, 1.95], [0, 2.65, 1.55], [0, 3.10, 1.75], [0, 3.12, 2.12]], 0.34, W, false, 14, 9, { rad2: 0.20 }); k.ball(0.30, W, [0, 3.13, 2.02], undefined, false, 10, 0.88);
  k.taper([0.26, 0.20], [0.09, 0.08, 0, 0], 0.74, paint(0xc65a12, 0.45, 0.5), [0, 3.02, 2.55], [PI / 2 + 0.16, 0, 0], false, 0.03); for (const x of [-1, 1]) { k.ball(0.055, MAT.void, [x * 0.22, 3.20, 2.16], undefined, false, 6); k.box(0.06, 0.05, 0.3, MAT.void, [x * 0.17, 3.12, 2.24], [0.3, x * 0.3, 0], false, 0.01); }
  for (const x of [-1, 1]) for (let i = 0; i < 4; i++) { if (x > 0 && i === 3) continue; k.plate([[-1.35 + i * 0.12, 0.55 + i * 0.17], [0.75 - i * 0.18, 0.45 + i * 0.17], [0.62 - i * 0.2, 0.75 + i * 0.17], [-1.75 + i * 0.05, 0.98 + i * 0.19]], 0.07, i & 1 ? W : paint(0xc9c0aa, 0.55, 0.8), [x * (1.10 - i * 0.05), 0, 0], false, 0.02); }
  k.box(1.5, 0.12, 0.5, MAT.leather, [0, 0.72, -0.35], undefined, false, 0.03); k.box(1.5, 0.6, 0.12, MAT.leather, [0, 1.0, -0.65], [-0.2, 0, 0], false, 0.04); k.cyl(0.46, 0.46, 0.22, 10, MAT.rust, [0, 0.1, -1.55], [0, 0, PI / 2]); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; k.box(0.34, 0.04, 0.55, MAT.rust, [0, 0.1 + Math.sin(a) * 0.36, -1.55 + Math.cos(a) * 0.36], [-a, 0, 0], false, 0.01); }
  lantern(k, [0, 2.45, 2.35], 1.2); k.bar([0, 2.55, 1.6], [0, 2.47, 2.36], 0.018, MAT.iron, false, 4); return k.build({ ground: null, warp: 0.02 });
}

/** One post of the pier gate, 6.6 m, and the board that joins two of them. */
export function pierPost(side) { const k = new Kit(); k.bar([0, -3, 0], [side * -0.25, 6.6, 0], 0.21, WOOD.dark, false, 8); k.ring(0.24, 0.05, WOOD.pale, [side * -0.12, 3.2, 0], [0.1, 0, 0], false, 9, 4); k.ring(0.24, 0.05, WOOD.pale, [side * -0.12, 3.35, 0], [-0.08, 0, 0], false, 9, 4); k.ring(0.36, 0.13, REDP, [side * -0.05, 2.0, -0.28], [PI / 2, 0, 0], false, 14, 6); return k.build({ ground: null }); }
export function pierBoard() {
  const k = new Kit(); k.bar([-7.6, 0, 0], [7.6, 0.12, 0], 0.16, WOOD.dark, false, 7); k.box(5.8, 1.35, 0.14, CREAM, [0.2, -0.95, -0.1], [0, 0, 0.03], false, 0.03); for (const x of [-2.2, 2.6]) k.bar([x, 0, 0], [x, -0.35, -0.05], 0.03, MAT.iron, false, 4);
  for (let i = 0; i < 3; i++) for (const g of [-1, 1]) k.box(1.02, 0.24, 0.08, REDP, [1.75 - i * 1.55 + 0.02, -0.95 + g * 0.29, -0.19], [0, 0, 0.03 + g * 0.72], false, 0.01);          // three chevrons that point down the planks
  for (const x of [-5.6, 5.4]) { k.bar([x, 0, 0], [x, -0.45, 0], 0.014, MAT.iron, false, 3); lantern(k, [x, -0.45, 0], 1.6); } return k.build({ ground: null });
}

/** Rowing boat full of holes. */
export function rowboat() {
  const k = new Kit(), sec = (z, w, b, t) => ({ z, pts: [[0, b], [w * 0.7, b + 0.08], [w, t], [w * 0.92, t + 0.02], [w * 0.62, b + 0.14], [0, b + 0.07]] }); k.loft([sec(-1.6, 0.5, 0.05, 0.52), sec(-0.6, 0.68, 0, 0.5), sec(0.6, 0.66, 0, 0.52), sec(1.5, 0.34, 0.08, 0.64), sec(1.85, 0.06, 0.2, 0.74)], paint(0x3f6e74, 0.7, 1), { seamZ: [0, 1, 2, 3, 4], seamP: [1, 2] });
  for (const z of [-0.9, 0.2]) k.box(1.2, 0.05, 0.28, WOOD.grey, [0, 0.4, z]); k.bar([-0.9, 0.55, 0.4], [1.4, 0.35, -0.3], 0.03, WOOD.pale); return k.build();
}

const N3 = (a, b, t) => a + (b - a) * t;
/**
 * The pier, exactly on terrain.decks: boards, beams, posts down to the bed, sagging ropes, lamps.
 * @returns {{ geometry, lamps: number[][] }}
 */
export function pier(ctx) {
  const k = new Kit(), { terrain, track } = ctx, R = jit(21), lamps = [], perches = [], woods = [WOOD.grey, WOOD.pale, WOOD.warm, WOOD.grey, WOOD.dark];
  const ramp = ctx.ramps.find((r) => r.route === 'pier') || terrain.ramps.find((r) => r.kind === 'plank' && Math.abs(r.hw - 4.6) < 0.01);
  terrain.decks.forEach((d, n) => {
    const r = d.route, a0 = d.i0 * r.ds + 0.06, a1 = d.i1 * r.ds - 0.06, p = {}, up = (a) => { const q = Math.min(d.i1 - d.i0 - 1e-4, Math.max(0, a / r.ds - d.i0)), i = Math.floor(q); return N3(d.y[i], d.y[i + 1], q - i); };
    const m = track.main, onRoad = (x, z) => { for (let q = Math.floor(r.s0 / m.ds) - 20, e = q + Math.ceil((r.s1 - r.s0) / m.ds) + 40; q < e; q++) if (Math.hypot(m.x[q] - x, m.z[q] - z) < m.hw[q] + 1) return true; return false; };   // the deck starts and ends on the main road: no posts there
    const at = (a, lat, dy = 0) => { track.at(a, lat, r, p); return [p.x, up(a) + dy, p.z]; };
    // boards; the last few metres before the gap are chewed off
    for (let a = a0; a < a1; a += 0.47) {
      const toGap = n === 0 ? a1 - a : a - a0, torn = toGap < 3.2, b = Math.min(a1, a + 0.42 + R(-0.03, 0.02)), skew = R(-0.03, 0.03), w = r.hw[d.i0], L = torn ? -w + R(0, 2.6) * (1 - toGap / 3.2) - 0.1 : -w - R(0.05, 0.45), S = torn ? w - R(0, 2.6) * (1 - toGap / 3.2) + 0.1 : w + R(0.05, 0.45), y = R(-0.018, 0), m = woods[Math.floor(R(0, 4.99))];
      k.hex([at(a + skew, S, y - 0.08), at(a - skew, L, y - 0.08), at(a + skew, S, y), at(a - skew, L, y), at(b + skew, S, y - 0.08), at(b - skew, L, y - 0.08), at(b + skew, S, y), at(b - skew, L, y)], m, false, 0.014);
    }
    for (let i = 0; i < 5; i++) { const lat = R(-5, 5), e = n === 0 ? a1 : a0, g = n === 0 ? 1 : -1, A = at(e - g * 0.6, lat, -0.12), B = track.at(e + g * R(0.8, 1.9), lat + R(-0.3, 0.3), r); k.bar(A, [B.x, A[1] - R(0.1, 1.2), B.z], 0.06, WOOD.pale, false, 4); }
    // beams under the boards
    for (const lat of [-4.6, 0, 4.6]) for (let a = a0; a < a1 - 0.5; a += 4) k.bar(at(a, lat, -0.24), at(Math.min(a1, a + 4.1), lat, -0.24), 0.13, WOOD.dark, false, 5);
    // posts, ropes, braces, lamps
    const step = (a1 - a0) / Math.round((a1 - a0) / 5.4); let last = [null, null], i = 0;
    for (let a = a0 + 0.4; a < a1 + 0.1; a += step, i++) {
      const feet = [];
      for (const g of [-1, 1]) {
        const lat = g * (r.hw[d.i0] + 0.42), aa = Math.min(a1, a), top = at(aa, lat, 1.18 + R(-0.12, 0.2)), bed = terrain.ground(top[0], top[2]); feet.push([top[0] + R(-0.2, 0.2), Math.max(bed - 0.6, -9), top[2] + R(-0.2, 0.2)]); if (onRoad(top[0], top[2])) { last[g < 0 ? 0 : 1] = null; continue; }
        k.bar(feet.at(-1), top, 0.145, WOOD.dark, false, 7); k.ring(0.17, 0.035, WOOD.pale, [top[0], top[1] - 0.18, top[2]], [0.1, 0, 0.1], false, 8, 3); perches.push(top);
        const side = g < 0 ? 0 : 1, prev = last[side], broken = (i * 7 + side * 3 + n) % 9 === 4;
        if (prev && !broken) for (const [h, s] of [[-0.14, 0.24], [-0.62, 0.16]]) k.pipe([[prev[0], prev[1] + h, prev[2]], [(prev[0] + top[0]) / 2, (prev[1] + top[1]) / 2 + h - s, (prev[2] + top[2]) / 2], [top[0], top[1] + h, top[2]]], 0.028, WOOD.pale, false, 5, 4);
        else if (prev) k.pipe([[prev[0], prev[1] - 0.14, prev[2]], [prev[0] + 0.15, prev[1] - 0.9, prev[2] + 0.1], [prev[0] + 0.1, prev[1] - 2.0, prev[2] + 0.2]], 0.028, WOOD.pale, false, 5, 4);
        last[side] = top;
        if ((i + side) % 2 === 0) { const q = at(aa, lat - g * 0.42, 0), h = top[1] + 0.62; k.bar([top[0], top[1] - 0.1, top[2]], [top[0], h, top[2]], 0.04, WOOD.dark, false, 5); k.bar([top[0], h, top[2]], [q[0], h + 0.02, q[2]], 0.022, MAT.iron, false, 4); lantern(k, [q[0], h + 0.02, q[2]], 1.15); lamps.push([q[0], h - 0.36, q[2]]); }
      }
      const y = up(Math.min(a1, a)), deep = y - Math.max(feet[0][1], feet[1][1]); if (deep > 1.6) { const A = at(Math.min(a1, a), -6, -0.35), B = at(Math.min(a1, a), 6, -0.35), low = Math.max(y - 2.7, Math.max(feet[0][1], feet[1][1]) + 0.3); k.bar(A, B, 0.12, WOOD.dark, false, 5); k.bar([A[0], y - 0.4, A[2]], [B[0], low, B[2]], 0.07, WOOD.dark, false, 4); k.bar([B[0], y - 0.4, B[2]], [A[0], low, A[2]], 0.07, WOOD.dark, false, 4); }
    }
  });
  if (ramp) plankRamp(k, ramp, terrain, 22); return { geometry: k.build({ ground: null, cell: 0.35 }), lamps, perches };
}

/** Boards, frame and hazard stripes of a jump ramp, exactly on the surface the cars drive on. */
export function plankRamp(k, r, terrain, seed = 5) {
  const R = jit(seed), at = (a, b, dy = 0) => { const c = Math.min(r.len - 1e-3, Math.max(1e-3, a)), e = Math.max(-r.hw + 1e-3, Math.min(r.hw - 1e-3, b)), x = r.x + r.sin * c + r.cos * e, z = r.z + r.cos * c - r.sin * e, y = terrain.base(x, z) + terrain.rampRise(r, x, z); return [r.x + r.sin * a + r.cos * b, y + dy, r.z + r.cos * a - r.sin * b]; };
  const woods = [WOOD.pale, WOOD.warm, WOOD.grey], n = Math.round(r.len / 0.44), S = paint(0xd2a024, 0.7, 0.8), K = paint(0x1a1613, 0.7, 0.8);
  for (let i = 0; i < n; i++) { const a = i / n * r.len, b = (i + 0.93) / n * r.len, o = R(0.02, 0.22), q = R(0.02, 0.22), m = i >= n - 3 ? (i & 1 ? K : S) : i % 6 === 2 && i > 5 ? S : woods[Math.floor(R(0, 2.99))], t = 0.085;
    k.hex([at(a, r.hw + o, -t), at(a, -r.hw - q, -t), at(a, r.hw + o), at(a, -r.hw - q), at(b, r.hw + o, -t), at(b, -r.hw - q, -t), at(b, r.hw + o), at(b, -r.hw - q)], m, false, 0.014); }
  for (const e of [-r.hw + 0.12, 0, r.hw - 0.12]) for (let i = 0; i < 5; i++) k.bar(at(r.len * i / 5, e, -0.2), at(r.len * (i + 1) / 5, e, -0.2), 0.11, WOOD.dark, false, 5);
  for (let i = 1; i <= 5; i++) { const a = r.len * i / 5 - 0.15, L = at(a, r.hw - 0.12, -0.2), Q = at(a, -r.hw + 0.12, -0.2), g0 = terrain.ground(L[0], L[2]) - 0.4, g1 = terrain.ground(Q[0], Q[2]) - 0.4; if (L[1] - g0 < 0.7) continue; k.bar([L[0], g0, L[2]], L, 0.12, WOOD.dark, false, 6); k.bar([Q[0], g1, Q[2]], Q, 0.12, WOOD.dark, false, 6); if (L[1] - g0 > 1.4) { k.bar([L[0], g0 + 0.4, L[2]], [Q[0], Q[1] - 0.1, Q[2]], 0.06, WOOD.grey, false, 4); k.bar([Q[0], g1 + 0.4, Q[2]], [L[0], L[1] - 0.1, L[2]], 0.06, WOOD.grey, false, 4); } }
  for (const g of [-1, 1]) for (let i = 2; i < 5; i++) { const A = at(r.len * i / 5 - 0.15, g * (r.hw - 0.12), -0.2), B = at(r.len * (i + 1) / 5 - 0.15, g * (r.hw - 0.12), -0.2); k.bar([A[0], terrain.ground(A[0], A[2]), A[2]], B, 0.055, WOOD.grey, false, 4); }
  return k;
}
/** Tilted sheet of tin on the beach: something has to have been a roof. */
export function tinSheet() { const k = new Kit(); k.add(corrugated(2.2, 3.0, 9), paint(0x8a5a3c, 0.7, 1), [0, 0.1, 0], [0.12, 0, 0.08]); return k.build(); }
