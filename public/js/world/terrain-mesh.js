// Turns the baked height grid into chunks with levels of detail. Vertices are exactly the grid points of terrain.H,
// which terrain.ground passes through, so wheels touch what you see.
//
// One vertex buffer per chunk; the levels are just different index lists into it (every 1st, 2nd, 4th or 8th vertex).
// Each chunk also carries a skirt: a copy of its border that hangs down with the same normals. Neighbours at different
// levels may leave a hairline gap, and the skirt behind it is shaded exactly like the ground, so nothing shows.
import * as THREE from 'three';
import { LAYER } from '../render/shared.js';

const CELLS = 80;                                   // cells along a chunk (120 m)
const STEPS = [1, 2, 4, 8];
const BLOCK = 2;                                    // far away, 2 x 2 chunks become one mesh
export const LOD_RANGES = {                         // distance from the camera to the chunk's box where levels 1, 2, 3 begin
  low: [16, 90, 240], medium: [36, 140, 320], high: [64, 190, 420], ultra: [130, 280, 560],
};

/** One index list per level, shared by all chunks of the same size. */
function buildIndices(steps, CELLS) {
  const V = CELLS + 1;
  return steps.map((st) => {
    const out = [], at = (i, j) => j * V + i;
    for (let j = 0; j < CELLS; j += st) for (let i = 0; i < CELLS; i += st) {
      const a = at(i, j), b = at(i + st, j), c = at(i, j + st), d = at(i + st, j + st);
      // alternate the diagonal: a regular one draws visible stripes across slopes
      if (((i / st) + (j / st)) & 1) out.push(a, c, b, b, c, d); else out.push(a, c, d, a, d, b);
    }
    const base = V * V;                             // skirt vertices follow the grid: 4 sides of V vertices
    for (let side = 0; side < 4; side++) for (let i = 0; i < CELLS; i += st) {
      const top = (k) => (side === 0 ? at(k, 0) : side === 1 ? at(CELLS, k) : side === 2 ? at(k, CELLS) : at(0, k)), low = (k) => base + side * V + k;
      const a = top(i), b = top(i + st), c = low(i), d = low(i + st);
      if (side === 0 || side === 1) out.push(a, b, c, b, d, c); else out.push(a, c, b, b, c, d);
    }
    return new THREE.BufferAttribute(new Uint16Array(out), 1);
  });
}

/**
 * @param {object} terrain from sim/terrain.js
 * @param {THREE.Material} material
 * @returns {{ group: THREE.Group, setMaterial(m): void, setQuality(q: string): void, dispose(): void }}
 */
export function createTerrainMesh(terrain, material, { quality = 'high' } = {}) {
  const { H, n: N, cell: C, min: M0 } = terrain, V = CELLS + 1, count = (N - 1) / CELLS;
  const group = new THREE.Group(); group.name = 'terrain'; group.matrixAutoUpdate = false;
  const indices = buildIndices(STEPS, CELLS), lods = [], blocks = [], farIndices = buildIndices([1, 2], CELLS * BLOCK / 4);
  const h = (X, Z) => H[Math.min(N - 1, Math.max(0, Z)) * N + Math.min(N - 1, Math.max(0, X))];
  const total = V * V + 4 * V;
  for (let cz = 0; cz < count; cz++) for (let cx = 0; cx < count; cx++) {
    const pos = new Float32Array(total * 3), nor = new Int16Array(total * 4), ox = cx * CELLS, oz = cz * CELLS;
    const mx = M0 + (ox + CELLS / 2) * C, mz = M0 + (oz + CELLS / 2) * C;
    let lo = 1e9, hi = -1e9;
    const put = (k, i, j, drop) => {
      const X = ox + i, Z = oz + j, y = h(X, Z);
      // the same derivative terrain.normal takes (Catmull-Rom, +-0.75 m), written out for grid points
      const gx = (h(X - 2, Z) - 10 * h(X - 1, Z) + 10 * h(X + 1, Z) - h(X + 2, Z)) / 16, gz = (h(X, Z - 2) - 10 * h(X, Z - 1) + 10 * h(X, Z + 1) - h(X, Z + 2)) / 16;
      const l = 32767 / Math.hypot(gx, C, gz);
      pos[k * 3] = i * C - CELLS * C / 2; pos[k * 3 + 1] = y - drop; pos[k * 3 + 2] = j * C - CELLS * C / 2;
      nor[k * 4] = -gx * l; nor[k * 4 + 1] = C * l; nor[k * 4 + 2] = -gz * l;
      if (y < lo) lo = y; if (y > hi) hi = y;
    };
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) put(j * V + i, i, j, 0);
    for (let k = 0; k < V; k++) { const b = V * V; put(b + k, k, 0, 5); put(b + V + k, CELLS, k, 5); put(b + 2 * V + k, k, CELLS, 5); put(b + 3 * V + k, 0, k, 5); }
    const aPos = new THREE.BufferAttribute(pos, 3), aNor = new THREE.BufferAttribute(nor, 4, true);
    const box = new THREE.Box3(new THREE.Vector3(-CELLS * C / 2, lo - 5, -CELLS * C / 2), new THREE.Vector3(CELLS * C / 2, hi, CELLS * C / 2)), sphere = box.getBoundingSphere(new THREE.Sphere());
    const lod = new THREE.LOD(); lod.position.set(mx, 0, mz); lod.autoUpdate = false; lod.name = `terrain ${cx},${cz}`;
    lod.userData = { box: box.clone().translate(lod.position), level: 0 };
    for (let k = 0; k < STEPS.length; k++) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', aPos); g.setAttribute('normal', aNor); g.setIndex(indices[k]); g.boundingBox = box; g.boundingSphere = sphere;
      const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.castShadow = k < 3; m.matrixAutoUpdate = false; m.visible = k === 0;
      lod.add(m); lod.levels.push({ distance: k, hysteresis: 0, object: m });
    }
    lod.updateMatrix(); lod.matrixAutoUpdate = false; lods.push(lod);
  }

  // Far blocks: every 4th grid point of 2 x 2 chunks in one mesh. Saves about half of the ground's draw calls.
  for (let bz = 0; bz < count; bz += BLOCK) for (let bx = 0; bx < count; bx += BLOCK) {
    const K = CELLS * BLOCK / 4, W = K + 1, tot = W * W + 4 * W, pos = new Float32Array(tot * 3), nor = new Int16Array(tot * 4), size = CELLS * BLOCK * C, ox = bx * CELLS, oz = bz * CELLS; let lo = 1e9, hi = -1e9;
    const put = (k, i, j, drop) => { const X = ox + i * 4, Z = oz + j * 4, y = h(X, Z), gx = (h(X + 2, Z) - h(X - 2, Z)) / 2, gz = (h(X, Z + 2) - h(X, Z - 2)) / 2, l = 32767 / Math.hypot(gx, 2 * C, gz); pos[k * 3] = i * 4 * C - size / 2; pos[k * 3 + 1] = y - drop; pos[k * 3 + 2] = j * 4 * C - size / 2; nor[k * 4] = -gx * l; nor[k * 4 + 1] = 2 * C * l; nor[k * 4 + 2] = -gz * l; if (y < lo) lo = y; if (y > hi) hi = y; };
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) put(j * W + i, i, j, 0);
    for (let k = 0; k < W; k++) { const b = W * W; put(b + k, k, 0, 9); put(b + W + k, K, k, 9); put(b + 2 * W + k, k, K, 9); put(b + 3 * W + k, 0, k, 9); }
    const aPos = new THREE.BufferAttribute(pos, 3), aNor = new THREE.BufferAttribute(nor, 4, true), box = new THREE.Box3(new THREE.Vector3(-size / 2, lo - 9, -size / 2), new THREE.Vector3(size / 2, hi, size / 2)), sphere = box.getBoundingSphere(new THREE.Sphere());
    const block = new THREE.Object3D(); block.isLOD = true; block.autoUpdate = true; block.levels = []; block.name = `terrain block ${bx},${bz}`; block.matrixAutoUpdate = false;
    const near = []; for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) near.push(lods[(bz + j) * count + bx + i]);
    const far = farIndices.map((idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', aPos); g.setAttribute('normal', aNor); g.setIndex(idx); g.boundingBox = box; g.boundingSphere = sphere; const m = new THREE.Mesh(g, material); m.position.set(M0 + ox * C + size / 2, 0, M0 + oz * C + size / 2); m.updateMatrix(); m.matrixAutoUpdate = false; m.receiveShadow = m.castShadow = true; m.visible = false; return m; });
    block.add(...near, ...far); blocks.push({ block, near, far, box: box.clone().translate(far[0].position), level: -1 }); group.add(block);
  }
  let ranges = LOD_RANGES[quality] || LOD_RANGES.high;
  const eye = new THREE.Vector3();

  // three calls LOD.update once per rendered camera when autoUpdate is on. We replace it with a test against the box,
  // because the distance to the middle of a 120 m chunk says little about what is under the camera.
  const mirrored = (camera) => (camera.layers.mask & (1 << LAYER.NOREFLECT)) === 0;                 // the water mirror gets a coarser ground, but not close by: its pass also draws the sun shadow
  const pick = (lod, camera) => {
    eye.setFromMatrixPosition(camera.matrixWorld); const near = lod.userData.box.distanceToPoint(eye), d = near > ranges[0] ? near * (mirrored(camera) ? 1.8 : 1) * (camera.userData.coarse || 1) : near, k = d < ranges[0] ? 0 : d < ranges[1] ? 1 : d < ranges[2] ? 2 : 3;
    if (k === lod.userData.level) return; lod.levels[lod.userData.level].object.visible = false; lod.levels[k].object.visible = true; lod.userData.level = k;
  };
  for (const lod of lods) { lod.update = (camera) => pick(lod, camera); lod.autoUpdate = true; }
  const pickBlock = (b, camera) => {
    if (camera.far < 1) return showBlock(b, 0);                    // the engine's one-off shadow bake: a medium grid for the whole map
    eye.setFromMatrixPosition(camera.matrixWorld); const d = b.box.distanceToPoint(eye) * (mirrored(camera) ? 1.6 : 1) * (camera.userData.coarse || 1); showBlock(b, d < ranges[1] ? -1 : d < ranges[2] ? 0 : 1);
  };
  const showBlock = (b, k) => { if (k === b.level) return; b.level = k; for (const n of b.near) n.visible = k < 0; b.far.forEach((m, i) => { m.visible = i === k; }); };
  for (const b of blocks) b.block.update = (camera) => pickBlock(b, camera);

  return {
    group,
    setMaterial(m) { for (const lod of lods) for (const l of lod.levels) l.object.material = m; for (const b of blocks) for (const f of b.far) f.material = m; },
    setQuality(q) { ranges = LOD_RANGES[q] || LOD_RANGES.high; },
    dispose() { for (const lod of lods) for (const l of lod.levels) l.object.geometry.dispose(); for (const b of blocks) for (const f of b.far) f.geometry.dispose(); group.removeFromParent(); },
  };
}

/** The surface grid as a texture: red = SURF id (0..8) in a byte, one texel per grid point, no filtering. */
export function makeSurfaceTexture(terrain) {
  const t = new THREE.DataTexture(terrain.S, terrain.n, terrain.n, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = THREE.NearestFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}
