// Keeps scenery cheap without the zone builders having to think about it. Three jobs, all decided per camera:
//   * drop what would be only a few pixels tall, or stands behind a hill (in the canyon that is half of everything),
//   * draw heavy meshes in pieces, each with its own frustum test and with 1 of 4 levels of detail.
// The coarse levels are made here by merging vertices that fall into the same small cube. That suits welded hardware: chamfers,
// bolts and thin rods vanish first, exactly when they are smaller than a pixel. All levels share the vertex buffers of the original.
//
// It works per view because three.js calls update(camera) on every object with isLOD for every camera it draws.
import * as THREE from 'three';
import { LAYER } from '../render/shared.js';
import { standIn } from '../render/dust.js';

const LEVELS = [{ from: 55, cell: 0.10 }, { from: 170, cell: 0.38 }, { from: 400, cell: 1.0 }];    // metres; cells are about a pixel at that distance in a quarter-screen view
const QUALITY = { low: { tiny: 0.034, near: 0.42 }, medium: { tiny: 0.022, near: 0.7 }, high: { tiny: 0.016, near: 1 }, ultra: { tiny: 0.010, near: 1.8 } };
const HEAVY = 3500, PART = 10000, SPAN = 110, MAX_PARTS = 6;      // triangles before a mesh is worth treating / splitting, metres, pieces
const REFLECTED = 1 << LAYER.NOREFLECT;

const m4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), eye = new THREE.Vector3(), scale = new THREE.Vector3(), frustum = new THREE.Frustum(), view = new THREE.Matrix4();

let where = new Int32Array(0), kind = new Int32Array(0), rep = new Int32Array(0), table = new Int32Array(0);     // scratch, kept between calls: a world has a thousand of these to do
/** Triangle list with nearby vertices merged. Corners keep their own normal and colour, so flat faces stay flat. */
function simplify(g, index, cell) {
  const at = (name) => { const a = g.attributes[name]; return a ? { a: a.array, k: a.itemSize, unit: a.normalized && !(a.array instanceof Float32Array) ? (a.array instanceof Uint8Array ? 1 / 255 : a.array instanceof Uint16Array ? 1 / 65535 : 1) : 1 } : null; };
  const { a: P, k: p } = at('position'), N = at('normal'), C = at('color'), B = at('skinIndex'), n = P.length / p, inv = 1 / cell, out = []; let bits = 10; while (1 << bits < Math.min(n, index.length) * 2) bits++;
  if (rep.length < n) { where = new Int32Array(n); kind = new Int32Array(n); rep = new Int32Array(n).fill(-1); } if (table.length < 1 << bits) table = new Int32Array(1 << bits); table.fill(-1, 0, 1 << bits);
  const mask = (1 << bits) - 1;
  const vertex = (i) => {
    if (rep[i] >= 0) return rep[i];
    const h = (Math.imul(Math.round(P[i * p] * inv), 73856093) ^ Math.imul(Math.round(P[i * p + 1] * inv), 19349663) ^ Math.imul(Math.round(P[i * p + 2] * inv), 83492791)) | 0; let k = 0;
    if (N) { const j = i * N.k, x = N.a[j], y = N.a[j + 1], z = N.a[j + 2], a = Math.abs(x), b = Math.abs(y), c = Math.abs(z); k = a > b && a > c ? (x > 0 ? 1 : 2) : b > c ? (y > 0 ? 3 : 4) : z > 0 ? 5 : 6; }
    if (C) k += 7 * (Math.round(C.a[i * C.k] * C.unit * 9) + 10 * Math.round(C.a[i * C.k + 1] * C.unit * 9)); if (B) k += 700 * B.a[i * B.k];      // a wheel never melts into the body
    where[i] = h; kind[i] = k; let s = Math.imul(h ^ Math.imul(k, 40503), 0x9e3779b1) >>> (32 - bits);
    for (;;) { const r = table[s]; if (r < 0) { table[s] = i; return (rep[i] = i); } if (where[r] === h && kind[r] === k) return (rep[i] = r); s = (s + 1) & mask; }
  };
  for (let t = 0; t < index.length; t += 3) { const i = index[t], j = index[t + 1], q = index[t + 2], a = vertex(i), b = vertex(j), c = vertex(q); if (where[i] !== where[j] && where[j] !== where[q] && where[i] !== where[q]) out.push(a, b, c); }
  for (let t = 0; t < index.length; t++) rep[index[t]] = -1;
  return out;
}

/** Splits a list of items (with x, z and weight) into compact groups: cut the longest side in half until pieces are small. */
function groups(xs, zs, weight) {
  const all = Uint32Array.from(xs, (_, i) => i), done = [], open = [all];
  while (open.length) {
    const g = open.pop(); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const i of g) { x0 = Math.min(x0, xs[i]); x1 = Math.max(x1, xs[i]); z0 = Math.min(z0, zs[i]); z1 = Math.max(z1, zs[i]); }
    if (g.length < 2 || g.length * weight < PART || Math.max(x1 - x0, z1 - z0) < SPAN || done.length + open.length + 2 > MAX_PARTS) { done.push(g); continue; }
    const wide = x1 - x0 > z1 - z0, cut = wide ? (x0 + x1) / 2 : (z0 + z1) / 2, a = g.filter((i) => (wide ? xs[i] : zs[i]) < cut), b = g.filter((i) => (wide ? xs[i] : zs[i]) >= cut); if (!a.length || !b.length) { done.push(g); continue; } open.push(a, b);
  }
  return done;
}

const light = (g, index) => { const k = new THREE.BufferGeometry(); for (const [name, a] of Object.entries(g.attributes)) k.setAttribute(name, a); k.setIndex(index.length && g.attributes.position.count < 65536 ? new THREE.BufferAttribute(Uint16Array.from(index), 1) : new THREE.BufferAttribute(Uint32Array.from(index), 1)); return k; };

/** Only plain, opaque, lit, still meshes are taken apart. Everything else keeps its single draw call. */
function eligible(o) {
  const g = o.geometry, m = o.material; if (Array.isArray(m) || !m.isMeshStandardMaterial || m.transparent || o.isSkinnedMesh || o.isBatchedMesh || g.isInstancedBufferGeometry || g.morphAttributes.position || g.drawRange.count !== Infinity || g.attributes.position.usage !== THREE.StaticDrawUsage) return false;
  for (const a of Object.values(g.attributes)) if (a.isInstancedBufferAttribute || a.isInterleavedBufferAttribute) return false;
  return !o.isInstancedMesh || o.instanceMatrix.usage === THREE.StaticDrawUsage;
}

function sample(o, samples) {
  const pts = [], add = () => pts.push(v3.x, v3.y, v3.z);
  if (o.isInstancedMesh) for (let i = 0, st = Math.max(1, o.count / samples); i < o.count; i += st) { o.getMatrixAt(Math.floor(i), m4); v3.setFromMatrixPosition(m4); add(); }
  else { const a = o.geometry.attributes.position; for (let i = 0, st = Math.max(1, a.count / samples); i < a.count; i += st) { v3.fromBufferAttribute(a, Math.floor(i)); add(); } }
  return pts;
}

const CAR_LEVELS = [{ from: 0, cell: 0 }, { from: 22, cell: 0.035 }, { from: 48, cell: 0.08 }, { from: 110, cell: 0.2 }], bodies = new WeakMap();
/**
 * Coarser bodies for cars further away: a field of eight is a quarter of a million triangles otherwise, twice with their shadows.
 * @param {THREE.Group} group of one car  @returns {(metres: number) => void} call it before the car is drawn for a camera that far away
 */
export function carDetail(group) {
  const body = group.children.find((o) => o.isSkinnedMesh), full = body.geometry; let steps = bodies.get(full);
  if (!steps) bodies.set(full, steps = CAR_LEVELS.map((l) => { if (!l.cell) return full; const g = light(full, simplify(full, full.index.array, l.cell)); g.boundingSphere = full.boundingSphere; return g; }));
  return (metres) => { let i = steps.length - 1; while (metres < CAR_LEVELS[i].from) i--; body.geometry = steps[i]; };
}

let land = null;
/** Tells the scenery where the ground is, so that what stands behind a hill need not be drawn. @param {object} terrain from sim/terrain.js */
export function hideBehind(terrain) { land = terrain; }
/** True when a ridge stands clearly between the eye and this point. */
function buried(x, y, z) {
  const { H, n, cell, min } = land, dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, steps = Math.min(80, Math.ceil(Math.hypot(dx, dz) / 5));
  for (let i = 2; i < steps - 1; i++) { const k = i / steps, X = Math.round((eye.x + dx * k - min) / cell), Z = Math.round((eye.z + dz * k - min) / cell); if (X >= 0 && Z >= 0 && X < n && Z < n && H[Z * n + X] > eye.y + dy * k + 1.5) return true; }
  return false;
}
const EVERY = 6;                                                  // frames between two looks at the same thing
/** Remembers per player whether a thing that never moves is behind a hill. Null when it is too wide to judge by nine points. */
function lookout(o, box, mesh = o) {
  if (mesh.isInstancedMesh ? mesh.instanceMatrix.usage !== THREE.StaticDrawUsage : mesh.isPoints || mesh.isLine) return null;
  const b = box.clone().applyMatrix4(o.matrixWorld); if (!(Math.max(b.max.x - b.min.x, b.max.z - b.min.z) < 130)) return null;
  return { b, o, at: Float32Array.from([0, 5, 10, 12, 13, 14], (i) => o.matrixWorld.elements[i]), hid: new Uint8Array(4), turn: Math.floor(Math.random() * EVERY) };
}
function behind(l, camera, jumped, mirror) {
  const { slot, frame } = camera.userData; if (!l || !land || slot === undefined) return false;
  if (!mirror && (jumped || (frame + l.turn) % EVERY === 0)) {        // the water mirror looks from under the ground: it believes the real eye
    const e = l.o.matrixWorld.elements, a = l.at, b = l.b; let hid = Math.abs(e[12] - a[3]) + Math.abs(e[13] - a[4]) + Math.abs(e[14] - a[5]) < 0.01 && Math.abs(e[0] - a[0]) + Math.abs(e[5] - a[1]) + Math.abs(e[10] - a[2]) < 0.01;
    for (let j = 0; hid && j < 9; j++) hid = buried(b.min.x + (b.max.x - b.min.x) * (j % 3) / 2, b.max.y + 1, b.min.z + (b.max.z - b.min.z) * Math.floor(j / 3) / 2); l.hid[slot] = hid ? 1 : 0;
  }
  return l.hid[slot] === 1;
}

/** Wrap a finished group in this and add it to the scene. A mesh may set userData.far (metres) to vanish earlier than its size asks for. */
export class SceneLod extends THREE.Object3D {
  constructor(root, { quality = 'high', far = 1100 } = {}) { super(); this.isLOD = true; this.autoUpdate = true; this.levels = []; this.root = root; this.far = far; this.items = null; this.name = root.name; this.eyes = [0, 1, 2, 3].map(() => new THREE.Vector3(0, 1e6, 0)); this.setQuality(quality); this.add(root); }
  setQuality(q) { const s = QUALITY[q] || QUALITY.high; this.tiny = s.tiny; this.near = s.near; }

  /** Looks at every mesh once. Runs by itself on the first draw; call it while loading to spread the work. */
  collect() {
    this.root.updateMatrixWorld(true); this.items = []; const list = []; this.root.traverse((o) => { if ((o.isMesh || o.isPoints || o.isLine) && o.geometry?.attributes.position && o.frustumCulled) list.push(o); });
    for (const o of list) {
      const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; if (!Number.isFinite(b.min.y)) continue; let k = 1;
      if (o.isInstancedMesh) { k = 0; for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m4); k = Math.max(k, scale.setFromMatrixScale(m4).y); } }
      const world = scale.setFromMatrixScale(o.matrixWorld).y, tall = Math.max(b.max.y - b.min.y, 0.3) * k * world, size = k * world || 1, tris = (g.index ? g.index.count : g.attributes.position.count) / 3, all = tris * (o.isInstancedMesh ? o.count : 1);
      const item = { o, tall, far: o.userData.far ?? this.far, casts: o.castShadow, mask: 0, parts: null };
      if (all > HEAVY && eligible(o)) item.parts = this.split(o, tris, size); if (!item.parts) { const p = sample(o, 28); if (!p.length) continue; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 2]); z1 = Math.max(z1, p[i + 2]); } item.pts = new Float32Array(p); item.slack = 8 + Math.hypot(x1 - x0, z1 - z0) / Math.sqrt(p.length / 3) * 0.6; }
      if (!item.parts) { if (o.isInstancedMesh) o.computeBoundingBox(); item.look = lookout(o, o.isInstancedMesh ? o.boundingBox : b); } this.items.push(item);
    }
    this.ball = new THREE.Box3().setFromObject(this.root).getBoundingSphere(new THREE.Sphere()); this.reach = 120 + 1.3 * this.items.reduce((m, i) => (i.casts ? Math.max(m, i.tall) : m), 0);
  }

  split(o, tris, size) {
    const g = o.geometry, base = g.index ? g.index.array : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i), cells = LEVELS.map((l) => l.cell / size), parts = [];
    const make = (geo, matrices, colors) => { let m; if (matrices) { m = new THREE.InstancedMesh(geo, o.material, matrices.count); m.instanceMatrix = matrices; if (colors) m.instanceColor = colors; m.material = standIn(m); } else m = new THREE.Mesh(geo, o.material);
      m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder; m.customDepthMaterial = o.customDepthMaterial; m.layers.mask = o.layers.mask; m.matrixAutoUpdate = false; m.updateMatrix(); m.visible = false; m.name = o.name; return m; };
    const ladder = (index) => { const out = [null]; let last = index.length; for (const c of cells) { const s = last > 180 ? simplify(g, index, c) : null; if (s && s.length < last * 0.8) { out.push(s); last = s.length; } else out.push(null); } return out; };   // null: same as the level before
    if (o.isInstancedMesh) {
      const xs = new Float32Array(o.count), zs = new Float32Array(o.count); for (let i = 0; i < o.count; i++) { xs[i] = o.instanceMatrix.array[i * 16 + 12]; zs[i] = o.instanceMatrix.array[i * 16 + 14]; }
      const geos = ladder(base).map((s) => s && light(g, s)); geos[0] = g; for (let i = 1; i < 4; i++) geos[i] ||= geos[i - 1];
      for (const set of groups(xs, zs, tris)) {
        const im = new THREE.InstancedBufferAttribute(new Float32Array(set.length * 16), 16), ic = o.instanceColor && new THREE.InstancedBufferAttribute(new Float32Array(set.length * 3), 3); set.forEach((from, to) => { im.array.set(o.instanceMatrix.array.subarray(from * 16, from * 16 + 16), to * 16); if (ic) ic.array.set(o.instanceColor.array.subarray(from * 3, from * 3 + 3), to * 3); });
        const steps = []; geos.forEach((geo, i) => { const m = i && geo === geos[i - 1] ? steps[i - 1] : make(geo, im, ic); if (m !== steps[i - 1]) { if (i) m.boundingSphere = steps[0].boundingSphere; else m.computeBoundingSphere(); } steps.push(m); });
        steps[0].computeBoundingBox(); parts.push({ steps, ball: steps[0].boundingSphere, look: lookout(o, steps[0].boundingBox, steps[0]), now: -1 });
      }
    } else {
      const P = g.attributes.position, nt = base.length / 3, xs = new Float32Array(nt), zs = new Float32Array(nt); for (let t = 0; t < nt; t++) { xs[t] = P.getX(base[t * 3]); zs[t] = P.getZ(base[t * 3]); }
      const sets = groups(xs, zs, 1), box = new THREE.Box3();
      for (const set of sets) {
        let index = base; if (sets.length > 1) { index = new Uint32Array(set.length * 3); set.forEach((t, i) => { index[i * 3] = base[t * 3]; index[i * 3 + 1] = base[t * 3 + 1]; index[i * 3 + 2] = base[t * 3 + 2]; }); }
        box.makeEmpty(); for (const i of index) box.expandByPoint(v3.fromBufferAttribute(P, i)); const ball = box.getBoundingSphere(new THREE.Sphere()), steps = [];
        ladder(index).forEach((s, i) => { if (i && !s) { steps.push(steps[i - 1]); return; } const geo = i ? light(g, s) : sets.length > 1 ? light(g, index) : light(g, base); geo.boundingSphere = ball; geo.boundingBox = box.clone(); steps.push(make(geo)); }); parts.push({ steps, ball, look: lookout(o, box), now: -1 });
      }
    }
    for (const p of parts) for (const m of new Set(p.steps)) o.add(m);
    parts.stamp = o.isInstancedMesh ? o.instanceMatrix.version : g.attributes.position.version; parts.geometry = g; parts.material = o.material; parts.count = o.count; parts.layer = o.layers.mask; o.layers.mask = 0; o.userData.split = true; return parts;     // drawn by its pieces from now on
  }

  // Someone animates this mesh after all: throw the pieces away and draw the original again.
  restore(i) { for (const p of i.parts) for (const m of new Set(p.steps)) m.removeFromParent(); i.o.layers.mask = i.parts.layer; i.o.userData.split = false; const pts = sample(i.o, 28); i.pts = new Float32Array(pts); i.slack = 60; i.parts = null; }

  update(camera) {
    if (!this.items) this.collect(); eye.setFromMatrixPosition(camera.matrixWorld);
    const all = !camera.isPerspectiveCamera || camera.far < 1, mirror = !(camera.layers.mask & REFLECTED), coarse = camera.userData.coarse || 1, tiny = this.tiny * coarse * (mirror ? 4.5 : 1), k = this.near / coarse * (mirror ? 0.6 : 1);   // the engine's one-off shadow bake looks at nothing and wants everything
    // A whole place out of sight and too far to throw a shadow into the picture: nobody has to look at its hundred parts.
    this.root.visible = all || !Number.isFinite(this.ball.radius) || eye.distanceTo(this.ball.center) - this.ball.radius < this.reach || frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)).intersectsSphere(this.ball); if (!this.root.visible) return;
    const slot = camera.userData.slot, was = this.eyes[slot], jumped = !!was && !mirror && was.distanceToSquared(eye) > 100; if (was && !mirror) was.copy(eye);
    for (const i of this.items) {
      const o = i.o;
      if (i.parts) {
        const q = i.parts; if ((o.isInstancedMesh ? o.instanceMatrix.version : o.geometry.attributes.position.version) !== q.stamp || o.geometry !== q.geometry || o.count !== q.count) { this.restore(i); continue; }
        if (o.material !== q.material) { q.material = o.material; for (const p of q) for (const m of p.steps) m.material = standIn(m, o.material); }
        for (const p of q) {
          const d = v3.copy(p.ball.center).applyMatrix4(o.matrixWorld).distanceTo(eye) - p.ball.radius * o.matrixWorld.getMaxScaleOnAxis(), on = all || (d < Math.min(i.far, i.tall / tiny) && !(d > (i.casts ? 120 + i.tall * 1.3 : 40) && behind(p.look, camera, jumped, mirror))), lv = !on ? -1 : all ? 1 : d < LEVELS[0].from * this.near ? 0 : d < LEVELS[1].from * k ? 1 : d < LEVELS[2].from * k ? 2 : 3;
          if (lv !== p.now) { if (p.now >= 0) p.steps[p.now].visible = false; if (lv >= 0) p.steps[lv].visible = true; p.now = lv; } if (lv >= 0 && i.casts) p.steps[lv].castShadow = all || d < 120 + i.tall * 1.3;
        }
        continue;
      }
      if (all) { this.show(i, true); if (i.casts) o.castShadow = true; continue; }
      const p = i.pts, e = o.matrixWorld.elements; let near = 1e12; for (let j = 0; j < p.length; j += 3) { const x = e[0] * p[j] + e[4] * p[j + 1] + e[8] * p[j + 2] + e[12] - eye.x, y = e[1] * p[j] + e[5] * p[j + 1] + e[9] * p[j + 2] + e[13] - eye.y, z = e[2] * p[j] + e[6] * p[j + 1] + e[10] * p[j + 2] + e[14] - eye.z, d = x * x + y * y + z * z; if (d < near) near = d; }
      const d = Math.sqrt(near) - i.slack; this.show(i, d < Math.min(i.far, i.tall / tiny) && !(d > (i.casts ? 120 + i.tall * 1.3 : 40) && behind(i.look, camera, jumped, mirror))); if (i.casts) o.castShadow = d < 120 + i.tall * 1.3;    // farther casters cannot reach the crisp shadow map; the baked one has them
    }
  }
  // Layers, not .visible: zones switch .visible themselves (flames, steam).
  show(i, on) { if (on) { if (i.mask) { i.o.layers.mask = i.mask; i.mask = 0; } } else if (!i.mask) { i.mask = i.o.layers.mask || 1; i.o.layers.mask = 0; } }
}
