// Roadside boards: fuel warnings, zone names and chevrons. Chevrons are soft: a car knocks them flat and they swing back up.
import * as THREE from 'three';
import { Kit, MAT, paint } from '../cars/kit.js';
import { kitMaterial } from '../cars/material.js';
import { fuelBoards, chevrons, zoneSigns } from '../sim/stations.js';
import { createRng } from '../sim/rng.js';
import { matrixOf, mergeKit, Faces, Glow, glowMaterial } from './build.js';

const steel = paint('#3b3733', .6, .7), W = 5.4, H = 2.7;

/** One frame per zone, made of what lies around there. The board is W x H, its lower edge 1.5 m above the ground, facing -z. */
const FRAMES = {
  scrapyard(k) { for (const x of [-2.2, 2.2]) { k.bar([x, -.6, 0], [x, 4.7, 0], .09, MAT.rust, false, 8); for (let i = 0; i < 4; i++) k.lathe([[.40, 0], [.43, .1], [.40, .27], [.22, .27], [.2, .12]], 14, MAT.rubber, [x, i * .27, 0]); } k.box(W + .2, H + .2, .09, paint('#54636a', .6, .8), [0, 1.5 + H / 2, .02]); k.box(1.5, .5, .2, MAT.chrome, [0, 4.6, 0], [0, 0, .05]); },
  canyon(k) { for (const x of [-2.5, 2.5]) { k.taper([.55, .5], [.38, .36], 5.6, MAT.wood, [x, 2.0, .05], [0, 0, x * .012]); } k.box(6.6, .34, .30, MAT.wood, [0, 4.62, .05], [0, 0, .025]); k.box(W + .1, H + .1, .10, MAT.wood, [0, 1.5 + H / 2, .02]); for (const x of [-2, 2]) k.chain([x, 4.5, 0], [x, 4.1, 0], .02); },
  refinery(k) { for (const x of [-2.4, 2.4]) { k.bar([x, -.6, 0], [x, 4.9, 0], .13, paint('#b8301a', .5, .6), false, 10); k.ring(.17, .04, MAT.steel, [x, 1.1, 0]); k.ring(.17, .04, MAT.steel, [x, 4.5, 0]); } k.pipe([[-2.4, 4.9, 0], [-2.3, 5.35, 0], [2.3, 5.35, 0], [2.4, 4.9, 0]], .13, paint('#b8301a', .5, .6), false, 12, 10); k.box(W + .2, H + .2, .08, steel, [0, 1.5 + H / 2, .02]); },
  salt(k) { for (const x of [-2.5, -1.2, .1, 1.4, 2.6]) k.hex([[x - .10, -.5, .05], [x + .10, -.5, .05], [x - .07, 4.9 - Math.abs(x) * .28, .05], [x + .07, 4.9 - Math.abs(x) * .28, .05], [x - .10, -.5, .30], [x + .10, -.5, .30], [x - .07, 4.9 - Math.abs(x) * .28, .22], [x + .07, 4.9 - Math.abs(x) * .28, .22]], MAT.rust); k.box(W + .2, H + .2, .10, paint('#7d8a8a', .7, .95), [0, 1.5 + H / 2, 0]); },
  dunes(k) { for (const s of [-1, 1]) k.pipe([[s * 2.9, -.8, .1], [s * 3.3, 1.6, .1], [s * 2.9, 3.9, .1], [s * 1.5, 5.4, .1]], .20, MAT.bone, false, 12, 9, { rad2: .05, cap: true }); k.bar([-3.2, 4.3, .1], [3.2, 4.4, .1], .06, MAT.wood); k.box(W, H, .08, MAT.canvas, [0, 1.5 + H / 2, .02]); },
  swamp(k) { for (const x of [-2.3, 2.1]) k.taper([.42, .40], [.30, .28, x * .05, 0], 5.8, paint('#3a3a24', .95, .4), [x, 1.9, .05], [0, 0, -x * .03]); k.box(W + .1, H + .1, .10, paint('#3a3a24', .95, .4), [0, 1.5 + H / 2, .02], [0, 0, 0]); k.box(1.9, .3, .1, MAT.wood, [2.4, 1.1, -.04], [0, 0, -.5]); },
  lagoon(k) { for (const x of [-2.6, 2.6]) { k.cyl(.20, .17, 6.0, 9, MAT.wood, [x, 2.2, .1]); for (const y of [1.3, 4.5]) k.ring(.21, .035, MAT.canvas, [x, y, .1], undefined, false, 12, 5); } k.box(W + .1, H + .1, .10, MAT.wood, [0, 1.5 + H / 2, .02]); k.lathe([[.30, -.1], [.40, 0], [.30, .1], [.22, 0], [.30, -.1]], 16, paint('#c2401c', .7, .5), [-2.6, 5.0, -.12], [Math.PI / 2, 0, 0]); },
  overlook(k) { for (const x of [-2.3, 2.3]) k.truss([x, -.6, .1], [x, 5.4, .1], .38, steel, { bay: .5, chord: .03, lace: .014 }); k.box(W + .1, H + .1, .06, paint('#b9b2a2', .5, .5), [0, 1.5 + H / 2, 0]); for (const x of [-2.3, 2.3]) k.spike(.05, 1.4, MAT.iron, [x, 5.4, .1]); },
};

export function buildSigns({ track, terrain, signs }) {
  const group = new THREE.Group(); group.name = 'signs'; const ground = (q) => ({ ...q, y: terrain.ground(q.x, q.z) }), faces = new Faces(), glow = new Glow(), parts = [], r = createRng('signs');
  const metal = kitMaterial({ dust: .55, dirt: [.1, 1.4] });

  // --- fuel boards: 200 m and 100 m, always on the left, with a lamp that blinks
  const bk = new Kit(); for (const x of [-.85, .85]) bk.box(.16, 4.9, .14, MAT.wood, [x, 1.85, .10], [0, 0, x * .01]); bk.box(2.4, 3.15, .08, steel, [0, 2.95, 0]); bk.bar([-.85, .1, .2], [.85, 1.3, .2], .035, MAT.iron); bk.drum(paint('#c98a16', .6, .8), [1.35, .42, .25]); bk.cyl(.17, .20, .16, 10, steel, [0, 4.62, 0]); const board = bk.build({ cell: .12, reach: .7 });
  for (const b of fuelBoards(track)) { const m = matrixOf({ ...ground(b), yaw: b.yaw + .16, roll: (r() - .5) * .05 }); parts.push({ g: board, m }); faces.quad('d' + b.dist, 2.28, 3.04, [0, 2.95, -.055], [0, Math.PI, 0], { matrix: m }); glow.add(new THREE.SphereGeometry(.17, 10, 8), '#ff9a1e', 5, 'chase', b.dist / 200, [0, 4.80, 0]).parts.at(-1).applyMatrix4(m); }

  // --- zone names
  for (const z of zoneSigns(track)) { const k = new Kit(); FRAMES[z.zone](k); const m = matrixOf({ ...ground(z), yaw: z.yaw - .30 }, null, 1.3); parts.push({ g: k.build({ cell: .16, reach: .9 }), m }); faces.quad(z.zone, W - .15, H - .15, [0, 1.5 + H / 2, -.065], [0, Math.PI, 0], { matrix: m }); }

  const solid = new THREE.Mesh(mergeKit(parts), metal); solid.castShadow = solid.receiveShadow = true; solid.name = 'sign frames';
  const gm = glowMaterial(); group.add(solid, new THREE.Mesh(faces.build(), signs), new THREE.Mesh(glow.build(), gm));

  // --- chevrons
  const ck = new Kit(); ck.bar([0, -.5, 0], [0, 1.0, .02], .05, steel, false, 7); ck.box(1.5, 1.5, .05, steel, [0, 1.55, 0], undefined, false, .02); ck.lathe([[.40, 0], [.43, .1], [.40, .27], [.22, .27], [.2, .12]], 14, MAT.rubber, [0, 0, 0]);
  const list = chevrons(track).map((c) => ({ ...ground(c), tilt: 0, vel: 0, ax: 1, az: 0, on: false })), posts = new THREE.InstancedMesh(ck.build({ ao: false }), metal, list.length), plates = {};
  posts.castShadow = posts.receiveShadow = true; group.add(posts);
  for (const dir of [1, -1]) { const f = new Faces(); f.quad('chevron', 1.42, 1.42, [0, 1.55, -.032], [0, Math.PI, 0], { flip: dir < 0 }); f.quad('plain', 1.42, 1.42, [0, 1.55, .032]); const n = list.filter((c) => c.dir === dir).length; plates[dir] = new THREE.InstancedMesh(f.build(), signs, Math.max(1, n)); plates[dir].count = n; group.add(plates[dir]); }
  const slot = { 1: 0, [-1]: 0 }; for (const c of list) c.k = slot[c.dir]++;
  const m4 = new THREE.Matrix4(), qy = new THREE.Quaternion(), qt = new THREE.Quaternion(), ax = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const write = (c, i) => { qy.setFromAxisAngle(up, c.yaw + c.dir * .22); qt.setFromAxisAngle(ax.set(c.ax, 0, c.az), c.tilt); m4.compose(at.set(c.x, c.y, c.z), qt.multiply(qy), one); posts.setMatrixAt(i, m4); plates[c.dir].setMatrixAt(c.k, m4); };
  list.forEach(write); for (const m of [posts, plates[1], plates[-1]]) { m.computeBoundingSphere(); m.instanceMatrix.needsUpdate = true; }

  return {
    group,
    update(dt, race) {
      let moved = false;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        for (const car of race.cars) { const dx = c.x - car.x, dz = c.z - car.z; if (dx * dx + dz * dz > 3.4 || Math.abs(car.y - c.y) > 2 || car.speed < 2) continue; if (c.tilt < .5) { const l = car.speed || 1; c.ax = car.vz / l; c.az = -car.vx / l; c.vel = 5 + car.speed * .28; c.wait = 2.6; c.on = true; } }
        if (!c.on) continue; moved = true;
        // falls over in the direction it was hit, lies there, then gets up with a wobble
        if (c.wait > 0) { c.wait -= dt; c.tilt += c.vel * dt; c.vel += 9 * dt; if (c.tilt > 1.42) { c.tilt = 1.42; c.vel *= -.28; } } else { c.vel += (-c.tilt * 60 - c.vel * 5) * dt; c.tilt += c.vel * dt; if (Math.abs(c.tilt) < .004 && Math.abs(c.vel) < .02) { c.tilt = 0; c.on = false; } }
        write(c, i);
      }
      if (moved) for (const m of [posts, plates[1], plates[-1]]) m.instanceMatrix.needsUpdate = true;
    },
    dispose() { group.traverse((o) => o.geometry?.dispose()); metal.dispose(); gm.dispose(); group.removeFromParent(); },
  };
}
