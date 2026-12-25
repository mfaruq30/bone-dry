// Dusk over the wasteland: haze that matches the dust fog exactly at the horizon, a hot sun disc, thin high cloud,
// three rows of mesas sinking into the dust, and the same sky baked as the environment that chrome reflects.
import * as THREE from 'three';
import { shared } from './shared.js';
import { tex } from './noise.js';
import { DUST_GLSL, DUST_UNIFORMS } from './dust.js';

// Numbers shared by the shader and the CPU copy that makes the environment map.
const ZENITH = [0.050, 0.150, 0.235], HIGH = [0.250, 0.350, 0.390], ROCK = [0.150, 0.075, 0.050];
const MESAS = [{ k: 3, row: 0.13, lo: 0.004, hi: 0.105, cut: 0.56, haze: 0.84 }, { k: 5, row: 0.47, lo: 0.002, hi: 0.074, cut: 0.55, haze: 0.66 }, { k: 8, row: 0.81, lo: -0.004, hi: 0.046, cut: 0.58, haze: 0.46 }];
const v3 = (a) => `vec3(${a.map((x) => x.toFixed(4)).join(', ')})`;

const FRAG = /* glsl */`
#define BDQ 1
varying vec3 vDir; uniform float uDisc;
${DUST_GLSL}
// Flat-topped buttes: noise pushed through a threshold gives walls and tables; a second octave breaks the rim.
float mesa(float az, float k, float row, float lo, float hi, float cut) {
  float n = textureLod(tNoise, vec2(az * k, row), 0.0).r, m = textureLod(tNoise, vec2(az * k * 5.0, row + 0.31), 0.0).g;
  float table = smoothstep(cut - 0.045, cut, n + (m - 0.5) * 0.05), step2 = smoothstep(cut + 0.09, cut + 0.115, n);
  return lo + hi * (0.16 * smoothstep(0.35, cut, n) + 0.56 * table + 0.28 * step2) + (m - 0.5) * 0.004;
}
void main() {
  vec3 rd = normalize(vDir); float y = rd.y, c = max(dot(rd, uSunDir), 0.0);
  vec3 haze = bdInscatter(normalize(vec3(rd.x, max(y * 0.5, 0.0) + 0.01, rd.z)));
  vec3 col = mix(haze, mix(haze, ${v3(HIGH)}, 0.72), smoothstep(0.0, 0.24, y)); col = mix(col, ${v3(ZENITH)}, smoothstep(0.10, 0.85, y));
  // Thin high cloud, combed by the wind, lit from the sun side.
  if (y > 0.03) {
    vec2 p = rd.xz / (y + 0.16), w = uWind * uTime * 0.0011;
    float a = texture2D(tNoise, p * vec2(0.050, 0.135) + w).r, b = texture2D(tNoise, p.yx * vec2(0.31, 0.10) + w * 2.0 + a * 0.12).g, d = texture2D(tNoise, p * vec2(0.62, 0.95) + w * 3.0).a;
    float cl = smoothstep(0.52, 0.92, a * 0.62 + b * 0.30 + d * 0.16) * smoothstep(0.03, 0.17, y);
    col = mix(col, vec3(0.86, 0.66, 0.50) * (0.62 + 0.75 * c * c) + uSunColor * pow(c, 12.0) * 0.9, cl * 0.62);
  }
  col += uSunColor * vec3(1.0, 0.70, 0.40) * (0.22 * pow(c, 7.0) + 0.55 * pow(c, 60.0) + 1.4 * pow(c, 700.0));
  float disc = smoothstep(0.99945, 0.99962, c); col = mix(col, uSunColor * vec3(1.0, 0.90, 0.72) * uDisc, disc);
  // Mesas, far to near, each less hazy than the last.
  if (y < 0.13) {
    float az = atan(rd.z, rd.x) / 6.2831853 + 0.5, el = y / max(length(rd.xz), 0.001), px = fwidth(el) + 0.0004; px = min(px, 0.004);
    ${MESAS.map((m) => `{ float h = mesa(az, ${m.k.toFixed(1)}, ${m.row.toFixed(2)}, ${m.lo.toFixed(4)}, ${m.hi.toFixed(4)}, ${m.cut.toFixed(2)});
      float rib = textureLod(tNoise, vec2(az * ${(m.k * 14).toFixed(1)}, el * 1.4), 0.0).r, lay = textureLod(tNoise, vec2(el * 9.0, ${m.row.toFixed(2)}), 0.0).g;
      vec3 rk = ${v3(ROCK)} * (0.45 + 1.1 * rib) * (0.75 + 0.5 * lay) * (0.75 + 1.1 * (1.0 - c));
      float hz = clamp(${m.haze.toFixed(2)} + 0.40 * (1.0 - clamp(el / max(h, 0.004), 0.0, 1.0)), 0.0, 1.0);
      col = mix(col, mix(rk, haze, hz), smoothstep(-px, px, h - el)); }`).join('\n    ')}
  }
  // Below the horizon the ground is lost in dust.
  col = mix(col, haze * 0.94, smoothstep(0.004, -0.020, y));
  gl_FragColor = vec4(min(col, vec3(60.0)), 1.0);
}`;

/** Same sky on the CPU, small and without the sun disc (the sun light itself makes that highlight). */
function environment() {
  const W = 512, H = 256, data = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat, n = tex('noise').image.data, sun = shared.uSunDir.value, fog = shared.uFogColor.value, sc = shared.uSunColor.value;
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
  const smp = (u, v, ch) => { u = (u - Math.floor(u)) * 256; v = (v - Math.floor(v)) * 256; const x = u | 0, y = v | 0, fx = u - x, fy = v - y, g = (a, b) => n[((b & 255) * 256 + (a & 255)) * 4 + ch]; return mix(mix(g(x, y), g(x + 1, y), fx), mix(g(x, y + 1), g(x + 1, y + 1), fx), fy) / 255; };
  const scat = (c, i) => { const f = Math.max(0, c), base = [fog.r, fog.g, fog.b][i] * mix([0.74, 0.66, 0.78][i], [1.10, 1.00, 0.90][i], sm(-0.9, 0.6, c)); return base + [sc.r, sc.g * 0.74, sc.b * 0.46][i] * (0.3 * f ** 4 + 0.55 * f ** 16); };
  const out = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const lat = ((j + 0.5) / H - 0.5) * Math.PI, y = Math.sin(lat), r = Math.cos(lat);
    for (let i = 0; i < W; i++) {
      const az = (i + 0.5) / W, a = (az - 0.5) * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, c = x * sun.x + y * sun.y + z * sun.z, el = y / Math.max(r, 0.001);
      const flat = Math.hypot(sun.x, sun.z) * (Math.cos(a) * sun.x + Math.sin(a) * sun.z) / Math.max(0.001, Math.hypot(sun.x, sun.z));
      for (let q = 0; q < 3; q++) {
        const hz = scat(y > 0 ? c : flat, q); let v = mix(hz, mix(hz, HIGH[q], 0.72), sm(0, 0.24, y)); v = mix(v, ZENITH[q], sm(0.1, 0.85, y));
        const f = Math.max(0, c); v += [sc.r, sc.g * 0.70, sc.b * 0.40][q] * (0.22 * f ** 7 + 0.55 * f ** 60 + 2.2 * f ** 400);
        out[q] = v;
      }
      if (y > 0.03) { const px = Math.cos(a) * r / (y + 0.16), pz = Math.sin(a) * r / (y + 0.16), cl = sm(0.52, 0.92, smp(px * 0.05, pz * 0.135, 0) * 0.62 + smp(pz * 0.31, px * 0.1, 1) * 0.3 + 0.08) * sm(0.03, 0.17, y) * 0.62; out[0] = mix(out[0], 0.86, cl); out[1] = mix(out[1], 0.66, cl); out[2] = mix(out[2], 0.50, cl); }
      for (const m of MESAS) {
        const nn = smp(az * m.k, m.row, 0), h = m.lo + m.hi * (0.16 * sm(0.35, m.cut, nn) + 0.56 * sm(m.cut - 0.045, m.cut, nn) + 0.28 * sm(m.cut + 0.09, m.cut + 0.115, nn));
        if (el < h * 2) for (let q = 0; q < 3; q++) out[q] = mix(ROCK[q], scat(c, q), m.haze * 0.55);          // taller and darker than in the picture: chrome needs a hard horizon
      }
      if (y < 0.006) {                                             // sunlit sand below, dark contact line at the horizon: that contrast is what reads as chrome
        const lit = mix(0.42, 1.0, sm(0.0, 0.55, -y)) * (0.75 + 0.5 * smp(Math.cos(a) * r / (0.1 - y) * 0.4, Math.sin(a) * r / (0.1 - y) * 0.4, 0));
        out[0] = 0.46 * lit; out[1] = 0.245 * lit; out[2] = 0.115 * lit;
      }
      const k = (j * W + i) * 4; for (let q = 0; q < 3; q++) data[k + q] = half(Math.min(out[q], 30)); data[k + 3] = half(1);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.name = 'dusk'; t.needsUpdate = true;
  return t;
}

/** Adds the sky dome to the scene and sets scene.environment. The dome follows whichever camera draws it. */
export function createSky(scene) {
  const material = new THREE.ShaderMaterial({
    name: 'sky', side: THREE.BackSide, depthWrite: false, uniforms: { ...DUST_UNIFORMS, uDisc: { value: 34 } },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: FRAG,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), material);
  mesh.name = 'sky'; mesh.frustumCulled = false; mesh.renderOrder = 1000;            // last of the solid things: only uncovered pixels pay for it
  mesh.userData.sky = true;
  scene.add(mesh);
  scene.environment = environment(); scene.environmentIntensity = 0.62;
  // Clouds drift with shared.uTime, which the engine advances, so there is nothing left for update to do.
  return { mesh, update() {}, dispose() { scene.remove(mesh); mesh.geometry.dispose(); material.dispose(); scene.environment?.dispose(); scene.environment = null; } };
}
