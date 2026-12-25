// The salt flat, drawn: the tanker "Last Tide" broken in two, the launch ramp cut from her plates, beached boats, channel
// buoys along both edges, a lighthouse stump, a giant anchor on its chain, dust devils. Layout and collisions: sim/zones/salt.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, KIND, MAT, paint, skin } from '../../cars/kit.js';
import { kitMaterial } from '../../cars/material.js';
import { LAYER } from '../../render/shared.js';
import { DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, fx, patch, toOverlay } from '../../render/dust.js';
import { tex } from '../../render/noise.js';
import { BUNTING, HULL, HOUSE, LIGHTHOUSE, STAYS, WRECKS, WRECK_SCALE, deckY, hullHalf } from '../../sim/zones/salt.js';

const lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => (x < a ? a : x > b ? b : x), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (i, j = 0) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };

// ================================================================ small builders, reused by dunes.js
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
/** Matrix from a position, YXZ rotation and scale (number or [x, y, z]). */
export function pose(x, y, z, yaw = 0, pitch = 0, roll = 0, scale = 1, out = new THREE.Matrix4()) {
  _s.set(...(Array.isArray(scale) ? scale : [scale, scale, scale])); return out.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ')), _s);
}
/** One InstancedMesh from a list of { m: Matrix4, c?: colour }. */
export function instanced(geometry, material, list, { cast = true, receive = true, clutter = false, name = '' } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, list.length)); mesh.count = list.length; mesh.name = name;
  list.forEach((o, i) => { mesh.setMatrixAt(i, o.m); if (o.c !== undefined) mesh.setColorAt(i, _c.set(o.c)); });
  mesh.castShadow = cast; mesh.receiveShadow = receive; if (clutter) mesh.layers.set(LAYER.NOREFLECT); mesh.computeBoundingSphere(); return mesh;
}
/** Several kit geometries, each moved to its place, as one mesh. */
export function merged(parts, material, { cast = true, name = '' } = {}) {
  const mesh = new THREE.Mesh(mergeGeometries(parts.map(({ g, m }) => { const q = g.clone(); if (m) q.applyMatrix4(m); return q; }), false), material);
  mesh.castShadow = cast; mesh.receiveShadow = true; mesh.name = name; mesh.matrixAutoUpdate = false; return mesh;
}
/** Collects quads with smooth or flat normals in the raw format Kit.add() takes. */
export class Sheet {
  constructor() { this.pos = []; this.nor = []; this.edge = []; this.mats = []; }
  quad(P, N, mat) {
    const [a, b, , d] = P, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = N[0];
    const f = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    for (const i of f >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { this.pos.push(...P[i]); this.nor.push(...N[i]); this.edge.push(0, 0, 9, 9); this.mats.push(mat); }
  }
  flat(a, b, c, d, mat, up) {                        // one normal for the whole quad, pointing towards `up`
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - b[0], d[1] - b[1], d[2] - b[2]]; let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = (Math.hypot(...n) || 1) * (n[0] * up[0] + n[1] * up[1] + n[2] * up[2] < 0 ? -1 : 1); n = n.map((x) => x / l); this.quad([a, b, c, d], [n, n, n, n], mat);
  }
}
const STROKES = { L: 'a0,1 0,0 .7,0', A: 'a0,0 .4,1 .8,0|.17,.36 .63,.36', S: 'a.75,1 0,1 0,.52 .75,.52 .75,0 0,0', T: 'a0,1 .8,1|.4,1 .4,0', I: 'a.1,0 .1,1', D: 'a0,0 0,1 .5,1 .75,.75 .75,.25 .5,0 0,0',
  E: 'a.7,1 0,1 0,0 .7,0|0,.52 .55,.52', N: 'a0,0 0,1 .75,0 .75,1', O: 'a0,0 0,1 .75,1 .75,0 0,0', M: 'a0,0 0,1 .45,.4 .9,1 .9,0', H: 'a0,0 0,1|.7,0 .7,1|0,.5 .7,.5', K: 'a0,0 0,1|.7,1 0,.45|.18,.58 .75,0', P: 'a0,0 0,1 .7,1 .7,.48 0,.48', G: 'a.75,1 0,1 0,0 .75,0 .75,.5 .4,.5' };
/** Welded block letters. `map(u, v)` puts a point of the text (metres from its left end, metres up) into space and returns [p, normal]. */
export function letters(sheet, text, height, bold, mat, map, skip = () => false) {
  let x = 0; const w = bold / 2;
  for (const ch of text) {
    if (ch === ' ') { x += height * 0.55; continue; }
    const paths = STROKES[ch].slice(1).split('|').map((l) => l.split(' ').map((q) => q.split(',').map(Number))); let wide = 0;
    for (const path of paths) for (let i = 0; i + 1 < path.length; i++) {
      const A = [x + path[i][0] * height, path[i][1] * height], B = [x + path[i + 1][0] * height, path[i + 1][1] * height], L = Math.hypot(B[0] - A[0], B[1] - A[1]), t = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = Math.max(1, Math.round(L / 1.6));
      wide = Math.max(wide, path[i][0], path[i + 1][0]);
      for (let k = 0; k < n; k++) {
        const a = -w + (L + 2 * w) * k / n, b = -w + (L + 2 * w) * (k + 1) / n, at = (d, s) => map(A[0] + t[0] * d - t[1] * s, A[1] + t[1] * d + t[0] * s); if (skip(A[0] + t[0] * a, A[1] + t[1] * a)) continue;
        const q = [at(a, -w), at(b, -w), at(b, w), at(a, w)]; sheet.quad(q.map((o) => o[0]), q.map((o) => o[1]), mat);
      }
    }
    x += wide * height + height * 0.26;
  }
  return x;
}

/**
 * Rusting ship plate for very large hulls: welded strakes, dished plates between the frames, rust that runs down from the seams,
 * crust on everything that faces up. Works in object space, so it leans with the wreck. Colours come from the kit's vertex colours.
 */
export function makeHullPlate({ crust = '#d9cdb8' } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8 }); m.name = 'hull plate';
  return patch(m, {
    key: 'hullplate', object: true, uniforms: { tMetal: { value: tex('metal') }, uCrust: { value: new THREE.Color(crust) } },
    vPars: 'attribute vec4 aSurf; varying vec4 vSf;', vBegin: 'vSf = aSurf;', fPars: 'uniform sampler2D tMetal; uniform vec3 uCrust; varying vec4 vSf;',
    surface: /* glsl */`
vec3 No = normalize(sN * vO2W), Wt = bdTriW(No), Po = vOPos;
vec2 q = Wt.y > 0.5 ? Po.zx : Wt.x > Wt.z ? Po.zy : Po.xy;
float side = 1.0 - Wt.y, big = step(0.75, vSf.z);                                 // wear above 0.75 marks shell plating, below it fittings
float row = floor(q.y / 2.7); vec2 c = vec2(q.x / 9.0 + row * 0.37, q.y / 2.7), id = floor(c), f = fract(c);
float tint = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5), px = max(length(fwidth(q)), 0.02);
vec2 e2 = min(f, 1.0 - f) * vec2(9.0, 2.7); float e = min(e2.x, e2.y);
float seam = (1.0 - smoothstep(0.03, 0.03 + max(0.05, px), e)) * big * (1.0 - smoothstep(0.25, 0.9, px));
vec4 n1 = bdTriRaw(tNoise, Po * 0.017, Wt), m1 = bdTriRaw(tMetal, Po * 0.075, Wt), m2 = bdTriRaw(tMetal, Po * 0.47, Wt);
float run = texture2D(tNoise, vec2(q.x * 0.115 + 0.2 * n1.g, q.y * 0.011)).g * side, run2 = texture2D(tNoise, vec2(q.x * 0.43, q.y * 0.030 + 0.4)).g * side;
float field = n1.r * 0.40 + m1.r * 0.34 + m2.r * 0.16 + m2.a * 0.10 + (run - 0.42) * 0.34 + (run2 - 0.45) * 0.16 + seam * 0.10 + (tint - 0.5) * 0.09 * big + (0.5 - vSf.w) * 0.22;
float th = 0.66 - 0.19 * vSf.z, rs = smoothstep(th, th + 0.05, field), halo = smoothstep(th - 0.10, th, field) * (1.0 - rs);
vec3 ox = mix(vec3(0.085, 0.030, 0.016), vec3(0.330, 0.118, 0.040), smoothstep(0.28, 0.72, m2.a * 0.45 + m1.a * 0.25 + n1.b * 0.05 + run * 0.35));
ox = mix(ox, vec3(0.42, 0.20, 0.085), smoothstep(0.60, 0.80, run2 * 0.5 + m2.r * 0.5) * 0.55);
vec3 pt = sAlbedo * (0.80 + 0.36 * tint * big) * (0.78 + 0.44 * m1.b);
pt = mix(pt, vec3(dot(pt, vec3(0.33))) * 1.25 + 0.03, 0.35 * smoothstep(0.35, 0.75, n1.g));                  // chalked by the sun
pt = mix(pt, ox * 1.15, halo * 0.75);
sAlbedo = mix(pt, ox, rs); sAlbedo *= 1.0 - 0.62 * seam; sAlbedo *= mix(0.34, 1.0, vSf.w);
sRough = mix(0.56 + 0.2 * m2.a, 0.93, rs); sMetal = vSf.y * (1.0 - rs) * 0.8;
// plates sag between the frames: long soft dents that only show when the light rakes across
float dish = big * (0.45 + 0.9 * m1.b) * (1.0 - smoothstep(0.5, 1.6, px)); vec2 dn = vec2(sin(q.x * 6.2832 / 3.0), 0.55 * sin(q.y * 6.2832 / 2.7)) * 0.085 * dish + (m1.rb - 0.5) * 0.10;
vec3 on = Wt.y > 0.5 ? vec3(dn.y, 0.0, dn.x) : Wt.x > Wt.z ? vec3(0.0, dn.y, dn.x) : vec3(dn.x, dn.y, 0.0);
sN = normalize(vO2W * (No + on));
float g = n1.r * 0.55 + m2.b * 0.20 + m1.a * 0.25, up = smoothstep(0.80, 1.02, sN.y + (g - 0.5) * 0.75);
sAlbedo = mix(sAlbedo, uCrust * (0.60 + 0.6 * g) * mix(0.45, 1.0, vSf.w), up * 0.62); sRough = mix(sRough, 0.94, up); sMetal *= 1.0 - up; sAO = mix(0.35, 1.0, vSf.w);`,
  });
}

/** Sheets of sand or salt streaming down the wind. Vertex attribute aFade: x = density, y = 1 for soft plumes off a crest, 0 for thin snakes on the ground. */
export function makeDrift(color) {
  const m = new THREE.ShaderMaterial({ name: 'drift', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uAmbient: fx.uAmbient, uSunPower: fx.uSunPower, uTint: { value: new THREE.Color(color) } },
    vertexShader: 'attribute vec2 aFade; varying vec2 vFade; varying float vViewZ; varying vec3 vWPos; void main() { vFade = aFade; vec4 w = modelMatrix * vec4(position, 1.0); vWPos = w.xyz; vec4 v = viewMatrix * w; vViewZ = -v.z; gl_Position = projectionMatrix * v; }',
    fragmentShader: /* glsl */`
#define BDQ 0
varying vec2 vFade; varying float vViewZ; varying vec3 vWPos; uniform vec3 uAmbient; uniform vec3 uTint; uniform float uSunPower;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  vec2 uW = normalize(uWind); float d = dot(vWPos.xz, uW), s = dot(vWPos.xz, vec2(-uW.y, uW.x)), t = uTime;
  float gust = texture2D(tNoise, vec2(d * 0.006 - t * 0.055, s * 0.011)).r, a = texture2D(tNoise, vec2(d * 0.028 - t * 0.36 + gust * 0.2, s * 0.115 + gust * 0.35)).r, b = texture2D(tNoise, vec2(d * 0.038 - t * 0.80, s * 0.34 + a * 0.12)).g;
  float snake = smoothstep(0.40, 0.86, a * 0.60 + b * 0.46), plume = smoothstep(0.26, 0.80, a * 0.75 + b * 0.18) * 0.7;
  float al = mix(snake, plume, vFade.y) * smoothstep(0.30, 0.62, gust) * vFade.x * bdSoft(vViewZ, 0.35) * smoothstep(3.0, 20.0, vViewZ);
  if (al < 0.004) discard;
  float into = pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 3.0);
  vec3 c = uTint * (uAmbient * 1.3 + uSunColor * uSunPower * (0.16 + 0.26 * into));
  gl_FragColor = vec4(min(bdFog(c, vWPos), vec3(48.0)), min(al, 0.9));
}` });
  m.onBeforeRender = (r, scene, c, g, object) => { object.renderOrder = 1; toOverlay(scene, object); }; return m;
}
/** Whirling dust column. One InstancedMesh, one instance per devil; instance scale = radius at mid height. */
export function makeDevil(color) {
  const m = new THREE.ShaderMaterial({
    name: 'devil', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uAmbient: fx.uAmbient, uSunPower: fx.uSunPower, uTint: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */`
uniform float uTime; varying vec2 vUv; varying vec3 vWPos, vN; varying float vViewZ, vLayer, vSeed;
void main() {
  vUv = uv; vLayer = position.y; float h = uv.y; vSeed = fract(instanceMatrix[3].x * 0.013 + float(gl_InstanceID) * 0.37);
  float r = mix(0.16, 1.0, pow(h, 0.62)) * (0.55 + 0.75 * h) * (0.42 + 0.29 * vLayer) + (0.10 + 0.42 * vLayer) * exp(-h * 26.0), t = uTime;
  vec3 p = vec3(position.x * r, h * 5.2, position.z * r);
  float bend = h * h; p.x += (sin(t * 0.9 + h * 3.2 + vSeed * 9.0) * 0.75 + sin(t * 2.3 + h * 6.0) * 0.16) * bend; p.z += (cos(t * 0.7 + h * 2.7 + vSeed * 5.0) * 0.75) * bend;
  vec4 w = instanceMatrix * vec4(p, 1.0); vWPos = w.xyz; vN = normalize(mat3(instanceMatrix) * vec3(position.x, -0.25, position.z)); vec4 mv = viewMatrix * w; vViewZ = -mv.z; gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */`
#define BDQ 0
varying vec2 vUv; varying vec3 vWPos, vN; varying float vViewZ, vLayer, vSeed; uniform vec3 uAmbient, uTint; uniform float uSunPower;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  float t = uTime, h = vUv.y, a = vUv.x; vec3 V = normalize(cameraPosition - vWPos), N = normalize(vN);
  float spin = t * (1.15 - 0.55 * h) * (0.8 + 0.25 * vLayer);
  float n1 = texture2D(tNoise, vec2(a * 1.0 + h * 0.9 - spin * 0.50 + vSeed, h * 0.55 - t * 0.16 + vLayer * 0.31)).r, n2 = texture2D(tNoise, vec2(a * 3.0 + h * 2.2 - spin * 1.25, h * 1.7 - t * 0.35 + vLayer * 0.17)).g;
  float body = smoothstep(0.34, 0.74, n1 * 0.62 + n2 * 0.46 + (0.16 - 0.16 * h)), facing = pow(abs(dot(N, V)), 0.85);
  float al = body * facing * smoothstep(0.0, 0.025, h) * (1.0 - smoothstep(0.52, 1.0, h + (n1 - 0.5) * 0.35)) * mix(0.62, 0.36, vLayer * 0.5) * bdSoft(vViewZ, 2.2) * smoothstep(1.0, 5.0, vViewZ);
  if (al < 0.004) discard;
  float lit = 0.5 + 0.5 * dot(faceforward(N, -V, N), uSunDir), through = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  vec3 c = uTint * (uAmbient * 1.5 + uSunColor * uSunPower * (0.07 + 0.17 * lit + 0.20 * through) * (0.55 + 0.6 * n2));
  gl_FragColor = vec4(min(bdFog(c, vWPos), vec3(48.0)), al);
}`,
  });
  m.onBeforeRender = (r, scene, c, g, object) => { object.renderOrder = 1; toOverlay(scene, object); };
  return m;
}
export function devilGeometry() {                    // three nested open tubes; position.y carries the layer number
  const pos = [], uv = [], idx = [], A = 22, R = 12;
  for (let l = 0; l < 3; l++) { const base = pos.length / 3;
    for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) { const a = i / A * Math.PI * 2; pos.push(Math.cos(a), l, Math.sin(a)); uv.push(i / A, j / R); }
    for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const a = base + j * (A + 1) + i; idx.push(a, a + 1, a + A + 1, a + 1, a + A + 2, a + A + 1); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}

// ================================================================ the tanker
const SHELL = { dark: paint('#27343a', .7, .9), dark2: paint('#2f3f45', .7, .95), red: paint('#7a2b1c', .8, .85), red2: paint('#8c3a24', .8, .95), boot: paint('#15181a', .7, .8), deck: paint('#5d7a6d', .8, .82), deck2: paint('#6b8474', .8, .9),
  inner: paint('#1a1210', .95, .95), frame: paint('#5a2c1a', .9, 1), house: paint('#cfc6ae', .7, .55), houseShade: paint('#b7ae97', .75, .6), white: paint('#d8d2c2', .7, .35), glass: paint('#0c1113', .2, 0), funnel: paint('#b8541c', .7, .55), pipe: paint('#8a8f86', .6, .6), pipe2: paint('#9a5f36', .7, .7), yellow: paint('#c99a2c', .7, .5), orange: paint('#d2601c', .6, .4), black: paint('#121314', .8, .4), bronze: { c: 0xb98a3e, r: .4, m: .7, w: .25 } };
const LEVELS = [1, 0.9, 0.79, 0.68, 0.57, 0.46, 0.43, 0.33, 0.24, 0.16, 0.09, 0.04, 0];   // heights of the plating rows as fractions of the depth
const GIRTH = [...LEVELS.map((h) => [1, h, 1]), [0.62, 0, 1], [0.2, 0, 1], [-0.2, 0, -1], [-0.62, 0, -1], ...[...LEVELS].reverse().map((h) => [-1, h, -1])];
function shellPoint(t, [k, h], inset = 0) { const y = h * deckY(t), w = Math.max(0.05, hullHalf(t, h * HULL.D) - inset); return [k * w, h === 0 ? inset : y - (h === 1 ? 0 : 0), t * HULL.L]; }

function hullShell(k, w) {
  const n = 46, M = GIRTH.length, torn = w.id === 'aft' ? 1 : -1, Z = [], P = [], Q = [], N = [];
  for (let i = 0; i <= n; i++) Z.push(lerp(w.t0, w.t1, i / n));
  const fromTear = (i) => (torn > 0 ? n - i : i);
  for (let i = 0; i <= n; i++) {
    P.push([]); Q.push([]);
    for (let j = 0; j < M; j++) {
      const p = shellPoint(Z[i], GIRTH[j]), d = fromTear(i), jag = d < 3 ? (hash(j, 7) * 7 - 3.2 + 1.5 * Math.sin(j * 1.7)) * (1 - d / 3) * torn : 0;
      p[2] += jag; if (d === 0) { p[0] += (hash(j, 3) - 0.35) * 2.6 * Math.sign(GIRTH[j][0]); p[1] += (hash(j, 5) - 0.5) * 1.6; }   // plate peeled out along the tear
      P[i].push(p); Q[i].push(shellPoint(Z[i], GIRTH[j], 0.4));
    }
  }
  for (let i = 0; i <= n; i++) { N.push([]); for (let j = 0; j < M; j++) {
    const a = P[Math.max(0, i - 1)][j], b = P[Math.min(n, i + 1)][j], c = P[i][Math.max(0, j - 1)], d = P[i][Math.min(M - 1, j + 1)], u = b.map((x, q) => x - a[q]), v = d.map((x, q) => x - c[q]);
    let q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...q) || 1, s = q[0] * P[i][j][0] + q[1] * (P[i][j][1] - 11) < 0 ? -1 : 1; N[i].push(q.map((x) => x * s / l)); } }
  // Plates cut out by the salvage crews: that is where the ramp came from
  const cut = (i, j) => { const t = (Z[i] + Z[i + 1]) / 2, h = GIRTH[j][1], sd = GIRTH[j][0];
    if (fromTear(i + (torn > 0 ? 1 : 0)) < 1 && hash(i, j) < 0.42) return true;
    if (w.id === 'fore' && sd > 0 && t > 0.665 && t < 0.775 && h <= 0.91 && h > 0.44 + 0.2 * step3(t * 40)) return true;
    if (w.id === 'aft' && sd > 0 && t > 0.40 && t < 0.47 && h <= 0.8 && h > 0.5) return true;
    return hash(i * 3 + 11, j) < 0.012 && h > 0.45 && h < 0.95; };
  const out = new Sheet(), inn = new Sheet();
  for (let i = 0; i < n; i++) for (let j = 0; j < M - 1; j++) {
    const h = (GIRTH[j][1] + GIRTH[j + 1][1]) / 2, r = hash(i >> 1, j), mat = h > 0.46 ? (r < 0.72 ? SHELL.dark : SHELL.dark2) : h > 0.43 ? SHELL.boot : r < 0.6 ? SHELL.red : SHELL.red2;
    if (!cut(i, j)) out.quad([P[i][j], P[i + 1][j], P[i + 1][j + 1], P[i][j + 1]], [N[i][j], N[i + 1][j], N[i + 1][j + 1], N[i][j + 1]], mat);
    const neg = (v) => v.map((x) => -x); inn.quad([Q[i][j], Q[i + 1][j], Q[i + 1][j + 1], Q[i][j + 1]], [neg(N[i][j]), neg(N[i + 1][j]), neg(N[i + 1][j + 1]), neg(N[i][j + 1])], SHELL.inner);
  }
  // Main deck, eight strakes wide with a little camber
  const D = 8, dp = (i, c) => { const t = Z[i], hw = hullHalf(t, HULL.D), u = c / D * 2 - 1, d = fromTear(i), jag = d < 2 ? (hash(c, 31) * 6 - 3.4) * (1 - d / 2) * torn : 0; return [u * hw, deckY(t) + 0.35 * (1 - u * u) + (d === 0 ? (hash(c, 9) - 0.6) * 1.8 : 0), t * HULL.L + jag]; };
  for (let i = 0; i < n; i++) for (let c = 0; c < D; c++) {
    if (fromTear(i + (torn > 0 ? 1 : 0)) < 1 && hash(c, 77 + i) < 0.45) continue;
    const q = [dp(i, c), dp(i + 1, c), dp(i + 1, c + 1), dp(i, c + 1)], up = [0, 1, 0]; out.quad(q, [up, up, up, up], hash(i >> 1, c) < 0.6 ? SHELL.deck : SHELL.deck2);
    inn.quad(q.map((p) => [p[0], p[1] - 0.3, p[2]]), [up, up, up, up].map((v) => [0, -1, 0]), SHELL.inner);
  }
  k.add(out, SHELL.dark); k.add(inn, SHELL.inner);
  // Web frames: the ribs that show inside the tear and behind the missing plates
  const frame = (t, deep, z0 = 0) => { const s = new Sheet(), th = 0.16;
    for (let j = 0; j < M; j++) { const g0 = GIRTH[j], g1 = j < M - 1 ? GIRTH[j + 1] : [1, 1, 1], a = shellPoint(t, g0, 0.06), b = j < M - 1 ? shellPoint(t, g1, 0.06) : shellPoint(t, GIRTH[0], 0.06), c = shellPoint(t, g1, deep), d = shellPoint(t, g0, deep);
      if (g0[1] === 1 && j) { d[1] -= deep; } if (g1[1] === 1 && j < M - 1) c[1] -= 0; for (const p of [a, b, c, d]) p[2] += z0;
      const f = (p, q) => [p[0], p[1], p[2] + q]; if (j === M - 1) { c[1] -= deep; d[1] = c[1]; }
      s.flat(f(a, th), f(b, th), f(c, th), f(d, th), SHELL.frame, [0, 0, 1]); s.flat(f(a, -th), f(b, -th), f(c, -th), f(d, -th), SHELL.frame, [0, 0, -1]); s.flat(f(d, th), f(c, th), f(c, -th), f(d, -th), SHELL.frame, [-(d[0] + c[0]), 11 - (d[1] + c[1]) / 2, 0]); }
    k.add(s, SHELL.frame); };
  const end = torn > 0 ? w.t1 : w.t0;
  for (let i = 0; i < 6; i++) frame(end - torn * (0.004 + i * 0.022), 2.1, torn * (i ? 0 : 1.2));
  if (w.id === 'fore') for (let i = 0; i < 5; i++) frame(0.672 + i * 0.023, 1.9);
  // Bulkheads close the tanks, so nobody looks right through her
  const wall = (t, nz) => { const s = new Sheet(); for (let i = 0; i < LEVELS.length - 1; i++) { const a = shellPoint(t, [1, LEVELS[i]], 0.1), b = shellPoint(t, [1, LEVELS[i + 1]], 0.1); s.flat([a[0], a[1], a[2]], [b[0], b[1], b[2]], [-b[0], b[1], b[2]], [-a[0], a[1], a[2]], i % 3 ? SHELL.inner : SHELL.frame, [0, 0, nz]); } k.add(s, SHELL.inner); };
  wall(end - torn * 0.125, torn); if (w.id === 'fore') { wall(0.655, 1); wall(0.79, -1); }
  if (w.id === 'aft') { const s = new Sheet(); for (let i = 0; i < LEVELS.length - 1; i++) { const a = shellPoint(0, [1, LEVELS[i]]), b = shellPoint(0, [1, LEVELS[i + 1]]); s.flat(a, b, [-b[0], b[1], b[2]], [-a[0], a[1], a[2]], LEVELS[i] > 0.5 ? SHELL.dark : SHELL.red, [0, 0, -1]); } k.add(s, SHELL.dark); }
}
const step3 = (x) => (Math.sin(x * 12.9) * 0.5 + 0.5);

const fenceLine = (k, pts, h, rnd) => { for (let i = 0; i + 1 < pts.length; i++) { if (rnd() < 0.22) continue; const a = pts[i], b = pts[i + 1]; k.bar(a, [a[0], a[1] + h, a[2]], .07, SHELL.white, false, 3, false); for (const y of [h, h * .55]) k.bar([a[0], a[1] + y, a[2]], [b[0], b[1] + y - (rnd() < .12 ? h * .5 : 0), b[2]], .055, SHELL.white, false, 3, false); } };
const box = (k, x0, x1, y0, y1, z0, z1, mat) => k.chunk([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]), mat);

function aftFittings(k, rnd) {
  const D = HULL.D;
  // Accommodation block: storeys with overhanging decks and rows of windows
  HOUSE.forEach(([x0, x1, y0, y1, z0, z1], n) => {
    k.box(x1 - x0, y1 - y0, z1 - z0, SHELL.house, [(x0 + x1) / 2, D + (y0 + y1) / 2, (z0 + z1) / 2], undefined, false, .12);
    const floors = n === 3 ? 1 : Math.round((y1 - y0) / 3.1);
    for (let f = 0; f < floors; f++) {
      const y = D + y0 + 3.1 * f + 1.7;
      if (n < 3) { k.box(x1 - x0 + 2.2, .22, z1 - z0 + 2.6, SHELL.houseShade, [(x0 + x1) / 2, D + y0 + 3.1 * (f + 1) - .1, (z0 + z1) / 2], undefined, false, .05);
        const X = (x1 - x0) / 2 + 1, Z0 = z0 - 1.2, Z1 = z1 + 1.2, Y = D + y0 + 3.1 * (f + 1), line = []; for (let q = 0; q <= 8; q++) line.push([-X + 2 * X * q / 8, Y, Z0]); fenceLine(k, line, 1.1, rnd); const l2 = []; for (let q = 0; q <= 5; q++) l2.push([X, Y, Z0 + (Z1 - Z0) * q / 5]); fenceLine(k, l2, 1.1, rnd); }
      const lit = SHELL.glass, wx = n === 3 ? 2.0 : 1.05, hy = n === 3 ? .75 : .55;
      for (let x = x0 + 1.4; x < x1 - .8; x += n === 3 ? 2.3 : 2.35) for (const [z, s] of [[z0, -1], [z1, 1]]) { if (rnd() < .06) continue; box(k, x - wx / 2, x + wx / 2, y - hy, y + hy, s < 0 ? z - .09 : z - .02, s < 0 ? z + .02 : z + .09, lit); }
      for (let z = z0 + 1.6; z < z1 - 1; z += 2.4) for (const [x, s] of [[x0, -1], [x1, 1]]) { if (rnd() < .06) continue; box(k, s < 0 ? x - .09 : x - .02, s < 0 ? x + .02 : x + .09, y - hy, y + hy, z - .55, z + .55, lit); }
    }
    for (const x of [-5.5, 6.2]) if (n < 3) box(k, x - .5, x + .5, D + y0 + .1, D + y0 + 2.2, z0 - .1, z0 + .02, SHELL.boot);
  });
  for (const [x, y, z] of [[9.5, 0, 8.4], [-9.5, 6.2, 9.4]]) k.ladder([x, D + y, z - 1.6], [x, D + y + 6.4, z + .5], SHELL.white, { w: 1, step: .55, rad: .06 });
  // "NO SMOKING", a metre and a half high, on the wall the drivers see first
  { const s = new Sheet(), z = HOUSE[1][4] - .14; letters(s, 'NO SMOKING', 1.9, .34, SHELL.red2, (u, v) => [[-9.8 + u, D + 9.35 + v, z], [0, 0, -1]]); k.add(s, SHELL.red2); }
  // Somebody painted a plea on the wheelhouse roof after she went over
  { const s = new Sheet(), y = D + HOUSE[3][3] + .06; letters(s, 'HELP', 2.2, .42, SHELL.orange, (u, v) => [[7.5 - v * 3.1, y, HOUSE[3][5] - .7 - u], [0, 1, 0]]); k.add(s, SHELL.orange); }
  // Funnel, mast, lifeboats
  k.taper([6.4, 7.6, 0, 0], [5.0, 5.4, 0, -.7], 11.5, SHELL.funnel, [0, D + 17.6, 13.2], undefined, false, .5); k.taper([5.15, 5.6, 0, 0], [4.9, 5.3, 0, 0], 2.2, SHELL.black, [0, D + 23.6, 12.5], undefined, false, .4); k.box(5.8, 1.5, 6.6, SHELL.white, [0, D + 19.2, 13.0], undefined, false, .3);
  for (const x of [-1.3, 0, 1.3]) k.mouth([x, D + 26, 12.4], [0, 1, 0], .5, SHELL.pipe, false, { len: 1.6, seg: 8 });
  k.truss([0, D + 18.6, 23], [0, D + 28.5, 23], 1.1, SHELL.white, { chord: .09, lace: .05, bay: 1.6 }); k.box(5.6, .35, .5, SHELL.white, [0, D + 28.7, 23], [0, .5, 0]); k.box(3.4, .25, .35, SHELL.white, [0, D + 26, 23.5], [0, -.6, 0]); k.ball(.9, SHELL.white, [3, D + 19.6, 24.5], undefined, false, 9);
  const boat = (x, y, z, rx) => { k.tank(1.35, 7.4, SHELL.orange, [x, y, z], [Math.PI / 2, 0, rx], 10, false, .9); box(k, x - .7, x + .7, y + 1, y + 1.9, z - .9, z + .9, SHELL.orange); for (const d of [-2.6, 2.6]) { k.bar([x * .82, y - 2, z + d], [x * .82, y + 2.6, z + d], .16, SHELL.white, false, 4); k.bar([x * .82, y + 2.6, z + d], [x, y + 2.6, z + d], .16, SHELL.white, false, 4); } };
  boat(16.6, D + 8.4, 19, 0);
  // Stern gear: rudder, shaft and a five-bladed screw
  k.taper([.9, 6.4, 0, 0], [1.3, 5.2, 0, .5], 11.5, SHELL.red2, [0, 7.4, -3.6], undefined, false, .25); k.cyl(.55, .55, 5, 9, SHELL.frame, [0, 14.6, -3.2]);
  k.lathe([[1.5, -2.6], [1.45, 0], [1.1, 1.4], [0, 2.2]], 12, SHELL.bronze, [0, 4.6, 1.4], [-Math.PI / 2, 0, 0]);
  propeller(k, [0, 4.6, 0], 4.3, SHELL.bronze);
  // Tank deck: pipe rack, manifold, hose cranes, hatches, vents
  tankDeck(k, 36, 109, rnd, 1); const zc = 84;
  for (let i = 0; i < 4; i++) { const z = zc - 3.6 + i * 2.4; k.pipe([[-14.5, D + 1.2, z], [-14, D + 2.1, z], [0, D + 2.3, z], [14, D + 2.1, z], [14.5, D + 1.2, z]], .38, i & 1 ? SHELL.pipe2 : SHELL.pipe, false, 10, 7); for (const x of [-12.4, 12.4, -5, 5]) k.cyl(.62, .62, .22, 9, SHELL.frame, [x, D + 2.15, z], [0, 0, Math.PI / 2]); k.ring(.7, .08, SHELL.red2, [9, D + 3.4, z], undefined, false, 10, 4); k.bar([9, D + 2.2, z], [9, D + 3.4, z], .1, SHELL.red2, false, 4); }
  for (const [x, a, b] of [[-3.2, 15, 3], [3.6, 6, -17]]) { k.cyl(1.0, .8, 9.5, 10, SHELL.yellow, [x, D + 4.75, zc + 8]); k.box(1.9, 1.9, 2.4, SHELL.yellow, [x, D + 10.2, zc + 8], undefined, false, .12); k.truss([x, D + 10.4, zc + 8], [x + a, D + 9.6 + (a > 10 ? -1 : 7), zc + 8 + b], 1.0, SHELL.yellow, { chord: .1, lace: .06, bay: 1.7 }); }
}
function propeller(k, c, R, mat) {
  for (let b = 0; b < 5; b++) { const a = b / 5 * Math.PI * 2 + .3, s = new Sheet(), n = 7, w = (u) => R * .42 * Math.pow(Math.sin(Math.PI * clamp(.10 + u * .84, 0, 1)), .8), row = [];
    for (let i = 0; i <= n; i++) { const u = i / n, r = R * (.16 + .84 * u), tw = lerp(1.05, .42, u), hw = w(u); row.push([-1, 0, 1].map((e) => { const q = e * hw + R * .10 * u * u, x = q * Math.cos(tw), z = -q * Math.sin(tw) + (e ? 0 : -.05 * R * (1 - u)), an = x / r; return [c[0] + Math.sin(a + an) * r, c[1] + Math.cos(a + an) * r, c[2] + z]; })); }
    for (let i = 0; i < n; i++) for (let e = 0; e < 2; e++) { const q = [row[i][e], row[i + 1][e], row[i + 1][e + 1], row[i][e + 1]]; s.flat(...q, mat, [0, 0, -1]); s.flat(...q.map((p) => [p[0], p[1], p[2] + .10]), mat, [0, 0, 1]); }
    k.add(s, mat); }
}
function tankDeck(k, z0, z1, rnd, dir) {
  const y = (z) => deckY(z / HULL.L) + .3;
  for (let p = 0; p < 6; p++) { const x = -3.2 + p * 1.28, r = [.34, .22, .34, .26, .34, .2][p], brk = dir > 0 ? z1 - rnd() * 9 : z0 + rnd() * 9, a = dir > 0 ? z0 : brk, b = dir > 0 ? brk : z1, bent = [x + (rnd() - .5) * 3, y(b) + 2.6 + rnd() * 2.4 * (p & 1 ? 1 : -.6), dir > 0 ? b + 3 : a - 3], pts = [];
    for (let i = 0; i <= 5; i++) { const z = lerp(a, b, i / 5); pts.push([x + (rnd() - .5) * .16, y(z) + 1.45 + (rnd() - .5) * .12, z]); } if (dir > 0) pts.push(bent); else pts.unshift(bent); k.pipe(pts, r, p % 3 === 1 ? SHELL.pipe2 : SHELL.pipe, false, 12, 6); }
  for (let z = z0 + 3; z < z1 - 1; z += 8.2) { k.box(8.6, .22, .34, SHELL.frame, [0, y(z) + 1.0, z], undefined, false, .03); for (const x of [-3.9, 0, 3.9]) k.box(.26, 1.1, .26, SHELL.frame, [x, y(z) + .45, z], undefined, false, .03); }
  for (let z = z0 + 6, i = 0; z < z1 - 4; z += 12.2, i++) for (const s of [-1, 1]) { const hw = hullHalf(z / HULL.L, HULL.D), x = s * Math.min(9.4, hw - 3.4); if (hw < 6) continue;
    k.lathe([[1.15, 0], [1.15, .75], [1.35, .78], [1.35, .98], [0, 1.12]], 10, SHELL.pipe2, [x, y(z), z]); k.ring(.42, .05, SHELL.yellow, [x, y(z) + 1.3, z], undefined, false, 8, 3); k.pipe([[x + s * 2.2, y(z), z + 3], [x + s * 2.2, y(z) + 2.6, z + 3], [x + s * 2.2, y(z) + 3, z + 3.35], [x + s * 2.2, y(z) + 2.6, z + 3.7]], .16, SHELL.white, false, 6, 5); }
  for (const s of [-1, 1]) { const L = []; for (let z = z0 - 2; z <= z1; z += 3.4) { const hw = hullHalf(z / HULL.L, HULL.D); L.push([s * (hw - .25), y(z) - .3, z]); } fenceLine(k, L, 1.25, rnd); }
}
function foreFittings(k, rnd) {
  tankDeck(k, 114, 156, rnd, -1); const L = HULL.L;
  // Forecastle: solid bulwark, windlasses, foremast, anchor in its pipe
  const s = new Sheet(); for (let i = 0; i < 18; i++) for (const sd of [-1, 1]) { const a = lerp(.845, .998, i / 18), b = lerp(.845, .998, (i + 1) / 18), p = (t, h, o = 0) => [sd * (hullHalf(t, HULL.D) - o), deckY(t) + h * smooth(.84, .90, t), t * L]; s.flat(p(a, 0), p(b, 0), p(b, 1.9), p(a, 1.9), SHELL.dark, [sd, 0, .2]); s.flat(p(a, 0, .3), p(b, 0, .3), p(b, 1.9, .3), p(a, 1.9, .3), SHELL.houseShade, [-sd, 0, -.2]); s.flat(p(a, 1.9), p(b, 1.9), p(b, 1.9, .3), p(a, 1.9, .3), SHELL.white, [0, 1, 0]); } k.add(s, SHELL.dark);
  const fy = deckY(.93); for (const x of [-3.2, 3.2]) { k.cyl(1.15, 1.15, 2.2, 12, SHELL.frame, [x, fy + 1.7, 183], [0, 0, Math.PI / 2]); k.cyl(1.6, 1.6, .3, 12, SHELL.yellow, [x + 1.3, fy + 1.7, 183], [0, 0, Math.PI / 2]); k.box(3.4, 1.2, 1.9, SHELL.pipe, [x, fy + .5, 183], undefined, false, .08); for (const z of [176, 189]) k.lathe([[.5, 0], [.42, .3], [.42, 1], [.62, 1.1], [.62, 1.3], [0, 1.4]], 8, SHELL.black, [x * 1.3, deckY(z / L), z]); }
  k.cyl(.75, .42, 15, 9, SHELL.house, [0, fy + 7, 172]); k.box(5, .4, .5, SHELL.house, [0, fy + 11, 172]); k.box(1.8, .2, 1.8, SHELL.house, [0, fy + 9, 172]); k.lathe([[.4, 0], [.5, .7], [0, .9]], 8, SHELL.orange, [0, fy + 14.6, 172]);
  for (const sd of [-1, 1]) { const t = .935, y = 15.4, x = sd * (hullHalf(t, y) + .1); k.ring(1.25, .32, SHELL.frame, [x, y, t * L], [0, 0, Math.PI / 2 - sd * .25], false, 12, 5); }
  { const t = .935, x = hullHalf(t, 13) + 1, z = t * L; k.bar([x, 15.6, z], [x, 10.2, z], .34, SHELL.black, false, 6); k.pipe([[x, 12.2, z - 2.4], [x, 10.6, z - 1.7], [x, 9.8, z], [x, 10.6, z + 1.7], [x, 12.2, z + 2.4]], .38, SHELL.black, false, 8, 6, { rad2: .2 }); }
  // Her name on the port bow, and the draught marks
  { const q = new Sheet(), z0 = 182; letters(q, 'LAST TIDE', 3.1, .55, SHELL.white, (u, v) => { const z = z0 - u, t = z / L, y = 16.1 + v, e = .01, x = hullHalf(t, y), nz = -(hullHalf(t + e, y) - hullHalf(t - e, y)) / (2 * e * L), ny = -(hullHalf(t, y + .5) - hullHalf(t, y - .5)), l = Math.hypot(1, nz, ny); return [[x + .1 / l, y + ny * .1, z + nz * .1 / l], [1 / l, ny / l, nz / l]]; });
    for (let i = 0; i < 17; i++) { const y = 2.5 + i * .75, t = .968 - (i & 1) * .002, x = hullHalf(t, y), z = t * L, w = i % 4 ? .5 : .95; q.flat([x + .12, y, z], [x + .12, y + .3, z], [hullHalf(t - w / L, y + .3) + .12, y + .3, z - w], [hullHalf(t - w / L, y) + .12, y, z - w], SHELL.white, [1, 0, 0]); }
    k.add(q, SHELL.white); }
}
function wreckMesh(w, prop, material, rnd) {
  const k = new Kit(); hullShell(k, w); (w.id === 'aft' ? aftFittings : foreFittings)(k, rnd);
  const g = k.build({ cell: 0.95, reach: 9, ground: null }); g.translate(-w.o[0], -w.o[1], -w.o[2]);
  const mesh = new THREE.Mesh(g, material); mesh.name = 'tanker ' + w.id; mesh.castShadow = mesh.receiveShadow = true; mesh.position.set(prop.x, prop.y, prop.z); mesh.rotation.set(w.pitch, w.yaw, w.roll, 'YXZ'); mesh.scale.setScalar(WRECK_SCALE); return mesh;
}

// ================================================================ the ramp
const PLATE = [paint('#2c3b41', .55, .75), paint('#33454c', .6, .8), paint('#7c2d1d', .6, .8), paint('#46565a', .5, .7), MAT.rust, { c: 0x8f8d88, r: .5, m: .9, w: .75 }], GIRDER = paint('#c4481a', .6, .7), HAZARD = paint('#e2a51f', .55, .5), DARK = paint('#16181a', .6, .6), BONE = paint('#d9cfb6', .6, .5);
function rampKit(r) {
  const k = new Kit(), up = (a) => (a < r.blend ? r.m * a * a / (2 * r.blend) : r.m * (a - r.blend / 2)), W = r.hw, L = r.len, n = 9;
  // Deck: ship plates laid in courses, no two alike
  for (let i = 0; i < n; i++) { const a = L * i / n, b = L * (i + 1) / n, off = i & 1 ? .5 : 0; for (let c = -1; c < 5; c++) { const x0 = Math.max(-W, -W + (c + off) * 3.5), x1 = Math.min(W, -W + (c + 1 + off) * 3.5); if (x1 - x0 < .2) continue; const d = .012 + hash(i, c + 9) * .022, y = (x, z) => up(z) - d, t = .16, g = .025;
    k.hex([[x0 + g, y(0, a) - t, a + g], [x1 - g, y(0, a) - t, a + g], [x0 + g, y(0, a), a + g], [x1 - g, y(0, a), a + g], [x0 + g, y(0, b) - t, b - g], [x1 - g, y(0, b) - t, b - g], [x0 + g, y(0, b), b - g], [x1 - g, y(0, b), b - g]], PLATE[Math.floor(hash(i * 7, c + 3) * PLATE.length)], false, .02); } }
  // Painted arrows, three deep, welded on as thin plate
  for (let q = 0; q < 3; q++) for (const s of [-1, 1]) for (let e = 0; e < 5; e++) { const z = 6.4 + q * 4.0, X0 = s * e * 1.15, X1 = s * (e + 1) * 1.15, z0 = z + 1.9 - e * .62, z1 = z0 - .62, T = 1.35, P = (x, zz, h) => [x, up(clamp(zz, 0, L)) + h, zz]; const c = [P(X0, z0, -.1), P(X1, z1, -.1), P(X0, z0, .012), P(X1, z1, .012), P(X0, z0 + T, -.1), P(X1, z1 + T, -.1), P(X0, z0 + T, .012), P(X1, z1 + T, .012)]; if (Math.max(z0, z1) + T > L - .3) continue; k.hex(s > 0 ? c : [c[1], c[0], c[3], c[2], c[5], c[4], c[7], c[6]], q === 1 ? BONE : HAZARD, false, .008); }
  // Edge girders, trestles and ship plate down both flanks
  for (const s of [-1, 1]) {
    const x = s * (W + .26); let last = null;
    for (let i = 0; i <= 12; i++) { const z = L * i / 12, y = up(z); if (last) { const [z0, y0] = last; k.hex([[x - .2, y0 - .62, z0], [x + .2, y0 - .62, z0], [x - .2, y0 + .17, z0], [x + .2, y0 + .17, z0], [x - .2, y - .62, z], [x + .2, y - .62, z], [x - .2, y + .17, z], [x + .2, y + .17, z]], i & 1 ? HAZARD : DARK, false, .03); }
      last = [z, y]; if (i > 3 && i % 2 === 0) { k.box(.34, y, .34, GIRDER, [x, y / 2 - .3, z], undefined, false, .03); k.box(.9, .22, .9, MAT.iron, [x, .1, z], undefined, false, .03); if (i < 12) { const z2 = L * (i + 2) / 12, y2 = up(z2); k.bar([x, .3, z], [x, y2 - .7, z2], .11, GIRDER, false, 5); k.bar([x, y - .7, z], [x, .3, z2], .08, MAT.iron, false, 5); } } }
    for (const [z0, z1, y0, y1, c] of [[9.2, 12.4, .25, 1.55, 2], [12.0, 15.6, .9, 2.7, 0], [15.4, 18.7, .3, 3.9, 3]]) k.hex([[x + s * .22, y0, z0], [x + s * .32, y0, z0], [x + s * .22, Math.min(y1, up(z0) - .2), z0], [x + s * .32, Math.min(y1, up(z0) - .2), z0], [x + s * .22, y0 - .1, z1], [x + s * .32, y0 - .1, z1], [x + s * .22, y1, z1], [x + s * .32, y1, z1]], PLATE[c], false, .02);
  }
  // Under the lip: cross trusses and a slab of hull with her waterline still on it
  for (const z of [L - .5, L - 5, L - 9.5]) { const y = up(z) - .5; k.truss([-W, y - .35, z], [W, y - .35, z], .7, GIRDER, { chord: .07, lace: .04, bay: 1.4 }); }
  for (let c = 0; c < 5; c++) { const x = -W + 1.4 + c * 2.8, h = r.rise - .7 - hash(c, 4) * .7; k.box(2.72, h * .5, .12, PLATE[c % 2], [x, h * .75, L - .12], [.05, 0, 0], false, .02); k.box(2.72, h * .5, .12, PLATE[2], [x, h * .25, L - .02], [.02, 0, 0], false, .02); }
  k.bar([-W - .5, r.rise - .14, L + .02], [W + .5, r.rise - .14, L + .02], .13, HAZARD, false, 8);
  for (let i = 0; i < 9; i++) { const x = -W + .7 + i * (2 * W - 1.4) / 8; k.lathe([[.13, 0], [.15, .05], [.10, .15], [0, .19]], 8, { ...MAT.lamp, c: 0xff7a1a }, [x, r.rise - .16, L + .1], [Math.PI / 2, 0, 0]); }
  k.rivets([-W + .3, up(L - .35) + .004, L - .35], [W - .3, up(L - .35) + .004, L - .35], 34, 'y', MAT.steel, .045);
  return k.build({ cell: .28, reach: 3.4 });
}
export const GATE_H = 17.4;
function gateKit(side) {                              // one tower, standing at the origin; +z is the driving direction
  const k = new Kit(), H = GATE_H, s = side;
  k.box(3.0, .5, 3.4, MAT.iron, [0, .2, 0], undefined, false, .06); k.box(2.3, 1.5, 2.5, PLATE[0], [0, 1.1, 0], undefined, false, .06); k.bolts([[-1.2, .46, -1.4], [1.2, .46, -1.4], [-1.2, .46, 1.4], [1.2, .46, 1.4]], 'y', MAT.steel, .13);
  for (let i = 0; i < 4; i++) k.box(2.34, .3, .05, i & 1 ? DARK : HAZARD, [0, .55 + i * .36, -1.28], [0, 0, 0], false, .01);
  k.truss([0, 1.8, 0], [0, H, 0], 1.55, GIRDER, { chord: .13, lace: .065, bay: 1.75, seg: 5 }); k.ladder([.2, 1.8, 1.0], [.2, H, 1.0], MAT.iron, { rad: .035, w: .5, step: .5 });
  k.box(2.7, .22, 2.7, MAT.iron, [0, H + .1, 0], undefined, false, .03); k.rail([[-1.3, H + .2, -1.3], [1.3, H + .2, -1.3], [1.3, H + .2, 1.3], [-1.3, H + .2, 1.3], [-1.3, H + .2, -1.3]], MAT.iron, { h: .9, rad: .04 });
  k.lathe([[.5, 0], [.62, .15], [1.05, .85], [1.12, .95], [1.0, 1.0], [.85, .8], [0, .7]], 14, DARK, [0, H + .2, 0]);                                  // the big fire bowl
  for (const z of STAYS) { k.bar([s * .7, H - 1, Math.sign(z) * .7], [s * 1.6, .3, z], .05, MAT.iron, false, 4); k.box(1.1, .7, 1.1, PLATE[4], [s * 1.6, .15, z], [0, .4, 0], false, .08); }   // stays run along the road and leave both side lanes free
  k.plate([[-1.6, 0], [1.6, 0], [1.9, 1.2], [0, 4.6], [-1.9, 1.2]], .14, PLATE[2], [0, 4.2, -1.02], false, .02, [0, Math.PI / 2, 0]);                    // a blade of bow plate, arrow up
  k.plate([[-1.0, 0], [0, 1.5], [1.0, 0], [1.0, .75], [0, 2.3], [-1.0, .75]], .08, HAZARD, [0, 5.2, -1.14], false, .01, [0, Math.PI / 2, 0]);
  k.bar([s * .8, 12.9, -.8], [s * 3.1, 12.9, -.8], .07, MAT.iron, false, 5); k.bar([s * .8, 14.6, -.8], [s * 2.9, 13.0, -.8], .04, MAT.iron, false, 4);   // banner arm
  for (let i = 0; i < 5; i++) k.box(1.7, .4, .06, i & 1 ? BONE : GIRDER, [0, 8.9 + i * .5, -.92], undefined, false, .01);
  return k.build({ cell: .22, reach: 2.6 });
}
function crossKit(half) {                             // the beam between the towers, with the wheel house of the screw
  const k = new Kit(), y = GATE_H - 1.2;
  k.truss([-half, y, 0], [half, y, 0], 1.5, GIRDER, { chord: .12, lace: .06, bay: 1.7, seg: 5 }); k.truss([-half, y + .7, 0], [0, y + 3.4, 0], .6, GIRDER, { chord: .07, lace: .04, bay: 1.2 }); k.truss([half, y + .7, 0], [0, y + 3.4, 0], .6, GIRDER, { chord: .07, lace: .04, bay: 1.2 });
  k.ring(4.55, .2, DARK, [0, y + 2.6, -.95], [Math.PI / 2, 0, 0], false, 40, 6); k.cyl(.42, .42, 2.1, 10, MAT.iron, [0, y + 2.6, -.4], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; k.spike(.18, 1.25, i % 3 ? MAT.iron : HAZARD, [Math.sin(a) * 4.65, y + 2.6 + Math.cos(a) * 4.65, -.95], [0, 0, -a]); }
  for (const s of [-1, 1]) { k.plate([[0, 0], [2.9, 0], [2.5, 1.5], [.4, 1.5]], .1, PLATE[0], [s * 5.7, y - .7, -.86], false, .02, [0, s * Math.PI / 2, 0]); k.chain([s * 1.2, y - .75, 0], [s * 7.6, y - .75, 0], 1.5, MAT.iron, false, .3); }
  for (let i = 0; i < 8; i++) { const x = -5.6 + i * 1.6; k.lathe([[.17, 0], [.2, .06], [.13, .2], [0, .25]], 8, { ...MAT.lamp, c: 0xffb060 }, [x, y - .6, -.8], [-Math.PI / 2 + .5, 0, 0]); }
  return k.build({ cell: .3, reach: 3 });
}
function derrickKit(s) {                              // a cargo mast set up in the salt, boom still slung
  const k = new Kit(), P = paint('#a9a08a', .7, .9), H = BUNTING.h; k.box(2.2, .6, 2.2, PLATE[3], [0, .3, 0], [0, .3, 0], false, .06); k.cyl(.36, .24, H, 10, P, [0, H / 2 + .3, 0]); for (const y of [4, 8.5, 12.6]) k.cyl(.42, .42, .3, 10, GIRDER, [0, y, 0]);
  k.box(.3, .3, 3.4, P, [0, H - .9, 0], undefined, false, .04); k.bar([-s * .3, 1.6, .2], [-s * 3.6, 9.6, 3.2], .15, P, false, 7); k.bar([0, H - .8, 1.4], [-s * 3.6, 9.6, 3.2], .025, MAT.iron, false, 3, false); k.chain([-s * 3.6, 9.5, 3.2], [-s * 3.6, 5.4, 3.2], 0, MAT.iron, false, .26); k.ring(.3, .09, MAT.iron, [-s * 3.6, 5.1, 3.2], [Math.PI / 2, 0, 0], false, 10, 5);
  for (const e of [-1, 1]) k.bar([0, H - 1, e * 1.5], [-s * 3.4, .1, e * 6], .03, MAT.iron, false, 3, false); k.ladder([.1, .6, -.5], [.1, 8, -.42], MAT.iron, { rad: .03, step: .5 }); return k.build({ cell: .25, reach: 2.4 });
}
function screwKit() { const k = new Kit(); const b = { c: 0xc9953f, r: .32, m: 1, w: .3 }; k.lathe([[0, -.95], [.55, -.8], [.82, -.2], [.82, .5], [.5, .7]], 14, b, [0, 0, 0], [Math.PI / 2, 0, 0]); propeller(k, [0, 0, 0], 4.1, b); return k.build({ ao: true, ground: null, cell: .3, reach: 2 }); }

// ================================================================ smaller things
function buoyKit() {                                  // a beached channel buoy, painted in white: instance colour does the rest
  const k = new Kit(), P = paint('#ffffff', .6, .75);
  k.lathe([[0, 0], [.55, .02], [1.05, .35], [1.18, .62], [1.18, .92], [.95, 1.1], [.55, 1.16]], 14, P, [0, 0, 0]); k.ring(1.17, .09, MAT.iron, [0, .78, 0], undefined, false, 16, 5);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .4, c = Math.cos(a), s = Math.sin(a); k.bar([c * .62, 1.1, s * .62], [c * .27, 3.2, s * .27], .055, P, false, 5); } k.ring(.46, .045, P, [0, 2.1, 0], undefined, false, 12, 4);
  k.slats(.95, .8, 4, P, [0, 2.65, 0], [0, .4, 0], { t: .06, d: .5 }); k.lathe([[.3, 0], [.3, .1], [.17, .14], [.17, .42], [.23, .46], [0, .62]], 9, P, [0, 3.2, 0]); k.lathe([[.14, 0], [.14, .24]], 8, { ...MAT.lamp, c: 0xffa040 }, [0, 3.38, 0]);
  k.lathe([[.5, 0], [.12, 1.0], [0, 1.1]], 10, P, [0, -.95, 0], [0, 0, 0]); k.chain([.9, .3, 0], [2.3, -.25, .6], .1, MAT.rust, false, .22);
  return k.build({ cell: .12, reach: 1.2 });
}
function poleKit() { const k = new Kit(); k.bar([0, -.5, 0], [0, 5.4, 0], .055, paint('#c9b98c', .8, .3), false, 6); k.cyl(.17, .1, .5, 7, MAT.iron, [0, .1, 0]); for (let i = 0; i < 4; i++) k.cyl(.075, .075, .34, 6, i & 1 ? BONE : GIRDER, [0, 1.1 + i * .34, 0]); k.spike(.07, .35, MAT.iron, [0, 5.4, 0]); return k.build({ ao: false }); }
function potKit() {
  const k = new Kit(); k.drum(paint('#8f3a1c', .7, .95), [0, .62, 0], undefined, .55, 1.25, false, 14); k.lathe([[.5, 0], [.6, .06], [.78, .34], [.72, .36], [.45, .16], [0, .12]], 12, DARK, [0, 1.24, 0]);
  for (let i = 0; i < 5; i++) { const a = i * 1.257; k.thorn([Math.cos(a) * .66, 1.45, Math.sin(a) * .66], [Math.cos(a) * 1.0, 2.05, Math.sin(a) * 1.0], .05, MAT.iron); } for (const y of [.35, .85]) k.box(1.0, .16, .1, HAZARD, [0, y, -.53], undefined, false, .02);
  for (const s of [-1, 1]) k.box(.3, .22, .9, paint('#8a7a5a', .95, .2), [s * .62, .1, .1], [0, s * .3, 0], false, .08); return k.build({ cell: .1, reach: 1 });
}
function boatKit() {                                  // a wooden-decked fishing boat, 15 m; +z is the bow
  const k = new Kit(), P = paint('#ffffff', .7, .9), RED = paint('#7d2e1d', .85, .8), n = 9, sec = [];
  for (let i = 0; i <= n; i++) { const t = i / n, b = 2.35 * Math.pow(Math.sin(Math.PI * clamp(.22 + .78 * t, 0, 1)), t > .4 ? .72 : .3) * (t < .15 ? .92 : 1) + .03, sh = 2.5 + 1.5 * t * t * t + .25 * (1 - t) * (1 - t), kl = .1 + .9 * t ** 5; sec.push({ z: -7.2 + 14.8 * t, pts: [[.04, kl], [b * .5, kl + .45], [b * .86, 1.35], [b * .97, 1.62], [b, sh], [b - .14, sh], [b - .16, sh - .75], [.02, sh - .7]] }); }
  k.loft(sec, P, { crease: .5, seamZ: [0, 3, 6, 9], seamP: [0, 3, 4, 7], mats: (i, j) => (j < 3 ? RED : j >= 6 ? MAT.wood : undefined) });
  k.box(2.9, 2.3, 3.2, P, [0, 3.6, -3.4], undefined, false, .06); k.taper([3.2, 3.6, 0, 0], [3.0, 3.4, 0, 0], .16, RED, [0, 4.8, -3.4]); for (const x of [-.85, 0, .85]) box(k, x - .32, x + .32, 3.7, 4.4, -1.82, -1.76, MAT.void); for (const s of [-1, 1]) for (const z of [-4.3, -2.7]) box(k, s * 1.5 - .04, s * 1.5 + .04, 3.7, 4.4, z - .45, z + .45, MAT.void);
  k.bar([0, 2.2, .6], [0, 9.2, .3], .13, MAT.wood, false, 7); k.bar([0, 3.6, .5], [0, 6.6, 5.6], .09, MAT.wood, false, 6); k.bar([0, 9, .3], [0, 4.1, 7.3], .02, MAT.iron, false, 3, false); k.bar([0, 9, .3], [1.9, 2.8, -.6], .02, MAT.iron, true, 3, false); k.bar([0, 6.6, 5.6], [0, 9, .3], .02, MAT.iron, false, 3, false);
  k.cyl(.42, .42, 1.3, 9, MAT.iron, [0, 2.45, 2.4], [0, 0, Math.PI / 2]); k.cyl(.22, .2, 1.5, 8, DARK, [.8, 5.4, -4.2]); for (const s of [-1, 1]) for (const z of [-5, -1, 3]) k.ring(.34, .13, MAT.rubber, [s * 2.42, 1.9, z], [0, 0, Math.PI / 2], false, 10, 5);
  k.box(.12, 1.5, .9, MAT.iron, [0, .8, -7.6]); for (let b = 0; b < 3; b++) k.box(.3, .75, .06, MAT.brass, [Math.sin(b * 2.09) * .36, .75 + Math.cos(b * 2.09) * .36, -7.25], [0, .4, -b * 2.09]); return k.build({ cell: .22, reach: 2.4 });
}
function lighthouseKit() {
  const k = new Kit(), { r: R, h: H } = LIGHTHOUSE, seg = 26, rows = 15, S = new Sheet(), white = paint('#d3c8b2', .9, .3), red = paint('#9c3222', .9, .3), stone = paint('#8d8272', .95, .2), top = (j) => H - 6.5 + 6.5 * (0.5 + 0.5 * Math.sin(j / seg * 6.283 + .8)) + (hash(j, 2) - .5) * 1.7;
  const pt = (i, j, inn = 0) => { const jj = j % seg, a = jj / seg * Math.PI * 2, y = top(jj) * i / rows, r = lerp(R - 1.1, R - 2.5, y / H) - inn + (y < 1.4 ? .7 * (1 - y / 1.4) : 0); return [Math.cos(a) * r, y, Math.sin(a) * r]; }, nn = (j, s) => { const a = (j % seg) / seg * Math.PI * 2; return [Math.cos(a) * s, .08 * s, Math.sin(a) * s]; };
  for (let j = 0; j < seg; j++) { for (let i = 0; i < rows; i++) { const y = (pt(i, j)[1] + pt(i + 1, j)[1]) / 2, band = Math.floor(y / 4.4) & 1; S.quad([pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)], [nn(j, 1), nn(j, 1), nn(j + 1, 1), nn(j + 1, 1)], y < 2 ? stone : band ? red : white); if (i > 7) S.quad([pt(i, j, .75), pt(i + 1, j, .75), pt(i + 1, j + 1, .75), pt(i, j + 1, .75)], [nn(j, -1), nn(j, -1), nn(j + 1, -1), nn(j + 1, -1)], stone); } S.flat(pt(rows, j), pt(rows, j + 1), pt(rows, j + 1, .75), pt(rows, j, .75), stone, [0, 1, 0]); }
  k.add(S, white);
  for (const [a, y] of [[2.2, 7.5], [2.6, 13], [.4, 10], [4.2, 6]]) { const r = lerp(R - 1.1, R - 2.5, y / H); k.box(1.0, 1.7, .5, MAT.void, [Math.cos(a) * (r - .12), y, Math.sin(a) * (r - .12)], [0, Math.PI / 2 - a, 0], false, .02); k.box(1.4, .25, .7, stone, [Math.cos(a) * r, y - 1, Math.sin(a) * r], [0, Math.PI / 2 - a, 0], false, .04); }
  { const a = 2.45, r = R - 1.0; k.box(1.7, 3.0, .7, MAT.void, [Math.cos(a) * (r - .1), 2.0, Math.sin(a) * (r - .1)], [0, Math.PI / 2 - a, 0], false, .02); k.box(2.4, .4, 1, stone, [Math.cos(a) * r, 3.7, Math.sin(a) * r], [0, Math.PI / 2 - a, 0], false, .06); }
  for (let i = 0; i < 26; i++) { const a = hash(i, 1) * 6.28, d = R + 1 + hash(i, 2) * 8, s = .5 + hash(i, 3) * 1.5; k.box(s * 1.5, s * .8, s, i % 3 ? stone : i % 2 ? red : white, [Math.cos(a) * d, s * .15 - d * .02, Math.sin(a) * d], [hash(i, 4) - .5, hash(i, 5) * 6, hash(i, 6) - .5], false, .1); }
  return k.build({ cell: .5, reach: 5, ground: 0 });
}
function lampRoomKit() {                              // the fallen lantern room with its lens
  const k = new Kit(), R = 2.1; k.cyl(2.5, 2.5, .3, 18, MAT.rust, [0, .15, 0]); for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; k.bar([Math.cos(a) * R, .2, Math.sin(a) * R], [Math.cos(a) * R, 3.3, Math.sin(a) * R], .07, GIRDER, false, 5); } for (const y of [1.2, 2.3, 3.3]) k.ring(R, .07, GIRDER, [0, y, 0], undefined, false, 18, 4);
  k.lathe([[2.4, 3.3], [2.2, 3.6], [1.1, 4.6], [.25, 5.0], [.25, 5.6], [0, 5.7]], 18, paint('#9c3222', .7, .9), [0, 0, 0]); const g = { c: 0x9fd0c4, r: .08, m: .1, w: 0 }; for (let i = 0; i < 9; i++) { const y = .7 + i * .26, r = 1.05 - Math.abs(i - 4) * .09; k.lathe([[r - .12, y], [r, y + .1], [r - .12, y + .2]], 14, g); } return k.build({ cell: .3, reach: 2 });
}
function anchorKit() {
  const k = new Kit(), B = paint('#3a3230', .75, .95); k.taper([.75, .95, 0, 0], [.55, .7, 0, 0], 8.2, B, [0, 4.4, 0], undefined, false, .1); k.ring(.95, .17, B, [0, 9.2, 0], [Math.PI / 2, .4, 0], false, 16, 6); k.box(6.2, .55, .55, MAT.wood, [0, 7.6, 0], undefined, false, .08); for (const x of [-2.6, -1.2, 1.2, 2.6]) k.box(.2, .66, .66, MAT.iron, [x, 7.6, 0]);
  const arm = []; for (let i = 0; i <= 12; i++) { const a = lerp(-1.15, 1.15, i / 12); arm.push([0, 5.1 - Math.cos(a) * 4.9, Math.sin(a) * 4.9]); } k.add(skin(arm.map((p, i) => { const r = .5 - Math.abs(i - 6) * .035; return [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, q]) => { const a = lerp(-1.15, 1.15, i / 12); return [x, p[1] + Math.cos(a) * -q, p[2] + Math.sin(a) * q]; }); }), { crease: .5 }), B);
  for (const s of [-1, 1]) k.plate([[0, -.9], [1.5, 0], [0, 2.0], [-1.5, 0]].map(([a, b]) => [a, b]), .22, B, [0, 3.0, s * 4.35], false, .05, [s * -1.05, 0, 0]).chunk; return k.build({ cell: .3, reach: 2.6 });
}
function linkKit() { const k = new Kit(), pts = []; for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI * 2; pts.push([Math.cos(a) * .52, 0, Math.sin(a) * .52 + Math.sign(Math.sin(a) || 1) * .45]); } k.add(skin(pts.map((p, i) => { const q = pts[(i + 1) % 18], o = pts[(i + 17) % 18], tx = q[0] - o[0], tz = q[2] - o[2], l = Math.hypot(tx, tz); return [...Array(6)].map((_, j) => { const b = j / 6 * 6.283, c = Math.cos(b) * .17, s = Math.sin(b) * .17; return [p[0] + tz / l * c, s, p[2] - tx / l * c]; }); }), { caps: [false, false], crease: 1.3 }), paint('#4a2f22', .8, .9)); k.bar([-.5, 0, 0], [.5, 0, 0], .12, paint('#4a2f22', .8, .9), false, 5, false); return k.build({ ao: false }); }

function slabGeometry() {                             // a broken plate of salt crust
  const n = 6, P = [...Array(n)].map((_, i) => { const a = i / n * 6.283 + hash(i, 8) * .6, r = .75 + hash(i, 9) * .5; return [Math.cos(a) * r, Math.sin(a) * r]; }), pos = [], tri = (a, b, c) => pos.push(...a, ...b, ...c), up = (i) => [P[i % n][0], .11, P[i % n][1]], dn = (i) => [P[i % n][0] * .92, -.11, P[i % n][1] * .92];
  for (let i = 0; i < n; i++) { tri([0, .13, 0], up(i + 1), up(i)); tri(up(i), up(i + 1), dn(i + 1)); tri(up(i), dn(i + 1), dn(i)); tri([0, -.12, 0], dn(i), dn(i + 1)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

// ---------------------------------------------------------------- tyre tracks and paint on the salt: one mesh, one small atlas
let atlas = null;
function trackAtlas() {
  if (atlas) return atlas;
  const c = document.createElement('canvas'), W = 512, H = 512; c.width = W; c.height = H; const x = c.getContext('2d'), img = x.createImageData(W, H), d = img.data, n = tex('noise').image.data, N = (u, v, ch) => n[(((v | 0) & 255) * 256 + ((u | 0) & 255)) * 4 + ch] / 255;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = (j * W + i) * 4, col = i >> 7, u = (i & 127) / 128, v = j / H; let a = 0, rgb = [74, 58, 46]; const g = N(i * .5, j * .5, 1), g2 = N(i * .13 + 40, j * .5, 0), g3 = N(i * 2, j * 2, 2);
    const edge = Math.min(u, 1 - u) * 8;
    if (col === 0) for (const w of [.15, .85]) { const e = Math.abs(u - w) / .105; if (e < 1) { const lug = (Math.floor(j / 4 + (u < w ? 0 : 0.5) + Math.abs(u - w) * 24) & 1) ? 1 : .74; a = Math.max(a, (1 - e * e * e) * smooth(.22, .62, g2 * .75 + g * .3) * lug * .62); } }        // one car's pair of tyres
    else if (col === 1) { a = smooth(.15, .6, g2 * .7 + g * .35) * .46 * Math.min(1, edge * .4); rgb = [104, 84, 66]; }                                                       // a broad, packed driving line
    else if (col === 2) { a = Math.min(1, edge) * smooth(.26, .46, g * .55 + g2 * .35 + g3 * .12); rgb = [196, 74, 24]; }                                                     // orange paint, worn
    else { a = Math.min(1, edge) * smooth(.30, .50, g * .55 + g2 * .35 + g3 * .12); a *= .78; rgb = [52, 55, 56]; }                                                                      // black paint, worn
    d[k] = rgb[0]; d[k + 1] = rgb[1]; d[k + 2] = rgb[2]; d[k + 3] = clamp(a, 0, 1) * 255; }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapT = THREE.RepeatWrapping; t.wrapS = THREE.ClampToEdgeWrapping; t.anisotropy = 8; return (atlas = t);
}
/** Flat strips laid on the ground along the road. strip(column, s0, s1, lat(s), half width, metres per texture repeat). Columns: 0 tyre pair, 1 packed line, 2 orange paint, 3 black paint. */
export function groundStrips(ctx, route) {
  const { at, height, rng } = ctx, pos = [], uv = [], idx = [];
  const strip = (col, s0, s1, lat, half, metres, step = 4, h = .035, on = route) => { const n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / step)), base = pos.length / 3, off = rng(); for (let i = 0; i <= n; i++) { const s = lerp(s0, s1, i / n), l = lat(s); for (const e of [-1, 1]) { const p = at(s, l + e * half, on), y = height(p.x, p.z); pos.push(p.x, y + h, p.z); uv.push((col + .5 + e * .485) / 4, off + (s - s0) / metres); } } for (let i = 0; i < n; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } };
  const mesh = () => {
    const g = new THREE.BufferGeometry(), up = new Float32Array(pos.length); for (let i = 1; i < up.length; i += 3) up[i] = 1; g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.BufferAttribute(up, 3)); g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ map: trackAtlas(), roughness: .9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }); ctx.mat.dustify(m);
    const o = new THREE.Mesh(g, m); o.receiveShadow = true; o.name = 'tracks'; o.layers.set(LAYER.NOREFLECT); o.renderOrder = -1; return o;
  };
  return { strip, mesh, pos, uv, idx };
}
function saltTracks(ctx) {
  const { at, height, rng } = ctx, { strip, mesh, pos, uv, idx } = groundStrips(ctx), hw = (s) => at(s).hw;
  strip(1, 1118, 1500, (s) => 1.5 * Math.sin(s / 60), 6.2, 30, 5, .02);
  strip(1, 1128, 1500, (s) => -hw(s) * .5 + 3 * Math.sin(s / 47), 3.4, 26, 5, .024); strip(1, 1128, 1500, (s) => hw(s) * .5 + 3 * Math.sin(s / 53 + 1), 3.4, 26, 5, .024);
  for (let i = 0; i < 26; i++) { const a = (rng() - .5) * 1.7, b = (rng() - .5) * 1.7, f = 30 + rng() * 60, q = rng() * 6, s0 = 1118 + rng() * 60, s1 = 1500 - rng() * 60, ramp = i < 9; strip(0, s0, s1, (s) => { const w = hw(s) - 1.6, t = (s - 1120) / 380, wander = clamp((lerp(a, b, t) + .12 * Math.sin(s / f + q)), -.97, .97) * w; return ramp ? lerp(wander, (i - 4) * 1.25, smooth(1165, 1222, s) * (1 - smooth(1290, 1380, s))) : Math.abs(wander) < 11 ? lerp(wander, Math.sign(wander || 1) * (12 + (i % 5) * 1.3), smooth(1180, 1228, s) * (1 - smooth(1262, 1330, s))) : wander; }, 1.0, 12, 4, .04 + i * .0012); }
  for (let i = 0; i < 5; i++) { const s0 = 1290 + i * 34, side = i & 1 ? 1 : -1, r = 9 + i * 1.6; let last = null; const base0 = pos.length / 3; for (let q = 0; q <= 40; q++) { const a = q / 40 * 6.283 * 1.1, p = at(s0, side * 8), x = p.x + Math.cos(a + i) * r, z = p.z + Math.sin(a + i) * r; for (const e of [-1, 1]) { const X = p.x + Math.cos(a + i) * (r + e * 1.1), Z = p.z + Math.sin(a + i) * (r + e * 1.1); pos.push(X, height(X, Z) + .1, Z); uv.push((.5 + e * .485) / 4, a * r / 9); } if (last) idx.push(base0 + q * 2 - 2, base0 + q * 2, base0 + q * 2 - 1, base0 + q * 2 - 1, base0 + q * 2, base0 + q * 2 + 1); last = x + z; } }   // doughnuts
  for (let s = 1130; s < 1496; s += 12) for (const e of [-1, 1]) strip((Math.round(s / 12) & 1) ? 2 : 3, s, s + 7.5, (q) => e * (hw(q) - .75), .34, 9, 4, .09);                                                // edge dashes
  // Arrows that funnel into the ramp
  const arrow = (s, size, col) => { for (const e of [-1, 1]) { const base = pos.length / 3; for (const [q, l] of [[size, 0], [size - 2.1, 0], [size * .1, e * size * 1.05], [size * .1 - 2.1, e * size * 1.05]]) { const p = at(s + q, l); pos.push(p.x, height(p.x, p.z) + .11, p.z); } uv.push((col + .03) / 4, 0, (col + .97) / 4, 0, (col + .03) / 4, size / 9, (col + .97) / 4, size / 9); if (e > 0) idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); else idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3); } };
  for (let i = 0; i < 6; i++) arrow(1152 + i * 12.5, 5.2, i & 1 ? 3 : 2);
  return mesh();
}

// ================================================================
export default {
  id: 'salt',
  build(ctx) {
    const { props, at, height, rng, mat, ramps, hazards, edge } = ctx, group = new THREE.Group(); group.name = 'salt';
    const of = (kind) => props.filter((p) => p.kind === kind), hull = makeHullPlate(), kit = kitMaterial({ dust: .32, dirt: [2.6, 4.6] });
    const add = (o) => { group.add(o); return o; };

    for (const w of WRECKS) add(wreckMesh(w, props.find((p) => p.kind === 'wreck' && p.id === w.id), hull, rng));

    // Boats, buoys, poles, fire pots
    const TINT = ['#3f6f78', '#8f8a72', '#a4552b', '#587a5a'];
    add(instanced(boatKit(), hull, of('boat').map((b, i) => ({ m: pose(b.x, b.y - b.sink * b.scale, b.z, b.yaw, .05, b.roll, b.scale), c: TINT[i % 4] })), { name: 'boats' }));
    add(instanced(buoyKit(), kit, of('buoy').map((b) => ({ m: pose(b.x, b.y - .18, b.z, b.yaw, b.tilt, 0, b.scale), c: b.side > 0 ? '#b23a1e' : '#2f7a62' })), { name: 'buoys' }));
    const poles = of('pennant'); add(instanced(poleKit(), kit, poles.map((p) => ({ m: pose(p.x, p.y, p.z, p.yaw, 0, p.lean, p.scale) })), { name: 'poles' }));
    const windYaw = Math.atan2(-.351, .936);          // a flag's own x axis points down the wind
    const tri = new THREE.PlaneGeometry(2.3, 1.15, 8, 3); { const a = tri.attributes.position; for (let i = 0; i < a.count; i++) { const u = (a.getX(i) + 1.15) / 2.3; a.setXY(i, a.getX(i) + 1.15, a.getY(i) * (1 - .82 * u)); } }

    // Signal flags strung between two derrick masts
    const mast = of('derrick'), flags = poles.map((p, i) => ({ m: pose(p.x + Math.cos(p.yaw) * p.lean * 4.8, p.y + 4.7 * p.scale, p.z, windYaw + (rng() - .5) * .3, 0, -.12, p.scale), c: i & 2 ? '#e8d9b0' : p.side > 0 ? '#d8431a' : '#e0a01c' })), rope = new Kit();
    { const [A, B] = mast.map((m) => [m.x, m.y + BUNTING.h - .5, m.z]), at1 = (t) => [lerp(A[0], B[0], t), lerp(A[1], B[1], t) - 4 * 3.1 * t * (1 - t), lerp(A[2], B[2], t)], N = 30, SIG = ['#c8371a', '#e9dfc6', '#2b5f8a', '#e2ab22', '#20262a'];
      for (let i = 0; i < N; i++) { rope.bar(at1(i / N), at1((i + 1) / N), .035, MAT.iron, false, 3, false); if (i && hash(i, 60) > .1) { const p = at1(i / N); flags.push({ m: pose(p[0], p[1], p[2], mast[0].yaw, 0, -Math.PI / 2, [.72, 1.05, .5]), c: SIG[(i * 7 + (i >> 2)) % 5] }); } } }
    add(merged([{ g: rope.build({ ao: false }) }, ...mast.map((m) => ({ g: derrickKit(-m.side), m: pose(m.x, m.y - .2, m.z, m.yaw) }))], kit, { name: 'derricks' }));
    add(instanced(tri, mat.makeCloth({ color: '#ffffff', flutter: .8 }), flags, { name: 'pennants' }));

    // Ramp and gate
    const r = ramps[0], y0 = height(r.x, r.z), at0 = pose(r.x, y0, r.z, r.yaw), gate = of('gate'), solid = [{ g: rampKit(r), m: at0 }], fires = [];
    for (const t of gate) { solid.push({ g: gateKit(-t.side), m: pose(t.x, t.y - .1, t.z, r.yaw) }); fires.push([t.x, t.y + GATE_H + 1.0, t.z, 2.7, 4.4]); }
    const gx = (gate[0].x + gate[1].x) / 2, gz = (gate[0].z + gate[1].z) / 2, gy = Math.min(gate[0].y, gate[1].y) - .1; solid.push({ g: crossKit(9.3), m: pose(gx, gy, gz, r.yaw) });
    add(merged(solid, kit, { name: 'ramp' }));
    const screw = add(new THREE.Mesh(screwKit(), kit)); screw.castShadow = true; screw.name = 'screw'; const back = -1.75; screw.position.set(gx + Math.sin(r.yaw) * back, gy + GATE_H + 1.4, gz + Math.cos(r.yaw) * back); screw.rotation.order = 'YXZ'; screw.rotation.y = r.yaw;
    const flag = new THREE.PlaneGeometry(9.5, 2.1, 14, 4); flag.translate(4.75, 0, 0); const banners = []; for (const t of gate) { const s = -t.side, o = s * 2.05, f = -.8; banners.push({ m: pose(t.x + Math.cos(r.yaw) * o + Math.sin(r.yaw) * f, t.y + 12.8, t.z - Math.sin(r.yaw) * o + Math.cos(r.yaw) * f, r.yaw, 0, -Math.PI / 2) }); }
    for (const x of [-4.6, 0, 4.6]) banners.push({ m: pose(gx + Math.cos(r.yaw) * x, gy + GATE_H - 2.0, gz - Math.sin(r.yaw) * x, r.yaw, 0, -Math.PI / 2, [.24, .95, .6]) });
    add(instanced(flag, mat.makeCloth({ color: '#c93a16', stripe: '#e9dcb8', flutter: 1.0 }), banners, { name: 'banners' }));
    const pots = of('firepot'); add(instanced(potKit(), kit, pots.map((p) => ({ m: pose(p.x, p.y, p.z, p.yaw + rng(), 0, 0, p.scale) })), { name: 'fire pots' })); for (const p of pots) fires.push([p.x, p.y + 1.35 * p.scale, p.z, 1.5 * p.scale, 2.6 * p.scale]);
    for (const b of of('buoy')) if (b.burn) fires.push([b.x + Math.sin(b.yaw) * Math.sin(b.tilt) * 3.3 * b.scale, b.y + 3.35 * Math.cos(b.tilt) * b.scale, b.z + Math.cos(b.yaw) * Math.sin(b.tilt) * 3.3 * b.scale, .55, 1.0]);
    add(instanced(new THREE.PlaneGeometry(1, 1), mat.makeFire({ heat: 8 }), fires.map(([x, y, z, w, h]) => ({ m: pose(x, y + h / 2 - .15, z, 0, 0, 0, [w, h, 1]) })), { cast: false, receive: false, name: 'fire' })).frustumCulled = false;

    // Lighthouse on its reef, the fallen lamp room, the anchor and its chain
    const lh = of('lighthouse')[0], an = of('anchor')[0], stone = mat.makeConcrete({ color: '#ffffff' }); stone.vertexColors = true;
    const tower = add(new THREE.Mesh(lighthouseKit(), stone)); tower.position.set(lh.x, lh.y - .4, lh.z); tower.rotation.set(LIGHTHOUSE.lean, lh.yaw, LIGHTHOUSE.lean * .6, 'YXZ'); tower.castShadow = tower.receiveShadow = true; tower.name = 'lighthouse';
    const lx = lh.x + 9, lz = lh.z - 17; add(merged([{ g: lampRoomKit(), m: pose(lx, height(lx, lz) + 1.6, lz, .9, 1.25, .3) }, { g: anchorKit(), m: pose(an.x, an.y - 1.3, an.z, an.yaw, .20, .26) }], kit, { name: 'anchor and lamp room' }));
    const rock = new THREE.IcosahedronGeometry(1, 2); { const a = rock.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); const f = .82 + .3 * ctx.noise2(v.x * 1.7 + v.y, v.z * 1.7) + .12 * ctx.noise2(v.x * 4 + 7, v.z * 4 - v.y * 3); a.setXYZ(i, v.x * f * 1.25, v.y * f * .7, v.z * f); } rock.computeVertexNormals(); }
    const reef = []; for (let i = 0; i < 34; i++) { const a = rng() * 6.28, d = 7 + rng() * 15, x = lh.x + Math.cos(a) * d, z = lh.z + Math.sin(a) * d, s = .8 + rng() * rng() * 3.6; reef.push({ m: pose(x, height(x, z) - s * .12, z, rng() * 6.28, (rng() - .5) * .4, (rng() - .5) * .4, s) }); } add(instanced(rock, mat.makeRock({ color: '#8f7a66', scale: 1.6 }), reef, { name: 'reef' }));
    const chain = [], c0 = at(an.s, an.lat), c1 = props.find((p) => p.id === 'aft'), curve = new THREE.CatmullRomCurve3([[c0.x, c0.z], [c0.x - 12, c0.z + 5], [c0.x - 28, c0.z - 4], [c0.x - 44, c0.z + 1], [c1.x + 60, c1.z + 26]].map(([x, z]) => new THREE.Vector3(x, 0, z))), n = Math.floor(curve.getLength() / 1.34), v = new THREE.Vector3(), t = new THREE.Vector3();
    for (let i = 0; i < n; i++) { curve.getPointAt(i / n, v); curve.getTangentAt(i / n, t); const bury = .12 - .34 * smooth(.35, 1, i / n) + .16 * Math.sin(i * .37) - (i < 3 ? 0 : 0); chain.push({ m: pose(v.x, height(v.x, v.z) + bury + (i < 6 ? (6 - i) * .9 : 0), v.z, Math.atan2(t.x, t.z), i < 6 ? .72 : 0, (i & 1 ? 1.25 : .25) + (rng() - .5) * .4) }); } add(instanced(linkKit(), kit, chain, { name: 'chain' }));

    // Broken crust: ploughed up along both edges, and in pressure ridges out on the flat
    const slabs = [], slab = (x, z, s, tilt) => slabs.push({ m: pose(x, height(x, z) + s * .10, z, rng() * 6.28, (rng() - .5) * tilt, (rng() - .5) * tilt, [s, s * (.8 + rng() * .7), s]), c: _c.setHSL(.09, .10 + rng() * .14, .60 + rng() * .26).getHex() });
    for (let s = 1140; s < 1482; s += 1.15) for (const e of [-1, 1]) { if (rng() < .22) continue; const p = at(s), q = at(s, e * (p.hw + 2.2 + rng() * 4.2)); slab(q.x, q.z, .35 + rng() * rng() * 1.1, 1.3); }
    for (let i = 0; i < 9; i++) { let s = 1150 + rng() * 300, lat = (rng() < .5 ? -1 : 1) * (52 + rng() * 40), a = rng() * 6.28; const o = at(s, lat); let x = o.x, z = o.z; for (let k = 0; k < 34; k++) { a += (rng() - .5) * .5; x += Math.cos(a) * 1.5; z += Math.sin(a) * 1.5; if (edge(x, z) > 9 && Math.hypot(x - lh.x, z - lh.z) > 18) slab(x + rng(), z + rng(), .7 + rng() * 1.3, 1.7); } }
    const crust = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .72 }); mat.dustify(crust); add(instanced(slabGeometry(), crust, ctx.quality === 'low' ? slabs.filter((_, i) => i & 1) : slabs, { name: 'crust', clutter: true }));

    add(saltTracks(ctx));
    { // salt snakes that slide across the road
      const pos = [], fade = [], idx = []; for (let s = 1128, i = 0; s <= 1492; s += 7, i++) { const w = at(s).hw + 26; for (let j = 0; j <= 10; j++) { const p = at(s, (j / 5 - 1) * w); pos.push(p.x, height(p.x, p.z) + .2, p.z); fade.push(.42 * Math.sin(Math.PI * j / 10) * smooth(1128, 1150, s) * (1 - smooth(1466, 1492, s)), 0); if (i && j) { const a = i * 11 + j; idx.push(a, a - 1, a - 11, a - 11, a - 1, a - 12); } } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 2)); g.setIndex(idx); const d = add(new THREE.Mesh(g, makeDrift('#f4ebdc'))); d.name = 'drift'; d.layers.set(LAYER.NOREFLECT); }

    // Dust devils
    const devils = add(new THREE.InstancedMesh(devilGeometry(), makeDevil('#d8c6a6'), hazards.length)); devils.frustumCulled = false; devils.name = 'devils';
    let spin = 0, puff = 0, found = null;
    return {
      group,
      update(dt, race) {
        spin = (spin + dt * .55) % 6.2832; screw.rotation.z = spin; if (!race) return;
        if (!found || found.race !== race) found = { race, list: hazards.map((d) => race.hazards.find((h) => h.id === d.id)) };
        puff += dt; const emit = puff > .06 && ctx.particles; if (emit) puff = 0;
        for (let i = 0; i < found.list.length; i++) { const h = found.list[i]; if (!h) continue; const k = h.r * .92; devils.setMatrixAt(i, _m.makeScale(k, k, k).setPosition(h.x, h.y - .2, h.z)); if (emit) { const a = Math.random() * 6.28; ctx.particles.emit('salt', h.x + Math.cos(a) * h.r * .5, h.y + .3, h.z + Math.sin(a) * h.r * .5, -Math.sin(a) * 6, 1.5 + Math.random() * 3, Math.cos(a) * 6, 1.2); } }
        devils.instanceMatrix.needsUpdate = true;
      },
    };
  },
};
