// The shader patcher under every material: dust fog, soft sun shadows with a baked far map, caustics near water,
// and one place where a procedural "surface" can write albedo, roughness, metalness, normal, occlusion and emission.
// materials.js holds the looks; this file holds the plumbing.
import * as THREE from 'three';
import { shared } from './shared.js';
import { tex } from './noise.js';

const blackPixel = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blackPixel.needsUpdate = true;

/** Uniforms the engine writes, on top of shared.js. Every patched material and effect shader points at these objects. */
export const fx = {
  tNoise: { value: tex('noise') },
  tCaustic: { value: tex('caustic') },
  tFar: { value: null }, uFarM: { value: new THREE.Matrix4() }, uFarOn: { value: 0 },   // baked shadow map of the whole world
  // Set while the overlay pass (water, fire, particles) draws on top of the finished view.
  uSoft: { value: 0 },                                             // 1 = tDepth holds this view's depth
  tDepth: { value: blackPixel }, tScene: { value: blackPixel },
  uSceneUv: { value: new THREE.Vector4(1, 1, 0, 0) },              // gl_FragCoord.xy -> uv: (xy - zw) * xy
  uSceneMax: { value: new THREE.Vector2(1, 1) },                   // last safe uv inside the used part of the target
  uNearFar: { value: new THREE.Vector2(0.2, 2000) },
  tRefl: { value: blackPixel }, uReflOn: { value: 0 }, uReflMax: { value: new THREE.Vector2(1, 1) },
  uSunPower: { value: 5 },                                         // same number as sun.intensity, for shaders without lights
  uAmbient: { value: new THREE.Color(0.30, 0.34, 0.38) },          // rough sky light for unlit effects (dust, smoke, foam)
};

/** Quality used by the shaders: 0 low, 1 medium, 2 high, 3 ultra. */
export const look = { q: 2 };
const registry = new Set();
export function setShaderQuality(q) { if (look.q === q) return; look.q = q; for (const m of registry) m.needsUpdate = true; }

const twins = new WeakMap();
/**
 * three keeps one shader per material and works out which one it is again (40 us and 6 KB of garbage) every time the material moves on to
 * another kind of mesh: plain, instanced, instanced with colours. So each kind draws with its own stand-in, which reads everything from the original.
 */
export function standIn(mesh, material = mesh.material) {
  const kind = mesh.isInstancedMesh ? (mesh.instanceColor ? 2 : 1) : 0; if (!kind || !material.isMeshStandardMaterial || material.standsFor === kind) return material;
  let own = twins.get(material); if (!own) twins.set(material, own = []);
  if (!own[kind]) { const t = own[kind] = Object.create(material, { id: { value: new THREE.Material().id }, standsFor: { value: kind }, _listeners: { value: undefined, writable: true } }); material.addEventListener('dispose', () => t.dispatchEvent({ type: 'dispose' })); }
  return own[kind];
}

/** Meshes whose material draws in the overlay pass, per scene. They register themselves the first time they are drawn.
 *  The engine drops a mesh that left the scene and puts it back on layer 0, so adding it again works. */
export const overlays = new WeakMap();
export const FX_LAYER = 2, FX_REFLECT_LAYER = 3;                    // private to the engine, next to LAYER in shared.js
export function toOverlay(scene, object, reflect = false) {
  if (object.layers.mask & (1 << FX_LAYER)) return;                 // already there
  let list = overlays.get(scene); if (!list) overlays.set(scene, list = []);
  if (!list.includes(object)) list.push(object); object.layers.set(FX_LAYER); if (reflect) object.layers.enable(FX_REFLECT_LAYER);
}

export const DUST_UNIFORMS = {
  uTime: shared.uTime, uSunDir: shared.uSunDir, uSunColor: shared.uSunColor, uSkyColor: shared.uSkyColor, uWaterY: shared.uWaterY, uWind: shared.uWind,
  uFogColor: shared.uFogColor, uFogDensity: shared.uFogDensity, uFogHeight: shared.uFogHeight, tNoise: fx.tNoise,
};

/** GLSL: bdFog(color, worldPos), bdInscatter(rayDir), bdFogAmount(worldPos). Needs DUST_UNIFORMS and `cameraPosition`. */
export const DUST_GLSL = /* glsl */`
uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyColor; uniform float uWaterY; uniform vec2 uWind;
uniform vec3 uFogColor; uniform float uFogDensity; uniform vec2 uFogHeight; uniform sampler2D tNoise;
// Light scattered by the dust towards the eye: brighter and yellower looking into the sun, mauve looking away (the earth's shadow at dusk).
vec3 bdInscatter(vec3 rd) {
  float c = dot(rd, uSunDir), f = max(c, 0.0), f2 = f * f, f8 = f2 * f2 * f2 * f2;
  vec3 base = uFogColor * mix(vec3(0.74, 0.66, 0.78), vec3(1.10, 1.00, 0.90), smoothstep(-0.9, 0.6, c));
  return base + uSunColor * vec3(1.0, 0.74, 0.46) * (0.30 * f2 * f2 + 0.55 * f8 * f8);
}
float bdLayer(float fall, float base, float dy) {                  // mean density along the ray for exp(-fall * height)
  float t = fall * dy, k = abs(t) > 0.001 ? (1.0 - exp(-t)) / t : 1.0 - 0.5 * t;
  return min(exp(-fall * (cameraPosition.y - base)) * k, 6.0);
}
float bdFogAmount(vec3 p) {
  vec3 d = p - cameraPosition; float L = length(d);
  vec2 drift = uWind * uTime * 0.0042;
  float bank = texture2D(tNoise, p.xz * 0.0041 - drift).r;
  #if BDQ > 0
    vec3 m = cameraPosition + d * min(0.55, 90.0 / max(L, 1.0));   // a nearer sample gives the banks parallax
    bank = 0.55 * bank + 0.45 * texture2D(tNoise, m.xz * 0.0077 - drift * 2.3 + vec2(0.0, m.y * 0.006)).r;
  #endif
  bank = smoothstep(0.30, 0.68, bank);
  float air = bdLayer(uFogHeight.y, uFogHeight.x, d.y);
  float sheet = bdLayer(0.10, uFogHeight.x + 0.5, d.y) * (0.25 + 1.75 * bank);   // a thin blowing layer that hugs the ground
  float tau = uFogDensity * L * (air * (0.72 + 0.5 * bank) + 0.9 * sheet * smoothstep(12.0, 90.0, L));
  return 1.0 - exp(-tau * tau);
}
vec3 bdFog(vec3 c, vec3 p) { return mix(c, bdInscatter(normalize(p - cameraPosition)), bdFogAmount(p)); }
`;

/** GLSL for overlay shaders: scene depth behind this pixel, and a soft fade against it. */
export const SOFT_GLSL = /* glsl */`
uniform float uSoft; uniform sampler2D tDepth; uniform vec4 uSceneUv; uniform vec2 uSceneMax; uniform vec2 uNearFar;
float bdSceneZ(vec2 uv) { float d = texture2D(tDepth, min(uv, uSceneMax)).r, n = uNearFar.x, f = uNearFar.y; return n * f / (f - d * (f - n)); }
vec2 bdScreenUv() { return (gl_FragCoord.xy - uSceneUv.zw) * uSceneUv.xy; }
float bdSoft(float viewZ, float range) { return uSoft < 0.5 ? 1.0 : clamp((bdSceneZ(bdScreenUv()) - viewZ) / range, 0.0, 1.0); }
`;
export const SOFT_UNIFORMS = { uSoft: fx.uSoft, tDepth: fx.tDepth, uSceneUv: fx.uSceneUv, uSceneMax: fx.uSceneMax, uNearFar: fx.uNearFar };

export const CAUSTIC_GLSL = /* glsl */`
uniform sampler2D tCaustic;
float bdCaustic(vec2 p) {
  float t = uTime; vec2 w = (texture2D(tCaustic, p * 0.035 + t * 0.006).b - 0.5) * vec2(0.22, 0.16);
  float a = texture2D(tCaustic, p * 0.105 + w + t * vec2(0.022, 0.013)).r, b = texture2D(tCaustic, p * 0.083 - w - t * vec2(0.014, 0.021)).g;
  float c = min(a, b); return c * c * 1.2 + smoothstep(0.42, 0.95, c) * 2.6;
}
`;

const PCF = /* glsl */`
#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
// Fixed-kernel PCF (Castano): bilinear hardware taps placed to form a tent. Smooth and perfectly stable, no noise to crawl.
float bdPcf(sampler2DShadow m, vec2 size, vec3 p) {
  vec2 uv = p.xy * size, b = floor(uv + 0.5), st = uv + 0.5 - b; b = (b - 0.5) / size; vec2 i = 1.0 / size;
  #if BDQ > 0
    vec3 wx = vec3(4.0 - 3.0 * st.x, 7.0, 1.0 + 3.0 * st.x), wy = vec3(4.0 - 3.0 * st.y, 7.0, 1.0 + 3.0 * st.y);
    vec3 ox = vec3((3.0 - 2.0 * st.x) / wx.x - 2.0, (3.0 + st.x) / 7.0, st.x / wx.z + 2.0) * i.x, oy = vec3((3.0 - 2.0 * st.y) / wy.x - 2.0, (3.0 + st.y) / 7.0, st.y / wy.z + 2.0) * i.y;
    float s = wy.x * (wx.x * texture(m, vec3(b + vec2(ox.x, oy.x), p.z)) + wx.y * texture(m, vec3(b + vec2(ox.y, oy.x), p.z)) + wx.z * texture(m, vec3(b + vec2(ox.z, oy.x), p.z)));
    s += wy.y * (wx.x * texture(m, vec3(b + vec2(ox.x, oy.y), p.z)) + wx.y * texture(m, vec3(b + vec2(ox.y, oy.y), p.z)) + wx.z * texture(m, vec3(b + vec2(ox.z, oy.y), p.z)));
    s += wy.z * (wx.x * texture(m, vec3(b + vec2(ox.x, oy.z), p.z)) + wx.y * texture(m, vec3(b + vec2(ox.y, oy.z), p.z)) + wx.z * texture(m, vec3(b + vec2(ox.z, oy.z), p.z)));
    return s / 144.0;
  #else
    vec2 wx = vec2(3.0 - 2.0 * st.x, 1.0 + 2.0 * st.x), wy = vec2(3.0 - 2.0 * st.y, 1.0 + 2.0 * st.y);
    vec2 ox = vec2((2.0 - st.x) / wx.x - 1.0, st.x / wx.y + 1.0) * i.x, oy = vec2((2.0 - st.y) / wy.x - 1.0, st.y / wy.y + 1.0) * i.y;
    return (wy.x * (wx.x * texture(m, vec3(b + vec2(ox.x, oy.x), p.z)) + wx.y * texture(m, vec3(b + vec2(ox.y, oy.x), p.z)))
          + wy.y * (wx.x * texture(m, vec3(b + vec2(ox.x, oy.y), p.z)) + wx.y * texture(m, vec3(b + vec2(ox.y, oy.y), p.z)))) / 16.0;
  #endif
}
uniform highp sampler2DShadow tFar; uniform mat4 uFarM; uniform float uFarOn;
#if NUM_DIR_LIGHT_SHADOWS > 0
// Crisp map around the car; past its edge the world's baked map takes over, so far cliffs keep their shade for free.
float bdSunShadow(sampler2DShadow m, DirectionalLightShadow s, vec4 c) {
  vec2 e = abs(c.xy * 2.0 - 1.0); float edge = smoothstep(0.80, 0.97, max(e.x, e.y)), n = 1.0, f = 1.0;
  if (edge < 1.0) n = bdPcf(m, s.shadowMapSize, vec3(c.xy, c.z + s.shadowBias));
  if (edge > 0.0 && uFarOn > 0.5) {
    vec3 q = (uFarM * vec4(vWPos + uSunDir * 0.9, 1.0)).xyz; vec2 a = abs(q.xy * 2.0 - 1.0);
    if (max(a.x, a.y) < 0.99 && q.z < 1.0) f = bdPcf(tFar, vec2(textureSize(tFar, 0)), q);
  }
  return mix(1.0, mix(n, f, edge), s.shadowIntensity);
}
#endif
#endif
`;

const SURF_PARS = /* glsl */`
vec3 sAlbedo, sN, sEmit; float sRough, sMetal, sAO, gSun;
`;
const TRI_GLSL = /* glsl */`
varying vec3 vOPos; flat varying mat3 vO2W;
vec3 bdTriW(vec3 n) { vec3 w = abs(n); w *= w; w *= w; return w / (w.x + w.y + w.z); }
// Three-way projected tap of a packed normal texture. xyz = slope in object space, w = height; the mask comes back in 'mask'.
vec4 bdTri(sampler2D t, vec3 p, vec3 w, out float mask) {
  vec4 a = texture2D(t, p.zy), b = texture2D(t, p.xz), c = texture2D(t, p.xy);
  vec2 x = (a.xy * 2.0 - 1.0) * w.x, y = (b.xy * 2.0 - 1.0) * w.y, z = (c.xy * 2.0 - 1.0) * w.z;
  mask = a.w * w.x + b.w * w.y + c.w * w.z;
  return vec4(y.x + z.x, x.y + z.y, x.x + y.y, a.z * w.x + b.z * w.y + c.z * w.z);
}
vec4 bdTriRaw(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }
`;

// Light the sun throws through (and off) moving water. Applied to every lit material near uWaterY.
const CAUSTIC_LIGHT = /* glsl */`
#if NUM_DIR_LIGHTS > 0 && defined(RE_Direct)
{ float dw = uWaterY - vWPos.y;
  if (dw > -2.6 && dw < 14.0) {
    vec3 Lw = directionalLights[0].color, nW = transformDirectionByInverseViewMatrix(normal, viewMatrix);
    if (dw > 0.0) {
      vec2 q = vWPos.xz + uSunDir.xz / max(uSunDir.y, 0.25) * dw;
      float k = bdCaustic(q) * smoothstep(0.0, 0.35, dw) * exp(-dw * 0.13) * (0.25 + max(dot(nW, uSunDir), 0.0)) * gSun;
      reflectedLight.directDiffuse *= 0.75 * exp(-dw * vec3(0.20, 0.07, 0.06));
      reflectedLight.directDiffuse += Lw * k * 0.75 * BRDF_Lambert(diffuseColor.rgb);
    } else {
      vec3 up = vec3(uSunDir.x, -uSunDir.y, uSunDir.z);            // where the sun appears to be, seen in the water
      float k = bdCaustic(vWPos.xz * 1.4 - up.xz / up.y * dw) * max(dot(nW, normalize(up)) * 0.8 + 0.2, 0.0) * exp(dw * 1.15) * (0.3 + 0.7 * gSun);
      reflectedLight.directDiffuse += Lw * k * 0.34 * BRDF_Lambert(diffuseColor.rgb);
    }
  }
}
#endif
`;

const NEAR_LINE = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';

function lightsChunk() {
  const src = THREE.ShaderChunk.lights_fragment_begin;
  if (!src.includes(NEAR_LINE)) return src;                        // a different three.js: keep its own shadows
  return src.replace(NEAR_LINE, 'bdSunVisible( directionalShadowMap[ i ], directionalLightShadow, vDirectionalShadowCoord[ i ] )');
}
// The environment is warm haze, right for chrome but wrong for shade: skylight on sand should be teal-grey, so only its diffuse part is cooled.
const mapsChunk = () => THREE.ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', 'irradiance += getIBLIrradiance( geometryNormal ) * vec3(0.62, 0.74, 0.92);');
const VISIBLE = /* glsl */`
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
#if defined(SHADOWMAP_TYPE_PCF)
float bdSunVisible(sampler2DShadow m, DirectionalLightShadow s, vec4 c) { gSun = bdSunShadow(m, s, c); return gSun; }
#else
float bdSunVisible(sampler2D m, DirectionalLightShadow s, vec4 c) { gSun = getShadow(m, s.shadowMapSize, s.shadowIntensity, s.shadowBias, s.shadowRadius, c); return gSun; }
#endif
#endif
`;

/**
 * Patches a built-in material. `spec`:
 *   key       cache key; two materials with the same key must produce the same shader text
 *   uniforms  extra uniform objects
 *   object    true: gives the surface code vOPos (object-space metres) and vO2W (object to world rotation)
 *   vPars, vNormal, vBegin   vertex code: declarations, after `objectNormal`, after `transformed`
 *   fPars     fragment declarations
 *   surface   fragment code that edits sAlbedo, sRough, sMetal, sN (world), sAO, sEmit
 *   light     fragment code after all lights: may edit reflectedLight; gSun is 0 in shadow, 1 in sun
 */
export function patch(material, spec = {}) {
  if (material.userData.bdPatched) return material;
  material.userData.bdPatched = true;
  const before = material.onBeforeCompile, beforeKey = material.customProgramCacheKey();
  const own = Object.prototype.hasOwnProperty.call(material, 'onBeforeCompile');
  const uniforms = { ...DUST_UNIFORMS, tCaustic: fx.tCaustic, tFar: fx.tFar, uFarM: fx.uFarM, uFarOn: fx.uFarOn, ...spec.uniforms };
  material.onBeforeCompile = (shader, renderer) => {
    if (own) before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const def = `#define BDQ ${look.q}\n`;
    let v = shader.vertexShader, f = shader.fragmentShader;
    const lit = f.includes('#include <lights_fragment_begin>');
    v = def + v.replace('#include <common>', `#include <common>
varying vec3 vWPos; uniform float uTime; uniform vec2 uWind;
${spec.object ? 'varying vec3 vOPos; flat varying mat3 vO2W;' : ''}
${spec.vPars || ''}`);
    if (spec.vNormal) v = v.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${spec.vNormal}`);
    if (spec.vBegin) v = v.replace('#include <begin_vertex>', `#include <begin_vertex>\n${spec.vBegin}`);
    v = v.replace('#include <project_vertex>', `#include <project_vertex>
{ mat4 bdM = modelMatrix;
  #ifdef USE_BATCHING
    bdM = bdM * batchingMatrix;
  #endif
  #ifdef USE_INSTANCING
    bdM = bdM * instanceMatrix;
  #endif
  vWPos = (bdM * vec4(transformed, 1.0)).xyz;
  ${spec.object ? `vec3 bdS = max(vec3(length(bdM[0].xyz), length(bdM[1].xyz), length(bdM[2].xyz)), 1e-5);
  vO2W = mat3(bdM[0].xyz / bdS.x, bdM[1].xyz / bdS.y, bdM[2].xyz / bdS.z);
  vOPos = transformed * bdS;
  #ifdef USE_INSTANCING
    vOPos += vec3(fract(float(gl_InstanceID) * 0.618), fract(float(gl_InstanceID) * 0.324), fract(float(gl_InstanceID) * 0.755)) * 37.0;
  #endif` : ''}
}`);
    f = def + f.replace('#include <common>', `#include <common>\nvarying vec3 vWPos;\n${SURF_PARS}${DUST_GLSL}${lit ? CAUSTIC_GLSL : ''}${spec.object ? TRI_GLSL : ''}\n${spec.fPars || ''}`);
    if (lit) {
      f = f.replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${PCF}${VISIBLE}`);
      f = f.replace('#include <lights_fragment_begin>', `gSun = 1.0;\n${lightsChunk()}`);
      f = f.replace('#include <lights_fragment_maps>', mapsChunk());
      f = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
${spec.surface ? 'reflectedLight.indirectDiffuse *= sAO; reflectedLight.indirectSpecular *= sAO * min(1.0, 0.35 + sAO * 0.65);' : ''}
${spec.light || ''}${CAUSTIC_LIGHT}`);
    }
    if (spec.surface) {
      const std = f.includes('uniform float roughness;');
      f = f.replace('#include <color_fragment>', `#include <color_fragment>
sAlbedo = diffuseColor.rgb; sEmit = vec3(0.0); sAO = 1.0; ${std ? 'sRough = roughness; sMetal = metalness;' : 'sRough = 1.0; sMetal = 0.0;'}
#ifdef FLAT_SHADED
  sN = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
#else
  sN = transformDirectionByInverseViewMatrix(normalize(vNormal), viewMatrix);
  #ifdef DOUBLE_SIDED
    sN *= gl_FrontFacing ? 1.0 : -1.0;
  #endif
#endif
{ ${spec.surface} }
diffuseColor.rgb = sAlbedo;`);
      f = f.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = sRough;');
      f = f.replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = sMetal;');
      f = f.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(sN, 0.0)).xyz);');
      f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sEmit;');
    }
    // Fog goes in before any tone mapping. The clamp also swallows NaN (max returns the other operand), which bloom would smear into black squares.
    f = f.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = min(max(bdFog(gl_FragColor.rgb, vWPos), 0.0), vec3(48.0));');
    f = f.replace('#include <fog_fragment>', '');
    shader.vertexShader = v; shader.fragmentShader = f;
  };
  const key = 'bd:' + (spec.key || 'dust');
  material.customProgramCacheKey = () => `${key}|q${look.q}|${own ? beforeKey : ''}`;
  registry.add(material);
  material.addEventListener('dispose', () => registry.delete(material));
  return material;
}
