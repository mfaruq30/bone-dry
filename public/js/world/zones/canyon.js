// The slot canyon, drawn. Red rock in hard and soft layers, a double arch, and the raiders who live on the walls.
// The rock is one system: `LAYERS` is a stack of strata in world height, so ledges and colours line up across both walls,
// the arch and the ledge's edge. Everything man-made is one kit mesh, one spike mesh, one cloth mesh.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { kitMaterial } from '../../cars/material.js';
import { shared, LAYER } from '../../render/shared.js';
import { noise2, fbm, hash2, smooth, lerp, clamp } from '../../sim/noise.js';
import { PLACE } from '../../sim/zones/canyon.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

// ---------------------------------------------------------------- strata
// Each layer: where it starts (m), how far it sticks out (m), its tint. Hard pale beds overhang soft dark ones.
const LAYERS = (() => {
  const tint = [[1.36, 1.08, 0.86], [1.02, 0.80, 0.68], [0.74, 0.52, 0.46], [1.16, 0.84, 0.62], [0.90, 0.60, 0.48], [1.50, 1.26, 1.02]], out = [];
  for (let y = -6, i = 0; y < 90; i++) {
    const a = hash2(i, 5), hard = i % 2 ? 0.55 + 0.45 * a : 0.35 * a, h = hard > 0.5 ? 1.0 + 1.5 * hash2(i, 9) : 1.5 + 2.1 * hash2(i, 9);
    out.push({ y, h, out: lerp(-0.42, 0.62, hard), tint: tint[hard > 0.5 ? (a > 0.72 ? 5 : a > 0.5 ? 0 : 3) : (a > 0.6 ? 1 : a > 0.25 ? 4 : 2)], i }); y += h;
  }
  return out;
})();
const layerAt = (() => { const t = new Uint8Array(1000); for (let i = 0, k = 0; i < 1000; i++) { while (k < LAYERS.length - 1 && LAYERS[k + 1].y <= i * 0.1 - 6) k++; t[i] = k; } return (y) => LAYERS[t[clamp(((y + 6) * 10) | 0, 0, 999)]]; })();
/** The beds are not quite level. */
const warp = (x, z) => 1.5 * noise2(x / 52, z / 52) + 0.35 * noise2(x / 13, z / 13);

// ---------------------------------------------------------------- cliff skins
/**
 * Dresses a terrain wall in overhanging rock. `cols` = [{ x, z, dx, dz, reach, inset?, sink? }]: a point in front of the wall and the direction into it;
 * inset and sink push a column further in and down, to bury an end.
 * Every layer is its own strip, so the edges between beds stay crisp. Returns geometries that share one vertex buffer.
 */
function cliffSkin(cols, height, { overhang = 1.5, cap = true, block = 3.2, chunks = 1, low = 0.8 } = {}) {
  const Y0 = -6, DY = 0.5, NY = 140, C = cols.length, reach = Array.from({ length: C }, () => new Float32Array(NY).fill(-1));
  for (let c = 0; c < C; c++) {                                              // where the ground first gets as high as y
    const p = cols[c], n = Math.ceil(p.reach / 0.4), h = []; for (let i = 0; i <= n; i++) h.push(height(p.x + p.dx * i * 0.4, p.z + p.dz * i * 0.4));
    let lo = 1e9, k = 0; for (let i = 0; i < n * 0.6; i++) if (h[i] < lo) { lo = h[i]; k = i; }
    let top = k; while (top < n && !(h[top] > lo + 3.4 && h[Math.min(n, top + 4)] - h[top] < 1.0)) top++;
    p.foot = lo; p.top = h[top]; p.y = h[0]; let i = k;
    for (let j = 0; j < NY; j++) { const y = Y0 + j * DY; if (y < lo - DY || y > p.top + DY) continue; while (i < top && h[i + 1] < y) i++; const f = i < n ? clamp((y - h[i]) / Math.max(0.05, h[i + 1] - h[i]), 0, 1) : 0; reach[c][j] = (i + f) * 0.4; }
  }
  for (const p of cols) { const l = Math.hypot(p.dx, p.dz); p.dx /= l; p.dz /= l; }
  const easy = (get, set, r) => { const src = cols.map(get); for (let c = 0; c < C; c++) { let s = 0, w = 0; for (let k = -r; k <= r; k++) { const q = src[clamp(c + k, 0, C - 1)], g = r + 1 - Math.abs(k); s += q * g; w += g; } set(cols[c], s / w); } };
  easy((p) => p.top, (p, v) => { p.top = Math.min(p.top + 0.4, v); }, 2);
  const at = (c, y) => {                                                     // smoothed over neighbours: takes the 1.5 m grid steps out of the wall
    let s = 0, w = 0, m = 1e9; const j = clamp(Math.round((y - Y0) / DY), 0, NY - 1);
    for (let k = -3; k <= 3; k++) { const v = reach[clamp(c + k, 0, C - 1)][j]; if (v < 0) continue; const g = 4 - Math.abs(k); s += v * g; w += g; if (Math.abs(k) < 3) m = Math.min(m, v); }
    return w ? Math.min(s / w, m + 0.15) : -1;
  };
  const pos = [], col = [], idx = Array.from({ length: chunks }, () => []), chunkOf = (c) => Math.min(chunks - 1, Math.floor(c / (C - 1) * chunks));
  const tmp = [0, 0, 0], a0 = cols[0], a1 = cols[1], flip = (a1.x - a0.x) * a0.dz - (a1.z - a0.z) * a0.dx > 0;     // faces must look out of the rock on both sides of the road
  const strip = (rows, need) => {                                            // rows(c) -> [[t, y, shade, tint], ...] for each column
    const R = rows(0).length, base = pos.length / 3, ok = [];
    for (let c = 0; c < C; c++) {
      const p = cols[c], r = rows(c); ok.push(need(c));
      for (const [t, y, sh, tint] of r) { pos.push(p.x + p.dx * t, y - (p.sink || 0), p.z + p.dz * t); const v = sh * (0.88 + 0.24 * hash2(c, Math.round(y * 3))); for (let a = 0; a < 3; a++) tmp[a] = tint[a] * v; col.push(tmp[0], tmp[1], tmp[2]); }
    }
    for (let c = 0; c + 1 < C; c++) if ((ok[c] || ok[c + 1]) && !cols[c].cut) for (let i = 0; i + 1 < R; i++) {
      const a = base + c * R + i, b = a + 1, d = a + R, e = d + 1; if (flip) idx[chunkOf(c)].push(a, b, d, b, e, d); else idx[chunkOf(c)].push(a, d, b, b, d, e);
    }
  };
  const face = (c, L, f) => {                                                // distance into the rock of layer L at height fraction f
    const p = cols[c], w = warp(p.x + p.dx * 8, p.z + p.dz * 8), y = clamp(L.y - w + L.h * f, p.foot - 0.7, p.top), up = y - p.y, tall = clamp((y - p.foot) / Math.max(4, p.top - p.foot), 0, 1);
    const joint = hash2(Math.floor((c * 1.35 + 40 * hash2(L.i, 3)) / (block * (0.6 + hash2(L.i, 1)))), L.i), slab = hash2(Math.floor((c * 1.35 + 11 * hash2(L.i, 8)) / (block * 4.1)), L.i >> 2);
    let out = L.out * (0.55 + 0.9 * joint) + (slab - 0.42) * 1.1 + overhang * smooth(0.45, 1, tall) * (0.45 + 0.75 * noise2(p.x / 15, p.z / 15 + 4)) - 0.22 * (1 - f);
    out = up < 3.4 ? clamp(out, -0.25, low * 0.45) : up < 4.6 ? Math.min(out, low * 1.4) : out;                // never lean into the road at car height
    return [Math.max(0.25, at(c, y) - (y - p.foot < 2 ? lerp(0.85, 0.5, smooth(0.6, 2, y - p.foot)) : lerp(0.5, 1.0, smooth(2.6, 5, up))) - Math.max(out, -0.7)) + (p.inset || 0), y, out];
  };
  const shade = (c, y, out) => (0.62 + 0.38 * smooth(0, 3.0, y - cols[c].foot)) * clamp(0.88 + 0.26 * out, 0.62, 1.16);
  const lo = Math.min(...cols.map((p) => p.foot)) - 2.5, hi = Math.max(...cols.map((p) => p.top)) + 2.5;
  for (const L of LAYERS) {
    if (L.y + L.h < lo - 2 || L.y > hi + 2) continue;
    const next = LAYERS[L.i + 1] || L;
    strip((c) => [0, 0.45, 0.86, 1].map((f, i) => { const [t, y, o] = face(c, L, f); return [i === 3 ? t + 0.10 : t, y, shade(c, y, o) * (i === 0 ? 0.62 : 1), L.tint]; }),
      (c) => { const p = cols[c], w = warp(p.x + p.dx * 8, p.z + p.dz * 8); return L.y + L.h - w > p.foot - 0.6 && L.y - w < p.top; });
    strip((c) => { const [t, y, o] = face(c, L, 1), [t2, y2, o2] = face(c, next, 0); return [[t + 0.10, y, shade(c, y, o), L.tint], [t2 + 0.02, y2, shade(c, y2, o2) * 0.55, next.tint]]; },
      (c) => { const p = cols[c], w = warp(p.x + p.dx * 8, p.z + p.dz * 8), y = L.y + L.h - w; return y > p.foot - 0.6 && y < p.top; });
  }
  // the lid: from the lip back over the rounded edge of the terrain
  if (cap) strip((c) => {
    const p = cols[c], L = layerAt(p.top + warp(p.x + p.dx * 8, p.z + p.dz * 8)), t = face(c, L, 1)[0] + 0.10, b = at(c, p.top - 0.3);
    const g = (d) => height(p.x + p.dx * d, p.z + p.dz * d), n = 0.35 + 0.5 * hash2(c, 77);
    return [[t, p.top, 0.95, L.tint], [t + 0.12, p.top + n, 1.1, L.tint], [Math.max(t + 0.6, b + 0.6), Math.max(p.top, g(b + 0.6)) + n * 0.9, 1.1, L.tint], [b + 2.6, g(b + 2.6) - 0.5, 1, L.tint]];
  }, () => true);
  const P = new THREE.Float32BufferAttribute(pos, 3), K = new THREE.Float32BufferAttribute(col, 3), all = new THREE.BufferGeometry();
  all.setAttribute('position', P); all.setIndex(idx.flat()); all.computeVertexNormals();
  return idx.map((list) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', all.attributes.normal); g.setAttribute('color', K); g.setIndex(list); g.userData.used = list; return compact(g); });
}

/** Drops vertices the index does not use, so chunks get tight bounds. */
function compact(g) {
  const I = g.index.array, map = new Int32Array(g.attributes.position.count).fill(-1), order = [], out = new THREE.BufferGeometry(), idx = new Uint32Array(I.length);
  for (let i = 0; i < I.length; i++) { const v = I[i]; if (map[v] < 0) { map[v] = order.length; order.push(v); } idx[i] = map[v]; }
  for (const name of ['position', 'normal', 'color']) { const a = g.attributes[name].array, b = new Float32Array(order.length * 3); order.forEach((v, i) => { b[i * 3] = a[v * 3]; b[i * 3 + 1] = a[v * 3 + 1]; b[i * 3 + 2] = a[v * 3 + 2]; }); out.setAttribute(name, new THREE.BufferAttribute(b, 3)); }
  out.setIndex(new THREE.BufferAttribute(idx, 1)); out.computeBoundingSphere(); return out;
}

// ---------------------------------------------------------------- sculpted rock (surface nets)
/** Mesh of f < 0 inside a box. `f` works in local metres, `toWorldY` tells the strata where that is, `skip` = how far f may be from a true distance. */
function sculpt(f, lo, hi, cell, toWorldY = (x, y) => y, skip = 0) {
  const n = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / cell) + 1), [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), id = new Int32Array(nx * ny * nz).fill(-1);
  const at = (i, j, k) => i + nx * (j + ny * k), pos = [], col = [], idx = [];
  const B = 4, far = (B * 0.87 + 1) * cell * 1.15 + skip;                     // most blocks hold no surface: one sample settles them
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) {
    const c = f(lo[0] + (I + B / 2) * cell, lo[1] + (J + B / 2) * cell, lo[2] + (K + B / 2) * cell), solve = Math.abs(c) < far;
    for (let k = K; k < Math.min(nz, K + B); k++) for (let j = J; j < Math.min(ny, J + B); j++) for (let i = I; i < Math.min(nx, I + B); i++) F[at(i, j, k)] = solve ? f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell) : c;
  }
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    let x = 0, y = 0, z = 0, m = 0;
    for (let e = 0; e < 12; e++) {
      const ax = e >> 2, u = e & 1, v = (e >> 1) & 1, a = ax === 0 ? [i, j + u, k + v] : ax === 1 ? [i + u, j, k + v] : [i + u, j + v, k], b = a.slice(); b[ax]++;
      const p = F[at(...a)], q = F[at(...b)]; if (p < 0 === q < 0) continue; const t = p / (p - q);
      x += a[0] + (ax === 0 ? t : 0); y += a[1] + (ax === 1 ? t : 0); z += a[2] + (ax === 2 ? t : 0); m++;
    }
    if (!m) continue; id[at(i, j, k)] = pos.length / 3;
    const X = lo[0] + x / m * cell, Yy = lo[1] + y / m * cell, Z = lo[2] + z / m * cell, L = layerAt(toWorldY(X, Yy, Z)), sh = 0.86 + 0.22 * hash2(i * 7 + j, k * 3 + j);
    pos.push(X, Yy, Z); col.push(L.tint[0] * sh, L.tint[1] * sh, L.tint[2] * sh);
  }
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const p = F[at(i, j, k)] < 0;
    for (let ax = 0; ax < 3; ax++) {
      const q = F[ax === 0 ? at(i + 1, j, k) : ax === 1 ? at(i, j + 1, k) : at(i, j, k + 1)] < 0; if (p === q) continue;
      const g = ax === 0 ? [at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k)] : ax === 1 ? [at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1)] : [at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k)];
      const [a, b, c, d] = g.map((v) => id[v]); if (Math.min(a, b, c, d) < 0) continue;
      if (p) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const smin = (a, b, k) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return lerp(b, a, h) - k * h * (1 - h); };
/** Distance to a chain of balls with changing radius: [[x, y, z, r], ...]. */
const chain = (P) => (x, y, z) => {
  let d = 1e9;
  for (let i = 0; i + 1 < P.length; i++) { const a = P[i], b = P[i + 1], ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], t = clamp(((x - a[0]) * ex + (y - a[1]) * ey + (z - a[2]) * ez) / (ex * ex + ey * ey + ez * ez), 0, 1); d = Math.min(d, Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t, (z - a[2] - ez * t) * 0.9) - lerp(a[3], b[3], t)); }
  return d;
};

/** Angular boulder: a ball cut by planes, edges worn. Radius about 1, base a little below 0 so it sits in the sand. */
function boulderGeometry(detail, seed) {
  const g0 = new THREE.IcosahedronGeometry(1, detail); g0.deleteAttribute('uv'); g0.deleteAttribute('normal');
  const g = mergeVertices(g0, 1e-3), P = g.attributes.position, n = V(), cuts = [], col = [];
  for (let i = 0; i < 15; i++) { const y = 1 - 2 * (i + 0.5) / 15, r = Math.sqrt(1 - y * y), a = i * 2.4 + seed * 1.7 + hash2(i, seed) * 0.9; cuts.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.66 + 0.30 * hash2(seed, i)]); }
  for (let i = 0; i < P.count; i++) {
    n.fromBufferAttribute(P, i).normalize(); let r = 1.08;
    for (const c of cuts) { const d = n.x * c[0] + n.y * c[1] + n.z * c[2]; if (d > 0.2) r = smin(r, c[3] / d, 0.05); }
    r += 0.05 * noise2(n.x * 3 + seed, n.z * 3 + n.y * 2); P.setXYZ(i, n.x * r, n.y * r * 0.86 + 0.55, n.z * r * 0.95);
    const v = lerp(0.66, 1.08, smooth(-0.2, 0.7, n.y * r + 0.55)); col.push(v, v, v);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}

/** A pillar of rock with a hard cap: unit height, radius about 0.2. */
function hoodooGeometry(seed) {
  const prof = (y) => { const k = Math.floor(y * 9 + hash2(seed, 2)), hard = (k + seed) % 2; return lerp(0.21, 0.095, smooth(0, 0.62, y)) + (hard ? 0.022 : -0.012) + (y > 0.80 ? 0.10 * smooth(0.80, 0.84, y) : 0); };
  return sculpt((x, y, z) => {
    const lean = 0.05 * Math.sin(y * 3 + seed), a = Math.atan2(z, x), r = prof(y) * (1 + 0.16 * Math.sin(a * 3 + seed + y * 2) + 0.10 * noise2(x * 9 + seed * 5, z * 9 + y * 4));
    return Math.max(Math.hypot(x - lean, z) - r, y - 0.985 + 0.05 * noise2(x * 8, z * 8 + seed), -y - 0.08);
  }, [-0.42, -0.12, -0.42], [0.42, 1.06, 0.42], 0.062, (x, y) => y * 14 + seed * 7);
}

// ---------------------------------------------------------------- light shafts, and sand pouring off the rims
const SHAFT_VERT = /* glsl */`
attribute vec2 aCorner; attribute vec4 aShape; uniform vec3 uSunDir; varying vec2 vUv; varying float vSeed, vFade; varying vec3 vW;
void main() {
  if (aShape.w < 0.0) {                                                        // sand: hangs straight down, turns round its own axis
    vec3 to = cameraPosition - position; vec2 s = normalize(vec2(to.z, -to.x)); vUv = aCorner; vSeed = aShape.z; vFade = aShape.w;
    vW = position + vec3(s.x * aCorner.x * aShape.x * (1.9 - aCorner.y), aCorner.y * aShape.y, s.y * aCorner.x * aShape.x * (1.9 - aCorner.y));
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); return;
  }
  vec3 mid = position + uSunDir * aShape.y * 0.35, side = normalize(cross(uSunDir, mid - cameraPosition));
  vec3 p = position + uSunDir * (aCorner.y * aShape.y - 1.0) + side * aCorner.x * aShape.x * (0.75 + 0.25 * aCorner.y);
  vUv = aCorner; vSeed = aShape.z; vW = p;
  vFade = aShape.w * smoothstep(7.0, 30.0, distance(cameraPosition, mid)) * (1.0 - smoothstep(130.0, 220.0, distance(cameraPosition, mid)));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const SHAFT_FRAG = /* glsl */`
uniform sampler2D tNoise; uniform float uTime; uniform vec3 uSunColor, uSunDir; varying vec2 vUv; varying float vSeed, vFade; varying vec3 vW;
void main() {
  if (vFade < 0.0) {
    float fall = pow(1.0 - vUv.y, 0.6), str = texture2D(tNoise, vec2(vUv.x * 0.9 + vSeed, fall * 0.16 - uTime * 0.21)).g * 0.55 + texture2D(tNoise, vec2(vUv.x * 3.1 - vSeed, fall * 0.30 - uTime * 0.33)).r * 0.45;
    float a = smoothstep(0.34, 0.86, str + 0.16 * vUv.y) * (1.0 - smoothstep(0.1, 1.0, abs(vUv.x * 2.0))) * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.94, vUv.y) * -vFade;
    gl_FragColor = vec4(vec3(0.27, 0.145, 0.068) * (0.7 + 0.7 * str) * a, a); return;
  }
  float x = vUv.x * 2.0, rays = texture2D(tNoise, vec2(vUv.x * 0.23 + vSeed, vSeed * 3.1 + uTime * 0.004)).g, fine = texture2D(tNoise, vec2(vUv.x * 0.9 - vSeed, 0.3)).r;
  float dust = texture2D(tNoise, vec2(vUv.x * 0.35 + uTime * 0.011, vUv.y * 0.6 - uTime * 0.017 + vSeed)).r * 0.7 + texture2D(tNoise, vW.xz * 0.03 + vW.y * 0.02 - uTime * 0.01).g * 0.6;
  float a = (1.0 - smoothstep(0.25, 1.0, abs(x))) * smoothstep(0.25, 0.75, rays * 0.65 + fine * 0.35 + 0.12) * smoothstep(0.25, 0.95, dust);
  a *= smoothstep(0.0, 0.10, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
  float ahead = 0.55 + 0.45 * dot(normalize(vW - cameraPosition), uSunDir);
  gl_FragColor = vec4(uSunColor * vec3(1.0, 0.62, 0.32) * a * vFade * ahead, 0.0);
}`;
/** list: [{ x, y, z, w, len, k }]. One mesh. k > 0: a light shaft that turns to the camera around the sun's direction. k < 0: falling sand. */
function shafts(list, tNoise) {
  const pos = [], corner = [], shape = [], idx = [], g = new THREE.BufferGeometry();
  list.forEach((s, i) => { for (const [x, y] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { pos.push(s.x, s.y, s.z); corner.push(x, y); shape.push(s.w, s.len, (i * 0.377) % 1, s.k); } const a = i * 4; idx.push(a, a + 1, a + 2, a, a + 2, a + 3); });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2)); g.setAttribute('aShape', new THREE.Float32BufferAttribute(shape, 4)); g.setIndex(idx);
  g.computeBoundingSphere(); g.boundingSphere.radius += 40;                   // the quads grow in the vertex shader
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'light shafts', vertexShader: SHAFT_VERT, fragmentShader: SHAFT_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTime: shared.uTime, uSunDir: shared.uSunDir, uSunColor: shared.uSunColor, tNoise } }));
  m.renderOrder = 3; m.layers.set(LAYER.NOREFLECT); return m;
}

// ---------------------------------------------------------------- things made by hands
const RUSTY = [0x7a3a1e, 0x5b4632, 0x8f8069, 0x43504a, 0x9a4a22, 0x6e6152], COLORS = ['#9e3520', '#b56a26', '#8c2a1e', '#bf9a62', '#6d2a20', '#cdb48c'];

export default {
  id: 'canyon',
  build(ctx) {
    const { track, props, hazards, ramps, at, height, rng, mat, particles, quality } = ctx, { Kit, MAT, paint } = ctx.kit;
    const group = new THREE.Group(); group.name = 'canyon'; const rich = quality !== 'low', ledge = track.shortcuts.find((r) => r.id === 'ledge');
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), T1 = V(), T2 = V(), T3 = V(), C1 = new THREE.Color();
    const pt = (s, lat, up = 0, id) => { const p = at(s, lat, id); return V(p.x, height(p.x, p.z) + up, p.z); };
    const add = (mesh, { cast = true, receive = true } = {}) => { mesh.castShadow = cast; mesh.receiveShadow = receive; group.add(mesh); return mesh; };
    /** InstancedMesh from [{ m: Matrix4, c?: [r, g, b] }]. */
    const many = (geometry, material, list, shadows) => {
      const im = new THREE.InstancedMesh(geometry, material, list.length); list.forEach((e, i) => { im.setMatrixAt(i, e.m); if (e.c) im.setColorAt(i, C1.setRGB(...e.c)); });
      im.computeBoundingSphere(); return add(im, shadows);
    };
    const pose = (p, yaw, s, tilt = 0, roll = 0) => new THREE.Matrix4().compose(p.isVector3 ? p : V(p.x, p.y, p.z), Q.setFromEuler(E.set(tilt, yaw, roll, 'YXZ')), typeof s === 'number' ? T3.set(s, s, s) : T3.set(...s));

    // ================================================================ rock
    const rock = mat.makeRock({ color: '#b9764c', scale: 2.3, crack: 1.1, strata: 0.3 }), stone = mat.makeRock({ color: '#b06a44', scale: 1.25, crack: 1.25 });
    rock.vertexColors = true; stone.vertexColors = true;

    const column = (s, lat, id, into, reach) => { const p = at(s, lat, id), rx = -Math.cos(p.yaw), rz = Math.sin(p.yaw); return { x: p.x, z: p.z, dx: rx * into, dz: rz * into, reach }; };
    const left = [], right = [], brink = [];
    for (let s = 370; s <= 774; s += 1.35) left.push(column(s, -(at(s).hw + 0.7), undefined, -1, 15));
    const gully = at(PLACE.chute), gaps = [...PLACE.gaps.map((g) => ({ ...g, dir: PLACE.sun, reach: 13, from: 13, to: 40 })),
      { s: PLACE.chute, half: 2.6, x: gully.x, z: gully.z, dir: [-Math.cos(gully.yaw), Math.sin(gully.yaw)], reach: 10, from: gully.hw + 3.5, to: gully.hw + 14 }];
    const wall = (s0, s1) => {                                               // the right wall, turning into each side canyon and coming out again
      for (let s = s0; s < s1; s += 1.35) {
        const g = gaps.find((q) => s > q.s - q.half - 3 && s < q.s + q.half + 3);
        if (!g) { right.push(column(s, at(s).hw + 0.7, undefined, 1, 15)); continue; }
        const [ux, uz] = g.dir, side = (k, along) => ({ x: g.x + ux * along, z: g.z + uz * along, dx: uz * k, dz: -ux * k, reach: g.reach });
        const k = uz * Math.sin(at(s).yaw) - ux * Math.cos(at(s).yaw) > 0 ? -1 : 1;
        for (let a = g.from; a < g.to; a += 1.7) right.push(side(k, a)); right.at(-1).cut = true;
        for (let a = g.to; a > g.from; a -= 1.7) right.push(side(-k, a));
        s = g.s + g.half + 3;
      }
    };
    wall(370, 499); for (let a = 6; a < ledge.L - 5; a += 1.35) right.push(column(a, 5.6, 'ledge', 1, 13)); wall(647, 774);
    for (let a = 27; a < 109; a += 1.2) brink.push(column(a, -13, 'ledge', 1, 7.6));
    // The skin only exists where the ledge really drops, and its ends sink into the hillside instead of stopping in a square cut.
    const drops = (c) => { let lo = 1e9, hi = -1e9; for (let t = 0; t <= c.reach; t += 0.6) { const h = height(c.x + c.dx * t, c.z + c.dz * t); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo > 1.7; };
    while (brink.length > 12 && !drops(brink.at(-1))) brink.pop(); while (brink.length > 12 && !drops(brink[0])) brink.shift();
    brink.forEach((c, i) => { const end = Math.min(i, brink.length - 1 - i); c.inset = 2.6 * smooth(6, 0, end); c.sink = 2.2 * smooth(4, 0, end); });
    // Where the wall switches from the road to the ledge or into a side canyon its direction jumps: blend it over a few columns.
    for (let pass = 0; pass < 4; pass++) for (let c = 1; c + 1 < right.length; c++) { const a = right[c - 1], b = right[c], d = right[c + 1]; if (b.cut || a.cut) continue; for (const k of ['x', 'z', 'dx', 'dz']) b[k] = (a[k] + 2 * b[k] + d[k]) / 4; }
    const wallL = cliffSkin(left, height, { chunks: 3 }), wallR = cliffSkin(right, height, { chunks: 3 }), edge = cliffSkin(brink, height, { overhang: 0.35, cap: false, block: 2.2, low: 1.1 });
    wallL.forEach((g, i) => { const m = mergeGeometries(i === 1 ? [g, wallR[i], edge[0]] : [g, wallR[i]]); m.computeBoundingSphere(); add(new THREE.Mesh(m, rock)); });

    // --- the double arch. Local frame: x = metres to the right of the road centre at s 610, y = metres above the road, z = along the road.
    const A = at(PLACE.arch), mid = props.find((p) => p.kind === 'pillar'), rx = -Math.cos(A.yaw), rz = Math.sin(A.yaw), fx = Math.sin(A.yaw), fz = Math.cos(A.yaw);
    const local = (p) => [(p.x - A.x) * rx + (p.z - A.z) * rz, (p.x - A.x) * fx + (p.z - A.z) * fz], [mx, mz] = local(mid), far = local(at(91, 13, 'ledge'));
    const world = (x, y, z) => V(A.x + rx * x + fx * z, A.y + y, A.z + rz * x + fz * z);
    const big = chain([[-19, 6, -1, 6.4], [-14.6, 15, -0.6, 4.6], [-10, 21.5, 0, 3.6], [-3.5, 25.4, 0.4, 2.9], [3.5, 25.6, 0.6, 2.7], [mx - 2.6, 21, mz * 0.8, 3.2], [mx, 13, mz, 2.7], [mx, 5, mz, 2.15], [mx, -3, mz, 2.6]]);
    const small = chain([[mx + 0.4, 15.5, mz, 2.6], [mx + 5, 19, mz + 0.4, 2.1], [far[0] - 7, 19.2, far[1], 2.2], [far[0], 15, far[1], 3.6], [far[0] + 4, 8, far[1], 5]]);
    const spire = chain([[-15.5, 17, -0.4, 3.6], [-16.4, 26, -0.6, 2.2], [-15.8, 33, -0.4, 1.25], [-15.9, 34.6, -0.4, 2.1], [-15.7, 36.2, -0.2, 1.7]]);
    const archShape = (x, y, z) => {
      const base = smin(smin(big(x, y, z), small(x, y, z), 1.8), spire(x, y, z), 1.6); if (base > 2.5 || base < -2.5) return base;
      const wx = A.x + rx * x + fx * z, wz = A.z + rz * x + fz * z, yy = A.y + y + warp(wx, wz), L = layerAt(yy), n = noise2(x * 0.33 + 7, z * 0.33 + y * 0.29), joint = hash2(Math.floor((x + 0.6 * z) / 2.7 + L.i * 0.37), L.i);
      return base - L.out * 0.62 - 0.55 * n - 0.4 * (joint - 0.5) - 0.25 * noise2(x * 0.9, y * 0.9 + z);
    };
    const ag = sculpt(archShape, [-26, -2.5, -8.5], [far[0] + 9.5, 39, 9], rich ? 0.72 : 1.0, (x, y, z) => A.y + y + warp(A.x + rx * x + fx * z, A.z + rz * x + fz * z), 1.2);
    ag.applyMatrix4(M4.makeBasis(V(rx, 0, rz), UP, V(fx, 0, fz)).setPosition(A.x, A.y, A.z)); if (V(rx, 0, rz).cross(UP).dot(V(fx, 0, fz)) < 0) { const I = ag.index.array; for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } }
    ag.computeVertexNormals(); add(new THREE.Mesh(ag, rock));

    // --- boulders: detailed near ones, plain far and small ones, and the pillars on the skyline
    const near = [[], []], small3 = [[], []], pillars = [[], []], tone = () => { const v = 0.78 + 0.42 * rng(), r = rng(); return [v * (1 + 0.1 * r), v * (0.94 + 0.08 * r), v * (0.92 - 0.06 * r)]; };
    const drop = (p, r, big2, squash = 1) => (big2 ? near : small3)[rng() < 0.5 ? 0 : 1].push({ m: pose(V(p.x, p.y - r * 0.16, p.z), rng() * 6.28, [r * (1 + 0.3 * rng()), r * squash, r * (0.9 + 0.25 * rng())], (rng() - 0.5) * 0.4, (rng() - 0.5) * 0.4), c: tone() });
    for (const p of props) {
      if (p.kind === 'boulder') { drop(p, p.r * 1.12, p.r > 1.35 || p.broken, p.broken ? 0.8 : 1); if (p.broken) for (let i = 0; i < 7; i++) { const a = rng() * 6.28, d = p.r * (0.7 + rng() * 0.9), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d; drop({ x, z, y: height(x, z) }, 0.3 + rng() * 0.6, false); } }
      if (p.kind === 'hoodoo') pillars[p.v].push({ m: pose(V(p.x, p.y - 0.4, p.z), rng() * 6.28, [p.h * 0.86, p.h, p.h * 0.86]), c: [1, 1, 1] });
      if (p.kind === 'nose') { near[0].push({ m: pose(V(p.x, p.y - 0.5, p.z), p.yaw + 0.4, [2.6, 4.6, 3.6], 0.10, -0.12), c: [1.05, 1, 0.95] }); near[1].push({ m: pose(V(p.x + 0.8, p.y - 0.3, p.z - 3), p.yaw, [1.7, 2.1, 2], 0, 0.2), c: [0.9, 0.85, 0.8] }); }
    }
    // Fallen blocks take the sharpness off the corners of the side canyons (behind the fences, so cars never meet them).
    for (const g of PLACE.gaps) for (const k of [-1, 1]) for (let i = 0; i < 3; i++) { const a = 13.5 + i * 2.6 + rng() * 1.5, o = k * (g.half * 0.95 + 0.6 * rng()), x = g.x + PLACE.sun[0] * a + PLACE.sun[1] * o, z = g.z + PLACE.sun[1] * a - PLACE.sun[0] * o; drop({ x, z, y: height(x, z) }, 0.9 + rng() * 1.3, i === 0, 0.85); }
    // Overhanging blocks and balanced rocks along both rims; pillars behind them break the skyline.
    const rim = (c, cols, back) => { const p = cols[c]; let t = 0; const h = (d) => height(p.x + p.dx * d, p.z + p.dz * d); while (t < 15 && h(t) < p.top - 0.5) t += 0.5; return V(p.x + p.dx * (t + back), h(t + back), p.z + p.dz * (t + back)); };
    for (const cols of [left, right]) for (let c = 14; c < cols.length - 6; c += 5 + Math.floor(rng() * 9)) {
      if (cols[c].top - cols[c].foot < 5) continue; const r = 1.1 + 2.0 * rng() * rng();
      drop(rim(c, cols, -0.7 + rng() * 1.4), r, r > 1.6, 0.8 + 0.4 * rng()); if (r > 1.7 && rng() < 0.6) { const p = rim(c, cols, 0.4); drop(V(p.x, p.y + r * 0.95, p.z), r * 0.6, false); }
    }
    for (const [cols, list] of [[left, [30, 78, 104, 150, 186, 212, 262]], [right, [34, 62, 88, 118, 160, 196, 226, 262]]]) for (const c of list) {
      const n = 1 + Math.floor(rng() * 3); for (let i = 0; i < n; i++) { const p = rim(clamp(c + i * 3, 0, cols.length - 1), cols, 5 + rng() * 9 + i * 2), h = 8 + 11 * rng(); const w = h * 0.2, low = Math.min(...[[w, 0], [-w, 0], [0, w], [0, -w]].map(([a, b]) => height(p.x + a, p.z + b)));      // stand on the lowest side of a slope
        pillars[(i + c) & 1].push({ m: pose(V(p.x, Math.max(low, p.y - h * 0.3) - 0.6, p.z), rng() * 6.28, [h * (0.8 + 0.4 * rng()), h, h * (0.8 + 0.4 * rng())], (rng() - 0.5) * 0.08), c: tone() }); }
    }

    // --- rubble along the foot of the walls: the eye reads the road edge from it
    const rubble = [];
    for (let s = 368, n = rich ? 1.0 : 2.4; s < 776; s += n * (0.5 + rng())) for (const side of [-1, 1]) {
      const p = at(s), bowl = side > 0 && s > 512 && s < 632, d = 1.0 + (bowl ? 3.5 : 2.2) * rng() ** 1.6, q = at(s, side * (p.hw + d)), r = 0.10 + 0.34 * rng() ** 2.4, y = height(q.x, q.z);
      if (y - p.y > 1.6 || ctx.edge(q.x, q.z) < 0.7) continue; rubble.push({ m: pose(V(q.x, y - r * 0.3, q.z), rng() * 6.28, [r * (1 + rng()), r, r * (1 + rng() * 0.6)], rng() - 0.5, rng() - 0.5), c: tone() });
    }
    for (let a = 34; a < 104; a += 1.1) { const q = at(a, -5.7 + rng() * 0.8, 'ledge'), r = 0.10 + 0.22 * rng() ** 2; rubble.push({ m: pose(V(q.x, height(q.x, q.z) - r * 0.3, q.z), rng() * 6.28, [r * 1.4, r, r * 1.2]), c: tone() }); }
    const chip = boulderGeometry(0, 5).toNonIndexed(); chip.computeVertexNormals();                       // flat facets: a pebble needs no more
    many(chip, stone, rubble, { cast: false }).layers.set(LAYER.NOREFLECT);

    // ================================================================ raiders
    const parts = [], spikes = [], cloth = [], lamps = [], fires = [], cages = [], ropes = [], cable = { c: 0x2a211a, r: 0.95, m: 0, w: 0 }, hemp = { c: 0x7d6444, r: 0.98, m: 0, w: 0 }, plank = MAT.wood, old = { ...MAT.wood, c: 0x5d4330 };
    const O = V(A.x, 0, A.z);                                                  // the kit mesh is built around this point to keep its numbers small
    const weld = (kit, m, opts = {}) => { const g = kit.build({ ao: false, ...opts }); g.applyMatrix4(m); parts.push(g); };
    const placeAt = (p, yaw, y) => new THREE.Matrix4().compose(V(p.x - O.x, y, p.z - O.z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), V(1, 1, 1));
    const spike = (a, b, r) => { T1.subVectors(b, a); const len = T1.length(); spikes.push({ m: new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(UP, T1.normalize()), V(r, len, r)) }); };
    /** Cloth with its pole edge centred on p, `edge` along that edge, `fly` towards the free end. */
    const sail = (p, edge, fly, width, len, color) => { const X = fly.clone().normalize(), Y = edge.clone().addScaledVector(X, -edge.dot(X)).normalize(), Z = X.clone().cross(Y); cloth.push({ m: new THREE.Matrix4().makeBasis(X.multiplyScalar(len), Y.multiplyScalar(width), Z.multiplyScalar(Math.min(len, width * 1.6))).setPosition(p), c: C1.set(color).toArray() }); };
    const local3 = (m, x, y, z) => V(x, y, z).applyMatrix4(m).add(O);
    const color = () => COLORS[Math.floor(rng() * COLORS.length)];
    const lamp = (p, s = 0.09) => lamps.push({ m: pose(p, 0, s) });
    const rope = (a, b, sag, r = 0.035, m = cable, n = 10) => ropes.push([a, b, sag, r, m, n]);
    const hang = (a, b, sag, t) => a.clone().lerp(b, t).add(V(0, -4 * sag * t * (1 - t), 0));

    /** Someone on watch: a hooded coat and a pole. They are there for scale, and so that the walls feel lived in. */
    const watcher = (p, yaw, bright) => {
      const k = new Kit(), coat = { c: bright ? 0xb8472a : [0x6b5238, 0x4e4034, 0x7d6748][Math.floor(rng() * 3)], r: 0.95, m: 0, w: 0 }, dark = { c: 0x1d1815, r: 0.8, m: 0, w: 0 };
      k.lathe([[0, 0], [0.36, 0], [0.30, 0.5], [0.21, 1.0], [0.27, 1.36], [0.10, 1.52], [0, 1.52]], 8, coat); k.lathe([[0.10, 1.44], [0.17, 1.56], [0.16, 1.74], [0.05, 1.88], [0, 1.88]], 8, coat, [0, 0, 0.02], [-0.12, 0, 0]); k.ball(0.11, dark, [0, 1.65, -0.10], undefined, false, 8);
      k.bar([0.24, 1.32, 0], [0.42, 1.02, -0.26], 0.07, coat, false, 5); k.bar([-0.24, 1.32, 0], [-0.36, 0.95, -0.12], 0.07, coat, false, 5); k.bar([0.44, 0.02, -0.28], [0.40, 2.55, -0.26], 0.025, old, false, 4); k.spike(0.05, 0.4, MAT.steel, [0.40, 2.5, -0.26]);
      weld(k, placeAt(p, yaw, p.y));
    };

    // --- gate: lattice towers, a beam, and a beast made of truck parts
    {
      const g = at(PLACE.gate), W = g.hw + 3, y = g.y, m = placeAt(g, g.yaw, y), k = new Kit();
      for (const s of [-1, 1]) {
        k.truss([s * W, -1, 0], [s * (W - 0.7), 11.2, 0], 1.5, MAT.rust, { bay: 1.5, chord: 0.09, lace: 0.045 });
        k.box(2.3, 2.6, 0.12, paint(0x8a6a2c, 0.6, 0.85), [s * W, 1.6, -0.95], [0.05, 0, s * 0.03]); k.box(1.9, 1.5, 0.10, paint(0x7a2418, 0.6, 0.9), [s * (W - 0.1), 3.9, -0.92], [0.04, 0, -s * 0.05]);
        for (let i = 0; i < 4; i++) k.box(0.34, 3.4, 0.05, MAT.black, [s * W - 0.9 + i * 0.62, 1.6, -1.03], [0.05, 0, 0.62], false, 0.01);    // hazard stripes, cut short by the frame below
        k.box(2.5, 0.16, 0.3, MAT.iron, [s * W, 0.34, -1.0]); k.box(2.5, 0.16, 0.3, MAT.iron, [s * W, 2.92, -1.0]); k.box(0.16, 2.8, 0.3, MAT.iron, [s * W - 1.2, 1.6, -1.0]); k.box(0.16, 2.8, 0.3, MAT.iron, [s * W + 1.2, 1.6, -1.0]);
        k.box(2.6, 0.14, 2.6, plank, [s * (W - 0.7), 11.2, 0], [0.03, 0.1, 0]); k.rail([[s * (W - 0.7) - 1.2, 11.2, -1.2], [s * (W - 0.7) + 1.2, 11.2, -1.2], [s * (W - 0.7) + 1.2, 11.2, 1.2], [s * (W - 0.7) - 1.2, 11.2, 1.2]], MAT.rust);
        k.drum(paint(0x5a2a18, 0.7, 0.9), [s * (W - 1.1), 11.75, -0.5]); fires.push([local3(m, s * (W - 1.1), 13.1, -0.5), 1.2, 2.3]);
        for (let i = 0; i < 5; i++) spike(local3(m, s * W - 1.0 + i * 0.5, 4.7, -0.9), local3(m, s * W - 1.3 + i * 0.65, 5.9 + 0.3 * (i & 1), -2.1), 0.10);
        for (let i = 0; i < 3; i++) spike(local3(m, s * (W - 1.3), 0.7 + i * 0.8, -0.8), local3(m, s * (W - 2.5), 0.9 + i * 0.9, -1.7), 0.09);
      }
      k.truss([-W + 0.7, 9.6, 0], [W - 0.7, 9.9, 0], 0.9, MAT.iron, { bay: 1.3, chord: 0.07, lace: 0.035 });
      // the beast: bonnet for a skull, headlamps for eyes, exhaust stacks for horns
      const bone = { ...paint(0xcbb58c, 0.62, 0.8) }, red = paint(0x8f1d14, 0.5, 0.85);
      k.taper([2.0, 0.8, 0, 0.1], [3.0, 1.1, 0, 0], 1.9, bone, [0, 10.0, -0.75], [0.16, 0, 0]); k.taper([1.3, 0.7, 0, -0.05], [1.9, 0.9, 0, 0], 1.15, bone, [0, 8.6, -0.72], [0.10, 0, 0]);
      k.taper([2.8, 0.5, 0, 0], [1.7, 0.3, 0, 0.2], 0.55, red, [0, 11.15, -0.72], [0.1, 0, 0]); k.box(0.34, 1.7, 0.2, red, [0, 9.9, -1.33], [0.16, 0, 0]);
      for (const s of [-1, 1]) {
        k.cyl(0.42, 0.48, 0.34, 14, MAT.iron, [s * 0.82, 10.05, -1.28], [Math.PI / 2 - 0.16, 0, 0]); k.cyl(0.33, 0.33, 0.10, 14, MAT.lamp, [s * 0.82, 10.05, -1.47], [Math.PI / 2 - 0.16, 0, 0]); k.taper([1.0, 0.24, 0, 0], [0.8, 0.12, 0, 0], 0.26, MAT.iron, [s * 0.84, 10.52, -1.42], [0.2, 0, -s * 0.34]);
        k.pipe([[s * 1.2, 10.8, -0.6], [s * 2.5, 10.9, -0.8], [s * 3.5, 11.7, -1.0], [s * 3.7, 13.1, -1.5]], 0.27, { ...MAT.chrome, w: 0.4 }, false, 10, 9, { rad2: 0.09, heat: [0.1, 0.75] }); spike(local3(m, s * 3.7, 13.05, -1.48), local3(m, s * 3.55, 14.2, -2.0), 0.11);
        for (let i = 0; i < 4; i++) spike(local3(m, s * (0.18 + i * 0.27), 8.15 + i * 0.12, -1.05), local3(m, s * (0.16 + i * 0.30), 7.35 + i * 0.24, -1.15), 0.10);
        k.chain([s * 1.5, 9.0, -0.6], [s * 4.2, 9.5, -0.3], 1.1, MAT.iron, false, 0.16);
        cages.push({ p: local3(m, s * 6.6, 9.4, 0), len: 1.5, a: 0.10, f: 0.9 + 0.13 * s, s: 0.95, lit: s > 0 }); sail(local3(m, s * 9.1, 9.3, -0.2), T2.set(Math.cos(g.yaw + 0.5 * s), 0, -Math.sin(g.yaw + 0.5 * s)), V(0, -1, 0), 1.7, 4.4, s > 0 ? '#9e3520' : '#b56a26');
      }
      watcher(local3(m, W - 0.5, 11.27, 0.3), g.yaw - 0.3, false);
      k.bolts([[-0.9, 9.3, -1.28], [0.9, 9.3, -1.28], [-1.25, 10.7, -1.28], [1.25, 10.7, -1.28]], '-z', MAT.steel, 0.06); weld(k, m, { ao: true, cell: 0.3, ground: null });
    }

    // --- rope bridges between the rims, with rags on them
    const colNear = (cols, p) => { let b = 1e9, i = 0; cols.forEach((c, j) => { const d = (c.x - p.x) ** 2 + (c.z - p.z) ** 2; if (d < b) { b = d; i = j; } }); return i; };
    const bridge = (a, b, sag, gaps) => {
      const len = a.distanceTo(b), k = new Kit(), n = Math.round(len / 0.62), yaw = Math.atan2(b.x - a.x, b.z - a.z), m = placeAt(a, yaw, a.y), dy = b.y - a.y, flat = Math.hypot(b.x - a.x, b.z - a.z), y = (t) => dy * t - 4 * sag * t * (1 - t);
      const curve4 = (x, up) => [...Array(9)].map((_, i) => [x, y(i / 8) + up + (up ? 0.12 * Math.sin(i * 2.1) : 0), flat * i / 8]);
      for (const x of [-0.8, 0.8]) { k.pipe(curve4(x, 0), 0.05, hemp, false, 20, 5); k.pipe(curve4(x * 1.08, 1.05), 0.035, hemp, false, 20, 4); for (let i = 1; i < 14; i++) { const t = i / 14; k.bar([x, y(t), flat * t], [x * 1.08, y(t) + 1.05, flat * t], 0.02, hemp, false, 3, false); } }
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; if (gaps.some((g) => Math.abs(g - i) < 1)) continue; k.box(1.75 + 0.3 * rng(), 0.07, 0.40 + 0.1 * rng(), rng() < 0.3 ? old : plank, [(rng() - 0.5) * 0.15, y(t) + 0.04, flat * t], [Math.atan2(y(t + 0.01) - y(t), flat * 0.01) * -1 + (rng() - 0.5) * 0.12, (rng() - 0.5) * 0.14, (rng() - 0.5) * 0.10], false, 0.012); }
      for (const [z, yy] of [[0, 0], [flat, dy]]) for (const x of [-0.95, 0.95]) { k.bar([x, yy - 1.2, z], [x * 1.1, yy + 1.7, z], 0.13, old, false, 7); k.ring(0.15, 0.04, hemp, [x * 1.08, yy + 1.0, z], undefined, false, 8, 4); }
      weld(k, m); return { at: (t, up = 0, x = 0) => local3(m, x, y(t) + up, flat * t), dir: V(b.x - a.x, 0, b.z - a.z).normalize() };
    };
    const span = (s, sag, gaps, sRight = s) => { const l = rim(colNear(left, at(s, -at(s).hw)), left, 1.2), r = rim(colNear(right, at(sRight, at(sRight).hw)), right, 1.2); return bridge(l, r, sag, gaps); };
    const b1 = span(PLACE.swing, 1.6, [9, 21, 22]), b2 = span(652, 1.8, [13, 30]), b3 = span(738, 1.4, [16, 17, 26]);
    for (const [b, n] of [[b1, 6], [b2, 7], [b3, 5]]) for (let i = 0; i < n; i++) { const t = 0.12 + 0.76 * (i + 0.5 * rng()) / n; sail(b.at(t, 1.0, i & 1 ? 0.86 : -0.86), b.dir, V(0.1, -1, 0.05), 0.5 + 0.5 * rng(), 0.8 + 1.1 * rng(), color()); }
    for (const [b, t, len] of [[b1, 0.27, 2.2], [b2, 0.36, 3.2], [b2, 0.62, 1.8], [b3, 0.44, 2.4]]) cages.push({ p: b.at(t, -0.05), len, a: 0.12 + 0.06 * rng(), f: 0.7 + 0.4 * rng(), s: 0.9, lit: rng() < 0.6 });

    watcher(b1.at(0.42, 0.08, 0.2), at(PLACE.swing).yaw + 0.3, false); watcher(b2.at(0.47, 0.08), at(652).yaw - 0.2, true); watcher(b2.at(0.53, 0.08, 0.2), at(652).yaw + 0.5, false); watcher(b3.at(0.7, 0.08), at(738).yaw, false);

    // --- sails stretched under the open sky: the low sun comes through them
    const stretch = (s, lat0, lat1, up0, up1, w, len, c) => {
      const a = pt(s, lat0), b = pt(s, lat1), y = at(s).y; a.y = y + up0; b.y = y + up1; const dir = b.clone().sub(a), f = at(s), along = V(Math.sin(f.yaw), 0, Math.cos(f.yaw));
      sail(a.clone().lerp(b, 0.5 - len / dir.length() / 2), along, dir, w, len, c);
      for (const z of [-0.48, 0.48]) { rope(a.clone().addScaledVector(along, z * w * 1.4), a.clone().lerp(b, 0.5 - len / dir.length() / 2).addScaledVector(along, z * w), 0.15, 0.03, hemp, 4); rope(b.clone().addScaledVector(along, z * w * 1.4), a.clone().lerp(b, 0.5 + len / dir.length() / 2 * 0.94).addScaledVector(along, z * w * 0.9).add(V(0, -0.25, 0)), 0.15, 0.03, hemp, 4); }
    };
    stretch(415, -14.5, 14, 13, 15, 6.0, 13, '#a83c1c'); stretch(442, -14, 14, 15.5, 13, 5.0, 10, '#b8752a'); stretch(661, -12, 12.5, 12.5, 14.5, 5.6, 11, '#9e3520'); stretch(702, -13, 14, 11.5, 12.5, 5.2, 12, '#b56a26');

    // --- terraces on the outside of the right-hander
    {
      const [s0, s1] = PLACE.scaffold, k = new Kit(), n = 9, H = [3.3, 6.5, 9.6], c = at((s0 + s1) / 2), base = (s) => at(s).y;
      const P = (s, d, up) => { const p = at(s, -(at(s).hw + 2 + d)); return [p.x - c.x, base(s) - c.y + up, p.z - c.z]; }, m = placeAt(c, 0, c.y), W = (s, d, up) => { const p = P(s, d, up); return V(p[0] + c.x, p[1] + c.y, p[2] + c.z); };
      const S = (i) => s0 + (s1 - s0) * i / n, levels = [3, 2, 3, 3, 2, 3, 2, 3, 2];
      for (let i = 0; i <= n; i++) {
        const lv = Math.max(levels[i - 1] || 0, levels[i] || 0), tall = H[lv - 1] + 1.5 + rng() * 1.4;
        k.bar(P(S(i), 0, -0.6), P(S(i) + (rng() - 0.5) * 0.5, 0.05, tall), 0.105, old, false, 7); k.bar(P(S(i), 2.7, 0.4), P(S(i) + (rng() - 0.5) * 0.4, 2.6, tall - 0.8), 0.10, old, false, 6);
        for (let j = 0; j < lv; j++) { k.bar(P(S(i), -0.35, H[j] - 0.12), P(S(i), 3.4, H[j] - 0.12), 0.085, old, false, 6); k.ring(0.13, 0.045, hemp, P(S(i), 0, H[j] - 0.12), [0.4, 0, 0.3], false, 7, 4); }
      }
      for (let i = 0; i < n; i++) {
        const a = S(i), b = S(i + 1);
        for (let j = 0; j < levels[i]; j++) {
          for (let q = 0; q < 5; q++) { if (rng() < 0.08) continue; const d = -0.25 + q * 0.62, e = d + 0.54, y0 = H[j] + (rng() - 0.5) * 0.05, y1 = H[j] + (rng() - 0.5) * 0.05, ea = a - 0.25 * rng(), eb = b + 0.25 * rng(), f = (s, dd, u) => P(s, dd, u); k.hex([f(ea, d, y0), f(eb, d, y1), f(ea, d, y0 + 0.08), f(eb, d, y1 + 0.08), f(ea, e, y0), f(eb, e, y1), f(ea, e, y0 + 0.08), f(eb, e, y1 + 0.08)], rng() < 0.35 ? old : plank, false, 0.012); }
          k.bar(P(a, -0.1, H[j] + 1.0), P(b, -0.1, H[j] + 0.94), 0.045, old, false, 5); if (rng() < 0.6) k.bar(P(a, -0.1, H[j] + 0.5), P(b, -0.1, H[j] + 0.55), 0.04, old, false, 5);
        }
        k.bar(P(a, 0.02, i & 1 ? 0.1 : H[0]), P(b, 0.02, i & 1 ? H[0] : 0.1), 0.06, old, false, 5); if (levels[i] > 1 && rng() < 0.7) k.bar(P(a, 2.6, H[0]), P(b, 2.6, H[1]), 0.06, old, false, 5);
        // armour: doors, bonnets and road signs nailed to the front
        const yaw = at((a + b) / 2).yaw + Math.PI / 2;
        if (i % 3 !== 1) { const w = 1.5 + rng() * 1.2; k.box(w, 1.1 + rng() * 0.7, 0.06, paint(RUSTY[Math.floor(rng() * 6)], 0.6, 0.9), P(a + 1.2 + rng(), -0.14, H[0] + 0.45), [0.06, yaw, (rng() - 0.5) * 0.16]); }
        if (rng() < 0.5) k.box(1.2, 0.9, 0.05, paint(RUSTY[Math.floor(rng() * 6)], 0.6, 0.9), P(a + 2.2, -0.16, H[1] + 0.4), [0.05, yaw, (rng() - 0.5) * 0.3]);
        if (rng() < 0.75) k.drum(paint(RUSTY[Math.floor(rng() * 6)], 0.7, 0.85), P(a + 1 + rng() * 2, 1.6 + rng() * 0.6, H[Math.floor(rng() * levels[i])] + 0.52));
        for (let q = 0; q < 3; q++) spike(W(a + 0.7 + q * 1.35, -0.05, 0.5 + 0.2 * (q & 1)), W(a + 0.5 + q * 1.35, -1.05, 1.25 + 0.5 * rng()), 0.085);
      }
      k.ladder(P(S(2) + 1, 1.0, 0), P(S(2) + 1.5, 1.4, H[0] + 0.9), old, { side: [Math.sin(c.yaw), 0, Math.cos(c.yaw)] }); k.ladder(P(S(5) + 1, 1.0, H[0]), P(S(5) + 1.5, 1.4, H[1] + 0.9), old, { side: [Math.sin(c.yaw), 0, Math.cos(c.yaw)] }); k.ladder(P(S(7) + 1, 1.4, H[1]), P(S(7) + 1.3, 2.1, H[2] + 0.9), old, { side: [Math.sin(c.yaw), 0, Math.cos(c.yaw)] });
      weld(k, m, { warp: 0.02 });
      for (const [i, d, len, w] of [[0, 0.1, 3.4, 3.8], [3, 0, 3.2, 3.6], [5, 0.1, 3.4, 4], [7, 0, 3.2, 3.6]]) sail(W(S(i) + 2.1, 2.9, H[levels[i] - 1] + 2.7), V(Math.sin(c.yaw), 0, Math.cos(c.yaw)), W(S(i) + 2.1, -1.1, 0).sub(W(S(i) + 2.1, 2.9, 0.75)), w, len + 1, color());
      for (const [i, col2] of [[0, 0], [3, 2], [5, 1], [9, 0]]) { const p = W(S(i), 0.02, H[levels[Math.min(i, 8)] - 1] + 2.4); rope(W(S(i), 0.02, H[2] - 1), p.clone().add(V(0, 2.2, 0)), 0, 0.06, old, 2); sail(p.add(V(0, 0.9, 0)), UP, V(shared.uWind.value.x, -0.10, shared.uWind.value.y), 1.5, 3.0, COLORS[col2]); }
      for (let i = 0; i < n; i += 1) { const a = W(S(i), -0.12, H[1] - 0.35), b = W(S(i + 1), -0.12, H[1] - 0.35); rope(a, b, 0.35, 0.018, cable, 6); lamp(hang(a, b, 0.35, 0.33).add(V(0, -0.1, 0))); lamp(hang(a, b, 0.35, 0.7).add(V(0, -0.1, 0))); }
      for (const [i, j, d] of [[0, 2, 0.7], [3, 1, 0.5], [5, 2, 0.8], [6, 0, 0.6], [7, 2, 0.9]]) watcher(W(S(i) + 2.4 + rng(), d, H[Math.min(j, levels[i] - 1)] + 0.06), at(S(i)).yaw - 0.5 - 0.6 * rng(), i === 5);
      fires.push([W(S(4) + 1.5, 1.4, H[1] + 1.35), 0.9, 1.6], [W(S(7) + 2.5, 1.5, H[0] + 1.35), 0.8, 1.4]);
    }

    // --- spiked fences across the mouths of the side canyons
    for (const w of ctx.walls) if (w.kind === 'palisade') {
      const k = new Kit(), m = placeAt(O, 0, 0), P = w.pts.map((p) => V(p.x, p.y, p.z));
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], b = P[i + 1], n = V(b.z - a.z, 0, a.x - b.x).normalize().multiplyScalar(w.side === 'R' ? -1 : 1), rel = (p, up) => [p.x - O.x, p.y - O.y + up, p.z - O.z];      // n points at the road
        for (const up of [0.45, 1.05]) k.bar(rel(a, up + 0.1 * (rng() - 0.5)), rel(b, up + 0.1 * (rng() - 0.5)), 0.075, up > 1 ? MAT.rust : old, false, 6);
        k.bar(rel(a, -0.6), rel(a, 1.75 + 0.3 * rng()), 0.11, old, false, 7);
        for (let q = 0; q < 4; q++) { const p = a.clone().lerp(b, (q + 0.4) / 4), l = 0.8 + 0.35 * rng(); spike(p.clone().add(V(0, 0.15, 0)), p.clone().addScaledVector(n, l).add(V(0, 1.15 + 0.35 * rng(), 0)), 0.075); }
        if (i % 2) k.box(1.3, 0.75, 0.05, paint(RUSTY[Math.floor(rng() * 6)], 0.6, 0.9), rel(a.clone().lerp(b, 0.5).addScaledVector(n, 0.1), 0.75), [0, Math.atan2(n.x, n.z), 0.1 * (rng() - 0.5)]);
      }
      weld(k, m);
    }

    const hwAt = (s) => at(s).hw;
    // --- fork: a totem on the split rock. Skull towards the ledge, rags towards the road.
    {
      const p = props.find((q) => q.kind === 'nose'), m = placeAt(p, p.yaw + 0.25, p.y + 3.6), k = new Kit(), bone = paint(0xd8c49a, 0.7, 0.45), red = paint(0xb02a16, 0.6, 0.5);
      k.bar([0, -1.5, 0], [0.1, 4.6, 0], 0.13, old, false, 7); k.bar([-1.5, 3.1, 0], [1.6, 3.3, 0], 0.08, old, false, 6);
      k.taper([0.7, 0.5, 0, 0], [1.15, 0.7, 0, 0], 0.9, bone, [0.05, 3.7, -0.25], [0.12, 0, 0.05]); k.taper([0.45, 0.4, 0, 0], [0.7, 0.5, 0, 0], 0.5, bone, [0.03, 3.05, -0.26], [0.1, 0, 0.05]);
      for (const s of [-1, 1]) { k.cyl(0.17, 0.17, 0.1, 9, MAT.void, [0.05 + s * 0.28, 3.72, -0.6], [Math.PI / 2, 0, 0]); spike(local3(m, s * 0.5, 4.1, -0.2), local3(m, s * 1.5, 5.0, -0.3), 0.10); }
      // two boards: the red one points up the ledge (driver's right, local -x)
      k.plate([[-1.3, 1.5], [0.7, 1.5], [0.7, 1.15], [1.45, 1.85], [0.7, 2.55], [0.7, 2.2], [-1.3, 2.2]], 0.09, red, [-0.5, 0.35, -0.2], false, 0.015, [0, -Math.PI / 2, 0.14]);
      k.plate([[-1.2, 0.2], [0.6, 0.2], [0.6, -0.1], [1.25, 0.5], [0.6, 1.1], [0.6, 0.8], [-1.2, 0.8]], 0.08, paint(0xcdbb94, 0.7, 0.7), [0.5, 0.0, -0.18], false, 0.015, [0, Math.PI / 2, 0.05]);
      weld(k, m); lamp(local3(m, -1.45, 3.05, 0), 0.13); lamp(local3(m, 1.55, 3.05, 0), 0.13); sail(local3(m, 1.0, 3.15, 0), V(1, 0, 0), V(0, -1, 0), 0.7, 1.4, '#a5341e');
    }

    const slab = ramps.find((q) => q.kind === 'slab');
    // --- the ledge: leaning stakes and a rope that has already failed in two places
    {
      const k = new Kit(), m = placeAt(O, 0, 0), stakes = []; let last = null;
      for (let a = 27; a < 103; a += 4.6) { const p = at(a, -5.55, 'ledge'), lean = 0.25 + 0.5 * rng(), y = height(p.x, p.z), b = [p.x - O.x, y - 0.6, p.z - O.z], t = [b[0] - lean * 0.9, y + 1.1, b[2] + (rng() - 0.5) * 0.4]; k.bar(b, t, 0.05, rng() < 0.4 ? MAT.rust : old, false, 5); stakes.push(V(t[0] + O.x, t[1] - 0.12, t[2] + O.z)); }
      stakes.forEach((p, i) => { if (last && i !== 6 && i !== 11) { rope(last, p, 0.28, 0.022, hemp, 6); if (i % 2) sail(hang(last, p, 0.28, 0.5), p.clone().sub(last), V(-0.2, -1, 0), 0.4, 0.6, color()); } last = p; });
      const r = slab, mark = new Kit(); weld(k, m);
      for (const x of [r.hw + 2.3, -r.hw - 1.2]) {                             // two marker poles where it breaks off
        const px = r.x + r.sin * (r.len + 0.2) + r.cos * x, pz = r.z + r.cos * (r.len + 0.2) - r.sin * x, y = height(px, pz), side = Math.sign(x), top = V(px + r.cos * side * 0.7, y + 3.4, pz - r.sin * side * 0.7); mark.bar([px - O.x, y - 0.8, pz - O.z], [top.x - O.x, top.y, top.z - O.z], 0.09, MAT.rust, false, 7);
        lamp(top, 0.16); sail(top.clone().add(V(0, -0.35, 0)), V(0, 1, 0), V(shared.uWind.value.x, -0.35, shared.uWind.value.y), 0.7, 1.5, '#a5341e'); for (let i = 0; i < 3; i++) spike(V(px, y + 0.3 + i * 0.7, pz), V(px + r.cos * side * -0.9, y + 0.9 + i * 0.7, pz + r.sin * side * 0.9), 0.07);
      }
      weld(mark, m);
    }

    // --- the boulder trap at the top of the chute, and palisades that guide the rock down
    const roll = hazards.find((h) => h.type === 'roll'), swing = hazards.find((h) => h.type === 'sway'), trapS = PLACE.chute, trapLat = hwAt(trapS) + 14.5;
    {
      const p = at(trapS, trapLat), m = placeAt(p, p.yaw, height(p.x, p.z)), k = new Kit();     // local +x = left = downhill
      for (const z of [-3.1, 3.1]) { k.bar([2.2, -3.4, z], [2.0, 5.2, z], 0.24, old, false, 8); k.bar([-1.5, -1, z], [-1.2, 5.6, z], 0.22, old, false, 8); k.bar([2.0, 4.9, z], [-1.3, 5.3, z], 0.16, old, false, 7); k.bar([2.1, 0.6, z], [-1.2, 4.6, z], 0.10, old, false, 6); }
      k.bar([2.0, 5.0, -3.7], [2.0, 5.1, 3.7], 0.22, old, false, 8); k.bar([-1.25, 5.4, -3.7], [-1.25, 5.4, 3.7], 0.18, old, false, 7); for (let i = 0; i < 7; i++) k.box(3.8, 0.10, 0.75, i % 3 ? plank : old, [0.35, 5.45 + 0.05 * (i & 1), -2.7 + i * 0.9], [0, 0.05 * (i % 2), 0.10], false, 0.02);
      k.cyl(0.42, 0.42, 1.3, 12, MAT.iron, [2.1, 5.55, 0], [Math.PI / 2, 0, 0]); k.box(0.5, 0.8, 0.5, MAT.black, [2.2, 4.2, 2.6]);
      for (let i = 0; i < 9; i++) for (const z of [-1, 1]) { const x = 3.4 + i * 1.35, q = at(trapS + z * (3.5 + 0.12 * i), trapLat - x), y = height(q.x, q.z), b = [x, y - height(p.x, p.z) - 0.8, z * (3.5 + 0.12 * i)]; if (at(trapS, trapLat - x) && x < 11.5) k.bar(b, [b[0] + 0.2, b[1] + 2.4 + rng() * 0.8, b[2] + z * 0.5], 0.15, rng() < 0.5 ? old : plank, false, 6); }
      weld(k, m); cages.push({ p: local3(m, 2.3, 4.7, -2.2), len: 0.7, a: 0.1, f: 1.1, s: 0.6, lit: true }); sail(local3(m, 2.25, 4.7, 0.4), V(fx, 0, fz), V(0, -1, 0), 2.6, 1.5, '#8c2a1e');
    }
    const alarmAt = local3(placeAt(at(trapS, trapLat), at(trapS).yaw, pt(trapS, trapLat).y), 2.55, 4.25, 2.6);

    // --- wreck in the bowl: somebody missed the ledge
    {
      const p = props.find((q) => q.kind === 'wreck'), k = new Kit(), burnt = paint(0x3a2a22, 0.8, 0.95), red = paint(0x7c2f1c, 0.6, 0.95);
      k.taper([1.7, 3.6, 0, 0], [1.6, 3.3, 0, 0], 0.5, burnt, [0, 0.75, 0]); k.taper([1.55, 1.3, 0, 0], [1.35, 1.1, 0, -0.1], 0.35, red, [0, 1.1, 1.15], [0.1, 0, 0]); k.taper([1.5, 0.9, 0, 0], [1.3, 0.8, 0, 0], 0.4, red, [0, 1.1, -1.35]);
      for (const s of [-1, 1]) { k.pipe([[s * 0.7, 0.95, 0.75], [s * 0.62, 1.75, 0.35], [s * 0.6, 1.85, -0.5], [s * 0.7, 0.95, -1.0]], 0.05, MAT.rust, false, 8, 6); k.ring(0.42, 0.15, MAT.rubber, [s * 1.0, 0.5, s > 0 ? 1.25 : -1.2], [0, 0, Math.PI / 2 + 0.1 * s], false, 16, 7); k.cyl(0.22, 0.22, 0.2, 10, MAT.rust, [s * 1.0, 0.5, s > 0 ? 1.25 : -1.2], [0, 0, Math.PI / 2]); }
      k.bar([-0.6, 1.82, 0.0], [0.6, 1.82, 0.0], 0.045, MAT.rust, false, 6); k.box(0.7, 0.5, 0.6, MAT.iron, [0, 1.25, 1.2]); for (let i = 0; i < 4; i++) k.bar([0.35, 1.3, 1.0 + i * 0.14], [0.85, 1.55 + 0.05 * i, 0.95 + i * 0.16], 0.04, { ...MAT.steel, heat: 0.6 }, true, 6);
      const m = new THREE.Matrix4().compose(V(p.x - O.x, p.y - 0.1, p.z - O.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, p.yaw, 0.30)), V(1.15, 1.15, 1.15)); weld(k, m, { ao: true, cell: 0.16 }); fires.push([V(p.x + 0.3, p.y + 1.9, p.z + 0.9), 1.1, 1.7]);
      const d = new Kit(); d.ring(0.42, 0.16, MAT.rubber, [2.9, 0.16, 1.2], [0.1, 0, 0], false, 16, 7); d.ring(0.42, 0.16, MAT.rubber, [3.0, 0.44, 1.25], [0.05, 0, 0.1], false, 16, 7); d.drum(paint(0x43504a, 0.7, 0.9), [-2.7, 0.3, 0.5], [Math.PI / 2, 0.4, 0]); weld(d, placeAt(p, p.yaw, p.y));
    }

    // --- lookout at the way out, with the banner you steer for
    {
      const p = props.find((q) => q.kind === 'tower'), m = placeAt(p, p.yaw, p.y), k = new Kit(), w = 1.5;
      for (const x of [-1, 1]) for (const z of [-1, 1]) { k.bar([x * w * 1.25, -0.8, z * w * 1.25], [x * w * 0.8, 12.2, z * w * 0.8], 0.15, old, false, 7); }
      for (let j = 0; j < 4; j++) for (const s of [-1, 1]) { const a = w * (1.25 - 0.11 * j), b = w * (1.25 - 0.11 * (j + 1)), y = j * 2.7, u = y + 2.7; k.bar([-a, y, s * a], [b, u, s * b], 0.06, old, false, 5); k.bar([s * a, y, a], [s * b, u, -b], 0.06, old, false, 5); k.bar([-b, u, s * b], [b, u, s * b], 0.07, old, false, 5); k.bar([s * b, u, -b], [s * b, u, b], 0.07, old, false, 5); }
      for (let i = 0; i < 6; i++) k.box(3.8, 0.1, 0.58, i % 3 ? plank : old, [0, 11, -1.55 + i * 0.62], [0, 0.03 * (i % 2), 0], false, 0.012); k.rail([[-1.8, 11, -1.8], [0, 11, -1.8], [1.8, 11, -1.8], [1.8, 11, 0], [1.8, 11, 1.8], [-1.8, 11, 1.8], [-1.8, 11, -1.8]], MAT.rust);
      k.taper([4.4, 4.4, 0, 0], [0.7, 0.7, 0, 0], 1.7, paint(0x7a3a1e, 0.7, 0.95), [0, 14.2, 0]); k.ladder([-1.9, 0, 0], [-1.35, 11.4, 0], old, { side: [0, 0, 1] }); k.bar([0, 14.8, 0], [0, 23, 0], 0.10, MAT.rust, false, 7); k.box(1.5, 1.0, 0.07, paint(0x8f8069, 0.6, 0.9), [0.4, 11.6, -1.92], [0, 0, 0.08]);
      k.cyl(0.4, 0.5, 0.5, 14, MAT.iron, [0.9, 12.7, -1.7], [Math.PI / 2 + 0.3, 0, 0.3]); k.cyl(0.42, 0.42, 0.06, 14, MAT.lamp, [0.95, 12.6, -1.97], [Math.PI / 2 + 0.3, 0, 0.3]);
      weld(k, m, { ao: true, cell: 0.35, ground: null }); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; spike(local3(m, Math.cos(a) * 1.9, 10.9, Math.sin(a) * 1.9), local3(m, Math.cos(a) * 3.0, 11.5, Math.sin(a) * 3.0), 0.09); }
      watcher(local3(m, -0.8, 11.06, -1.0), p.yaw + 0.2, true); sail(local3(m, 0, 21.0, 0), UP, V(shared.uWind.value.x, -0.06, shared.uWind.value.y), 3.4, 6.4, '#a5341e'); lamp(local3(m, 0, 23.1, 0), 0.22);
    }
    // --- camp on the crown of the arch: a hut, a fire, the great banner
    {
      const top = (x, z) => { let y = 38; while (y > 10 && archShape(x, y, z) > 0) y -= 0.25; return y; }, cy = top(0, 0.5), m = new THREE.Matrix4().makeBasis(V(-rx, 0, -rz), UP, V(fx, 0, fz)).setPosition(A.x - O.x, A.y, A.z - O.z), k = new Kit();   // local +x = left
      k.box(2.6, 1.9, 1.9, paint(0x6e6152, 0.7, 0.9), [-3.4, cy + 0.95, 0.4], [0, 0.1, 0.05]); k.box(3.2, 0.1, 2.5, paint(0x7a3a1e, 0.7, 0.95), [-3.4, cy + 2.0, 0.3], [0.12, 0.1, 0.05]); k.box(0.7, 1.3, 0.08, MAT.void, [-3.6, cy + 0.8, -0.58], [0, 0.1, 0.05]);
      k.bar([0.8, cy - 1.2, 0.4], [1.2, cy + 11.5, 0.4], 0.16, old, false, 8); for (const [x, z] of [[4.4, 0.6], [-1.8, 2.2], [-1.6, -1.6]]) k.bar([1.08, cy + 8, 0.4], [x, cy - 0.5, z], 0.025, cable, false, 4); k.drum(paint(0x5a2a18, 0.7, 0.9), [3.2, cy + 0.4, 0]);
      weld(k, m); const L = (x, y, z) => V(x, y, z).applyMatrix4(m).add(O); watcher(L(-0.4, cy - 0.1, -0.6), A.yaw, false); fires.push([L(3.2, cy + 2.2, 0), 1.7, 3.2]); sail(L(1.15, cy + 8.6, 0.4), UP, V(shared.uWind.value.x, -0.05, shared.uWind.value.y), 4.2, 8.4, '#a5341e'); lamp(L(1.2, cy + 11.7, 0.4), 0.2);
      for (const [x, len] of [[5.2, 5.5], [-6.0, 4.2]]) { let y = 34; const yy = top(-x, 0.4); y = yy - 5.2; cages.push({ p: world(-x, y, 0.4), len, a: 0.09, f: 0.62 + 0.02 * x, s: 1.0, lit: true }); }
      for (const [x, w, len] of [[2.2, 1.6, 6.5], [-2.4, 1.3, 5.0]]) sail(world(x, top(x, -2.0) - 1.6, -2.7), V(rx, 0, rz), V(0, -1, 0), w, len, x > 0 ? '#b56a26' : '#8c2a1e');
    }

    // --- ropes last: everything above may have asked for some
    { const k = new Kit(); for (const [a, b, sag, r, m, n] of ropes) k.pipe([...Array(n + 1)].map((_, i) => hang(a, b, sag, i / n).sub(O).toArray()), r, m, false, n, 4); weld(k, new THREE.Matrix4()); }

    // the slab the ledge breaks off with: a cracked plate of rock that carries the ramp surface
    {
      const r = slab, y0 = height(r.x, r.z), N = 10, W = 6, pos = [], col = [], loc = [], idx = [];
      const rise = (z) => (z < r.blend ? r.m * z * z / (2 * r.blend) : r.m * (z - r.blend / 2)), g = (z, x) => height(r.x + r.sin * z + r.cos * x, r.z + r.cos * z - r.sin * x) - y0;
      const put = (z, x, y) => { loc.push(z, x); pos.push(r.x + r.sin * z + r.cos * x, y0 + y, r.z + r.cos * z - r.sin * x); const v = 1.15 + 0.4 * rng(); col.push(1.35 * v, 1.12 * v, 0.88 * v); };
      for (const under of [0, 1]) for (let i = 0; i <= N; i++) for (let j = 0; j <= W; j++) { const z = r.len * i / N, u = j / W * 2 - 1, wob = Math.abs(u) === 1 ? 0.35 * (hash2(i, j) - 0.2) : 0, x = u * (r.hw + wob); put(z + (i === N ? 0.25 * hash2(j, 3) : 0), x * (under ? 0.94 : 1), g(z, u * r.hw) + rise(z) + 0.015 - under * (0.55 + 0.5 * hash2(i, j + 9)) * smooth(0, 0.35, rise(z) + 0.1)); }
      const at2 = (l, i, j) => l * (N + 1) * (W + 1) + i * (W + 1) + j, quad = (a, b, c, d) => idx.push(a, b, c, a, c, d);
      for (let i = 0; i < N; i++) for (let j = 0; j < W; j++) { quad(at2(0, i, j), at2(0, i + 1, j), at2(0, i + 1, j + 1), at2(0, i, j + 1)); quad(at2(1, i, j), at2(1, i, j + 1), at2(1, i + 1, j + 1), at2(1, i + 1, j)); }
      for (let i = 0; i < N; i++) { quad(at2(0, i, 0), at2(1, i, 0), at2(1, i + 1, 0), at2(0, i + 1, 0)); quad(at2(0, i, W), at2(0, i + 1, W), at2(1, i + 1, W), at2(1, i, W)); } for (let j = 0; j < W; j++) quad(at2(0, N, j), at2(1, N, j), at2(1, N, j + 1), at2(0, N, j + 1));
      for (const [x, z, s] of [[r.hw + 2.5, r.len - 0.4, 0.95], [r.hw + 2.7, r.len - 3.4, 0.6], [-r.hw - 1.4, r.len - 1.6, 0.9]]) drop({ x: r.x + r.sin * z + r.cos * x, z: r.z + r.cos * z - r.sin * x, y: height(r.x + r.sin * z + r.cos * x, r.z + r.cos * z - r.sin * x) }, s, false, 0.7);
      const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); q.setAttribute('loc', new THREE.Float32BufferAttribute(loc, 2)); q.setIndex(idx);
      const flat = q.toNonIndexed(), l = flat.attributes.loc, c = flat.attributes.color; flat.computeVertexNormals();
      for (let i = 0; i < c.count; i += 6) { const z = (l.getX(i) + l.getX(i + 1) + l.getX(i + 2)) / 3, x = (l.getY(i) + l.getY(i + 1) + l.getY(i + 2)) / 3; if (i < N * W * 12 && z > r.len * 0.80) for (let k = 0; k < 6; k++) { const v = Math.floor((x + 9) / 1.05) & 1 ? [2.0, 1.35, 0.42] : [0.24, 0.20, 0.18]; c.setXYZ(i + k, ...v); } }   // hazard paint on the last metre and a half
      flat.deleteAttribute('loc'); add(new THREE.Mesh(flat, stone));
    }

    [boulderGeometry(rich ? 5 : 3, 1), boulderGeometry(rich ? 5 : 3, 2)].forEach((g, i) => many(g, stone, near[i]));
    [boulderGeometry(2, 3), boulderGeometry(2, 4)].forEach((g, i) => many(g, stone, small3[i]));
    [hoodooGeometry(1), hoodooGeometry(4)].forEach((g, i) => { if (pillars[i].length) many(g, rock, pillars[i]); });

    const structures = mergeGeometries(parts); structures.computeBoundingSphere(); const iron = kitMaterial({ dust: 0.55, dirt: [-900, -899] });
    add(new THREE.Mesh(structures, iron)).position.copy(O);
    many(new THREE.ConeGeometry(1, 1, 6, 1).translate(0, 0.5, 0), mat.makeSpike({}), spikes);
    many(new THREE.PlaneGeometry(1, 1, 12, 5).translate(0.5, 0, 0), mat.makeCloth({ color: '#ffffff', flutter: 0.8 }), cloth);
    add(new THREE.Mesh(mergeGeometries(lamps.map(({ m }) => new THREE.IcosahedronGeometry(1, 1).applyMatrix4(m))), mat.makeGlow({ color: '#ffa03c', intensity: 7 })), { cast: false, receive: false });   // one mesh, so far lamps are not dropped one by one
    many(new THREE.PlaneGeometry(1, 1), mat.makeFire({ heat: 4 }), fires.map(([p, w, h]) => ({ m: pose(p, 0, [w, h, w]) })), { cast: false, receive: false });
    const alarm = add(new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), mat.makeGlow({ color: '#ff2a10', intensity: 1 })), { cast: false, receive: false }); alarm.position.copy(alarmAt); const hot = alarm.material.color.clone();

    // --- cages: gibbets for scrap and lanterns. The first one is the hazard.
    const pivot = pt(PLACE.swing, hwAt(PLACE.swing) - 4.2); pivot.y = b1.at(0.62).y - 0.1; const low = pt(PLACE.swing, hwAt(PLACE.swing) - 4.2).y;
    cages.unshift({ p: pivot, len: pivot.y - low - 3.35, a: 0, f: 0, s: 1.45, lit: false });
    const ck = new Kit(); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283, c = Math.cos(a), s = Math.sin(a); ck.pipe([[0, 0, 0], [c * 0.42, -0.22, s * 0.42], [c * 0.66, -0.75, s * 0.66], [c * 0.70, -1.5, s * 0.70], [c * 0.5, -1.95, s * 0.5]], 0.032, MAT.rust, false, 7, 5); }
    for (const [y, r] of [[-0.62, 0.62], [-1.25, 0.71], [-1.93, 0.52]]) ck.ring(r, 0.045, MAT.iron, [0, y, 0], undefined, false, 14, 5); ck.cyl(0.52, 0.52, 0.06, 12, MAT.rust, [0, -1.95, 0]); ck.drum(paint(0x7a3a1e, 0.7, 0.9), [0.1, -1.55, 0.05], [0.25, 0, 0.2], 0.24, 0.6); ck.ring(0.24, 0.09, MAT.rubber, [-0.2, -1.8, -0.2], [0.5, 0, 0.3], false, 12, 6); ck.ring(0.12, 0.04, MAT.iron, [0, 0.1, 0], [Math.PI / 2, 0, 0], false, 8, 5);
    const cageMesh = many(ck.build({ cell: 0.1, ground: null }), iron, cages.map(() => ({ m: new THREE.Matrix4() }))), lk = new Kit(); lk.chain([0, 0, 0], [0, -1, 0], 0, MAT.iron, false, 0.125);
    const chainMesh = many(lk.build({ ao: false }), iron, cages.map(() => ({ m: new THREE.Matrix4() }))); const lit = cages.map((c, i) => [c, i]).filter(([c]) => c.lit), lanterns = many(new THREE.IcosahedronGeometry(0.13, 1), mat.makeGlow({ color: '#ff8a2a', intensity: 9 }), lit.map(() => ({ m: new THREE.Matrix4() })), { cast: false, receive: false });
    for (const m of [cageMesh, chainMesh, lanterns]) m.userData.dynamic = true;

    // --- light through the gaps in the right wall
    const beams = []; const beam = (s, lat, w, len, k) => { const p = pt(s, lat); beams.push({ x: p.x, y: p.y, z: p.z, w, len, k }); };
    for (const { s } of PLACE.gaps) { beam(s - 3, -2, 5, 34, 0.34); beam(s + 2, 3, 7, 38, 0.28); beam(s + 5, -6, 4, 32, 0.30); }
    beam(PLACE.chute - 2, -2, 6, 30, 0.36); beam(PLACE.chute + 3, 3, 4, 28, 0.32); beam(604, 2, 9, 40, 0.24); beam(596, -5, 6, 40, 0.24); beam(618, 14, 5, 34, 0.26); beam(416, -4, 6, 34, 0.26);
    for (const [cols, c, w] of [[left, 66, 1.6], [left, 74, 0.9], [left, 196, 1.3], [left, 236, 1.8], [right, 172, 1.2], [right, 190, 1.5]]) { const p = rim(c, cols, -2.3), y = height(p.x, p.z); if (cols[c].top - y > 6) beams.push({ x: p.x, y: y - 0.3, z: p.z, w, len: cols[c].top - y + 0.6, k: -0.95 }); }
    if (rich) group.add(shafts(beams, mat.fx.tNoise));

    // --- the rolling rock
    const ball = add(new THREE.Mesh(boulderGeometry(rich ? 9 : 5, 6), stone)), R = roll.r, axis = V(), prev = V(roll.path[0][0], 0, roll.path[0][1]); ball.userData.dynamic = true; ball.geometry.translate(0, -0.55, 0); ball.scale.setScalar(R * 1.06);
    const swingYaw = at(PLACE.swing).yaw; let hr = null, hs = null, was = 0, refill = 9, puff = 0;
    const setSwing = (i, dirX, dirZ, ang) => {                                 // hang cage i from its pivot, tipped by `ang` towards (dirX, dirZ)
      const c = cages[i], sn = Math.sin(ang), cs = Math.cos(ang); T1.set(dirX * sn, -cs, dirZ * sn); T2.copy(T1).multiplyScalar(-1); Q.setFromUnitVectors(UP, T2);
      chainMesh.setMatrixAt(i, M4.compose(c.p, Q, T3.set(1, c.len, 1))); T1.multiplyScalar(c.len).add(c.p); cageMesh.setMatrixAt(i, M4.compose(T1, Q, T3.setScalar(c.s))); return T1;
    };

    const swingAll = (t) => { for (let i = 1, k = 0; i < cages.length; i++) { const c = cages[i], p = setSwing(i, Math.cos(swingYaw + i), Math.sin(swingYaw + i), c.a * Math.sin(t * c.f + i * 2.1)); if (c.lit) lanterns.setMatrixAt(k++, M4.makeTranslation(p.x, p.y - 1.0 * c.s, p.z)); } };
    setSwing(0, 1, 0, 0); swingAll(0); for (const m of [cageMesh, chainMesh, lanterns]) { m.computeBoundingSphere(); m.boundingSphere.radius += 6; }

    return { group, update(dt, race) {
      const t = shared.uTime.value;
      if (!hr) { hr = race.hazards.find((h) => h.id === roll.id); hs = race.hazards.find((h) => h.id === swing.id); if (!hr || !hs) return; }
      swingAll(t);
      { const c = cages[0], dx = hs.x - c.p.x, dz = hs.z - c.p.z, d = Math.hypot(dx, dz) || 1e-3; setSwing(0, dx / d, dz / d, Math.asin(Math.min(0.9, d / (c.len + 2)))); }
      cageMesh.instanceMatrix.needsUpdate = chainMesh.instanceMatrix.needsUpdate = lanterns.instanceMatrix.needsUpdate = true;
      // boulder: rolls while `on`, bursts in the pocket, and the next one drops into the trap from above
      if (was && !hr.on) { refill = 0; particles?.emit('debris', prev.x, prev.y + 1, prev.z, 0, 5, 0, 3); for (let i = 0; i < 8; i++) particles?.emit('dust', prev.x, prev.y + 0.6 + i * 0.3, prev.z, Math.cos(i * 2.4) * 4, 1.5, Math.sin(i * 2.4) * 4, 3); }
      was = hr.on; refill += dt; const drop2 = hr.on ? 0 : Math.max(0, 1 - Math.max(0, refill - 1.2) / 0.9);
      ball.visible = hr.on > 0 || refill > 1.2; const mx2 = hr.x - prev.x, mz2 = hr.z - prev.z, step = Math.hypot(mx2, mz2);
      if (hr.on && step > 1e-4 && step < 4) { axis.set(mz2 / step, 0, -mx2 / step); ball.quaternion.premultiply(Q.setFromAxisAngle(axis, step / R)); }
      prev.set(hr.x, hr.y, hr.z); ball.position.set(hr.x, hr.y + R * 0.94 + drop2 * drop2 * 9 + (hr.on ? 0 : hr.warn * 0.06 * Math.sin(t * 40)), hr.z);
      alarm.material.color.copy(hot).multiplyScalar(hr.warn > 0 ? 3 + 14 * hr.warn * (0.5 + 0.5 * Math.sin(t * 16)) : 0.7);
      puff -= dt; if (particles && puff < 0 && (hr.on || hr.warn > 0)) { puff = hr.on ? 0.03 : 0.12; particles.emit('dust', hr.x + Math.sin(t * 91) * 1.5, hr.y + 0.3, hr.z + Math.cos(t * 77) * 1.5, -mx2 * 4, 1.4, -mz2 * 4, hr.on ? 2.6 : 1.4); if (hr.on) particles.emit('debris', hr.x, hr.y + 0.4, hr.z, Math.sin(t * 50) * 3, 4, Math.cos(t * 63) * 3, 1); }
    } };
  },
};
