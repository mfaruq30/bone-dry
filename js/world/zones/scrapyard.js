// The Scrapyard, home stadium: canyon walls of crushed cars, bus grandstands, the bus bridge, the crane and the crusher.
// Positions come from sim/zones/scrapyard.js; this file only draws them.
import * as THREE from 'three';
import { Kit, MAT, paint } from '../../cars/kit.js';
import { kitMaterial } from '../../cars/material.js';
import { STACKS, STANDS, BAY, BRIDGE, CRANE, CRUSHER } from '../../sim/zones/scrapyard.js';
import { LAYER } from '../../render/shared.js';
import { scatter, fuse, brick, crushedCar, bus, container, scaffoldBay, BAY_ROWS, tyreStack, fireDrum, floodlight, barrier, personGeometry, crowdMaterial, decalGeometry, scrapHeap, rope, ropeAt, rampFloor, seenFrom, SCRAP_TINTS } from './scrapyard-parts.js';
import { signAtlas, SIGN, signQuad } from './scrapyard-signs.js';

const PI = Math.PI, BOX_TINTS = ['#a5482a', '#4c6a72', '#8d8574', '#9a7a30', '#5d6b45', '#6e3324'], SHIRTS = ['#b5391c', '#d0b27a', '#e2d6b8', '#3f7a78', '#c9952c', '#5a4a3a', '#8d2f3e', '#2f3f4f'];
const RISE = 1.04;                                                     // metres a stack grows per car
const YELLOW = paint('#c8962a', .6, .85), RUST = { ...MAT.rust, w: .7 }, MASTC = paint('#a8431c', .7, .7);   // red lead: dark enough to stand out against the haze

/** Where every stacked thing of one run stands. Pure layout, so the wall you hit and the wall you see share their numbers. */
function layRun(run, ctx, out) {
  const { at, height, rng, noise2 } = ctx, sg = run.side === 'L' ? -1 : 1, holes = run.skip || [], len = run.s1 - run.s0;
  const pose = (s, depth) => { const h = at(s, 0, run.route).hw; return at(s, sg * (h + run.off + depth), run.route); };
  const tall = (s) => { const end = Math.min(s - run.s0, run.s1 - s), t = Math.min(1, (end + 3) / 13), n = .5 + .5 * noise2(s / 17 + run.s0, run.off); return Math.max(1, Math.round((run.low + (run.high - run.low) * Math.min(1, n * 1.15)) * (.35 + .65 * t))); };
  const car = (s, depth, y, extra = 0) => { const p = pose(s, depth), k = .95 + rng() * .1; out.cars[(rng() * 2) | 0].push({ x: p.x, y, z: p.z, yaw: p.yaw + (rng() < .5 ? PI : 0) + (rng() - .5) * .13 + extra, roll: (rng() - .5) * .05, pitch: (rng() - .5) * .04, sx: k, sz: k, sy: .94 + rng() * .1, color: SCRAP_TINTS[(rng() * SCRAP_TINTS.length) | 0] }); };
  let s = run.s0 + .5;
  while (s < run.s1 - 2) {
    const hole = holes.find(([a, b]) => s + 2.4 > a && s < b); if (hole) { s = hole[1]; continue; }
    const room = Math.min(run.s1 - s, ...holes.filter(([a]) => a > s).map(([a]) => a - s)), pick = rng(), n = tall(s);
    let long = 4.75, y0 = 0, base = 0;
    if (pick < .26 && room > 6.4 && n > 3) { long = 6.25; base = 1; } else if (pick < .33 && room > 11 && n > 4) { long = 10.9; base = 2; }
    const mid = s + long / 2, p = pose(mid, 1.25), g = Math.min(height(p.x, p.z), height(pose(s, 1.2).x, pose(s, 1.2).z)) - .08;
    if (base === 1) { const two = n > 6 && rng() < .5 ? 2 : 1; for (let i = 0; i < two; i++) { const q = pose(mid, 1.25 + (rng() - .5) * .3); out.boxes.push({ x: q.x, y: g + i * 2.58, z: q.z, yaw: q.yaw + (rng() < .5 ? PI : 0) + (rng() - .5) * .05, color: BOX_TINTS[(rng() * 6) | 0] }); } y0 = 2.58 * two; }
    if (base === 2) { const q = pose(mid, 1.35); out.buses.push({ x: q.x, y: g - .35, z: q.z, yaw: q.yaw + (rng() < .5 ? PI : 0), sy: .86, color: ['#b98524', '#8e8a7c', '#7d3423'][(rng() * 3) | 0] }); y0 = 2.35; }
    const cols = base === 2 ? 2 : 1, levels = Math.max(base ? 1 : 2, n - Math.round(y0 / RISE));
    for (let c = 0; c < cols; c++) {
      const sc = s + long * (c + .5) / cols, m = levels + (rng() < .3 ? 1 : 0);
      for (let i = 0; i < m; i++) car(sc + (rng() - .5) * .3, 1.0 + (rng() - .5) * .32, g + y0 + i * RISE, i === m - 1 && rng() < .35 ? (rng() - .5) * .9 : 0);
      // the row behind only shows above the front one
      if (run.rows > 1) { const from = Math.max(0, m - 1), up = 1 + ((rng() * 2) | 0); for (let i = from; i < m + up; i++) car(sc + (rng() - .5) * .8, 3.2 + rng() * .5, g + y0 + i * RISE); }
    }
    // rusted H-beams hold the front row up and give the wall a beat
    if (rng() < .62) { const q = pose(s - .1, -.12), h = y0 + levels * RISE + .5 + rng(); out.posts.push({ x: q.x, y: height(q.x, q.z), z: q.z, yaw: q.yaw, h }); }
    if (rng() < .26) { const q = pose(s + rng() * long, -.7); out.heaps.push({ x: q.x, y: height(q.x, q.z) - .12, z: q.z, yaw: rng() * 6.28, scale: .7 + rng() * .45, sx: .62 }); }
    s += long;
  }
}

/** The tower crane: jib along local +z, so only one yaw has to be found. */
function craneGeometry(reach) {
  const k = new Kit(), H = 48, dirty = paint('#b98524', .65, .95), pale = paint('#c9bfa6', .7, .8), red = paint('#8f2a18', .7, .8);
  k.box(6.4, 1.5, 6.4, { c: 0x9a9184, r: .95, m: 0, w: 0 }, [0, .55, 0]); for (const x of [-2.4, 2.4]) for (const z of [-2.4, 2.4]) k.box(.7, .9, .7, MAT.iron, [x, 1.6, z]);
  k.truss([0, 1.2, 0], [0, H, 0], 2.9, MASTC, { bay: 3.6, chord: .24, lace: .12 });
  for (const y of [12.8, 25.1, 37.4]) k.box(3.6, .5, 3.6, dirty, [0, y, 0]);
  k.ladder([.7, 1.5, 0], [.7, H, 0], MAT.steel, { side: [0, 0, 1], step: .9, rad: .03 });
  k.cyl(1.9, 1.7, 1.1, 14, MAT.iron, [0, H + .5, 0]); k.box(3, .5, 3.4, dirty, [0, H + 1.2, 0]);
  k.box(1.7, 2.3, 2.3, dirty, [1.95, H + .4, 1.5]); k.box(1.5, 1.2, .1, { ...MAT.glass }, [1.95, H + .75, 2.66]); k.box(.1, 1.1, 1.8, { ...MAT.glass }, [2.82, H + .75, 1.5]);
  const top = CRANE.height - .5; for (const [x, z] of [[-1, -1.2], [1, -1.2], [-1, 1.2], [1, 1.2]]) k.bar([x, H + 1.4, z], [x * .2, top, z * .15], .24, MASTC, false, 5);
  for (const y of [52, 55]) { const t = (y - H - 1.4) / (top - H - 1.4), a = 1 - t * .8, b = 1.2 * (1 - t * .85); k.bar([-a, y, -b], [a, y, b], .12, MASTC, false, 4); k.bar([a, y, -b], [-a, y, b], .12, MASTC, false, 4); }
  k.truss([0, H + 1.9, 1.4], [0, H + 1.9, reach], 2.3, MASTC, { bay: 3.4, chord: .19, lace: .10 });
  for (let i = 0; i < 4; i++) k.box(2.6, 2.6, 1.2, i & 1 ? pale : red, [0, H + 1.9, reach - .8 - i * 1.25]);
  k.truss([0, H + 1.7, -1.4], [0, H + 1.7, -17], 2.4, MASTC, { bay: 3.4, chord: .19, lace: .10 });
  for (let i = 0; i < 3; i++) k.box(3.2, 4.6, 1.35, { c: 0x8f8678, r: .95, m: 0, w: 0 }, [0, H + .2, -12.4 - i * 1.55]);
  for (const x of [-.7, .7]) { k.bar([x * .3, top, .1], [x, H + 2.8, reach * .42], .09, MAT.iron, false, 4); k.bar([x * .3, top, .1], [x, H + 2.8, reach * .82], .09, MAT.iron, false, 4); k.bar([x * .3, top, -.1], [x, H + 2.6, -15.5], .09, MAT.iron, false, 4); }
  k.bar([0, top - .4, 0], [0, top + 3.2, 0], .07, MAT.iron, false, 5);
  return k.build({ cell: .55, reach: 3 });
}

function magnetGeometry() {
  const k = new Kit(); k.cyl(1.62, 1.55, .62, 18, { ...MAT.iron, c: 0x3a3632 }, [0, .31, 0], undefined, false, .06); k.cyl(1.2, .9, .3, 14, YELLOW, [0, .77, 0]);
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2; k.box(.5, .34, .10, i & 1 ? MAT.black : YELLOW, [Math.sin(a) * 1.60, .31, Math.cos(a) * 1.60], [0, a, 0], false, .02); }
  for (let i = 0; i < 3; i++) { const a = i / 3 * PI * 2; k.bar([Math.sin(a) * 1.05, .9, Math.cos(a) * 1.05], [0, 2.3, 0], .05, MAT.steel, false, 5); }
  k.box(.5, .9, .7, YELLOW, [0, 2.6, 0]); k.ring(.22, .07, MAT.iron, [0, 2.2, 0], [PI / 2, 0, 0], false, 8, 4); return k.build({ ground: null });
}

/** One jaw. Its face is at x = 0 and it reaches back along +x; the piston rod sticks out behind. */
function jawGeometry() {
  const k = new Kit(), steel = { ...MAT.iron, c: 0x5c544c, w: .6 };
  k.box(2.6, 4.3, 4.7, steel, [1.75, 2.2, 0], undefined, false, .06); k.box(.8, 4.0, 4.4, RUST, [3.4, 2.2, 0]);
  for (let i = 0; i < 6; i++) { const y = .42 + i * .72; k.chunk([[0, y - .04, -2.25], [.48, y - .33, -2.3], [0, y + .04, -2.25], [.48, y + .33, -2.3], [0, y - .04, 2.25], [.48, y - .33, 2.3], [0, y + .04, 2.25], [.48, y + .33, 2.3]], i & 1 ? steel : MAT.steel); }   // teeth
  for (const z of [-2.38, 2.38]) for (let i = 0; i < 7; i++) {          // slanted warning bands on the two faces a driver sees
    const x = -.35 + i * .56, c = (v) => Math.min(2.95, Math.max(.52, v)), row = (y, d) => [[c(x + d), y], [c(x + d + .58), y]], [p, q] = row(.35, 0), [u, v] = row(4.05, .75); if (q[0] - p[0] < .05 && v[0] - u[0] < .05) continue;
    k.chunk([[p[0], p[1], z - .03], [q[0], q[1], z - .03], [u[0], u[1], z - .03], [v[0], v[1], z - .03], [p[0], p[1], z + .03], [q[0], q[1], z + .03], [u[0], u[1], z + .03], [v[0], v[1], z + .03]], i & 1 ? { ...MAT.black, w: .3 } : paint('#d39a22', .6, .45));
  }
  for (const z of [-1.3, 1.3]) k.bar([3.6, 2.3, z], [10.2, 2.3, z], .24, MAT.chrome, false, 10);
  k.rivets([.9, 4.38, -2.1], [.9, 4.38, 2.1], 9, 'y', MAT.steel, .06); return k.build({ cell: .16, ground: null });
}

/** Everything about the crusher that does not move. Local z = driving direction, x = the driver's left. */
function crusherHousing() {
  const k = new Kit(), post = paint('#8a3a1c', .7, .95), con = { c: 0x988e80, r: .95, m: 0, w: 0 };
  for (const x of [-7.4, 7.4]) for (const z of [-3.6, 3.6]) { k.box(1.5, 9.2, 1.3, post, [x, 4.6, z], undefined, false, .05); k.box(2.0, .5, 1.8, con, [x, .2, z]); for (let i = 0; i < 5; i++) brick(k, 1.56, .42, 1.36, i & 1 ? MAT.black : YELLOW, [x, 1.1 + i * .42, z], [0, 0, 0]); }
  for (const z of [-3.6, 3.6]) { k.box(17.4, 1.2, 1.1, post, [0, 9.0, z]); k.truss([-7, 7.6, z], [7, 7.6, z], .9, RUST, { bay: 1.8 }); }
  for (const x of [-4.5, 4.5]) k.tank(.85, 5.6, paint('#4c6a72', .6, .9), [x, 10.4, 0], [0, 0, PI / 2], 12);
  k.box(3, 1.6, 4, paint('#6f6a5c', .7, .9), [0, 10.3, 0]); for (const x of [-1, 0, 1]) k.pipe([[x, 11, 1], [x * 2, 12.6, 1.4], [x * 4, 11.4, 1]], .11, MAT.rubber, false, 8, 6);
  for (const sx of [-1, 1]) {
    k.box(3.4, 5.2, 7.4, con, [sx * 15, 2.5, 0], undefined, false, .1);
    for (const z of [-1.3, 1.3]) { k.cyl(.52, .52, 3.6, 12, paint('#8a8172', .5, .8), [sx * 11.7, 2.3, z], [0, 0, PI / 2]); k.pipe([[sx * 12.6, 2.8, z], [sx * 12.2, 5.6, z * .6], [sx * 8, 8.4, z * .3]], .09, MAT.rubber, false, 8, 5); }
    brick(k, 6.4, .2, 7.2, RUST, [sx * 11, 6.2, 0], [0, 0, sx * .12]); for (const z of [-3.4, 3.4]) brick(k, 6.2, 5.6, .14, RUST, [sx * 11.2, 2.9, z]);
  }
  return k.build({ cell: .3 });
}

/** The bus bridge: container legs, two girders, two coaches nose to nose. Local x runs across the road, z = driving direction. */
function bridgeGirders() {
  const k = new Kit(), R = BRIDGE.reach + 1; for (const z of [-1.5, 1.5]) k.truss([-R, 8.35, z], [R, 8.35, z], 1.1, RUST, { bay: 1.9, chord: .09, lace: .05 });
  for (let i = -6; i <= 6; i++) brick(k, .3, .16, 4, i % 3 ? RUST : YELLOW, [i * 2.8, 8.95, 0]);
  k.rail([-1, -.5, 0, .5, 1].map((t) => [t * 16.8, 12.1, -1.3]), MAT.steel); k.rail([-1, -.5, 0, .5, 1].map((t) => [t * 16.8, 12.1, 1.3]), MAT.steel);
  for (const [x, l] of [[-9.6, 2.4], [-6.4, 1.6], [7.2, 2.8], [10.4, 1.5]]) { k.chain([x, 7.8, -1.5], [x, 7.8 - l, -1.5], 0, MAT.iron, false, .22); k.ring(.42, .16, MAT.rubber, [x, 7.4 - l, -1.5], [PI / 2, 0, 0], false, 9, 4); }
  for (const x of [-16.2, 16.2]) for (const z of [-1.9, 1.9]) k.bar([x * 1.05, 0, z * 1.9], [x * .86, 8, z * .8], .13, RUST, false, 5);
  return k.build({ cell: .3 });
}

export default {
  id: 'scrapyard',
  build(ctx) {
    const { at, height, top, rng, props, hazards, ramps, mat, terrain, particles } = ctx, group = new THREE.Group(); group.name = 'scrapyard';
    const add = (m) => { group.add(m); return m; }, of = (kind) => props.filter((p) => p.kind === kind), put = (s, lat, route) => { const p = at(s, lat, route); return { x: p.x, y: height(p.x, p.z), z: p.z, yaw: p.yaw }; };
    const wreckMat = kitMaterial({ dust: .34, dirt: [-1, .5] }), kitMat = kitMaterial({ dust: .5, dirt: [.1, 2.4] }), fixedMat = kitMaterial({ dust: .42, dirt: [6, 8.6] });
    const fixed = { west: [], east: [] }, G = { bus: bus(), box: container(), car: [crushedCar(3), crushedCar(8, { cab: [0, 1], H: 1.3 })] };

    // ---- walls of cars, in four chunks so that whole chunks fall out of view
    const chunk = { 'corner-out': 0, island: 0, 'gate-out': 1, 'gate-in': 1, 'pit-back': 2, 'jump-out': 2, 'crane-yard': 2, 'alley-in': 3, 'alley-out': 3 }, piles = [0, 1, 2, 3].map(() => ({ cars: [[], []] })), boxes = [], buses = [], posts = [], heaps = [];
    for (const run of STACKS) layRun(run, ctx, { cars: piles[chunk[run.id]].cars, boxes, buses, posts, heaps });

    // ---- grandstands
    const bays = [[], []], crowd = [[], []], flags = [], bunting = [], fires = [], people = (list, x, y, z, o = {}) => list.push({ x, y, z, scale: .95 + rng() * .16, yaw: rng() * .6 - .3, color: SHIRTS[(rng() * SHIRTS.length) | 0], ...o });
    STANDS.forEach((st, g) => {
      const sg = st.side === 'L' ? -1 : 1;
      for (let i = 0; i < st.bays; i++) {
        const s = st.s0 + (i + .5) * BAY, h = at(s, 0).hw, p = put(s, sg * (h + st.off)), th = p.yaw + (sg > 0 ? PI : 0), c = Math.cos(th), n = Math.sin(th), W = (x, z) => [p.x + x * c + z * n, p.z - x * n + z * c];
        const y = Math.min(p.y, height(...W(9, 0))) - .05; bays[g].push({ x: p.x, y, z: p.z, yaw: th });
        const [bx, bz] = W(1.55, 0); buses.push({ x: bx, y, z: bz, yaw: th + (rng() < .5 ? PI : 0), color: ['#c08a22', '#93371d', '#8e8a7c', '#4d7f7c'][(i * 3 + g) % 4], sz: 1.08 });
        if (i % 3 === 1) { const [tx, tz] = W(9.4, 0); buses.push({ x: tx, y: y + 8.3, z: tz, yaw: th, color: '#a9572a', sz: .92 }); }
        for (const [rx, ry] of BAY_ROWS) for (let z = -5.6; z < 5.8; z += .82) if (rng() < (ry < 4 ? .74 : .66)) { const [X, Z] = W(rx + (rng() - .5) * .5, z + (rng() - .5) * .4); people(crowd[g], X, y + ry, Z, { yaw: th - PI / 2 + (rng() - .5) * .8 }); }
        for (let f = 0; f < 3; f++) { const r = BAY_ROWS[1 + f], [X, Z] = W(r[0] - .3, (rng() - .5) * 10); flags.push({ x: X, y: y + r[1] + 2.6 + rng() * .5, z: Z, yaw: -.36 + (rng() - .5) * .5, sx: 1.5, sy: .95, color: SHIRTS[(rng() * SHIRTS.length) | 0] }); }
        const [fx, fz] = W(6.6, -BAY / 2); flags.push({ x: fx, y: y + 13.4, z: fz, yaw: -.36, sx: 3.2, sy: 1.9, color: i & 1 ? '#a8281a' : '#d9c08a' }); fixed[s < 100 ? 'west' : 'east'].push({ g: polePart(4.6), at: { x: fx, y: y + 10.2, z: fz } });
      }
    });

    // ---- bus bridge
    {
      const c = put(BRIDGE.s, 0), y = Math.min(...of('bridge-leg').map((p) => p.y)); fixed.west.push({ g: bridgeGirders(), at: { ...c, y } });
      for (const sg of [-1, 1]) for (let i = 0; i < 3; i++) { const p = put(BRIDGE.s, sg * (BRIDGE.reach + (i === 2 ? -.2 : 0))); boxes.push({ x: p.x, y: y - .05 + i * 2.59, z: p.z, yaw: p.yaw + (i === 1 ? .05 : 0), color: BOX_TINTS[(i * 2 + (sg > 0 ? 1 : 0)) % 6] }); }
      for (const sg of [-1, 1]) { const p = at(BRIDGE.s, sg * 5.5); buses.push({ x: p.x, y: y + 8.6, z: p.z, yaw: p.yaw + sg * PI / 2, color: sg > 0 ? '#c08a22' : '#93371d' }); }
      for (const sg of [-1, 1]) { const p = at(BRIDGE.s, sg * 14.2); fires.push({ x: p.x, y: y + 11.0, z: p.z, sx: 1.7, sy: 2.6 }); fixed.west.push({ g: fireDrum(), at: { x: p.x, y: y + 9.0, z: p.z, scale: 1.5 } }); }
      for (let i = -9; i <= 9; i++) if (rng() < .8) { const p = at(BRIDGE.s + (rng() < .5 ? -.7 : .7), i * .98); people(crowd[0], p.x, y + 11.68, p.z, { yaw: p.yaw + PI }); }
    }
    for (const p of of('bus-pylon')) buses.push({ x: p.x, y: p.y + 4.1, z: p.z, yaw: p.yaw + PI + .75 + p.lean * 3, pitch: PI / 2 + p.lean, sz: 1.06, color: '#d09a24' });

    // ---- masts, banners, bunting
    const banners = [], poleG = polePart(8.6, 1.9);
    for (const p of of('banner')) {
      const s = Math.sin(p.yaw), c = Math.cos(p.yaw), side = rng() < .5 ? .25 : -.25; fixed[p.x < -40 ? 'west' : 'east'].push({ g: poleG, at: p });
      banners.push({ x: p.x + c * side, y: p.y + 8.3, z: p.z - s * side, yaw: p.yaw, roll: -PI / 2, sx: 5.4, sy: 1.75, color: p.tint ? '#2f6f74' : '#b02a16' });
    }
    const lineTo = (a, b, sag, half) => {
      const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]), k = new Kit(), L = A.distanceTo(B), yaw = Math.atan2(-(B.z - A.z), B.x - A.x); rope(k, A, B, sag, .035); fixed[half].push({ g: k.build({ ao: false }), at: { x: 0, y: 0, z: 0 } });
      for (let d = .8; d < L - .5; d += 1.05) { const p = ropeAt(A, B, sag, d / L); bunting.push({ x: p.x, y: p.y, z: p.z, yaw, roll: -PI / 2, sx: .95, sy: .62, color: SHIRTS[(d * 7 | 0) % 5] }); }
    };
    const across = (s, a, b, ya, yb, sag, route, half) => { const p = put(s, a, route), q = put(s, b, route); lineTo([p.x, p.y + ya, p.z], [q.x, q.y + yb, q.z], sag, half); };
    for (const s of [2886, 2905]) { const w = at(s, 0).hw + 4.6; across(s, -w, w, 8.5, 8.5, 1.1, undefined, 'west'); }
    for (const s of [14, 36]) across(s, -17.6, 27.5, 8.5, 10.9, 1.8, undefined, 'west');
    for (const s of [178, 200]) across(s, 17.6, -27.5, 8.5, 10.9, 1.8, undefined, 'east');
    for (const s of [262, 284]) across(s, -17, 17.6, 6.4, 8.5, 1.4, undefined, 'east');
    for (const s of [34, 50, 72, 88, 104, 150, 166, 180]) across(s, -7.6, 7.6, 5.4 + rng(), 5.4 + rng(), .7, 'crusher', 'west');

    // ---- crane
    const cr = of('crane')[0], drop = hazards.find((h) => h.type === 'drop'), jib = Math.atan2(drop.x - cr.x, drop.z - cr.z), throwLen = Math.hypot(drop.x - cr.x, drop.z - cr.z);
    fixed.east.push({ g: craneGeometry(Math.max(CRANE.jib, throwLen + 5)), at: { x: cr.x, y: cr.y - .3, z: cr.z, yaw: jib } });
    const jibY = cr.y + 48, load = new THREE.Group(); group.add(load);
    const magnet = new THREE.Mesh(magnetGeometry(), kitMat), wreck = new THREE.Mesh(fuse([{ g: crushedCar(21, { L: 4.8, H: 1.25 }), at: { x: 0, y: 0, z: 0, scale: 1.12 }, color: '#b8431d' }]), wreckMat), cables = new THREE.Mesh(cableGeometry(), fixedMat);
    for (const m of [magnet, wreck, cables]) { m.castShadow = true; m.receiveShadow = true; group.add(m); } cables.receiveShadow = false; seenFrom(wreck, 420); seenFrom(magnet, 420); seenFrom(cables, 420);
    banners.push({ x: cr.x - Math.sin(jib) * 7, y: jibY + .8, z: cr.z - Math.cos(jib) * 7, yaw: jib + PI / 2, roll: -PI / 2, sx: 17, sy: 6.4, color: '#b02a16' });

    // ---- crusher
    const cz = hazards.find((h) => h.type === 'crusher'), cy = height(cz.x, cz.z), cs = Math.sin(cz.yaw), cc = Math.cos(cz.yaw); fixed.west.push({ g: crusherHousing(), at: { x: cz.x, y: cy, z: cz.z, yaw: cz.yaw } });
    const jaws = add(scatter(jawGeometry(), kitMat, [{ x: cz.x, y: cy, z: cz.z }, { x: cz.x, y: cy, z: cz.z }])); jaws.instanceMatrix.setUsage(THREE.DynamicDrawUsage); jaws.boundingSphere.radius += 10;

    // ---- signs and paint on the ground
    const atlas = signAtlas(), signs = [], frame = hoardingFrame();
    for (const p of of('hoarding')) { const o = { x: p.x, y: p.y, z: p.z, yaw: p.yaw + PI - p.turn }; fixed[p.x < -40 ? 'west' : 'east'].push({ g: frame, at: o }); signs.push(signQuad(p.sign, 8, 3, { ...o, y: p.y + 3.5 }, .16)); }
    { const p = put(BRIDGE.s - 2.3, 0), y = Math.min(...of('bridge-leg').map((q) => q.y)); signs.push(signQuad(SIGN.HOME, 15, 3.4, { x: p.x, y: y + 7.6, z: p.z, yaw: p.yaw + PI }, 0)); const q = put(BRIDGE.s + 2.3, 0); signs.push(signQuad(SIGN.THRIFT, 13, 3.0, { x: q.x, y: y + 7.6, z: q.z, yaw: q.yaw }, 0)); }
    { const s = Math.sin(cz.yaw) * 4.3, c = Math.cos(cz.yaw) * 4.3; signs.push(signQuad(SIGN.CRUSHER, 9, 2.6, { x: cz.x - s, y: cy + 9.0, z: cz.z - c, yaw: cz.yaw + PI }, 0)); }
    add(new THREE.Mesh(mergeQuads(signs), atlas.board)).castShadow = true;
    const marks = [decalGeometry(top, drop.x, drop.z, drop.yaw, 9, 9, 10, .04, SIGN.uv(SIGN.RING)), decalGeometry(top, cz.x, cz.z, cz.yaw, 12, 7.5, 10, .04, SIGN.uv(SIGN.STRIPES)), decalGeometry(top, cz.x - cs * 34, cz.z - cc * 34, cz.yaw + PI, 8, 7, 8, .04, SIGN.uv(SIGN.JAWS))];
    { const p = at(CRANE.drop.s - 32, CRANE.drop.lat); marks.push(decalGeometry(top, p.x, p.z, p.yaw + PI, 7, 9, 8, .04, SIGN.uv(SIGN.LOOK))); }
    const paintMesh = add(new THREE.Mesh(mergeQuads(marks), atlas.paint)); paintMesh.receiveShadow = true; paintMesh.renderOrder = 1; paintMesh.layers.set(LAYER.NOREFLECT); seenFrom(paintMesh, 180);
    const y0 = top(drop.x, drop.z), shade = add(new THREE.Mesh(decalGeometry((x, z) => top(x + drop.x, z + drop.z) - y0, 0, 0, drop.yaw, 8.4, 8.4, 8, .06), atlas.shade)); shade.position.set(drop.x, y0, drop.z); shade.renderOrder = 2; shade.layers.set(LAYER.NOREFLECT); shade.visible = false; seenFrom(shade, 220);

    // ---- the kicker, posts, small fixtures
    for (const r of ramps) if (r.kind === 'scrap') { const y = terrain.base(r.x, r.z); fixed.east.push({ g: scrapRamp(r, rampFloor(r, terrain, y)), at: { x: r.x, y, z: r.z, yaw: r.yaw } }); }
    { const beam = new Kit(); brick(beam, .30, 1, .05, RUST, [0, .5, -.14]); brick(beam, .30, 1, .05, RUST, [0, .5, .14]); brick(beam, .05, 1, .28, RUST, [0, .5, 0]); const g = beam.build({ ao: false }); for (const p of posts) fixed[p.x < -40 ? 'west' : 'east'].push({ g, at: { ...p, sy: p.h } }); }
    const tyres = [], fences = []; for (const w of ctx.walls) if (w.kind === 'tyres') layTyres(w.pts, height, rng, tyres);
    for (const st of STANDS) { const sg = st.side === 'L' ? -1 : 1; for (let s = st.s0; s < st.s0 + st.bays * BAY; s += 2.42) { const p = put(s + 1.2, sg * (at(s, 0).hw + st.off - 1.4)); fences.push({ ...p, yaw: p.yaw + (sg > 0 ? 0 : PI) + (rng() - .5) * .03, color: ['#a62a17', '#d9c79c', '#1f5a5c', '#d9c79c'][fences.length % 4] }); } }
    const drums = of('fire-drum'); for (const p of drums) fires.push({ x: p.x, y: p.y + 1.45, z: p.z, sx: 1.0, sy: 1.6 });

    // ---- meshes
    for (const pile of piles) pile.cars.forEach((list, i) => add(scatter(G.car[i], wreckMat, list)));
    // one mesh per third of the zone: what stands behind you is not drawn
    const thirds = (geometry, material, list, far = 0) => { for (const [a, b] of [[-1e9, -205], [-205, -12], [-12, 1e9]]) { const part = list.filter((o) => o.x >= a && o.x < b); if (!part.length) continue; const m = add(scatter(geometry, material, part)); if (far) seenFrom(m, far); } };
    thirds(G.box, kitMat, boxes); thirds(G.bus, kitMat, buses);
    const bay = scaffoldBay(BAY); for (const list of bays) add(scatter(bay, kitMat, list));
    const folk = personGeometry(), folkMat = crowdMaterial(mat.dustify); for (const list of crowd) { const m = add(seenFrom(scatter(folk, folkMat, list, { cast: false }), 260)); m.name = 'crowd'; }
    thirds(tyreStack(), kitMat, tyres, 190); add(seenFrom(scatter(barrier(), kitMat, fences, { cast: false }), 220)); add(scatter(fireDrum(), kitMat, drums.map((p) => ({ ...p })), { small: true })); add(scatter(scrapHeap(1), wreckMat, heaps, { cast: false }));
    add(scatter(floodlight(), kitMat, of('floodlight').map((p) => ({ ...p, y: p.y - .1, yaw: p.yaw + (p.face > 0 ? PI : 0), scale: 1 }))));
    for (const half of ['west', 'east']) { const m = add(new THREE.Mesh(fuse(fixed[half]), fixedMat)); m.castShadow = m.receiveShadow = true; m.name = 'fixed-' + half; }
    const plane = (a, b) => new THREE.PlaneGeometry(1, 1, a, b).translate(.5, 0, 0);
    add(scatter(plane(12, 4), mat.makeCloth({ color: '#ffffff', stripe: '#2a1f1a', flutter: .16 }), banners));
    add(seenFrom(scatter(plane(4, 1), mat.makeCloth({ color: '#ffffff', flutter: .30 }), [...bunting, ...flags], { cast: false }), 240));
    add(scatter(new THREE.PlaneGeometry(1, 1), mat.makeFire({ heat: 7 }), fires, { cast: false, receive: false }));

    // ---- warning lamps: crusher portal, drop zone posts, crane top
    const beacons = [], lampAt = (o, group2) => { beacons.push({ ...o, group2 }); };
    for (const x of [-5.4, 5.4]) for (const z of [-4.35]) lampAt({ x: cz.x + cc * x + cs * z, y: cy + 7.0, z: cz.z - cs * x + cc * z, scale: .42 }, 0);
    for (const s of [CRANE.drop.s - 9, CRANE.drop.s + 9]) { const p = put(s, -(at(s, 0).hw + 1.9)); lampAt({ x: p.x, y: p.y + 2.5, z: p.z, scale: .30 }, 1); fixed.pole = (fixed.pole || []).concat({ g: polePart(2.4), at: p }); }
    lampAt({ x: cr.x, y: cr.y + 62.9, z: cr.z, scale: .55 }, 2);
    if (fixed.pole) add(new THREE.Mesh(fuse(fixed.pole), fixedMat)).castShadow = true;
    const lamps = add(scatter(new THREE.SphereGeometry(1, 10, 6), mat.makeGlow({ color: '#ffffff', intensity: 1 }), beacons.map((b) => ({ ...b, color: '#200400' })), { cast: false, receive: false })); lamps.instanceColor.setUsage(THREE.DynamicDrawUsage); seenFrom(lamps, 500);

    // ---- motion
    const uHype = folkMat.userData.uHype, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), tint = new THREE.Color(), ground = y0;
    let iDrop = -1, iJaw = -1, hang = drop.height, hype = .3, wasShut = false, wasDown = false;
    const setLamp = (i, k, r = 1, g = .12, b = .02) => { tint.setRGB(r * k, g * k, b * k); lamps.setColorAt(i, tint); };
    const placeJaws = (on) => {
      for (let i = 0; i < 2; i++) { const side = i ? -1 : 1, d = side * 6 * (1 - on); Q.setFromAxisAngle(UP, cz.yaw + (i ? PI : 0)); P.set(cz.x + cc * d, cy, cz.z - cs * d); jaws.setMatrixAt(i, M.compose(P, Q, ONE)); }
      jaws.instanceMatrix.needsUpdate = true;
    };
    placeJaws(0);

    return {
      group,
      update(dt, race) {
        const list = race.hazards; if (iDrop < 0) { iDrop = list.findIndex((h) => h.zone === 'scrapyard' && h.type === 'drop'); iJaw = list.findIndex((h) => h.zone === 'scrapyard' && h.type === 'crusher'); }
        const d = list[iDrop], j = list[iJaw], t = race.time;
        if (d) {
          const lift = Math.max(0, d.y - ground), idle = lift > 4 && !d.on ? 1 - d.warn : 0;
          // the magnet lets go, then chases the wreck down, and carries it up again
          if (d.on) hang += Math.max(-17 * dt, Math.min(0, lift - hang)); else hang = lift;
          const sway = idle * .55 * Math.sin(t * 1.1), yaw = d.yaw + .35 * Math.sin(t * .45) * (d.on ? 0 : 1);
          wreck.position.set(d.x + sway * Math.cos(jib), ground + lift, d.z - sway * Math.sin(jib)); wreck.rotation.set(idle * .05 * Math.sin(t * 1.3), yaw, d.on && lift > .1 ? (drop.height - lift) * .012 : 0);
          magnet.position.set(d.x + sway * Math.cos(jib), ground + hang + 1.3, d.z - sway * Math.sin(jib));
          cables.position.set(d.x, jibY + 1, d.z); cables.scale.set(1, jibY + 1 - magnet.position.y - 2.9, 1); cables.rotation.y = jib;
          const near = 1 - Math.min(1, lift / drop.height); shade.visible = d.warn > .02 || lift < 2; atlas.shade.opacity = Math.min(.95, d.warn * .7 + near * .35); { const k = Math.min(1, .3 + d.warn * .3 + near * .45); shade.scale.set(k, 1, k); }
          const blink = d.warn > 0 && lift > .5 ? .35 + .65 * (Math.sin(t * 22) > 0 ? 1 : 0) : 0; setLamp(2, .15 + 9 * blink); setLamp(3, .15 + 9 * blink);
          const down = d.on > 0 && lift < .3; if (down && !wasDown && particles) for (let i = 0; i < 18; i++) { const a = i / 18 * 6.283; particles.emit(i % 3 ? 'dust' : 'spark', d.x + Math.sin(a) * 2, ground + .3, d.z + Math.cos(a) * 2, Math.sin(a) * 7, 2 + (i % 4), Math.cos(a) * 7, 1.6); } wasDown = down;
        }
        if (j) {
          placeJaws(j.on); const blink = j.warn > 0 ? .3 + .7 * (Math.sin(t * 19) > 0 ? 1 : 0) : 0; setLamp(0, .2 + 10 * blink); setLamp(1, .2 + 10 * (j.warn > 0 ? 1.3 - blink : 0));
          const shut = j.on > .97; if (shut && !wasShut && particles) for (let i = 0; i < 14; i++) particles.emit(i & 1 ? 'spark' : 'dust', cz.x + cs * (i / 14 - .5) * 4, cy + .4 + (i % 5) * .7, cz.z + cc * (i / 14 - .5) * 4, (i % 3 - 1) * 4, 3 + i % 3, (i % 4 - 1.5) * 4, 1.1); wasShut = shut;
        }
        setLamp(4, Math.sin(t * 2.4) > .2 ? 7 : .3); lamps.instanceColor.needsUpdate = true;
        // the crowd wakes up when a car is on the straight, and never quite sits down on the last lap
        let want = race.phase === 'countdown' ? .8 : .28; for (const c of race.cars) if (c.zone === 'scrapyard' && (c.s > 2800 || c.s < 300)) want = Math.max(want, c.human >= 0 || c.pos === 1 ? 1 : .75);
        hype += (want - hype) * Math.min(1, dt * 2.2); uHype.value = hype;
      },
    };
  },
};

// ---------------------------------------------------------------- small geometry used once or fused

const cache = new Map(), once = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
/** Pole with an optional crossbar at the top. */
function polePart(h, bar = 0) { return once(`pole${h}|${bar}`, () => { const k = new Kit(); k.bar([0, -.3, 0], [0, h, 0], .075, RUST, false, 6); if (bar) k.bar([-bar / 2 - .3, h - .25, 0], [bar / 2 + .3, h - .25, 0], .045, MAT.iron, false, 5); k.spike(.07, .5, MAT.iron, [0, h, 0], undefined, false, 5); return k.build({ ao: false }); }); }
function cableGeometry() { const k = new Kit(); for (const [x, z] of [[-.22, -.3], [.22, -.3], [-.22, .3], [.22, .3]]) k.bar([x, 0, z], [x * .8, -1, z * .8], .035, MAT.black, false, 4, false); k.box(1.5, .001, 1.9, MAT.iron, [0, 0, 0], undefined, false, .0001); return k.build({ ao: false, ground: null }); }
function hoardingFrame() {
  const k = new Kit(); for (const x of [-3.2, 0, 3.2]) { k.bar([x, -.3, 0], [x, 5.2, 0], .10, RUST, false, 5); k.bar([x, 0, -2.2], [x, 3.6, -.05], .07, MAT.iron, false, 5); }
  for (const y of [2.2, 3.5, 4.8]) brick(k, 8.2, .12, .08, MAT.wood, [0, y, .05]); brick(k, 8.1, 3.08, .05, RUST, [0, 3.5, .11]); return k.build({ cell: .25 });
}
const tyreTint = (i) => (i % 9 < 1 ? '#b8ad95' : i % 9 < 2 ? '#8d2614' : '#1d1b1a');
function layTyres(pts, height, rng, out) {
  let carry = 0; for (let i = 0; i + 1 < pts.length; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z); for (let d = carry; d < L; d += 1.04) { const t = d / L, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; out.push({ x, y: height(x, z) - .04, z, yaw: rng() * 6, sy: 1.25 + rng() * .2, color: tyreTint(out.length) }); carry = d + 1.04 - L; } }
}
/** The kicker: doors and bonnets welded over a pipe frame. Local z = up the ramp, origin at its foot; the profile matches terrain.rampRise. */
function scrapRamp(r, floor) {
  const k = new Kit(), rise = (a) => (a < r.blend ? r.m * a * a / (2 * r.blend) : r.m * (a - r.blend / 2)), n = 7, m = 4, tones = ['#a5482a', '#c0902c', '#4d7f7c', '#8b8577', '#7c2f22', '#6d6c3a'];
  for (let i = 0; i < n; i++) for (let q = 0; q < m; q++) {
    const a = r.len * i / n, b = r.len * (i + 1) / n + .06, x0 = -r.hw + 2 * r.hw * q / m, x1 = x0 + 2 * r.hw / m, lift = .012 + ((i * 3 + q * 5) % 3) * .012, y = (x, z) => floor(x, Math.min(z, r.len)) + rise(Math.min(z, r.len)) + lift;
    k.hex([[x0, y(x0, a) - .09, a], [x1, y(x1, a) - .09, a], [x0, y(x0, a), a], [x1, y(x1, a), a], [x0, y(x0, b) - .09, b], [x1, y(x1, b) - .09, b], [x0, y(x0, b), b], [x1, y(x1, b), b]], paint(tones[(i * 2 + q * 3) % 6], .6, .9), false, .02);
  }
  const top = floor(0, r.len) + rise(r.len); for (const x of [-r.hw + .1, -r.hw / 3, r.hw / 3, r.hw - .1]) { k.bar([x, -.2, r.len - .15], [x, top - .06, r.len - .15], .09, RUST, false, 5); k.bar([x, rise(3) - .1, 3], [x, top - .1, r.len], .07, RUST, false, 5); k.bar([x, -.1, r.len - 3], [x, top - .2, r.len - .2], .05, MAT.iron, false, 4); }
  for (let i = 0; i < 8; i++) brick(k, r.hw / 4, .30, .06, i & 1 ? MAT.black : YELLOW, [-r.hw + (i + .5) * r.hw / 4, top - .10, r.len + .05]);
  for (const sx of [-1, 1]) for (let i = 1; i < 4; i++) k.spike(.09, .7, MAT.steel, [sx * (r.hw + .02), rise(r.len * i / 3.2) - .05, r.len * i / 3.2], [0, 0, -sx * 1.1], false, 5);
  k.chain([-r.hw, top - .3, r.len], [r.hw, top - .3, r.len], .35, MAT.iron, false, .2); return k.build({ cell: .14 });
}
/** Merge plain position/normal/uv geometries. */
function mergeQuads(list) {
  let nv = 0, ni = 0; for (const g of list) { nv += g.attributes.position.count; ni += g.index.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = new Uint32Array(ni); let v = 0, i = 0;
  for (const g of list) { P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3); U.set(g.attributes.uv.array, v * 2); for (const q of g.index.array) I[i++] = q + v; v += g.attributes.position.count; }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.BufferAttribute(U, 2)); o.setIndex(new THREE.BufferAttribute(I, 1)); o.computeBoundingSphere(); return o;
}
