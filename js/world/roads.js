// What traffic left on the road: worn wheel tracks and brake marks along the racing line, a dark shoulder of grime, wind-blown
// edges, and the last of the paint. The first part is a layer inside the terrain shader (it needs no extra draw call);
// the paint is one mesh that hugs the ground.
import * as THREE from 'three';
import { SURF } from '../sim/surfaces.js';
import { smooth, clamp, fbm } from '../sim/noise.js';
import { BAYS, START_S } from '../sim/stations.js';
import { LANE } from '../sim/track.js';
import { createRng } from '../sim/rng.js';
import { dustify } from '../render/materials.js';
import { GroundPaint, paintMaterial } from './build.js';

/**
 * Racing line as metres right of the centre, one value per track sample. Uses the AI's line when given,
 * otherwise a plain out-in-out guess from the smoothed curvature.
 */
function lineLat(track, line) {
  const m = track.main; if (line?.main?.lat?.length === m.n) return line.main.lat;
  const blur = (src, sigma) => { const h = Math.ceil(sigma * 2.5 / m.ds), out = new Float32Array(m.n); for (let i = 0; i < m.n; i++) { let s = 0, w = 0; for (let k = -h; k <= h; k += 2) { const g = Math.exp(-0.5 * (k * m.ds / sigma) ** 2); s += src[(i + k + m.n * 4) % m.n] * g; w += g; } out[i] = s / w; } return out; };
  const near = blur(m.curv, 14), far = blur(m.curv, 52); return blur(near.map((c, i) => clamp((c * 1.5 - far[i] * 1.1) * 420, -1, 1) * (m.hw[i] - 3.4)), 12);
}

/**
 * Road coordinates per terrain texel, half floats, linear filtering:
 *   R  metres to the nearest road edge (minus = on the road), G  metres right of the racing line, B  how hard cars brake or slide here 0..1,
 *   A  how much this texel belongs to a driven surface that needs help to stand out (salt, dunes)
 */
export function makeRoadLayer(track, terrain, line) {
  const { n: N, cell: K, min: M0, E, S } = terrain, data = new Uint16Array(N * N * 4), half = THREE.DataUtils.toHalfFloat, best = new Float32Array(N * N).fill(1e9), rel = new Float32Array(N * N).fill(40), heat = new Float32Array(N * N), help = new Float32Array(N * N);
  const m = track.main, lat = lineLat(track, line), slow = new Float32Array(m.n);
  for (let i = 0; i < m.n; i++) for (let k = 0; k < 34; k++) { const c = Math.abs(m.curv[(i + k) % m.n]); slow[i] = Math.max(slow[i], smooth(1 / 95, 1 / 42, c) * (1 - k / 40)); }   // from 70 m before a corner to its exit
  const walk = (r, isMain) => {
    for (let i = 0; i < r.n; i++) {
      const reach = r.hw[i] + 14, c = Math.ceil(reach / K), X = Math.round((r.x[i] - M0) / K), Z = Math.round((r.z[i] - M0) / K);
      for (let z = Math.max(0, Z - c); z <= Math.min(N - 1, Z + c); z++) for (let x = Math.max(0, X - c); x <= Math.min(N - 1, X + c); x++) {
        const dx = M0 + x * K - r.x[i], dz = M0 + z * K - r.z[i], al = dx * r.tx[i] + dz * r.tz[i]; if (Math.abs(al) > r.ds * 1.2) continue;
        const l = dz * r.tx[i] - dx * r.tz[i], d = Math.abs(l) + Math.abs(al) * 3, q = z * N + x; if (d - r.hw[i] >= best[q]) continue; best[q] = d - r.hw[i];
        const f = clamp(al / r.ds, -1, 1), j = isMain ? (i + (f < 0 ? -1 : 1) + r.n) % r.n : i; rel[q] = l - (isMain ? lat[i] + (lat[j] - lat[i]) * Math.abs(f) : 0); heat[q] = isMain ? slow[i] : 0.25;
      }
    }
  };
  walk(m, true); for (const r of track.shortcuts) if (!r.deck) walk(r, false);
  for (let q = 0; q < N * N; q++) { const s = S[q]; help[q] = E[q] < 1.5 ? (s === SURF.salt ? 1 : s === SURF.sand ? 0.7 : s === SURF.dirt ? 0.25 : 0) : 0; }
  // pump lanes: a packed strip that splits from the road and joins it again, although the sim calls it loose ground
  const edge = Float32Array.from(E), o = {};
  for (const st of track.stations) for (let a = -78; a <= 78; a += 0.7) {
    const p = track.at(st.s + a, 0, undefined, o), open = smooth(-76, -40, a) * (1 - smooth(40, 76, a)), far = p.hw + (LANE.gap + LANE.width + 0.9) * open, mid = -(p.hw + LANE.gap + LANE.width / 2) * open;
    for (let l = -far - 5; l < -p.hw + 1; l += 0.7) { const X = Math.round((p.x - p.tz * l - M0) / K), Z = Math.round((p.z + p.tx * l - M0) / K), q = Z * N + X, e = -l - far; if (e < edge[q]) { edge[q] = e; if (e < 1.5) { help[q] = 1; heat[q] = 0.3; if (open > 0.5) rel[q] = l - mid; } } }
  }
  for (let q = 0; q < N * N; q++) { data[q * 4] = half(clamp(edge[q], -40, 40)); data[q * 4 + 1] = half(clamp(rel[q], -40, 40)); data[q * 4 + 2] = half(heat[q]); data[q * 4 + 3] = half(help[q]); }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.name = 'road layer'; t.needsUpdate = true; return t;
}

const WEAR = /* glsl */`
{ vec2 rdUv = (vWPos.xz - uRoadGrid.x) / uRoadGrid.y + 0.5 / uRoadGrid.z; vec4 rd = texture2D(tRoadLayer, rdUv);
  if (rd.r < 7.0) {
    vec4 w1 = texture2D(tNoise, vWPos.xz * 0.031), w2 = texture2D(tNoise, vWPos.xz * 0.23), w3 = texture2D(tNoise, vWPos.xz * 1.7);
    float e = rd.r + (w1.g - 0.5) * 2.2 + (w2.r - 0.5) * 1.3, on = 1.0 - smoothstep(-0.5, 0.25, e), help = rd.a * on;
    // the driven ground is packed and stained, so it is always a clear step darker than the desert beside it
    if (help > 0.75) sN = normalize(mix(sN, transformDirectionByInverseViewMatrix(normalize(vNormal), viewMatrix), 0.65 * help));
    vec3 packed = sAlbedo * mix(vec3(0.60, 0.54, 0.47), vec3(0.50, 0.42, 0.34), w1.r); sAlbedo = mix(sAlbedo, packed, help);
    // two bands of wheel tracks, wandering a little; darkest where cars brake and slide
    float o = rd.g + (w1.b - 0.5) * 1.9, wide = 1.0 - smoothstep(1.4, 5.6, abs(o)), rut = exp(-pow((abs(o) - 0.92) * 2.6, 2.0)), rut2 = exp(-pow((abs(o + 2.5 + (w1.r - 0.5) * 2.0) - 0.88) * 3.0, 2.0)) * smoothstep(0.45, 0.62, w1.a);
    float grain = 0.55 + 0.9 * w3.g, k = on * clamp(wide * 0.20 + (rut * 0.62 + rut2 * 0.34) * grain * (0.62 + 0.55 * rd.b) + wide * rd.b * 0.22, 0.0, 0.86);
    sAlbedo *= mix(vec3(1.0), vec3(0.40, 0.375, 0.36), k); sRough = mix(sRough, 0.60, k * 0.45);
    // shoulder: a dark lip where rubber and oil collect, then loose stuff thrown up in a pale berm
    float lip = exp(-pow((e + 0.75) * 1.25, 2.0)) * (0.4 + 0.8 * w2.g), berm = exp(-pow((e - 1.0) * 1.05, 2.0)) * smoothstep(0.38, 0.62, w2.b + 0.1);
    sAlbedo *= 1.0 - 0.40 * lip; sAlbedo = mix(sAlbedo, min(sAlbedo * 1.35 + 0.02, vec3(0.92)), berm * 0.45);
  }
}
`;

/** Adds the wear layer to the terrain material. Must run before the material is first drawn. */
export function addRoadWear(material, track, terrain, line) {
  const texture = makeRoadLayer(track, terrain, line), inner = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material), MARK = 'diffuseColor.rgb = sAlbedo;';
  material.onBeforeCompile = (s, r) => {
    inner.call(material, s, r); if (!s.fragmentShader.includes(MARK)) return;                       // another terrain shader: leave it alone
    Object.assign(s.uniforms, { tRoadLayer: { value: texture }, uRoadGrid: { value: new THREE.Vector3(terrain.min, terrain.cell * terrain.n, terrain.n) } });
    s.fragmentShader = s.fragmentShader.replace(MARK, `${WEAR}\n${MARK}`).replace('void main() {', 'uniform sampler2D tRoadLayer; uniform vec3 uRoadGrid;\nvoid main() {');
  };
  material.customProgramCacheKey = () => `${key()}|wear`; material.needsUpdate = true;
  return { texture, dispose: () => texture.dispose() };
}

/** Warm light on the ground under the pump lamps. One additive mesh for all stations. */
export function buildLampPools(track, terrain, atlas) {
  const g = new GroundPaint(track, terrain);
  for (const st of track.stations) for (const a of BAYS) { const lane = -(track.at(st.s + a).hw + LANE.gap + LANE.width / 2); g.stamp('pool', st.s + a, lane, 9.5, 9.5, { step: 1.2, alpha: 0.34, tint: 0xffb060, lift: 0.03 }); g.stamp('pool', st.s + a, lane - 4.9, 3.6, 3.6, { step: 1.2, alpha: 0.30, tint: 0xff8a20, lift: 0.032 }); }
  const m = new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }); m.name = 'lamp pools'; return g.build(dustify(m));
}

/** Lane remains on tar, pump lane arrows and bays, the grid, the start line, skid marks and oil. One mesh. */
export function buildRoadPaint(track, terrain, atlas, { grid = { first: 9, step: 6.2, lat: 4.6 }, line } = {}) {
  const g = new GroundPaint(track, terrain), r = createRng('paint'), m = track.main, lats = lineLat(track, line);
  // --- tar: broken centre line, edge lines that come and go, crack sealing
  for (let s = 0; s < track.L; s += 12) {
    const p = track.at(s); if (p.surf !== SURF.tar) continue;
    if (r() < 0.72) g.stamp('dash', s, 0, 0.20, 4.6, { alpha: 0.55 + r() * 0.4, tint: 0xe8c46a });
    for (const side of [-1, 1]) if (fbm(s / 60, side * 5, 2) > -0.12) g.stamp('line', s, side * (p.hw - 0.9), 0.17, 12.1, { alpha: 0.35 + r() * 0.45 });
    if (r() < 0.55) g.stamp('tar', s, (r() - 0.5) * p.hw * 1.3, 2.2 + r() * 2, 5 + r() * 3, { alpha: 0.8, turn: (r() - 0.5) * 0.6 });
  }
  // --- brake marks into the slow corners, and old accidents
  for (let i = 0; i < m.n; i += 9) {
    let k = 0; for (let j = 4; j < 30; j++) k = Math.max(k, Math.abs(m.curv[(i + j) % m.n])); const wet = m.surf[i] !== SURF.tar && m.surf[i] !== SURF.rock && m.surf[i] !== SURF.dirt; if (wet) continue;
    if (k > 1 / 60 && r() < 0.75) g.stamp('skid', i * m.ds, lats[i] + (r() - 0.5) * 4, 2.1, 10 + r() * 14, { alpha: 0.35 + r() * 0.4, turn: (r() - 0.5) * 0.14 });
  }
  for (let i = 0; i < 46; i++) { const s = r() * track.L, p = track.at(s); if (p.surf === SURF.salt || p.y < -2) continue; g.stamp('oil', s, (r() - 0.5) * p.hw * 1.5, 2 + r() * 3.5, 2 + r() * 3.5, { alpha: 0.35 + r() * 0.4, turn: r() * 6 }); }
  // --- stations: the way in, the bays, the way out
  for (const st of track.stations) {
    const lane = (a) => -(track.at(st.s + a).hw + LANE.gap + LANE.width / 2);
    const from = track.at(st.s - 74).hw; g.stamp('bend', st.s - 72, -(from - 3.6), 3.0, 7.5, { step: 0.7 }); g.stamp('bend', st.s - 56, -(track.at(st.s - 56).hw - 1.6), 3.0, 7.5, { step: 0.7 });
    g.stamp('fuel', st.s - 30.5, lane(-30.5), 5.6, 5.8, { step: 0.7 }); g.stamp('arrow', st.s - 21.5, lane(-21.5), 1.8, 4.6); g.stamp('arrow', st.s + 24, lane(24), 1.8, 4.6); g.stamp('arrow', st.s + 33, lane(33), 1.8, 4.6);
    BAYS.forEach((a, i) => { g.stamp('bay', st.s + a, lane(a), 7.4, 6.2, { alpha: 0.95 }); g.stamp('d' + (i + 1), st.s + a - 1.9, lane(a) - 2.2, 1.0, 1.5, { alpha: 0.9 }); g.stamp('oil', st.s + a + (r() - 0.5) * 2, lane(a) + (r() - 0.5) * 2, 3 + r() * 2, 3 + r() * 2, { alpha: 0.9, turn: r() * 6 }); });
    for (const a of [-17.4, 17.4]) g.stamp('stripes', st.s + a, lane(a), LANE.width - 0.6, 0.8, { alpha: 0.9 });
  }
  // --- grid and start line
  const hw = track.at(START_S).hw - 0.4, w = hw * 2 / 3; for (let i = 0; i < 3; i++) g.stamp('chequer', START_S, (i - 1) * w, w, w / 4, { step: 0.7, lift: 0.024 });
  for (let k = 0; k < 8; k++) { const s = START_S - grid.first - k * grid.step, lat = (k & 1 ? 1 : -1) * grid.lat; g.stamp('slot', s + 1.1, lat, 3.2, 4.4, { alpha: 0.95 }); g.stamp('d' + (k + 1), s + 0.2, lat + (k & 1 ? 2.5 : -2.5), 0.95, 1.4, { alpha: 0.85 }); }
  return g.build(paintMaterial(atlas));
}
