// Water and flame. Both draw in the engine's overlay pass, after the solid world of a view is finished, so they can
// read its colour and depth: refraction, true depth tint, shoreline foam, soft edges. The mesh stays where the caller put it.
import * as THREE from 'three';
import { tex } from './noise.js';
import { fx, DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, toOverlay } from './dust.js';

const VERT = /* glsl */`
varying vec3 vWPos; varying float vViewZ;
void main() {
  vec4 w = vec4(position, 1.0);
  #ifdef USE_INSTANCING
    w = instanceMatrix * w;
  #endif
  w = modelMatrix * w; vWPos = w.xyz; vec4 mv = viewMatrix * w; vViewZ = -mv.z; gl_Position = projectionMatrix * mv;
}`;

const WATER = /* glsl */`
#define BDQ 2
varying vec3 vWPos; varying float vViewZ;
uniform sampler2D tWaves, tScene, tRefl; uniform float uReflOn, uSunPower, uChop; uniform vec2 uReflMax; uniform vec3 uAmbient;
${DUST_GLSL}${SOFT_GLSL}
vec3 slope(vec2 X, float far) {
  vec2 w = uWind * 0.5; float t = uTime;
  vec4 a = texture2D(tWaves, X * 0.045 + t * (w * 0.030 + vec2(0.008, 0.0))), b = texture2D(tWaves, X.yx * 0.113 - t * (w * 0.042 - vec2(0.0, 0.017)));
  vec4 c = texture2D(tWaves, X * 0.37 + t * (w * 0.10 + vec2(0.03, -0.04)));
  vec2 s = (a.xy - 0.5) * 0.9 + (b.yx - 0.5) * 0.8 + (c.xy - 0.5) * 0.7 * (1.0 - far);
  return vec3(s, a.z * 0.5 + b.z * 0.5);
}
void main() {
  vec2 uv = bdScreenUv(); float z = vViewZ, sz = uSoft > 0.5 ? bdSceneZ(uv) : z + 3.0;
  if (sz < z) discard;
  vec3 toP = vWPos - cameraPosition; float L = length(toP); vec3 rd = toP / L; float k = L / z;
  float far = smoothstep(20.0, 140.0, L), deep = (sz - z) * k * -rd.y;           // vertical water depth behind this pixel
  vec3 s = slope(vWPos.xz, far) ;
  float calm = mix(0.35, 1.0, smoothstep(0.0, 1.2, deep)) * uChop;
  vec3 N = normalize(vec3(s.x * calm, 1.0, s.y * calm) * vec3(mix(1.0, 0.35, far), 1.0, mix(1.0, 0.35, far)));

  // Refraction: bend the finished picture, but never pull in something that stands in front of the water.
  vec2 uv2 = uv + vec2(N.x, N.z) * 0.10 * min(deep, 1.5) / max(z * 0.16, 1.0); uv2 = clamp(uv2, vec2(0.0), uSceneMax);
  float sz2 = bdSceneZ(uv2); if (sz2 < z) { uv2 = uv; sz2 = sz; }
  float path = max(sz2 - z, 0.0) * k;
  vec3 light = uAmbient * 1.5 + uSunColor * uSunPower * 0.14;
  vec3 trans = exp(-path * vec3(0.340, 0.115, 0.120)), body = vec3(0.022, 0.078, 0.070) * light;
  vec3 col = uSoft > 0.5 ? mix(body, texture2D(tScene, uv2).rgb, trans) : body;

  // Reflection: the mirrored view where we have one, otherwise sky colour along the mirrored ray.
  float nv = max(dot(N, -rd), 0.0), f = 0.022 + 0.978 * pow(1.0 - nv, 5.0);
  vec3 R = reflect(rd, N); R.y = abs(R.y);
  vec3 sky = mix(bdInscatter(normalize(vec3(R.x, 0.02, R.z))), uSkyColor * vec3(0.55, 0.80, 1.05), smoothstep(0.02, 0.55, R.y));
  if (uReflOn > 0.0) {
    vec2 l = uv / uSceneMax; l.x = 1.0 - l.x; l += vec2(-N.x, abs(N.z) * 0.6 + N.z * 0.4) * mix(0.16, 0.05, far);
    sky = mix(sky, texture2D(tRefl, clamp(l, 0.002, 0.998) * uReflMax).rgb, uReflOn);
  }
  col = mix(col, sky, clamp(f, 0.0, 0.92));
  float g = max(dot(R, uSunDir), 0.0); col += uSunColor * uSunPower * (pow(g, 1300.0) * 7.0 + pow(g, 90.0) * 0.10);

  // Foam: a thin broken line where the water runs out. How far away the shore is follows from the depth and the slope of the bottom,
  // so a wide shallow ford stays clear water and only its rim is laced.
  vec2 dp = vec2(dFdx(deep), dFdy(deep)); float px = max(length(dFdx(vWPos.xz)), length(dFdy(vWPos.xz))), rim = deep / max(length(dp) / max(px, 1e-4), 0.05);
  vec4 lace = texture2D(tWaves, vWPos.xz * 0.33 + s.xy * 0.12 + uTime * 0.012), lace2 = texture2D(tWaves, vWPos.zx * 0.83 - uTime * 0.017);
  float roll = 0.5 + 0.5 * sin(rim * 3.2 + uTime * 1.25 + s.z * 6.0), shore = (1.0 - smoothstep(0.15, 1.9, rim)) * (1.0 - smoothstep(0.06, 0.26, deep));
  float foam = shore * smoothstep(0.55, 1.05, lace.w * 0.60 + lace2.w * 0.42 + roll * 0.30) + (1.0 - smoothstep(0.01, 0.05, deep)) * 0.30;
  foam *= 0.25 + 1.0 * smoothstep(0.35, 0.70, texture2D(tWaves, vWPos.xz * 0.035 + 0.4).z);                 // some stretches of shore are quiet
  col = mix(col, vec3(0.78, 0.74, 0.66) * (uAmbient * 1.6 + uSunColor * uSunPower * 0.16), clamp(foam, 0.0, 1.0) * 0.55 * (1.0 - smoothstep(35.0, 110.0, L)));
  gl_FragColor = vec4(min(bdFog(col, vWPos), vec3(48.0)), uSoft > 0.5 ? smoothstep(0.0, 0.05, deep) : 0.92);
}`;

/**
 * Water surface (effects 7 and 8). Put it on a flat mesh at y = shared.uWaterY; the mesh may be one large plane under the
 * whole map, only the parts that show cost anything. @param {{ size?: number, chop?: number }} o  size: widest side in metres; chop: wave height, 1 = lagoon breeze
 */
export function makeWater({ size = 200, chop = 1 } = {}) {
  const m = new THREE.ShaderMaterial({
    name: 'water', transparent: true, depthWrite: false, side: size > 0 ? THREE.FrontSide : THREE.DoubleSide,
    uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, tWaves: { value: tex('waves') }, tScene: fx.tScene, tRefl: fx.tRefl, uReflOn: fx.uReflOn, uReflMax: fx.uReflMax, uSunPower: fx.uSunPower, uAmbient: fx.uAmbient, uChop: { value: chop } },
    vertexShader: VERT, fragmentShader: WATER,
  });
  m.userData.water = true;
  m.onBeforeRender = (r, scene, c, g, object) => toOverlay(scene, object);
  return m;
}

const FIRE_VERT = /* glsl */`
varying vec2 vUv; varying float vSeed, vViewZ; varying vec3 vWPos;
void main() {
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
    M = M * instanceMatrix;
  #endif
  vec3 o = M[3].xyz; vec2 s = vec2(length(M[0].xyz), length(M[1].xyz));
  vec3 up = normalize(M[1].xyz), to = normalize(cameraPosition - o), side = cross(up, to); side = length(side) > 0.001 ? normalize(side) : vec3(1.0, 0.0, 0.0);
  vec3 w = o + side * position.x * s.x + up * position.y * s.y + to * 0.12 * s.x;
  vUv = uv; vSeed = fract(dot(o, vec3(0.137, 0.071, 0.193))); vWPos = w;
  vec4 mv = viewMatrix * vec4(w, 1.0); vViewZ = -mv.z; gl_Position = projectionMatrix * mv;
}`;
const FIRE_FRAG = /* glsl */`
#define BDQ 0
varying vec2 vUv; varying float vSeed, vViewZ; varying vec3 vWPos; uniform float uHeat;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  float t = uTime * 1.15 + vSeed * 40.0, y = vUv.y, x = vUv.x * 2.0 - 1.0;
  float n1 = texture2D(tNoise, vec2(vUv.x * 0.30 + vSeed, y * 0.26 - t * 0.42)).r, n2 = texture2D(tNoise, vec2(vUv.x * 0.62 - vSeed, y * 0.55 - t * 0.78)).g;
  x += (n1 - 0.5) * 1.5 * y + (n2 - 0.5) * 0.5 * y;
  float width = 0.62 * pow(max(1.0 - y, 0.0), 0.62) * smoothstep(-0.05, 0.16, y) + 0.02;
  float body = 1.0 - smoothstep(0.0, 1.0, abs(x) / width);
  float lick = body * 1.45 - (1.0 - n2) * (0.25 + 1.35 * y) + (n1 - 0.45) * 0.7;
  float f = smoothstep(0.02, 0.75, lick) * bdSoft(vViewZ, 0.5) * smoothstep(0.8, 3.5, vViewZ);
  if (f < 0.004) discard;
  vec3 c = mix(vec3(0.80, 0.060, 0.004), vec3(1.0, 0.300, 0.028), smoothstep(0.05, 0.45, f)); c = mix(c, vec3(1.0, 0.56, 0.15), smoothstep(0.55, 1.0, f * (1.15 - 0.6 * y)));
  float fog = bdFogAmount(vWPos);
  gl_FragColor = vec4(c * f * uHeat * (0.35 + 1.1 * f) * (1.0 - fog), f * 0.42 * (1.0 - fog));
}`;

/**
 * Procedural flame (effect 11). Use on PlaneGeometry(1, 1), Mesh or InstancedMesh: scale x = width, y = height, centre at half height.
 * It turns to the camera around its own up axis, so a pipe jet is the same mesh tilted. @param {{ heat?: number }} o  heat: brightness, 7 = open fire, 14 = refinery flare
 */
export function makeFire({ heat = 7 } = {}) {
  const m = new THREE.ShaderMaterial({
    name: 'fire', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uHeat: { value: heat * 0.4 } }, vertexShader: FIRE_VERT, fragmentShader: FIRE_FRAG,
  });
  m.onBeforeRender = (r, scene, c, g, object) => { object.renderOrder = 2; toOverlay(scene, object, true); };
  return m;
}
