// Kit-built things both wet zones use, plus everything of the swamp. Every function returns one merged geometry (one Kit.build()).
import { Kit, MAT, KIND, paint, skin } from '../../../cars/kit.js';

export const WOOD = {
  grey: { c: 0x75695a, r: 0.93, m: 0, w: 0.2, k: KIND.WOOD }, dark: { c: 0x4a3a2a, r: 0.95, m: 0, w: 0.2, k: KIND.WOOD },
  pale: { c: 0xa8957a, r: 0.92, m: 0, w: 0.2, k: KIND.WOOD }, warm: { c: 0x86603a, r: 0.92, m: 0, w: 0.2, k: KIND.WOOD },
};
const AMBER = { c: 0xffa638, r: 0.2, m: 0, w: 0, k: KIND.LAMP }, RED = { c: 0xff2a14, r: 0.2, m: 0, w: 0, k: KIND.LAMP }, WINDOW = { c: 0xd87822, r: 0.4, m: 0, w: 0, k: KIND.LAMP };
const PI = Math.PI, jit = (seed) => { let a = seed * 7919 + 13; return (lo, hi) => { a = (a * 16807) % 2147483647; return lo + (hi - lo) * (a / 2147483647); }; };

/** Corrugated sheet lying flat: `w` across the ribs, `l` along them. The ribs run along z, or along x with alongX. */
export function corrugated(w, l, n, alongX = false, amp = 0.035, t = 0.014) {
  const top = [...Array(2 * n + 1)].map((_, i) => [(i / (2 * n) - 0.5) * w, i & 1 ? amp : -amp]), put = (u, y, v) => (alongX ? [v, y, u] : [u, y, v]);
  const ring = (v) => [...top.map(([u, y]) => put(u, y, v)), ...[...top].reverse().map(([u, y]) => put(u, y - t, v))];
  return skin([ring(-l / 2), ring(l / 2)], { crease: 0.2, seamI: [0, 1] });
}

/** Storm lantern, about 0.45 m tall, hanging from its origin. */
export function lantern(k, p, s = 1, lamp = AMBER) {
  const [x, y, z] = p;
  k.ring(0.07 * s, 0.010 * s, MAT.iron, [x, y - 0.05 * s, z], [PI / 2, 0, 0], false, 8, 4); k.lathe([[0.02 * s, 0.05 * s], [0.13 * s, -0.02 * s], [0.13 * s, -0.05 * s]].reverse(), 7, MAT.rust, [x, y - 0.15 * s, z]);
  k.lathe([[0.075 * s, -0.13 * s], [0.105 * s, -0.02 * s], [0.075 * s, 0.11 * s]], 7, lamp, [x, y - 0.32 * s, z]); k.cyl(0.13 * s, 0.10 * s, 0.07 * s, 7, MAT.rust, [x, y - 0.48 * s, z]);
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2; k.bar([x + Math.cos(a) * 0.12 * s, y - 0.18 * s, z + Math.sin(a) * 0.12 * s], [x + Math.cos(a) * 0.12 * s, y - 0.46 * s, z + Math.sin(a) * 0.12 * s], 0.010 * s, MAT.iron, false, 3, false); }
  return k;
}

function skull(k, p, s = 1, yaw = 0) {
  const c = Math.cos(yaw), n = Math.sin(yaw), at = (x, y, z) => [p[0] + (x * c + z * n) * s, p[1] + y * s, p[2] + (-x * n + z * c) * s];
  k.ball(0.17 * s, MAT.bone, at(0, 0.05, 0), [0, yaw, 0], false, 9, 0.92); k.taper([0.16 * s, 0.14 * s], [0.20 * s, 0.18 * s], 0.18 * s, MAT.bone, at(0, -0.10, 0.10), [0.1, yaw, 0], false, 0.03);
  for (const g of [-1, 1]) { k.ball(0.052 * s, MAT.void, at(g * 0.075, 0.02, 0.150), undefined, false, 6); k.thorn(at(g * 0.14, 0.12, 0), at(g * 0.42, 0.30, -0.05), 0.045 * s, MAT.bone); }
}

/** Hut on stilts; floor at y = 2.9, door towards +z. v 0: gable roof and lit window, v 1: lean-to with a drum tank. */
export function hut(v) {
  const k = new Kit(), R = jit(v + 3), F = 2.9, W = 4.4, D = 3.8, wood = [WOOD.grey, WOOD.dark, WOOD.warm, WOOD.pale];
  for (const x of [-1, 0, 1]) for (const z of [-1, 1]) { const a = [x * W * 0.46 + R(-0.35, 0.35), -2.4, z * D * 0.46 + R(-0.35, 0.35)], b = [x * W * 0.43, F, z * D * 0.43]; k.bar(a, b, 0.13, WOOD.dark, false, 6); }
  k.bar([-W * 0.48, 0.3, D * 0.47], [W * 0.40, F - 0.3, D * 0.45], 0.06, WOOD.grey); k.bar([W * 0.48, 0.2, -D * 0.47], [-W * 0.42, F - 0.4, -D * 0.45], 0.06, WOOD.grey); k.bar([W * 0.47, 0.5, -D * 0.4], [W * 0.45, F - 0.2, D * 0.4], 0.06, WOOD.grey);
  for (const z of [-0.42, 0, 0.42]) k.box(W + 0.5, 0.18, 0.16, WOOD.dark, [0, F - 0.02, z * D]);
  const n = 11; for (let i = 0; i < n; i++) k.box(W / n * 0.93, 0.07, D + 1.5 + R(-0.35, 0.35), wood[i % 4], [(i + 0.5 - n / 2) * W / n, F + 0.11, 0.45], [0, R(-0.02, 0.02), 0], false, 0.012);
  // walls: upright boards of uneven length, gaps you can see lamp light through
  const wall = (x0, z0, x1, z1, hole) => { const L = Math.hypot(x1 - x0, z1 - z0), m = Math.round(L / 0.33), yaw = Math.atan2(x1 - x0, z1 - z0) + PI / 2;
    for (let i = 0; i < m; i++) { const t = (i + 0.5) / m; if (hole && t > hole[0] && t < hole[1]) { if (hole[2]) { k.box(0.30, 0.8, 0.05, wood[i % 4], [x0 + (x1 - x0) * t, F + 0.55, z0 + (z1 - z0) * t], [0, yaw, 0], false, 0.01); k.box(0.30, 0.45, 0.05, wood[(i + 1) % 4], [x0 + (x1 - x0) * t, F + 2.05, z0 + (z1 - z0) * t], [0, yaw, 0], false, 0.01); } continue; }
      const h = 2.15 + R(-0.12, 0.12); k.box(0.29, h, 0.05, wood[Math.floor(R(0, 3.99))], [x0 + (x1 - x0) * t, F + 0.12 + h / 2, z0 + (z1 - z0) * t], [0, yaw, R(-0.035, 0.035)], false, 0.01); } };
  const w = W * 0.46, d = D * 0.44; wall(-w, d, w, d, [0.56, 0.86, false]); wall(-w, -d, w, -d, [0.3, 0.62, true]); wall(-w, -d, -w, d, [0.35, 0.68, true]); wall(w, -d, w, d, [0.35, 0.68, true]);
  k.box(W * 0.84, 1.9, D * 0.78, MAT.void, [0, F + 1.1, -0.05], undefined, false, 0.02);
  for (const [x, z, a] of [[-w + 0.10, 0, PI / 2], [w - 0.10, 0, PI / 2], [-0.35, -d + 0.10, 0]]) k.box(1.25, 0.72, 0.07, WINDOW, [x, F + 1.35, z], [0, a, 0], false, 0.01);
  k.box(0.95, 1.7, 0.06, WOOD.warm, [W * 0.17, F + 1.0, d + 0.32], [0, 0.75, 0], false, 0.015);
  if (v === 0) {
    const tin = [MAT.rust, paint(0x5d6b62, 0.6, 0.9), paint(0x7c4326, 0.7, 0.9)];
    for (const g of [-1, 1]) for (let i = 0; i < 3; i++) k.add(corrugated(1.62, 2.85 + R(-0.15, 0.3), 6, true), tin[(i + (g > 0 ? 1 : 0)) % 3], [g * 1.28, F + 2.86 + R(-0.03, 0.04), (i - 1) * 1.5 + 0.15], [0, R(-0.03, 0.03), -g * 0.52]);
    for (const z of [-1, 1]) k.plate([[-W * 0.47, 0], [W * 0.47, 0], [0, 1.22]], 0.06, WOOD.dark, [0, F + 2.2, z * d], false, 0.01, [0, PI / 2, 0]);
    k.pipe([[1.2, F + 2.6, -0.9], [1.2, F + 4.2, -0.9], [1.35, F + 4.7, -0.9], [1.75, F + 4.85, -0.95]], 0.11, MAT.rust, false, 8, 8); k.mouth([1.80, F + 4.86, -0.95], [1, 0.1, 0], 0.11, MAT.rust);
  } else {
    for (let i = 0; i < 3; i++) k.add(corrugated(1.75, D + 1.5 + R(-0.2, 0.3), 7), [paint(0x49584c, 0.6, 0.95), MAT.rust, paint(0x8a7a55, 0.7, 0.9)][i], [(i - 1) * 1.62, F + 2.62 + R(-0.03, 0.05), 0.15], [0.21, 0, R(-0.04, 0.04)]);
    k.drum(paint(0x2f5a55, 0.6, 0.9), [-1.1, F + 3.25, -0.8], [0, 0, PI / 2], 0.42, 1.25); for (const x of [-1.6, -0.6]) k.box(0.1, 0.5, 0.9, WOOD.dark, [x, F + 2.75, -0.8]);
    k.pipe([[-1.75, F + 3.1, -0.8], [-2.25, F + 3.0, -0.8], [-2.32, F + 1.2, -0.7], [-2.3, F - 0.4, -0.7]], 0.045, MAT.copper, false, 8, 5);
    k.bar([1.7, F + 2.4, -1.5], [1.9, F + 6.0, -1.6], 0.045, MAT.iron); for (let i = 0; i < 3; i++) k.bar([1.45 - i * 0.05, F + 4.4 + i * 0.5, -1.55], [2.25 + i * 0.05, F + 4.4 + i * 0.5, -1.55], 0.018, MAT.iron, false, 4);
  }
  // porch, ladder, lamps, junk
  k.rail([[-W * 0.48, F + 0.14, D * 0.5 + 0.62], [-W * 0.1, F + 0.14, D * 0.5 + 0.66], [W * 0.12, F + 0.14, D * 0.5 + 0.62]], WOOD.grey, { h: 0.95, rad: 0.045 });
  k.ladder([W * 0.32, -0.9, D * 0.5 + 1.75], [W * 0.32, F + 0.7, D * 0.5 + 0.72], WOOD.grey, { w: 0.55, step: 0.36, rad: 0.04 });
  k.bar([-W * 0.5, F + 2.2, D * 0.5 + 0.1], [-W * 0.5 - 0.1, F + 2.3, D * 0.5 + 1.15], 0.035, MAT.iron); lantern(k, [-W * 0.5 - 0.1, F + 2.3, D * 0.5 + 1.1], 1.25); lantern(k, [W * 0.46, F + 2.0, D * 0.44 + 0.35], 1.1);
  k.ring(0.32, 0.12, MAT.rubber, [-W * 0.52, F - 0.55, 0.2], [0, 0, PI / 2], false, 12, 6); skull(k, [0.35, F + 2.35, D * 0.5 + 0.12], 1.2);
  k.chain([W * 0.5, F, -0.8], [W * 0.5, F - 1.6, -0.8], 0, MAT.iron, false, 0.12); k.box(0.5, 0.35, 0.35, WOOD.pale, [W * 0.5, F - 1.75, -0.8], [0, 0.4, 0.1]);
  return k.build({ ground: null, warp: 0.05 });
}
/** Where the lamps of hut() hang, for their halos. */
export const HUT_LAMPS = [[-2.3, 4.85, 3.0], [2.02, 4.55, 2.02]];

/** Rotted car: v 0 saloon, v 1 van. Sits with its sills at y = 0, nose to +z. */
export function wreck(v) {
  const k = new Kit(), P = v ? paint(0x4f6f74, 0.55, 1) : paint(0x8a4a2a, 0.6, 1), Q = v ? paint(0x9a917c, 0.6, 1) : paint(0x6d6a5c, 0.6, 1);
  if (v === 0) {
    k.taper([1.74, 4.3], [1.66, 4.12], 0.52, P, [0, 0.42, 0], undefined, false, 0.08); k.taper([1.60, 1.35], [1.45, 1.20, 0, -0.02], 0.12, Q, [0, 0.73, 1.38], [0.05, 0, 0], false, 0.04); k.taper([1.58, 0.85], [1.45, 0.75], 0.11, P, [0, 0.72, -1.62], [-0.30, 0, 0.03], false, 0.04);
    k.box(1.42, 0.40, 1.9, MAT.void, [0, 0.80, -0.22]); k.taper([1.34, 1.55], [1.20, 1.30], 0.07, P, [0, 1.36, -0.32], [0.02, 0, 0.05], false, 0.03);
    k.bar([0.68, 0.70, 0.75], [0.60, 1.33, 0.28], 0.035, P, true); k.bar([0.70, 0.70, -0.30], [0.62, 1.34, -0.30], 0.04, P, true); k.bar([0.68, 0.70, -1.25], [0.58, 1.33, -0.92], 0.04, P, true);
    k.box(0.05, 0.34, 0.95, Q, [0.88, 0.62, 0.25], [0, 0.42, 0], false, 0.02);
  } else {
    k.taper([1.80, 4.4], [1.76, 4.35], 0.62, P, [0, 0.45, 0], undefined, false, 0.07); k.taper([1.72, 4.05, 0, -0.1], [1.56, 3.35, 0, -0.32], 0.92, Q, [0, 1.20, 0], undefined, false, 0.10);
    k.box(1.50, 0.44, 0.06, MAT.void, [0, 1.28, 1.72], [-0.44, 0, 0]); for (const z of [0.75, -0.35, -1.35]) k.box(1.74, 0.38, 0.72, MAT.void, [0, 1.28, z], undefined, false, 0.02);
    for (const z of [-1.4, 0.2]) k.bar([-0.72, 1.78, z], [0.72, 1.78, z], 0.03, MAT.iron); k.bar([-0.66, 1.80, -1.7], [-0.60, 1.80, 0.6], 0.03, MAT.iron, true); k.ring(0.30, 0.11, MAT.rubber, [0.1, 1.86, -0.6], undefined, false, 12, 6);
  }
  for (const [x, z] of [[0.80, 1.38], [-0.80, -1.32]]) { k.cyl(0.33, 0.33, 0.22, 14, MAT.rubber, [x, 0.22, z], [0, 0, PI / 2]); k.cyl(0.18, 0.18, 0.24, 10, MAT.rust, [x, 0.22, z], [0, 0, PI / 2]); }
  for (const [x, z] of [[-0.80, 1.38], [0.80, -1.32]]) k.cyl(0.17, 0.17, 0.14, 8, MAT.rust, [x, 0.22, z], [0, 0, PI / 2]);
  k.box(1.72, 0.14, 0.12, MAT.steel, [0, 0.30, 2.18], [0, 0, 0.09], false, 0.03); k.box(1.6, 0.13, 0.1, MAT.steel, [0, 0.32, -2.17], [0, 0, -0.05], false, 0.03);
  for (const x of [-0.58, 0.58]) { k.lathe([[0.15, 0], [0.13, 0.05], [0.12, 0.02], [0, 0.01]], 10, MAT.steel, [x, 0.52, 2.12], [PI / 2, 0, 0]); k.cyl(0.10, 0.10, 0.02, 8, x < 0 ? MAT.void : MAT.glass, [x, 0.52, 2.15], [PI / 2, 0, 0]); }
  k.slats(0.62, 0.24, 4, MAT.iron, [0, 0.52, 2.13], [0, 0, 0], { t: 0.03, d: 0.03 });
  return k.build({ ground: null, warp: 0.03 });
}

/** Buckled lattice mast, 57 m, foot at the origin, leaning part of its own accord towards -x at the top. */
export const MAST = { knee: [0, 39, 0], tip: [-4.6, 56.5, 1.2] };
export function mast() {
  const k = new Kit(), red = paint(0xa8321e, 0.6, 0.85), white = paint(0xbfb39c, 0.65, 0.85), A = MAST.knee, B = MAST.tip;
  for (let i = 0; i < 6; i++) k.truss([0, i * 6.5, 0], [0, (i + 1) * 6.5, 0], 1.9 - i * 0.10, i & 1 ? white : red, { bay: 2.1, chord: 0.085, lace: 0.042 });
  const at = (t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
  for (let i = 0; i < 3; i++) k.truss(at(i / 3), at((i + 1) / 3), 1.1 - i * 0.16, i & 1 ? red : white, { bay: 1.8, chord: 0.07, lace: 0.036 });
  k.box(3.4, 1.6, 3.4, { c: 0x8b8374, r: 0.95, m: 0, w: 0.3 }, [0, -0.7, 0], [0, 0.2, 0], false, 0.12);
  for (const [y, s] of [[13, 1.9], [26, 1.6]]) { k.box(s + 1.5, 0.08, s + 1.5, MAT.rust, [0, y, 0]); const q = s / 2 + 0.7; k.rail([[-q, y, -q], [q, y, -q], [q, y, q], [-q, y, q], [-q, y, -q]], MAT.rust, { h: 1, rad: 0.035 }); }
  k.ladder([1.02, 0, 0], [0.85, 38, 0], MAT.iron, { w: 0.4, step: 0.6, side: [0, 0, 1], rad: 0.026 });
  const dish = (p, d, s) => { const a = Math.atan2(d[0], d[2]), e = Math.asin(d[1]); k.lathe([[0.12, 0], [0.55, 0.05], [1.0, 0.22], [1.35, 0.5], [1.38, 0.5], [1.02, 0.17], [0.55, -0.02], [0.12, -0.08]].map(([r, y]) => [r * s, y * s]), 16, paint(0xb8b0a0, 0.6, 0.8), p, [PI / 2 - e, a, 0]); k.bar(p, [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s], 0.04 * s, MAT.iron); };
  dish([1.3, 27.6, 0.4], [0.94, 0.2, 0.28], 1.25); dish([-0.6, 33, -1.1], [-0.55, 0.05, -0.83], 0.95); dish([-0.2, 28.4, 1.4], [-0.35, 0.1, 0.93], 1.0);
  for (const [y, h] of [[36, 3.4], [37.5, 2.6]]) for (const g of [-1, 1]) k.bar([g * 0.7, y, 0], [g * 1.25, y + h, 0.3], 0.035, MAT.iron, false, 4);
  k.bar(B, [B[0] - 1.1, B[1] + 5, B[2] + 0.2], 0.05, MAT.iron, false, 5); for (let i = 0; i < 4; i++) k.bar([B[0] - 1.0 - i * 0.15, B[1] + 1 + i, B[2] - 0.8 + i * 0.1], [B[0] - 0.2 - i * 0.2, B[1] + 1 + i, B[2] + 1.1 - i * 0.1], 0.028, MAT.iron, false, 4);
  for (const p of [[B[0] - 0.1, B[1] + 0.35, B[2]], [0, 39.6, 0], [1.0, 26.6, 1.0]]) k.cyl(0.24, 0.20, 0.5, 8, RED, p);
  return k.build({ ground: null, cell: 0.5 });
}

/** Block that a guy wire is tied to; the shackle is at y = 1. */
export function anchorBlock() {
  const k = new Kit(); k.taper([2.2, 2.2], [1.7, 1.7], 1.5, { c: 0x847b6c, r: 0.95, m: 0, w: 0.3 }, [0, 0.0, 0], [0.05, 0.2, -0.04], false, 0.08);
  k.ring(0.22, 0.05, MAT.rust, [0, 0.95, 0], [PI / 2, 0, 0], false, 10, 5); k.box(1.72, 0.32, 1.72, paint(0xc9a227, 0.7, 0.9), [0, 0.42, 0], [0.05, 0.2, -0.04], false, 0.02); return k.build();
}

/** Telegraph pole, crossarm along x at y = 7.1. */
export const POLE_TIES = [[-1.0, 7.32, 0], [1.0, 7.32, 0], [0, 7.95, 0]];
export function pole() {
  const k = new Kit(); k.lathe([[0.17, -1.2], [0.165, 0.5], [0.12, 7.6], [0.02, 7.72]], 8, WOOD.dark); k.box(2.5, 0.13, 0.11, WOOD.grey, [0, 7.1, 0.12]); k.bar([-0.75, 7.08, 0.12], [0, 6.3, 0.1], 0.03, MAT.iron); k.bar([0.75, 7.08, 0.12], [0, 6.3, 0.1], 0.03, MAT.iron);
  for (const p of POLE_TIES) k.lathe([[0.03, -0.18], [0.055, -0.12], [0.03, -0.08], [0.06, -0.04], [0.035, 0.03]], 7, paint(0x9fb3ab, 0.25, 0.1), [p[0], p[1], p[2] + (p[0] ? 0.12 : 0)]);
  for (let i = 0; i < 3; i++) k.ring(0.17, 0.018, MAT.rust, [0, 1.6 + i * 0.3, 0], undefined, false, 9, 3); return k.build();
}

/** One side of the causeway gate: a dead trunk with chains and lamps. */
export function gatepost(side) {
  const k = new Kit(), R = jit(side + 5);
  k.pipe([[0, -1.2, 0], [side * 0.25, 2.2, 0.1], [side * -0.15, 5.2, -0.1], [side * 0.35, 8.0, 0.05], [side * 0.9, 9.6, 0.2]], 0.44, WOOD.dark, false, 12, 9, { rad2: 0.17 });
  for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2 + 0.3; k.pipe([[0, 1.5, 0], [Math.cos(a) * 0.55, 0.9, Math.sin(a) * 0.55], [Math.cos(a) * 1.05, -0.4, Math.sin(a) * 1.05]], 0.17, WOOD.dark, false, 4, 5, { rad2: 0.10 }); }
  for (const [y, a, l] of [[5.6, 0.4, 1.9], [6.7, 2.4, 1.5], [7.6, 4.2, 1.3]]) k.pipe([[0, y, 0], [Math.cos(a) * l * 0.5, y + 0.5, Math.sin(a) * l * 0.5], [Math.cos(a) * l, y + 0.6 + R(0, 0.6), Math.sin(a) * l]], 0.13, WOOD.dark, false, 4, 5, { rad2: 0.03 });
  for (let i = 0; i < 5; i++) k.ring(0.47 - i * 0.012, 0.035, i & 1 ? MAT.iron : WOOD.pale, [side * 0.14, 3.0 + i * 0.1, 0.02], [0.06, 0, 0.05], false, 12, 4);
  skull(k, [side * 0.0, 3.75, -0.46], 2.0, PI); skull(k, [side * 0.05, 2.35, -0.50], 1.4, PI); k.ring(0.42, 0.15, MAT.rubber, [side * 0.3, 1.45, 0], [0.1, 0, 0.08], false, 14, 6);
  return k.build({ ground: null });
}

/** The log that joins the gate posts, 26 m along x, hung with lanterns. */
export const GATE_LAMPS = [[-8.2, -0.75, 0], [-3.4, -1.15, 0], [2.6, -0.85, 0], [7.6, -1.2, 0]];
export function gatebeam() {
  const k = new Kit(); k.pipe([[-13.6, 0.35, 0], [-6, -0.18, 0.1], [0, -0.34, 0], [6, -0.2, -0.1], [13.6, 0.25, 0]], 0.24, WOOD.grey, false, 14, 7, { cap: true });
  for (const [x, y, z] of GATE_LAMPS) { k.bar([x, -0.2, z], [x, y, z], 0.014, MAT.iron, false, 3, false); lantern(k, [x, y, z], 1.5); }
  k.chain([-11.5, 0, 0], [-6.3, -0.2, 0], 0.9, MAT.iron, false, 0.16); k.chain([5.4, -0.2, 0], [11.2, 0, 0], 1.0, MAT.iron, false, 0.16); k.chain([-2.6, -0.4, 0], [2.0, -0.4, 0], 0.7, MAT.iron, false, 0.16);
  skull(k, [-0.3, -0.62, -0.10], 2.6, PI); for (const x of [-5.4, 4.4, 9.4]) { k.bar([x, -0.2, 0], [x, -0.9, 0], 0.012, MAT.iron, false, 3, false); k.box(0.10, 0.62, 0.10, MAT.bone, [x, -1.15, 0], [0, 0, 0.1], false, 0.03); }
  return k.build({ ground: null });
}

/** Stake at the road edge with an oil lamp or a reflector on top, 1.5 m. */
export function stake(lamp) {
  const k = new Kit(); k.pipe([[0, -0.6, 0], [0.03, 0.4, 0.02], [-0.03, 1.0, 0], [0.02, 1.45, 0.03]], 0.075, WOOD.grey, false, 5, 6, { rad2: 0.055, cap: true }); for (let i = 0; i < 2; i++) k.ring(0.085, 0.02, WOOD.pale, [-0.01, 0.98 + i * 0.06, 0], [0.1, 0, 0.1], false, 7, 3);
  if (lamp) { k.bar([0, 1.4, 0], [0, 1.52, -0.22], 0.018, MAT.iron, false, 4); lantern(k, [0, 1.52, -0.2], 0.95); } else { k.box(0.24, 0.30, 0.03, paint(0xc26a1c, 0.6, 0.7), [0, 1.22, -0.085], [0, 0, 0.12], false, 0.01); k.cyl(0.07, 0.07, 0.03, 8, AMBER, [0, 1.22, -0.11], [PI / 2, 0, 0]); }
  return k.build({ ground: null });
}

/** Drum of something nobody should have buried here, standing on its middle. */
export function toxicDrum() {
  const k = new Kit(), Y = paint(0xb8891c, 0.55, 0.95); k.drum(Y, [0, 0.42, 0], [0, 0, 0], 0.31, 0.92, false, 12);
  k.cyl(0.318, 0.318, 0.15, 12, paint(0x14120f, 0.7, 0.8), [0, 0.42, 0]); for (const a of [0, 2.1, 4.2]) k.box(0.02, 0.20, 0.20, paint(0x14120f, 0.7, 0.7), [Math.cos(a) * 0.31, 0.72, Math.sin(a) * 0.31], [PI / 4, -a, 0], false, 0.005);
  return k.build();
}

/** Split board of a corduroy road, `w` metres across the road (x): two or three staves off the same log. A broken one ends in splinters of uneven length. */
export function board(w, broken) {
  const k = new Kit(), h = 0.10, wood = broken ? WOOD.grey : WOOD.pale;
  for (const [z, l, from, to, up] of broken ? [[-0.115, 0.10, -0.50, 0.13, -0.012], [-0.005, 0.11, -0.47, 0.37, 0.004], [0.110, 0.11, -0.50, 0.25, -0.006]] : [[-0.085, 0.165, -0.50, 0.485, 0], [0.088, 0.170, -0.478, 0.50, -0.008]])
    k.box(w * (to - from), h, l, wood, [w * (from + to) / 2, up, z], [0, broken ? z * 0.09 : 0, 0], false, 0.018);
  return k.build({ ao: false });
}
