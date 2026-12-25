// Dust, sand, mud, spray, sparks, smoke and flame in one draw call.
// The GPU moves them: a particle is written once when it is born and the vertex shader solves its flight (drag + gravity)
// from its age. That keeps thousands of them free on the CPU, and nothing is allocated while racing.
import * as THREE from 'three';
import { shared } from './shared.js';
import { fx, DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, toOverlay } from './dust.js';

// look: 0 lit puff, 1 grains, 2 solid lump, 3 droplets, 4 hot streak, 5 flame, 6 tumbling chip
//           look life  size0 size1  drag  gravity(up +)  alpha  glow  stretch  colour (linear)
const KINDS = {
  dust:   [0, 1.90, 0.70, 4.60, 1.70,   0.5, 0.38,  0.0, 0.000, 0.560, 0.350, 0.205],
  sand:   [1, 0.95, 0.40, 2.60, 1.10,  -9.0, 0.44,  0.0, 0.030, 0.500, 0.315, 0.180],
  mud:    [2, 1.00, 0.20, 0.13, 0.25, -24.0, 1.00,  0.0, 0.012, 0.075, 0.050, 0.028],
  water:  [3, 0.75, 0.34, 2.10, 0.70, -17.0, 0.60,  0.0, 0.040, 0.780, 0.850, 0.850],
  spark:  [4, 0.55, 0.045, 0.012, 1.40, -11.0, 1.00, 13.0, 0.034, 1.000, 0.430, 0.090],
  smoke:  [0, 2.40, 0.55, 3.80, 1.20,   2.4, 0.50,  0.0, 0.000, 0.060, 0.054, 0.050],
  fire:   [5, 0.48, 0.55, 1.05, 1.80,   7.0, 0.60,  2.6, 0.010, 1.000, 0.300, 0.035],
  boost:  [5, 0.24, 0.50, 0.10, 2.20,   0.0, 0.30,  4.2, 0.028, 1.000, 0.330, 0.050],
  salt:   [0, 1.60, 0.62, 3.80, 1.80,   0.4, 0.27,  0.0, 0.000, 0.700, 0.640, 0.550],
  debris: [6, 1.40, 0.38, 0.38, 0.20, -24.0, 1.00,  0.0, 0.000, 0.120, 0.075, 0.052],
};
const NAMES = Object.keys(KINDS);
export const PARTICLE_KINDS = NAMES;

const VERT = /* glsl */`
#define BDQ 0
attribute vec4 aPos, aVel, aCol, aMisc;                            // position+birth, velocity+life, colour+kind, scale+seed+spin
uniform float uNow; uniform vec4 uK0[${NAMES.length}], uK1[${NAMES.length}]; uniform highp sampler2DShadow tFar; uniform mat4 uFarM; uniform float uFarOn, uSunPower; uniform vec3 uAmbient;
varying vec2 vQ; varying vec4 vC; varying vec3 vInfo; varying vec4 vSeed; varying vec3 vSunV; varying float vViewZ, vSize, vFog; varying vec3 vFogC; flat varying int vLook;
${DUST_GLSL}
void main() {
  float age = uNow - aPos.w, t = age / aVel.w; int kind = int(aCol.w + 0.5);
  if (t < 0.0 || t >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec4 a = uK0[kind], b = uK1[kind];                                // a: size0 size1 drag gravity ; b: alpha glow stretch look
  float k = a.z, e = exp(-k * age), s = (1.0 - e) / k;
  vec3 g = vec3(0.0, a.w, 0.0), P = aPos.xyz + aVel.xyz * s + g * (age - s) / k, vel = aVel.xyz * e + g * s;
  vLook = int(b.w + 0.5);
  if (vLook == 0) P.xz += uWind * age * age * 0.9 / (1.0 + age);    // puffs drift off with the wind
  float grow = vLook == 0 ? 1.0 - pow(1.0 - t, 2.6) : t, size = mix(a.x, a.y, grow) * aMisc.x;
  vec4 mv = viewMatrix * vec4(P, 1.0); float z = -mv.z;
  vec2 q = position.xy; float ang = aMisc.y * 6.2831853 + aMisc.z * age; vec2 dir = vec2(cos(ang), sin(ang));
  if (vLook == 4) size = min(size, 0.0065 * z);                     // a spark is a thin line however close it flies past
  float len = 1.0;
  if (b.z > 0.0) {                                                  // streaks: stretch along the velocity as seen on screen
    vec3 vv = (viewMatrix * vec4(vel, 0.0)).xyz; vec2 d = vv.xy - mv.xy / mv.z * vv.z; float sp = length(d); if (sp > 0.05) dir = d / sp;
    len = 1.0 + min(sp * b.z, 0.12 * z) / max(size, 0.004);
  }
  vec2 off = dir * q.x * len + vec2(-dir.y, dir.x) * q.y;
  float cap = 0.55 * z; mv.xy += off * min(size, cap) * 0.5;        // never let one puff fill the screen
  gl_Position = projectionMatrix * mv;
  vQ = q; vViewZ = z; vSize = size; vSeed = vec4(aMisc.y, fract(aMisc.y * 7.31), t, len);
  float sunlit = 1.0;
  if (uFarOn > 0.5) { vec3 f = (uFarM * vec4(P + uSunDir * 1.2, 1.0)).xyz; if (all(lessThan(abs(f.xy * 2.0 - 1.0), vec2(0.99)))) sunlit = texture(tFar, f); }
  vSunV = (viewMatrix * vec4(uSunDir, 0.0)).xyz; vInfo = vec3(sunlit, b.x, b.y);
  float fade = vLook == 4 ? smoothstep(0.8, 4.0, z) : smoothstep(0.1, 0.8, z);
  if (vLook == 0 || vLook == 1 || vLook == 3) {
    float wide = size / z;                                          // how much of the picture it covers: a puff at the lens turns to thin haze instead of a cut-out
    fade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.30, 1.0, t)) * smoothstep(1.2, 5.5, z) / (1.0 + 1.6 * wide * wide);
    float side = mv.x / (1.8 + 0.15 * z); fade *= 1.0 - 0.76 * exp(-side * side) * smoothstep(9.0, 15.0, z) * (1.0 - smoothstep(60.0, 110.0, z));   // clouds part in the middle of the view: the road ahead always shows
  }
  vC = vec4(aCol.rgb, fade);
  vFog = bdFogAmount(P); vFogC = bdInscatter(normalize(P - cameraPosition));
}`;

const FRAG = /* glsl */`
#define BDQ 0
varying vec2 vQ; varying vec4 vC; varying vec3 vInfo; varying vec4 vSeed; varying vec3 vSunV; varying float vViewZ, vSize, vFog; varying vec3 vFogC; flat varying int vLook;
uniform sampler2D tNoise; uniform float uSunPower; uniform vec3 uAmbient, uSunColor;
${SOFT_GLSL}
void main() {
  float r = length(vQ), t = vSeed.z, a = 0.0; vec3 c = vC.rgb, glow = vec3(0.0); vec2 sd = vec2(vSeed.x, vSeed.y);
  if (vLook == 0) {                                                 // puff: a ragged cloud without an outline, lit from the sun side, glowing when the sun is behind it
    if (r > 1.0) discard;
    vec4 n = texture2D(tNoise, vQ * 0.15 + sd + t * 0.05), m = texture2D(tNoise, vQ * 0.41 + sd.yx - t * 0.08);
    float h = 1.0 - r * r, lump = n.r * 0.95 + m.a * 0.55 + m.r * 0.25 - 0.62, d = h * h * max(0.55 + lump * 1.9 - t * 0.35, 0.0) + h * h * h * 0.10;
    a = 1.0 - exp(-d * 1.9);
    vec3 N = normalize(vec3(vQ * 0.9 + (vec2(n.r, m.g) - 0.5) * 1.6, h + 0.30)); float w = dot(N, vSunV) * 0.5 + 0.5, through = pow(max(-vSunV.z, 0.0), 4.0) * (1.0 - a * 0.6);
    c *= uAmbient * 1.25 + uSunColor * uSunPower * 0.30 * vInfo.x * (0.18 + 0.95 * w * w + 1.3 * through);
  } else if (vLook == 1) {                                          // thrown sand: a fan of grains inside a thin veil
    if (r > 1.0) discard;
    vec4 n = texture2D(tNoise, vQ * vec2(0.13, 0.24) + sd), m = texture2D(tNoise, vQ * vec2(0.31, 0.62) + sd.yx); float g = texture2D(tNoise, vQ * vec2(0.17, 0.26) + sd.yx).b;
    float h = 1.0 - r * r, body = h * h * clamp(0.35 + (n.r - 0.5) * 2.2 + (m.g - 0.5) * 1.2, 0.0, 1.0);
    a = 1.0 - exp(-body * 1.7) + smoothstep(0.86, 0.97, g) * h * h * 0.35;
    c *= (uAmbient * 1.2 + uSunColor * uSunPower * 0.27 * vInfo.x) * (0.80 + 0.35 * g); a *= 1.0 - t * t;
  } else if (vLook == 2) {                                          // mud clod: solid, round, a wet highlight
    float edge = 0.72 + (texture2D(tNoise, vQ * 0.08 + sd).r - 0.5) * 0.9; if (r > edge) discard;
    vec3 N = normalize(vec3(vQ / edge, sqrt(max(1.0 - r * r / (edge * edge), 0.0)) + 0.05)); float l = max(dot(N, vSunV), 0.0); a = 1.0;
    c *= uAmbient * 1.6 + uSunColor * uSunPower * 0.34 * vInfo.x * l; c += uSunColor * vInfo.x * pow(max(dot(reflect(-vSunV, N), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * 0.8;
  } else if (vLook == 3) {                                          // spray: ragged sheet with bright beads
    if (r > 1.0) discard;
    vec4 n = texture2D(tNoise, vQ * vec2(0.12, 0.27) + sd), m = texture2D(tNoise, vQ * vec2(0.40, 0.95) + sd.yx);
    float h = 1.0 - r * r, d = h * h * max(0.46 + (n.r - 0.5) * 2.0 + (m.g - 0.5) * 1.5 - t * 0.25, 0.0); a = (1.0 - exp(-d * 1.3)) * 0.60;
    float bead = smoothstep(0.80, 0.95, texture2D(tNoise, vQ * vec2(0.45, 0.80) + sd).b) * h * h;
    float back = pow(max(-vSunV.z, 0.0), 3.0); c *= uAmbient * 1.35 + uSunColor * uSunPower * vInfo.x * (0.16 + 0.35 * back); c += uSunColor * bead * vInfo.x * 0.35; a = max(a, bead * 0.40);
  } else if (vLook == 4) {                                          // spark: hot core line, cooling from yellow to red
    float x = vQ.x * 0.5 + 0.5, w = abs(vQ.y); a = 0.0; float f = (1.0 - smoothstep(0.15, 1.0, w)) * smoothstep(0.0, 0.85, x) * (1.0 - smoothstep(0.94, 1.0, x)); if (f <= 0.0) discard;
    glow = mix(vec3(1.0, 0.72, 0.36), c * vec3(1.0, 0.55, 0.3), t) * f * vInfo.z * (1.0 - t * t);
  } else if (vLook == 5) {                                          // flame puff, brightest at birth
    if (r > 1.0) discard;
    vec4 n = texture2D(tNoise, vQ * 0.20 + sd - vec2(t * 0.35, 0.0)); float d = (1.0 - r) * 1.25 + (n.g - 0.5) * 1.1 - t * 0.85, f = smoothstep(0.0, 0.8, d); if (f <= 0.003) discard;
    glow = mix(c * vec3(1.0, 0.40, 0.20), mix(c, vec3(1.0, 0.70, 0.34), 0.40), f * f * (1.0 - t)) * f * f * vInfo.z * (1.0 - t); a = f * 0.35;  c = vec3(0.03);
  } else {                                                          // chip: a spinning shard
    float cs = cos(vSeed.y * 9.0 + t * 23.0), q = vSeed.x * 6.28; vec2 p = vQ; p.x /= max(abs(cs), 0.12);           // tumbling: squash it as it turns edge-on
    float cut = max(max(dot(p, vec2(cos(q), sin(q))) * 1.9, dot(p, vec2(cos(q + 1.9), sin(q + 1.9))) * 1.3), max(dot(p, vec2(cos(q + 3.3), sin(q + 3.3))) * 1.6, dot(p, vec2(cos(q + 4.8), sin(q + 4.8))) * 2.6)); if (cut > 0.8) discard;
    a = 1.0; c *= uAmbient * 1.6 + uSunColor * uSunPower * 0.30 * vInfo.x * (0.35 + 0.65 * abs(cs));
  }
  float soft = bdSoft(vViewZ, vLook == 0 ? vSize * 0.45 : vLook == 1 || vLook == 3 ? 0.15 + vSize * 0.2 : vLook == 2 || vLook == 6 ? 0.03 : 0.25); if (soft <= 0.0) discard;
  a = clamp(a, 0.0, 1.0) * vInfo.y * vC.a * soft; glow *= vC.a * soft * (1.0 - vFog);
  c = mix(c, vFogC, vFog);
  gl_FragColor = vec4(c * a + glow, a);                             // premultiplied: glow adds light, a covers what is behind
}`;

/**
 * @param {THREE.Scene} scene @param {{ max?: number }} o
 * `emit` makes one particle; add your own spread to the velocity. `color` is a THREE.Color or any { r, g, b } in linear light.
 */
export function createParticles(scene, { max = 6000 } = {}) {
  const attr = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const pos = attr(), vel = attr(), col = attr(), misc = attr(), all = [pos, vel, col, misc]; pos.array.fill(-1e4);
  const geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)); geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('aPos', pos); geo.setAttribute('aVel', vel); geo.setAttribute('aCol', col); geo.setAttribute('aMisc', misc); geo.instanceCount = 0;
  const uNow = { value: 0 }, table = Object.values(KINDS);
  const mat = new THREE.ShaderMaterial({
    name: 'particles', vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, tFar: fx.tFar, uFarM: fx.uFarM, uFarOn: fx.uFarOn, uSunPower: fx.uSunPower, uAmbient: fx.uAmbient, uSunColor: shared.uSunColor, uNow,
      uK0: { value: table.map((k) => new THREE.Vector4(k[2], k[3], k[4], k[5])) }, uK1: { value: table.map((k) => new THREE.Vector4(k[6], k[7], k[8], k[0])) } },
  });
  const points = new THREE.Mesh(geo, mat); points.name = 'particles'; points.frustumCulled = false; points.renderOrder = 5; scene.add(points); toOverlay(scene, points);
  mat.onBeforeRender = (r, from) => toOverlay(from, points);          // taken out of the scene and put back: find the overlay again
  const index = new Map(NAMES.map((n, i) => [n, i])); let head = 0, first = 0, fresh = 0, used = 0, full = false; misc.onUpload(() => { full = false; });

  function emit(kind, x, y, z, vx, vy, vz, scale = 1, color) {
    const k = index.get(kind); if (k === undefined) return; const p = table[k], j = head * 4, seed = Math.random(), P = pos.array, V = vel.array, C = col.array, Q = misc.array;
    P[j] = x; P[j + 1] = y; P[j + 2] = z; P[j + 3] = uNow.value;
    V[j] = vx; V[j + 1] = vy; V[j + 2] = vz; V[j + 3] = p[1] * (0.7 + 0.6 * Math.random());
    const v = 0.85 + 0.3 * seed; C[j] = (color ? color.r : p[9]) * v; C[j + 1] = (color ? color.g : p[10]) * v; C[j + 2] = (color ? color.b : p[11]) * v; C[j + 3] = k;
    Q[j] = scale * (0.75 + 0.5 * Math.random()); Q[j + 1] = seed; Q[j + 2] = (Math.random() - 0.5) * 2.4; Q[j + 3] = 0;
    head = (head + 1) % max; fresh = Math.min(max, fresh + 1); used = Math.max(used, head === 0 ? max : head);
  }

  function update(dt) {
    uNow.value += dt; geo.instanceCount = used;
    if (!fresh) return;
    const end = first + fresh;
    if (misc.updateRanges.length > 12) { full = true; for (const a of all) a.clearUpdateRanges(); }   // nobody drew us for a while: no ranges means send everything
    for (const a of all) {
      if (!full) { a.addUpdateRange(first * 4, Math.min(fresh, max - first) * 4); if (end > max) a.addUpdateRange(0, (end - max) * 4); }
      a.needsUpdate = true;
    }
    first = head; fresh = 0;
  }
  return { emit, update, points, dispose() { scene.remove(points); geo.dispose(); mat.dispose(); } };
}
