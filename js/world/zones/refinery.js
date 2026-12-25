// What the refinery looks like. Positions come from LAYOUT in sim/zones/refinery.js, so nothing here can drift away from its collider.
// Almost everything is one of three merged materials: painted steel (kit), chrome eaten by rust (makeCladding) and concrete.
// Each set piece is welded in its own frame with y = 0 at the ground, because dirt and baked shade are measured from there.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, MAT, paint, skin } from '../../cars/kit.js';
import { kitMaterial } from '../../cars/material.js';
import { LAYER } from '../../render/shared.js';
import { DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, patch, toOverlay } from '../../render/dust.js';
import { tex } from '../../render/noise.js';
import { LAYOUT } from '../../sim/zones/refinery.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), TAU = Math.PI * 2;
const P = {                                            // one palette for the whole plant
  cream: paint('#bfae85', .66, .14), white: paint('#cfc8b6', .62, .12), oxide: paint('#7a3118', .78, .13), teal: paint('#3a625f', .62, .3), grey: paint('#666b69', .62, .3),
  yellow: paint('#d39213', .5, .4), red: paint('#a02010', .5, .32), black: paint('#1d1a18', .62, .4), rust: MAT.rust, iron: MAT.iron, steel: MAT.steel,
  thin: paint('#7a3118', .8, .02), rail: paint('#c98c14', .6, .02),                      // bars a few pixels wide: chips on them would only sparkle
  wood: { ...MAT.wood, c: 0x4a3626 }, soot: { c: 0x120f0d, r: .95, m: 0, w: .2 }, deck: { c: 0x3b332c, r: .85, m: .2, w: .6 }, lamp: { c: 0xffb45a, r: .2, m: 0, w: 0, k: 1 }, ember: { c: 0xff5a10, r: .9, m: 0, w: 0, k: 1 }, pane: { c: 0xffc27a, r: .3, m: 0, w: 0, k: 1 }, concrete: { c: 0xffffff, r: .9, m: 0, w: 0 },
};
const mirror = (c = 0xffffff) => ({ c, r: .2, m: 1, w: 0 });     // parts of the cladding mesh: colour only tints the chrome

// ---------------------------------------------------------------- welding helpers on top of the kit
const quat = new THREE.Quaternion(), eul = new THREE.Euler();
/** Euler angles that turn local +y into direction d. */
const along = (d) => { eul.setFromQuaternion(quat.setFromUnitVectors(UP, V(...d).normalize())); return [eul.x, eul.y, eul.z]; };
/** Pipe through corner points with short, tight elbows (kit.pipe bends like a hose). */
function tube(k, pts, r, mat, { seg = r > .34 ? 12 : r > .16 ? 8 : 6, bend = Math.max(r * 2, .3), caps = [false, false] } = {}) {
  const Q = pts.map((p) => V(...p)), line = [Q[0]], u = V(0, 0, 0), w = V(0, 0, 0);
  for (let i = 1; i < Q.length - 1; i++) {
    u.subVectors(Q[i - 1], Q[i]); w.subVectors(Q[i + 1], Q[i]); const d = Math.min(bend, u.length() * .48, w.length() * .48); u.normalize(); w.normalize();
    const a = Q[i].clone().addScaledVector(u, d), b = Q[i].clone().addScaledVector(w, d);
    for (const t of [0, .35, .65, 1]) line.push(a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(Q[i], 2 * t * (1 - t)).addScaledVector(b, t * t));
  }
  line.push(Q[Q.length - 1]);
  const rings = [], t = V(0, 0, 0), prev = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0);
  line.forEach((p, i) => {
    t.subVectors(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]).normalize();
    if (!i) a.crossVectors(t, Math.abs(t.y) > .9 ? V(1, 0, 0) : UP).normalize(); else a.applyQuaternion(quat.setFromUnitVectors(prev, t)).normalize();
    prev.copy(t); b.crossVectors(t, a);
    rings.push(Array.from({ length: seg }, (_, j) => { const c = Math.cos(j / seg * TAU) * r, s = Math.sin(j / seg * TAU) * r; return [p.x + a.x * c + b.x * s, p.y + a.y * c + b.y * s, p.z + a.z * c + b.z * s]; }));
  });
  k.add(skin(rings, { caps, crease: 1.3 }), mat);
}
const flange = (k, p, d, r, mat = P.iron) => k.cyl(r * 1.5, r * 1.5, Math.max(.1, r * .4), r > .3 ? 12 : 8, mat, p, along(d));
/** Rolled beam from a to b, w wide and h high. */
function beam(k, a, b, w, h, mat) {
  const A = V(...a), B = V(...b), t = B.clone().sub(A).normalize(), s = V(0, 0, 0).crossVectors(t, Math.abs(t.y) > .9 ? V(0, 0, 1) : UP).normalize().multiplyScalar(w / 2), n = V(0, 0, 0).crossVectors(s, t).normalize().multiplyScalar(h / 2), c = [];
  for (let i = 0; i < 8; i++) c.push((i & 4 ? B : A).clone().addScaledVector(s, i & 1 ? 1 : -1).addScaledVector(n, i & 2 ? 1 : -1).toArray());
  k.chunk(c, mat);
}
/** Curved walkway round a vessel, with a hand rail. Angles in radians, 0 = +x, towards +z. */
function walk(k, x, y, z, r0, r1, a0, a1, { rail = true, mat = P.deck, railMat = P.rail } = {}) {
  const n = Math.max(3, Math.round((a1 - a0) * r1 / 1.3)), at = (r, a, h) => [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r], A = Array.from({ length: n + 1 }, (_, i) => a0 + (a1 - a0) * i / n);
  k.add(skin(A.map((a) => [at(r0, a, 0), at(r1, a, 0), at(r1, a, .14), at(r0, a, .14)]), { crease: .5 }), mat);
  if (rail) A.forEach((a, i) => { const p = at(r1 - .06, a, 0); k.bar(p, [p[0], p[1] + 1.05, p[2]], .035, railMat, false, 4, false); if (i) for (const h of [.55, 1.05]) k.bar(at(r1 - .06, A[i - 1], h), at(r1 - .06, a, h), .032, railMat, false, 4, false); });
}
/** Hand wheel on a stem: d = where the stem points. */
function valve(k, p, d, R = .34, mat = P.red) {
  const e = along(d), o = V(...d).normalize(), q = new THREE.Quaternion().setFromUnitVectors(UP, o), c = V(...p).addScaledVector(o, R * 1.7).toArray();
  k.bar(p, c, R * .1, P.steel, false, 5); k.ring(R, R * .13, mat, c, e, false, 14, 5); k.cyl(R * .24, R * .2, R * .3, 6, mat, c, e);
  for (let i = 0; i < 3; i++) { const s = V(Math.cos(i * TAU / 6) * R, 0, Math.sin(i * TAU / 6) * R).applyQuaternion(q); k.bar([c[0] - s.x, c[1] - s.y, c[2] - s.z], [c[0] + s.x, c[1] + s.y, c[2] + s.z], R * .08, mat, false, 4, false); }
}
const frame = (x, y, z, yaw = 0, s = 1) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), V(s, s, s));
/** Bakes the kit's occlusion into the vertex colour and drops what only the kit shader needs. */
function plain(g) {
  const c = g.attributes.color, a = g.attributes.aSurf; for (let i = 0; i < c.count; i++) { const o = .3 + .7 * a.getW(i); c.setXYZ(i, c.getX(i) * o, c.getY(i) * o, c.getZ(i) * o); }
  for (const n of ['aEdge', 'aKind', 'aSurf']) g.deleteAttribute(n); return g;
}

// ---------------------------------------------------------------- set pieces
/** Storage tank: lapped plate courses, wind girder, cone roof, spiral stair. shell = colours of the courses from the bottom. */
function tank(k, x, z, R, H, shell, stairAt, floor = 0) {
  const n = Math.round(H / 2.3), M = 40, ring = (r, y) => Array.from({ length: M }, (_, j) => [x + Math.cos(j / M * TAU) * r, y, z + Math.sin(j / M * TAU) * r]);
  for (let i = 0; i < n; i++) { const r = R - i * .035, seams = [0, 5, 10, 15, 20, 25, 30, 35, 40].map((j) => Math.min(M, Math.max(0, j + (i & 1 ? 2 : 0)))); if (seams[0]) seams.unshift(0); k.add(skin([ring(r, floor + H * i / n), ring(r, floor + H * (i + 1) / n + .05)], { caps: [false, i === n - 1], seamI: [0, 1], seamJ: seams }), shell[i % shell.length]); }
  const top = floor + H;
  k.add(skin([ring(R + .02, top - .02), ring(R * .5, top + R * .07), ring(.4, top + R * .13)], { caps: [false, true], seamI: [0, 1, 2], seamJ: [0, 8, 16, 24, 32, 40] }), P.grey);
  walk(k, x, top - .35, z, R - .1, R + .75, 0, TAU, { rail: false, mat: P.iron });
  walk(k, x, top + .05, z, R - 1.1, R + .2, stairAt - .9, stairAt + .5);
  const steps = Math.round(H / .42), turn = H / R * 1.15, a = (i) => stairAt - turn + turn * i / steps, pt = (i, r, h) => [x + Math.cos(a(i)) * r, floor + H * i / steps + h, z + Math.sin(a(i)) * r];
  for (let i = 0; i < steps; i++) beam(k, pt(i + .5, R, 0), pt(i + .5, R + 1, 0), .5, .07, P.deck);
  for (let i = 0; i < steps; i += 3) { const j = Math.min(steps, i + 3); k.bar(pt(i, R + 1, 0), pt(i, R + 1, 1.05), .035, P.rail, false, 4, false); for (const h of [0, .55, 1.05]) k.bar(pt(i, R + 1, h), pt(j, R + 1, h), h ? .032 : .09, h ? P.rail : P.iron, false, 4, false); }
  k.cyl(.45, .45, .5, 12, P.iron, [x + Math.cos(stairAt + 1.4) * (R + .1), floor + 1.1, z + Math.sin(stairAt + 1.4) * (R + .1)], along([Math.cos(stairAt + 1.4), 0, Math.sin(stairAt + 1.4)]));
}

/** Everything on the process pad, in the pad's own frame. Shells go to the chrome kit c, the rest to the painted kit k. */
function processUnit(k, c, glow) {
  const L = LAYOUT, pad = L.pads[0], col = L.columns.map((t) => ({ ...t, x: t.x - pad.x, z: t.z - pad.z }));
  const tint = [0xffffff, 0xf0e6d2, 0xd8dcdc, 0xe8c9a0];
  col.forEach((t, i) => {
    const { R, H } = t, prof = [[R * 1.25, 0], [R * 1.25, .5], [R * 1.02, .9]], jackets = Math.round(H / 2.6), neck = i === 0 ? .62 : 2, r = (y) => (y > H * neck ? R * .74 : R);
    k.lathe(prof, 20, P.rust, [t.x, 0, t.z]);
    const s = [[R, .8]]; for (let j = 1; j <= jackets; j++) { const y = .8 + (H - 2.4) * j / jackets, q = r(y), q0 = r(y - .02); s.push([q0 * 1, y - .16], [q0 * 1.035, y - .13], [q0 * 1.035, y - .03], [q, y]); }   // clamped insulation jackets
    const e = s[s.length - 1]; for (let j = 1; j <= 4; j++) s.push([e[0] * Math.cos(j / 4 * Math.PI / 2), e[1] + e[0] * .6 * Math.sin(j / 4 * Math.PI / 2)]);
    c.lathe(s, 26, mirror(tint[i]), [t.x, 0, t.z], undefined, false, { crease: .5 });
    const n = Math.floor(H / 7.5), face = [-.5, .9, -.2, .4][i];                                  // walkways face the road and spiral upwards
    for (let j = 1; j <= n; j++) {
      const y = 1 + (H - 3) * j / n, q = r(y) * 1.03, a = face + j * .8; walk(k, t.x, y, t.z, q, q + 1.35, a - 1.5, a + 1.5);
      const y0 = 1 + (H - 3) * (j - 1) / n, b = a - .5, lx = t.x + Math.cos(b) * (q + .35), lz = t.z + Math.sin(b) * (q + .35);
      k.ladder([lx, y0, lz], [lx, y + 1, lz], P.rail, { side: [-Math.sin(b), 0, Math.cos(b)], step: .55, w: .5, rad: .035 });
      glow.push([t.x + Math.cos(a) * (q + 1.3), y + 1.3, t.z + Math.sin(a) * (q + 1.3), .2, 'amber']);
    }
    glow.push([t.x, H + .6, t.z, .55, 'red']);
    // overhead line: out of the crown, down the back, into the frame
    const a = Math.PI * .9 + i * .3, q = R + .7, dx = Math.cos(a) * q, dz = Math.sin(a) * q; c.pipe && tube(c, [[t.x, H - 1.2, t.z], [t.x, H + 1.1, t.z], [t.x + dx, H + 1.1, t.z + dz], [t.x + dx, 6 + i, t.z + dz], [-9, 6 + i, t.z + dz]], .42 - i * .05, mirror(0xe9d9c0));
  });
  // Steel frame, open floors, coolers on top
  const X = [-19, -14, -9], Z = [-14, -7, 0, 7, 14], F = [5, 10, 15];
  for (const x of X) for (const z of Z) { const h = z === -14 || z === 14 ? 10 : 15; k.box(.42, h, .42, P.oxide, [x, h / 2, z], undefined, false, .02); }
  for (const y of F) { const zz = y === 15 ? Z.slice(1, 4) : Z; for (const x of X) beam(k, [x, y, zz[0]], [x, y, zz[zz.length - 1]], .34, .5, P.oxide); for (const z of zz) beam(k, [X[0], y, z], [X[2], y, z], .34, .5, P.oxide);
    k.box(10, .12, zz[zz.length - 1] - zz[0], P.deck, [-14, y + .3, (zz[0] + zz[zz.length - 1]) / 2]);
    k.rail(zz.map((z) => [-8.8, y + .35, z]), P.rail, { h: 1.05, rad: .04 }); k.rail([[-19, y + .35, zz[0] - .1], [-14, y + .35, zz[0] - .1], [-8.8, y + .35, zz[0] - .1]], P.rail, { h: 1.05, rad: .04 }); }
  for (const [z0, z1] of [[-14, -7], [7, 14]]) for (const y of [0, 5]) { k.bar([-9, y + .3, z0], [-9, y + 4.8, z1], .09, P.oxide, false, 5, false); k.bar([-9, y + .3, z1], [-9, y + 4.8, z0], .09, P.oxide, false, 5, false); }
  for (let i = 0; i < 4; i++) { const z = -5 + i * 3.5; k.box(7, 1.5, 3, i & 1 ? P.grey : P.cream, [-14, 17.4, z]); k.cyl(1.25, 1.35, .7, 14, P.iron, [-15.7, 18.5, z]); k.cyl(1.25, 1.35, .7, 14, P.iron, [-12.3, 18.5, z]); for (const x of [-17, -11]) k.box(.2, 1.2, .2, P.iron, [x, 16.1, z]); }
  k.box(4.6, 3.2, 5, P.teal, [-13, 11.95, 9.6]); k.box(5.2, .25, 5.6, P.rust, [-13, 13.7, 9.6], [0, 0, .06]);                    // control cabin, always somebody in
  for (const z of [8.3, 10.9]) k.box(.08, 1, 1.7, P.pane, [-10.68, 12.3, z]);
  for (let i = 0; i < 3; i++) c.tank(1.1, 4.2, mirror([0xffffff, 0xd9b98a, 0xe6e2d8][i]), [-11.6, 2.6, -10 + i * 3.4], undefined, 16);
  for (const [y, z] of [[7.2, -10], [7.2, 3.4]]) { c.tank(1.2, 7, mirror(0xe0d6c4), [-14, y, z], [0, 0, Math.PI / 2], 16); for (const x of [-16, -12]) k.box(.4, 1.4, 2, P.iron, [x, 5.9, z]); }
  // The two long drums on saddles
  L.drums.forEach((d, i) => {
    const x = d.x - pad.x, z = d.z - pad.z, y = d.R + 1.3, dir = [Math.sin(d.yaw), 0, Math.cos(d.yaw)]; c.tank(d.R, d.L, mirror(i ? 0xd6cbb8 : 0xffffff), [x, y, z], along(dir), 22, false, .5);
    for (const t of [-.3, .3]) k.box(i ? .7 : d.R * 1.9, y, i ? d.R * 1.9 : .7, P.oxide, [x + dir[0] * d.L * t, y / 2 - .2, z + dir[2] * d.L * t]);
    walk(k, x, y + d.R, z, .2, 1.2, 0, TAU, {}); valve(k, [x + dir[2] * d.R, y, z + dir[0] * d.R], [dir[2], .3, dir[0]], .5);
  });
  // Low pipes, pumps and valves along the alley
  for (let i = 0; i < 5; i++) { const z = -24 + i * 10.5, x = 18.6; k.box(1.5, .5, 2.4, P.black, [x, .25, z]); k.cyl(.55, .55, 1.4, 12, i & 1 ? P.teal : P.red, [x, 1.05, z - .2], [Math.PI / 2, 0, 0]); k.cyl(.75, .75, .4, 12, P.iron, [x, 1.05, z + .85], [Math.PI / 2, 0, 0]); tube(k, [[x, 1.05, z + .9], [x, 2.6, z + .9], [x - 2, 2.6, z + .9]], .16, P.rust); valve(k, [x - .8, 2.6, z + .9], [0, 1, 0], .36); }
  [[.32, 2.6, P.rust], [.2, 3.3, P.yellow], [.26, 3.9, P.teal]].forEach(([r, y, m], i) => tube(k, [[16.6 - i * .6, y, -27], [16.6 - i * .6, y, 26]], r, m));
  for (let z = -26; z <= 26; z += 6.5) { k.box(.2, 4.2, .2, P.iron, [17.4, 2.1, z], undefined, false, .01); k.box(2.6, .2, .2, P.iron, [16.3, 2.2, z], undefined, false, .01); k.box(2.6, .2, .2, P.iron, [16.3, 3.55, z], undefined, false, .01); }
}

function furnace(k) {
  const { w, d, h } = LAYOUT.furnace;
  for (const x of [-1, 0, 1]) for (const z of [-1, 1]) k.box(.7, 2.2, .7, P.black, [x * (w / 2 - .4), 1.1, z * (d / 2 - .4)]);
  k.box(w, h - 4, d, P.oxide, [0, 2 + (h - 4) / 2, 0]); k.taper([w, d], [w * .45, d * .5], 2.6, P.rust, [0, h - .7, 0]);
  for (let i = 0; i <= 6; i++) for (const z of [-1, 1]) k.box(.24, h - 4, .3, P.iron, [(i / 6 - .5) * (w - .2), 2 + (h - 4) / 2, z * (d / 2 + .1)], undefined, false, .02);
  for (const y of [3.4, 6, 8.6]) for (const z of [-1, 1]) k.box(w + .3, .3, .34, P.iron, [0, y, z * (d / 2 + .12)], undefined, false, .02);
  k.cyl(1.25, 1.05, 16, 18, P.rust, [0, h + 8, 0]); for (let i = 0; i < 4; i++) k.cyl(1.3 - i * .05, 1.3 - i * .05, .3, 18, P.iron, [0, h + 2.5 + i * 4, 0]); k.lathe([[1.05, 0], [1.35, .5], [1.35, 1.1], [1.05, 1.2]], 18, P.soot, [0, h + 15.6, 0]);
  k.cyl(.6, .55, 12, 12, P.black, [w / 2 + 1.1, 9, -1]); tube(k, [[w / 2 - .2, 6, -1], [w / 2 + 1.1, 6, -1], [w / 2 + 1.1, 9, -1]], .55, P.black);
  walk(k, 0, h + 9, 0, 1.2, 2.4, 0, TAU);
  // mouths: a row of burner slots and one door left open
  for (const x of [-3, -1, 1, 3]) { k.box(1.3, .9, .3, P.soot, [x, 4.7, d / 2 + .02], undefined, false, .02); k.box(.95, .42, .08, P.ember, [x, 4.7, d / 2 + .16]); }
  k.box(2.6, 2.4, .5, P.black, [0, 1.6, d / 2 + .1]); k.box(1.9, 1.7, .1, P.ember, [0, 1.7, d / 2 + .32]); k.box(.16, 2.3, 2.1, P.iron, [1.7, 1.7, d / 2 + 1.1], [0, .5, 0]);
  for (const x of [-3.6, 3.6]) valve(k, [x, 1.5, d / 2 - .3], [0, 0, 1], .4);
}

/** 70 m flare stack in its derrick. Scaled per instance. */
function flareStack(k) {
  k.lathe([[2.2, -1.5], [2.2, .8], [1.3, 1.4], [1.05, 6]], 14, P.rust);
  for (let i = 0; i < 12; i++) { const y = 6 + i * 4.7, hot = i > 5; k.cyl(1.05 - i * .018, 1.03 - i * .018, 4.7, 14, hot ? (i & 1 ? P.white : P.red) : i & 1 ? P.rust : P.oxide, [0, y + 2.35, 0], undefined, false, .03); }
  const ys = [0, 7.5, 15, 22, 29, 35.5, 42, 48, 54, 59.5], R = (y) => 5.2 - 3.6 * y / 59.5, leg = (q, y) => [Math.cos(q * TAU / 3 + .5) * R(y), y, Math.sin(q * TAU / 3 + .5) * R(y)];
  for (let q = 0; q < 3; q++) { k.box(1.6, 1.2, 1.6, P.black, [leg(q, 0)[0], .2, leg(q, 0)[2]]); for (let i = 1; i < ys.length; i++) { const a = ys[i - 1], b = ys[i], m = P.thin; k.bar(leg(q, a), leg(q, b), .24, m, false, 5, false); k.bar(leg(q, b), leg(q + 1, b), .13, m, false, 4, false); k.bar(leg(i & 1 ? q : q + 1, a), leg(i & 1 ? q + 1 : q, b), .11, m, false, 4, false); } }
  for (const y of [29, 59.5]) walk(k, 0, y, 0, 1, R(y) + 1.1, 0, TAU);
  k.ladder([1.5, 1, 0], [1.5, 59, 0], P.rail, { side: [0, 0, 1], step: .9, w: .6, rad: .05 });
  k.lathe([[.8, 62], [.95, 63], [1.5, 65.5], [1.7, 67.6], [1.45, 68], [1.2, 67.4], [1, 66]], 16, { ...MAT.chrome, heat: .75 }); k.ring(1.9, .12, P.iron, [0, 66.4, 0], undefined, false, 14, 5);
  for (let i = 0; i < 3; i++) { const a = i * TAU / 3; k.bar([Math.cos(a) * 1.2, 59.6, Math.sin(a) * 1.2], [Math.cos(a) * 1.95, 68.6, Math.sin(a) * 1.95], .09, P.iron, false, 5); }
}

/** Pipe bridge across the road. +x = the driver's left, z = 0 on the crossing, y = 0 at the road. pipes: { r, y, z, m, L, R } with ground heights gL / gR at the ends. */
function pipeBridge(k, c, b, gl, gr, pipes, sign) {
  const xl = -b.l, xr = -b.r, h = b.h;
  for (const [x, g] of [[xl, gl], [xr, gr]]) {
    if (g === null) continue;                                                                      // this end rests on the long rack
    for (const z of [-1.5, 1.5]) { k.box(.5, h - g + 1.2, .5, P.oxide, [x, (h + g) / 2 + .2, z], undefined, false, .025); k.box(1.1, .5, 1.1, P.black, [x, g + .1, z]); for (let i = 0; i < 3; i++) k.box(.54, .42, .54, i & 1 ? P.black : P.yellow, [x, g + .9 + i * .44, z], undefined, false, .01); }
    k.bar([x, g + 1, -1.5], [x, h - .2, 1.5], .1, P.thin, false, 5, false); k.bar([x, g + 1, 1.5], [x, h - .2, -1.5], .1, P.thin, false, 5, false);
  }
  for (const z of [-1.5, 1.5]) { beam(k, [xl + 1, h, z], [xr - 1, h, z], .4, .55, P.oxide); beam(k, [xl + .6, h + 1.7, z], [xr - .6, h + 1.7, z], .24, .3, P.oxide); }
  const n = Math.round((xl - xr) / 3); for (let i = 0; i <= n; i++) { const x = xr + (xl - xr) * i / n; beam(k, [x, h + .1, -1.6], [x, h + .1, 1.6], .3, .3, P.rust); for (const z of [-1.5, 1.5]) { k.bar([x, h, z], [x, h + 1.7, z], .07, P.thin, false, 4, false); if (i) k.bar([x - (xl - xr) / n, i & 1 ? h + .2 : h + 1.6, z], [x, i & 1 ? h + 1.6 : h + .2, z], .06, P.thin, false, 4, false); } }
  for (const p of pipes) { const kit = p.chrome ? c : k, m = p.chrome ? mirror(p.chrome) : p.m, y = h + .3 + p.r + (p.up || 0); tube(kit, [...(p.L || [[xl + 2.4 + p.r, gl - 1, p.z], [xl + 2.4 + p.r, y, p.z]]), ...(p.R || [[xr - 2.4 - p.r, y, p.z], [xr - 2.4 - p.r, gr - 1, p.z]])].map((q) => [q[0], q[1] ?? y, q[2]]), p.r, m); for (const x of [xr + 3, xl - 4]) flange(k, [x, y, p.z], [1, 0, 0], p.r); }
  if (sign) { k.box(sign.w, 1.7, .12, sign.m || P.black, [sign.x || 0, h - .55, -1.86]); for (const s of [-1, 1]) k.box(.14, 2, .16, P.iron, [(sign.x || 0) + s * sign.w * .42, h - .4, -1.8]); }
}

/** The Flare Gate: two armoured towers, a lattice beam over road and pump lane, fire on top. Same frame as a bridge. */
function flareGate(k, c, gl, gr) {
  const g = LAYOUT.gate, xl = -g.l, xr = -g.r, h = g.h;
  for (const [x, y] of [[xl, gl], [xr, gr]]) {
    for (const a of [-1.3, 1.3]) for (const b of [-1.3, 1.3]) k.box(.4, h - y + 5, .4, P.oxide, [x + a, (h + y + 5) / 2, b], undefined, false, .02);
    for (let q = y + 4; q < h + 4; q += 2.6) for (const s of [-1.3, 1.3]) { k.bar([x - 1.3, q, s], [x + 1.3, q + 2.4, s], .09, P.thin, false, 4, false); k.bar([x + s, q, 1.3], [x + s, q + 2.4, -1.3], .09, P.thin, false, 4, false); beam(k, [x - 1.3, q, s], [x + 1.3, q, s], .16, .2, P.iron); }
    // plates welded round the foot, hazard stripes facing the traffic
    k.taper([3.9, 3.9], [3.1, 3.1], 3.6, P.black, [x, y + 1.6, 0]); for (let i = 0; i < 4; i++) k.hex([[-1.9, 0], [-1.35, 0], [-.4, 3], [.15, 3]].flatMap((_, j) => { const sx = j & 1 ? .5 : 0, sy = j & 2 ? 1 : 0, bx = x - 1.7 + i * .84 + sx * .9 + sy * .5, by = y + .3 + sy * 2.7, bz = -1.97 + sy * .26; return [[bx, by, bz - .03]]; }).concat([0, 1, 2, 3].map((j) => { const sx = j & 1 ? .5 : 0, sy = j & 2 ? 1 : 0; return [x - 1.7 + i * .84 + sx * .9 + sy * .5, y + .3 + sy * 2.7, -1.85 + sy * .26]; })), P.yellow);
    k.box(3.6, .2, 3.6, P.deck, [x, h + 4.9, 0]); k.rail([[x - 1.7, h + 5, -1.7], [x + 1.7, h + 5, -1.7], [x + 1.7, h + 5, 1.7], [x - 1.7, h + 5, 1.7], [x - 1.7, h + 5, -1.7]], P.rail, { h: 1, rad: .045 });
    k.lathe([[.3, 0], [.4, .7], [1.1, 1.4], [1.25, 2], [1.05, 2], [.8, 1.5], [0, 1.4]], 12, { ...P.iron, heat: .5 }, [x, h + 5, 0]);
    k.box(1.1, 3.4, .1, P.rust, [x, h + 1.4, -1.55], [.05, 0, 0]);
  }
  k.truss([xl, h + 1.2, 0], [xr, h + 1.2, 0], 2.4, P.thin, { bay: 2.9, chord: .16, lace: .08 });
  [[.42, -.6, 0xffffff], [.3, .3, 0xe0b070], [.36, 1.1, 0xf4efe4]].forEach(([r, z, m]) => tube(c, [[xl + 3, gl - 1, z], [xl + 3, h + 2.7 + r, z], [xr - 2.6, h + 2.7 + r, z], [xr - 2.6, gr - 1, z]], r, mirror(m)));
  // sign wall over the road: mismatched plates on two rails
  [[-6.8, 4.4, P.black], [-2.4, 4.4, P.soot], [2, 4.4, P.black], [6.4, 4.4, P.black]].forEach(([x, w, m], i) => k.box(w, 2.9 + (i & 1) * .2, .14, m, [x, h + .7 + (i & 1) * .06, -1.5 - (i & 1) * .03], [0, 0, (i - 1.5) * .006]));
  k.box(7.6, 2.3, .14, P.yellow, [xl - 9.2, h + .4, -1.5]);
  for (const x of [-8, -3, 3, 8, xl - 11, xl - 7.4]) { k.bar([x, h + 2.4, -1.4], [x, h + 2.9, -2.6], .05, P.iron, false, 5, false); k.cyl(.3, .16, .3, 10, P.iron, [x, h + 2.85, -2.6], [.5, 0, 0]); k.cyl(.24, .24, .05, 10, P.lamp, [x, h + 2.7, -2.68], [.5, 0, 0]); }
  for (const x of [xr + 4, -5, 5, xl - 14, xl - 5]) k.chain([x, h - .1, .9], [x + 3.4, h - .1, .9], 1.1, P.iron, false, .22);
}

function rackFrame(k, half) {
  for (const x of [-half, half]) { k.box(.36, 9.6, .36, P.oxide, [x, 4.6, 0], undefined, false, .02); k.box(.8, .5, .8, P.black, [x, .1, 0]); for (let i = 0; i < 3; i++) k.box(.4, .4, .4, i & 1 ? P.black : P.yellow, [x, .8 + i * .42, 0], undefined, false, .01); }
  for (const y of [4.3, 6.6, 9]) beam(k, [-half - .8, y, 0], [half + .8, y, 0], .3, .36, P.oxide);
  k.bar([-half, 4.4, 0], [half, 6.5, 0], .07, P.thin, false, 5, false); k.bar([half, 6.8, 0], [-half, 8.9, 0], .07, P.thin, false, 5, false);
}

/** Rail tanker somebody dragged off its line. Long axis = z. */
function tankCar(k, c, body) {
  (body ? k : c).tank(1.75, 11.5, body || mirror(0xf2ead8), [0, 2.95, 0], [Math.PI / 2, 0, 0], 20, false, .4);
  k.box(1.5, .4, 12.4, P.black, [0, 1.05, 0]); for (const z of [-3.6, 0, 3.6]) k.ring(1.78, .07, P.iron, [0, 2.95, z], [Math.PI / 2, 0, 0], false, 20, 4);
  for (const z of [-4.3, 4.3]) { k.box(1.9, .5, 2.6, P.iron, [0, .72, z]); for (const d of [-.85, .85]) { k.bar([-.95, .46, z + d], [.95, .46, z + d], .08, P.steel, false, 6); for (const x of [-.8, .8]) k.cyl(.46, .46, .14, 14, P.rust, [x, .46, z + d], [0, 0, Math.PI / 2]); } k.box(.5, 1.7, 1, P.black, [0, 1.6, z]); }
  k.cyl(.6, .55, .55, 12, P.iron, [0, 4.85, 0]); walk(k, 0, 4.72, 0, .7, 1.5, 0, TAU); k.ladder([1.72, .9, .6], [1.72, 4.7, .6], P.rail, { side: [0, 0, 1], step: .5, w: .5, rad: .035 }); valve(k, [0, 1.3, 2.4], [1, 0, 0], .34);
}

function burner(k) {                                                                               // nozzle along +z, mouth at z = 1.4, 1.15 above the road
  k.taper([1.5, 1.5], [1.1, 1.2], 1.2, P.red, [0, .5, -.1]); k.box(1.6, .3, 1.7, P.black, [0, -.05, -.1]); for (let i = 0; i < 3; i++) k.box(.22, .5, .06, P.yellow, [-.4 + i * .4, .55, .66], [-.1, 0, .5], false, .01);
  tube(k, [[0, .9, -.5], [0, 1.45, -.3], [0, 1.28, .5]], .2, P.iron); k.lathe([[.2, 0], [.24, .2], [.2, .45], [.34, .85], [.42, 1], [.36, 1], [.24, .8], [.1, .6]], 12, { ...MAT.chrome, heat: .6 }, [0, 1.28, .42], [Math.PI / 2 - .06, 0, 0]);
  k.tank(.24, 1.7, P.yellow, [-.95, .85, -.3], undefined, 10); k.tank(.24, 1.7, P.oxide, [-.95, .85, .28], undefined, 10); k.pipe([[-.95, 1.7, -.3], [-.7, 2.1, -.3], [-.3, 1.5, -.5]], .045, MAT.rubber, false, 6, 5);
  valve(k, [.55, .8, -.2], [1, .2, 0], .3); k.bar([.32, 1.1, .3], [.32, 1.62, 1.1], .05, P.steel, false, 5); k.bar([.5, 1, -.7], [.5, 2.6, -.7], .05, P.iron, false, 5); k.cyl(.17, .17, .3, 8, P.lamp, [.5, 2.7, -.7]);
}

const pumpBase = (k) => {
  k.box(1.8, .4, 8.4, P.black, [0, .2, -.6]); for (const s of [-1, 1]) { k.bar([s * .8, .4, .5], [s * .16, 4.9, .1], .14, P.oxide, false, 6); k.bar([s * .8, .4, -1.7], [s * .16, 4.9, -.1], .14, P.oxide, false, 6); beam(k, [s * .62, 1.6, .4], [s * .62, 1.6, -1.4], .1, .14, P.iron); }
  k.box(1.1, 1.3, 1.5, P.teal, [0, 1.05, -3.2]); k.box(1.3, 1.6, .9, P.red, [0, 1.2, -4.4]); k.cyl(.12, .12, 3.6, 8, P.steel, [0, 2.4, 3.25]); k.cyl(.34, .34, 1.4, 10, P.rust, [0, .7, 3.25]); valve(k, [.3, .9, 3.25], [1, 0, 0], .34); tube(k, [[0, .8, 3.25], [0, .8, 4.6], [0, -.6, 4.6]], .14, P.rust);
};
const pumpBeam = (k) => {                                                                          // origin at the pivot
  k.box(.5, .62, 6.6, P.yellow, [0, .1, -.2]); k.box(.56, .3, 1.2, P.black, [0, .1, -2.8]); k.plate([[2.7, -.9], [3.2, -1.5], [3.42, -.5], [3.42, .5], [3.2, 1.3], [2.7, .8]], .62, P.yellow, [0, 0, 0]);
  k.bar([.1, -1.2, 3.3], [.1, 0, 3.4], .03, P.steel, false, 4, false); k.bar([-.1, -1.2, 3.3], [-.1, 0, 3.4], .03, P.steel, false, 4, false); for (const s of [-.42, .42]) k.bar([s, .1, -3.1], [s, -3.1, -3.1], .07, P.iron, false, 5);
};
const pumpCrank = (k) => { for (const s of [-.75, .75]) { k.plate([[-.3, -.4], [.3, -.4], [.42, 1.2], [-.42, 1.2]], .14, P.iron, [s, 0, 0]); k.cyl(.95, .95, .3, 14, P.black, [s * 1.12, .75, 0], [0, 0, Math.PI / 2]); } k.bar([-.8, 0, 0], [.8, 0, 0], .12, P.steel, false, 8); };

// ---------------------------------------------------------------- painted signs, one sheet for all
const CELL = { gate: [0, 0, 1024, 176], naked: [0, 184, 1024, 110], drips: [0, 302, 500, 130], hot: [512, 302, 500, 130], gas: [0, 440, 420, 130], n0: [430, 440, 190, 160], n1: [625, 440, 190, 160], n2: [820, 440, 190, 160], hatch: [0, 610, 256, 256], streak: [264, 660, 250, 356], chev: [530, 660, 256, 200], slow: [790, 610, 230, 256], gas2: [530, 866, 236, 150], stain: [776, 872, 246, 150] };
function paintSheet() {
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'), t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const word = (cell, text, color, size, stretch = 1) => { const [x, y, w, h] = CELL[cell]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x + w / 2, y + h / 2 + size * .04); g.font = `800 ${size}px "Stick No Bills", Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color; const m = Math.min(stretch, (w - 16) / g.measureText(text).width); g.scale(m, 1); g.fillText(text, 0, 0); g.restore(); };
  const draw = () => {
    g.clearRect(0, 0, S, S);
    word('gate', 'FLARE GATE', '#f0e2c0', 188, 1.6); word('naked', 'NO NAKED FLAMES', '#f0e2c0', 112, 1.5); word('drips', 'IT DRIPS', '#e8b02a', 128, 1.4); word('hot', 'HOT LINE', '#f0e2c0', 128, 1.4); word('gas', 'FUEL', '#17120e', 140, 1.6);
    word('n0', '07', '#1d1a18', 176, 1.2); word('n1', '12', '#1d1a18', 176, 1.2); word('n2', '31', '#f0e2c0', 176, 1.2); word('slow', 'SLOW', '#e9dcc0', 130, 1);
    const cell = (n, f) => { const [x, y, w, h] = CELL[n]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
    cell('hatch', (w, h) => { g.fillStyle = '#b07d18'; for (let i = -2; i < 6; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64 + 32, 0); g.lineTo(i * 64 + 32 + h, h); g.lineTo(i * 64 + h, h); g.fill(); } g.clearRect(0, 0, w, 5); });
    cell('chev', (w, h) => { g.fillStyle = '#e8dcc0'; g.beginPath(); g.moveTo(20, h); g.lineTo(w / 2, h * .35); g.lineTo(w - 20, h); g.lineTo(w - 20, h * .62); g.lineTo(w / 2, 0); g.lineTo(20, h * .62); g.fill(); });
    cell('gas2', (w, h) => { g.fillStyle = '#17120e'; g.beginPath(); g.moveTo(w * .3, 6); g.lineTo(w * .7, 6); g.lineTo(w * .7, h * .5); g.lineTo(w * .92, h * .5); g.lineTo(w / 2, h - 6); g.lineTo(w * .08, h * .5); g.lineTo(w * .3, h * .5); g.fill(); });
    cell('streak', (w, h) => { for (let i = 0; i < 46; i++) { const x = rnd() * w, l = h * (.25 + .75 * rnd() * rnd()), b = 2 + rnd() * 9, q = g.createLinearGradient(0, 0, 0, l); q.addColorStop(0, 'rgba(38,16,8,.85)'); q.addColorStop(1, 'rgba(58,24,10,0)'); g.fillStyle = q; g.fillRect(x, 0, b, l); } });
    // spilled oil stays soft: it is drawn below the scratched part of the sheet
    cell('stain', (w, h) => { for (let i = 0; i < 90; i++) { const a = rnd() * TAU, d = Math.sqrt(rnd()) * .62, r = 8 + rnd() * 26 * (1 - d * .7), x = w / 2 + Math.cos(a) * d * w / 2, y = h / 2 + Math.sin(a) * d * h / 2, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(42,16,5,.34)'); q.addColorStop(.6, 'rgba(48,20,7,.16)'); q.addColorStop(1, 'rgba(48,20,7,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); } });
    // sand has been at it: scratches and flakes punched out of everything painted
    g.save(); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 2600; i++) { const x = rnd() * S, y = rnd() * 870, r = rnd() * rnd() * 5; g.globalAlpha = .35 + rnd() * .6; g.beginPath(); g.ellipse(x, y, r * (1 + rnd() * 2), r, rnd() * 3, 0, TAU); g.fill(); } for (let i = 0; i < 150; i++) { g.globalAlpha = .5; g.fillRect(rnd() * S, rnd() * 860, 14 + rnd() * 60, 1 + rnd()); }
    for (const n of ['hatch', 'slow', 'chev']) { const [x, y, w, h] = CELL[n]; for (let i = 0; i < w * h / 420; i++) { const r = 1 + rnd() * rnd() * 9; g.globalAlpha = .3 + rnd() * .7; g.beginPath(); g.ellipse(x + 6 + rnd() * (w - 12), y + 6 + rnd() * (h - 12), r * 1.8, r * .8, rnd() * .6, 0, TAU); g.fill(); } } g.restore();
    seed = 5; t.needsUpdate = true;
  };
  draw();
  if (document.fonts && globalThis.FontFace) { const f = new FontFace('Stick No Bills', `url(${new URL('../../../fonts/stick-no-bills-latin-800-normal.woff2', import.meta.url)})`, { weight: '800' }); f.load().then((q) => { document.fonts.add(q); draw(); }, () => {}); }   // the fallback stencil stays if the font is missing
  return t;
}
/** Collects textured quads. uv cell names come from CELL. */
class Sheet {
  constructor() { this.pos = []; this.nor = []; this.uv = []; }
  tri(a, b, c, n, ua, ub, uc) { for (const p of [a, b, c]) this.pos.push(p.x, p.y, p.z); for (const q of n) this.nor.push(q.x, q.y, q.z); this.uv.push(...ua, ...ub, ...uc); }
  /** Surface patch: at(u, v) => { p, n } for u, v in 0..1, v upwards on the sheet. */
  patch(cell, nu, nv, at) {
    const [x, y, w, h] = CELL[cell], U = (u, v) => [(x + 1 + u * (w - 2)) / 1024, 1 - (y + 1 + (1 - v) * (h - 2)) / 1024];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const u0 = i / nu, u1 = (i + 1) / nu, v0 = j / nv, v1 = (j + 1) / nv, a = at(u0, v0), b = at(u1, v0), c = at(u1, v1), d = at(u0, v1); this.tri(a.p, b.p, c.p, [a.n, b.n, c.n], U(u0, v0), U(u1, v0), U(u1, v1)); this.tri(a.p, c.p, d.p, [a.n, c.n, d.n], U(u0, v0), U(u1, v1), U(u0, v1)); }
  }
  /** Flat board in frame m, facing local -z, centred at x, y, z. */
  board(cell, m, x, y, z, w, h) { const n = V(0, 0, -1).transformDirection(m); this.patch(cell, 1, 1, (u, v) => ({ p: V(x + (.5 - u) * w, y + (v - .5) * h, z).applyMatrix4(m), n })); }
  build() { const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', F(this.pos, 3)); g.setAttribute('normal', F(this.nor, 3)); g.setAttribute('uv', F(this.uv, 2)); return g; }
}

// ---------------------------------------------------------------- smoke, steam and firelight
// Puffs live entirely in the vertex shader: instance matrices are not used, the clock drives them, nothing is uploaded per frame.
const PUFF_VERT = /* glsl */`
attribute vec4 aFrom, aMove, aLook, aTint;                           // xyz seed | drift xz, rise, life | size0, size1, opacity, wander | rgb, glow
varying vec2 vUv, vSpin; varying float vAge, vViewZ, vSeed; varying vec3 vWPos; varying vec4 vTint; varying float vA;
uniform float uTime;
void main() {
  float age = fract(uTime / aMove.w + aFrom.w), sd = aFrom.w * 37.0;
  float up = 1.0 - pow(1.0 - age, 1.7);
  vec3 o = aFrom.xyz + vec3(aMove.x * age, aMove.z * up, aMove.y * age);
  o += vec3(sin(sd + age * 5.0), sin(sd * 1.7 + age * 4.0) * 0.5, cos(sd * 2.3 + age * 6.0)) * aLook.w * age;
  float s = mix(aLook.x, aLook.y, pow(age, 0.7)), r = sd + age * 1.4 * (fract(sd) > 0.5 ? 1.0 : -1.0);
  vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x), top = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
  vec2 q = position.xy * s; vWPos = o + right * q.x + top * q.y;
  vUv = position.xy * 2.0; vSpin = vec2(cos(r), sin(r)); vAge = age; vSeed = fract(sd * 0.61); vTint = aTint; vA = aLook.z * smoothstep(0.0, 0.07, age) * pow(1.0 - age, 1.25);
  vec4 mv = viewMatrix * vec4(vWPos, 1.0); vViewZ = -mv.z; vA *= smoothstep(1.5, 6.0, vViewZ); gl_Position = projectionMatrix * mv;
}`;
const PUFF_FRAG = /* glsl */`
#define BDQ 0
varying vec2 vUv, vSpin; varying float vAge, vViewZ, vSeed; varying vec3 vWPos; varying vec4 vTint; varying float vA; uniform vec3 uAmbient; uniform float uSunPower;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  float d = dot(vUv, vUv); if (d > 1.0) discard;
  vec2 q = mat2(vSpin.x, vSpin.y, -vSpin.y, vSpin.x) * vUv;
  float n = texture2D(tNoise, q * 0.16 + vSeed).r * 0.6 + texture2D(tNoise, q * 0.37 + vSeed * 3.0 - vAge * 0.15).g * 0.4;
  float a = smoothstep(0.0, 0.95, (1.0 - d) * 1.15 + (n - 0.5) * 1.35 - 0.16) * vA * bdSoft(vViewZ, 2.0);
  if (a < 0.004) discard;
  vec3 N = normalize(vec3(vUv + (n - 0.5) * 0.8, 0.75)); vec3 L = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
  float lit = 0.30 + 0.70 * smoothstep(-0.35, 0.9, dot(N, L));
  vec3 c = vTint.rgb * (uAmbient * 1.5 + uSunColor * uSunPower * 0.30 * lit) + vec3(1.0, 0.30, 0.05) * vTint.w * pow(1.0 - vAge, 9.0);
  gl_FragColor = vec4(bdFog(c, vWPos), a);
}`;
// The flares are the landmark of half the map, so they get their own fire: sooty, saturated orange that stays orange under bloom.
// Instance y axis = direction of the flame, x scale = width. uJet 1 = pressurised burner, 0 = lazy open flame.
const FLAME_VERT = /* glsl */`
varying vec2 vUv; varying float vSeed, vViewZ; varying vec3 vWPos;
void main() {
  mat4 M = modelMatrix * instanceMatrix; vec3 o = M[3].xyz, up = normalize(M[1].xyz), to = normalize(cameraPosition - o), side = cross(up, to); side = length(side) > 0.001 ? normalize(side) : vec3(1.0, 0.0, 0.0);
  float w = length(M[0].xyz), h = length(M[1].xyz); vWPos = o + side * position.x * w + up * position.y * h + to * 0.1 * w;
  vUv = uv; vSeed = fract(dot(M[0].xyz + M[1].xyz, vec3(0.137, 0.071, 0.193)) + float(gl_InstanceID) * 0.618); vec4 mv = viewMatrix * vec4(vWPos, 1.0); vViewZ = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const FLAME_FRAG = /* glsl */`
#define BDQ 0
varying vec2 vUv; varying float vSeed, vViewZ; varying vec3 vWPos; uniform float uHeat, uJet;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  float t = uTime * mix(0.62, 1.9, uJet) + vSeed * 40.0, y = vUv.y, x = vUv.x * 2.0 - 1.0;
  float n1 = texture2D(tNoise, vec2(vUv.x * 0.22 + vSeed, y * 0.24 - t * 0.34)).r, n2 = texture2D(tNoise, vec2(vUv.x * 0.70 - vSeed, y * 0.52 - t * 0.66)).g, n3 = texture2D(tNoise, vec2(vUv.x * 1.9 + vSeed, y * 1.3 - t * 1.15)).g;
  x += ((n1 - 0.5) * 2.0 + (n2 - 0.5) * 0.8) * y * mix(1.0, 0.45, uJet);
  float w = mix(mix(0.15, 0.56, smoothstep(0.0, 0.42, y)) * pow(1.0 - y, 0.5), mix(0.16, 0.62, pow(y, 0.7)) * pow(1.0 - y, 0.28), uJet);
  float f = (1.0 - abs(x) / max(w, 0.01)) * 1.35 + (n2 - 0.5) * (0.5 + mix(1.7, 2.6, uJet) * y) + (n3 - 0.5) * (0.25 + mix(0.6, 1.2, uJet) * y) - 0.85 * y * y; f = smoothstep(0.0, 0.95, f) * smoothstep(0.0, 0.03, y) * bdSoft(vViewZ, 0.6);
  if (f < 0.004) discard;
  vec3 c = mix(vec3(0.55, 0.035, 0.002), vec3(1.0, 0.215, 0.012), smoothstep(0.05, 0.50, f)); c = mix(c, vec3(1.0, 0.47, 0.075), smoothstep(0.55, 1.0, f) * (1.0 - 0.55 * y));
  c = mix(c, vec3(0.16, 0.34, 1.0), uJet * (1.0 - smoothstep(0.03, 0.16, y)) * 0.8);
  float fog = bdFogAmount(vWPos), a = smoothstep(0.0, 0.4, f) * 0.86;
  gl_FragColor = vec4(c * uHeat * (0.30 + 0.95 * f) * a, a) * (1.0 - fog * 0.55);                  // fire cuts through dust: only half the fog
}`;
const LIGHT_VERT = 'attribute vec2 aLit; varying vec2 vUv; varying float vOn, vViewZ; varying vec3 vWPos; uniform float uOn[6]; void main() { vUv = uv; vOn = uOn[int(aLit.x + 0.5)] * aLit.y; vWPos = position; vec4 mv = viewMatrix * vec4(position, 1.0); vViewZ = -mv.z; gl_Position = projectionMatrix * mv; }';
const LIGHT_FRAG = /* glsl */`
#define BDQ 0
varying vec2 vUv; varying float vOn, vViewZ; varying vec3 vWPos;
${DUST_GLSL}
void main() {
  if (vOn < 0.004) discard; vec2 q = vUv * 2.0 - 1.0; float d = length(q); float f = texture2D(tNoise, vec2(uTime * 0.9, vWPos.x * 0.01)).r;
  float a = pow(max(1.0 - d, 0.0), 1.6) * vOn * (0.55 + 0.9 * f) * (0.6 + 0.8 * texture2D(tNoise, vWPos.xz * 0.5).g);
  gl_FragColor = vec4(vec3(1.0, 0.33, 0.06) * a * (1.0 - bdFogAmount(vWPos)), 0.0);
}`;
/**
 * Chrome from rust (effect 3) at plant scale. makeMetal repeats every couple of metres, which shows on a 46 m column, so the
 * eaten areas here come from a field many metres wide and only its edge is broken up by the fine metal texture.
 */
function makeCladding(color) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: .2, metalness: 1, vertexColors: true });
  return patch(m, { key: 'cladding', object: true, uniforms: { tMetal: { value: tex('metal') } }, fPars: 'uniform sampler2D tMetal;', surface: /* glsl */`
vec3 No = normalize(sN * vO2W), Wt = bdTriW(No), Po = vOPos;
vec4 big = bdTriRaw(tNoise, Po * 0.031, Wt), mid = bdTriRaw(tNoise, Po * 0.117 + 0.3, Wt), a = bdTriRaw(tMetal, Po * 0.29, Wt), b = bdTriRaw(tMetal, Po * 1.7 + 0.2, Wt);
float run = texture2D(tNoise, vec2((Po.x + Po.z) * 0.37, Po.y * 0.021)).g * (1.0 - Wt.y) + 0.5 * Wt.y;
float field = big.r * 0.44 + mid.r * 0.20 + run * 0.20 + a.r * 0.10 + b.a * 0.06, th = 0.555;
float rs = smoothstep(th - 0.008, th + 0.012, field), halo = smoothstep(th - 0.075, th, field) * (1.0 - rs), tear = smoothstep(0.56, 0.70, run) * (1.0 - rs);
vec3 steel = sAlbedo * (0.90 - 0.20 * mid.g); steel = mix(steel, steel * vec3(0.72, 0.44, 0.24), clamp(halo * 0.9 + tear * 0.55, 0.0, 1.0));
vec3 ox = mix(vec3(0.115, 0.034, 0.012), vec3(0.400, 0.130, 0.034), smoothstep(0.30, 0.72, b.a * 0.5 + a.a * 0.5)); ox = mix(ox, vec3(0.055, 0.024, 0.014), smoothstep(0.54, 0.70, mid.g) * 0.7);
sRough = mix(0.10 + 0.16 * halo + 0.12 * tear + a.g * 0.16 + 0.10 * a.b, 0.92, rs); sMetal = mix(0.97, 0.04, rs); sAlbedo = mix(steel, ox * (0.6 + 0.4 * sAlbedo), rs);
sN = normalize(sN + (vec3(mid.r, a.b, mid.g) - 0.5) * 0.10 * (1.0 - rs) + (b.rab - 0.5) * 0.30 * rs);      // sheet metal is never flat; rust is rough
float up = smoothstep(0.72, 0.97, sN.y) * 0.34; sAlbedo = mix(sAlbedo, vec3(0.50, 0.245, 0.095), up); sRough = mix(sRough, 0.95, up); sMetal *= 1.0 - up; sAO = 1.0 - 0.3 * rs * (1.0 - b.a);` });
}
const overlay = (m) => { m.onBeforeRender = (r, scene, c, g, o) => toOverlay(scene, o); return m; };

export default {
  id: 'refinery',
  build(ctx) {
    const { at, height, props, walls, hazards, rng, mat, quality } = ctx, L = LAYOUT, group = new THREE.Group(); group.name = 'refinery';
    const steel = kitMaterial({ dust: .55, dirt: [.1, 1.6] }), chrome = makeCladding('#dcd8d0'), stone = mat.makeConcrete({ color: '#a8988a' });
    stone.vertexColors = true;
    const add = (g, m, { cast = true, receive = true, clutter = false, at: o } = {}) => { const q = new THREE.Mesh(g, m); q.castShadow = cast; q.receiveShadow = receive; if (o) q.position.set(...o); if (clutter) q.layers.set(LAYER.NOREFLECT); q.updateMatrix(); q.matrixAutoUpdate = false; group.add(q); return q; };
    const many = (g, m, frames, { tints, cast = true, clutter = false } = {}) => {
      const q = new THREE.InstancedMesh(g, m, frames.length); frames.forEach((f, i) => { q.setMatrixAt(i, f); if (tints) q.setColorAt(i, tints[i]); });
      q.castShadow = cast; q.receiveShadow = true; if (clutter) q.layers.set(LAYER.NOREFLECT); q.computeBoundingSphere(); q.computeBoundingBox(); q.matrixAutoUpdate = false; group.add(q); return q;
    };
    const weld = (k, cell = .5, o) => k.build({ cell, reach: cell * 5, ...o });                   // short rays: the bake is most of the build time
    const kit = (fn, cell = .2, o) => { const k = new Kit(); fn(k); return weld(k, cell, o); };
    const of = (kind) => props.filter((p) => p.kind === kind);
    const roadFrame = (s) => { const p = at(s); return { p, m: frame(p.x, p.y, p.z, p.yaw), side: (lat) => { const q = at(s, lat); return height(q.x, q.z) - p.y; } }; };
    const yard = [], glow = [], light = [], fires = [], puffs = [], sheet = new Sheet(), chromes = [], stones = [], w3 = V(0, 0, 0);
    const glowAt = (m, list) => { for (const [x, y, z, s, kind] of list) { w3.set(x, y, z).applyMatrix4(m); glow.push({ m: m.clone().setPosition(w3).scale(V(s, s, s)), kind }); } };
    const fire = (x, y, z, w, h, dir = UP) => fires.push(new THREE.Matrix4().compose(V(x, y, z).addScaledVector(dir, h / 2), new THREE.Quaternion().setFromUnitVectors(UP, dir), V(w, h, w)));

    // ---- process unit, furnace, flares: the skyline
    const pad = L.pads[0], unit = new Kit(), shells = new Kit(), lamps = []; processUnit(unit, shells, lamps);
    add(weld(unit, .6), steel, { at: [pad.x, pad.y, pad.z] }); chromes.push([weld(shells, .8), frame(pad.x, pad.y, pad.z)]); glowAt(frame(pad.x, pad.y, pad.z), lamps);
    { const f = L.furnace, y = height(f.x, f.z), k = new Kit(), m = frame(f.x, y, f.z, f.yaw); furnace(k); yard.push(weld(k, .35).applyMatrix4(m));
      const mouth = V(0, .9, f.d / 2 + .5).applyMatrix4(m); fire(mouth.x, mouth.y, mouth.z, 2.6, 2.6); light.push({ x: mouth.x + Math.sin(f.yaw) * 3, z: mouth.z + Math.cos(f.yaw) * 3, yaw: f.yaw, w: 13, l: 11, k: 5, i: 1.5 });
      const top = V(0, f.h + 17, 0).applyMatrix4(m); for (let i = 0; i < 9; i++) puffs.push({ o: top, move: [24, 9, 15, 18], look: [2.2, 13, .5, 2.4], tint: [.20, .17, .15, 0], n: i / 9 }); }
    const stacks = of('flare'); many(kit(flareStack, .6), steel, stacks.map((p) => frame(p.x, p.y, p.z, p.yaw, p.H / 70)));
    const lean = V(.42, 1, .16).normalize(), lean2 = V(.16, 1, .05).normalize();
    stacks.forEach((p, i) => { const y = p.y + p.H * .965, s = p.H / 70; fire(p.x, y, p.z, 23 * s, 32 * s, lean); fire(p.x + .6, y - .5, p.z, 17 * s, 23 * s, lean2); fire(p.x - .5, y - 1, p.z + .4, 13 * s, 13 * s);
      glowAt(frame(p.x, p.y, p.z), [[2.2, p.H * .85, 0, .8, 'red'], [-1.6, p.H * .42, 1.8, .7, 'red']]);
      const n = quality === 'low' ? 11 : 24; for (let j = 0; j < n; j++) puffs.push({ o: V(p.x + 5, y + 15 * s, p.z + 2), move: [135, 48, 44, 36], look: [9, 50, .70, 8], tint: [.045, .036, .032, .22], n: (j + i * .33) / n }); });
    lamps.length = 0;

    // ---- tanks and spheres
    const pal = [[P.oxide, P.cream, P.cream, P.cream, P.white, P.cream], [P.grey, P.white, P.white, P.cream, P.white, P.white], [P.oxide, P.oxide, P.rust, P.oxide, P.oxide], [P.teal, P.teal, P.grey, P.teal], [P.cream, P.white, P.cream, P.white, P.oxide, P.white], [P.oxide, P.white, P.cream, P.white], [P.oxide, P.cream, P.white, P.cream], [P.teal, P.grey, P.teal], [P.oxide, P.oxide, P.cream, P.oxide]];
    const stairs = [2.6, 2.9, 3.4, 3.2, 2.7, 2.4, -.4, .2, 3.6], tanks = of('tank'), byTank = (list) => mergeGeometries(list.map((i) => { const p = tanks[i], k = new Kit(); tank(k, 0, 0, p.R, p.H, pal[i], stairs[i], .3); return weld(k, .7).applyMatrix4(frame(p.x, p.y, p.z)); }));
    add(byTank(tanks.map((_, i) => i)), steel);
    tanks.forEach((p, i) => { stones.push([kit((k) => k.cyl(p.R + 1.1, p.R + .8, 4, 40, P.concrete, [0, -1.7, 0]), 0, { ao: false }), frame(p.x, p.y, p.z)]);
      const face = [Math.PI * .93, Math.PI * 1.02, null, null, Math.PI, Math.PI * .9, 0, null, .6][i]; if (face === null) return;                                             // numbers look at the road
      const a = face - Math.PI * (i === 1 ? .1 : 0), h = p.H * .42, arc = h * 1.15 / p.R, wall = (r, cell, a0, w, y0, hh) => sheet.patch(cell, 8, 1, (u, v) => { const q = a0 + (.5 - u) * w, n = V(Math.cos(q), 0, Math.sin(q)); return { p: V(p.x + n.x * r, p.y + y0 + v * hh, p.z + n.z * r), n }; });
      wall(p.R + .05, ['n0', 'n1', '', '', 'n2', 'n0', 'n1', '', 'n2'][i], a, arc, p.H * .36, h); wall(p.R + .04, 'streak', a + .55, .5, p.H * .2, p.H * .78); wall(p.R + .04, 'streak', a - .7, .42, p.H * .1, p.H * .88); });
    { const list = of('sphere'), steels = [];
      for (const p of list) { const R = p.R, cy = R + 2.8, k = new Kit(), b = new Kit();
        b.ball(R, mirror(), [0, cy, 0], undefined, false, 34); for (const y of [-.5, 0, .5]) b.ring(R * Math.sqrt(1 - y * y) + .02, .09, mirror(0xb09070), [0, cy + y * R, 0], undefined, false, 34, 4);
        for (let i = 0; i < 9; i++) { const a = i / 9 * TAU, c = (i + 1) / 9 * TAU, x = Math.cos(a) * R * .96, z = Math.sin(a) * R * .96, x2 = Math.cos(c) * R * .96, z2 = Math.sin(c) * R * .96; k.cyl(.42, .42, cy, 10, P.oxide, [x, cy / 2 - .4, z]); k.bar([x, .8, z], [x2, cy * .72, z2], .08, P.iron, false, 4, false); k.bar([x2, .8, z2], [x, cy * .72, z], .08, P.iron, false, 4, false); }
        walk(k, 0, cy + .1, 0, R + .02, R + 1.3, 0, TAU); walk(k, 0, cy + R * .985, 0, .3, 2.2, 0, TAU); tube(k, [[0, cy + R, 0], [0, cy + R + 1.6, 0], [2.6, cy + R + 1.2, 0]], .2, P.red); tube(k, [[0, 2.9, 0], [0, 1, 0], [R + 3, 1, 0], [R + 3, -1, 0]], .4, P.yellow); valve(k, [R - 1, 1.3, 0], [0, 1, 0], .55);
        for (let i = 0; i < 12; i++) { const a = .3 + i / 12 * 1.35, r = R + .35; k.bar([Math.cos(a) * r, cy + Math.sin(a) * r, .5], [Math.cos(a + .11) * r, cy + Math.sin(a + .11) * r, .5], .05, P.yellow, false, 4, false); beam(k, [Math.cos(a) * r, cy + Math.sin(a) * r, -.5], [Math.cos(a) * r, cy + Math.sin(a) * r, .5], .3, .05, P.deck); }
        steels.push(weld(k, .5).applyMatrix4(frame(p.x, p.y, p.z, p.yaw))); chromes.push([b.build({ ao: false }), frame(p.x, p.y, p.z, p.yaw)]); glowAt(frame(p.x, p.y, p.z), [[0, cy + R + 1.9, 0, .5, 'red'], [-R - 1, cy + 1.3, 0, .25, 'amber'], [0, cy + 1.3, R + 1, .25, 'amber']]); }
      yard.push(...steels); }

    { const cars = of('tankcar'), all = cars.map((p, i) => { const k = new Kit(), c = new Kit(); tankCar(k, c, [P.oxide, null, P.teal][i]); const m = frame(p.x, p.y, p.z, p.yaw).multiply(new THREE.Matrix4().makeRotationZ(p.roll).setPosition(Math.sin(p.roll) * -1.4, p.roll ? .5 : -.05, 0)); if (c.parts.length) chromes.push([c.build({ ao: false }), m]); return weld(k, .4).applyMatrix4(m); });
      yard.push(...all); }

    // ---- pipe bridges, the long rack, the gate
    const bridgeAt = (i, pipes, sign, rest) => { const b = L.bridges[i], f = roadFrame(b.s), k = new Kit(), c = new Kit(), gl = f.side(b.l - 3), gr = f.side(b.r + 3); pipeBridge(k, c, b, rest ? null : gl, gr, pipes(gl, gr, b), sign); yard.push(weld(k, .45, { ground: null }).applyMatrix4(f.m)); if (c.parts.length) chromes.push([c.build({ ao: false }), f.m]); return f; };
    const f0 = bridgeAt(0, () => [{ r: .46, z: -.9, chrome: 0xffffff }, { r: .24, z: 0, m: P.yellow }, { r: .3, z: .7, m: P.rust }, { r: .16, z: 1.2, m: P.teal }], { w: 7.4, x: -2.2 });
    sheet.board('drips', f0.m, -2.2, L.bridges[0].h - .55, -1.94, 6, 1.5);
    const man = roadFrame(L.manifold.s), mx = -L.manifold.lat, my = man.side(L.manifold.lat);
    const f1 = bridgeAt(1, (gl, gr, b) => [-1, -.35, .3, .95].map((z, i) => ({ r: [.36, .2, .26, .2][i], z, m: [P.oxide, P.yellow, P.teal, P.rust][i], chrome: i === 0 ? 0xf0dcc0 : 0, L: [[mx - 1.6 + i * 1.1, my - .5, -.9 + i * .5], [mx - 1.6 + i * 1.1, undefined, -.9 + i * .5], [-b.l + 1.4, undefined, z]] })), { w: 8.6 });
    sheet.board('naked', f1.m, 0, L.bridges[1].h - .55, -1.94, 8.2, 1.1);
    const f2 = bridgeAt(2, (gl, gr, b) => [[.44, -.9, 0xffffff], [.28, -.1, 0], [.34, .7, 0xe2c79c]].map(([r, z, m]) => ({ r, z, m: P.red, chrome: m, L: [[-b.l + 1.2, undefined, z]], R: [[-b.r - 8, undefined, z], [-b.r - 8, gr - .6, z], [-b.r - 16, gr - .6, z]] })), { w: 7.4, x: 1.5, m: P.red }, true);
    sheet.board('hot', f2.m, 1.5, L.bridges[2].h - .55, -1.94, 6, 1.5);
    { const k = new Kit(); for (let i = 0; i < 4; i++) { const x = mx - 1.6 + i * 1.1, z = -.9 + i * .5; k.box(.9, .4, .9, P.black, [x, my + .1, z]); valve(k, [x, my + 1.5, z - .2], [0, 0, -1], .42, i & 1 ? P.yellow : P.red); k.cyl(.36, .36, .7, 8, P.iron, [x, my + 1.5, z]); k.cyl(.16, .16, .08, 10, P.white, [x + .3, my + 2.3, z - .3], [Math.PI / 2, 0, 0]); } tube(k, [[mx - 3, my + .55, -.1], [mx + 4, my + .55, -.1], [mx + 4, my - 1, -.1]], .3, P.rust); yard.push(weld(k, .3, { ground: my }).applyMatrix4(man.m)); }

    { const r = L.rack, k = new Kit(), c = new Kit(), z1 = r.z0 - (r.n - 1) * r.bay, fr = Array.from({ length: r.n }, (_, i) => { const z = r.z0 - i * r.bay; return frame(r.x, height(r.x, z), z); });
      many(kit((q) => rackFrame(q, r.half), .4), steel, fr);
      const g0 = height(r.x, r.z0), g1 = height(r.x, z1), y = (z, h) => g0 + (g1 - g0) * (r.z0 - z) / (r.z0 - z1) + h, X = (o) => o;                              // frame at world x = rack, y absolute minus g1
      const lay = [[4.5, -1.5, .30, P.rust], [4.5, -.6, .22, P.yellow], [4.5, .5, .42, 0xffffff], [4.5, 1.6, .18, P.teal], [6.8, -1.4, .24, P.red], [6.8, -.4, .36, 0xe8d2ac], [6.8, .8, .26, P.oxide], [6.8, 1.7, .16, P.yellow], [9.2, -1.2, .5, 0xffffff], [9.2, .2, .3, P.grey], [9.2, 1.4, .38, 0xd9c4a4]];
      lay.forEach(([h, x, rad, m], i) => { const ch = typeof m === 'number', q = ch ? c : k, a = r.z0 + 2.4 + (i % 4) * .7, b = z1 - 2.2 - (i % 4) * .7, west = -14 - (i % 3) * 3;
        tube(q, [[X(west), y(a, h + rad + .2) - g1, a], [X(x), y(a, h + rad + .2) - g1, a], [X(x), y(b, h + rad + .2) - g1, b], [X(west), y(b, h + rad + .2) - g1, b], [X(west), 0, b]], rad, ch ? mirror(m) : m);
        for (let j = 1; j < r.n; j += 2) { const z = r.z0 - (j + (i % 3) * .28) * r.bay; flange(k, [x, y(z, h + rad + .2) - g1, z], [0, .066, -1], rad); } });
      for (const [i, x] of [[1, 2.6], [4, 2.6], [6, 2.6]]) { const z = r.z0 - i * r.bay + 2.6, yy = y(z, 0) - g1; tube(k, [[1.5, yy + 4.6, z], [x, yy + 4.6, z], [x, yy + .9, z], [1.4, yy + .9, z]], .14, P.rust); valve(k, [x, yy + 1.7, z], [1, 0, 0], .36); }
      const m = frame(r.x, g1, 0); yard.push(weld(k, .5, { ground: null }).applyMatrix4(m)); chromes.push([weld(c, .5, { ground: null }), m]); }

    { const g = L.gate, f = roadFrame(g.s), k = new Kit(), c = new Kit(), gl = f.side(g.l), gr = f.side(g.r); flareGate(k, c, gl, gr); add(weld(k, .5, { ground: null }).applyMatrix4(f.m), steel); chromes.push([c.build({ ao: false }), f.m]);
      sheet.board('gate', f.m, -.2, g.h + .72, -1.66, 16.6, 2.5); sheet.board('gas', f.m, -g.l - 10.6, g.h + .4, -1.6, 4.2, 1.7); sheet.board('gas2', f.m, -g.l - 7, g.h + .4, -1.6, 2.2, 1.6);
      for (const x of [-g.l, -g.r]) { const p = V(x, g.h + 6.6, 0).applyMatrix4(f.m); fire(p.x, p.y, p.z, 3, 5.2); fire(p.x + .2, p.y, p.z + .1, 2.2, 3.4); }
      const flag = mat.makeCloth({ color: '#b8371a', stripe: '#d8c79a', flutter: .8 }), geo = new THREE.PlaneGeometry(5.4, 1.5, 12, 5).translate(2.7, 0, 0).rotateZ(-Math.PI / 2);
      many(geo, flag, [[-g.l - 2.6, g.h + 1.2], [-g.r + 2.6, g.h + 1.2], [-g.l + 2, g.h + 3.4]].map(([x, y]) => frame(0, 0, 0).multiplyMatrices(f.m, frame(x, y, -1.75, Math.PI)))); }
    // the header that feeds the flares: from the gate, on sleepers, out to the three stacks
    { const k = new Kit(), b = L.flares[1], y0 = height(b.x, b.z + 14), pts = L.header.map(([x, z], i) => [x, i ? Math.max(y0, height(x, z)) + 1.3 : height(x, z) - .4, z]); tube(k, pts.map((p) => [p[0] - b.x, p[1] - y0, p[2] - b.z]), .6, mirror(), { bend: 4 });
      for (const f of [L.flares[0], L.flares[2]]) tube(k, [[0, 1.3, 13], [f.x - b.x, 1.3, 13], [f.x - b.x, 1.3, f.z - b.z + 2]], .42, mirror(0xe8d2ac)); tube(k, [[0, 1.3, 13], [0, 1.3, 2]], .42, mirror(0xe8d2ac)); k.tank(1.9, 9, mirror(), [7, 2.6, 17], [0, 0, Math.PI / 2], 20); chromes.push([k.build({ ao: false }), frame(b.x, y0, b.z)]); }


    // ---- road furniture along the walls
    { const rails = [], railTint = [], tyres = [], tyreTint = [], tones = [new THREE.Color('#ffffff'), new THREE.Color('#d8cbb8'), new THREE.Color('#e6d9d0')], dark = new THREE.Color(.05, .047, .044), pale = new THREE.Color(1.5, 1.42, 1.25), warn = new THREE.Color(1.1, .13, .06), d = V(0, 0, 0);
      for (const w of walls) for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), yaw = Math.atan2(b.x - a.x, b.z - a.z), tilt = Math.atan2(b.y - a.y, len);
        if (w.kind === 'rail') { rails.push(new THREE.Matrix4().compose(V(a.x, a.y, a.z), new THREE.Quaternion().setFromEuler(eul.set(-tilt, yaw, 0, 'YXZ')), V(1, 1, len / 4))); railTint.push(tones[rng.int(3)]); if (i % 2 === 0) glowAt(frame(a.x, a.y, a.z, yaw), [[0, 1.3, 0, .17, 'amber']]); }
        else if (w.kind === 'tyres') { const n = 4; for (let j = 0; j < n; j++) { const t = (j + .5) / n; d.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); tyres.push(frame(d.x, d.y, d.z, rng() * 6, .97 + rng() * .1)); const q = (i * n + j) % 8; tyreTint.push(q < 2 ? pale : q === 5 ? warn : dark); }
        } }
      for (const w of walls) if (w.kind === 'rail') { const a = w.pts[w.pts.length - 1]; rails.push(new THREE.Matrix4().compose(V(a.x, a.y, a.z), new THREE.Quaternion().setFromAxisAngle(UP, a.yaw), V(1, 1, .04))); railTint.push(tones[0]); }   // closing post
      // the low pipeline inside the first bend, and the pole line that carries on out to the salt
      for (const w of walls) if (w.kind === 'pipes') { const k = new Kit(), c = new Kit(), o = w.pts[0], P0 = w.pts.map((p) => [p.x - o.x, height(p.x, p.z) - o.y, p.z - o.z, -Math.cos(p.yaw), Math.sin(p.yaw)]);
        [[0, .55, .3, P.yellow], [.62, .5, .22, P.teal], [1.35, .62, .4, null], [.35, 1.08, .16, P.red]].forEach(([d, h, r, m]) => { const e = P0.length - 1, line = P0.map((p) => [p[0] - p[3] * d, p[1] + h, p[2] - p[4] * d]); tube(m ? k : c, [[line[0][0], line[0][1] - 1.6, line[0][2]], ...line, [line[e][0], line[e][1] - 1.6, line[e][2]]], r, m || mirror(), { bend: .5 }); });
        P0.forEach((p, i) => { if (i % 2) k.box(.5, .5, 2.6, P.black, [p[0] - p[3] * .7, p[1] + .05, p[2] - p[4] * .7], [0, w.pts[i].yaw + Math.PI / 2, 0], false, .02); }); valve(k, [P0[5][0], P0[5][1] + .8, P0[5][2]], [0, 1, 0], .4);
        const m = frame(o.x, o.y, o.z); yard.push(weld(k, .3, { ground: null }).applyMatrix4(m)); chromes.push([c.build({ ao: false }), m]); }
      const poles = of('pole'), wires = new Kit(), top = (p, e) => [p.x - Math.cos(p.yaw) * e, p.y + 8.6 * p.tall, p.z + Math.sin(p.yaw) * e];
      many(kit((k) => { k.cyl(.17, .11, 10, 7, P.wood, [0, 4.4, 0]); k.box(2.8, .18, .16, P.wood, [0, 8.5, 0]); k.box(1.9, .15, .14, P.wood, [0, 7.7, 0]); k.bar([0, 7.4, .1], [.9, 8.4, .1], .03, P.iron, true, 4, false); for (const x of [-1.25, 1.25, -.8, .8]) k.cyl(.07, .05, .26, 6, P.teal, [x, Math.abs(x) > 1 ? 8.72 : 7.9, 0]); }), steel, poles.map((p) => frame(p.x, p.y, p.z, p.yaw).multiply(new THREE.Matrix4().makeRotationZ(p.lean)).scale(V(1, p.tall, 1))));
      poles.forEach((p, i) => { const q = poles[i + 1]; if (!q || q.s - p.s > 30) return; for (const e of [-1.25, 1.25]) { const a = V(...top(p, e)), b = V(...top(q, e)), n = 7; let last = a.toArray(); for (let j = 1; j <= n; j++) { const v = a.clone().lerp(b, j / n); v.y -= 4 * 1.5 * (j / n) * (1 - j / n); wires.bar(last, v.toArray(), .03, P.black, false, 3, false); last = v.toArray(); } } });
      yard.push(wires.build({ ao: false }));
      const railGeo = kit((k) => {                                                                  // one 4 m bay, stretched to fit
        k.box(.2, 1.35, .2, P.oxide, [0, .5, 0], undefined, false, .02); k.box(.5, .08, .5, P.iron, [0, .04, 0]); k.bar([0, .7, 0], [.7, 0, 0], .06, P.oxide, true, 5, false);
        for (let i = 0; i < 4; i++) k.bar([0, .98, i], [0, .98, i + 1.01], .13, i & 1 ? P.black : P.yellow, false, 8, false); k.bar([0, .52, 0], [0, .52, 4], .1, P.rust, false, 7, false); flange(k, [0, .98, 2], [0, 0, 1], .13); flange(k, [0, .52, 3], [0, 0, 1], .1); k.weld([-.1, .98, .12], [.1, .98, .12], false, .02); });
      many(railGeo, steel, rails, { tints: railTint });
      const tyre = { c: 0xffffff, r: .88, m: 0, w: 0 }; many(kit((k) => { for (let i = 0; i < 4; i++) k.ring(.44, .19, tyre, [Math.sin(i * 2.1) * .04, .18 + i * .33, Math.cos(i * 1.7) * .04], [Math.sin(i * 3) * .04, 0, 0], false, 12, 6); }, .1), steel, tyres, { tints: tyreTint }); }

    add(mergeGeometries(yard), steel);
    add(plain(mergeGeometries(chromes.map(([g, m]) => g.applyMatrix4(m)))), chrome);
    { const p = of('burner'); many(kit(burner, .09), steel, p.map((q) => { const h = hazards.find((o) => o.jet === q.jet); return frame(q.x, height(h.x, h.z), q.z, h.yaw); })); }
    { const p = of('lamp'); many(kit((k) => { k.box(.6, .5, .6, P.black, [0, .1, 0]); k.cyl(.15, .09, 7.4, 8, P.thin, [0, 3.7, 0]); k.bar([0, 6.4, 0], [2.6, 7.5, 0], .07, P.thin, false, 6); k.bar([0, 5.4, 0], [1.4, 6.95, 0], .04, P.iron, false, 5); k.lathe([[.1, .34], [.2, .3], [.5, 0], [.44, 0], [.16, .24]], 12, P.teal, [2.6, 7.12, 0]); k.cyl(.3, .2, .12, 10, P.lamp, [2.6, 7.16, 0]); k.box(.5, .7, .3, P.yellow, [0, 1.6, .16]); }), steel, p.map((q) => frame(q.x, q.y, q.z, q.yaw + (q.side > 0 ? 0 : Math.PI)))); }
    { const p = of('drum'), col = ['#ffffff', '#c8b48c', '#7d2c18', '#3c6663', '#d99a17', '#a81f10', '#544c44'].map((c) => new THREE.Color(c)); many(kit((k) => k.drum({ c: 0xffffff, r: .55, m: 0, w: .85 }, [0, .45, 0], undefined, .31, .9, false, 10), .09), steel, p.map((q) => q.lying ? frame(q.x, q.y + .3, q.z, q.yaw).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(0, -.45, 0)) : frame(q.x, q.y - .03, q.z, q.yaw)), { tints: p.map((q) => col[1 + Math.floor(q.tint * 5.99)]) }); }
    many(kit((k) => { const r = .4; [[4, r], [3, r * 2.73], [2, r * 4.46]].forEach(([n, y], row) => { for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * r * 2.02, z = Math.sin(i * 2.3 + row * 1.7) * .35; k.bar([x, y + .15, z - 5], [x, y + .15, z + 5], r, (i + row) % 4 ? P.rust : P.oxide, false, 10); for (const e of [-1, 1]) k.lathe([[r * .84, 0], [0, .01]], 8, P.soot, [x, y + .15, z + e * 5.01], [e * Math.PI / 2, 0, 0]); } });
      for (const z of [-3, 3]) { k.box(4, .22, .3, P.wood, [0, .02, z]); for (const x of [-1.75, 1.75]) k.box(.16, 2.3, .16, P.iron, [x, 1, z], undefined, false, .01); } }), steel, of('pipestack').map((p) => frame(p.x, p.y, p.z, p.yaw)));
    const jacks = of('pumpjack'), jackFrame = jacks.map((p) => frame(p.x, p.y, p.z, p.yaw, p.size)); many(kit(pumpBase), steel, jackFrame);
    const beams = many(kit(pumpBeam, .2, { ground: null }), steel, jackFrame), cranks = many(kit(pumpCrank, .2, { ground: null }), steel, jackFrame);

    // ---- concrete: the bund, plinths
    for (const ring of L.bunds) { const k = new Kit(), o = { x: ring[0][0], y: height(...ring[0]), z: ring[0][1] }; ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5)); for (let j = 0; j < n; j++) { const q = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], u = q(j / n), v = q((j + .985) / n), yu = height(...u) - o.y, yv = height(...v) - o.y; beam(k, [u[0] - o.x, yu + .2, u[1] - o.z], [v[0] - o.x, yv + .2, v[1] - o.z], .6, 2.2, P.concrete); beam(k, [u[0] - o.x, yu + 1.36, u[1] - o.z], [v[0] - o.x, yv + 1.36, v[1] - o.z], .8, .18, P.concrete); } }); stones.push([k.build({ ao: false }), frame(o.x, o.y, o.z)]); }
    stones.push([kit((k) => { k.box(43, 1.6, 59, P.concrete, [0, -.72, 0]); }, 0, { ao: false }), frame(pad.x, pad.y, pad.z)]);
    add(plain(mergeGeometries(stones.map(([g, m]) => g.applyMatrix4(m)))), stone);

    // ---- paint on the road and signs
    { const lay = (cell, s, lat, len, wid, nu, nv) => sheet.patch(cell, nu, nv, (u, v) => { const p = at(s + (v - .5) * len, lat + (u - .5) * wid); return { p: V(p.x, height(p.x, p.z) + .035, p.z), n: UP }; });
      const spill = (x, z, a, b, yaw) => { const c = Math.cos(yaw), n = Math.sin(yaw); sheet.patch('stain', 4, 4, (u, v) => { const p = (u - .5) * a, q = (v - .5) * b, px = x + p * c + q * n, pz = z - p * n + q * c; return { p: V(px, height(px, pz) + .028, pz), n: UP }; }); };
      for (const [s, lat, a, b] of [[790, 11, 7, 12], [806, -12, 9, 9], [812, 3, 7, 10], [826, -14, 10, 12], [842, 12, 7, 12], [866, -18, 12, 10], [868, 0, 9, 7], [884, 13, 9, 9], [888, -12, 7, 12], [908, 4, 8, 12], [916, -13, 9, 11], [926, 14, 10, 13], [938, 13, 9, 9], [947, 1, 11, 8], [952, -19, 9, 14], [964, -13, 9, 9], [972, 14, 9, 14], [984, -17, 12, 14], [992, 13, 9, 9], [1004, -12, 8, 12], [1012, 4, 8, 13], [1026, 11, 9, 9], [1044, 14, 9, 12], [1064, 3, 8, 14], [1086, 15, 9, 11], [1112, 13, 9, 12]]) { const p = at(s, lat); spill(p.x, p.z, a * (1 + rng() * .5), b * (1 + rng() * .5), p.yaw + rng() - .5); }
      for (const t of L.tanks.slice(0, 4)) spill(t.x - t.R - 1, t.z + 3, 9, 13, .3); for (const j of L.pumpjacks) spill(j.x, j.z, 11, 14, j.yaw); for (let i = 0; i < 5; i++) spill(226 + rng() * 3, -152 - i * 13, 8, 12, rng());
      for (const j of L.jets) lay('hatch', j.s, j.side * (at(j.s).hw * .5 + .2), 4.4, at(j.s).hw - .8, 6, 3);
      for (const s of [872, 877, 882]) lay('chev', s, 0, 2.2, 3, 2, 2); lay('slow', 808, 0, 7, 3.6, 2, 5);
      const paintMat = mat.dustify(new THREE.MeshStandardMaterial({ map: paintSheet(), transparent: true, depthWrite: false, roughness: .72, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      const m = add(sheet.build(), paintMat, { cast: false, clutter: true }); m.renderOrder = 1; }

    // ---- crude: mirror-black puddles with a ragged shore
    { const pos = [], nor = [], idx = [], n = V(0, 0, 0), blob = (x, z, a, b, yaw) => { const N = 26, base = pos.length / 3, seed = x * .37 + z, put = (px, pz, lift) => { pos.push(px, height(px, pz) + lift, pz); ctx.terrain.normal(px, pz, n); nor.push(n.x, n.y, n.z); }; put(x, z, .05); for (const f of [.5, .85, 1]) for (let i = 0; i < N; i++) { const t = i / N * TAU, r = f * (1 + .22 * Math.sin(t * 3 + seed) + .13 * Math.sin(t * 7 + seed * 2) + .06 * Math.sin(t * 13)), px = Math.cos(t) * a * r, pz = Math.sin(t) * b * r; put(x + px * Math.cos(yaw) + pz * Math.sin(yaw), z - px * Math.sin(yaw) + pz * Math.cos(yaw), f < 1 ? .05 : .004); }
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; idx.push(base, base + 1 + j, base + 1 + i); for (const q of [0, N]) idx.push(base + 1 + q + i, base + 1 + q + j, base + 1 + q + N + i, base + 1 + q + j, base + 1 + q + N + j, base + 1 + q + N + i); } };
      blob(L.pool.x, L.pool.z, L.pool.a * .92, L.pool.b * .92, 0);
      for (const [s, lat, a, b] of [[874, 12.4, 1.8, 2.6], [893, -12.8, 1.5, 2.4], [838, -11, 2, 3.4], [958, 11.4, 1.5, 3], [1000, -11.5, 2, 3], [928, -13.5, 1.6, 2.2], [866, -16, 2, 1.6], [1020, 11.6, 1.3, 2.4], [978, -14, 1.6, 2.6], [816, 12.5, 1.2, 2]]) { const p = at(s, lat); blob(p.x, p.z, a, b, p.yaw); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
      add(g, mat.dustify(new THREE.MeshPhysicalMaterial({ color: '#0a0705', roughness: .07, metalness: 0, specularIntensity: .7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), { cast: false, clutter: true }); }

    // ---- steam: leaks where a driver passes close
    { const leak = (x, y, z, dx, dy, dz, size, n = 7, life = 4) => { for (let i = 0; i < n; i++) puffs.push({ o: V(x, y, z), move: [dx, dz, dy, life], look: [size * .35, size * 2.1, .42, .5], tint: [.95, .93, .9, 0], n: i / n + x * .01 }); };
      const p = V(mx - .5, my + 1.6, -.6).applyMatrix4(man.m); leak(p.x, p.y, p.z, 1.2, 4, -.6, 1.3);
      leak(L.rack.x + 2.6, height(L.rack.x, -179) + 4.7, -179.4, 3.2, 2.4, 1, 1.2); leak(217, pad.y + 2.8, -160, 1, 6, 0, 1.7); leak(205, pad.y + 6, -189, 2, 9, 1, 2.6, 8, 6);
      const q = V(6, L.bridges[0].h + .6, 0).applyMatrix4(f0.m); leak(q.x, q.y, q.z, 1.2, -2.6, .4, 1.1); const e = V(-5, L.bridges[2].h + .8, 0).applyMatrix4(f2.m); leak(e.x, e.y, e.z, .8, 4.5, .2, 1.5); }

    // ---- jets: pilots always lit, the big flames folded away until the hazard fires
    const calm = fires.splice(0), jets = hazards.filter((h) => h.type === 'jet').sort((a, b) => a.jet - b.jet), dirs = jets.map((h) => V(Math.sin(h.yaw), .05, Math.cos(h.yaw)).normalize()), mouth = jets.map((h) => V(h.x, height(h.x, h.z) + 1.25, h.z));
    jets.forEach((h, i) => { for (let j = 0; j < 3; j++) fire(mouth[i].x, mouth[i].y, mouth[i].z, .001, .001, dirs[i]); fire(mouth[i].x, mouth[i].y + .12, mouth[i].z, .5, .9); light.push({ x: h.x + Math.sin(h.yaw) * h.len * .45, z: h.z + Math.cos(h.yaw) * h.len * .45, yaw: h.yaw, w: 9, l: h.len * 1.5, k: i, i: 1 }); });
    const quad = new THREE.PlaneGeometry(1, 1), burn = (list, heat, jet) => { const q = new THREE.InstancedMesh(quad, overlay(new THREE.ShaderMaterial({ name: 'flame', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uHeat: { value: heat }, uJet: { value: jet } }, vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG })), list.length); list.forEach((m, i) => q.setMatrixAt(i, m)); q.computeBoundingSphere(); q.renderOrder = 2; q.matrixAutoUpdate = false; group.add(q); return q; };
    burn(calm, 5, 0); const flames = burn(fires, 6, 1); flames.frustumCulled = false;      // folded jets are tiny: neither frustum nor size culling may judge them

    { const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = puffs.length;
      const put = (name, f) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(puffs.flatMap(f)), 4)); put('aFrom', (p) => [p.o.x, p.o.y, p.o.z, p.n]); put('aMove', (p) => p.move); put('aLook', (p) => p.look); put('aTint', (p) => p.tint);
      const m = new THREE.Mesh(g, overlay(new THREE.ShaderMaterial({ name: 'puffs', transparent: true, depthWrite: false, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uAmbient: mat.fx.uAmbient, uSunPower: mat.fx.uSunPower }, vertexShader: PUFF_VERT, fragmentShader: PUFF_FRAG }))); m.frustumCulled = false; m.renderOrder = 1; m.matrixAutoUpdate = false; group.add(m); }

    const uOn = { value: [0, 0, 0, 0, 0, 1] };
    { const pos = [], uv = [], lit = []; for (const l of light) { const fx = Math.sin(l.yaw), fz = Math.cos(l.yaw), N = 5, pt = (u, v) => { const a = (v - .5) * l.l, b = (u - .5) * l.w, x = l.x + fx * a - fz * b, z = l.z + fz * a + fx * b; return [x, height(x, z) + .06, z]; }; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { const u = (i + a) / N, v = (j + b) / N; pos.push(...pt(u, v)); uv.push(u, v); lit.push(l.k, l.i); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aLit', new THREE.Float32BufferAttribute(lit, 2));
      const m = new THREE.Mesh(g, overlay(new THREE.ShaderMaterial({ name: 'firelight', transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { ...DUST_UNIFORMS, uOn }, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG }))); m.matrixAutoUpdate = false; group.add(m); }

    // ---- small HDR lights. The last two per jet are its warning: they burn white while warn rises.
    const HUE = { amber: [5, 2.1, .35], red: [7, .35, .12], off: [.25, .05, .02] }, hue = new THREE.Color();
    const WARN = glow.length; jets.forEach((h, i) => glow.push({ m: frame(mouth[i].x, mouth[i].y, mouth[i].z, 0, .3), kind: 'off' }, { m: frame(...of('burner').find((b) => b.jet === h.jet) ? (({ x, z }) => [x - dirs[i].x * .7, height(h.x, h.z) + 3, z - dirs[i].z * .7])(of('burner').find((b) => b.jet === h.jet)) : [0, 0, 0], 0, .34), kind: 'off' }));
    const bulbs = new THREE.InstancedMesh(new THREE.OctahedronGeometry(.6, 1), mat.makeGlow({ color: '#ffffff', intensity: 1 }), glow.length); glow.forEach((q, i) => { bulbs.setMatrixAt(i, q.m); bulbs.setColorAt(i, hue.setRGB(...HUE[q.kind])); }); bulbs.frustumCulled = false; bulbs.matrixAutoUpdate = false; group.add(bulbs);
    const beacons = glow.map((q, i) => (q.kind === 'red' ? i : -1)).filter((i) => i >= 0);

    // ---- per frame
    const slot = jets.map(() => -1), shown = jets.map(() => [-1, -1]), scaleV = V(0, 0, 0), at3 = V(0, 0, 0), turn = dirs.map((d) => new THREE.Quaternion().setFromUnitVectors(UP, d)), tmp = new THREE.Matrix4(), nod = new THREE.Matrix4(); let blink = -1;
    const size = [[4.6, 1.14], [3.2, .9], [2, .58]];
    return {
      group,
      update(dt, race) {
        const t = race.time;
        for (let i = 0; i < jets.length; i++) {
          let h = race.hazards[slot[i]]; if (!h || h.id !== jets[i].id) { slot[i] = race.hazards.findIndex((q) => q.id === jets[i].id); h = race.hazards[slot[i]]; if (!h) continue; }
          const on = h.on, warn = h.warn; if (on !== shown[i][0]) { shown[i][0] = on; const e = Math.min(1, on * 1.4); 
            for (let j = 0; j < 3; j++) { const len = Math.max(.001, h.len * size[j][1] * e), w = Math.max(.001, size[j][0] * (.3 + .7 * e) * (on > 0 ? 1 : 0)); flames.setMatrixAt(i * 4 + j, tmp.compose(at3.copy(mouth[i]).addScaledVector(dirs[i], len / 2), turn[i], scaleV.set(w, len, w))); }
            flames.instanceMatrix.needsUpdate = true; }
          const w = on > .05 ? 0 : warn; uOn.value[i] = Math.max(on * 1.6, w * .45); if (w !== shown[i][1]) { shown[i][1] = w; const f = w > 0 ? .4 + .6 * w : 0; bulbs.setMatrixAt(WARN + i * 2, tmp.makeScale(.3 + f * .5, .3 + f * .5, .3 + f * .5).setPosition(mouth[i])); bulbs.instanceMatrix.needsUpdate = true; bulbs.setColorAt(WARN + i * 2, hue.setRGB(.25 + 16 * f, .05 + 15 * f, .02 + 18 * f)); bulbs.setColorAt(WARN + i * 2 + 1, hue.setRGB(on > .05 ? 9 : .25 + 12 * f, .06 + 4 * f, .03 + 1 * f)); bulbs.instanceColor.needsUpdate = true; }
        }
        const b = Math.floor(t * 1.1) & 1; if (b !== blink) { blink = b; for (const i of beacons) bulbs.setColorAt(i, hue.setRGB(b ? 9 : .5, b ? .4 : .03, b ? .15 : .02)); bulbs.instanceColor.needsUpdate = true; }
        for (let i = 0; i < jacks.length; i++) { const a = t * 1.5 + i * 2.1; beams.setMatrixAt(i, tmp.multiplyMatrices(jackFrame[i], nod.makeRotationX(Math.sin(a) * .3).setPosition(0, 5, 0))); cranks.setMatrixAt(i, tmp.multiplyMatrices(jackFrame[i], nod.makeRotationX(-a).setPosition(0, 1.7, -3))); }
        beams.instanceMatrix.needsUpdate = true; cranks.instanceMatrix.needsUpdate = true;
      },
    };
  },
};
