// The four gas stations: one design (cantilevered scrap canopy, gravity pumps with glowing glass, a tall drop sign), four paint pots
// and one piece of local character each. A station costs three static draw calls plus its attendant.
import * as THREE from 'three';
import { Kit, MAT, paint, skin } from '../cars/kit.js';
import { kitMaterial } from '../cars/material.js';
import { createRng } from '../sim/rng.js';
import { clamp, smooth } from '../sim/noise.js';
import { BAYS, stationLayout, bayAt } from '../sim/stations.js';
import { dropPoints } from './art.js';
import { matrixOf, mergeKit, Faces, Glow, glowMaterial } from './build.js';
import { SceneLod } from './lod.js';

// Paint pots. The A/B/C values are keys: each station swaps them for its own colours after the shared geometry is built.
const A = 0x9c2c17, B = 0x8c8471, C = 0x4b5a58, SKIN = 0x7a4a2e;
const POTS = [
  [[A, 0x9c2c17], [B, 0x93896f], [C, 0x54636a]],                 // Last Chance: oxide red and bus grey
  [[A, 0xc98a16], [B, 0x5c5148], [C, 0x7d3a1c]],                 // Flare Gate: hazard yellow, soot, rust
  [[A, 0x2c6a66], [B, 0xc2a676], [C, 0x8a4a28]],                 // Dune Gate: sea green on bleached sand
  [[A, 0x2a3b4c], [B, 0xb9b2a2], [C, 0xb4451a]],                 // High Octane: night blue, aluminium, signal orange
];
const AMBER = '#ff9a1e', WARM = '#ffcf90', FREE = '#1dff9c';
const steel = paint('#3b3733', .6, .7), grey = paint('#80786a', .8, .45), pA = paint(A, .5, .62), pB = paint(B, .6, .7), pC = paint(C, .55, .7);

/** Corrugated sheet: w along z, d along x, lying flat. */
function corrugated(k, w, d, mat, p, r, pitch = .36, amp = .042) {
  const n = Math.max(2, Math.round(w / pitch)) * 2, top = [], bot = [];
  for (let i = 0; i <= n; i++) { const z = (i / n - .5) * w, y = (i & 1 ? amp : -amp); top.push([z, y]); bot.unshift([z, y - .022]); }
  const ring = (x) => [...top, ...bot].map(([z, y]) => [x, y, z]);
  k.add(skin([ring(-d / 2), ring(d / 2)], { caps: [false, false], crease: .3, seamI: [0, 1] }), mat, p, r);
}

function buildPump() {
  const k = new Kit(), glass = { x: 0, y0: 1.72, y1: 2.62, r: .185 };
  k.box(.95, .22, 1.05, grey, [0, .06, 0]); k.box(.74, .10, .84, steel, [0, .22, 0]);
  k.taper([.50, .62], [.44, .54], 1.22, pA, [0, .88, 0], undefined, false, .035);
  k.box(.03, .70, .40, pB, [-.262, .72, 0], [0, 0, -.022], false, .02);                             // service hatch
  k.rivets([-.285, .42, -.16], [-.285, .42, .16], 4, '-x'); k.rivets([-.272, 1.02, -.16], [-.272, 1.02, .16], 4, '-x');
  k.cyl(.17, .17, .06, 16, MAT.brass, [-.25, 1.29, 0], [0, 0, Math.PI / 2]); k.cyl(.145, .145, .02, 16, MAT.bone, [-.288, 1.29, 0], [0, 0, Math.PI / 2]);
  k.fine(() => k.bar([-.302, 1.29, 0], [-.302, 1.38, .07], .008, MAT.tail));
  k.taper([.50, .60], [.60, .70], .10, pB, [0, 1.54, 0]); k.cyl(.27, .24, .12, 14, MAT.brass, [0, 1.65, 0]);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2 + .3; k.bar([Math.cos(a) * .225, 1.68, Math.sin(a) * .225], [Math.cos(a) * .225, 2.66, Math.sin(a) * .225], .013, MAT.iron, false, 5); }
  k.ring(.225, .014, MAT.iron, [0, 2.17, 0], undefined, false, 14, 4); k.cyl(.27, .30, .08, 14, MAT.brass, [0, 2.69, 0]); k.lathe([[.29, 0], [.22, .10], [.07, .17], [.045, .25], [0, .27]], 14, pA, [0, 2.73, 0]);
  // the swan neck the hose hangs from, and its holster
  k.pipe([[.05, .50, .33], [.05, 1.6, .46], [-.02, 2.75, .46], [-.42, 3.02, .44], [-.86, 2.90, .42]], .036, MAT.iron, false, 10, 7); k.cyl(.05, .05, .10, 8, MAT.brass, [-.87, 2.85, .42]);
  k.box(.10, .24, .12, steel, [-.24, 1.02, .37], [0, 0, .25]); k.box(.05, .34, .05, steel, [.05, 1.0, .32]);
  k.patch(.22, .18, pC, [.02, .72, -.315], [-Math.PI / 2, 0, .1]);
  k.weld([-.23, 1.49, -.27], [-.23, 1.49, .27]);
  return { g: k.build({ ao: true, cell: .07, reach: .55 }), glass };
}

function buildCanopy() {
  const k = new Kit(), r = createRng('canopy'), roof = (x) => 5.86 - (x + 10.6) * .034, zs = [-13.2, 0, 13.2];
  for (const z of zs) {
    k.box(1.1, .55, 1.1, grey, [1.7, .02, z]); k.cyl(.30, .30, .06, 10, steel, [1.7, .32, z]); k.bolts([[1.93, .35, z - .0], [1.47, .35, z], [1.7, .35, z + .23], [1.7, .35, z - .23]], 'y', MAT.iron, .035);
    k.bar([1.7, -1.8, z], [1.7, 9.1, z], .15, pC, false, 12); k.cyl(.20, .20, .34, 12, steel, [1.7, 5.45, z]); k.ball(.18, MAT.brass, [1.7, 9.16, z], undefined, false, 10);
    const y = roof(-10.3) - .34, yb = roof(2.4) - .34; k.hex([[-10.3, y - .10, z - .07], [2.5, yb - .42, z - .10], [-10.3, y + .10, z - .07], [2.5, yb + .10, z - .10], [-10.3, y - .10, z + .07], [2.5, yb - .42, z + .10], [-10.3, y + .10, z + .07], [2.5, yb + .10, z + .10]], pC, false, .02);
    k.bar([1.7, 3.2, z], [-3.8, roof(-3.8) - .50, z], .075, steel, false, 8); k.box(.36, .36, .30, steel, [1.52, 3.25, z], [0, 0, .5]);
    for (const x of [-9.7, -5.0]) k.bar([1.62, 8.95, z], [x, roof(x) + .02, z], .024, MAT.iron, false, 5); k.bar([1.8, 8.95, z], [5.0, -.8, z + (z ? 0 : 1.6)], .028, MAT.iron, false, 5);
  }
  for (const x of [-10.2, -7.1, -4.0, -.9, 2.2]) k.bar([x, roof(x) - .16, -15.1], [x, roof(x) - .16, 15.1], .055, steel, false, 6);
  // the roof: ten sheets from ten different wrecks; one has blown away
  const mats = [pA, pB, pC, paint('#6f4a30', .85, .95), pB, pA, paint('#9a9180', .55, .8), pC];
  for (let i = 0; i < 10; i++) { if (i === 6) continue; const z = -13.65 + i * 3.03, d = 12.4 + r() * 1.3; corrugated(k, 3.2, d, mats[(i * 5 + 1) % 8], [-4.0 + (r() - .5) * .5, roof(-4) + .02 + (i & 1) * .045, z], [(r() - .5) * .012, (r() - .5) * .02, -.034]); }
  corrugated(k, 2.1, 4.6, paint('#6f4a30', .85, .95), [-6.6, roof(-6.6) + .09, 5.3], [0, .16, -.05]);
  for (let i = 0; i < 7; i++) { const z = -12 + i * 3.6 + r(), x = -9 + r() * 10; k.lathe([[.30, 0], [.32, .06], [.30, .16], [.18, .17], [.16, .06]], 12, MAT.rubber, [x, roof(x) + .06, z]); }   // tyres hold the sheets down
  // skirts: patchwork boards along the front, a big name board across the approach end and one over the road side
  for (let i = 0; i < 6; i++) { const z = -12.6 + i * 5.03, w = 4.7 + r() * .4, h = .78 + r() * .28; k.box(.07, h, w, [pB, pA, pC, pB, pC, pA][i], [-10.72 - r() * .05, 5.52, z], [0, (r() - .5) * .02, (r() - .5) * .06]); k.rivets([-10.79, 5.52 + h * .36, z - w * .44], [-10.79, 5.52 + h * .36, z + w * .44], 9, '-x', MAT.iron, .022); }
  k.box(12.2, 2.9, .10, pC, [-4.3, 7.35, -15.05]); for (const x of [-9.6, -6, -2.6, 1.0]) { k.bar([x, 5.6, -14.9], [x, 8.9, -14.9], .06, steel, false, 6); k.bar([x, 8.4, -14.85], [x, roof(x), -12.6], .04, steel, false, 5); }
  k.box(.10, 2.2, 8.6, pC, [-10.72, 7.15, 1.5]); for (const z of [-2, 1.5, 5]) { k.bar([-10.6, 5.5, z], [-10.6, 8.3, z], .055, steel, false, 6); k.bar([-10.55, 8.0, z], [-8.2, roof(-8.2), z], .035, steel, false, 5); }
  k.box(9.6, .95, .08, pB, [-5.2, 5.5, 15.12], [0, 0, .01]);
  // work lamps on cords
  for (const z of BAYS) for (const x of [-5.5]) { k.bar([x, 4.9, z], [x, roof(x) - .1, z], .014, MAT.black, false, 4); k.lathe([[.40, 0], [.36, .03], [.14, .24], [.07, .34], [0, .35]], 14, pA, [x, 4.62, z]); }
  k.pipe([[2.2, roof(2.2) - .2, -14], [2.2, 4.6, -13.6], [1.9, 3.8, -13.3], [1.87, .3, -13.25]], .05, MAT.copper, false, 8, 6);
  k.chain([-9.8, 5.35, -13.2], [-9.8, 5.35, -9.4], .5); k.chain([-9.8, 5.35, 9.0], [-9.8, 5.35, 13.0], .45);
  return k.build({ ao: true, cell: .34, reach: 2.4 });
}

const DROP_H = 5.6, DROP_Y = 14.9;
function buildMast() {
  const k = new Kit(), out = dropPoints(36);
  k.box(1.9, .8, 1.9, grey, [0, .1, 0]); k.truss([0, .2, 0], [0, 12.2, 0], .95, steel, { bay: 1.2, chord: .065, lace: .03, seg: 5 });
  for (const s of [-1, 1]) { k.plate(out.map(([a, b]) => [a * DROP_H * 1.10, b * DROP_H * 1.08]), .16, pA, [s * .20, DROP_Y, 0], false, .03); }
  for (const y of [13.2, 15.2, 16.8]) k.bar([-.2, y, 0], [.2, y, 0], .5, steel, false, 6);
  k.box(.34, 1.62, 4.3, pC, [0, 11.0, 0]); k.box(.28, .12, 4.5, MAT.iron, [0, 11.88, 0]); k.box(.28, .12, 4.5, MAT.iron, [0, 10.12, 0]);
  k.ladder([-.62, .4, 0], [-.62, 10.0, 0], MAT.iron, { side: [0, 0, 1] });
  for (const [x, z] of [[3.4, 2.6], [3.4, -2.6], [-2.2, 3.4]]) k.bar([0, 9.8, 0], [x, -.8, z], .022, MAT.iron, false, 4);
  k.box(.7, 1.0, .5, pB, [.72, 1.1, .1]); k.pipe([[.72, .7, .1], [.5, .3, .4], [.1, .1, .8], [-.6, .05, 1.8]], .035, MAT.rubber, false, 8, 6);
  return k.build({ ao: true, cell: .22, reach: 1.4 }).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2));
}

function buildTank() {
  const k = new Kit(); k.tank(1.28, 5.6, pB, [0, 2.75, 0], [Math.PI / 2, 0, 0], 26);
  for (const z of [-1.7, 1.7]) { k.arch([0, 2.75, z], 1.29, .07, .34, Math.PI * 1.08, Math.PI * 1.92, pC, false, { seg: 8 }); for (const x of [-.95, .95]) k.bar([x, -.8, z], [x * .98, 2.2, z], .09, pC, false, 7); k.bar([-.95, .3, z], [.95, 1.7, z], .045, steel, false, 5); }
  for (const z of [-2.0, 0, 2.0]) k.ring(1.295, .035, steel, [0, 2.75, z], [Math.PI / 2, 0, 0], false, 26, 4);
  k.ladder([-1.42, -.2, .4], [-1.20, 4.0, .4], MAT.iron, { side: [0, 0, 1] }); k.cyl(.36, .36, .22, 14, steel, [0, 4.08, -.6]); k.ring(.24, .025, paint('#b8301a', .5, .5), [0, 4.32, -.6], undefined, false, 14, 5); k.bar([0, 4.1, -.6], [0, 4.32, -.6], .03, MAT.iron);
  k.pipe([[0, 1.48, 2.2], [0, .8, 2.2], [-.6, .28, 2.3], [-4.2, .20, 2.4], [-8.4, .16, 2.2]], .085, MAT.copper, false, 14, 8); k.ring(.17, .022, paint('#b8301a', .5, .5), [0, 1.05, 2.42], [Math.PI / 2, 0, 0], false, 12, 4);
  k.patch(1.1, .8, pA, [-1.10, 3.4, -1.2], [0, 0, 1.02], false, { rivets: 5 });
  return k.build({ ao: true, cell: .16, reach: 1.2 });
}

function buildHut() {
  const k = new Kit(), w = 5.0, d = 3.2, h = 2.75;                  // w along z, d along x; the counter faces the pumps (-x)
  for (let i = 0; i < 4; i++) k.box(d + .3, .22, .5, MAT.wood, [0, -.05, -2 + i * 1.33]);
  k.box(d, .12, w, MAT.wood, [0, .14, 0]); k.box(.09, h, w, pC, [d / 2, h / 2 + .2, 0]); k.box(d, h, .09, pB, [0, h / 2 + .2, -w / 2]); k.box(d, h, .09, pA, [0, h / 2 + .2, w / 2]);
  k.box(.09, 1.05, 3.5, pB, [-d / 2, .72, -.75]); k.box(.09, .55, 3.5, pA, [-d / 2, 2.68, -.75]); k.box(.09, h, .22, pC, [-d / 2, h / 2 + .2, 1.1]); k.box(.09, h, .3, pC, [-d / 2, h / 2 + .2, 2.38]); k.box(.55, .08, 3.7, MAT.wood, [-d / 2 - .12, 1.29, -.75]);
  k.box(.06, 2.1, 1.0, MAT.wood, [-d / 2 - .35, 1.26, 1.95], [0, .85, 0]);
  corrugated(k, w + .8, d + 1.5, paint('#6f4a30', .85, .95), [-.35, h + .42, 0], [0, 0, .07]); corrugated(k, 3.7, 1.3, pA, [-d / 2 - .72, 2.42, -.75], [0, 0, .30]);
  for (const z of [-2.5, 1.0]) k.bar([-d / 2 - .05, 2.0, z], [-d / 2 - 1.2, 2.18, z], .025, MAT.iron);
  k.pipe([[.8, 2.9, -1.6], [.8, 4.0, -1.6], [.95, 4.4, -1.5]], .09, MAT.rust, false, 6, 8); k.lathe([[.17, 0], [.03, .14], [0, .15]], 8, MAT.rust, [.98, 4.5, -1.48]);
  k.box(.5, .42, .5, steel, [-.9, 1.55, -1.7]); k.drum(pA, [-d / 2 - .62, .42, 2.95]); k.drum(paint('#6f4a30', .85, .95), [-d / 2 - .1, .42, 3.5]); k.box(.9, .5, 1.5, MAT.wood, [-d / 2 - 1.5, .25, -2.4]);
  k.lathe([[.34, 0], [.36, .1], [.34, .22], [.2, .22], [.18, .1]], 14, MAT.rubber, [-d / 2 - .8, 0, 1.0]); k.lathe([[.34, 0], [.36, .1], [.34, .22], [.2, .22], [.18, .1]], 14, MAT.rubber, [-d / 2 - .76, .22, 1.05]);
  return k.build({ ao: true, cell: .15, reach: 1.1 });
}

const buildDrum = () => { const k = new Kit(); k.drum(pA, [0, .44, 0], undefined, .30, .88); return k.build({ cell: .1, reach: .5 }); };
const buildKerb = (mat) => { const k = new Kit(); k.taper([.86, 2.16], [.66, 2.10], .17, mat, [0, .045, 0], undefined, false, .03); return k.build({ ao: false }); };
function buildRail(len) { const k = new Kit(); for (const y of [.42, .72]) k.bar([0, y, 0], [0, y, len], .05, paint('#c98a16', .5, .75), false, 7); for (const t of [.33, .67]) k.bar([0, -.4, len * t], [0, .74, len * t], .055, steel, false, 6); return k.build({ ao: false }); }
const buildNozzle = () => { const k = new Kit(); k.bar([0, 0, 0], [0, 0, .20], .032, MAT.black, false, 7); k.pipe([[0, 0, .20], [0, .01, .30], [0, -.06, .42]], .02, MAT.brass, false, 5, 6); k.box(.03, .10, .14, MAT.black, [0, -.07, .08]); return k.build({ ao: false }); };

/** The attendant: duster coat, apron, gas mask, a hubcap for a hat. Two pieces so the arm can work. */
function buildAttendant() {
  const k = new Kit(), coat = paint(A, .95, .2), dark = MAT.leather;
  for (const s of [-1, 1]) { k.box(.13, .12, .30, MAT.black, [s * .12, .06, .04]); k.cyl(.085, .10, .30, 8, MAT.black, [s * .12, .25, 0]); }
  k.lathe([[.31, .22], [.285, .55], [.235, .95], [.24, 1.15], [.265, 1.38], [.20, 1.50], [.09, 1.56]], 12, coat, [0, 0, 0], [0, 0, 0]);
  k.box(.32, .74, .04, dark, [0, .72, .265], [-.10, 0, 0], false, .015); k.box(.05, .05, .52, MAT.iron, [0, 1.0, 0]); k.ring(.245, .022, dark, [0, 1.0, 0], undefined, false, 14, 4);
  k.pipe([[.25, 1.40, 0], [.36, 1.18, .04], [.33, .95, .14], [.26, .90, .20]], .068, coat, false, 6, 7, { cap: true }); k.ball(.055, MAT.black, [.25, .89, .22]);
  k.box(.18, .22, .12, MAT.canvas, [.27, .82, -.10]); k.cyl(.07, .07, .30, 8, MAT.brass, [-.16, 1.22, -.27]); k.cyl(.07, .07, .30, 8, MAT.brass, [.03, 1.22, -.28]);
  k.ball(.135, paint(SKIN, .8, .1), [0, 1.68, 0], undefined, false, 12, 1.12); k.cyl(.055, .065, .12, 10, MAT.black, [0, 1.62, .155], [Math.PI / 2, 0, 0]); k.cyl(.042, .042, .06, 8, MAT.brass, [0, 1.62, .23], [Math.PI / 2, 0, 0]);
  for (const s of [-1, 1]) { k.cyl(.045, .045, .05, 10, MAT.brass, [s * .058, 1.72, .125], [Math.PI / 2, 0, 0]); k.cyl(.033, .033, .012, 10, { ...MAT.lamp, c: 0xffb040 }, [s * .058, 1.72, .156], [Math.PI / 2, 0, 0]); }
  k.lathe([[.34, 0], [.33, .025], [.17, .05], [.15, .11], [.06, .15], [0, .155]], 16, MAT.chrome, [0, 1.79, 0], [.06, 0, .05]); k.lathe([[0, 0], [.33, .004], [.33, .012], [0, .02]], 16, MAT.black, [0, 1.785, 0], [.06, 0, .05]);
  const body = k.build({ ao: true, cell: .06, reach: .4 }), a = new Kit();                        // right arm, pivot at the shoulder, pointing down
  a.pipe([[0, 0, 0], [-.05, -.24, .02], [-.02, -.46, .10]], .066, coat, false, 6, 7, { cap: true }); a.ball(.055, MAT.black, [-.015, -.51, .12]); a.box(.16, .012, .20, paint('#c8b48c', .95, .2), [-.02, -.60, .13], [.5, .2, .2]);
  return { body, arm: a.build({ ao: false }) };
}

// ---------------------------------------------------------------- local character
function character(id, k) {
  if (id === 0) {                                                  // Last Chance: a wall of crushed cars
    const r = createRng('cubes'), col = ['#7d2a1a', '#3c5560', '#8a7a52', '#4c4a46', '#6b3018', '#5a6a4c'];
    for (let i = 0; i < 9; i++) { const y = i < 5 ? .6 : i < 8 ? 1.78 : 2.95, z = (i < 5 ? i * 1.5 - 3 : i < 8 ? (i - 5) * 1.5 - 1.5 : 0) + (r() - .5) * .2; k.taper([1.3, 1.36], [1.2, 1.3, (r() - .5) * .2, 0], 1.14, paint(col[i % 6], .7, .95), [(r() - .5) * .25, y, z], [0, (r() - .5) * .25, (r() - .5) * .06], false, .07); for (let j = 0; j < 4; j++) k.box(.02, .10, 1.2, MAT.iron, [-.66, y - .4 + j * .25, z], [(r() - .5) * .1, 0, 0]); }
  } else if (id === 1) {                                           // Flare Gate: its own little flare
    k.cyl(.55, .42, .7, 12, grey, [0, .2, 0]); k.bar([0, .3, 0], [0, 8.6, 0], .16, MAT.rust, false, 10); for (const y of [2.6, 5.2, 7.6]) k.ring(.20, .04, steel, [0, y, 0], undefined, false, 12, 4); k.lathe([[.16, 0], [.34, .35], [.36, .7], [.30, .7], [.2, .3]], 12, { ...MAT.iron, heat: .8 }, [0, 8.5, 0]);
    for (const a of [0, 2.1, 4.2]) k.bar([0, 6.6, 0], [Math.cos(a) * 2.6, -.4, Math.sin(a) * 2.6], .02, MAT.iron, false, 4); k.pipe([[0, 1.0, .1], [0, .9, 1.1], [0, .3, 2.0], [-.4, .15, 5.5]], .09, MAT.copper, false, 10, 7); k.ring(.2, .025, paint('#b8301a'), [0, 1.2, .55], [Math.PI / 2, 0, 0], false, 12, 4);
  } else if (id === 2) {                                           // Dune Gate: three ribs from the dunes, planted as a gate
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const z = i * 2.3 - 2.3, g = 1 - .13 * i; k.pipe([[s * 3.1 * g, -1.0, z], [s * 3.5 * g, 2.2 * g, z + .1], [s * 2.7 * g, 4.9 * g, z - .1], [s * .7 * g, 6.5 * g, z - .3]], .30 * g, MAT.bone, false, 12, 9, { rad2: .07, cap: true }); }
    k.box(1.2, .06, 1.5, MAT.wood, [0, 5.6, -2.3], [.1, 0, .05]);
  } else {                                                         // High Octane: whirligig mast (the rotor is animated)
    k.truss([0, -.4, 0], [0, 9.2, 0], .7, steel, { bay: .95, chord: .05, lace: .022 }); k.box(.5, .5, 1.5, pC, [0, 9.55, 0]); k.box(.04, 1.0, 1.3, pA, [0, 9.7, -1.4]); for (const a of [.5, 2.6, 4.7]) k.bar([0, 7.4, 0], [Math.cos(a) * 3, -.5, Math.sin(a) * 3], .02, MAT.iron, false, 4);
  }
}
const CHARACTER_AT = [[7.6, 9.5], [8.6, 9.0], [7.4, 9.8], [8.2, 9.6]];   // local x, z
function buildRotor() { const k = new Kit(); for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; k.hex([[-.10, .3, 0], [.10, .3, .05], [-.26, 1.9, 0], [.26, 1.9, .16], [-.10, .3, .02], [.10, .3, .07], [-.26, 1.9, .02], [.26, 1.9, .18]].map(([x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z]), i % 2 ? pA : pB, false, .01); } k.cyl(.22, .16, .4, 12, MAT.brass, [0, 0, .05], [Math.PI / 2, 0, 0]); return k.build({ ao: false }); }

/**
 * The canopy keeps the sun out, so its lamps must do some work: four warm lamps and four glowing pumps, worked out in the station's
 * own space inside the shader. Real point lights would cost every material of the scene.
 */
function lampLit(m) {
  const inner = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m), at = (x, y) => BAYS.map((z) => `vec3(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`);
  m.onBeforeCompile = (s, r) => {
    inner.call(m, s, r);
    const one = (p, c, k) => `{ vec3 l = ${p} - vOP; float d2 = dot(l, l); totalEmissiveRadiance += diffuseColor.rgb * ${c} * (0.25 + 0.75 * max(dot(vON, l) * inversesqrt(d2 + 1e-3), 0.0)) * smoothstep(-0.9, 0.5, l.y) * ${k} / (1.0 + d2 * 0.22); }`;
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', `if (vOP.x < 12.0 && vOP.y < 6.6) {\n${[...at(-5.5, 4.5).map((p) => one(p, 'vec3(1.0, 0.68, 0.36)', '5.5')), ...at(-0.55, 2.2).map((p) => one(p, 'vec3(1.0, 0.46, 0.10)', '2.2'))].join('\n')}\n}\n#include <lights_physical_fragment>`);
  };
  m.customProgramCacheKey = () => key() + '|lamps'; return m;
}

/**
 * @param {{ scene, track, terrain, mat, signs: THREE.Material, cables }} o  cables: see cables.js; the hoses are drawn there
 * @returns {{ group: THREE.Group, update(dt, race): void, dispose(): void }}
 */
export function* buildStations({ track, terrain, mat, signs, cables }) {
  const group = new THREE.Group(); group.name = 'stations';
  const pump = buildPump(); yield; const canopy = buildCanopy(); yield; const mast = buildMast(); yield;
  const tank = buildTank(), hut = buildHut(); yield;
  const drum = buildDrum(), kerb = buildKerb(grey), rail = buildRail(7), man = buildAttendant(), rotor = buildRotor(); yield;
  const metal = lampLit(kitMaterial({ dust: .44, dirt: [.02, .75] })), list = [], p = {};
  const ground = (q) => ({ ...q, y: terrain.ground(q.x, q.z) });

  for (const st of track.stations) {
    const L = stationLayout(track, st), o = ground(L.origin), root = new THREE.Group(); root.name = `station ${st.id}`;
    root.position.set(o.x, o.y, o.z); root.rotation.y = o.yaw; root.updateMatrixWorld(true);
    const tint = POTS[st.id], parts = [], put = (g, q, extra) => parts.push({ g, m: matrixOf(ground(q), o), tint, ...extra }), faces = new Faces(), glow = new Glow();
    const local = (q) => new THREE.Vector3(q.x, terrain.ground(q.x, q.z), q.z).applyMatrix4(matrixOf(o).invert());

    L.pumps.forEach((q, i) => {
      put(pump.g, q); const m = matrixOf(ground(q), o), v = new THREE.Vector3(0, (pump.glass.y0 + pump.glass.y1) / 2, 0).applyMatrix4(m);
      glow.add(new THREE.CylinderGeometry(pump.glass.r, pump.glass.r, pump.glass.y1 - pump.glass.y0, 14, 1, true), AMBER, 1.7, 'fuel', i, v.toArray());
      faces.quad('n' + (i + 1), .26, .26, [-.292, 1.0, 0], [0, -Math.PI / 2, 0], { matrix: m });
      // the bay says free or taken twice (colour and pulse): a lamp on the pump and two light strips in the ground
      const c = track.at(st.s + BAYS[i], L.pumps[i].lat + 5.5), f = matrixOf(ground(c), o), bar = () => { for (const s of [-1, 1]) glow.add(new THREE.BoxGeometry(.12, .035, 4.6, 1, 1, 6), FREE, 2.4, 'bay', i, [0, 0, 0]).parts.at(-1).applyMatrix4(new THREE.Matrix4().makeTranslation(s * 3.55, .045, 0)).applyMatrix4(f); };
      bar();
      const top = new THREE.Vector3(0, 3.12, 0).applyMatrix4(m); glow.add(new THREE.SphereGeometry(.13, 10, 8), FREE, 3.4, 'bay', i, top.toArray());
      if (i < 3) { const a = local(q), b = local(L.pumps[i + 1]), d = b.clone().sub(a), len = d.length(); parts.push({ g: rail, m: new THREE.Matrix4().compose(a.clone().addScaledVector(d, .55 / len), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d.clone().normalize()), new THREE.Vector3(1, 1, (len - 1.1) / 7)), tint }); }
    });
    parts.push({ g: canopy, m: null, tint });
    faces.quad('st' + st.id, 11.6, 2.62, [-4.3, 7.35, -15.115], [0, Math.PI, 0]); faces.quad('st' + st.id, 8.3, 2.0, [-10.785, 7.15, 1.5], [0, -Math.PI / 2, 0]);
    faces.quad('hazard', 9.3, .82, [-5.2, 5.5, 15.175]); for (const z of [-12.6, 2.5]) faces.quad('hazard', 4.5, .66, [-10.83, 5.52, z], [0, -Math.PI / 2, 0]);
    // bulbs run round the name board; lamps hang over the bays
    const ring = []; for (let x = -10.2; x <= 1.7; x += .85) ring.push([x, 8.86]); for (let y = 8.4; y > 6; y -= .85) ring.push([1.72, y]); for (let x = 1.7; x >= -10.2; x -= .85) ring.push([x, 5.86]); for (let y = 6.3; y < 8.6; y += .85) ring.push([-10.3, y]);
    ring.forEach(([x, y], i) => glow.add(new THREE.SphereGeometry(.075, 6, 5), WARM, 4.5, 'chase', i / 7, [x, y, -15.16]));
    for (const z of BAYS) glow.add(new THREE.CircleGeometry(.30, 14), WARM, 5.5, 'steady', 0, [-5.5, 4.66, z], [Math.PI / 2, 0, 0]);
    // kerb between road and lane, broken where cars come in and out
    for (let i = 0; i < 20; i++) { const a = -21.5 + i * 2.26, q = track.at(st.s + a, 0, undefined, p), lat = -(q.hw + .62); const at = track.at(st.s + a, lat); put(kerb, at); faces.quad(i & 1 ? 'kerbB' : 'kerbA', 2.06, .62, [0, .138, 0], [-Math.PI / 2, 0, Math.PI / 2], { matrix: matrixOf(ground(at), o) }); }
    // tall sign, seen from both directions
    const mm = matrixOf(ground(L.mast), o); parts.push({ g: mast, m: mm, tint }); const outline = dropPoints(48);
    for (const s of [-1, 1]) {
      const put2 = (g, col, gain, fx, k) => glow.add(g, col, gain, fx, k).parts.at(-1).applyMatrix4(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI)).applyMatrix4(mm);
      const shape = (h, dy = 0) => new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a * h, b * h + dy))), face = shape(DROP_H * .94); face.holes.push(new THREE.Path(shape(DROP_H * .44, -DROP_H * .13).getPoints()));
      put2(new THREE.ShapeGeometry(face, 1).translate(0, DROP_Y, .30), AMBER, 1.9, 'neon', st.id);
      put2(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline.map(([a, b]) => new THREE.Vector3(a * DROP_H * 1.04, DROP_Y + b * DROP_H * 1.02, .34)), true), 60, .085, 5, true), '#fff0c8', 4.2, 'neon', st.id + .5);
      faces.quad('fuel', 4.05, 1.5, [0, 11.0, .18], [0, 0, 0], { matrix: new THREE.Matrix4().multiplyMatrices(mm, new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI)) });
    }
    put(tank, L.tank); put(hut, L.hut); const hm = matrixOf(ground(L.hut), o);
    faces.quad('price', 1.0, 1.25, [-1.66, 1.75, 2.38], [0, -Math.PI / 2, 0], { matrix: hm }); faces.quad('drop', .9, 1.1, [-1.33, 2.8, .1], [0, -Math.PI / 2, 0], { matrix: matrixOf(ground(L.tank), o) });
    glow.add(new THREE.PlaneGeometry(3.3, 1.0), WARM, 1.1, 'steady', 0).parts.at(-1).applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-1.0, 1.85, -.75)).applyMatrix4(hm);
    L.drums.forEach((q, i) => put(drum, { ...q, yaw: q.yaw + i * 1.7 }, i & 1 ? { tint: [[A, tint[2][1]]] } : null));
    const own = new Kit(); character(st.id, own); const [cx, cz] = CHARACTER_AT[st.id], cw = new THREE.Vector3(cx, 0, cz).applyMatrix4(matrixOf(o)), spot = { x: cw.x, z: cw.z, yaw: o.yaw }; put(own.build({ cell: .2, reach: 1.2 }), spot); const cp = local(spot);

    const solid = new THREE.Mesh(mergeKit(parts), metal); solid.castShadow = solid.receiveShadow = true; solid.name = 'station metal';
    const signage = new THREE.Mesh(faces.build(), signs); signage.receiveShadow = true; signage.name = 'station signs';
    solid.userData.far = signage.userData.far = 460;                                               // beyond that the lit drop is all you can make out
    const light = new THREE.Mesh(glow.build(), glowMaterial()); light.name = 'station glow'; root.add(solid, signage, light);
    if (st.id === 1 && mat.makeFire) { const f = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat.makeFire({ heat: 7 })); f.scale.set(1.5, 2.9, 1); f.position.set(cp.x, cp.y + 10.3, cp.z); f.userData.dynamic = true; root.add(f); }
    let spin = null; if (st.id === 3) { spin = new THREE.Mesh(rotor, metal); spin.position.set(cp.x, cp.y + 9.55, cp.z + .82); spin.castShadow = true; spin.userData.dynamic = true; root.add(spin); }
    // the attendant waits between the middle pumps
    const guy = new THREE.Group(), tintedBody = mergeKit([{ g: man.body, tint }]), tintedArm = mergeKit([{ g: man.arm, tint }]), body = new THREE.Mesh(tintedBody, metal), arm = new THREE.Mesh(tintedArm, metal); body.castShadow = arm.castShadow = true; arm.position.set(-.25, 1.40, 0); body.add(arm); guy.add(body); guy.userData.dynamic = true; root.add(guy);

    const inv = matrixOf(o).invert(), hoses = L.pumps.map((q) => { const m = matrixOf(ground(q)), tip = new THREE.Vector3(-.87, 2.80, .42).applyMatrix4(m), rest = new THREE.Vector3(-.36, 1.02, .38).applyMatrix4(m); return { tip, rest, id: cables.add({ radius: .034, color: 0x17130f }), end: rest.clone(), k: 0, car: -1, swing: 0, vel: 0 }; });
    list.push({ st, root, u: light.material.userData.u, hoses, guy, body, arm, spin, inv, bays: [-1, -1, -1, -1], z: 0, face: Math.PI, walk: 0, near: L.pumps.map(local) });
    group.add(new SceneLod(root)); yield;
  }

  const port = new THREE.Vector3(), t = new THREE.Vector3(), nozzle = buildNozzle(); let time = 0;
  const heads = new THREE.InstancedMesh(nozzle, metal, 16), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), fwd = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1); heads.frustumCulled = false; heads.castShadow = false; heads.userData.dynamic = true; heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(heads);
  return {
    group,
    update(dt, race) {
      time += dt; let h = 0;
      for (const S of list) {
        S.bays.fill(-1); let work = -1;
        for (const c of race.cars) { if (c.station !== S.st.id || c.finished) continue; const b = bayAt(track, S.st, c.s); if (c.speed < 9 && (S.bays[b] < 0 || c.pumping)) S.bays[b] = c.i; if (c.pumping && work < 0) work = b; }
        for (let b = 0; b < 4; b++) {
          const o = S.hoses[b], who = S.bays[b], c = who >= 0 ? race.cars[who] : null, on = c && c.pumping ? 1 : 0, bay = S.u.uBay.value.getComponent(b), fl = S.u.uPump.value.getComponent(b);
          S.u.uBay.value.setComponent(b, bay + ((c ? 1 : 0) - bay) * Math.min(1, dt * 9)); S.u.uPump.value.setComponent(b, fl + (on - fl) * Math.min(1, dt * 5));
          if (c) { const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw); port.set(c.x + cs * 1.02 - sn * 1.25, c.y + .82, c.z - sn * 1.02 - cs * 1.25); }     // filler cap: left flank, behind the seat
          const goal = on, before = o.k; o.k = clamp(o.k + (goal ? dt / .42 : -dt / .55), 0, 1); if (o.k > 0 && before === 0) o.vel = 3;
          const e = smooth(0, 1, o.k); if (c || o.k > 0) { if (c) o.last = (o.last || new THREE.Vector3()).copy(port); if (o.last) { t.copy(o.rest).lerp(o.last, e); t.y += Math.sin(e * Math.PI) * .55; o.end.copy(t); } } else o.end.copy(o.rest);
          o.vel += (-o.swing * 26 - o.vel * 1.6) * dt; o.swing += o.vel * dt;
          cables.set(o.id, o.tip, o.end, .22 + .75 * e + .04 * Math.sin(time * 1.3 + b * 2), .05 * Math.sin(time * .9 + b) + o.swing * .10);
          dir.subVectors(o.end, o.tip).setY(0); if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0); dir.normalize(); dir.y = o.k > .5 ? -.25 : -1.6; dir.normalize(); q4.setFromUnitVectors(fwd, dir); heads.setMatrixAt(h++, m4.compose(o.end, q4, one));
        }
        if (S.spin) S.spin.rotation.z += dt * (2.1 + Math.sin(time * .37) * .9);
        // attendant: jogs to the car being filled, points the way when nobody is
        const target = work >= 0 ? S.near[work].z - 1.5 : 1.75 * Math.sin(time * .11), gap = target - S.z, step = clamp(gap, -2.8 * dt, 2.8 * dt), moving = Math.abs(gap) > .06; S.z += step; S.walk = clamp(S.walk + (moving ? dt : -dt) * 5, 0, 1);
        const n = S.near, i = S.z < n[1].z ? 0 : S.z < n[2].z ? 1 : 2, f = clamp((S.z - n[i].z) / (n[i + 1].z - n[i].z), 0, 1), gy = n[i].y + (n[i + 1].y - n[i].y) * f, gx = n[i].x + (n[i + 1].x - n[i].x) * f, bob = Math.abs(Math.sin(time * 9)) * S.walk;
        S.guy.position.set(gx - .62, gy + bob * .05, S.z); const want = moving ? (gap > 0 ? 0 : Math.PI) : work >= 0 ? -Math.PI / 2 : Math.PI + .5 * Math.sin(time * .4); let da = want - S.face; da -= Math.round(da / (Math.PI * 2)) * Math.PI * 2; S.face += da * Math.min(1, dt * 8);
        S.guy.rotation.y = S.face; S.body.rotation.z = Math.sin(time * 9) * .07 * S.walk + Math.sin(time * 1.3) * .015; S.body.rotation.x = S.walk * .10 + (work >= 0 && !moving ? .10 : 0);
        const wave = work >= 0 ? -.95 + Math.sin(time * 14) * .10 : -2.4 + Math.sin(time * 5.2) * .45; S.arm.rotation.x += ((moving ? Math.sin(time * 9) * .7 : wave) - S.arm.rotation.x) * Math.min(1, dt * 7);
      }
      heads.instanceMatrix.needsUpdate = true;
    },
    dispose() { group.traverse((o) => o.geometry?.dispose()); metal.dispose(); group.removeFromParent(); },
  };
}
