// Glow, mist, tar and bubbles. Everything moves in the shaders; the CPU only writes a few uniforms per frame.
import * as THREE from 'three';
import { patch, toOverlay, DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS } from '../../../render/dust.js';

const quad = () => { const p = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry(); g.index = p.index; g.setAttribute('position', p.attributes.position); return g; };
const inst = (g, name, rows, n) => g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(rows.flat()), n));
const sphereOf = (g, list, pad) => { const b = new THREE.Box3(), v = new THREE.Vector3(); for (const o of list) b.expandByPoint(v.set(o.x, o.y, o.z)); g.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += pad; };

/**
 * Glowing points: lantern halos, warning lamps, fireflies. One additive draw call.
 * @param {{ x, y, z, size?: number, color?: number[], power?: number, drift?: number, blink?: number }[]} list
 *   size: metres of the halo, power: HDR brightness of the core, drift: metres it wanders, blink: seconds per flash (0 = steady with a slight flicker)
 */
export function makeHalos(list) {
  const g = quad(); inst(g, 'aAt', list.map((o) => [o.x, o.y, o.z, o.size ?? 1]), 4); inst(g, 'aHue', list.map((o) => [...(o.color || [1, 0.52, 0.16]), o.power ?? 3]), 4);
  inst(g, 'aMove', list.map((o, i) => [o.drift ?? 0, o.blink ?? 0, (i * 0.618) % 1]), 3); g.instanceCount = list.length; sphereOf(g, list, 4);
  const m = new THREE.ShaderMaterial({
    name: 'halo', transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS },
    vertexShader: /* glsl */`#define BDQ 0
attribute vec4 aAt, aHue; attribute vec3 aMove; varying vec2 vQ; varying vec4 vHue; varying float vViewZ; varying vec2 vSize;
${DUST_GLSL}
void main() {
  float s = aMove.z * 6.283, t = uTime; vec3 p = aAt.xyz + aMove.x * vec3(sin(t * 0.31 + s) + 0.4 * sin(t * 0.93 + s * 3.0), 0.45 * sin(t * 0.47 + s * 2.0), cos(t * 0.27 + s * 1.7) + 0.4 * cos(t * 0.81 + s));
  float on = 0.90 + 0.10 * sin(t * 9.0 + s) * sin(t * 13.7 + s * 5.0);
  if (aMove.y > 0.0) on = smoothstep(0.0, 0.10, fract(t / aMove.y + aMove.z)) * (1.0 - smoothstep(0.42, 0.62, fract(t / aMove.y + aMove.z)));
  vec4 mv = viewMatrix * vec4(p, 1.0); float grow = max(1.0, -mv.z * 0.011 / aAt.w); mv.xyz *= 1.0 - min(0.35, aAt.w * 0.5) / max(-mv.z, 1.0); mv.xy += position.xy * aAt.w * grow;   // a little nearer than the lamp's own glass
  vQ = position.xy; vViewZ = -mv.z; vSize = vec2(aAt.w, grow); vHue = vec4(aHue.rgb, aHue.w * on * (1.0 - 0.75 * bdFogAmount(p)) / sqrt(grow)); gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */`#define BDQ 0
varying vec2 vQ; varying vec4 vHue; varying float vViewZ; varying vec2 vSize;
${SOFT_GLSL}
void main() {
  float r = length(vQ); if (r > 1.0) discard; float f = 1.0 - r, core = smoothstep(0.80, 0.97, f);
  vec3 c = vHue.rgb * (pow(f, 2.6) * 0.16 + pow(f, 9.0) * 0.55) + mix(vHue.rgb, vec3(1.0), 0.35) * core * 1.2;
  gl_FragColor = vec4(c * vHue.w * bdSoft(vViewZ, vSize.x * 0.5 + 0.1), 0.0);
}`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'halos'; mesh.renderOrder = 4; m.onBeforeRender = (r, scene, c, geo, object) => toOverlay(scene, object, true); return mesh;
}

/** Drifting ground mist, soft against everything behind it. @param {{ x, y, z, w, h, a? }[]} list  w, h: half size in metres, a: strength 0..1 */
export function makeMist(list, { tint = [1, 1, 1] } = {}) {
  const g = quad(); inst(g, 'aAt', list.map((o) => [o.x, o.y, o.z, o.a ?? 0.5]), 4); inst(g, 'aSize', list.map((o, i) => [o.w, o.h, (i * 0.618) % 1]), 3); g.instanceCount = list.length; sphereOf(g, list, 16);
  const m = new THREE.ShaderMaterial({
    name: 'mist', transparent: true, depthWrite: false, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uTint: { value: new THREE.Vector3(...tint) } },
    vertexShader: /* glsl */`attribute vec4 aAt; attribute vec3 aSize; varying vec2 vQ; varying float vViewZ, vA, vSeed; varying vec3 vP; uniform float uTime;
void main() {
  vec3 c = aAt.xyz; c.xz += 2.5 * vec2(sin(uTime * 0.07 + aSize.z * 20.0), cos(uTime * 0.05 + aSize.z * 31.0));
  vec3 to = cameraPosition - c; to.y = 0.0; float d = length(to); to /= max(d, 0.01); vec3 side = vec3(to.z, 0.0, -to.x);
  vec3 w = c + side * position.x * aSize.x + vec3(0.0, position.y * aSize.y, 0.0); vec4 mv = viewMatrix * vec4(w, 1.0);
  vQ = position.xy; vP = w; vSeed = aSize.z; vViewZ = -mv.z; vA = aAt.w * smoothstep(5.0, 22.0, d); gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */`#define BDQ 0
varying vec2 vQ; varying float vViewZ, vA, vSeed; varying vec3 vP; uniform vec3 uTint;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  vec2 q = vQ * vec2(0.34, 0.16) + vSeed * 7.0; float n = texture2D(tNoise, q + uTime * vec2(0.006, 0.0)).r * 0.6 + texture2D(tNoise, q * 2.7 - uTime * vec2(0.011, 0.003)).g * 0.4;
  float a = smoothstep(0.34, 0.72, n + 0.18 * (1.0 - abs(vQ.y))) * (1.0 - smoothstep(0.35, 1.0, abs(vQ.x))) * (1.0 - smoothstep(0.1, 1.0, abs(vQ.y + 0.15))) * vA * bdSoft(vViewZ, 2.2);
  if (a < 0.004) discard;
  gl_FragColor = vec4(bdFog(bdInscatter(normalize(vP - cameraPosition)) * uTint, vP), a);
}`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'mist'; mesh.renderOrder = 3; m.onBeforeRender = (r, scene, c, geo, object) => toOverlay(scene, object); return mesh;
}

/** Live values of the tar geysers: how far each has swollen (0..1), and seconds since it burst (99 = long ago). */
export const geyserUniforms = (n) => ({ uSwell: { value: new Float32Array(n) }, uAge: { value: new Float32Array(n).fill(99) } });

/**
 * Tar: near-black, oily, with floating scum and a sick light from below.
 * Geometry attribute aBog = [depth of the liquid here, geyser index + 1 (0 = plain pool), distance from the middle 0..1]
 */
export function makeTar(u, n) {
  const m = new THREE.MeshStandardMaterial({ color: 0x0b0f08, roughness: 0.08, transparent: true, depthWrite: false }); m.name = 'tar';
  return patch(m, {
    key: 'wet-tar', uniforms: u,
    vPars: `attribute vec3 aBog; varying vec3 vBog; varying float vSwell, vAge; uniform float uSwell[${n}], uAge[${n}];`,
    vBegin: 'vBog = aBog; { int k = int(aBog.y + 0.5) - 1; vSwell = k < 0 ? 0.0 : uSwell[k]; vAge = k < 0 ? 99.0 : uAge[k]; }',
    fPars: 'varying vec3 vBog; varying float vSwell, vAge;',
    surface: /* glsl */`
vec2 p = vWPos.xz; float own = step(0.5, vBog.y), dep = vBog.x, t = uTime;
vec4 a = texture2D(tNoise, p * 0.045 + t * 0.0035), b = texture2D(tNoise, p.yx * 0.13 - t * 0.006), c = texture2D(tNoise, p * 0.41 + 0.3);
float ring = own * exp(-vAge * 1.6) * sin(vBog.z * 26.0 - vAge * 17.0) * smoothstep(0.0, 0.2, vBog.z);
sN = normalize(vec3((b.r - 0.5) * 0.10 + (c.r - 0.5) * 0.035 + ring * 0.16, 1.0, (b.g - 0.5) * 0.10 + (c.g - 0.5) * 0.035 + ring * 0.12));
float scum = smoothstep(0.55, 0.62, a.r * 0.62 + c.g * 0.38 + 0.16 * (1.0 - smoothstep(0.05, 0.40, dep))) * (1.0 - own * 0.6), rim = 1.0 - smoothstep(0.03, 0.22, dep + (c.b - 0.5) * 0.12);
sAlbedo = mix(sAlbedo, vec3(0.105, 0.112, 0.034) * (0.45 + 0.9 * c.r), scum * 0.85); sAlbedo = mix(sAlbedo, vec3(0.20, 0.21, 0.075) * (0.5 + 0.8 * c.b), rim * 0.55);
sRough = mix(0.07 + 0.10 * c.b, 0.62, max(scum, rim * 0.7));
float vein = smoothstep(0.60, 0.78, b.b * 0.5 + a.g * 0.5) * smoothstep(0.35, 0.9, dep) * (0.55 + 0.45 * sin(t * 0.8 + a.b * 14.0));
float crack = 1.0 - smoothstep(0.015, 0.09 + 0.10 * vSwell, abs(b.r * 0.55 + c.g * 0.45 - 0.5));            // light leaks through splits in the skin
float hot = own * (0.12 + 0.9 * vSwell + 1.5 * exp(-vAge * 3.5)) * (crack + 0.9 * (1.0 - smoothstep(0.0, 0.55, vBog.z)) * (vSwell + 0.15)) * (1.0 - smoothstep(0.45, 0.98, vBog.z + (c.r - 0.5) * 0.35));
sEmit += vec3(0.16, 0.62, 0.05) * (vein * 0.16 * (1.0 - scum) + hot * 0.55);
diffuseColor.a = smoothstep(0.0, 0.07, dep + (c.b - 0.5) * 0.05);`,
    light: /* glsl */`
{ // The sky is mirrored, but trees stand on every shore: darken the low part of it into reeds and trunks.
  vec3 rd = normalize(vWPos - cameraPosition), R = reflect(rd, sN); float az = atan(R.x, R.z), tr = texture2D(tNoise, vec2(az * 1.9, 0.31 + R.y * 0.10)).r;
  float open = smoothstep(0.10, 0.34, R.y + (tr - 0.5) * 0.85); reflectedLight.indirectSpecular *= mix(0.22, 1.35, open); }`,
  });
}

/**
 * Bubbles that swell and burst: 2 kinds in one draw call. Ambient ones run on their own clock, geyser domes follow uSwell.
 * Instance attribute aBub = [phase, seconds per bubble, radius, geyser index + 1 (0 = ambient)]
 */
export function makeBubbles(list, u, n) {
  const dome = new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI * 0.52), m = new THREE.MeshStandardMaterial({ color: 0x10160a, roughness: 0.10 }); m.name = 'bubbles';
  dome.setAttribute('aBub', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((o) => [o.phase, o.period, o.r, o.geyser ?? 0])), 4));
  patch(m, {
    key: 'wet-bubble', uniforms: u,
    vPars: `attribute vec4 aBub; varying float vHot; uniform float uSwell[${n}], uAge[${n}];`,
    vBegin: /* glsl */`{ int k = int(aBub.w + 0.5) - 1; float life = fract(uTime / aBub.y + aBub.x), s = k < 0 ? smoothstep(0.35, 0.93, life) * step(life, 0.965) : uSwell[k] * step(0.12, uAge[k]);
  float wob = 1.0 + 0.07 * sin(uTime * 11.0 + position.x * 4.0) * s; transformed = position * vec3(wob, 0.72 * (0.5 + 0.5 * s) / wob, wob) * aBub.z * s; vHot = k < 0 ? 0.35 * smoothstep(0.75, 0.96, life) : 0.3 + 1.7 * s; }`,
    fPars: 'varying float vHot;',
    surface: /* glsl */`float fr = pow(1.0 - max(dot(sN, normalize(cameraPosition - vWPos)), 0.0), 1.6); sEmit += vec3(0.20, 0.80, 0.07) * vHot * (0.05 + 1.25 * fr) * 0.42;`,
  });
  const mesh = new THREE.InstancedMesh(dome, m, list.length), M = new THREE.Matrix4(); list.forEach((o, i) => mesh.setMatrixAt(i, M.makeTranslation(o.x, o.y, o.z))); mesh.computeBoundingSphere(); mesh.name = 'bubbles'; return mesh;
}

/** The burst: gobs of tar thrown up by each geyser. @param {{ x, y, z }[]} at one entry per geyser */
export function makeGobs(at, u, rng, per = 40) {
  const n = at.length, ball = new THREE.SphereGeometry(1, 6, 4), v = [], m = new THREE.MeshStandardMaterial({ color: 0x12190a, roughness: 0.12 }); m.name = 'gobs';
  const mesh = new THREE.InstancedMesh(ball, m, n * per), M = new THREE.Matrix4();
  for (let k = 0; k < n; k++) for (let i = 0; i < per; i++) { const a = rng() * Math.PI * 2, core = i < per * 0.4, sp = core ? rng() * 0.9 : 1.2 + rng() * 3.2; mesh.setMatrixAt(k * per + i, M.makeTranslation(at[k].x, at[k].y, at[k].z)); v.push(Math.cos(a) * sp, (core ? 11 + rng() * 6 : 6 + rng() * 6), Math.sin(a) * sp, k); }
  ball.setAttribute('aGob', new THREE.InstancedBufferAttribute(new Float32Array(v), 4));
  patch(m, {
    key: 'wet-gob', uniforms: u, vPars: `attribute vec4 aGob; varying float vHot; uniform float uAge[${n}];`,
    vBegin: /* glsl */`{ float t = uAge[int(aGob.w + 0.5)], end = aGob.y / 11.0, s = t < end ? 0.21 * smoothstep(0.0, 0.05, t) * (1.0 - 0.55 * t / end) * (0.3 + 0.9 * pow(fract(aGob.x * 7.0 + aGob.z * 3.0), 2.0)) : 0.0;
  vec3 vel = vec3(aGob.x, aGob.y - 22.0 * t, aGob.z); vec3 dir = normalize(vel); transformed = position * s; transformed += dir * dot(position, dir) * s * min(length(vel) * 0.13, 1.8); transformed += vec3(aGob.x, aGob.y, aGob.z) * t - vec3(0.0, 11.0, 0.0) * t * t; vHot = exp(-t * 2.2); }`,
    fPars: 'varying float vHot;',
    surface: 'float fr = pow(1.0 - max(dot(sN, normalize(cameraPosition - vWPos)), 0.0), 1.4); sEmit += vec3(0.20, 0.85, 0.06) * vHot * (0.02 + 0.42 * fr);',
  });
  mesh.frustumCulled = false; mesh.castShadow = false; mesh.name = 'gobs'; return mesh;
}

/**
 * Black birds. Perched ones sit still and look about; flying ones circle and flap, all in the shader.
 * @param {{ x, y, z, yaw, size?, circle?: number }[]} list circle: radius of the flight in metres, 0 = perched
 */
export function makeBirds(list, color = 0x0c0b0b) {
  const P = [], N = [], W = [], tri = (a, b, c, w) => { const u = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize(); for (const v of [a, b, c]) { P.push(v.x, v.y, v.z); N.push(u.x, u.y, u.z); } W.push(...w); }, v = (x, y, z) => new THREE.Vector3(x, y, z);
  const ring = [[-0.20, 0.10, 0.02], [-0.08, 0.11, 0.085], [0.06, 0.15, 0.095], [0.15, 0.225, 0.06], [0.21, 0.245, 0.045], [0.31, 0.225, 0.004]];           // z, y, radius: tail to beak
  for (let i = 0; i < ring.length - 1; i++) for (let j = 0; j < 5; j++) { const q = (r, k) => { const a = k / 5 * Math.PI * 2; return v(Math.cos(a) * r[2], r[1] + Math.sin(a) * r[2], r[0]); }; const a = q(ring[i], j), b = q(ring[i], j + 1), c = q(ring[i + 1], j), d = q(ring[i + 1], j + 1); tri(a, b, c, [0, 0, 0]); tri(b, d, c, [0, 0, 0]); }
  tri(v(-0.05, 0.11, -0.16), v(0.05, 0.11, -0.16), v(0, 0.085, -0.40), [0, 0, 0]);
  for (const s of [-1, 1]) { tri(v(s * 0.06, 0.17, 0.12), v(s * 0.06, 0.16, -0.12), v(s * 0.42, 0.18, 0.08), [0, 0, s]); tri(v(s * 0.42, 0.18, 0.08), v(s * 0.06, 0.16, -0.12), v(s * 0.80, 0.18, -0.14), [s, 0, s * 2]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1));
  g.setAttribute('aFly', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((o, i) => [o.circle || 0, (i * 0.618) % 1])), 2));
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, side: THREE.DoubleSide }); m.name = 'birds';
  patch(m, { key: 'wet-birds', vPars: 'attribute float aWing; attribute vec2 aFly;', vBegin: /* glsl */`
{ float s = aFly.y * 6.283, w = abs(aWing), sg = sign(aWing);
  if (aFly.x > 0.0) { float th = s + uTime * (5.5 + aFly.y * 2.0) / aFly.x, glide = smoothstep(-0.2, 0.5, sin(uTime * 0.6 + s * 3.0)), fl = sin(uTime * 13.0 + s) * mix(1.0, 0.12, glide) + 0.12;
    transformed.y += w * fl * 0.24; transformed.x -= sg * w * abs(fl) * 0.05;
    float bank = 0.35, cb = cos(bank), sb = sin(bank); transformed.xy = mat2(cb, -sb, sb, cb) * transformed.xy;
    float c = cos(th), n = sin(th); transformed.xz = vec2(-(c * transformed.x + n * transformed.z), n * transformed.x - c * transformed.z);
    transformed += vec3(c * aFly.x, 1.6 * sin(uTime * 0.23 + s), -n * aFly.x); }
  else { transformed.x -= sg * w * 0.31; transformed.y -= w * 0.05; transformed.z -= w * 0.12;                            // folded wings
    float hop = max(0.0, sin(uTime * 0.9 + s * 7.0) - 0.96) * 2.2; transformed.y += hop; float tn = 0.5 * sin(floor(uTime * 0.7 + s) * 2.4), c = cos(tn), n = sin(tn); transformed.xz = mat2(c, n, -n, c) * transformed.xz; } }` });
  const mesh = new THREE.InstancedMesh(g, m, list.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), p = new THREE.Vector3();
  list.forEach((o, i) => mesh.setMatrixAt(i, M.compose(p.set(o.x, o.y, o.z), Q.setFromAxisAngle(up, o.circle ? 0 : o.yaw), S.setScalar(o.size ?? 1)))); mesh.computeBoundingSphere(); mesh.boundingSphere.radius += 30; mesh.name = 'birds'; return mesh;
}
