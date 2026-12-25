// Tyre marks: one ring buffer of quads shared by all cars, laid on the ground behind the rear wheels.
// They multiply what is already there, so sun, shade and road texture stay right for free, and they fade in the shader by age.
import * as THREE from 'three';
import { SURF } from './sim/surfaces.js';
import { DUST_GLSL, DUST_UNIFORMS } from './render/dust.js';

const LIFE = 85, WIDTH = 0.62;                                     // seconds a mark lives: longer than a lap. Metres across, soft rim included.
// Per surface: what is left of the ground's colour in the middle of a mark, and how deep the rut is (0 = rubber on a hard road).
const LOOK = []; for (const id of Object.values(SURF)) LOOK[id] = null;
LOOK[SURF.tar] = [0.50, 0.49, 0.49, 0]; LOOK[SURF.rock] = [0.60, 0.58, 0.57, 0]; LOOK[SURF.dirt] = [0.66, 0.60, 0.56, 0.35]; LOOK[SURF.salt] = [0.68, 0.64, 0.60, 0.5];
LOOK[SURF.sand] = [0.74, 0.68, 0.62, 0.8]; LOOK[SURF.loose] = [0.74, 0.67, 0.60, 1]; LOOK[SURF.mud] = [0.52, 0.50, 0.50, 0.7];

const VERT = /* glsl */`
attribute vec4 aMark; attribute vec2 aCross; uniform vec4 uLook[${LOOK.length}];
varying vec3 vP, vM; varying vec4 vL; varying float vTilt;         // vM: side -1..1, metres along, strength
${DUST_GLSL}
void main() {
  float age = mod(uTime - aMark.x + 3600.0, 3600.0) / ${LIFE.toFixed(1)};
  if (age >= 1.0 || aMark.x < 0.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vL = uLook[int(aMark.w + 0.5)]; vM = vec3(float(gl_VertexID & 1) * 2.0 - 1.0, aMark.z, aMark.y * (1.0 - smoothstep(0.25, 1.0, age)));
  vTilt = dot(aCross, uSunDir.xz) / max(uSunDir.y, 0.2); vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const FRAG = /* glsl */`
varying vec3 vP, vM; varying vec4 vL; varying float vTilt;
${DUST_GLSL}
void main() {
  float x = vM.x, n = texture2D(tNoise, vec2(vM.y * 0.21, x * 0.13 + vP.x * 0.05)).g, g = texture2D(tNoise, vP.xz * 1.9).r;
  float body = 1.0 - smoothstep(0.42, 0.86, abs(x) + (n - 0.5) * 0.30), near = 1.0 - smoothstep(8.0, 26.0, length(vP - cameraPosition));
  float lug = 0.5 + 0.5 * sin((vM.y + abs(x) * 0.12) * 39.0), hard = 1.0 - min(vL.w * 2.0, 1.0);
  float k = body * mix(1.0 - 0.38 * lug * near, 0.62 + 0.55 * smoothstep(0.05, 0.40, abs(x)) - 0.35 * smoothstep(0.62, 0.40, g + n * 0.2), hard);   // lug prints in soft ground, two dusty ribs of rubber on a hard road
  vec3 m = mix(vec3(1.0), vL.rgb, clamp(k * vM.z, 0.0, 1.0));
  float rim = exp(-pow((abs(x) - 0.72) * 6.0, 2.0)), wall = x * exp(-pow((abs(x) - 0.52) * 4.2, 2.0));
  m *= 1.0 + vL.w * vM.z * (0.10 * rim - 0.30 * wall * vTilt);     // a pushed-up rim, one wall of the rut in the sun and the other in its own shade
  gl_FragColor = vec4(mix(m, vec3(1.0), bdFogAmount(vP)), 1.0);
}`;

export function createSkids(scene, terrain, max = 32000) {
  const attr = (n) => new THREE.BufferAttribute(new Float32Array(max * 4 * n), n).setUsage(THREE.DynamicDrawUsage), idx = new Uint32Array(max * 6), P = attr(3), A = attr(4), X = attr(2), all = [P, A, X];
  for (let i = 0; i < max; i++) { const v = i * 4; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('aMark', A); g.setAttribute('aCross', X); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  const m = new THREE.ShaderMaterial({ name: 'tyre marks', defines: { BDQ: 0 }, uniforms: { ...DUST_UNIFORMS, uLook: { value: LOOK.map((l) => new THREE.Vector4(...(l || [1, 1, 1, 0]))) } }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'tyre marks'; mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.layers.set(1); scene.add(mesh);
  const last = new Map(), pos = P.array, mark = A.array, cross = X.array; let head = 0, used = 0, first = 0, fresh = 0;

  function quad(l, x0, y0, z0, x1, y1, z1, rx, rz, along, strength, surf) {
    const o = head * 12, a = head * 16, c = head * 8, now = DUST_UNIFORMS.uTime.value;
    pos.set(l.edge, o); pos[o + 6] = x0; pos[o + 7] = y0; pos[o + 8] = z0; pos[o + 9] = x1; pos[o + 10] = y1; pos[o + 11] = z1;
    for (let v = 0; v < 4; v++) { mark[a + v * 4] = now; mark[a + v * 4 + 1] = v < 2 ? l.w : strength; mark[a + v * 4 + 2] = v < 2 ? l.along : along; mark[a + v * 4 + 3] = surf; cross[c + v * 2] = v < 2 ? l.rx : rx; cross[c + v * 2 + 1] = v < 2 ? l.rz : rz; }
    head = (head + 1) % max; fresh = Math.min(max, fresh + 1); used = Math.max(used, head || max);
  }
  return {
    /** Call for each wheel each frame. key: unique per wheel. strength 0..1: 0 lifts the wheel, and the mark tapers off. */
    mark(key, x, y, z, yaw, surf, strength) {
      let l = last.get(key); const on = strength > 0.02 && !!LOOK[surf];
      if (!l) { if (!on) return; last.set(key, l = { on: false, x, z, px: x, pz: z, yaw, w: 0, along: 0, rx: 0, rz: 0, edge: [0, 0, 0, 0, 0, 0] }); }
      const d = Math.hypot(x - l.x, z - l.z), pace = Math.hypot(x - l.px, z - l.pz); l.px = x; l.pz = z;
      if (!on && !l.on) return;
      const jump = d > 6, turned = Math.abs(yaw - l.yaw) > 0.05 && d > 0.3;
      if (l.on && on && !jump && !turned && d < Math.min(1.5, Math.max(0.4, pace * 3))) return;      // long pieces on the straight, short ones in a bend
      const rx = -Math.cos(yaw), rz = Math.sin(yaw), hx = rx * WIDTH / 2, hz = rz * WIDTH / 2, up = 0.03;
      const y0 = terrain.height(x - hx, z - hz, y + 0.3) + up, y1 = terrain.height(x + hx, z + hz, y + 0.3) + up, w = on ? strength : 0;
      if (l.on && !jump) { quad(l, x - hx, y0, z - hz, x + hx, y1, z + hz, rx, rz, l.along + d, w, on ? surf : l.surf); l.along += d; l.w = w; } else l.w = 0;
      l.on = on; l.x = x; l.z = z; l.yaw = yaw; l.surf = surf; l.rx = rx; l.rz = rz; l.edge[0] = x - hx; l.edge[1] = y0; l.edge[2] = z - hz; l.edge[3] = x + hx; l.edge[4] = y1; l.edge[5] = z + hz;
    },
    flush() {
      if (!fresh) return; g.setDrawRange(0, used * 6); const n = Math.min(fresh, max - first);
      for (const a of all) { const k = a.itemSize * 4; a.addUpdateRange(first * k, n * k); if (fresh > n) a.addUpdateRange(0, (fresh - n) * k); a.needsUpdate = true; }
      first = head; fresh = 0;
    },
    clear() { last.clear(); head = used = first = fresh = 0; g.setDrawRange(0, 0); },
  };
}
