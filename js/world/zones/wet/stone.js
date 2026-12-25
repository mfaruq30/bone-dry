// Water-worn boulders: a squashed sphere cut by a few planes, then dented by noise.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng } from '../../../sim/rng.js';
import { fbm } from '../../../sim/noise.js';

/** Boulder of about 1 m radius: 320 triangles, or 80 for pebbles (detail 1). */
export function boulder(seed, detail = 3) {
  const r = createRng('stone' + seed), src = new THREE.IcosahedronGeometry(1, detail); src.deleteAttribute('uv'); src.deleteAttribute('normal');
  const g = mergeVertices(src, 1e-4), P = g.attributes.position, v = new THREE.Vector3(), cuts = [...Array(9)].map(() => ({ n: new THREE.Vector3(r.normal(), r.normal() * 0.8, r.normal()).normalize(), d: r.range(0.62, 0.86) }));
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).normalize(); for (const c of cuts) { const k = v.dot(c.n) - c.d; if (k > 0) v.addScaledVector(c.n, -k * 0.88); }
    v.multiplyScalar(1 + 0.10 * fbm(v.x * 1.9 + seed * 7, v.z * 1.9 + v.y * 1.4, 3)); P.setXYZ(i, v.x, v.y * 0.86, v.z);
  }
  g.computeVertexNormals(); return g;
}
