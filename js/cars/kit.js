// BONE DRY welding kit: build wasteland hardware (cars, cranes, wrecks, pipes, tanks) from code and get ONE merged geometry.
//
//   import { Kit, MAT, paint } from '../cars/kit.js';
//   import { kitMaterial } from '../cars/material.js';
//   const k = new Kit();
//   k.box(2, .3, 4, paint('#8f1d14'), [0, 1, 0]);                 // chamfered box: w (x), h (y), l (z), material, centre
//   k.bar([-1, 0, 0], [-1, 3, 0], .06, MAT.iron, true);           // tube from a to b, `true` also adds the copy at -x
//   k.truss([0, 0, 0], [0, 12, 0], .8, MAT.rust);                 // lattice beam: crane masts, gantries
//   const mesh = new THREE.Mesh(k.build(), kitMaterial());        // one draw call, works with InstancedMesh too
//
// Conventions
//   Metres, +y up. `p` is a position [x,y,z], `r` an Euler rotation [x,y,z] in radians, `mirror` adds the copy at -x.
//   A material is a small record { c: colour, r: roughness, m: metalness, w: wear 0..1, k: KIND, heat: 0..1 }.
//   Everything is baked into vertex attributes, so any mix of materials is still one draw call with kitMaterial():
//     color            linear base colour
//     aSurf  (vec4)    roughness, metalness, wear, baked ambient occlusion
//     aEdge  (vec4)    u, v, half u, half v: metres from the centre of this panel. The shader chips paint near panel edges with it
//     aKind  (vec4)    kind (see KIND), heat (tempered exhaust colours and glow), per-part random seed, unused
//   Parts added inside k.fine(() => ...) (bolts, rivets, welds) go to the end of the index buffer:
//   geometry.userData.mainCount is the index count without them, so geometry.setDrawRange(0, mainCount) is a free LOD.
//   Edges should be chamfered: 30 mm on big panels, 6-15 mm on small parts. That highlight is what stops a box looking like a toy.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/** How the shader treats a part. TAIL lamps follow the brake, TYRE smooths its tread at speed, SPIN parts get no dirt gradient, TEAM takes the player colour. GLASS also means 'clean': no chips, bump or dust (glass, dark holes). */
export const KIND = { BODY: 0, LAMP: 1, TAIL: 2, TYRE: 3, SPIN: 4, TEAM: 5, WOOD: 6, GLASS: 7 };

/** Shared material records. Use paint() for painted steel. */
export const MAT = {
  chrome:  { c: 0xd2d8da, r: .13, m: 1, w: .16 },
  steel:   { c: 0x8f8d88, r: .40, m: 1, w: .5 },
  iron:    { c: 0x4d4945, r: .60, m: 1, w: .7 },
  black:   { c: 0x171513, r: .72, m: 0, w: .45 },              // painted black steel, dark interiors
  void:    { c: 0x050403, r: .95, m: 0, w: 0, k: KIND.GLASS },                // holes, insides of pipes
  rust:    { c: 0x6b3018, r: .92, m: 0, w: .9 },
  brass:   { c: 0xdcb65a, r: .30, m: 1, w: .3 },
  copper:  { c: 0xb8683c, r: .36, m: 1, w: .35 },
  rubber:  { c: 0x1c1a19, r: .86, m: 0, w: 0 },
  glass:   { c: 0x0a0d0e, r: .07, m: 0, w: 0, k: KIND.GLASS },
  bone:    { c: 0xcdbf9a, r: .80, m: 0, w: .22 },
  canvas:  { c: 0x8c7a55, r: .96, m: 0, w: 0 },
  leather: { c: 0x46291a, r: .70, m: 0, w: .12 },
  wood:    { c: 0x93795a, r: .90, m: 0, w: .25, k: KIND.WOOD },
  lamp:    { c: 0xffd890, r: .12, m: 0, w: 0, k: KIND.LAMP },
  tail:    { c: 0xe01a08, r: .15, m: 0, w: 0, k: KIND.TAIL },
  team:    { c: 0xffffff, r: .55, m: 0, w: .45, k: KIND.TEAM },  // painted in the player colour
};
/** Painted steel. @param c colour @param r roughness @param w wear 0..1 (0.4 cared for, 0.9 wreck) */
export const paint = (c, r = .5, w = .6) => ({ c, r, m: 0, w });

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const HALF_PI = Math.PI / 2;

/** Smooth curve through [t, value] pairs (sorted by t, either direction). Use it to drive loft sections. */
export function curve(pairs) {
  const P = [...pairs].sort((a, b) => a[0] - b[0]), n = P.length;
  const slope = P.map((_, i) => {                                  // monotone cubic: never overshoots a flat stretch
    if (i === 0 || i === n - 1) return 0;
    const a = (P[i][1] - P[i - 1][1]) / (P[i][0] - P[i - 1][0]), b = (P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0]);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  return (t) => {
    if (t <= P[0][0]) return P[0][1];
    if (t >= P[n - 1][0]) return P[n - 1][1];
    let i = 0; while (t > P[i + 1][0]) i++;
    const h = P[i + 1][0] - P[i][0], u = (t - P[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * P[i][1] + (u3 - 2 * u2 + u) * h * slope[i] + (3 * u2 - 2 * u3) * P[i + 1][1] + (u3 - u2) * h * slope[i + 1];
  };
}

// ---------------------------------------------------------------- raw shapes: { pos, nor, edge } plain arrays, non-indexed
const FACES = [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]];

/** Chamfered hexahedron from 8 Vector3 corners (index bit0 = +x, bit1 = +y, bit2 = +z). 44 triangles. */
export function hexa(c, ch = .03) {
  const cen = c.reduce((a, p) => a.add(p), V(0, 0, 0)).divideScalar(8);
  const pos = [], nor = [], edge = [], F = [];
  const ab = V(0, 0, 0), ac = V(0, 0, 0), mid = V(0, 0, 0);
  const tri = (a, b, d) => {                                       // each { p, n, e }; winding is fixed from the centre
    ab.subVectors(b.p, a.p); ac.subVectors(d.p, a.p); ab.cross(ac);
    mid.copy(a.p).add(b.p).add(d.p).divideScalar(3).sub(cen);
    for (const v of ab.dot(mid) < 0 ? [a, d, b] : [a, b, d]) { pos.push(v.p.x, v.p.y, v.p.z); nor.push(v.n.x, v.n.y, v.n.z); edge.push(v.e[0], v.e[1], v.e[2], v.e[3]); }
  };
  for (const f of FACES) {
    const q = f.map((i) => c[i]);
    const n = q[2].clone().sub(q[0]).cross(q[3].clone().sub(q[1])).normalize();
    const hu = (q[0].distanceTo(q[1]) + q[2].distanceTo(q[3])) / 4, hv = (q[1].distanceTo(q[2]) + q[3].distanceTo(q[0])) / 4;
    const k = Math.min(ch, hu * .45, hv * .45), m = {};
    f.forEach((id, i) => {
      const p = q[i].clone().addScaledVector(q[(i + 1) % 4].clone().sub(q[i]).normalize(), k)
        .addScaledVector(q[(i + 3) % 4].clone().sub(q[i]).normalize(), k);
      const su = i === 0 || i === 3 ? -1 : 1, sv = i < 2 ? -1 : 1;
      m[id] = { p, n, e: [su * (hu - k), sv * (hv - k), hu - k / 2, hv - k / 2] };
    });
    F.push(m); const a = f.map((i) => m[i]); tri(a[0], a[1], a[2]); tri(a[0], a[2], a[3]);
  }
  const w = (v) => ({ p: v.p, n: v.n, e: [0, 0, ch / 2, ch / 2] });   // chamfer strips sit on the edge, where paint goes first
  for (let a = 0; a < 8; a++) {
    for (const bit of [1, 2, 4]) {
      const b = a | bit; if (b === a) continue;
      const [f, g] = F.filter((m) => m[a] && m[b]); tri(w(f[a]), w(g[a]), w(g[b])); tri(w(f[a]), w(g[b]), w(f[b]));
    }
    tri(...F.filter((m) => m[a]).map((m) => w(m[a])));
  }
  return { pos, nor, edge };
}

/** Block without chamfers or a bottom (10 triangles): tyre lugs, tiny parts by the dozen. Same corner order as hexa(). */
export function block(c) {
  const pos = [], nor = [], edge = [], cen = c.reduce((a, p) => a.add(p), V(0, 0, 0)).divideScalar(8);
  for (const f of FACES) {
    if (f === FACES[3]) continue;
    const q = f.map((i) => c[i]), n = q[2].clone().sub(q[0]).cross(q[3].clone().sub(q[1])).normalize();
    if (n.dot(q[0].clone().add(q[2]).multiplyScalar(.5).sub(cen)) < 0) { n.negate(); q.reverse(); }
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(q[i].x, q[i].y, q[i].z); nor.push(n.x, n.y, n.z); edge.push(0, 0, 9, 9); }
  }
  return { pos, nor, edge };
}

/**
 * Skin a surface over rings of points (all rings the same length). The base of loft, lathe, pipe, arch and weld.
 * opts: closed (rings wrap, default true), caps [start, end], crease (rad: sharper folds stay sharp),
 *       seamI / seamJ (ring / point indices where one welded panel ends and the next begins; 'auto' finds sharp folds along I),
 *       heat [start, ..., end] along the rings, blend (0..1 per ring towards bone2), mats (i, j) => material record or undefined,
 *       face [x, y, z]: which way an open sheet looks (closed shapes find out by themselves)
 */
export function skin(rings, { closed = true, caps = [true, true], crease = .7, seamI, seamJ, heat, blend, mats, face } = {}) {
  const N = rings.length, M = rings[0].length, CJ = closed ? M : M - 1, out = { pos: [], nor: [], edge: [] };
  if (heat) out.heat = []; if (blend) out.w = []; if (mats) out.mats = [];
  const cen = [0, 0, 0]; for (const r of rings) for (const p of r) for (let a = 0; a < 3; a++) cen[a] += p[a] / (N * M);
  const FN = new Float64Array((N - 1) * CJ * 3); let vol = 0;
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < CJ; j++) {   // face normal = cross of the diagonals (length = 2 x area)
    const a = rings[i][j], b = rings[i + 1][j], c = rings[i + 1][(j + 1) % M], d = rings[i][(j + 1) % M];
    const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2], o = (i * CJ + j) * 3;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; FN[o] = nx; FN[o + 1] = ny; FN[o + 2] = nz;
    vol += nx * ((a[0] + c[0]) / 2 - cen[0]) + ny * ((a[1] + c[1]) / 2 - cen[1]) + nz * ((a[2] + c[2]) / 2 - cen[2]);
  }
  if (face) { vol = 0; for (let o = 0; o < FN.length; o += 3) vol += FN[o] * face[0] + FN[o + 1] * face[1] + FN[o + 2] * face[2]; }
  const sg = vol < 0 ? -1 : 1, cosC = Math.cos(crease);
  const vn = (i, j, ci, cj) => {                                   // smooth over neighbouring cells that fold less than the crease angle
    const o = (ci * CJ + cj) * 3, L0 = Math.hypot(FN[o], FN[o + 1], FN[o + 2]) || 1; let x = 0, y = 0, z = 0;
    for (const di of [-1, 0]) for (const dj of [-1, 0]) {
      const a = i + di; let b = j + dj; if (a < 0 || a >= N - 1) continue;
      if (closed) b = (b + CJ) % CJ; else if (b < 0 || b >= CJ) continue;
      const q = (a * CJ + b) * 3, L = Math.hypot(FN[q], FN[q + 1], FN[q + 2]); if (L < 1e-9) continue;
      if ((FN[q] * FN[o] + FN[q + 1] * FN[o + 1] + FN[q + 2] * FN[o + 2]) / (L * L0) < cosC && q !== o) continue;
      x += FN[q]; y += FN[q + 1]; z += FN[q + 2];
    }
    const L = (Math.hypot(x, y, z) || 1) * sg; return [x / L, y / L, z / L];
  };
  // panel coordinates: average arc length along both directions, cut at the seams
  const ramp = (a, t) => { const x = t * (a.length - 1), i = Math.min(a.length - 2, Math.floor(x)); return a[i] + (a[i + 1] - a[i]) * (x - i); };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const SI = [0], SJ = [0];
  for (let i = 1; i < N; i++) { let s = 0; for (let j = 0; j < M; j++) s += dist(rings[i][j], rings[i - 1][j]); SI.push(SI[i - 1] + s / M); }
  for (let j = 1; j <= CJ; j++) { let s = 0; for (let i = 0; i < N; i++) s += dist(rings[i][j % M], rings[i][j - 1]); SJ.push(SJ[j - 1] + s / N); }
  if (seamI === 'auto') {
    seamI = [0]; const t = (i) => { const a = rings[i][0], b = rings[i + 1][0], L = dist(a, b) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L]; };
    for (let i = 1; i < N - 1; i++) { const a = t(i - 1), b = t(i); if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < .75) seamI.push(i); }
    seamI.push(N - 1);
  }
  const span = (S, seams, i) => { if (!seams) return null; let a = seams[0], b = seams[seams.length - 1]; for (const s of seams) { if (s <= i) a = s; if (s > i) { b = s; break; } } return b > a ? [(S[a] + S[b]) / 2, (S[b] - S[a]) / 2] : null; };
  const spI = [...Array(N - 1)].map((_, i) => span(SI, seamI, i)), spJ = [...Array(CJ)].map((_, j) => span(SJ, seamJ, j));
  const vert = (i, j, ci, cj) => {
    const p = rings[i][j % M], n = vn(i, j % M, ci, cj), a = spI[ci], b = spJ[cj];
    out.pos.push(p[0], p[1], p[2]); out.nor.push(n[0], n[1], n[2]);
    out.edge.push(a ? SI[i] - a[0] : 0, b ? SJ[j] - b[0] : 0, a ? a[1] : 9, b ? b[1] : 9);
    if (heat) out.heat.push(ramp(heat, i / (N - 1)));
    if (blend) out.w.push(blend[0] + (blend[1] - blend[0]) * (i / (N - 1)));
  };
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < CJ; j++) {
    const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], order = sg > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    const m = mats && mats(i, j);
    for (const s of order) { vert(q[s][0], q[s][1], i, j); if (mats) out.mats.push(m || null); }
  }
  if (closed) for (const [on, i, i2] of [[caps[0], 0, 1], [caps[1], N - 1, N - 2]]) {
    if (!on) continue;
    const R = rings[i], c = [0, 0, 0], n = [0, 0, 0], inn = [0, 0, 0];
    for (const p of R) for (let a = 0; a < 3; a++) c[a] += p[a] / M;
    for (const p of rings[i2]) for (let a = 0; a < 3; a++) inn[a] += p[a] / M;
    for (let j = 0; j < M; j++) { const a = R[j], b = R[(j + 1) % M]; n[0] += (a[1] - c[1]) * (b[2] - c[2]) - (a[2] - c[2]) * (b[1] - c[1]); n[1] += (a[2] - c[2]) * (b[0] - c[0]) - (a[0] - c[0]) * (b[2] - c[2]); n[2] += (a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0]); }
    const L = Math.hypot(...n); if (L < 1e-8) continue;            // ring already closes to a point
    const s = n[0] * (c[0] - inn[0]) + n[1] * (c[1] - inn[1]) + n[2] * (c[2] - inn[2]) < 0 ? -1 : 1; for (let a = 0; a < 3; a++) n[a] *= s / L;
    for (let j = 0; j < M; j++) {
      const a = R[j], b = R[(j + 1) % M], t = s > 0 ? [c, a, b] : [c, b, a], ra = Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
      for (const p of t) {
        out.pos.push(p[0], p[1], p[2]); out.nor.push(n[0], n[1], n[2]);
        out.edge.push(p === c ? 0 : ra, 0, ra, 9);
        if (heat) out.heat.push(ramp(heat, i ? 1 : 0)); if (blend) out.w.push(blend[i ? 1 : 0]); if (mats) out.mats.push(null);
      }
    }
  }
  return out;
}

// Frames along a polyline or curve for tube-like skins (parallel transport, so tubes never twist).
function tubeRings(pts, radius, seg) {
  const n = pts.length, rings = [], t = V(0, 0, 0), prev = V(0, 0, 0), u = V(0, 0, 0), w = V(0, 0, 0), q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    t.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
    if (i === 0) u.set(0, 1, 0).addScaledVector(t, -t.y).lengthSq() < .02 ? u.set(1, 0, 0).addScaledVector(t, -t.x).normalize() : u.normalize();
    else { q.setFromUnitVectors(prev, t); u.applyQuaternion(q).normalize(); }
    prev.copy(t); w.crossVectors(t, u);
    const r = typeof radius === 'function' ? radius(i / (n - 1), i) : radius, ring = [];
    for (let j = 0; j < seg; j++) { const a = (j + .5) / seg * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; ring.push([pts[i].x + u.x * c + w.x * s, pts[i].y + u.y * c + w.y * s, pts[i].z + u.z * c + w.z * s]); }
    rings.push(ring);
  }
  return rings;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _one = V(1, 1, 1), _t = V(0, 0, 0);

export class Kit {
  /** @param {{ mirrorBone?: (i: number) => number }} [opts] mirrorBone maps a bone to its partner for mirrored parts (cars only) */
  constructor({ mirrorBone = (i) => i } = {}) { this.parts = []; this.mirrorBone = mirrorBone; this.bone = 0; this.bone2 = 0; this.small = false; this.spin = false; this.count = 0; }

  // ---- grouping
  /** Everything added inside fn is small detail: drawn last, dropped by setDrawRange(0, userData.mainCount). */
  fine(fn) { const o = this.small; this.small = true; fn(this); this.small = o; return this; }
  /** Everything added inside fn moves with this bone (rigid). bone2 is the far end for link(), coil() and hose blends. */
  on(bone, fn, bone2 = bone) { const a = this.bone, b = this.bone2; this.bone = bone; this.bone2 = bone2; fn(this); this.bone = a; this.bone2 = b; return this; }

  // ---- plumbing
  /** Add a raw { pos, nor, edge } shape or any THREE.BufferGeometry. */
  add(g, mat, p = [0, 0, 0], r = [0, 0, 0], mirror = false) {
    if (g.isBufferGeometry) {
      const n = g.index ? g.toNonIndexed() : g, c = n.attributes.position.count;
      g = { pos: Array.from(n.attributes.position.array), nor: Array.from(n.attributes.normal.array), edge: n.attributes.aEdge ? Array.from(n.attributes.aEdge.array) : [].concat(...Array(c).fill([0, 0, 9, 9])) };
    }
    const n = g.pos.length / 3, pos = new Float32Array(g.pos), nor = new Float32Array(g.nor);
    _m.compose(_t.set(...p), _q.setFromEuler(_e.set(r[0], r[1], r[2])), _one); const e = _m.elements;
    for (let i = 0; i < n * 3; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2], a = nor[i], b = nor[i + 1], c = nor[i + 2];
      pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      nor[i] = e[0] * a + e[4] * b + e[8] * c; nor[i + 1] = e[1] * a + e[5] * b + e[9] * c; nor[i + 2] = e[2] * a + e[6] * b + e[10] * c;
    }
    const part = { n, pos, nor, edge: new Float32Array(g.edge), heat: g.heat, w: g.w, mats: g.mats, mat, bone: this.bone, bone2: this.bone2, small: this.small, spin: this.spin, seed: this._seed() };
    this.parts.push(part);
    if (mirror) this.parts.push(this._flip(part));
    return this;
  }
  _seed() { return (Math.imul(++this.count, 2654435761) >>> 24); }
  _flip(a) {
    const n = a.n, b = { ...a, pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), edge: new Float32Array(n * 4), heat: a.heat && [], w: a.w && [], mats: a.mats && [], seed: this._seed(), bone: this.mirrorBone(a.bone), bone2: this.mirrorBone(a.bone2) };
    for (let i = 0; i < n; i++) {
      const s = i - i % 3 + [0, 2, 1][i % 3];                      // swap two corners: mirroring flips the winding
      b.pos[i * 3] = -a.pos[s * 3]; b.pos[i * 3 + 1] = a.pos[s * 3 + 1]; b.pos[i * 3 + 2] = a.pos[s * 3 + 2];
      b.nor[i * 3] = -a.nor[s * 3]; b.nor[i * 3 + 1] = a.nor[s * 3 + 1]; b.nor[i * 3 + 2] = a.nor[s * 3 + 2];
      for (let c = 0; c < 4; c++) b.edge[i * 4 + c] = a.edge[s * 4 + c];
      if (a.heat) b.heat.push(a.heat[s]); if (a.w) b.w.push(a.w[s]); if (a.mats) b.mats.push(a.mats[s]);
    }
    return b;
  }

  // ---- plate steel
  /** Chamfered box: width x, height y, length z, centred at p. */
  box(w, h, l, mat, p, r, mirror, ch = .03) { return this.taper([w, l, 0, 0], [w, l, 0, 0], h, mat, p, r, mirror, ch); }
  /** Box with a different top: [width, length, offsetX, offsetZ] for bottom b and top t. Raked cabs, hoods, plinths. */
  taper(b, t, h, mat, p, r, mirror, ch = .03) {
    const c = []; for (let i = 0; i < 8; i++) { const s = i & 2 ? t : b; c.push(V((i & 1 ? .5 : -.5) * s[0] + (s[2] || 0), (i & 2 ? .5 : -.5) * h, (i & 4 ? .5 : -.5) * s[1] + (s[3] || 0))); }
    return this.add(hexa(c, ch), mat, p, r, mirror);
  }
  /** Chamfered block from 8 explicit corners [x,y,z]; corner index bit0 = +x side, bit1 = +y, bit2 = +z. */
  hex(corners, mat, mirror, ch = .02) { return this.add(hexa(corners.map((c) => V(...c)), ch), mat, undefined, undefined, mirror); }
  /** Unchamfered 10-triangle block from 8 corners (no bottom face): lugs and slats by the dozen. */
  chunk(corners, mat, mirror) { return this.add(block(corners.map((c) => V(...c))), mat, undefined, undefined, mirror); }
  /** Flat plate cut from a side profile [[z, y], ...] (may be concave), thickness t along x. */
  plate(pts, t, mat, p, mirror, bev = .02, r) {
    bev = Math.min(bev, t * .45);
    const s = new THREE.Shape(pts.map((a) => new THREE.Vector2(...a)));
    const g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * bev, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 1, curveSegments: 4 });
    g.translate(0, 0, -t / 2 + bev); g.rotateY(-HALF_PI);
    const k = toCreasedNormals(g, .5), N = k.attributes.normal, P = k.attributes.position, e = new Float32Array(N.count * 4);
    for (let i = 0; i < N.count; i++) {                            // distance from each vertex to the outline is 0, so chips follow the cut edge
      const rim = Math.abs(N.getX(i)) < .95; let d = 9;
      if (!rim) { d = 0; const x = P.getZ(i), y = P.getY(i); let m = 9; for (let a = 0; a < pts.length; a++) { const q = pts[a], b = pts[(a + 1) % pts.length], dx = b[0] - q[0], dy = b[1] - q[1], u = Math.min(1, Math.max(0, ((x - q[0]) * dx + (y - q[1]) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(x - q[0] - dx * u, y - q[1] - dy * u)); } d = m; }
      e[i * 4 + 2] = rim ? 0 : d; e[i * 4 + 3] = rim ? 0 : 9;
    }
    k.setAttribute('aEdge', new THREE.BufferAttribute(e, 4)); return this.add(k, mat, p, r, mirror);
  }
  /** Body shell. sections: [{ z, pts: [[x, y], ...] }] where pts is the +x half profile from bottom centre to top centre (x >= 0, mirrored for you).
   *  opts.seamZ (section indices), opts.seamP (profile indices) cut it into panels; opts.mats(i, halfIndex, z) may recolour cells. */
  loft(sections, mat, { seamZ, seamP, mats, crease = .6, caps, p, r } = {}) {
    const m = sections[0].pts.length;
    const rings = sections.map(({ z, pts }) => [...pts.map(([x, y]) => [x, y, z]), ...pts.slice(1, -1).reverse().map(([x, y]) => [-x, y, z])]);
    const full = rings[0].length, half = (j) => (j < m - 1 ? j : full - 1 - j);
    const sj = seamP && [...new Set([...seamP, ...seamP.map((j) => (full - j) % full), full])].sort((a, b) => a - b);
    return this.add(skin(rings, { crease, caps, seamI: seamZ, seamJ: sj, mats: mats && ((i, j) => mats(i, half(j), sections[i].z)) }), mat, p, r);
  }
  /** Curved plate bent round the x axis: wheel arches, tank saddles, guards. c = centre, radii, width, angles in rad (0 = +z, PI/2 = up). */
  arch(c, rIn, thick, width, a0, a1, mat, mirror, { seg = 9, crown = .02, lip = 0 } = {}) {
    const h = width / 2, prof = [[-h, rIn - lip], [-h + .012, rIn + thick], [-h * .5, rIn + thick + crown], [h * .5, rIn + thick + crown], [h - .012, rIn + thick], [h, rIn - lip], [h * .5, rIn + crown], [-h * .5, rIn + crown]];
    const rings = []; for (let i = 0; i <= seg; i++) { const a = a0 + (a1 - a0) * i / seg, cs = Math.cos(a), sn = Math.sin(a); rings.push(prof.map(([x, rr]) => [c[0] + x, c[1] + sn * rr, c[2] + cs * rr])); }
    return this.add(skin(rings, { crease: .5, seamI: [0, seg], seamJ: [1, 4, 5, 8] }), mat, undefined, undefined, mirror);
  }
  /** Repair patch: a thin off-colour plate with rivets, lying in its local xz plane (use r to turn it). */
  patch(w, l, mat, p, r, mirror, { rivets = 3, t = .018 } = {}) {
    this.box(w, t, l, mat, p, r, mirror, .006);
    const pts = []; for (let i = 0; i < rivets; i++) { const u = rivets > 1 ? i / (rivets - 1) - .5 : 0; pts.push([u * (w - .07), t / 2, l / 2 - .035], [u * (w - .07), t / 2, -l / 2 + .035]); }
    _e.set(...(r || [0, 0, 0])); _q.setFromEuler(_e); const q = _q.clone();
    this.fine(() => { for (const a of pts) { const v = V(...a).applyQuaternion(q); this.lathe([[.014, 0], [.010, .009], [0, .011]], 5, MAT.iron, [v.x + p[0], v.y + p[1], v.z + p[2]], r, mirror); } });
    return this;
  }

  // ---- round stock
  /** Profile [[radius, y], ...] from bottom to top, revolved round y. */
  lathe(pts, seg, mat, p, r, mirror, { crease = .6, heat } = {}) {
    const rings = pts.map(([rr, y]) => [...Array(seg)].map((_, j) => { const a = j / seg * Math.PI * 2; return [Math.cos(a) * rr, y, -Math.sin(a) * rr]; }));
    return this.add(skin(rings, { crease, seamI: 'auto', heat }), mat, p, r, mirror);
  }
  /** Cylinder or cone frustum (r0 bottom, r1 top) with chamfered rims. */
  cyl(r0, r1, h, seg, mat, p, r, mirror, ch = .015) {
    ch = Math.min(ch, r0 * .4 || 9, r1 * .4 || 9, h * .3); const H = h / 2;
    return this.lathe([[0, -H], [r0 - ch, -H], [r0, -H + ch], [r1, H - ch], [r1 - ch, H], [0, H]], seg, mat, p, r, mirror);
  }
  /** Spike: base ring at p, point along local +y. */
  spike(rad, len, mat, p, r, mirror, seg = 6) { return this.lathe([[rad * 1.35, 0], [rad, len * .10], [rad * .55, len * .55], [0, len]], seg, mat, p, r, mirror); }
  /** Spike from base point to tip point. */
  thorn(a, b, rad, mat, mirror, seg = 6) {
    const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(); _e.setFromQuaternion(_q.setFromUnitVectors(V(0, 1, 0), d.normalize()));
    return this.spike(rad, len, mat, a, [_e.x, _e.y, _e.z], mirror, seg);
  }
  ball(rad, mat, p, r, mirror, seg = 10, sy = 1) { const n = Math.max(4, seg >> 1); return this.lathe([...Array(n + 1)].map((_, i) => { const a = -HALF_PI + Math.PI * i / n; return [i % n ? Math.cos(a) * rad : 0, Math.sin(a) * rad * sy]; }), seg, mat, p, r, mirror); }
  /** Torus round local y. */
  ring(R, rad, mat, p, r, mirror, seg = 14, tube = 5) {
    const rings = [...Array(seg)].map((_, i) => { const a = i / seg * Math.PI * 2; return [...Array(tube)].map((__, j) => { const b = j / tube * Math.PI * 2, q = R + Math.cos(b) * rad; return [Math.cos(a) * q, Math.sin(b) * rad, Math.sin(a) * q]; }); });
    rings.push(rings[0]); return this.add(skin(rings, { caps: [false, false], crease: 1.3 }), mat, p, r, mirror);
  }
  /** Straight tube between two points: cages, axles, struts. */
  bar(a, b, rad, mat, mirror, seg = 6, cap = true) { return this.add(skin(tubeRings([V(...a), V(...b)], rad, seg), { caps: [cap, cap], crease: 1.2, seamI: [0, 1] }), mat, undefined, undefined, mirror); }
  /** Bar whose end a follows the current bone and end b the current bone2 (see on()). Suspension arms, half shafts. */
  link(a, b, rad, mat, mirror, seg = 6, rad2 = rad) { return this.add(skin(tubeRings([V(...a), V(...b)], (t) => rad + (rad2 - rad) * t, seg), { crease: 1.2, blend: [0, 1] }), mat, undefined, undefined, mirror); }
  /** Bent tube through points (Catmull-Rom). opts: heat [start, ..., end] tempers the metal, rad2 = end radius, blend = follow bone to bone2. */
  pipe(pts, rad, mat, mirror, n = 8, seg = 7, { heat, rad2 = rad, blend, cap = false } = {}) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'centripetal'), P = [...Array(n + 1)].map((_, i) => c.getPoint(i / n));
    return this.add(skin(tubeRings(P, (t) => rad + (rad2 - rad) * t, seg), { caps: [cap, cap], crease: 1.3, heat, blend }), mat, undefined, undefined, mirror);
  }
  /** Open exhaust or pipe mouth: rolled lip plus a black hole. d = direction out of the pipe. */
  mouth(p, d, rad, mat, mirror, { heat = 0, len = .10, seg = 10 } = {}) {
    _e.setFromQuaternion(_q.setFromUnitVectors(V(0, 1, 0), V(...d).normalize())); const r = [_e.x, _e.y, _e.z];
    this.lathe([[rad * .9, -len], [rad, -len * .7], [rad * 1.12, -.012], [rad * 1.15, 0], [rad * 1.02, .004], [rad * .86, -.03]], seg, { ...mat, heat }, p, r, mirror);
    const v = V(0, -.032, 0).applyQuaternion(_q.setFromEuler(_e)); return this.lathe([[rad * .9, 0], [0, .001]], seg, { ...MAT.void, heat: heat * .8 }, [p[0] + v.x, p[1] + v.y, p[2] + v.z], r, mirror);
  }
  /** Coil spring from a to b. Follows bone to bone2, so it compresses with the wheel. */
  coil(a, b, rad, wire, turns, mat, mirror, { steps = 11, seg = 4 } = {}) {
    const A = V(...a), B = V(...b), t = B.clone().sub(A), u = Math.abs(t.y) > .9 * t.length() ? V(1, 0, 0) : V(0, 1, 0); u.cross(t).normalize(); const w = t.clone().normalize().cross(u), n = turns * steps;
    const P = [...Array(n + 1)].map((_, i) => { const q = i / steps * Math.PI * 2; return A.clone().addScaledVector(t, i / n).addScaledVector(u, Math.cos(q) * rad).addScaledVector(w, Math.sin(q) * rad); });
    return this.add(skin(tubeRings(P, wire, seg), { crease: 1.6, blend: [0, 1] }), mat, undefined, undefined, mirror);
  }

  // ---- fixings and small stuff
  /** Banded quill or horn: a curved taper from a to b that sags by `bend` metres. mats = two alternating records, tip = the last one. */
  quill(a, b, rad, bend, mats, tip, mirror, { n = 7, seg = 6 } = {}) {
    const A = V(...a), B = V(...b), P = [...Array(n + 1)].map((_, i) => { const t = i / n; return A.clone().lerp(B, t).add(V(0, bend * 4 * t * (1 - t), 0)); });
    return this.add(skin(tubeRings(P, (t) => rad * (t < .06 ? .8 : 1) * Math.pow(1 - t, .62) + .0015, seg), { crease: 1.6, mats: (i) => (i >= n - 2 ? tip : mats[(i >> 1) & 1]) }), mats[0], undefined, undefined, mirror);
  }
  nut(rad, h, mat, p, r, mirror) { return this.lathe([[rad, 0], [rad * .96, h], [0, h]], 6, mat, p, r, mirror); }
  /** Hex bolt heads at each point, standing along axis 'x' | '-x' | 'y' | 'z' | '-z'. */
  bolts(list, axis, mat = MAT.iron, rad = .022, mirror) {
    const r = { x: [0, 0, -HALF_PI], '-x': [0, 0, HALF_PI], y: [0, 0, 0], z: [HALF_PI, 0, 0], '-z': [-HALF_PI, 0, 0] }[axis];
    return this.fine(() => { for (const p of list) this.nut(rad, rad * .9, mat, p, r, mirror); });
  }
  /** n round rivet heads from a to b, standing along the given axis. */
  rivets(a, b, n, axis, mat = MAT.iron, rad = .015, mirror) {
    const r = { x: [0, 0, -HALF_PI], '-x': [0, 0, HALF_PI], y: [0, 0, 0], z: [HALF_PI, 0, 0], '-z': [-HALF_PI, 0, 0] }[axis];
    return this.fine(() => { for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : .5; this.lathe([[rad, 0], [rad * .72, rad * .62], [0, rad * .8]], 5, mat, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], r, mirror); } });
  }
  /** Lumpy weld bead along a line. */
  weld(a, b, mirror, rad = .013, mat = MAT.iron) {
    const A = V(...a), B = V(...b), n = Math.max(3, Math.round(A.distanceTo(B) / .045)), P = [...Array(n + 1)].map((_, i) => A.clone().lerp(B, i / n));
    return this.fine(() => this.add(skin(tubeRings(P, (t, i) => rad * (i & 1 ? 1.25 : .7), 4), { crease: 1.6 }), mat, undefined, undefined, mirror));
  }
  /** Sagging chain between two points (alternating flat links). */
  chain(a, b, sag, mat = MAT.iron, mirror, link = .075) {
    const A = V(...a), B = V(...b), L = Math.hypot(A.distanceTo(B), sag * 1.6), n = Math.max(2, Math.round(L / link));
    const at = (t) => A.clone().lerp(B, t).add(V(0, -4 * sag * t * (1 - t), 0));
    return this.fine(() => { for (let i = 0; i < n; i++) { const p = at(i / n), q = at((i + 1) / n), d = q.clone().sub(p).normalize(); _e.setFromQuaternion(_q.setFromUnitVectors(V(0, 0, 1), d).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), i & 1 ? HALF_PI : 0))); this.box(link * .60, link * .34, link * 1.35, mat, p.add(q).multiplyScalar(.5).toArray(), [_e.x, _e.y, _e.z], mirror, .008); } });
  }

  // ---- big hardware
  /** Oil drum standing along local y. */
  drum(mat, p, r, R = .29, L = .85, mirror, seg = 16) {
    const H = L / 2, w = L * .02;
    this.lathe([[0, -H + .02], [R * .9, -H + .02], [R * .93, -H], [R, -H + .01], [R, -L * .19], [R * 1.05, -L * .17], [R * 1.05, -L * .15], [R, -L * .13], [R, L * .13], [R * 1.05, L * .15], [R * 1.05, L * .17], [R, L * .19], [R, H - .01], [R * .93, H], [R * .9, H - .02], [0, H - .02]], seg, mat, p, r, mirror);
    _q.setFromEuler(_e.set(...(r || [0, 0, 0]))); const v = V(R * .55, H - .02, 0).applyQuaternion(_q);
    return this.fine(() => this.cyl(R * .13, R * .13, .04 + w, 7, MAT.brass, [p[0] + v.x, p[1] + v.y, p[2] + v.z], r, mirror));
  }
  /** Pressure tank with domed ends along local y: silos, tankers, gas bottles. */
  tank(R, L, mat, p, r, seg = 24, mirror, dome = .35) {
    const H = L / 2, d = R * dome, pts = [];
    for (let i = 0; i <= 5; i++) { const a = i / 5 * HALF_PI; pts.push([Math.sin(a) * R, -H + d - Math.cos(a) * d]); }
    for (let i = 5; i >= 0; i--) { const a = i / 5 * HALF_PI; pts.push([Math.sin(a) * R, H - d + Math.cos(a) * d]); }
    return this.lathe(pts, seg, mat, p, r, mirror, { crease: .9 });
  }
  /** Square lattice beam from a to b: four chords, zigzag lacing. w = width. bay = spacing of the lacing. */
  truss(a, b, w, mat, { bay = w * 1.1, chord = w * .07, lace = w * .035, seg = 4 } = {}) {
    const A = V(...a), B = V(...b), t = B.clone().sub(A), L = t.length(); t.normalize();
    const u = (Math.abs(t.y) > .9 ? V(1, 0, 0) : V(0, 1, 0)).cross(t).normalize(), v = t.clone().cross(u), n = Math.max(1, Math.round(L / bay));
    const at = (s, q) => A.clone().addScaledVector(t, s).addScaledVector(u, (q & 1 ? .5 : -.5) * w).addScaledVector(v, (q & 2 ? .5 : -.5) * w).toArray();
    for (let q = 0; q < 4; q++) this.bar(at(0, q), at(L, q), chord, mat, false, seg);
    for (const [q, s] of [[0, 1], [1, 3], [3, 2], [2, 0]]) for (let i = 0; i < n; i++) { const z0 = L * i / n, z1 = L * (i + 1) / n; this.bar(at(z0, i & 1 ? s : q), at(z1, i & 1 ? q : s), lace, mat, false, seg, false); this.bar(at(z1, q), at(z1, s), lace, mat, false, seg, false); }
    return this;
  }
  /** Ladder from a to b. side = direction of the rungs [x,y,z]. */
  ladder(a, b, mat, { w = .42, step = .3, side = [1, 0, 0], rad = .022 } = {}) {
    const A = V(...a), B = V(...b), s = V(...side).normalize().multiplyScalar(w / 2), n = Math.floor(A.distanceTo(B) / step);
    this.bar(A.clone().add(s).toArray(), B.clone().add(s).toArray(), rad, mat, false, 5); this.bar(A.clone().sub(s).toArray(), B.clone().sub(s).toArray(), rad, mat, false, 5);
    for (let i = 1; i < n; i++) { const p = A.clone().lerp(B, i / n); this.bar(p.clone().add(s).toArray(), p.clone().sub(s).toArray(), rad * .75, mat, false, 4, false); }
    return this;
  }
  /** Hand rail along points: posts every segment, two rails. */
  rail(pts, mat, { h = 1, rad = .028 } = {}) {
    for (const p of pts) this.bar(p, [p[0], p[1] + h, p[2]], rad, mat, false, 5);
    for (let i = 1; i < pts.length; i++) for (const y of [h, h * .52]) this.bar([pts[i - 1][0], pts[i - 1][1] + y, pts[i - 1][2]], [pts[i][0], pts[i][1] + y, pts[i][2]], rad * .9, mat, false, 5);
    return this;
  }
  /** Row of n slats filling a w x h opening in the local xy plane, centred at p. dir 'h' or 'v'. */
  slats(w, h, n, mat, p, r = [0, 0, 0], { dir = 'h', t = .03, d = .03, tilt = 0, mirror } = {}) {
    const q = new THREE.Quaternion().setFromEuler(_e.set(...r));
    for (let i = 0; i < n; i++) { const u = (i + .5) / n - .5, v = (dir === 'h' ? V(0, u * h, 0) : V(u * w, 0, 0)).applyQuaternion(q); this.box(dir === 'h' ? w : t, dir === 'h' ? t : h, d, mat, [p[0] + v.x, p[1] + v.y, p[2] + v.z], [r[0] + tilt, r[1], r[2]], mirror, .006); }
    return this;
  }

  // ---- finish
  /**
   * Merge everything into one indexed BufferGeometry.
   * opts: ao (bake voxel ambient occlusion, default true), cell (voxel size, default from the size of the model), reach (AO distance),
   *       ground (y of the floor that also darkens the underside, null for none), warp (metres of hand-built crookedness),
   *       skinned (write skinIndex / skinWeight for bones)
   */
  build({ ao = true, cell, reach, ground = 0, warp = 0, skinned = false } = {}) {
    const parts = [...this.parts.filter((p) => !p.small), ...this.parts.filter((p) => p.small)];
    let total = 0; for (const p of parts) total += p.n;
    if (!total) throw new Error('Kit.build: nothing was added');
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3), surf = new Float32Array(total * 4), edge = new Float32Array(total * 4), kind = new Uint8Array(total * 4);
    const bones = skinned && new Uint8Array(total * 4), weights = skinned && new Float32Array(total * 4), spin = new Uint8Array(total), index = new Uint32Array(total);
    const c = new THREE.Color(); let o = 0, uniq = 0, main = 0;
    for (const p of parts) {
      const size = 1 << Math.ceil(Math.log2(p.n * 2 + 2)), table = new Int32Array(size).fill(-1), start = uniq; let last = null;
      for (let i = 0; i < p.n; i++) {
        const m = (p.mats && p.mats[i]) || p.mat, h = p.heat ? p.heat[i] : m.heat || 0, w = p.w ? p.w[i] : 0, a = i * 3, b = i * 4, u = uniq, u3 = u * 3, u4 = u * 4;
        if (m !== last) { c.set(m.c); last = m; }
        pos.set(p.pos.subarray(a, a + 3), u3); nor.set(p.nor.subarray(a, a + 3), u3); edge.set(p.edge.subarray(b, b + 4), u4);
        col[u3] = c.r; col[u3 + 1] = c.g; col[u3 + 2] = c.b;
        surf[u4] = m.r; surf[u4 + 1] = m.m; surf[u4 + 2] = m.w; surf[u4 + 3] = 1;
        kind[u4] = m.k || 0; kind[u4 + 1] = h * 255; kind[u4 + 2] = p.seed; spin[u] = p.spin ? 1 : 0;
        if (skinned) { bones[u4] = p.bone; bones[u4 + 1] = p.bone2; weights[u4] = 1 - w; weights[u4 + 1] = w; }
        // weld identical vertices of this part
        let k = 17; for (let q = 0; q < 3; q++) k = Math.imul(k ^ Math.round(pos[u3 + q] * 4000), 16777619) ^ Math.imul(Math.round(nor[u3 + q] * 200), 73856093);
        k = Math.imul(k ^ Math.round(edge[u4] * 2000) ^ (Math.round(edge[u4 + 2] * 2000) << 9), 16777619); let s = (k ^ (k >>> 15)) & (size - 1);
        for (;;) {
          const v = table[s]; if (v < 0) { table[s] = u; index[o++] = u; uniq++; break; }
          let same = kind[v * 4 + 1] === kind[u4 + 1] && kind[v * 4] === kind[u4] && col[v * 3] === col[u3] && (!skinned || weights[v * 4] === weights[u4]);
          for (let q = 0; same && q < 3; q++) same = Math.abs(pos[v * 3 + q] - pos[u3 + q]) < 2e-4 && Math.abs(nor[v * 3 + q] - nor[u3 + q]) < .004;
          for (let q = 0; same && q < 4; q++) same = Math.abs(edge[v * 4 + q] - edge[u4 + q]) < 4e-4;
          if (same) { index[o++] = v; break; }
          s = (s + 1) & (size - 1);
        }
      }
      if (start === uniq) continue;
      if (!p.small) main = o;
    }
    if (warp) for (let i = 0; i < uniq; i++) { if (spin[i]) continue; const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; pos[i * 3] += warp * Math.sin(z * 1.9 + y * 1.3 + 1.7) * .8; pos[i * 3 + 1] += warp * Math.sin(x * 2.3 + z * 1.4 + .4); pos[i * 3 + 2] += warp * Math.sin(x * 1.7 + y * 2.1 + 2.9) * .6; }
    const F = (a, n, Type = THREE.BufferAttribute) => new Type(a.slice(0, uniq * n), n), g = new THREE.BufferGeometry();
    g.setAttribute('position', F(pos, 3)); g.setAttribute('normal', F(nor, 3)); g.setAttribute('color', F(col, 3)); g.setAttribute('aEdge', F(edge, 4)); g.setAttribute('aKind', F(kind, 4)); g.setAttribute('aSurf', F(surf, 4));
    if (skinned) { g.setAttribute('skinIndex', F(bones, 4)); g.setAttribute('skinWeight', F(weights, 4)); }
    g.setIndex(new THREE.BufferAttribute(uniq < 65536 ? new Uint16Array(index) : index, 1));
    if (ao) bakeAO(g, spin, { cell, reach, ground });
    g.userData = { mainCount: main, tris: total / 3, mainTris: main / 3, verts: uniq };
    g.computeBoundingSphere(); return g;
  }
}

/** Voxel ambient occlusion written into aSurf.w. Spinning parts only see other spinning parts, or their shade would turn with them. */
export function bakeAO(g, spin, { cell, reach, ground = 0, rays = 26 } = {}) {
  const P = g.attributes.position.array, N = g.attributes.normal.array, S = g.attributes.aSurf.array, I = g.index.array, n = P.length / 3;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < n * 3; i++) { const a = i % 3; if (P[i] < lo[a]) lo[a] = P[i]; if (P[i] > hi[a]) hi[a] = P[i]; }
  const big = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); cell ??= Math.min(.6, Math.max(.06, big / 80)); reach ??= cell * 12;
  const D = lo.map((v, a) => Math.ceil((hi[a] - v) / cell) + 3), grid = new Uint8Array(D[0] * D[1] * D[2]), inv = 1 / cell;
  const X = (x) => ((x - lo[0]) * inv + 1) | 0, Y = (y) => ((y - lo[1]) * inv + 1) | 0, Z = (z) => ((z - lo[2]) * inv + 1) | 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, bit = spin && spin[I[t]] ? 2 : 1;
    const len = Math.max(Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]), Math.hypot(P[b] - P[c], P[b + 1] - P[c + 1], P[b + 2] - P[c + 2]), Math.hypot(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2])), s = Math.max(1, Math.ceil(len * inv * 1.2));
    for (let u = 0; u <= s; u++) for (let v = 0; v <= s - u; v++) { const f = u / s, h = v / s, e = 1 - f - h; grid[X(P[a] * e + P[b] * f + P[c] * h) + D[0] * (Y(P[a + 1] * e + P[b + 1] * f + P[c + 1] * h) + D[1] * Z(P[a + 2] * e + P[b + 2] * f + P[c + 2] * h))] |= bit; }
  }
  const dirs = [...Array(rays)].map((_, i) => { const y = 1 - 2 * (i + .5) / rays, r = Math.sqrt(1 - y * y), t = i * 2.39996; return [Math.cos(t) * r, y, Math.sin(t) * r]; });
  for (let i = 0; i < n; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], turning = spin && spin[i], bit = turning ? 2 : 3; let hit = 0, tot = 0;
    for (const d of dirs) {
      const w = d[0] * nx + d[1] * ny + d[2] * nz; if (w < .1) continue; tot += w;
      for (let t = cell * 2.1; t < reach; t += cell) {
        const px = x + d[0] * t, py = y + d[1] * t, pz = z + d[2] * t;
        if (!turning && ground !== null && py < ground) { hit += w * .4 * (1 - t / reach * .7); break; }
        const ix = X(px), iy = Y(py), iz = Z(pz); if (px < lo[0] || py < lo[1] || pz < lo[2] || ix >= D[0] || iy >= D[1] || iz >= D[2]) { if (ground === null || d[1] > -.05) break; continue; }
        if (grid[ix + D[0] * (iy + D[1] * iz)] & bit) { hit += w * (1 - t / reach * .6); break; }
      }
    }
    S[i * 4 + 3] = Math.max(.2, 1 - 1.02 * hit / (tot || 1));
  }
}
