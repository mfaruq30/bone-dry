// The ground. One material paints all nine surfaces from the baked id grid: sand ripples, tyre-worn road,
// salt plates, cracked mud, wet shores, and layered rock wherever the land is too steep for sand.
import * as THREE from 'three';
import { SURF } from '../sim/surfaces.js';
import { tex } from './noise.js';
import { patch } from './dust.js';

// Linear colours. Two per surface (worn / fresh), mixed by noise, then the detail weights.
//  a, b: colour, rough, ripple (also sun glints), salt plates, mud plates and puddles, stone, wear (road)
const TABLE = [];
TABLE[SURF.tar]   = { a: [0.046, 0.042, 0.040], b: [0.078, 0.066, 0.056], rough: 0.80, ripple: 0.00, salt: 0, mud: 0.00, stone: 0.40, wear: 1.0 };
TABLE[SURF.dirt]  = { a: [0.190, 0.092, 0.045], b: [0.270, 0.135, 0.064], rough: 0.94, ripple: 0.08, salt: 0, mud: 0.00, stone: 0.38, wear: 1.0 };
TABLE[SURF.rock]  = { a: [0.165, 0.108, 0.076], b: [0.255, 0.168, 0.112], rough: 0.88, ripple: 0.00, salt: 0, mud: 0.00, stone: 1.00, wear: 0.6 };
TABLE[SURF.salt]  = { a: [0.760, 0.710, 0.620], b: [0.560, 0.480, 0.390], rough: 0.62, ripple: 0.00, salt: 1, mud: 0.00, stone: 0.10, wear: 0.8 };
TABLE[SURF.sand]  = { a: [0.320, 0.138, 0.058], b: [0.420, 0.192, 0.088], rough: 0.92, ripple: 0.40, salt: 0, mud: 0.00, stone: 0.12, wear: 1.0 };
TABLE[SURF.loose] = { a: [0.570, 0.238, 0.092], b: [0.690, 0.325, 0.150], rough: 0.96, ripple: 1.00, salt: 0, mud: 0.00, stone: 0.05, wear: 0.0 };
TABLE[SURF.mud]   = { a: [0.050, 0.034, 0.018], b: [0.118, 0.080, 0.042], rough: 0.50, ripple: 0.00, salt: 0, mud: 1.00, stone: 0.08, wear: 0.7 };
TABLE[SURF.water] = { a: [0.270, 0.180, 0.098], b: [0.150, 0.105, 0.064], rough: 0.65, ripple: 0.45, salt: 0, mud: 0.00, stone: 0.60, wear: 0.0 };
TABLE[SURF.deep]  = { a: [0.170, 0.125, 0.076], b: [0.090, 0.078, 0.054], rough: 0.70, ripple: 0.60, salt: 0, mud: 0.00, stone: 0.40, wear: 0.0 };

const PARS = /* glsl */`
uniform sampler2D tSurf, tSand, tRock, tCliff, tGravel, tPlates; uniform vec3 uGrid;
uniform vec4 uS0[9], uS1[9], uS2[9];
#ifdef BD_ROAD
  uniform sampler2D tRoad;
#endif
vec4 bdA, bdB, bdC; float sGlint = 0.0, sShine = 1.0;
int bdId(ivec2 c) { return int(texelFetch(tSurf, clamp(c, ivec2(0), ivec2(int(uGrid.y) - 1)), 0).r * 255.0 + 0.5); }
float bdHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.0); }
`;

const SURFACE = /* glsl */`
vec3 P = vWPos; vec2 X = P.xz; float eye = length(P - cameraPosition);
vec3 G = sN;                                                       // shape of the land
vec4 nA = texture2D(tNoise, X * 0.0127), nB = texture2D(tNoise, X * 0.079), nC = texture2D(tNoise, X * 0.57);
vec2 dX = dFdx(X), dY = dFdy(X);

// Which surface: four grid corners around a noise-pushed point, so borders break up instead of showing the grid.
vec2 g = (X / uGrid.x + 0.5) * (uGrid.y - 1.0) + ((nB.rg - 0.5) * 2.6 + (nC.rg - 0.5) * 1.3) * uGrid.z;
vec2 gi = floor(g), gf = g - gi; ivec2 gc = ivec2(gi);
int i0 = bdId(gc), i1 = bdId(gc + ivec2(1, 0)), i2 = bdId(gc + ivec2(0, 1)), i3 = bdId(gc + ivec2(1, 1));
if (i0 == i1 && i1 == i2 && i2 == i3) { bdA = uS0[i0]; bdB = uS1[i0]; bdC = uS2[i0]; }
else {
  vec4 w = vec4((1.0 - gf.x) * (1.0 - gf.y), gf.x * (1.0 - gf.y), (1.0 - gf.x) * gf.y, gf.x * gf.y);
  w = w * w * (0.6 + vec4(nC.b, nC.a, nC.r, nC.g)); w *= w; w /= w.x + w.y + w.z + w.w;
  bdA = uS0[i0] * w.x + uS0[i1] * w.y + uS0[i2] * w.z + uS0[i3] * w.w;
  bdB = uS1[i0] * w.x + uS1[i1] * w.y + uS1[i2] * w.z + uS1[i3] * w.w;
  bdC = uS2[i0] * w.x + uS2[i1] * w.y + uS2[i2] * w.z + uS2[i3] * w.w;
}
float kSalt = bdC.x, kMud = bdC.y, kStone = bdC.z, kWear = bdC.w, kGlint = clamp(bdB.w + bdC.x * 0.7, 0.0, 1.0);
float ripple = bdB.w, puddle = smoothstep(0.55, 1.0, kMud);

float mixAB = smoothstep(0.30, 0.70, nB.r * 0.6 + nA.g * 0.4);
vec3 col = mix(bdA.rgb, bdB.rgb, mixAB); float rough = bdA.w;
vec2 slope = vec2(0.0); float cav = 1.0;

// Wind ripples, two sizes, crests across the wind. They fade on slopes and in the lee of the noise.
const mat2 RT = mat2(0.342, 0.940, -0.940, 0.342), RS = mat2(0.087, 0.996, -0.996, 0.087);
float rip = ripple * smoothstep(0.16, 0.42, nB.a + nA.r * 0.2) * smoothstep(0.62, 0.90, G.y);
if (ripple > 0.02) {
  vec2 U = RT * X, V = RS * X;
  vec4 r1 = textureGrad(tSand, U / 3.1, RT * dX / 3.1, RT * dY / 3.1);
  float calm = 1.0 - 0.75 * smoothstep(30.0, 130.0, eye);            // far ripples would read as wood grain
  slope += ((r1.xy * 2.0 - 1.0) * RT) * rip * 0.95 * calm;
  float hgt = r1.z;
  #if BDQ > 0
    vec4 r2 = textureGrad(tSand, V / 12.7 + 0.37, RS * dX / 12.7, RS * dY / 12.7);
    slope += ((r2.xy * 2.0 - 1.0) * RS) * ripple * 0.42 * smoothstep(0.55, 0.85, G.y) * calm;
    hgt = hgt * 0.62 + r2.z * 0.38;
  #endif
  col *= mix(1.0, 0.82 + hgt * 0.40, rip * calm); cav *= mix(1.0, 0.78 + 0.36 * hgt, rip);
}
// Stones and broken crust.
if (kStone > 0.03) {
  vec4 s1 = textureGrad(tRock, X / 3.1, dX / 3.1, dY / 3.1);
  float ks = kStone * (0.45 + 0.55 * smoothstep(0.35, 0.65, nB.g));
  slope += (s1.xy * 2.0 - 1.0) * ks * 0.85; col *= mix(1.0, 0.55 + s1.z * 1.05, ks) * (1.0 - s1.w * ks * 0.5); cav *= 1.0 - s1.w * ks * 0.45;
}
// Packed road: small stones and hairline cracks pressed into the surface.
float kGravel = kWear * (1.0 - kSalt) * (1.0 - kMud);
#if BDQ > 0
if (kGravel > 0.02) {
  vec4 g1 = textureGrad(tGravel, X / 2.7, dX / 2.7, dY / 2.7);
  slope += (g1.xy * 2.0 - 1.0) * kGravel * 0.80 * (1.0 - smoothstep(18.0, 60.0, eye)); col *= mix(1.0, 0.52 + g1.z * 0.98, kGravel * 0.80); cav *= mix(1.0, 0.70 + 0.45 * g1.z, kGravel);
}
#endif
// Salt: raised pale ridges around flat plates.
if (kSalt > 0.02) {
  vec4 p1 = textureGrad(tPlates, X / 15.0, dX / 15.0, dY / 15.0), p2 = textureGrad(tPlates, X / 4.3 + 0.31, dX / 4.3, dY / 4.3);
  float ridge = 1.0 - smoothstep(0.25, 0.75, p1.z), fine = 1.0 - smoothstep(0.2, 0.6, p2.z);
  slope -= ((p1.xy * 2.0 - 1.0) * 0.55 + (p2.xy * 2.0 - 1.0) * 0.22) * kSalt;
  vec3 plate = mix(bdB.rgb, bdA.rgb, 0.35 + 0.65 * p1.w) * (0.90 + 0.16 * nC.r);
  col = mix(col, mix(plate, vec3(0.88, 0.85, 0.79), clamp(ridge * 0.85 + fine * 0.25, 0.0, 1.0)), kSalt); rough -= 0.12 * kSalt * p1.w;
}
// Mud: dark grooves, curled plates, wet mirrors in the low spots.
if (kMud > 0.05) {
  vec4 m1 = textureGrad(tPlates, X / 5.2, dX / 5.2, dY / 5.2);
  float groove = 1.0 - smoothstep(0.10, 0.62, m1.z);
  float dry = kMud * smoothstep(0.34, 0.60, nB.a * 0.7 + nA.g * 0.3);  // plates where it has dried, smooth silt in between
  slope += (m1.xy * 2.0 - 1.0) * dry * 0.62 + (nC.rg - 0.5) * kMud * 0.35; col *= 1.0 - groove * dry * 0.62; col *= 1.0 + ((m1.w - 0.5) * 0.4 + (nC.a - 0.45) * 0.5) * kMud; cav *= 1.0 - groove * dry * 0.5;
}

// Road wear: polished wheel lines, dust thrown to the crown and the kerb, streaks along the driving direction.
float worn = kWear * smoothstep(0.02, 0.5, kWear);
#ifdef BD_ROAD
if (kWear > 0.02) {
  vec4 rd = texture2D(tRoad, (X / uGrid.x + 0.5) * ((uGrid.y - 1.0) / uGrid.y) + 0.5 / uGrid.y);
  float known = smoothstep(0.55, 1.0, rd.w); worn *= known;         // 0 along the seam where two roads meet: their coordinates do not mix
  if (known > 0.0) {
    float along = atan(rd.z, rd.y) / 6.2831853, a = abs(rd.x);
    vec4 st = textureGrad(tNoise, vec2(rd.x * 1.9, along * 2.0), dX * 0.10, dY * 0.10), st2 = textureGrad(tNoise, vec2(rd.x * 7.0 + 0.3, along * 4.0), dX * 0.35, dY * 0.35);
    float wob = (st.r - 0.5) * 0.16;
    float lane = max(exp(-pow2((a + wob - 0.27) * 9.0)), 0.75 * exp(-pow2((a - wob - 0.52) * 10.0)));
    float tread = lane * (0.55 + 0.75 * st2.g);
    col = mix(col, col * 0.56, tread * worn); rough -= 0.15 * tread * worn; slope *= 1.0 - 0.55 * lane * worn;
    float drift = smoothstep(0.72, 1.10, a + (st.g - 0.5) * 0.30 + (st2.g - 0.5) * 0.22);
    col = mix(col, vec3(0.50, 0.245, 0.095) * (0.8 + 0.4 * st2.r), drift * 0.60 * worn * (1.0 - kSalt) * (1.0 - kMud));
    col *= 1.0 + (st2.r - 0.5) * 0.5 * worn;
  }
}
#endif
// Tar: patches, bleed and hairline cracks.
float tarK = clamp(1.0 - abs(bdA.r - 0.046) * 24.0, 0.0, 1.0) * step(kMud, 0.5);
if (tarK > 0.05) {
  vec4 t1 = textureGrad(tPlates, X / 11.0, dX / 11.0, dY / 11.0);
  col *= mix(1.0, (t1.w > 0.62 ? 0.72 : 1.0) * (1.0 - 0.6 * (1.0 - smoothstep(0.08, 0.26, t1.z))), tarK);
  col = mix(col, vec3(0.42, 0.215, 0.09), tarK * smoothstep(0.46, 0.84, nB.g * 0.45 + nA.r * 0.43 + nC.g * 0.12) * 0.34);
}

// Grain close to the eye, broad colour drift far away.
#if BDQ > 0
  float near = 1.0 - smoothstep(6.0, 46.0, eye);
  if (near > 0.0) { vec4 gr = textureGrad(tSand, X / 0.83, dX / 0.83, dY / 0.83); col *= 1.0 + (gr.w - 0.5) * 0.55 * near; }
#endif
col *= 0.80 + 0.40 * nA.r; col = mix(col, col * vec3(1.06, 0.92, 0.80), smoothstep(0.45, 0.7, nA.g));

// Too steep for sand: bare layered rock, projected from the side, with sand caught on the ledges.
float cliff = 1.0 - smoothstep(0.58, 0.80, G.y + (nB.g - 0.5) * 0.12);
if (cliff > 0.0) {
  vec2 aw = abs(G.xz); aw = aw * aw; aw /= aw.x + aw.y + 1e-4;
  float flute = (texture2D(tNoise, vec2(dot(X, vec2(0.031, 0.027)), P.y * 0.004)).g - 0.5);          // rain-cut gullies running down the face
  vec2 bend = vec2(0.0, (nA.r - 0.5) * 9.0);                       // beds rise and dip instead of running level round the whole map
  vec4 cx = texture2D(tCliff, (P.zy + bend) * vec2(0.062, 0.055)), cz = texture2D(tCliff, (P.xy + bend) * vec2(0.062, 0.055) + 0.41);
  #if BDQ > 0
    float closeUp = 1.0 - smoothstep(30.0, 90.0, eye), away = smoothstep(60.0, 260.0, eye);
    if (closeUp > 0.0) { vec4 fx = texture2D(tRock, P.zy * 0.27 + 0.17), fz = texture2D(tRock, P.xy * 0.27 + 0.63); cx = vec4(cx.xy + (fx.xy - 0.5) * 0.7 * closeUp, cx.z * mix(1.0, 0.62 + 0.76 * fx.z, closeUp), max(cx.w, fx.w * 0.6 * closeUp)); cz = vec4(cz.xy + (fz.xy - 0.5) * 0.7 * closeUp, cz.z * mix(1.0, 0.62 + 0.76 * fz.z, closeUp), max(cz.w, fz.w * 0.6 * closeUp)); }
    if (away > 0.0) { cx = mix(cx, texture2D(tCliff, (P.zy + bend) * vec2(0.0143, 0.0121) + 0.29), away * 0.65); cz = mix(cz, texture2D(tCliff, (P.xy + bend) * vec2(0.0143, 0.0121) + 0.77), away * 0.65); }   // big beds far off, so the tile never shows
  #endif
  vec4 cr = cx * aw.x + cz * aw.y; vec2 sx = (cx.xy * 2.0 - 1.0) * aw.x, sz = (cz.xy * 2.0 - 1.0) * aw.y;
  float lay = P.y * 0.105 + nA.r * 1.3 + nB.r * 0.22; vec4 band = texture2D(tNoise, vec2(lay * 0.31, 0.37)), band2 = texture2D(tNoise, vec2(lay * 1.35, 0.71), 2.5).rrrr;                  // blurred on purpose: thick beds, not wood grain
  vec3 rk = mix(vec3(0.300, 0.104, 0.046), vec3(0.500, 0.215, 0.100), smoothstep(0.35, 0.65, band.r));
  rk = mix(rk, vec3(0.180, 0.080, 0.050), smoothstep(0.58, 0.72, band2.g) * 0.75);
  rk *= clamp(0.45 + (cr.z - 0.22) * 1.35, 0.3, 1.4) * (1.0 - cr.w * 0.6) * (1.0 + flute * 0.9);
  float ledge = (band2.g - 0.5) * 0.8;
  vec3 cn = vec3(sz.x, sx.y + sz.y + ledge * 0.5, sx.x) * 1.15;
  float caught = smoothstep(0.42, 0.75, G.y + cn.y * 0.6 + (nC.r - 0.5) * 0.3);
  rk = mix(rk, vec3(0.52, 0.225, 0.075), caught * 0.55);
  cliff = smoothstep(0.0, 0.35, cliff - (0.62 - cr.z) * 0.6 * (1.0 - cliff));            // sand keeps the hollows, rock shows its high spots first
  col = mix(col, rk, cliff); rough = mix(rough, 0.90, cliff); cav = mix(cav, clamp(0.5 + 0.6 * cr.z + flute * 0.6 - cr.w * 0.4, 0.0, 1.0), cliff); slope *= 1.0 - cliff;
  sN = normalize(G + cn * cliff + vec3(slope.x, 0.0, slope.y)); kGlint *= 1.0 - cliff; puddle *= 1.0 - cliff;
} else sN = normalize(G + vec3(slope.x, 0.0, slope.y));

// Wet shore: dark and shiny up to a noisy tide line above the water.
float wet = 1.0 - smoothstep(0.10, 0.85, P.y - uWaterY + (nB.r - 0.5) * 0.9);
float under = smoothstep(0.02, 0.30, uWaterY - P.y);                // on the bed of the lake: no sun highlight, and light enough to carry the caustics
col *= mix(1.0, mix(0.44, 0.74, under), wet); rough = mix(rough, 0.42, wet * 0.85 * (1.0 - under)); kGlint *= 1.0 - wet;

// Standing water on mud: flat and dark. It mirrors the sky between the trunks and hills around it; those are too many to draw twice,
// so they are painted by compass direction, which is how far things sit in a mirror.
if (puddle > 0.0) {
  float pd = puddle * smoothstep(0.50, 0.60, nB.r * 0.62 + nA.g * 0.38 + (nC.r - 0.5) * 0.10) * smoothstep(0.93, 0.985, G.y);
  vec3 to = (P - cameraPosition) / eye; vec2 lap = texture2D(tNoise, X * 0.35 + uTime * 0.03).rg - 0.5; float az = atan(to.z, to.x) / 6.2831853 + lap.x * 0.006, low = 1.0 - smoothstep(0.03, 0.30, -to.y);
  float trunks = textureLod(tNoise, vec2(az * 47.0, 0.31 - to.y * 0.35), 0.0).r * 0.55 + textureLod(tNoise, vec2(az * 13.0, 0.77), 0.0).g * 0.45, gust = smoothstep(0.42, 0.70, texture2D(tNoise, X * 0.021 + uWind * uTime * 0.006).g);
  col = mix(col, vec3(0.020, 0.018, 0.009), pd); rough = mix(rough, 0.05 + 0.22 * gust, pd);
  vec2 rw = lap * (0.05 + 0.10 * gust); sN = normalize(mix(sN, vec3(rw.x, 1.0, rw.y), pd));
  cav = mix(cav, mix(0.85, 0.10 + 0.55 * smoothstep(0.42, 0.60, trunks), low), pd);
}

// Glints: grains that catch the sun. Only drawn while one grain covers more than a pixel, so they sparkle instead of flickering.
#if BDQ > 0
if (kGlint > 0.05 && eye < 16.0) {
  float clear = smoothstep(1.3, 3.2, 1.0 / (46.0 * max(max(length(dX), length(dY)), 1e-5)));
  vec2 q = X * 46.0, qi = floor(q); float h1 = clear > 0.0 ? bdHash(qi) : 0.0, h2 = bdHash(qi + 19.7);
  if (h1 > 0.982) {
    vec3 gn = normalize(sN + (vec3(h2, bdHash(qi + 7.1), bdHash(qi + 3.3)) - 0.5) * 1.1), H = normalize(uSunDir + normalize(cameraPosition - P));
    sGlint = smoothstep(0.975, 0.999, dot(gn, H)) * (1.0 - smoothstep(0.10, 0.50, length(q - qi - 0.5))) * 1.5 * kGlint * clear;
  }
}
#endif
sShine = (1.0 - 0.72 * clamp(kMud, 0.0, 1.0)) * (1.0 - under);                      // low sun on a field of wet mud would burn the whole view white
sAlbedo *= col; sRough = clamp(rough, 0.04, 1.0); sMetal = 0.0; sAO = clamp(cav, 0.0, 1.0);
`;

/** R8 texture of surface ids for the terrain material. `data` is a row-major Uint8Array(res * res): x fastest, then z. */
export function makeSurfaceTexture(data, res) {
  const t = new THREE.DataTexture(data, res, res, THREE.RedFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.unpackAlignment = 1; t.name = 'surface ids'; t.needsUpdate = true;
  return t;
}

/**
 * Road coordinates for tyre wear, from the lead's track routes. Optional input of makeTerrainMaterial.
 * R = sideways offset / half width, G,B = cos,sin of the distance along the road (32 m period), A = 1 where both are known.
 */
export function makeRoadTexture(track, { size = 1200, res = 801 } = {}) {
  const data = new Uint16Array(res * res * 4), best = new Float32Array(res * res).fill(1e9), cell = size / (res - 1), half = THREE.DataUtils.toHalfFloat;
  for (const r of [track.main, ...(track.shortcuts || []).filter((s) => !s.deck)]) for (let k = 0; k < r.n; k++) {
    const reach = r.hw[k] + 5, cx = (r.x[k] + size / 2) / cell, cz = (r.z[k] + size / 2) / cell, n = Math.ceil(reach / cell);
    for (let Z = Math.max(0, Math.round(cz) - n); Z <= Math.min(res - 1, Math.round(cz) + n); Z++) for (let X = Math.max(0, Math.round(cx) - n); X <= Math.min(res - 1, Math.round(cx) + n); X++) {
      const dx = X * cell - size / 2 - r.x[k], dz = Z * cell - size / 2 - r.z[k], al = dx * r.tx[k] + dz * r.tz[k], lat = dz * r.tx[k] - dx * r.tz[k], c = Z * res + X, d = Math.abs(al) * 4 + Math.abs(lat);
      if (d >= best[c] || Math.abs(lat) > reach) continue;
      best[c] = d; const ph = ((k * r.ds + al) / 32) * Math.PI * 2;
      data[c * 4] = half(lat / r.hw[k]); data[c * 4 + 1] = half(Math.cos(ph)); data[c * 4 + 2] = half(Math.sin(ph)); data[c * 4 + 3] = half(1);
    }
  }
  // Where neighbouring texels belong to different roads (forks, the lap seam) a filtered tap would sweep through every value in between: mark them unknown.
  const from = THREE.DataUtils.fromHalfFloat, jump = (a, b) => data[b * 4 + 3] && Math.abs(from(data[a * 4]) - from(data[b * 4])) + Math.abs(from(data[a * 4 + 1]) - from(data[b * 4 + 1])) + Math.abs(from(data[a * 4 + 2]) - from(data[b * 4 + 2])) > 0.85, seam = [];
  for (let Z = 1; Z < res - 1; Z++) for (let X = 1; X < res - 1; X++) { const c = Z * res + X; if (data[c * 4 + 3] && (jump(c, c + 1) || jump(c, c - 1) || jump(c, c + res) || jump(c, c - res))) seam.push(c); }
  for (const c of seam) data[c * 4 + 3] = 0;
  const t = new THREE.DataTexture(data, res, res, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.name = 'road'; t.needsUpdate = true;
  return t;
}

/**
 * Ground material (effects 1 and 8).
 * @param {{ surfaceTexture: THREE.Texture, size: number, res: number, roadTexture?: THREE.Texture }} o
 *   surfaceTexture: see makeSurfaceTexture. size: metres across, centred on the origin. res: samples per side (sample i sits at -size/2 + i * size / (res - 1)).
 */
export function makeTerrainMaterial({ surfaceTexture, size, res, roadTexture = null }) {
  const s0 = TABLE.map((t) => new THREE.Vector4(...t.a, t.rough)), s1 = TABLE.map((t) => new THREE.Vector4(...t.b, t.ripple));
  const s2 = TABLE.map((t) => new THREE.Vector4(t.salt, t.mud, t.stone, t.wear));
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  m.name = 'terrain';
  return patch(m, {
    key: 'terrain' + (roadTexture ? 'R' : ''),
    uniforms: { tSurf: { value: surfaceTexture }, tSand: { value: tex('sand') }, tRock: { value: tex('rock') }, tCliff: { value: tex('cliff') }, tGravel: { value: tex('gravel') }, tPlates: { value: tex('plates') }, tRoad: { value: roadTexture },
      uGrid: { value: new THREE.Vector3(size, res, (res - 1) / size) }, uS0: { value: s0 }, uS1: { value: s1 }, uS2: { value: s2 } },
    fPars: (roadTexture ? '#define BD_ROAD\n' : '') + PARS, surface: SURFACE, light: 'reflectedLight.directSpecular = reflectedLight.directSpecular * sShine + uSunColor * sGlint * gSun;',
  });
}
