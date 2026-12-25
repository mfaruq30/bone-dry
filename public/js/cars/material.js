// The one material for everything built with kit.js: chipped paint over primer over rust, chrome, rubber, wood, lamps.
// All looks come from vertex attributes (see kit.js), so a whole car or a whole refinery is a single draw call.
import * as THREE from 'three';
import { dustify } from '../render/materials.js';

let grunge = null;
/** Tileable noise shared by every kit material. R blotches, G long vertical streaks, B fine grain, A paint flakes. */
export function grungeTexture(size = 256, seed = 7) {
  if (grunge) return grunge;
  const h = (x, y, s) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7 + seed) * 43758.5453; return n - Math.floor(n); };
  const vn = (u, v, fx, fy, s) => {
    const x = u * fx, y = v * fy, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, e = a * a * (3 - 2 * a), f = b * b * (3 - 2 * b), H = (p, q) => h(p % fx, q % fy, s);
    return (H(i, j) * (1 - e) + H(i + 1, j) * e) * (1 - f) + (H(i, j + 1) * (1 - e) + H(i + 1, j + 1) * e) * f;
  };
  const fbm = (u, v, f, o0 = 0) => { let a = .5, t = 0, n = 0; for (let o = 0; o < 5; o++) { t += a * vn(u, v, f << o, f << o, o + o0); n += a; a *= .5; } return t / n; };
  const flakes = (u, v, f) => {                                    // distance to cell borders: flat chips with crisp rims
    const x = u * f, y = v * f, i = Math.floor(x), j = Math.floor(y); let d1 = 9, d2 = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const p = ((i + a) % f + f) % f, q = ((j + b) % f + f) % f, dx = i + a + h(p, q, 21) - x, dy = j + b + h(p, q, 22) - y, d = Math.hypot(dx, dy);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return Math.min(1, (d2 - d1) * 1.6);
  };
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, k = (y * size + x) * 4;
    d[k] = 255 * THREE.MathUtils.clamp((fbm(u, v, 4) - .5) * 1.7 + .5, 0, 1);
    d[k + 1] = 255 * (vn(u, v, 64, 4, 9) * .65 + vn(u, v, 128, 6, 11) * .35);
    d[k + 2] = 255 * fbm(u, v, 32, 5);
    d[k + 3] = 255 * flakes(u, v, 22);
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return (grunge = t);
}

/** Per-material values the shader reads. Cars own one set each; props can share the default. */
export function kitUniforms({ dust = .5, dirt = [.15, 1.15], team = '#d8cfae' } = {}) {
  return {
    uDust: { value: dust }, uMud: { value: 0 }, uWet: { value: 0 },   // 0..1 layers on top of the paint
    uDirt: { value: new THREE.Vector2(...dirt) },                     // object-space heights where the dirt gradient ends and starts
    uTeam: { value: new THREE.Color(team) },                          // colour of KIND.TEAM parts
    uHeat: { value: 0 }, uBrake: { value: 0 }, uLamp: { value: 1 },   // exhaust glow, tail lamps, head lamps
    uBlur: { value: 0 },                                              // 1 = tyre lugs smear into a smooth band
  };
}

const VERT_PARS = `
attribute vec4 aSurf, aEdge, aKind;
varying vec4 vSurf, vEdge; varying vec3 vOP, vON, vKind; varying float vCar;
uniform float uBlur;`;

// One or two bones per vertex instead of four: a car has rigid parts plus links that stretch between two of them.
const SKIN_BASE = `
#ifdef USE_SKINNING
  mat4 kitBone = getBoneMatrix(skinIndex.x);
  if (skinWeight.y > 0.) kitBone = kitBone * skinWeight.x + getBoneMatrix(skinIndex.y) * skinWeight.y;
#endif`;

const FRAG_PARS = `
uniform sampler2D tG; uniform float uDust, uMud, uWet, uHeat, uBrake, uLamp; uniform vec2 uDirt; uniform vec3 uTeam;
varying vec4 vSurf, vEdge; varying vec3 vOP, vON, vKind; varying float vCar;   // vCar: 1 on cars, 0 on scenery
vec2 kp; float kBare, kRust, kDust, kMud, kGlass, kChip;
bool kIs(float k) { return abs(vKind.x - k) < .5; }
float kHeight(vec2 p) { vec4 t = texture2D(tG, p * 1.15); return t.r * .75 + t.b * .25; }`;

const FRAG_COLOR = `
{
  vec3 an = abs(vON), q = vOP + vKind.z * vec3(3.17, 1.73, 2.41);
  kp = an.x > max(an.y, an.z) ? q.zy : an.y > an.z ? q.xz : q.xy;
  vec4 g1 = texture2D(tG, kp * .55), g2 = texture2D(tG, kp * 2.3 + .37);
  float wear = vSurf.z, met = step(.5, vSurf.y), up = clamp(vON.y, 0., 1.), side = 1. - an.y;
  bool lampy = kIs(1.) || kIs(2.); kGlass = float(kIs(7.) || lampy); bool turning = kIs(3.) || kIs(4.);
  vec2 ed2 = vEdge.zw - abs(vEdge.xy); float ed = min(ed2.x, ed2.y);
  float hasEdge = step(min(vEdge.z, vEdge.w), 8.);
  float n = g1.r * .62 + g2.b * .38 + (texture2D(tG, kp.yx * .083 + .21).r - .5) * .22;      // slow drift: some areas rot more, and the tile never shows

  // base coat: the player's colour, wood grain, or the part's own paint, each panel a slightly different batch
  vec3 base = kIs(5.) ? uTeam * vColor.rgb : vColor.rgb;
  base *= .86 + .28 * vKind.z;
  if (kIs(6.)) { float gr = texture2D(tG, vec2(kp.y * .9, kp.x * .22) + vKind.z).g; base *= .45 + 1.05 * gr; base = mix(base, vec3(.36, .33, .29), .45 * up * g1.r); }
  base *= .80 + .40 * g1.r;
  float lum = dot(base, vec3(.3, .6, .1));
  base = mix(base, mix(vec3(lum), base, .72) * 1.35 + .015, up * (1. - met) * (1. - kGlass) * smoothstep(.35, .75, g1.r) * .55);   // sun bleach

  // chips: noise eats inwards from every panel edge, with a primer rim round bare metal
  float bite = (n - .44) * .19 * (.35 + wear) + (g2.a - .5) * .012;
  float chipA = hasEdge * (1. - smoothstep(-.002, .004, ed - bite)), chipB = hasEdge * (1. - smoothstep(-.002, .004, ed - bite - .010));
  float th = .80 - wear * .20 + (g2.a - .5) * .05;                                          // loose flakes away from the edges
  chipA = max(chipA, smoothstep(th, th + .012, n)); chipB = max(chipB, smoothstep(th - .022, th - .010, n));
  float worn = smoothstep(.02, .22, wear) * (1. - kGlass);
  chipA *= worn; chipB *= worn; kChip = chipA;
  kBare = chipA * smoothstep(.56, .66, g2.r) * (1. - met) * .85 * (1. - .75 * smoothstep(.80, .92, wear));                              // rubbed bright
  kRust = chipA * (1. - kBare) * (kIs(6.) ? .15 : 1.);
  float seam = (1. - smoothstep(.003, .010, abs(ed - .052))) * hasEdge * step(.11, min(vEdge.z, vEdge.w)) * (1. - met * .5) * step(.05, wear) * (kIs(6.) ? 0. : 1.);
  float stain = hasEdge * exp(-max(ed, 0.) * 16.) * worn * (.35 + .65 * g2.r);               // rust bleeding out of the joints
  float drip = side * smoothstep(.55, .85, texture2D(tG, vec2(kp.x * 1.1, kp.y * .32)).g) * smoothstep(.42, .7, g1.r) * worn;

  vec3 rust = mix(vec3(.075, .022, .009), vec3(.36, .125, .036), g2.b * .75 + g1.a * .25);
  vec3 primer = vec3(.23, .115, .075) * (.8 + .4 * g2.b);
  vec3 c = base;
  c = mix(c, primer, chipB * (1. - met) * .85);
  c = mix(c, rust * .85, clamp(stain * .75 + drip * .55, 0., .8) * mix(.8, .6, met));
  c = mix(c, rust, kRust * mix(.95, .75, met));
  c = mix(c, vec3(.40, .385, .37), kBare);
  c *= 1. - .72 * seam;

  // tempered exhaust steel: straw, purple, blue, then soot at the mouth
  float heat = vKind.y;
  if (heat > .01) { float t = clamp(heat + (g1.r - .5) * .3, 0., 1.);
    vec3 tint = mix(vec3(1.), vec3(1.05, .76, .38), smoothstep(.05, .30, t)); tint = mix(tint, vec3(.60, .36, .58), smoothstep(.30, .52, t)); tint = mix(tint, vec3(.34, .46, .78), smoothstep(.50, .70, t)); tint = mix(tint, vec3(.10, .09, .085), smoothstep(.78, 1., t));
    c *= tint; }

  // dirt: thrown up the sides from the wheels, settled on flat tops, packed into corners
  float low = turning ? .22 : (1. - smoothstep(uDirt.x, uDirt.y, vOP.y + (g1.r - .5) * .55));
  float top = turning ? 0. : up * up;
  float cav = (1. - vSurf.w);
  kDust = clamp(low * .95 + top * .42 * smoothstep(.35, .75, g1.r + g2.b * .25) + cav * .35, 0., 1.) * uDust * 1.45;
  kDust *= smoothstep(.12, .62, g1.r * .6 + g2.b * .4 + low * .25) * (1. - kGlass * .85);
  kDust = clamp(kDust, 0., .86) * mix(1., .30 + .55 * smoothstep(.25, .6, vSurf.x), met);              // polished metal sheds it
  c = mix(c, vec3(.42, .265, .14) * (.75 + .5 * g2.b), kDust);
  float oil = (1. - low) * met * smoothstep(.62, .9, g1.b * .8 + cav * .7) * .5; c *= 1. - oil * (1. - kGlass);   // greasy corners on bare metal
  kMud = smoothstep(.48, .55, n * .8 + low * .55 + .12 * g2.a - (1. - uMud) * .8) * step(.004, uMud) * (1. - kGlass);
  c = mix(c, vec3(.060, .038, .023) * (.8 + .5 * g2.b), kMud);
  c *= 1. - .35 * uWet * (1. - met);
  c *= mix(.30, 1., vSurf.w);
  diffuseColor.rgb = c;
}`;

const FRAG_ROUGH = `
float roughnessFactor = vSurf.x * (.78 + .44 * texture2D(tG, kp * .9).g);
roughnessFactor = mix(roughnessFactor, .92, kRust); roughnessFactor = mix(roughnessFactor, .38, kBare);
roughnessFactor = mix(roughnessFactor, .96, kDust); roughnessFactor = mix(roughnessFactor, .26, max(kMud, uWet * .8 * (1. - kDust)));
roughnessFactor = clamp(roughnessFactor + .25 * vKind.y * vKind.y, .06, 1.);`;

const FRAG_METAL = `
float metalnessFactor = mix(vSurf.y, 0., kRust * .85);
metalnessFactor = mix(metalnessFactor, 1., kBare) * (1. - kDust) * (1. - kMud);`;

// Bump from the same noise: orange-peel paint, hammered panels, lifted flakes. Sampled at offset points, never as dFdx of a mask.
const FRAG_NORMAL = `
{ vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1), h0 = kHeight(kp);
  vec3 gr = sign(det) * ((kHeight(kp + dFdx(kp)) - h0) * r1 + (kHeight(kp + dFdy(kp)) - h0) * r2) * (.010 + .016 * kRust + .02 * kMud) * (1. - kGlass);
  normal = normalize(abs(det) * normal - gr); }`;

const FRAG_GLOW = `
if (kIs(1.)) totalEmissiveRadiance += vColor.rgb * uLamp * 3.2 * (1. - .6 * kDust);
if (kIs(2.)) totalEmissiveRadiance += vColor.rgb * (.55 + 6.5 * uBrake) * (1. - .5 * kDust);
if (vCar > .5) {                                                   // low sun wraps round the edges of a car: spikes, pipes and cages light up when you drive towards it
  vec3 V = normalize(vViewPosition), S = (viewMatrix * vec4(uSunDir, 0.)).xyz; float fr = pow(1. - clamp(dot(normal, V), 0., 1.), 4.6), into = smoothstep(-.1, .9, -dot(V, S));
  totalEmissiveRadiance += uSunColor * vec3(1., .66, .38) * fr * (.05 + 1.0 * into * smoothstep(-.6, .5, dot(normal, S))) * (1. - .55 * kDust) * (1. - kGlass);
}
{ float hot = vKind.y * uHeat; totalEmissiveRadiance += vec3(3.4, .62, .08) * hot * hot * hot; }`;

/**
 * Material for geometry made by Kit.build(). Dust fog included. Share one instance between all static props.
 * @param {{ uniforms?: object, dust?: number, dirt?: [number, number], team?: string }} [opts]
 *   dirt = object-space heights (m) where dirt is full and where it ends; use e.g. [0, 3] for a crane or a tank.
 * @returns {THREE.MeshStandardMaterial} userData.u holds the live uniforms
 */
export function kitMaterial({ uniforms, ...look } = {}) {
  const u = uniforms || kitUniforms(look), m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { tG: { value: grungeTexture() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vSurf = aSurf; vEdge = aEdge; vOP = position; vON = normal; vKind = vec3(aKind.x, aKind.y / 255., aKind.z / 255.);
        if (abs(aKind.x - 3.) < .5) { objectNormal = normalize(mix(objectNormal, vec3(0., aEdge.x, aEdge.y) + vec3(objectNormal.x, 0., 0.) * .5, uBlur * step(.01, abs(aEdge.x) + abs(aEdge.y)))); vSurf.w = mix(vSurf.w, .62, uBlur); vEdge = vec4(0., 0., 9., 9.); }`)
      .replace('#include <skinbase_vertex>', SKIN_BASE + '\n#ifdef USE_SKINNING\n  vCar = 1.;\n#else\n  vCar = 0.;\n#endif')
      .replace('#include <skinnormal_vertex>', `#ifdef USE_SKINNING\nobjectNormal = mat3(kitBone) * objectNormal;\n#endif`)
      .replace('#include <skinning_vertex>', `#ifdef USE_SKINNING\ntransformed = (kitBone * vec4(transformed, 1.)).xyz;\n#endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', FRAG_COLOR).replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', FRAG_METAL).replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', FRAG_GLOW);
  };
  m.customProgramCacheKey = () => 'bonedry-kit';
  return dustify(m);
}
