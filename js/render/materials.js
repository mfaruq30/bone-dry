// Every surface in the game. All of these carry the dust fog, the sun shadows and the water light, can be shared
// between meshes and views, and work on Mesh and InstancedMesh, with or without vertex colours.
// Patterns follow the object (not the world), so rolling and swinging things keep their cracks and rust in place.
import * as THREE from 'three';
import { shared } from './shared.js';
import { tex } from './noise.js';
import { patch } from './dust.js';

export { makeTerrainMaterial, makeSurfaceTexture, makeRoadTexture } from './terrain-material.js';
export { makeWater, makeFire } from './water.js';
export { fx } from './dust.js';                                     // engine-written uniforms, for zone files that write their own effect shaders

const u = (value) => ({ value });
const T = { get rock() { return { tRock: u(tex('rock')) }; }, get metal() { return { tMetal: u(tex('metal')), tRust: u(tex('rust')) }; }, get sand() { return { tSand: u(tex('sand')) }; } };
const SAND = 'vec3(0.50, 0.245, 0.095)';

// Shared opening of the object-space surfaces: position, facing and triplanar weights in object space.
const OBJ = /* glsl */`
vec3 No = normalize(sN * vO2W), Wt = bdTriW(No), Po = vOPos; vec3 Nw = sN;
float grime = texture2D(tNoise, vWPos.xz * 0.19 + vWPos.y * 0.13).r;
`;
// Wind-blown sand settles on whatever faces up.
const settle = (amount) => /* glsl */`
{ float up = smoothstep(0.60, 0.95, sN.y + (grime - 0.5) * 0.55) * ${amount.toFixed(3)};
  sAlbedo = mix(sAlbedo, ${SAND} * (0.75 + 0.5 * grime), up); sRough = mix(sRough, 0.96, up); sMetal *= 1.0 - up; }
`;
const WET = /* glsl */`
{ float wet = 1.0 - smoothstep(0.05, 0.75, vWPos.y - uWaterY + (grime - 0.5) * 0.7); sAlbedo *= mix(1.0, 0.45, wet); sRough = mix(sRough, 0.28, wet * 0.8); }
`;

/** Adds height and distance dust fog, soft sun shadows and water caustics to any built-in lit material. Returns the same material. */
export function dustify(material) { return patch(material, { key: 'dust' }); }

/**
 * Cracked triplanar rock (effect 2).
 * @param {{ color?: THREE.ColorRepresentation, scale?: number, crack?: number, strata?: number }} o
 *   scale: size of the features (1 = 1.5 m plates; use 3-6 for cliffs). crack: 0..1.5 depth. strata: 0..1 horizontal colour bands; above 0 the stone itself is bedded too (cliffs, mesas).
 */
export function makeRock({ color = '#a8714a', scale = 1, crack = 1, strata = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.92 }); m.name = 'rock';
  return patch(m, {
    key: 'rock', object: true, uniforms: { ...T.rock, tSide: u(tex(strata > 0 ? 'cliff' : 'rock')), uRock: u(new THREE.Vector3(1 / scale, crack, strata)) },
    fPars: /* glsl */`uniform sampler2D tRock, tSide; uniform vec3 uRock;
// bdTri with bedded stone on the upright faces and cracked stone on the flat ones.
vec4 bdBeds(vec3 p, vec3 w, out float mask) {
  vec4 a = texture2D(tSide, p.zy), b = texture2D(tRock, p.xz), c = texture2D(tSide, p.xy);
  vec2 x = (a.xy * 2.0 - 1.0) * w.x, y = (b.xy * 2.0 - 1.0) * w.y, z = (c.xy * 2.0 - 1.0) * w.z;
  mask = a.w * w.x + b.w * w.y + c.w * w.z; return vec4(y.x + z.x, x.y + z.y, x.x + y.y, a.z * w.x + b.z * w.y + c.z * w.z);
}`,
    surface: OBJ + /* glsl */`
vec3 q = Po * uRock.x; float m1, m2 = 0.0;
vec4 a = bdBeds(q * 0.155, Wt, m1);
#if BDQ > 0
  vec4 b = bdTri(tRock, q * 0.61 + 0.37, Wt, m2);
#else
  vec4 b = vec4(0.0, 0.0, 0.0, 0.5);
#endif
float h = clamp((a.w * 0.66 + b.w * 0.34 - 0.22) * 1.55, 0.0, 1.0), ck = max(m1, m2 * 0.6) * min(uRock.y, 1.0);
sN = normalize(vO2W * (No + (a.xyz * 1.30 + b.xyz * 0.75) * uRock.y));
vec4 blot = bdTriRaw(tNoise, q * 0.031, Wt);
sAlbedo *= (0.50 + 0.85 * h) * (0.70 + 0.60 * blot.r);
sAlbedo = mix(sAlbedo, sAlbedo * vec3(0.72, 0.80, 0.90), smoothstep(0.5, 0.75, blot.g));
if (uRock.z > 0.0) {
  float lay = vWPos.y * 0.09 * uRock.x * 3.0 + blot.r * 0.9; vec2 bd = texture2D(tNoise, vec2(lay * 0.37, 0.37)).rg;
  vec3 warm = mix(vec3(0.62, 0.42, 0.34), vec3(1.35, 1.18, 1.0), smoothstep(0.32, 0.66, bd.r));
  sAlbedo *= mix(vec3(1.0), warm, uRock.z);
  sN = normalize(sN + vec3(0.0, (texture2D(tNoise, vec2(lay * 1.9, 0.71)).g - 0.5) * 0.9 * uRock.z, 0.0));
}
sAlbedo *= 1.0 - ck * 0.82; sAO = clamp(0.48 + h * 0.75 - ck * 0.45, 0.0, 1.0); sRough = 0.80 + 0.18 * h;
` + settle(0.62) + WET,
  });
}

/**
 * Chrome that rusts (effect 3): one roughness and metalness split drives both.
 * @param {{ chrome?: number, rust?: number, color?: THREE.ColorRepresentation }} o  chrome 0 = dull steel, 1 = mirror. rust 0..1 = share of the surface eaten.
 */
export function makeMetal({ chrome = 0.4, rust = 0.4, color = '#c9c4ba' } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 1 }); m.name = 'metal';
  return patch(m, {
    key: 'metal', object: true, uniforms: { ...T.metal, uMetal: u(new THREE.Vector2(chrome, rust)) }, fPars: 'uniform sampler2D tMetal, tRust; uniform vec2 uMetal;',
    surface: OBJ + /* glsl */`
vec4 a = bdTriRaw(tMetal, Po * 0.55, Wt), b = bdTriRaw(tMetal, Po * 2.3 + 0.2, Wt);
float field = a.r * 0.62 + b.r * 0.24 + b.a * 0.14, edge = 1.0 - uMetal.y;
float th = mix(0.24, 0.80, edge); if (uMetal.y < 0.01) th = 2.0; if (uMetal.y > 0.99) th = -1.0;
float rs = smoothstep(th - 0.025, th + 0.035, field), halo = smoothstep(th - 0.13, th, field) * (1.0 - rs);
float polish = uMetal.x * (1.0 - 0.45 * halo);
vec3 steel = sAlbedo * mix((0.24 + 0.26 * a.b) * (0.7 + 0.6 * b.r), 0.98, polish);
steel = mix(steel, steel * vec3(0.46, 0.27, 0.15), halo * 0.9);                 // heat and rust stain around each patch
sRough = mix(mix(0.42 + 0.26 * b.a, 0.075, polish) + a.g * 0.22, 0.90 + 0.08 * b.a, rs);
vec3 ox = mix(vec3(0.085, 0.028, 0.014), vec3(0.330, 0.112, 0.038), smoothstep(0.28, 0.80, b.a * 0.25 + a.a * 0.25 + b.r * 0.5));
ox = mix(ox, vec3(0.045, 0.022, 0.016), smoothstep(0.58, 0.80, a.r) * 0.75);
sAlbedo = mix(steel, ox, rs); sMetal = mix(0.96, 0.04, rs);
float fl; vec3 rel = bdTri(tRust, Po * 1.7, Wt, fl).xyz; sAlbedo *= mix(1.0, 0.72 + 0.56 * fl, rs);
sN = normalize(vO2W * (No + rel * (0.75 * rs + 0.05 * (1.0 - polish) + 0.35 * halo)));
sAO = 1.0 - 0.35 * rs * (1.0 - b.a);
` + settle(0.30),
  });
}

/**
 * Sprayed car or sign paint: clear top coat, chips down to primer and steel, rust creeping from the chips.
 * @param {{ color?: THREE.ColorRepresentation, wear?: number }} o  wear 0 = fresh, 1 = nearly bare
 */
export function makePaint({ color = '#8f1d14', wear = 0.35 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.42 }); m.name = 'paint';
  return patch(m, {
    key: 'paint', object: true, uniforms: { ...T.metal, uWear: u(wear) }, fPars: 'uniform sampler2D tMetal; uniform float uWear;',
    surface: OBJ + /* glsl */`
vec4 a = bdTriRaw(tMetal, Po * 0.62, Wt), b = bdTriRaw(tMetal, Po * 2.9 + 0.13, Wt);
float f = a.r * 0.52 + b.r * 0.30 + b.a * 0.18, th = mix(0.98, 0.36, uWear);
float chip = smoothstep(th, th + 0.018, f), primer = smoothstep(th - 0.045, th - 0.03, f) * (1.0 - chip), rs = chip * smoothstep(0.40, 0.62, b.a * 0.5 + a.a * 0.5);
float sun = smoothstep(0.2, 1.0, Nw.y) * (0.25 + 0.5 * uWear);                    // tops fade first
float lum = dot(sAlbedo, vec3(0.3, 0.6, 0.1));
vec3 pt = mix(sAlbedo, mix(vec3(lum), vec3(0.42, 0.33, 0.24), 0.35) * 0.9 + sAlbedo * 0.45, sun * 0.55) * (0.82 + 0.36 * a.b);
pt *= 1.0 - 0.30 * smoothstep(0.45, 0.75, grime) * (0.4 + uWear);
vec3 bare = mix(vec3(0.42, 0.40, 0.37), vec3(0.24, 0.075, 0.022) * (0.6 + 0.9 * b.a), rs);
sAlbedo = mix(mix(pt, vec3(0.30, 0.255, 0.21), primer * 0.85), bare, chip);
sMetal = chip * (1.0 - rs) * 0.9; sRough = mix(0.30 + 0.30 * uWear + 0.20 * a.g + 0.12 * grime, mix(0.38, 0.92, rs), chip); sAO = 1.0 - 0.25 * chip * rs;
` + settle(0.22),
  });
}

/** Sun-greyed timber. Grain runs along the object's longest local axis when that is x (planks) or y (posts). */
export function makeWood({ color = '#8a6a4a' } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.88 }); m.name = 'wood';
  return patch(m, {
    key: 'wood', object: true, fPars: '',
    surface: OBJ + /* glsl */`
// Grain follows y on upright faces and x on flat ones: right for posts and for planks lying down.
vec2 gv = Wt.y > 0.5 ? vec2(Po.x, Po.z) : vec2(Po.y, Wt.x > Wt.z ? Po.z : Po.x);
float board = floor(gv.y / 0.24), tone = fract(sin(board * 91.7) * 437.5);
vec4 g1 = texture2D(tNoise, vec2(gv.x * 0.055 + tone, gv.y * 1.9)), g2 = texture2D(tNoise, vec2(gv.x * 0.21 + tone * 3.0, gv.y * 7.3));
float line = abs(fract(gv.y / 0.24) - 0.5) * 2.0, gap = smoothstep(0.93, 0.985, line);
float grain = g1.r * 0.55 + g2.g * 0.45, split = smoothstep(0.66, 0.74, g2.r * 0.6 + g1.a * 0.4);
sAlbedo *= (0.52 + 0.90 * grain) * (0.78 + 0.44 * tone);
sAlbedo = mix(sAlbedo, vec3(dot(sAlbedo, vec3(0.34))) * vec3(1.10, 1.04, 0.96), 0.45 * smoothstep(0.35, 0.7, g1.g));   // silvered by the sun
sAlbedo *= 1.0 - 0.62 * split; sAlbedo *= 1.0 - 0.75 * gap; sAO = 1.0 - 0.5 * max(gap, split * 0.7); sRough = 0.80 + 0.18 * grain;
` + settle(0.42) + WET,
  });
}

/** Perished black rubber with dust ground into it. */
export function makeRubber() {
  const m = new THREE.MeshStandardMaterial({ color: '#22201f', roughness: 0.86 }); m.name = 'rubber';
  return patch(m, {
    key: 'rubber', object: true, uniforms: T.metal, fPars: 'uniform sampler2D tMetal;',
    surface: OBJ + /* glsl */`
vec4 a = bdTriRaw(tMetal, Po * 1.1, Wt); float dst = smoothstep(0.44, 0.74, a.r * 0.6 + a.a * 0.4);
sAlbedo = mix(sAlbedo * (0.7 + 0.6 * a.a), vec3(0.20, 0.115, 0.058), dst * 0.52); sRough = 0.72 + 0.24 * dst;
` + settle(0.35),
  });
}

/** Stained, cracked, sand-blasted concrete. */
export function makeConcrete({ color = '#a39a8c' } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.93 }); m.name = 'concrete';
  return patch(m, {
    key: 'concrete', object: true, uniforms: { ...T.rock, ...T.metal }, fPars: 'uniform sampler2D tRock; uniform sampler2D tMetal;',
    surface: OBJ + /* glsl */`
float ck; vec4 a = bdTri(tRock, Po * 0.17, Wt, ck); vec4 p = bdTriRaw(tMetal, Po * 0.9, Wt), l = bdTriRaw(tNoise, Po * 0.06, Wt);
float hair = smoothstep(0.35, 1.0, ck) * 0.75, pits = smoothstep(0.70, 0.82, p.a);
float run = texture2D(tNoise, vec2((Po.x + Po.z) * 0.33, Po.y * 0.028)).g * (1.0 - Wt.y);        // rain streaks
sAlbedo *= (0.70 + 0.60 * l.r) * (0.86 + 0.28 * p.a); sAlbedo = mix(sAlbedo, sAlbedo * vec3(0.55, 0.45, 0.36), smoothstep(0.50, 0.75, run) * 0.50);
sAlbedo *= 1.0 - 0.72 * hair; sAlbedo *= 1.0 - 0.45 * pits; sAO = 1.0 - 0.5 * max(hair, pits);
sN = normalize(vO2W * (No + a.xyz * 0.16 * hair)); sRough = 0.88 + 0.1 * p.a;
` + settle(0.55) + WET,
  });
}

const WIND = /* glsl */`
uniform vec4 uFlag;
varying float vFold; varying vec2 vFlagUv;
// Travelling folds that grow from the pole (uv.x = 0) to the free edge. Returns offset along the normal, sag along y.
vec3 bdFlutter(vec2 q, float seed) {
  float t = uTime * (3.2 + 2.4 * length(uWind)) + seed, a = pow(clamp(q.x, 0.0, 1.0), 0.8) * (0.55 + 0.6 * length(uWind));
  float w = sin(q.x * 7.5 - t * 1.9 + q.y * 1.6) * 0.62 + sin(q.x * 13.0 - t * 2.9 - q.y * 2.2 + 1.3) * 0.25 + sin(q.y * 5.0 + t * 0.9) * 0.18;
  return vec3(-0.10 * a * a, -0.10 * a * (1.0 + 0.4 * sin(t * 0.7)), w * a * 0.30);
}
float bdSeed() { vec4 o = modelMatrix[3];
  #ifdef USE_INSTANCING
    o += instanceMatrix[3];
  #endif
  return dot(o.xyz, vec3(1.7, 0.9, 2.3)); }
`;
const FLAP = 'float bdA2 = uFlag.x; vec3 bdF = bdFlutter(uv, bdSeed()); transformed += vec3(bdF.x, bdF.y, bdF.z) * bdA2; vFold = bdF.z; vFlagUv = uv;';

/**
 * Back-lit flag or awning (effect 6). Use on a PlaneGeometry with a few segments (12 x 6 is enough): uv.x = 0 is the pole edge, x 0..1 flies in the wind.
 * Hang it with rotation.z for banners. Shadows follow the wind by themselves.
 * @param {{ color?: THREE.ColorRepresentation, stripe?: THREE.ColorRepresentation|null, flutter?: number }} o  flutter: metres of travel at the free edge (default 1; use about half the flag's width)
 */
export function makeCloth({ color = '#c2401c', stripe = null, flutter = 1 } = {}) {
  const uniforms = { ...T.sand, uFlag: u(new THREE.Vector4(flutter, stripe ? 1 : 0, 0, 0)), uStripe: u(new THREE.Color(stripe || color)) };
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.5 }); m.name = 'cloth';
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: shared.uTime, uWind: shared.uWind, uFlag: uniforms.uFlag });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime; uniform vec2 uWind;\n${WIND}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FLAP}`);
  };
  depth.customProgramCacheKey = () => 'bd:cloth-depth';
  patch(m, {
    key: 'cloth', uniforms, vPars: WIND,
    vNormal: /* glsl */`{ float s0 = bdSeed(), e = 0.02; vec3 c0 = bdFlutter(uv, s0); float dx = bdFlutter(uv + vec2(e, 0.0), s0).z - c0.z, dy = bdFlutter(uv + vec2(0.0, e), s0).z - c0.z;
objectNormal = normalize(objectNormal + vec3(-dx, -dy, 0.0) / e * 0.42); }`,
    vBegin: FLAP,
    fPars: 'uniform sampler2D tSand; uniform vec4 uFlag; uniform vec3 uStripe; varying float vFold; varying vec2 vFlagUv;',
    surface: /* glsl */`
vec4 n1 = texture2D(tNoise, vFlagUv * vec2(0.9, 0.7)), n2 = texture2D(tNoise, vFlagUv * 4.0 + 0.3);
float fray = (n2.r - 0.5) * 0.10 + (n1.g - 0.5) * 0.10;
if (vFlagUv.x > 0.965 + fray || vFlagUv.y < 0.02 + fray * 0.4) discard;                       // torn free edge
if (n1.a * 0.6 + n2.a * 0.4 > 0.735 && vFlagUv.x > 0.35) discard;                             // moth holes
float band = uFlag.y * step(0.5, fract(vFlagUv.y * 2.5 + 0.25 + (n1.r - 0.5) * 0.02));
vec3 dye = mix(sAlbedo, uStripe * sAlbedo / max(diffuse, vec3(0.02)), band);
float weave = texture2D(tSand, vFlagUv * 22.0).a;
sAlbedo = dye * (0.72 + 0.42 * n1.r) * (0.86 + 0.28 * weave); 
sAlbedo *= mix(vec3(1.0), vec3(0.66, 0.54, 0.44), smoothstep(0.42, 0.85, n1.g));              // sun and dust stain it darker, never in another colour
 sRough = 0.92;`,
    light: /* glsl */`
#if NUM_DIR_LIGHTS > 0
{ // Sunlight through the weave: strongest looking at the sun through the cloth, richer in colour, thinner where folds stretch.
  float back = max(-dot(sN, uSunDir), 0.0), look = pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 3.0);
  float thin = 0.72 + 0.55 * abs(vFold) + 0.25 * (texture2D(tSand, vFlagUv * 22.0).a - 0.5);
  vec3 through = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(0.72)) * diffuseColor.rgb / (dot(diffuseColor.rgb, vec3(0.33)) + 0.08);
  float vis = mix(gSun, 1.0, 0.75);                                                          // the cloth's own shadow must not switch the glow off
  reflectedLight.directDiffuse += directionalLights[0].color * through * (back * 0.52 + look * 0.42) * thin * vis * 0.42;
}
#endif`,
  });
  // The mesh is only known when it is first drawn: give it the matching shadow material then.
  m.onBeforeRender = (r, s, c, g, object) => { if (!object.customDepthMaterial) object.customDepthMaterial = depth; };
  m.addEventListener('dispose', () => depth.dispose());
  return m;
}

/** Dark forged iron with a hot Fresnel edge (effect 9). */
export function makeSpike({ color = '#2c2725' } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.46, metalness: 0.85 }); m.name = 'spike';
  return patch(m, {
    key: 'spike', object: true, uniforms: T.metal, fPars: 'uniform sampler2D tMetal;',
    surface: OBJ + /* glsl */`
vec4 a = bdTriRaw(tMetal, Po * 1.4, Wt); float rs = smoothstep(0.42, 0.80, a.r * 0.7 + a.a * 0.3);
sAlbedo = mix(sAlbedo * (0.7 + 0.6 * a.b), vec3(0.105, 0.036, 0.016), rs * 0.75); sRough = mix(0.36 + 0.2 * a.a + a.g * 0.2, 0.9, rs * 0.8); sMetal *= 1.0 - rs * 0.85;
vec3 Ve = normalize(cameraPosition - vWPos); float fr = pow(1.0 - clamp(dot(sN, Ve), 0.0, 1.0), 2.6);
float into = 0.5 - 0.5 * dot(Ve, uSunDir);                                                  // 1 when looking towards the sun
vec3 rim = mix(uFogColor * vec3(0.60, 0.72, 0.95), uSunColor * vec3(1.0, 0.60, 0.30) * 2.6, smoothstep(0.15, 0.85, into) * (0.35 + 0.65 * smoothstep(-0.5, 0.4, dot(sN, uSunDir))));
sEmit += rim * fr * (1.0 - 0.45 * rs);`,
  });
}

/** Unlit HDR colour for lamps, coils and gauges; values above about 1.5 bloom (effect 11). */
export function makeGlow({ color = '#ff7a1c', intensity = 6 } = {}) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) }); m.name = 'glow'; m.toneMapped = false;
  return patch(m, { key: 'glow' });
}
