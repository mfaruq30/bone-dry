// Plants of the wet zones: dead mangroves, date palms, reeds and sedge. Plain geometry with vertex colours, one shared material.
//   aFlora = [metres it sways, how much light shines through, phase 0..1, baked shade]
import * as THREE from 'three';
import { patch } from '../../../render/dust.js';
import { createRng } from '../../../sim/rng.js';

const TAU = Math.PI * 2, v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

class Grow {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.fl = []; this.idx = []; }
  vert(p, n, c, f) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.col.push(c[0], c[1], c[2]); this.fl.push(f[0], f[1], f[2], f[3]); return this.pos.length / 3 - 1; }
  /** Tapered tube. rad(t), col(t), sway(t), shade(t) run along the path; the end closes to a point. */
  tube(P, rad, sides, col, sway = () => 0, shade = () => 1, phase = 0) {
    const n = P.length, t = new THREE.Vector3(), u = new THREE.Vector3(1, 0, 0), w = new THREE.Vector3(), o = new THREE.Vector3(), nn = new THREE.Vector3(), base = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      t.subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(); if (Math.abs(t.dot(u)) > 0.95) u.set(0, 0, 1);
      u.addScaledVector(t, -u.dot(t)).normalize(); w.crossVectors(t, u); const k = i / (n - 1), r = rad(k), c = col(k), f = [sway(k), 0, phase, shade(k)];
      for (let j = 0; j < sides; j++) { const a = j / sides * TAU; nn.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a)); this.vert(o.copy(P[i]).addScaledVector(nn, r), nn, c, f); }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = base + i * sides + j, b = base + i * sides + (j + 1) % sides; this.idx.push(a, b, a + sides, b, b + sides, a + sides); }
  }
  /** Flat strip along a path, `wid(t)` metres to each side of it along `side`. */
  strip(P, side, wid, col, sway, leaf, phase, shade = () => 1) {
    const n = P.length, t = new THREE.Vector3(), nn = new THREE.Vector3(), o = new THREE.Vector3(), base = this.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), w = wid(k), c = col(k), f = [sway(k), leaf, phase, shade(k)]; t.subVectors(P[Math.min(n - 1, i + 1)], P[Math.max(0, i - 1)]).normalize(); nn.crossVectors(side, t).normalize();
      this.vert(o.copy(P[i]).addScaledVector(side, -w), nn, c, f); this.vert(o.copy(P[i]).addScaledVector(side, w), nn, c, f);
    }
    for (let i = 0; i < n - 1; i++) { const a = base + i * 2; if (i === n - 2) this.idx.push(a, a + 1, a + 2); else this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  tri(a, b, c, n, col, f) { const i = this.vert(a, n, col[0], f[0]); this.vert(b, n, col[0], f[0]); this.vert(c, n, col[1], f[1]); this.idx.push(i, i + 1, i + 2); }
  done() {
    const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n);
    g.setAttribute('position', F(this.pos, 3)); g.setAttribute('normal', F(this.nor, 3)); g.setAttribute('color', F(this.col, 3)); g.setAttribute('aFlora', F(this.fl, 4)); g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Dead mangrove on prop roots, 6-9 m, hung with moss. About 850 triangles; `lite` (for the back rows) about 250. */
export function mangrove(seed, lite = false) {
  const r = createRng('mangrove' + seed), g = new Grow(), R = r.range, low = [0.060, 0.046, 0.034], high = [0.255, 0.215, 0.165], moss = [0.092, 0.098, 0.052];
  const top = 1.9 + R(0, 0.7);
  const grow = (p, dir, len, rad, depth) => {
    const seg = (lite ? [3, 2, 2, 1] : [5, 4, 3, 2])[depth], P = [p.clone()], d = dir.clone(), kink = [0.20, 0.34, 0.42, 0.5][depth];
    if (!depth) P.push(p.clone().setY(top * 0.95));                                  // straight out of the roots before it leans
    for (let i = 0, n0 = P.length - 1; i < seg; i++) { d.x += R(-kink, kink); d.z += R(-kink, kink); d.y += R(-kink, kink) * 0.7 + [0.16, 0.05, -0.02, -0.12][depth]; d.normalize(); P.push(P[n0 + i].clone().addScaledVector(d, len / seg * R(0.8, 1.2))); }
    const end = depth === (lite ? 2 : 3) ? 0.12 : 0.55, ph = r();
    g.tube(P, (t) => rad * (1 - (1 - end) * t) * (1 + 0.10 * Math.sin(t * 19 + ph * 9)) * (depth ? 1 : 0.10 + 0.90 * Math.min(1, t * 4.5)), [7, 5, 4, 3][depth] - (lite ? [2, 1, 1, 0][depth] : 0), (t) => mix(low, high, Math.min(1, 0.25 * depth + 0.3 + 0.4 * t)), (t) => [0, 0.02, 0.07, 0.16][depth] * t, () => 1, ph);
    if (depth && depth < 3 && r() < 0.75) for (let k = 0; k < 3; k++) {              // moss hangs from the limbs
      const q = P[1 + r.int(P.length - 1)].clone(), L = R(0.5, 1.5), a = R(0, TAU), M = [q, q.clone().add(v3([R(-0.1, 0.1), -L * 0.5, R(-0.1, 0.1)])), q.clone().add(v3([R(-0.15, 0.15), -L, R(-0.15, 0.15)]))];
      g.strip(M, v3([Math.cos(a), 0, Math.sin(a)]), (t) => 0.105 * (1 - 0.6 * t), (t) => mix(moss, high, t * 0.35), (t) => 0.05 + 0.3 * t, 0.3, r());
    }
    if (depth === (lite ? 2 : 3)) return;
    const kids = [r.chance(0.5) ? 4 : 3, 2, 2][depth], a0 = R(0, TAU);
    for (let k = 0; k < kids; k++) {
      const a = a0 + k / kids * TAU + R(-0.5, 0.5), out = [0.95, 0.8, 0.8][depth] * R(0.7, 1.25), q = depth === 0 ? P[P.length - 1 - (k === 3 ? 2 : k === 2 ? 1 : 0)] : P[P.length - 1 - (k ? 1 : 0)];
      const nd = d.clone().multiplyScalar(0.55).add(v3([Math.cos(a) * out, R(0.1, 0.65), Math.sin(a) * out])).normalize();
      grow(q, nd, len * [0.62, 0.66, 0.6][depth] * R(0.8, 1.2), rad * [0.58, 0.56, 0.5][depth], depth + 1);
    }
  };
  const start = v3([0, top * 0.34, 0]); grow(start, v3([R(-0.35, 0.35), 1, R(-0.35, 0.35)]).normalize(), R(2.6, 3.8), 0.40, 0);
  const roots = lite ? 5 : 7 + r.int(2), a0 = R(0, TAU);
  for (let k = 0; k < roots; k++) {
    const a = a0 + k / roots * TAU + R(-0.25, 0.25), D = R(1.2, 2.5), h = top * R(0.55, 1.15), c = Math.cos(a), s = Math.sin(a);
    const P = (lite ? [[0.1, h], [0.62, h * 0.8], [1.05, -0.7]] : [[0.1, h], [0.42, h * 0.93], [0.78, h * 0.55], [1.0, -0.1], [1.08, -1.1]]).map(([k2, y]) => v3([c * D * k2 + R(-0.05, 0.05), y, s * D * k2 + R(-0.05, 0.05)]));
    g.tube(P, (t) => 0.17 * (1 - 0.45 * t), lite ? 3 : 4, (t) => mix(mix(low, high, 0.45), low, t), () => 0, (t) => 0.85 - 0.25 * t);
  }
  return g.done();
}

/** Date palm with a ringed, leaning trunk, 11 green fronds and a skirt of dead ones. About 900 triangles. */
export function palm(seed) {
  const r = createRng('palm' + seed), g = new Grow(), R = r.range, H = R(7.2, 9.6), lean = R(0.8, 2.6), a0 = R(0, TAU), n = 11, bark = [0.27, 0.175, 0.10], dark = [0.105, 0.066, 0.040];
  const P = [...Array(n + 1)].map((_, i) => { const t = i / n, q = lean * Math.pow(t, 1.7); return v3([Math.cos(a0) * q + Math.sin(t * 5) * 0.08, -0.6 + (H + 0.6) * t, Math.sin(a0) * q]); });
  g.tube(P, (t) => (0.30 - 0.12 * t + 0.16 * Math.pow(1 - t, 6)) * (1 + 0.10 * (Math.round(t * n) & 1)), 7, (t) => (Math.round(t * n) & 1 ? bark : dark), (t) => 0.10 * t * t);
  const crown = P[n].clone(), green = [0.110, 0.205, 0.040], tipc = [0.300, 0.330, 0.085], dead = [0.330, 0.205, 0.095];
  const frond = (a, up, L, droop, c0, c1, segs, leaf, ph) => {
    const out = v3([Math.cos(a), 0, Math.sin(a)]), side = v3([-Math.sin(a), 0, Math.cos(a)]), Q = [];
    for (let i = 0; i <= segs; i++) { const t = i / segs; Q.push(crown.clone().addScaledVector(out, L * (t - 0.18 * t * t * droop)).add(v3([0, L * (up * t - droop * t * t), 0]))); }
    g.strip(Q, side, (t) => 0.045 * (1 - 0.7 * t), (t) => mix(c0, c1, t), (t) => 0.10 + 0.42 * t * t, leaf * 0.4, ph);
    const tan = new THREE.Vector3(), up3 = v3([0, 1, 0]), nn = new THREE.Vector3(), tip = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 1; i <= segs; i++) for (const sg of [-1, 1]) {
      const t = i / segs, q = Q[i]; tan.subVectors(Q[i], Q[i - 1]).normalize(); const l = L * 0.30 * Math.sin(Math.PI * (0.16 + 0.80 * t)) * R(0.85, 1.15), w = L / segs * 0.44;
      tip.copy(q).addScaledVector(side, sg * l * 0.86).addScaledVector(tan, l * 0.55).addScaledVector(up3, -l * (0.30 + 0.35 * droop) + R(-0.05, 0.05)); b.copy(q).addScaledVector(tan, -w);
      nn.crossVectors(tan, v3([tip.x - q.x, tip.y - q.y, tip.z - q.z])).normalize();
      const sw = 0.10 + 0.42 * t * t; g.tri(b, q.clone().addScaledVector(tan, w), tip.clone(), nn, [mix(c0, c1, t * 0.6), c1], [[sw, leaf, ph, 0.78], [sw + 0.10, leaf, ph + 0.1, 1]]);
    }
  };
  for (let k = 0; k < 11; k++) { const ring = k < 5 ? 0 : 1; frond(k * 2.39996 + R(-0.2, 0.2), ring ? R(0.25, 0.5) : R(0.85, 1.25), R(2.9, 3.7), ring ? R(0.75, 1.0) : R(0.9, 1.15), mix(green, tipc, R(0, 0.3)), mix(tipc, green, R(0, 0.5)), 10, 1, r()); }
  for (let k = 0; k < 6; k++) frond(k / 6 * TAU + R(-0.3, 0.3), -0.35, R(1.5, 2.1), R(0.7, 1.1), dead, mix(dead, dark, 0.3), 5, 0.35, r());
  return g.done();
}

/** Clump of reeds; `cat` of the stems carry a brown head. About 80 triangles. */
export function reeds(seed, { blades = 11, h = 1.9, cat = 4, base = [0.085, 0.120, 0.034], tip = [0.330, 0.330, 0.110], bend = 0.35 } = {}) {
  const r = createRng('reeds' + seed), g = new Grow(), R = r.range;
  for (let i = 0; i < blades; i++) {
    const a = R(0, TAU), d = 0.42 * Math.sqrt(r()), H = h * R(0.62, 1.1), b = bend * R(0.3, 1.4), c = Math.cos(a), s = Math.sin(a), sa = a + Math.PI / 2 + R(-0.5, 0.5), stem = i < cat, ph = r();
    const P = [0, 0.4, 0.75, 1].map((t) => v3([c * (d + b * t * t * H * (stem ? 0.35 : 1)), -0.25 + (H + 0.25) * t * (stem ? 1.1 : 1 - 0.16 * b * t), s * (d + b * t * t * H * (stem ? 0.35 : 1))]));
    g.strip(P, v3([Math.cos(sa), 0, Math.sin(sa)]), (t) => (stem ? 0.014 : 0.042 * (1 - 0.5 * t)), (t) => mix(base, tip, t), (t) => 0.30 * t * t, 0.8, ph, (t) => 0.45 + 0.55 * t);
    if (stem) { const q = P[2].clone().lerp(P[3], 0.55); g.tube([q, q.clone().add(v3([0, 0.14, 0])), q.clone().add(v3([0, 0.28, 0]))], (t) => (t === 0.5 ? 0.042 : 0.018), 4, () => [0.115, 0.050, 0.020], () => 0.24, () => 1, ph); }
  }
  return g.done();
}

let shared = null;
/** The one material for every plant: bark grain, wind, and sunlight that shines through leaves. */
export function floraMaterial() {
  if (shared) return shared;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }); m.name = 'flora';
  return (shared = patch(m, {
    key: 'wet-flora', object: true,
    vPars: 'attribute vec4 aFlora; varying vec4 vFlora;',
    vBegin: /* glsl */`vFlora = aFlora;
{ vec2 bdO = modelMatrix[3].xz;
#ifdef USE_INSTANCING
  bdO += instanceMatrix[3].xz;
#endif
  float ph = dot(bdO, vec2(0.37, 0.53)) + aFlora.z * 6.283, gust = 0.55 + 0.45 * sin(uTime * 0.7 + dot(bdO, vec2(0.05, 0.03)));
  transformed.xz += normalize(uWind + 0.001) * aFlora.x * (0.7 * gust + 0.42 * sin(uTime * 2.1 + ph) + 0.18 * sin(uTime * 5.3 + ph * 2.0));
  transformed.y += aFlora.x * 0.16 * sin(uTime * 2.6 + ph); }`,
    fPars: 'varying vec4 vFlora;',
    surface: /* glsl */`
vec4 bn = texture2D(tNoise, vec2((vOPos.x + vOPos.z) * 0.55, vOPos.y * 0.11)), bf = texture2D(tNoise, vec2((vOPos.x - vOPos.z) * 1.9, vOPos.y * 0.45));
float bark = 1.0 - vFlora.y; float ridge = abs(bf.g * 0.6 + bn.r * 0.4 - 0.5) * 5.0; sAlbedo *= mix(1.0, (0.30 + 0.70 * bn.g + 0.35 * bf.r) * (0.35 + 0.75 * min(ridge, 1.0)) * 1.35, bark);
sN = normalize(sN + vec3(bf.r - 0.5, (bn.a - 0.5) * 0.4, bf.b - 0.5) * 1.1 * bark); sAO = vFlora.w * mix(0.85, 0.55 + 0.6 * bf.r, bark);
float wet = 1.0 - smoothstep(0.0, 0.7, vWPos.y - uWaterY); sAlbedo *= 1.0 - 0.5 * wet; sRough = mix(sRough, mix(0.55, 0.3, wet), max(vFlora.y * 0.6, wet));`,
    light: /* glsl */`
#if NUM_DIR_LIGHTS > 0
{ float back = max(-dot(sN, uSunDir), 0.0), look = pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 4.0);
  reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb * vec3(1.15, 1.10, 0.55) * vFlora.y * (back * 0.50 + look * 0.45) * mix(gSun, 1.0, 0.35) * RECIPROCAL_PI * 2.0; }
#endif`,
  }));
}
