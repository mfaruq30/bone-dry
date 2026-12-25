// The Overlook: a climb along a cliff, dead wind turbines on the skyline, prayer flags over the road.
// Positions come from sim/zones/overlook.js; this file only draws them.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, MAT, paint } from '../../cars/kit.js';
import { kitMaterial } from '../../cars/material.js';
import { createRng } from '../../sim/rng.js';
import { scatter, fuse, brick, rope, ropeAt, matrixOf, rampFloor, seenFrom } from './scrapyard-parts.js';

const PI = Math.PI, HUB = 41, REACH = 4.3;                            // turbine: hub height, and how far the rotor sits in front of the mast
const PALE = paint('#d3cab6', .72, .10), TIRED = paint('#cfc6b2', .72, .42), RED = paint('#9a2f1a', .7, .3), RUST = { ...MAT.rust, w: .7 }, ROCK = { c: 0x9c8a76, r: .95, m: 0, w: 0 };
const FLAGS = ['#2f63a8', '#e8dcc0', '#b5301c', '#3f7f52', '#d79a26'];  // sky, cloud, fire, water, earth

function towerProfile(h0, h1) { const r = (y) => 1.75 - .75 * y / HUB, out = []; for (let i = 0; i <= 4; i++) { const y = h0 + (h1 - h0) * i / 4; out.push([r(y), y]); } return out; }

/** Long rust runs below the flanges and a few riveted repair plates: big, irregular marks that do not repeat like a texture. */
function towerWear(k, top) {
  const rng = createRng('tower'), r = (y) => 1.75 - .75 * y / HUB;
  for (let i = 0; i < 26; i++) {
    const y1 = Math.min(top, [10, 20.5, 31, top][(rng() * 4) | 0]) - rng() * .3, l = 1 + rng() * rng() * 7, a = rng() * 6.283, w = .05 + rng() * .16, y0 = Math.max(1.5, y1 - l), q = (y, d, o) => { const R = r(y) + o; return [Math.sin(a + d / R) * R, y, Math.cos(a + d / R) * R]; };
    k.chunk([q(y0, -w * .2, -.05), q(y0, w * .2, -.05), q(y1, -w, -.05), q(y1, w, -.05), q(y0, -w * .2, .012), q(y0, w * .2, .012), q(y1, -w, .012), q(y1, w, .012)], rng() < .5 ? RUST : { ...RUST, c: 0x8a5a38 });
  }
  for (let i = 0; i < 6; i++) { const y = 3 + rng() * (top - 5), a = rng() * 6.283, R = r(y) + .02; brick(k, .9 + rng() * .5, .8 + rng() * 1.2, .06, [RED, TIRED, RUST][i % 3], [Math.sin(a) * R, y, Math.cos(a) * R], [0, a, 0]); }
}

function turbine() {
  const k = new Kit(); k.cyl(2.7, 2.5, 1.1, 14, ROCK, [0, .3, 0]);
  k.lathe([[0, .2], ...towerProfile(.2, HUB - 1.2), [0, HUB - 1.2]], 14, PALE, undefined, undefined, false, { crease: .8 });
  for (const y of [10, 20.5, 31]) { const r = 1.75 - .75 * y / HUB; k.lathe([[r + .01, y - .14], [r + .09, y - .10], [r + .09, y + .10], [r + .01, y + .14]], 14, RUST); }   // bolted flanges
  { const y = 34.6, r = 1.75 - .75 * y / HUB; k.lathe([[r + .02, y - 1.3], [r + .03, y + 1.3]], 14, RED, undefined, undefined, false); }
  towerWear(k, HUB - 3);
  k.box(1.0, 2.0, .2, RED, [0, 1.8, 1.68]); k.box(1.4, .15, .9, MAT.iron, [0, .75, 2.0]);
  k.ladder([1.80, 1, 0], [1.10, HUB - 2, 0], MAT.steel, { side: [0, 0, 1], step: 1.1, rad: .03 });
  // nacelle with a cowling half torn off
  k.taper([2.3, 7.0], [2.0, 6.2], 2.3, TIRED, [0, HUB, -.4]); k.box(2.1, .3, 2.2, RUST, [0, HUB - 1.2, -.5]); k.box(1.5, 1.0, 1.7, MAT.iron, [0, HUB + .4, -4.2]);
  brick(k, 2.0, .06, 2.4, RED, [.3, HUB + 1.45, -1.9], [.25, .1, .1]); k.bar([.5, HUB + 1.1, -2.8], [.5, HUB + 3.1, -2.8], .04, MAT.iron, false, 4); brick(k, .5, .3, .04, RED, [.72, HUB + 2.8, -2.8]);
  k.lathe([[1.15, 0], [1.05, .7], [.7, 1.25], [0, 1.5]], 12, RED, [0, HUB, 3.35], [PI / 2, 0, 0]); return k.build({ cell: .5 });
}
/** Blade along +y from the hub, chord along x. Tired trailing edge, red warning band. */
function blade(len = 20, broken = false) {
  const k = new Kit(), rng = createRng('blade' + len), n = 8, S = []; for (let i = 0; i <= n; i++) {
    const t = i / n, y = .9 + t * (len - .9), c = t < .1 ? .75 + t * 11 : 1.95 * (1 - .74 * t), tw = .55 * (1 - t), th = t < .1 ? .42 : .30 * (1 - .8 * t), bite = i > 2 && i < n ? rng() * .28 : 0, cs = Math.cos(tw), sn = Math.sin(tw), bend = -.9 * t * t;
    S.push([[-.30 * c, 0], [0, th], [.70 * c - bite, 0], [0, -th]].map(([x, z]) => [x * cs - z * sn, y + (broken && i === n ? rng() * 1.4 : 0), x * sn + z * cs + bend]));
  }
  const cells = (i) => (i === n - 2 || i === n - 4 ? RED : null);
  k.add(skinOf(S, cells), TIRED); return k.build({ ao: false, ground: null });
}
// four-point rings along y as flat panels
function skinOf(rings, mats) {
  const pos = [], nor = [], edge = [], out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), v = new THREE.Vector3(), M = rings[0].length;
  const quad = (p, m) => { a.fromArray(p[2]).sub(v.fromArray(p[0])); b.fromArray(p[3]).sub(v.fromArray(p[1])); a.cross(b).normalize(); for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); nor.push(a.x, a.y, a.z); edge.push(0, 0, 9, 9); out.push(m); } };
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < M; j++) quad([rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % M], rings[i][(j + 1) % M]], mats(i));
  quad([...rings[rings.length - 1]].reverse(), null); return { pos, nor, edge, mats: out };
}

/** The one that lost: mast folded at two thirds, the top hanging by its cable tray, nacelle in the sand. */
function brokenTurbine() {
  const k = new Kit(), y = 25; k.cyl(2.7, 2.5, 1.1, 14, ROCK, [0, .3, 0]); k.lathe([[0, .2], ...towerProfile(.2, y)], 14, PALE, undefined, undefined, false, { crease: .8 }); towerWear(k, y - 1);
  for (const h of [10, 20.5]) { const r = 1.75 - .75 * h / HUB; k.lathe([[r + .01, h - .14], [r + .09, h - .1], [r + .09, h + .1], [r + .01, h + .14]], 14, RUST); }
  const r = 1.75 - .75 * y / HUB; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283, l = .8 + (i * 7 % 5) * .55; k.hex([[Math.cos(a) * r - .3, y - .1, Math.sin(a) * r - .02], [Math.cos(a) * r + .3, y - .1, Math.sin(a) * r - .02], [Math.cos(a) * (r + .2) - .05, y + l, Math.sin(a) * (r + .3)], [Math.cos(a) * (r + .2) + .05, y + l, Math.sin(a) * (r + .3)], [Math.cos(a) * r - .3, y - .1, Math.sin(a) * r + .02], [Math.cos(a) * r + .3, y - .1, Math.sin(a) * r + .02], [Math.cos(a) * (r + .2) - .05, y + l, Math.sin(a) * (r + .3) + .04], [Math.cos(a) * (r + .2) + .05, y + l, Math.sin(a) * (r + .3) + .04]], i & 1 ? RUST : PALE, false, .01); }
  // the folded top leans down beside the stump
  const top = [1.2, y + .6, .8], foot = [8.5, 1.4, 11]; k.pipe([top, [3.2, y - 3, 3], foot], 1.12, PALE, false, 7, 12, { rad2: .95, cap: true });
  k.taper([2.3, 7.0], [2.0, 6.2], 2.3, PALE, [9.6, 1.0, 13.6], [.35, .5, .2]); k.lathe([[1.15, 0], [1.05, .7], [.7, 1.25], [0, 1.5]], 12, RED, [11.4, .4, 16.8], [1.9, .5, 0]);
  for (let i = 0; i < 4; i++) k.pipe([[.4 * i - .6, y, .9], [1.8 + i * .4, y - 6 - i * 2, 2.4 + i * .3], [2.4 + i * .8, y - 12 - i * 2.2, 2.6 + i]], .05, MAT.black, false, 6, 3);
  return k.build({ cell: .5 });
}

/** Lookout: a cab on four bent legs, tin roof, tyres, a lamp and a sandbag skirt. Local +z looks down the road. */
function watchpost() {
  const k = new Kit(), wood = MAT.wood, tin = paint('#7d5a34', .8, .9); for (const x of [-1.5, 1.5]) for (const z of [-1.5, 1.5]) k.bar([x * 1.25, -.4, z * 1.25], [x, 4.4, z], .12, RUST, false, 5);
  for (const z of [-1.6, 1.6]) { k.bar([-1.8, .8, z], [1.6, 3.8, z], .05, MAT.iron, false, 4); k.bar([1.8, .8, z], [-1.6, 3.8, z], .05, MAT.iron, false, 4); }
  for (let i = 0; i < 6; i++) brick(k, .60, .09, 3.7, wood, [-1.6 + i * .64, 4.4, 0]);
  for (const s of [-1, 1]) { brick(k, .07, 1.15, 3.4, s > 0 ? tin : paint('#4c6a72', .7, .9), [s * 1.7, 5.05, 0]); brick(k, 3.4, 1.0, .07, s > 0 ? paint('#9a3a1c', .7, .9) : wood, [0, 4.98, s * 1.7]); }
  for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) k.bar([x, 4.4, z], [x * .95, 7.0, z * .95], .07, RUST, false, 5);
  brick(k, 4.7, .06, 2.5, tin, [0, 7.35, 1.05], [.22, 0, .03]); brick(k, 4.6, .06, 2.5, RUST, [.1, 7.32, -1.15], [-.24, .03, 0]);
  k.ladder([-1.2, 0, -2.6], [-1.2, 5.4, -1.8], MAT.steel, { step: .5 }); k.lathe([[.30, 0], [.36, .3], [.32, .32]], 9, MAT.black, [1.2, 5.9, 1.75], [PI / 2, 0, 0]); k.lathe([[.29, 0], [0, .05]], 9, MAT.lamp, [1.2, 5.9, 1.95], [PI / 2, 0, 0]);
  k.bar([1.2, 5.5, 1.7], [1.2, 5.9, 1.8], .04, MAT.iron, false, 4); k.bar([-1.4, 7.2, -1.3], [-1.4, 10.4, -1.3], .04, MAT.iron, false, 4); for (let i = 0; i < 3; i++) k.bar([-1.4 - .6 + i * .1, 9 + i * .55, -1.3], [-1.4 + .6 - i * .1, 9 + i * .55, -1.3], .025, MAT.iron, false, 3);
  for (let i = 0; i < 11; i++) { const a = -2.4 + i * .48; k.ball(.42, { ...MAT.canvas }, [Math.sin(a) * 2.7, .22 + (i & 1) * .18, Math.cos(a) * 2.7], [0, a, 0], false, 7, .55); }
  k.ring(.42, .16, MAT.rubber, [1.86, 5.0, .7], [0, 0, PI / 2], false, 9, 4); return k.build({ cell: .18 });
}

/** Plank kicker: railway sleepers on trestles. Local z runs up the ramp from its foot; the top follows terrain.rampRise. */
function plankRamp(r, floor) {
  const k = new Kit(), rise = (a) => (a < r.blend ? r.m * a * a / (2 * r.blend) : r.m * (a - r.blend / 2)), top = (x, a) => floor(x, a) + rise(a), n = 26, rng = createRng('planks');
  for (let i = 0; i < n; i++) {
    const a = r.len * i / n + .02, b = r.len * (i + 1) / n - .03, w = r.hw + (rng() - .5) * .35, d = (rng() - .5) * .3, x0 = -w + d, x1 = w + d, t = .02;
    k.hex([[x0, top(x0, a) + t - .12, a], [x1, top(x1, a) + t - .12, a], [x0, top(x0, a) + t, a], [x1, top(x1, a) + t, a], [x0, top(x0, b) + t - .12, b], [x1, top(x1, b) + t - .12, b], [x0, top(x0, b) + t, b], [x1, top(x1, b) + t, b]], i % 9 === 4 ? RUST : MAT.wood, false, .015);
  }
  const L = r.len - .1; for (const x of [-r.hw + .5, 0, r.hw - .5]) k.hex([[x - .12, floor(x, 1) - .3, 1], [x + .12, floor(x, 1) - .3, 1], [x - .12, top(x, 2) - .1, 2], [x + .12, top(x, 2) - .1, 2], [x - .12, floor(x, L) - .3, L], [x + .12, floor(x, L) - .3, L], [x - .12, top(x, L) - .12, L], [x + .12, top(x, L) - .12, L]], MAT.wood, false, .02);
  for (let i = 0; i < 9; i++) { const x = -r.hw + (i + .5) * r.hw * 2 / 9; brick(k, r.hw * 2 / 9, .32, .05, i & 1 ? paint('#1b1512', .8, .3) : paint('#d9a02c', .7, .4), [x, top(x, r.len) - .14, r.len + .03]); }
  for (const sx of [-1, 1]) { const x = sx * (r.hw + .25), y0 = floor(x, .6), y1 = top(x, r.len); k.bar([x, floor(x, L) - .3, r.len - .3], [x, y1 + 2.2, r.len - .3], .08, RUST, false, 5); k.bar([x, y0 - .3, .6], [x, y0 + 1.5, .6], .07, RUST, false, 5); rope(k, { x, y: y0 + 1.4, z: .6 }, { x, y: y1 + 2.0, z: r.len - .3 }, .25, .025); }
  return k.build({ cell: .14 });
}

/** Weathered boulder: a displaced icosphere, flat-shaded by the rock material's own cracks. */
function boulder(seed, squash = .72) {
  const rng = createRng('rock' + seed), g = new THREE.IcosahedronGeometry(1, 2), P = g.attributes.position, v = new THREE.Vector3(), cuts = Array.from({ length: 7 }, () => new THREE.Vector4(rng() - .5, rng() * .9 - .25, rng() - .5, 0).normalize());
  for (const c of cuts) { const l = Math.hypot(c.x, c.y, c.z); c.set(c.x / l, c.y / l, c.z / l, .62 + rng() * .22); }
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); for (const c of cuts) { const d = v.x * c.x + v.y * c.y + v.z * c.z - c.w; if (d > 0) v.set(v.x - c.x * d, v.y - c.y * d, v.z - c.z * d); } v.y *= squash; P.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals(); return g;
}

/** Rock pinnacle, one unit tall: a skirt of rubble, fluted walls that keep their plan all the way up, two hard ledges and a flat broken top. */
function column(seed) {
  const rng = createRng('column' + seed), n = 16, m = 15, plan = Array.from({ length: m }, () => .74 + .46 * rng()), R = [], pos = [], lean = [(rng() - .5) * .5, (rng() - .5) * .5], ledge = [.36 + rng() * .1, .70 + rng() * .08];
  for (let i = 0; i <= n; i++) {
    const t = i / n, skirt = t < .26 ? 1 + (1 - t / .26) ** 1.6 * .85 : 1, wall = 1 - .22 * t + ledge.reduce((a, h) => a + (t > h - .05 && t < h + .02 ? .13 : t >= h + .02 && t < h + .12 ? -.05 : 0), 0), r = skirt * wall * (i === n ? .84 : 1);
    R.push(plan.map((p, j) => { const a = (j + .25 * Math.sin(j * 2.4)) / m * 6.283 + t * .12, q = r * (p + (rng() - .5) * (t < .26 ? .22 : .09)); return [Math.cos(a) * q + lean[0] * t * t, t + (rng() - .5) * (i === n ? .05 : .02), Math.sin(a) * q + lean[1] * t * t]; }));
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = R[i][j], b = R[i][(j + 1) % m], c = R[i + 1][(j + 1) % m], d = R[i + 1][j]; pos.push(...a, ...d, ...c, ...a, ...c, ...b); }
  for (let j = 1; j + 1 < m; j++) pos.push(...R[n][0], ...R[n][j + 1], ...R[n][j]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
}
/** Columns differ in height and girth, so normals are worked out after scaling: one fused mesh. */
function columns(list) {
  const kinds = [column(1), column(2), column(3)], P = []; const M = new THREE.Matrix4(), v = new THREE.Vector3();
  list.forEach((p, i) => { const a = kinds[i % 3].attributes.position; matrixOf({ ...p, sx: p.girth, sz: p.girth * .86, sy: p.tall, scale: 1 }, M); for (let q = 0; q < a.count; q++) { v.fromBufferAttribute(a, q).applyMatrix4(M); P.push(v.x, v.y, v.z); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); return toCreasedNormals(g, .62);
}

/** Tumbleweed: a ball of bent twigs. */
function weed(twigs = 44, seed = 'weed') {
  const k = new Kit(), rng = createRng(seed), twig = { c: 0x8a6538, r: 1, m: 0, w: 0 }, dark = { c: 0x5a3f22, r: 1, m: 0, w: 0 }, on = (u, a, r) => { const s = Math.sqrt(1 - u * u) * r; return [Math.cos(a) * s, u * r, Math.sin(a) * s]; };
  for (let i = 0; i < twigs; i++) { const u = rng() * 2 - 1, a = rng() * 6.283, b = a + .7 + rng() * 1.1, w = Math.max(-.95, Math.min(.95, u + rng() - .5)); k.pipe([on(u, a, .35 + rng() * .5), on((u + w) / 2, (a + b) / 2, .95 + rng() * .1), on(w, b, .6 + rng() * .4)], twigs > 20 ? .023 : .024, rng() < .6 ? twig : dark, false, twigs > 20 ? 4 : 3, 3); }
  return k.build({ ao: false, ground: null });
}
/** A dead thorn tree, 4 m, leaning with the wind. */
function deadTree() {
  const k = new Kit(), rng = createRng('thorn'), bark = { c: 0x5d4632, r: 1, m: 0, w: 0 }; const grow = (p, d, len, r, n) => {
    const m = [p[0] + d[0] * len * .5 + (rng() - .5) * .2, p[1] + d[1] * len * .5, p[2] + d[2] * len * .5 + (rng() - .5) * .2], e = [p[0] + d[0] * len + .12 * n, p[1] + d[1] * len, p[2] + d[2] * len]; k.pipe([p, m, e], r, bark, false, 3, n > 2 ? 6 : 4, { rad2: r * .55 });
    if (n > 0) for (let i = 0; i < (n > 2 ? 3 : 2); i++) { const a = rng() * 6.283, t = .5 + rng() * .5, q = new THREE.Vector3(d[0] + Math.cos(a) * t + .25, d[1] * .8, d[2] + Math.sin(a) * t).normalize(); grow(e, q.toArray(), len * (.62 + rng() * .2), r * .55, n - 1); } };
  grow([0, -.2, 0], [.12, 1, 0], 1.5, .17, 3); return k.build({ ao: false });
}

export default {
  id: 'overlook',
  build(ctx) {
    const { at, height, edge, rng, props, hazards, ramps, walls, mat, terrain } = ctx, group = new THREE.Group(); group.name = 'overlook';
    const add = (m) => { group.add(m); return m; }, of = (kind) => props.filter((p) => p.kind === kind);
    const kitMat = kitMaterial({ dust: .42, dirt: [.2, 5] }), rock = mat.makeRock({ color: '#b07a52', scale: 1.3, crack: 1 }), fixed = [];

    // ---- turbines
    const mills = of('turbine'), dead = of('turbine-broken')[0]; add(scatter(turbine(), kitMat, mills.map((p) => ({ ...p, y: p.y - .6 })))); add(new THREE.Mesh(brokenTurbine(), kitMat)).castShadow = true;
    { const m = group.children[1]; m.position.set(dead.x, dead.y - .6, dead.z); m.rotation.y = dead.yaw; m.scale.setScalar(dead.scale); m.receiveShadow = true; }
    const blades = []; mills.forEach((p, i) => { for (let b = 0; b < p.blades; b++) blades.push({ mill: i, a: b * PI * 2 / 3 }); });
    const rotor = add(scatter(blade(), kitMat, blades.map(() => ({ x: 0, y: 0, z: 0 })), {})); rotor.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rotor.name = 'blades';
    const B = new THREE.Matrix4(), R = new THREE.Matrix4(), T = new THREE.Matrix4(), base = mills.map((p) => matrixOf({ ...p, y: p.y - .6 }).multiply(T.makeTranslation(0, HUB, REACH)).clone());
    const spin = (t) => { blades.forEach((b, i) => { const p = mills[b.mill], gust = p.spin > 0 ? p.spin * t + .5 * Math.sin(t * .23 + b.mill) : p.phase + .14 * Math.sin(t * .5) * Math.sin(t * .17); rotor.setMatrixAt(i, B.copy(base[b.mill]).multiply(R.makeRotationZ(-(gust + p.phase + b.a)))); }); rotor.instanceMatrix.needsUpdate = true; };
    spin(0); rotor.computeBoundingSphere(); rotor.boundingSphere.radius += 22;

    // ---- things fused into one mesh: posts, poles, guard rail, ropes, ramp
    const post = watchpost(); for (const p of of('watchpost')) fixed.push({ g: post, at: { ...p, y: p.y - .1 } });
    for (const r of ramps) { const y = terrain.base(r.x, r.z); fixed.push({ g: plankRamp(r, rampFloor(r, terrain, y)), at: { x: r.x, y, z: r.z, yaw: r.yaw } }); }
    const pole = (() => { const k = new Kit(); k.bar([0, -.05, 0], [.03, .5, 0], .085, MAT.wood, false, 6); k.bar([.03, .5, 0], [0, 1, 0], .07, MAT.wood, false, 6); return k.build({ ao: false }); })();
    const poles = of('flagpole'), prayer = [], ropes = new Kit(); for (const p of poles) fixed.push({ g: pole, at: { ...p, y: p.y - .2, sy: p.h + .4, scale: 1 } });
    for (let i = 0; i + 1 < poles.length; i++) {
      const a = poles[i], b = poles[i + 1]; if (a.line !== b.line) continue;
      const A = new THREE.Vector3(a.x, a.y + a.h, a.z), C = new THREE.Vector3(b.x, b.y + b.h, b.z), L = A.distanceTo(C), sag = Math.min(1.3, L * .045), yaw = Math.atan2(-(C.z - A.z), C.x - A.x); rope(ropes, A, C, sag, .028);
      for (let d = .55, n = i * 2; d < L - .4; d += .62, n++) { if (rng() < .06) continue; const q = ropeAt(A, C, sag, d / L); prayer.push({ x: q.x, y: q.y, z: q.z, yaw, roll: -PI / 2, sx: .62 + rng() * .1, sy: .52, color: FLAGS[n % 5] }); }
    }
    // streamers from the first poles down to the ground
    for (const p of poles) if (p.line < 2 || p.line === 4) { const a = rng() * 6.283, A = new THREE.Vector3(p.x, p.y + p.h - .2, p.z), C = new THREE.Vector3(p.x + Math.cos(a) * 3.4, 0, p.z + Math.sin(a) * 3.4); C.y = height(C.x, C.z) + .1; if (edge(C.x, C.z) < 1.4 || Math.abs(C.y - p.y) > 2.5) continue; const L = A.distanceTo(C); rope(ropes, A, C, .2, .02); for (let d = .6, n = 0; d < L * .8; d += .55, n++) { const q = ropeAt(A, C, .2, d / L); prayer.push({ x: q.x, y: q.y, z: q.z, yaw: -a, roll: -PI / 2, sx: .4, sy: .36, color: FLAGS[n % 5] }); } }
    fixed.push({ g: ropes.build({ ao: false }), at: { x: 0, y: 0, z: 0 } });

    // ---- guard rail: old bonnets and road signs bolted to posts, with gaps where somebody did not brake
    const panels = [], stakes = []; for (const w of walls) if (w.kind === 'guard') for (let i = 0; i + 1 < w.pts.length; i++) {
      const a = w.pts[i], b = w.pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), yaw = Math.atan2(b.x - a.x, b.z - a.z); stakes.push({ x: a.x, y: height(a.x, a.z) - .2, z: a.z, yaw, roll: (rng() - .5) * .12 }); if (i === w.pts.length - 2) stakes.push({ x: b.x, y: height(b.x, b.z) - .2, z: b.z, yaw });
      const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, y = height(x, z), pitch = -Math.atan2(height(b.x, b.z) - height(a.x, a.z), L); panels.push({ x, y: y + .72, z, yaw, pitch, sz: L / 4 * 1.02, roll: (rng() - .5) * .08, color: ['#b8ab90', '#8f2f1c', '#b8ab90', '#4f7472', '#c0902c'][(rng() * 5) | 0] });
    }
    add(seenFrom(scatter((() => { const k = new Kit(), sheet = { c: 0xffffff, r: .6, m: 0, w: .6 }; k.add(wBeam(), sheet); return k.build({ ao: false, ground: null }); })(), kitMat, panels), 200));
    add(scatter((() => { const k = new Kit(); k.box(.22, 1.35, .22, MAT.wood, [.12, .6, 0]); k.box(.26, .12, .26, RUST, [.12, 1.28, 0]); return k.build({ cell: .1 }); })(), kitMat, stakes));

    // ---- stone: boulders, cairns, scree at the foot of the lip
    const stones = [[], []], cairn = []; for (const p of of('boulder')) stones[(rng() * 2) | 0].push({ ...p, y: p.y + p.scale * .22, pitch: rng() * .5 - .25 });
    for (const p of of('cairn')) { let y = p.y, w = .78 * p.scale; const n = 6 + ((rng() * 3) | 0); for (let i = 0; i < n; i++) { const h = w * (.46 + rng() * .16); cairn.push({ x: p.x + (rng() - .5) * .12 * w, y: y + h * .5, z: p.z + (rng() - .5) * .12 * w, yaw: rng() * 6.28, sx: w * (1 + rng() * .2), sy: h * .92, sz: w * (.86 + rng() * .2), roll: (rng() - .5) * .12, color: ['#d8c3a2', '#c9a27c', '#b98f6d', '#e6d6b8'][(rng() * 4) | 0] }); y += h * .86; w *= .80; } }
    for (let i = 0; i < 90; i++) { const s = 2436 + rng() * 246, p = at(s, at(s, 0).hw + 17 + rng() * 48), h = height(p.x, p.z), dy = Math.abs(height(p.x + 2, p.z) - h) + Math.abs(height(p.x, p.z + 2) - h); if (dy < 1.1 || edge(p.x, p.z) < 6) continue; const scale = .6 + rng() * rng() * 2.6; stones[(rng() * 2) | 0].push({ x: p.x, y: h + scale * .1, z: p.z, yaw: rng() * 6.28, pitch: rng() - .5, scale }); }
    { const m = add(new THREE.Mesh(columns(of('column').map((p) => ({ ...p, y: p.y - 1.2, tall: p.tall + 1.2 }))), mat.makeRock({ color: '#b98058', scale: 3.4, crack: 1.1, strata: .9 }))); m.castShadow = m.receiveShadow = true; m.name = 'columns'; }
    stones.forEach((list, i) => add(scatter(boulder(i + 1), rock, list))); add(seenFrom(scatter(boulder(7, .9), rock, cairn), 170));

    // ---- dry growth: thorn trees on the lip, tufts of brush
    const trees = []; for (const [s, lat, scale] of [[2446, 16.5, 1], [2494, 16, .8], [2549, 18.6, 1.15], [2588, 34, 1.2], [2648, 34, 1], [2668, 16, .75], [2538, -17, .9], [2412, 15, 1.05], [2428, -34, 1.1]]) { const p = at(s, lat); if (edge(p.x, p.z) > 2.5) trees.push({ x: p.x, y: height(p.x, p.z), z: p.z, yaw: rng() * 1.2 - .6, scale }); }
    add(scatter(deadTree(), kitMat, trees));
    const tufts = []; for (let i = 0; i < 130; i++) { const s = 2412 + rng() * 278, sg = rng() < .62 ? 1 : -1, p = at(s, sg * (at(s, 0).hw + 1.6 + rng() * rng() * 26)); if (edge(p.x, p.z) < 1.2 || (sg < 0 && s < 2506)) continue; const scale = .28 + rng() * .5; tufts.push({ x: p.x, y: height(p.x, p.z) + scale * .28, z: p.z, yaw: rng() * 6.28, sx: 1, sy: .62, sz: 1, scale, color: ['#d8b27a', '#b58d58', '#e2c48e'][(rng() * 3) | 0] }); }
    add(scatter(weed(13, 'tuft'), kitMat, tufts, { small: true, cast: false }));

    // ---- the lookout spot at the crest: somebody sat here every evening
    { const p = at(2566, 17.5), y = height(p.x, p.z), k = new Kit(), cloth = paint('#a8431c', .9, .4); k.box(.7, .09, .6, MAT.canvas, [0, .42, 0], [.1, 0, 0]); k.box(.7, .8, .08, MAT.canvas, [0, .82, -.36], [-.3, 0, 0]); for (const x of [-.34, .34]) { k.bar([x, 0, .34], [x, 1.2, -.55], .03, MAT.wood, false, 4); k.bar([x, 0, -.5], [x, .5, .34], .03, MAT.wood, false, 4); }
      k.bar([.9, 0, -.1], [1.0, 2.5, -.2], .035, MAT.iron, false, 4); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, b = (i + 1) / 8 * 6.283; k.chunk([[1.0, 2.5, -.2], [1.0, 2.5, -.2], [1.0, 2.54, -.2], [1.0, 2.54, -.2], [1.0 + Math.cos(a) * 1.4, 2.1, -.2 + Math.sin(a) * 1.4], [1.0 + Math.cos(b) * 1.4, 2.1, -.2 + Math.sin(b) * 1.4], [1.0 + Math.cos(a) * 1.4, 2.13, -.2 + Math.sin(a) * 1.4], [1.0 + Math.cos(b) * 1.4, 2.13, -.2 + Math.sin(b) * 1.4]], i & 1 ? cloth : MAT.bone); }
      k.drum(paint('#4c6a72', .7, .9), [-1.0, .42, .1], undefined, .29, .85, false, 9); k.lathe([[.05, 0], [.05, .2], [.02, .26], [.02, .32]], 6, { ...MAT.glass, c: 0x2f4a2c }, [-1.0, .85, .1]); fixed.push({ g: k.build({ cell: .08 }), at: { x: p.x, y: y - .03, z: p.z, yaw: p.yaw - PI * .62 } }); }
    { const m = add(new THREE.Mesh(fuse(fixed), kitMaterial({ dust: .4, dirt: [4, 9] }))); m.castShadow = m.receiveShadow = true; m.name = 'fixed'; }
    add(seenFrom(scatter(new THREE.PlaneGeometry(1, 1, 3, 1).translate(.5, 0, 0), mat.makeCloth({ color: '#ffffff', flutter: .42 }), prayer, { cast: true }), 210));

    // ---- tumbleweeds driven by the race
    const mine = hazards.filter((h) => h.type === 'tumble'), total = mine.reduce((a, h) => a + (h.count || 1), 0), rolling = add(scatter(weed(), kitMat, Array.from({ length: total }, () => ({ x: mine[0].path[0][0], y: -50, z: mine[0].path[0][1] })))); rolling.instanceMatrix.setUsage(THREE.DynamicDrawUsage); rolling.frustumCulled = false;
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler(); let live = null;
    return {
      group,
      update(dt, race) {
        spin(race.time);
        if (!live) live = race.hazards.filter((h) => h.zone === 'overlook' && h.type === 'tumble');
        let n = 0; for (const h of live) for (const q of h.items || []) { if (n >= total) break; const r = h.r * (.85 + .25 * (n % 3) / 2); P.set(q.x, q.y + r * .92, q.z); Q.setFromEuler(E.set(q.rolled / r, q.yaw, 0, 'YXZ')); rolling.setMatrixAt(n++, M.compose(P, Q, S.setScalar(r))); }
        if (n) rolling.instanceMatrix.needsUpdate = true;
      },
    };
  },
};

/** 4 m of pressed guard rail, W profile, dented. Length along z, face towards +x. */
function wBeam() {
  const prof = [[0, -.24], [.10, -.17], [.10, -.10], [.01, -.03], [.01, .03], [.10, .10], [.10, .17], [0, .24]], P = [], N = [], n = 4, a = new THREE.Vector3(), b = new THREE.Vector3(), v = new THREE.Vector3(), dent = [0, .05, -.07, .03, 0];
  const pt = (i, j) => [-(prof[j][0] + dent[i] * (1 - Math.abs(j - 3.5) / 5)), prof[j][1], -2 + 4 * i / n];
  for (let i = 0; i < n; i++) for (let j = 0; j < 7; j++) for (const flip of [0, 1]) { const q = flip ? [pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j)] : [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)]; a.fromArray(q[2]).sub(v.fromArray(q[0])); b.fromArray(q[3]).sub(v.fromArray(q[1])); a.cross(b).normalize(); for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...q[k]); N.push(a.x, a.y, a.z); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return g;
}
