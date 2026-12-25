// Building blocks for the scrapyard and the overlook: crushed cars, buses, containers, scaffold bays, tyres, crowd,
// and the small helpers that turn lists of placements into instanced or fused meshes.
import * as THREE from 'three';
import { Kit, MAT, paint, skin } from '../../cars/kit.js';
import { shared, LAYER } from '../../render/shared.js';
import { createRng } from '../../sim/rng.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const WHITE = { c: 0xffffff, r: .6, m: 0, w: .52 };                  // painted steel whose colour comes from the instance
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = V(0, 0, 0), _s = V(1, 1, 1), _c = new THREE.Color();

/** Matrix from a placement { x, y, z, yaw, pitch, roll, sx, sy, sz, scale }. Pitch and roll turn first, yaw last. */
export function matrixOf(o, out = new THREE.Matrix4()) {
  const k = o.scale ?? 1; _q.setFromEuler(_e.set(o.pitch || 0, o.yaw || 0, o.roll || 0, 'YXZ'));
  return out.compose(_p.set(o.x, o.y, o.z), _q, _s.set(k * (o.sx ?? 1), k * (o.sy ?? 1), k * (o.sz ?? 1)));
}

/** One InstancedMesh from a list of placements; `color` tints. */
export function scatter(geometry, material, list, { cast = true, receive = true, small = false } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length)); mesh.count = list.length;
  list.forEach((o, i) => { mesh.setMatrixAt(i, matrixOf(o, _m)); if (o.color !== undefined) mesh.setColorAt(i, _c.set(o.color)); });
  mesh.castShadow = cast; mesh.receiveShadow = receive; mesh.matrixAutoUpdate = false;
  if (small) mesh.layers.set(LAYER.NOREFLECT);
  if (list.length) mesh.computeBoundingSphere();
  return mesh;
}

/** The world drops things that look smaller than about 1/60 of the view. Flat, thin or low things that must stay readable from further away say so here (metres). */
export function seenFrom(mesh, metres) {
  let k = mesh.scale.y; if (mesh.isInstancedMesh) for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, _m); k = Math.max(k, _s.setFromMatrixScale(_m).y); } _s.set(1, 1, 1);
  const g = mesh.geometry; g.computeBoundingBox(); const h = metres * .0165 / k; if (g.boundingBox.max.y - g.boundingBox.min.y < h) g.boundingBox.max.y = g.boundingBox.min.y + h; return mesh;
}

/** Fuse kit geometries into one static geometry. items: [{ g, at: placement, color? }] */
export function fuse(items) {
  let nv = 0, ni = 0; for (const { g } of items) { nv += g.attributes.position.count; ni += g.index.count; }
  const out = new THREE.BufferGeometry(), first = items[0].g.attributes, arrays = {};
  for (const k in first) { const a = first[k]; arrays[k] = new a.array.constructor(nv * a.itemSize); out.setAttribute(k, new THREE.BufferAttribute(arrays[k], a.itemSize, a.normalized)); }
  const index = new Uint32Array(ni), n3 = new THREE.Matrix3(); let v0 = 0, i0 = 0;
  for (const { g, at, color } of items) {
    const n = g.attributes.position.count, P = arrays.position, N = arrays.normal, C = arrays.color; matrixOf(at, _m); n3.getNormalMatrix(_m);
    for (const k in arrays) arrays[k].set(g.attributes[k].array, v0 * first[k].itemSize);
    if (color !== undefined) _c.set(color);
    for (let i = v0; i < v0 + n; i++) {
      _p.fromArray(P, i * 3).applyMatrix4(_m).toArray(P, i * 3); _p.fromArray(N, i * 3).applyMatrix3(n3).normalize().toArray(N, i * 3);
      if (color !== undefined) { C[i * 3] *= _c.r; C[i * 3 + 1] *= _c.g; C[i * 3 + 2] *= _c.b; }
    }
    const I = g.index.array; for (let i = 0; i < I.length; i++) index[i0 + i] = I[i] + v0;
    v0 += n; i0 += I.length;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1)); out.computeBoundingSphere(); return out;
}

/** Cheap 10-triangle block with a turn: slats, planks, windows, posts by the hundred. */
export function brick(k, w, h, l, mat, p = [0, 0, 0], r = [0, 0, 0]) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), c = [];
  for (let i = 0; i < 8; i++) c.push(V((i & 1 ? .5 : -.5) * w, (i & 2 ? .5 : -.5) * h, (i & 4 ? .5 : -.5) * l).applyQuaternion(q).add(V(...p)).toArray());
  return k.chunk(c, mat);
}
const rod = (k, a, b, r, mat) => k.bar(a, b, r, mat, false, 4, false);

/** Colours of cars that have stood in the sun for thirty years. */
export const SCRAP_TINTS = ['#4d7f7c', '#c0902c', '#93371d', '#bfae8c', '#6d6c3a', '#587386', '#6b3a20', '#2f2b28', '#b9571d', '#8b8577', '#7c2f22', '#a08a4c'];

/**
 * A car that has been through the press: 160 triangles, 4.5 m long, wheels gone, windows squashed to slits. Length along z.
 * @param {number} seed @param {{ L?: number, H?: number, cab?: [number, number] }} o  cab: first and last segment with windows
 */
export function crushedCar(seed, { L = 4.5, W = 1.82, H = 1.2, cab = [1, 2] } = {}) {
  const rng = createRng('wreck-' + seed), j = (a) => (rng() - .5) * 2 * a, k = new Kit(), Z = [-.5, -.27, .03, .27, .5], rings = [];
  Z.forEach((zz, i) => {
    const end = i === 0 || i === 4, tall = i > cab[0] - 1 && i < cab[1] + 2 && !end ? 1 : .62, w = W / 2 * (end ? .9 : 1), y1 = H * (tall + j(.07)), belt = H * (.46 + j(.05)), z = zz * L;
    const q = (x, y) => [x + j(.07), Math.max(0, y + j(.04)), z + j(.12)];
    rings.push([q(-w * .84, .02), q(w * .84, .02), q(w, H * .2), q(w * 1.02, belt), q(w * .9, belt + .05), q(w * .84, y1 - .10), q(w * .62, y1), q(-w * .62, y1 + j(.09)), q(-w * .84, y1 - .10), q(-w * .9, belt + .05), q(-w * 1.02, belt), q(-w, H * .2)]);
  });
  const slit = { ...MAT.void, r: .6 };
  k.add(skin(rings, { crease: .45, seamI: [0, 1, 3, 4], seamJ: [0, 1, 3, 5, 6, 7, 8, 10, 12], mats: (i, a) => (a === 0 || a === 1 || a === 11 ? MAT.iron : (a === 4 || a === 8) && i >= cab[0] && i <= cab[1] ? slit : null) }), WHITE);
  // empty wheel arches: flat black hexagons just proud of the doors
  for (const sx of [-1, 1]) for (const z of [-.34, .34]) {
    const pos = [], nor = [], edge = [], x = sx * (W / 2 + .035); for (let a = 0; a < 5; a++) for (const t of [null, a, a + 1]) { const u = t === null ? Math.PI / 2 : t / 5 * Math.PI, r = t === null ? 0 : .40; pos.push(x, .06 + Math.sin(u) * r, z * L + sx * Math.cos(u) * r * -1); nor.push(sx, 0, 0); edge.push(0, 0, 9, 9); }
    k.add({ pos, nor, edge }, MAT.void);
  }
  brick(k, W * .88, .13, .12, MAT.chrome, [j(.08), H * .36, L * .5 + .03], [j(.1), j(.08), j(.07)]);
  brick(k, W * .84, .13, .12, MAT.steel, [j(.08), H * .38, -L * .5 - .03], [j(.1), j(.08), j(.09)]);
  return k.build({ cell: .12, ground: null });
}

/** A coach: 10.6 m along z, nose at +z, standing on its wheels at y = 0. Body takes the instance colour. */
export function bus() {
  const k = new Kit(), half = [[0, .42], [1.18, .42], [1.27, .56], [1.27, 1.5], [1.24, 1.56], [1.17, 2.44], [1.03, 2.78], [.66, 3.0], [0, 3.05]];
  const at = (z, kx, ky, y0 = .42) => ({ z, pts: half.map(([x, y]) => [x * kx, y0 + (y - y0) * ky]) });
  k.loft([at(-5.3, .93, .96), at(-5.12, 1, 1), at(-1.6, 1, 1), at(2, 1, 1), at(4.75, 1, 1), at(5.3, .92, .94)], WHITE, { seamZ: [0, 1, 2, 3, 4, 5], seamP: [2, 3, 5, 8], mats: (i, p) => (p === 0 || p === 1 ? MAT.iron : null) });
  const glass = { ...MAT.void, r: .3 }, board = paint('#6f5a3c', .9, .7);
  for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) {               // windows: mostly dark holes, some boarded, some barred
    const z = -4.35 + i * 1.32, b = (i * 5 + (sx > 0 ? 2 : 0)) % 7; brick(k, .16, .74, 1.06, b === 0 ? board : glass, [sx * 1.205, 1.99, z], [0, 0, sx * .08]);
    if (b === 3 || b === 5) for (const dz of [-.3, 0, .3]) rod(k, [sx * 1.33, 1.56, z + dz], [sx * 1.26, 2.44, z + dz], .024, MAT.steel);
  }
  brick(k, 2.05, .98, .06, glass, [0, 1.98, 5.2], [-.10, 0, 0]); brick(k, .08, 1.0, .10, WHITE, [0, 1.98, 5.24], [-.10, 0, 0]);
  brick(k, 1.9, .8, .06, glass, [0, 2.0, -5.24], [.06, 0, 0]);
  brick(k, 2.62, .30, .24, MAT.steel, [0, .62, 5.42]); brick(k, 2.5, .26, .2, MAT.iron, [0, .62, -5.38]);
  for (const x of [-.82, .82]) k.lathe([[.17, 0], [.15, .06], [0, .06]], 7, MAT.lamp, [x, 1.05, 5.33], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) brick(k, 1.1, .05, .06, MAT.iron, [0, .9 + i * .15, 5.36]);
  for (const x of [-1.06, 1.06]) for (const z of [-3.2, 3.3]) k.lathe([[.52, 0], [.52, .34], [.30, .36], [0, .30]], 9, MAT.rubber, [x - Math.sign(x) * .16, .5, z], [0, 0, -Math.sign(x) * Math.PI / 2]);
  brick(k, 2.62, .07, 10.2, { ...MAT.black, w: .5 }, [0, 1.22, -.1]);    // painted waist band
  brick(k, 1.2, .16, 1.0, MAT.steel, [0, 3.12, -2.6]); brick(k, 1.0, .14, .8, MAT.iron, [.1, 3.11, 1.6]);
  return k.build({ cell: .2, warp: .03 });
}

/** 20-foot container, 6.06 m along z, corrugated. Takes the instance colour. */
export function container() {
  const k = new Kit(), L = 6.06, W = 2.44, H = 2.59, n = 11;
  for (const sx of [-1, 1]) {                                          // one pleated sheet per side
    const top = [], low = []; for (let i = 0; i <= n * 2; i++) { const z = -L / 2 + .12 + (L - .24) * i / (n * 2), x = sx * (W / 2 - (i & 1 ? .02 : .09)); top.push([x, H - .12, z]); low.push([x, .14, z]); }
    k.add(skin(sx > 0 ? [low, top] : [top, low], { closed: false, crease: .3 }), WHITE);
  }
  for (const y of [.08, H - .06]) for (const x of [-W / 2 + .06, W / 2 - .06]) brick(k, .14, .16, L, WHITE, [x, y, 0]);
  for (const x of [-W / 2 + .07, W / 2 - .07]) for (const z of [-L / 2 + .07, L / 2 - .07]) brick(k, .16, H, .16, WHITE, [x, H / 2, z]);
  brick(k, W - .1, .06, L - .1, WHITE, [0, H - .05, 0]); brick(k, W - .2, H - .2, .06, WHITE, [0, H / 2, L / 2 - .08]); brick(k, W - .2, H - .2, .06, WHITE, [0, H / 2, -L / 2 + .08]);
  for (const x of [-.7, -.25, .25, .7]) rod(k, [x, .15, L / 2 + .01], [x, H - .15, L / 2 + .01], .028, MAT.steel);
  brick(k, .05, H - .3, .03, MAT.void, [0, H / 2, L / 2 - .03]);
  return k.build({ cell: .25, ground: null });
}

/**
 * One 12 m bay of grandstand scaffold. Local z runs along the road, +x points away from it; the front bus stands at x 0.2..2.8.
 * BAY_ROWS lists where people stand: [x, y].
 */
export const BAY_ROWS = [[1.5, 3.24], [4.2, 4.72], [6.0, 6.12], [7.8, 7.52]];
export function scaffoldBay(length = 12.2) {
  const k = new Kit(), tube = { ...MAT.steel, w: .8 }, rust = { ...MAT.rust, w: .6 }, plank = MAT.wood, h = length / 2;
  const cols = [3.3, 5.1, 6.9, 8.7, 10.4], decks = BAY_ROWS.map((r) => r[1]), roof = 11.3;
  for (const z of [-h, -h / 3, h / 3]) cols.forEach((x, i) => { rod(k, [x, 0, z], [x, i < 3 ? decks[i + 1] + 1 : roof - (i === 3 ? .5 : 0), z], .055, i & 1 ? rust : tube); brick(k, .34, .05, .34, MAT.iron, [x, .03, z]); });
  for (const y of [1.9, 3.6]) for (const x of [3.3, 6.9, 10.4]) rod(k, [x, y, -h], [x, y, h], .045, tube);
  for (const z of [-h, h / 3]) { for (const y of [1.9, 3.6]) rod(k, [3.3, y, z], [10.4, y, z], .045, rust); rod(k, [3.3, .2, z], [6.9, 3.6, z], .04, tube); rod(k, [10.4, .2, z], [6.9, 3.6, z], .04, tube); rod(k, [6.9, 3.6, z], [10.4, 7.4, z], .04, tube); }
  for (const s of [-1, 1]) rod(k, [10.4, .2, s * h * .95], [10.4, 7.2, s * h * .1], .045, rust);
  decks.forEach((y, i) => {
    const x = BAY_ROWS[i][0];
    if (i) { for (const dx of [-.62, 0, .62]) brick(k, .56, .07, length * (dx ? .995 : .97), plank, [x + dx, y - .04, dx * .3]); brick(k, .06, .34, length, i & 1 ? rust : paint('#7a5a2a', .8, .8), [x - .92, y - .24, 0]); }
    const fx = i ? x - .9 : .36, ry = y + 1.0;                          // front rail of every tier
    rod(k, [fx, ry, -h], [fx, ry, h], .035, tube); rod(k, [fx, y + .52, -h], [fx, y + .52, h], .028, tube);
    if (!i) for (const z of [-h * .92, -h * .3, h * .3]) rod(k, [fx, 3.0, z], [fx, ry, z], .035, tube);
  });
  // tin roof on the last two rows of poles: loose, mismatched sheets
  const sheets = ['#8a4a26', '#7d7466', '#5e6f6c', '#a07a3a'];
  for (let i = 0; i < 4; i++) brick(k, 4.6, .05, length / 4 * 1.04, paint(sheets[i], .75, .9), [8.7, roof - .1 + (i & 1) * .07, -h + (i + .5) * length / 4], [0, (i & 1 ? .02 : -.03), .13]);
  // skirts under the seats: hoarding boards and mesh, so you look at colour instead of an empty frame
  brick(k, .05, 1.1, length * .46, paint('#9a3a1c', .8, .9), [3.24, 4.0, -h * .48]); brick(k, .05, 1.0, length * .4, paint('#c3b48f', .85, .8), [3.22, 3.95, h * .5]);
  return k.build({ cell: .3 });
}

/** Three tyres in a stack, 0.84 m high. Takes the instance colour. */
export function tyreStack() {
  const k = new Kit(), pts = []; for (let i = 0; i < 3; i++) { const y = i * .28; pts.push([.39, y], [.50, y + .14]); }
  k.lathe([...pts, [.39, .84], [.22, .84], [.20, .5]], 8, { c: 0xffffff, r: .9, m: 0, w: 0 }, undefined, undefined, false, { crease: .5 });
  return k.build({ cell: .12 });
}

/** 2.4 m of trackside barrier: a concrete foot with a dented steel sheet on top. The sheet takes the instance colour. Length along z. */
export function barrier() {
  const k = new Kit(); k.taper([.62, 2.36], [.30, 2.36], .72, { c: 0x8d8478, r: .95, m: 0, w: 0 }, [0, .34, 0]); brick(k, .06, .52, 2.34, WHITE, [0, .92, 0]); brick(k, .05, .50, .05, MAT.iron, [.06, .9, 1.1]);
  return k.build({ cell: .12 });
}

/** Oil drum with punched air holes: the fire sits on top. */
export function fireDrum() {
  const k = new Kit(), m = paint('#6e2f17', .8, 1);
  k.lathe([[.29, 0], [.30, .28], [.315, .30], [.30, .32], [.30, .58], [.315, .60], [.30, .62], [.29, .9], [.26, .9], [.25, .66], [0, .64]], 10, m);
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; k.box(.09, .13, .03, { c: 0xff7a20, r: .5, m: 0, w: 0, k: 1 }, [Math.sin(a) * .295, .16, Math.cos(a) * .295], [0, a, 0], false, .01); }
  return k.build({ cell: .08 });
}

/** 15 m lattice mast with six lamps. The lamps look along local +x and down. */
export function floodlight() {
  const k = new Kit(), m = { ...MAT.rust, w: .7 }; k.truss([0, 0, 0], [0, 14.6, 0], .85, m, { bay: 2.95, chord: .075, lace: .04 });
  k.box(1.7, .5, 1.7, MAT.iron, [0, .2, 0]); k.box(.24, 1.9, 4.2, MAT.iron, [.15, 15.2, 0]);
  for (let i = 0; i < 6; i++) { const z = -1.4 + (i % 3) * 1.4, y = 14.75 + (i > 2 ? .95 : 0); k.lathe([[.30, -.24], [.46, .16], [.40, .17]], 9, MAT.black, [.42, y, z], [0, 0, -Math.PI / 2 - .5]); k.lathe([[.41, 0], [0, .06]], 9, MAT.lamp, [.55, y - .07, z], [0, 0, -Math.PI / 2 - .5]); }
  k.ladder([-.5, .4, 0], [-.5, 14.4, 0], MAT.steel, { side: [0, 0, 1], step: .9 });
  return k.build({ cell: .3 });
}

// ---------------------------------------------------------------- people

/** A spectator, 1.75 m, 60 triangles. aRig: x = which limb (0 body, 1 / 2 arms), y = 1 keeps the vertex colour from being tinted. */
export function personGeometry() {
  const P = [], N = [], C = [], R = [], v = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0);
  const block = (w, h, d, x, y, z, color, limb, keep, top = 1) => {
    const c = _c.set(color).clone(), k = []; for (let i = 0; i < 8; i++) { const t = i & 2 ? top : 1; k.push([x + (i & 1 ? .5 : -.5) * w * t, y + (i & 2 ? h : 0), z + (i & 4 ? .5 : -.5) * d * t]); }
    for (const f of [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [4, 5, 7, 6], [0, 2, 3, 1]]) for (const i of [0, 1, 2, 0, 2, 3]) {
      a.fromArray(k[f[1]]).sub(v.fromArray(k[f[0]])); b.fromArray(k[f[2]]).sub(v); a.cross(b).normalize();
      P.push(...k[f[i]]); N.push(a.x, a.y, a.z); C.push(c.r, c.g, c.b); R.push(limb, keep ? 1 : 0);
    }
  };
  block(.36, .86, .22, 0, 0, 0, '#3a322b', 0, true, .92);               // legs in one block: nobody sees them behind the rail
  block(.44, .62, .26, 0, .84, 0, '#ffffff', 0, false, 1.12);
  block(.20, .25, .22, 0, 1.50, 0, '#a9754f', 0, true, .9);
  block(.27, .12, .29, 0, 1.68, 0, '#c9b48a', 0, false, .8);            // hat or scarf in the shirt's colour
  block(.11, .60, .12, -.29, 1.38, 0, '#a9754f', 1, true); block(.11, .60, .12, .29, 1.38, 0, '#a9754f', 2, true);
  const g = new THREE.BufferGeometry(); for (const [k, d, n] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['aRig', R, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(d, n));
  g.computeBoundingSphere(); return g;
}

/** Crowd material: people jump and throw their arms up in the vertex shader. uHype 0..1 says how wild they are. */
export function crowdMaterial(dustify) {
  const uHype = { value: .3 }, m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uHype = uHype; if (!s.uniforms.uTime) s.uniforms.uTime = shared.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aRig; uniform float uHype;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (aRig.y > .5) vColor.rgb = color.rgb * (.55 + .75 * fract(instanceMatrix[3].x * 7.13));')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float id = fract(instanceMatrix[3].x * 3.71 + instanceMatrix[3].z * 1.37), t = uTime * (5.2 + 2.6 * id) + id * 40.;
  float mood = clamp(uHype * 1.5 - id * .7 + .12, 0., 1.), wave = .5 + .5 * sin(instanceMatrix[3].x * .16 - uTime * 2.4);
  float up = mood * (.55 + .45 * wave);                                // arms: hanging at rest, thrown up when the cars come past
  if (aRig.x > .5) { float s = aRig.x > 1.5 ? 1. : -1., a = mix(2.75, .35 + .45 * sin(t + s), up) * s; vec2 q = transformed.xy - vec2(s * .27, 1.40); float c = cos(a), n = sin(a); transformed.xy = vec2(s * .27, 1.40) + vec2(q.x * c + q.y * n, q.y * c - q.x * n); }
  transformed.x += .05 * sin(t * .5) * transformed.y; transformed.y += up * .34 * max(0., sin(t)); }`);
  };
  m.customProgramCacheKey = () => 'bonedry-crowd';
  m.userData.uHype = uHype; return dustify(m) || m;
}

/** Ground-hugging quad for painted markings. Follows the drivable surface a finger's width above it. uv 0..1. */
export function decalGeometry(top, x, z, yaw, w, l, seg = 8, lift = .035, uv = [0, 0, 1, 1]) {
  const g = new THREE.PlaneGeometry(w, l, seg, seg).rotateX(-Math.PI / 2), P = g.attributes.position, U = g.attributes.uv, s = Math.sin(yaw), c = Math.cos(yaw);
  for (let i = 0; i < P.count; i++) { const a = P.getX(i), b = P.getZ(i), X = x + a * c + b * s, Z = z - a * s + b * c; P.setXYZ(i, X, top(X, Z) + lift, Z); U.setXY(i, uv[0] + (uv[2] - uv[0]) * U.getX(i), uv[1] + (uv[3] - uv[1]) * U.getY(i)); }
  g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}

/** Rope that sags between two points, as one thin tube for a Kit. */
export function rope(k, a, b, sag, rad = .03, mat = MAT.black, n = 6) { return k.pipe([...Array(5)].map((_, i) => { const t = i / 4; return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), a.z + (b.z - a.z) * t]; }), rad, mat, false, n, 3); }

/** Point on that rope at t 0..1. */
export const ropeAt = (a, b, sag, t) => V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 4 * sag * t * (1 - t), a.z + (b.z - a.z) * t);

/** Knee-high drift of offcuts, pipes and panels: softens the line where a wall of cars meets the sand. */
export function scrapHeap(seed) {
  const rng = createRng('heap-' + seed), k = new Kit(), r = (a, b) => a + (b - a) * rng(), mats = [MAT.rust, MAT.iron, paint('#8a4a26', .8, 1), paint('#6f6a5c', .8, 1), paint('#4f6d69', .7, .9), MAT.steel];
  k.lathe([[2.0, -.1], [1.5, .22], [.8, .55], [0, .7]], 7, { ...MAT.rust, w: 1 });
  for (let i = 0; i < 20; i++) { const a = r(0, 6.28), d = Math.sqrt(rng()) * 1.9, y = .62 * (1 - d / 2.1); brick(k, r(.25, 1.2), r(.03, .3), r(.2, .9), mats[(rng() * 6) | 0], [Math.cos(a) * d, y + r(0, .15), Math.sin(a) * d], [r(-.9, .9), r(0, 3), r(-.9, .9)]); }
  for (let i = 0; i < 5; i++) { const a = r(0, 6.28), d = r(.2, 1.4); rod(k, [Math.cos(a) * d, .1, Math.sin(a) * d], [Math.cos(a + .6) * (d + 1), r(.5, 1.5), Math.sin(a + .6) * (d + 1)], r(.03, .07), mats[(rng() * 3) | 0]); }
  k.ring(.33, .14, MAT.rubber, [r(-1, 1), .45, r(-1, 1)], [r(.4, 1.2), 0, r(-.5, .5)], false, 9, 4);
  return k.build({ cell: .15 });
}

/** Height of the ground under a ramp, in the ramp's own frame (x across, a along) and relative to y0: ramps are built on it, so none of them floats on a slope. */
export const rampFloor = (r, terrain, y0) => (x, a) => terrain.base(r.x + r.sin * a + r.cos * x, r.z + r.cos * a - r.sin * x) - y0;
