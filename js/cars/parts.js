// Bigger assemblies made with kit.js: tyres and rims, V8s, drivers, lamps, jerrycans. Good for wrecks and scrap piles too.
import * as THREE from 'three';
import { KIND, MAT, block, skin } from './kit.js';

const P = Math.PI, H = P / 2;

/** Bones of a car with n wheels. Wheel i has HUB + i (travel), HUB + n + i (travel and steer) and HUB + 2n + i (also spins). */
export const BONE = { BODY: 0, ENGINE: 1, DRIVER: 2, HEAD: 3, STEER: 4, LOOSE: 5, HUB: 6 };

const RUBBER = { ...MAT.rubber, k: KIND.TYRE }, SPIN = (m) => ({ ...m, k: KIND.SPIN });

function join(list) { const o = { pos: [], nor: [], edge: [] }; for (const r of list) { for (const v of r.pos) o.pos.push(v); for (const v of r.nor) o.nor.push(v); for (const v of r.edge) o.edge.push(v); } return o; }

/**
 * A wheel with its axle along x, centred at [x, y, z]. side = +1 when the outer face looks to +x, -1 for -x.
 * R radius over the lugs' feet, W width, rr rim radius.
 * tread: 'chevron' | 'block' | 'paddle' | 'tractor' | 'rib'.  rim: 'steel' | 'spoke' | 'wire' | 'truck' | 'moon'.
 */
export function wheel(k, { x, y, z, R, W, rr, side = 1, tread = 'chevron', rim = 'steel', metal = MAT.steel, accent = MAT.iron, spikes = 0, lug, flat = 0 }) {
  const h = W / 2, was = k.spin; k.spin = true;
  const pt = (lx, r, a) => { const s = Math.sin(a), y0 = y + s * r; return [x + side * lx, flat && s < -.7 ? Math.max(y0, y - R + flat) : y0, z + Math.cos(a) * r]; };
  const turn = (prof, seg, opt) => skin(prof.map(([r, lx]) => [...Array(seg)].map((_, j) => pt(lx, r, j / seg * P * 2))), { caps: [false, false], crease: .75, seamI: 'auto', ...opt }), FACE = { face: [side, 0, 0] }, INNER = { face: [-side, 0, 0] };
  const radial = (g, all) => { for (let i = 0; i < g.pos.length / 3; i++) { const dy = g.pos[i * 3 + 1] - y, dz = g.pos[i * 3 + 2] - z, r = Math.hypot(dy, dz) || 1, on = all || r > R * .97; g.edge[i * 4] = on ? dy / r : 0; g.edge[i * 4 + 1] = on ? dz / r : 0; g.edge[i * 4 + 2] = g.edge[i * 4 + 3] = 9; } return g; };

  // carcass with a bulging sidewall
  k.add(radial(turn([[rr, -h * .80], [rr + .025, -h * .93], [(rr + R) / 2, -h * 1.0], [R * .93, -h * .93], [R, -h * .74], [R * 1.008, 0], [R, h * .74], [R * .93, h * .93], [(rr + R) / 2, h * 1.0], [rr + .025, h * .93], [rr, h * .80]], 26)), RUBBER);
  k.fine(() => k.add(radial(turn([[(rr + R) / 2 + .03, h * 1.0], [(rr + R) / 2 + .018, h * 1.03], [(rr + R) / 2 + .006, h * 1.0]], 26)), RUBBER));   // moulded ring on the sidewall

  // lugs: each a skewed block between two arcs
  const lugs = [], add = (a, da, x0, x1, skew, tall, foot = .10) => {
    const c = []; for (let i = 0; i < 8; i++) { const s = i & 1, up = i & 2, f = i & 4, sq = up ? .80 : 1, lx = s ? x1 : x0; c.push(new THREE.Vector3(...pt(lx, up ? R + tall : R * (1 - foot * .3) - Math.abs(lx) / h * .035, a + (s ? skew : 0) + (f ? .5 : -.5) * da * sq))); }
    lugs.push(block(c));
  };
  if (tread === 'chevron') { const n = 15, d = P * 2 / n, t = lug || .042; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const a = i * d + (s > 0 ? d / 2 : 0); add(a, d * .56, s * h * .05, s * h * .62, -.17, t); add(a - .22, d * .50, s * h * .68, s * h * .97, -.02, t * .85); } }
  if (tread === 'tractor') { const n = 13, d = P * 2 / n, t = lug || .075; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const a = i * d + (s > 0 ? d / 2 : 0); add(a, d * .36, -s * h * .06, s * h * .52, -.20, t); add(a - .20, d * .40, s * h * .50, s * h * 1.0, -.10, t); } }
  if (tread === 'paddle') { const n = 11, d = P * 2 / n, t = lug || .085; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { add(i * d, d * .26, 0, s * h * .55, -.10, t); add(i * d - .10, d * .26, s * h * .55, s * h * .99, -.05, t * .9); } }
  if (tread === 'block') { const n = 20, d = P * 2 / n, t = lug || .036; for (let i = 0; i < n; i++) { for (const s of [-1, 1]) { add(i * d + (s > 0 ? d / 2 : 0), d * .70, s * h * .06, s * h * .44, -.05, t); add(i * d + (s > 0 ? 0 : d / 2), d * .62, s * h * .52, s * h * .97, 0, t); } } }
  if (tread === 'rib') { const n = 26, d = P * 2 / n, t = lug || .018; for (let i = 0; i < n; i++) for (const s of [-1, 0, 1]) add(i * d + s * d / 3, d * .76, (s - .42) * h * .62, (s + .42) * h * .62, .03, t); }
  k.add(radial(join(lugs), true), RUBBER);

  // rim: rolled lip, barrel, dish
  const m = SPIN(metal), acc = SPIN(accent), dish = rim === 'truck' ? h * .30 : rim === 'moon' ? h * .86 : h * .12;
  k.add(turn([[rr * .985, h * .74], [rr * 1.05, h * .90], [rr * 1.03, h * .985], [rr * .96, h * .985], [rr * .90, h * .86], [rr * .87, dish + .01]], 22, FACE), rim === 'truck' ? acc : m);
  k.add(turn([[rr * 1.0, -h * .80], [rr * .92, -h * .84], [rr * .84, -h * .5], [rr * .30, -h * .42], [0, -h * .42]], 14, INNER), SPIN(MAT.black));
  if (rim === 'moon') k.add(turn([[rr * .93, h * .90], [rr * .82, h * 1.0], [rr * .45, h * 1.12], [0, h * 1.16]], 18, { crease: 1.2, ...FACE }), m);
  if (rim === 'steel' || rim === 'truck') {
    k.add(turn([[rr * .88, dish], [rr * .66, dish - .012], [rr * .40, dish + .035], [rr * .24, dish + .04], [rr * .22, dish + .07], [0, dish + .075]], 18, FACE), m);
    const n = rim === 'truck' ? 6 : 8, hole = []; for (let i = 0; i < n; i++) { const a = i * P * 2 / n, c = pt(dish + .004, rr * .72, a), rad = rr * .115; hole.push(skin([[...Array(7)].map((_, j) => { const b = j / 7 * P * 2; return [c[0], c[1] + Math.sin(b) * rad, c[2] + Math.cos(b) * rad]; }), [...Array(7)].map(() => [c[0] + side * .002, c[1], c[2]])], { caps: [false, false], ...FACE })); }
    k.add(join(hole), SPIN(MAT.void));
  }
  if (rim === 'spoke' || rim === 'wire') {
    k.add(turn([[rr * .88, -h * .1], [rr * .5, -h * .15], [0, -h * .15]], 14, FACE), SPIN(MAT.void));
    const n = rim === 'wire' ? 10 : 5;
    for (let i = 0; i < n; i++) {
      const a = i * P * 2 / n + .3;
      if (rim === 'wire') { k.bar(pt(h * .55, rr * .16, a), pt(h * .10, rr * .90, a + .28), .011, m, false, 4, false); k.bar(pt(h * .55, rr * .16, a), pt(h * .10, rr * .90, a - .28), .011, m, false, 4, false); }
      else { const da = .20, c = []; for (let q = 0; q < 8; q++) c.push(pt(q & 1 ? dish + .045 : dish - .02, q & 2 ? rr * .90 : rr * .20, a + (q & 4 ? 1 : -1) * (q & 2 ? da : da * 1.9))); k.hex(c, m, false, .012); }
    }
    k.add(turn([[rr * .27, dish - .02], [rr * .27, dish + .05], [rr * .20, h * .72], [rr * .10, h * .78], [0, h * .78]], 10, FACE), rim === 'wire' ? m : SPIN(MAT.chrome));
  }
  if (rim !== 'wire' && rim !== 'moon') k.fine(() => { const nr = side > 0 ? [0, 0, -H] : [0, 0, H]; for (let i = 0; i < 6; i++) { const a = i * P / 3 + .2; k.nut(.017, .022, SPIN(MAT.steel), pt(dish + .036, rr * .38, a), nr); } });
  if (rim === 'truck' || rim === 'steel') k.fine(() => { const nr = side > 0 ? [0, 0, -H] : [0, 0, H]; for (let i = 0; i < 12; i++) k.nut(.012, .012, SPIN(MAT.iron), pt(h * .985, rr * .995, i * P / 6), nr); });   // beadlock bolts
  if (spikes) { for (let i = 0; i < spikes; i++) { const a = i * 2 * P / spikes, q = pt(h * .90, rr * .90, a), t = pt(h * .90 + .17, rr * .94, a); k.thorn(q, t, .026, SPIN(MAT.steel), false, 5); } k.thorn(pt(dish + .04, 0, 0), pt(h + .20, 0, 0), .055, SPIN(MAT.steel), false, 7); }
  k.spin = was;
}

/**
 * V8 engine, scale 1 is about 0.75 m long. p = middle of the block. Returns the mouths of its header pipes.
 * headers: 'none' | 'zoomie' (short, upswept) | 'stack' (tall fans)
 */
export function v8(k, [x, y, z], s = 1, { blower = true, scoop = true, headers = 'none', cover = MAT.chrome } = {}) {
  const o = (a, b, c) => [x + a * s, y + b * s, z + c * s], noz = [];
  k.taper([.34 * s, .74 * s], [.50 * s, .74 * s], .36 * s, MAT.iron, o(0, -.01, 0));                      // block
  k.box(.30 * s, .14 * s, .60 * s, MAT.black, o(0, -.24, 0));                                             // sump
  k.box(.21 * s, .14 * s, .70 * s, MAT.iron, o(.23, .21, 0), [0, 0, -P / 4], true, .02);                  // heads
  k.box(.15 * s, .10 * s, .68 * s, cover, o(.31, .30, 0), [0, 0, -P / 4], true, .03 * s);                 // valve covers
  k.fine(() => { for (let i = 0; i < 4; i++) { const c = -.26 + i * .17; k.box(.016 * s, .012 * s, .62 * s, cover, o(.285 + i * .017, .368 - i * .017, 0), [0, 0, -P / 4], true, .004); k.pipe([o(.36, .20, c), o(.45, .30, c), o(.34, .42, c * .6), o(.10, .40, -.36)], .010 * s, MAT.black, true, 5, 4); } });   // fins, plug leads
  k.cyl(.13 * s, .13 * s, .05 * s, 14, MAT.steel, o(0, -.10, .41), [H, 0, 0]); k.cyl(.07 * s, .07 * s, .05 * s, 10, MAT.iron, o(.19, .10, .41), [H, 0, 0]); k.cyl(.075 * s, .07 * s, .16 * s, 10, MAT.brass, o(-.20, .09, .42), [H, 0, 0]);
  if (blower) {
    k.box(.30 * s, .12 * s, .54 * s, MAT.steel, o(0, .28, 0));
    k.box(.36 * s, .24 * s, .56 * s, MAT.chrome, o(0, .45, 0), [0, 0, 0], false, .075 * s);               // blower case
    for (let i = 0; i < 7; i++) k.box(.385 * s, .262 * s, .024 * s, MAT.steel, o(0, .452, -.225 + i * .075), [0, 0, 0], false, .06 * s);
    k.cyl(.105 * s, .105 * s, .07 * s, 14, MAT.steel, o(0, .45, .39), [H, 0, 0]); k.box(.20 * s, .52 * s, .055 * s, MAT.rubber, o(0, .18, .405), [0, 0, 0], false, .02 * s);   // pulley, belt
    k.fine(() => { for (let i = 0; i < 9; i++) k.box(.20 * s, .012 * s, .062 * s, MAT.iron, o(0, -.04 + i * .055, .406), [0, 0, 0], false, .003); });
  }
  if (scoop) {
    const h = blower ? .69 : .42;
    k.taper([.34 * s, .44 * s, 0, 0], [.46 * s, .40 * s, 0, .05 * s], .20 * s, MAT.chrome, o(0, h, 0), [0, 0, 0], false, .035 * s);
    k.box(.40 * s, .125 * s, .02 * s, MAT.void, o(0, h + .015, .232), [.22, 0, 0], false, .004); for (const d of [-.125, 0, .125]) k.cyl(.052 * s, .052 * s, .02 * s, 10, MAT.brass, o(d, h + .015, .240), [H + .5, 0, 0]);   // butterflies, half open
  }
  for (let i = 0; i < 4; i++) {
    const c = -.26 + i * .17;
    if (headers === 'zoomie') { k.pipe([o(.33, .14, c), o(.46, .10, c - .02), o(.56, .24, c - .10), o(.64, .52, c - .22)], .044 * s, { ...MAT.steel, w: .2 }, true, 8, 8, { heat: [.35, .85] }); noz.push({ p: o(.64, .52, c - .22), d: [.2, .9, -.45], r: .05 * s, len: .75 * s }); }
    if (headers === 'stack') {
      const top = [.58 + .118 * (3 - i), 1.42 - .085 * (3 - i), c - .12], d = [.10 + .17 * (3 - i), 1, -.12];   // rear pipes lean out most, so the fan reads from behind
      k.pipe([o(.33, .14, c), o(.50, .13, c), o(.57, .36, c - .01), o(...top)], .050 * s, { ...MAT.chrome, w: .25 }, true, 14, 9, { heat: [.50, .22, .02, 0, .02, .30, .62, .95], rad2: .057 * s });
      k.mouth(o(top[0], top[1], top[2]), d, .060 * s, MAT.steel, true, { heat: .95 }); noz.push({ p: o(top[0], top[1] + .01, top[2]), d, r: .062 * s, len: .95 * s });
    }
  }
  return noz.flatMap((n) => [n, { ...n, p: [2 * x - n.p[0], n.p[1], n.p[2]], d: [-n.d[0], n.d[1], n.d[2]] }]);
}

/**
 * Driver: jacket, gloves, goggles, scarf, headgear. p = seat. hat: 'cap' | 'pot' | 'chrome' | 'crest' | 'brim' | 'hood'.
 * Uses the DRIVER, HEAD and STEER bones; k.rig receives their pivots.
 */
export function driver(k, [x, y, z], { wheelZ = .42, wheelY = .30, coat = MAT.leather, hat = 'cap', helm = MAT.leather, scale = 1, hands = true, bones = true, tiller = false } = {}) {
  const s = scale, o = (a, b, c) => [x + a * s, y + b * s, z + c * s], on = (b, fn, b2) => (bones ? k.on(b, fn, b2) : fn(k));
  const skinM = { c: 0x9a6a48, r: .75, m: 0, w: 0 }, wc = o(0, wheelY, wheelZ);
  if (bones) k.rig = { seat: o(0, .05, 0), neck: o(0, .52, 0), wheel: wc, tilt: tiller ? null : .5 };
  on(BONE.DRIVER, () => {
    k.taper([.32 * s, .22 * s], [.44 * s, .25 * s, 0, .01], .34 * s, coat, o(0, .20, 0), [-.10, 0, 0], false, .06 * s);          // torso
    k.taper([.45 * s, .25 * s], [.30 * s, .17 * s, 0, 0], .13 * s, coat, o(0, .425, -.015), [-.10, 0, 0], false, .05 * s);        // shoulders
    k.box(.055 * s, .40 * s, .012 * s, MAT.canvas, o(.11, .24, -.135), [-.10, 0, -.12], true, .004);                              // harness from behind
    k.ball(.095 * s, coat, o(.235, .40, 0), [0, 0, .3], true, 8);
    k.ball(.120 * s, MAT.iron, o(.245, .425, -.005), [0, 0, -.35], false, 9, .62); k.box(.035 * s, .30 * s, .270 * s, MAT.leather, o(.10, .30, 0), [-.10, 0, -.62], false, .01);   // one shoulder plate on a strap
    k.ring(.105 * s, .052 * s, { ...MAT.team, w: 0, r: .95 }, o(0, .505, .005), [.12, 0, 0], false, 10, 6);                        // scarf
    k.link(o(.25, .38, .01), o(.285, .17, .13), .058 * s, coat, true, 7, .05 * s);
  });
  if (hands) {
    const grip = tiller ? [.12, .10, 0] : [.165, .03, .0], gx = [wc[0] + grip[0] * s, wc[1] + grip[1] * s, wc[2] - .02 * s];
    on(BONE.DRIVER, () => { k.link(o(.285, .17, .13), gx, .050 * s, coat, true, 7, .040 * s); k.ball(.056 * s, coat, o(.285, .17, .13), undefined, true, 7); }, BONE.STEER);
    on(BONE.STEER, () => {
      k.ball(.052 * s, MAT.leather, gx, undefined, true, 7);
      if (tiller) { k.bar([wc[0] - .22 * s, wc[1] + .09 * s, wc[2]], [wc[0] + .22 * s, wc[1] + .09 * s, wc[2]], .020 * s, MAT.wood); k.bar(wc, [wc[0], wc[1] + .09 * s, wc[2]], .022 * s, MAT.iron); }
      else { k.ring(.17 * s, .018 * s, MAT.black, wc, [.5 - H, 0, 0], false, 16, 5); for (const a of [H, H + 2.1, H - 2.1]) k.bar(wc, [wc[0] + Math.cos(a) * .165 * s, wc[1] + Math.sin(a) * .165 * s * Math.cos(.5), wc[2] + Math.sin(a) * .165 * s * Math.sin(.5)], .011 * s, MAT.steel, false, 4, false); k.cyl(.035 * s, .035 * s, .03 * s, 8, MAT.brass, wc, [.5 - H, 0, 0]); }
    });
    k.bar(wc, [wc[0], wc[1] - .16 * s, wc[2] + .24 * s], .02 * s, MAT.iron, false, 5);                                            // steering column
  }
  on(BONE.HEAD, () => {
    k.cyl(.055 * s, .05 * s, .10 * s, 8, skinM, o(0, .55, 0));
    k.ball(.135 * s, hat === 'hood' ? MAT.canvas : skinM, o(0, .68, .015), undefined, false, 12, 1.12);                            // face
    k.lathe([[.118 * s, -.075 * s], [.146 * s, -.03 * s], [.144 * s, .02 * s], [.132 * s, .045 * s]], 14, { ...MAT.team, w: 0, r: .95 }, o(0, .618, .018), [.10, 0, 0]);   // scarf pulled up over the mouth
    k.ring(.137 * s, .017 * s, MAT.black, o(0, .705, .012), [0, 0, 0], false, 14, 4);                                             // goggle strap
    k.box(.06 * s, .05 * s, .02 * s, MAT.brass, o(0, .705, -.135), [0, 0, 0], false, .008);                                       // buckle, seen from behind
    for (const q of [-1, 1]) { k.cyl(.050 * s, .046 * s, .055 * s, 10, MAT.brass, o(q * .058, .705, .135), [H, q * .22, 0]); k.cyl(.037 * s, .037 * s, .008 * s, 10, { c: 0x3a1d05, r: .05, m: 0, w: 0, k: KIND.GLASS }, o(q * .066, .705, .164), [H, q * .22, 0]); }
    const shell = (mat, r0, drop, sy = 1.08) => k.lathe([...Array(6)].map((_, i) => { const a = -drop + (H + drop) * i / 5; return [i === 5 ? 0 : Math.cos(a) * r0 * s, Math.sin(a) * r0 * sy * s]; }), 14, mat, o(0, .70, 0));
    if (hat === 'cap') { shell(helm, .150, .10); k.arch(o(0, .70, 0), .148 * s, .012 * s, .032 * s, .55, P - .1, MAT.canvas, false, { seg: 8, crown: .003 }); k.box(.05 * s, .15 * s, .11 * s, helm, o(.135, .645, 0), [0, 0, .10], true, .02); }
    if (hat === 'pot') { shell(helm, .160, .02, .92); k.cyl(.185 * s, .165 * s, .02 * s, 14, helm, o(0, .70, 0)); k.spike(.022 * s, .15 * s, MAT.steel, o(0, .845, 0)); k.fine(() => { for (let i = 0; i < 6; i++) { const a = i * P / 3; k.nut(.012 * s, .010 * s, MAT.brass, o(Math.cos(a) * .162, .725, Math.sin(a) * .162), [H, 0, -a - H]); } }); }
    if (hat === 'chrome') { shell(helm, .162, .30, 1.05); k.box(.02 * s, .05 * s, .28 * s, MAT.iron, o(0, .865, -.02), [0, 0, 0], false, .006); }
    if (hat === 'crest') { shell(helm, .154, .22, 1.06); for (let i = 0; i < 7; i++) { const a = -.5 + i * .42, r0 = .155; k.taper([.030 * s, .075 * s], [.012 * s, .05 * s, 0, -.02], .12 * s, MAT.team, o(0, .70 + Math.sin(a + .5) * 1.06 * (r0 + .05), Math.cos(a + .5) * (r0 + .05)), [H - a - .5, 0, 0], false, .008); } }   // brush crest
    if (hat === 'brim') { k.lathe([[.115 * s, 0], [.27 * s, .005 * s], [.315 * s, .045 * s], [.305 * s, .06 * s], [.13 * s, .025 * s]], 16, helm, o(0, .755, 0), [.08, 0, .05]); k.lathe([[.150 * s, 0], [.143 * s, .09 * s], [.115 * s, .145 * s], [.05 * s, .125 * s], [0, .115 * s]], 14, helm, o(0, .765, 0), [.08, 0, .05]); k.ring(.150 * s, .012 * s, MAT.team, o(0, .785, 0), [.08, 0, .05], false, 14, 4); }
    if (hat === 'hood') { shell(helm, .165, .55, 1.12); k.taper([.24 * s, .10 * s], [.18 * s, .10 * s], .16 * s, helm, o(0, .56, -.07), [.3, 0, 0], false, .04); }
  });
}

/** Round headlamp: bucket, bezel, glowing lens, optional stone-guard bars. Looks along +z before r is applied. */
export function lamp(k, p, rad, { r = [0, 0, 0], mirror = false, shell = MAT.steel, lens = MAT.lamp, guard = false, depth = .13 } = {}) {
  const e = new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), at = (v) => { const q = new THREE.Vector3(...v).applyQuaternion(e); return [q.x + p[0], q.y + p[1], q.z + p[2]]; };
  const q = new THREE.Euler().setFromQuaternion(e.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), H))), rr = [q.x, q.y, q.z];
  k.lathe([[0, -depth], [rad * .45, -depth * .92], [rad * .9, -depth * .35], [rad * 1.08, 0], [rad * 1.10, .022], [rad * .96, .030], [rad * .92, .010]], 14, shell, at([0, 0, 0]), rr, mirror);
  k.lathe([[rad * .95, .008], [rad * .6, .026], [0, .034]], 14, lens, at([0, 0, 0]), rr, mirror, { crease: 1.4 });
  if (guard) k.fine(() => { for (const u of [-.45, 0, .45]) k.bar(at([-rad * .98, u * rad * 1.2, .055]), at([rad * .98, u * rad * 1.2, .055]), .007, MAT.iron, mirror, 4, false); });
}

/** Jerrycan with pressed cross, handle and cap. Standing, wide face along x. */
export function jerrycan(k, p, r, mat, mirror, s = 1) {
  const e = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(r || [0, 0, 0]))), at = (v) => { const q = new THREE.Vector3(...v).multiplyScalar(s).applyQuaternion(e); return [q.x + p[0], q.y + p[1], q.z + p[2]]; };
  const rot = (a) => { const q = new THREE.Euler().setFromQuaternion(e.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...a)))); return [q.x, q.y, q.z]; };
  k.box(.34 * s, .44 * s, .165 * s, mat, at([0, 0, 0]), rot([0, 0, 0]), mirror, .04 * s);
  for (const a of [.86, -.86]) k.box(.022 * s, .40 * s, .182 * s, mat, at([0, -.02, 0]), rot([0, 0, a]), mirror, .008);
  for (const z of [-.045, 0, .045]) k.box(.15 * s, .022 * s, .018 * s, mat, at([-.04, .262, z]), rot([0, 0, 0]), mirror, .005);
  k.box(.018 * s, .05 * s, .12 * s, mat, at([.04, .24, 0]), rot([0, 0, 0]), mirror, .005); k.box(.018 * s, .05 * s, .12 * s, mat, at([-.12, .24, 0]), rot([0, 0, 0]), mirror, .005);
  k.cyl(.034 * s, .03 * s, .07 * s, 8, MAT.steel, at([.115, .245, 0]), rot([0, 0, -.45]), mirror);
}
