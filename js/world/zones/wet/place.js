// Placing things: instanced copies, or many different kit parts baked into one mesh. Used by the swamp and the lagoon.
import * as THREE from 'three';
import { LAYER } from '../../../render/shared.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), S = new THREE.Vector3(), N3 = new THREE.Matrix3(), V = new THREE.Vector3();

/** Matrix of a placement { x, y, z, yaw, pitch, roll, scale: number | [x, y, z] }. Yaw turns last, like a car. */
export function poseOf(o, out = new THREE.Matrix4()) {
  const s = o.scale ?? 1; Array.isArray(s) ? S.set(...s) : S.setScalar(s);
  return out.compose(P.set(o.x || 0, o.y || 0, o.z || 0), Q.setFromEuler(E.set(o.pitch || 0, o.yaw || 0, o.roll || 0)), S);
}

/**
 * Copies of one geometry in one draw call.
 * @param {object[]} list placements, each may carry `tint` (linear [r, g, b] multiplier)
 * @param {{ cast?: boolean, receive?: boolean, clutter?: boolean }} [o] clutter: stays out of water reflections
 */
export function scatter(geometry, material, list, { cast = false, receive = true, clutter = false } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length)); mesh.count = list.length;
  const tinted = list.some((o) => o.tint), c = new THREE.Color();
  list.forEach((o, i) => { mesh.setMatrixAt(i, poseOf(o, M)); if (tinted) mesh.setColorAt(i, c.setRGB(...(o.tint || [1, 1, 1]))); });
  mesh.castShadow = cast; mesh.receiveShadow = receive; if (clutter) mesh.layers.set(LAYER.NOREFLECT);
  mesh.computeBoundingSphere(); return mesh;
}

/** Bakes [{ g, ...placement, tint? }] into one geometry. All `g` must have the same attributes (everything from Kit.build() does). */
export function bake(list) {
  let nv = 0, ni = 0; for (const p of list) { nv += p.g.attributes.position.count; ni += p.g.index.count; }
  const first = list[0].g, out = new THREE.BufferGeometry(), arr = {};
  for (const [k, a] of Object.entries(first.attributes)) { arr[k] = new a.array.constructor(nv * a.itemSize); out.setAttribute(k, new THREE.BufferAttribute(arr[k], a.itemSize, a.normalized)); }
  const index = new Uint32Array(ni); let v0 = 0, i0 = 0;
  for (const p of list) {
    const g = p.g, n = g.attributes.position.count, pos = g.attributes.position.array, nor = g.attributes.normal.array;
    poseOf(p, M); N3.getNormalMatrix(M);
    for (const [k, a] of Object.entries(g.attributes)) if (k !== 'position' && k !== 'normal') arr[k].set(a.array.subarray(0, n * a.itemSize), v0 * a.itemSize);
    for (let i = 0; i < n; i++) {
      V.fromArray(pos, i * 3).applyMatrix4(M).toArray(arr.position, (v0 + i) * 3); V.fromArray(nor, i * 3).applyMatrix3(N3).normalize().toArray(arr.normal, (v0 + i) * 3);
      if (p.tint) for (let c = 0; c < 3; c++) arr.color[(v0 + i) * 3 + c] *= p.tint[c];
    }
    const I = g.index.array; for (let i = 0; i < I.length; i++) index[i0 + i] = I[i] + v0;
    v0 += n; i0 += I.length;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1)); out.computeBoundingSphere(); return out;
}

/** One static mesh from baked parts. */
export function solid(list, material, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(bake(list), material); m.castShadow = cast; m.receiveShadow = receive; return m;
}

/** Points along a hanging cable from a to b (arrays), `sag` metres lower in the middle. */
export function cable(a, b, sag, n) {
  return [...Array(n + 1)].map((_, i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t), a[2] + (b[2] - a[2]) * t]; });
}
