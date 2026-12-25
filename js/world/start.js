// Start and finish gantry: two scrap towers, a lattice beam, the title board, three start lamps and chequered cloth.
import * as THREE from 'three';
import { Kit, MAT, paint } from '../cars/kit.js';
import { kitMaterial } from '../cars/material.js';
import { gantryLayout } from '../sim/stations.js';
import { createRng } from '../sim/rng.js';
import { matrixOf, Faces, Glow, glowMaterial } from './build.js';
import { SceneLod } from './lod.js';

const TOP = 11.2, LAMP_Y = 7.7, LAMPS = [3.4, 0, -3.4];             // lamps read left to right for the driver (+x is left)

/** makeCloth paints stripes; the start line wants squares. */
function chequerCloth(mat) {
  const m = mat.makeCloth({ color: '#e8dcc0', stripe: '#14100d', flutter: 1.0 }), inner = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, r) => { inner.call(m, s, r); s.fragmentShader = s.fragmentShader.replace(/float band = [^;]+;/, 'float band = mod(floor(vFlagUv.x * 6.0) + floor(vFlagUv.y * 4.0), 2.0);'); };
  m.customProgramCacheKey = () => key() + '|chequer'; return m;
}

export function buildStart({ track, terrain, mat, signs }) {
  const L = gantryLayout(track), o = { ...L.mid, y: terrain.ground(L.mid.x, L.mid.z) }, inv = matrixOf(o).invert(), root = new THREE.Group(); root.name = 'start gantry';
  root.position.set(o.x, o.y, o.z); root.rotation.y = o.yaw;
  const foot = (q) => new THREE.Vector3(q.x, terrain.ground(q.x, q.z), q.z).applyMatrix4(inv), l = foot(L.left), rt = foot(L.right), k = new Kit(), r = createRng('gantry');
  const steel = paint('#3b3733', .6, .7), red = paint('#a02c16', .55, .7), bone = paint('#b9ab8c', .7, .7), rust = MAT.rust, wrecks = ['#7d2a1a', '#3c5560', '#8a7a52', '#5a6a4c'];

  for (const [f, s] of [[l, 1], [rt, -1]]) {
    // a tower: crushed cars for a foot, four chords, plates bolted on wherever something shook loose
    for (let i = 0; i < 3; i++) k.taper([3.0 - i * .25, 1.9], [2.8 - i * .25, 1.75, (r() - .5) * .2, 0], .86, paint(wrecks[(i + (s > 0 ? 0 : 2)) % 4], .7, .95), [f.x + (r() - .5) * .2, f.y + .40 + i * .86, f.z + (r() - .5) * .15], [0, (r() - .5) * .22, (r() - .5) * .05], false, .08);
    k.truss([f.x, f.y + 1.8, f.z], [f.x, TOP + 2.8, f.z], 1.45, steel, { bay: 1.5, chord: .095, lace: .042, seg: 6 });
    k.box(1.7, 1.3, .07, red, [f.x, f.y + 5.2, f.z - .82], [0, 0, .05]); k.box(1.2, .9, .07, bone, [f.x + .1, f.y + 7.4, f.z - .84], [0, 0, -.08]); k.box(1.9, .22, 1.9, steel, [f.x, TOP + 2.8, f.z]);
    for (const [a, b] of [[4.6, 3.2], [4.6, -3.2]]) k.bar([f.x, TOP - .4, f.z], [f.x + s * a, f.y - .6, f.z + b], .032, MAT.iron, false, 5);
    k.ladder([f.x + s * .82, f.y + 2.6, f.z], [f.x + s * .82, TOP + 2.6, f.z], MAT.iron, { side: [0, 0, 1] });
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2, y = f.y + .16 + (i % 3) * .30; k.lathe([[.40, 0], [.43, .10], [.40, .29], [.22, .29], [.20, .12]], 14, MAT.rubber, [f.x + Math.cos(a) * 2.2, y - .16, f.z + Math.sin(a) * 1.7]); }
    for (const z of [-.7, .7]) k.thorn([f.x, TOP + 2.9, f.z + z], [f.x + s * .5, TOP + 5.0, f.z + z * 1.5], .11, MAT.iron);
    k.bar([f.x, TOP + 2.8, f.z], [f.x, TOP + 7.4, f.z], .05, steel, false, 7);
  }
  k.truss([l.x, TOP, 0], [rt.x, TOP, 0], 1.35, steel, { bay: 1.55, chord: .085, lace: .038, seg: 5 });
  for (const x of [l.x * .5, rt.x * .42]) for (const [f] of [[l], [rt]]) if (Math.abs(f.x - x) < 16) k.bar([f.x, TOP + 5.6, 0], [x, TOP + .7, 0], .034, MAT.iron, false, 5);
  // title board with its frame, one lamp bar below it
  k.box(16.6, 3.0, .12, steel, [0, TOP + .15, -.92]); for (const x of [-8.1, -4, 0, 4, 8.1]) { k.box(.16, 3.5, .10, red, [x, TOP + .15, -.80]); k.box(.16, 3.5, .10, red, [x, TOP + .15, .80]); } k.box(16.6, 3.0, .12, steel, [0, TOP + .15, .92]);
  for (let i = 0; i < 9; i++) k.thorn([-8 + i * 2, TOP + 1.7, -.9], [-8 + i * 2 + (r() - .5) * .4, TOP + 2.5 + r() * .6, -.95], .07, MAT.iron);
  k.box(9.4, .26, .34, steel, [0, LAMP_Y + .95, 0]); for (const x of [-4.2, 4.2]) k.bar([x, LAMP_Y + 1, 0], [x, TOP - .5, 0], .06, steel);
  for (const x of LAMPS) { k.lathe([[.55, -.35], [.86, -.28], [.92, .28], [.80, .30], [.78, -.1], [.5, -.2]], 18, paint('#2a2623', .6, .6), [x, LAMP_Y, -.1], [-Math.PI / 2, 0, 0]); k.arch([x, LAMP_Y, -.62], .86, .05, .02, 0, 1, steel, false, { seg: 2 }); k.box(1.6, .08, .7, steel, [x, LAMP_Y + .92, -.55], [.14, 0, 0]); k.lathe([[.55, -.35], [.86, -.28], [.92, .28], [.80, .30], [.78, -.1], [.5, -.2]], 18, paint('#2a2623', .6, .6), [x, LAMP_Y, .1], [Math.PI / 2, 0, 0]); }
  for (const x of [l.x * .82, l.x * .68, rt.x * .86]) { k.bar([x, TOP - .6, 0], [x, TOP - 2.6, 0], .02, MAT.iron); k.cyl(.45, .45, .06, 14, rust, [x, TOP - 2.9, 0], [Math.PI / 2, 0, .3]); }
  const metal = kitMaterial({ dust: .6, dirt: [.2, 2.4] }), solid = new THREE.Mesh(k.build({ cell: .32, reach: 2.2 }), metal); solid.castShadow = solid.receiveShadow = true;

  const faces = new Faces(); faces.quad('title', 16.2, 2.7, [0, TOP + .15, -.99], [0, Math.PI, 0]); faces.quad('finish', 16.2, 2.7, [0, TOP + .15, .99]);
  for (const [f, s] of [[l, 1], [rt, -1]]) faces.quad('start', 2.6, 1.3, [f.x - s * .1, f.y + 3.5, f.z - .95], [0, Math.PI, s * .04]);
  const signage = new THREE.Mesh(faces.build(), signs);

  const glow = new Glow(); LAMPS.forEach((x, i) => { glow.add(new THREE.CircleGeometry(.76, 24), '#ff2008', 6.5, 'lamp', i, [x, LAMP_Y, -.32], [0, Math.PI, 0]); glow.add(new THREE.CircleGeometry(.76, 24), '#ff2008', 6.5, 'lamp', i, [x, LAMP_Y, .32]); });
  for (let i = 0; i < 40; i++) { const x = -8.2 + (i % 20) * .863, y = i < 20 ? TOP + 1.78 : TOP - 1.48; glow.add(new THREE.SphereGeometry(.07, 6, 5), '#ffcf90', 4.5, 'chase', (i < 20 ? i : 40 - i) / 8, [x, y, -1.02]); }
  for (const f of [l, rt]) glow.add(new THREE.SphereGeometry(.16, 8, 6), '#ff2a10', 6, 'neon', f.x, [f.x, TOP + 7.45, f.z]);
  const gm = glowMaterial(), light = new THREE.Mesh(glow.build(), gm), u = gm.userData.u;

  // chequered cloth: two banners on the tower masts, a row of pennants along the beam
  const spots = [[l.x, TOP + 6.3, 0, 3.6, 2.1, 0], [rt.x, TOP + 6.3, 0, 3.6, 2.1, Math.PI]], cloth = chequerCloth(mat);
  for (const x of [l.x * .9, l.x * .76, l.x * .62, l.x * .48, rt.x * .92, rt.x * .74, rt.x * .60]) spots.push([x, TOP - .75, .1, 2.0, 1.15, -Math.PI / 2, 1]);
  const flags = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, 14, 6).translate(.5, 0, 0), cloth, spots.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  spots.forEach(([x, y, z, w, h, a, hang], i) => flags.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(hang ? e.set(0, 0, a) : e.set(0, a + .5, 0)), new THREE.Vector3(w, h, 1)))); flags.castShadow = true; flags.userData.dynamic = true; flags.instanceMatrix.needsUpdate = true;

  root.add(solid, signage, light, flags); const group = new SceneLod(root); let blink = 0;
  return {
    group,
    update(dt, race) {
      blink += dt; const t = race.time, v = u.uLamps.value, count = race.phase === 'countdown';
      if (count) v.set(t >= -3 ? 1 : 0, t >= -2 ? 1 : 0, t >= -1 ? 1 : 0, 0);
      else if (t < 3 && t >= 0) v.set(1, 1, 1, 0);
      else if (race.phase === 'over') { const b = Math.floor(blink * 4) % 3; v.set(b === 0 ? 1 : 0, b === 1 ? 1 : 0, b === 2 ? 1 : 0, 0); }
      else v.set(0, .25 + .2 * Math.sin(blink * 2), 0, 0);
      u.uGo.value = (!count && t < 3 && t >= 0) || race.phase === 'over' ? 1 : 0;
    },
    dispose() { root.traverse((c) => c.geometry?.dispose()); metal.dispose(); cloth.dispose(); gm.dispose(); group.removeFromParent(); },
  };
}
