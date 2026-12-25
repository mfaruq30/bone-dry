// Light left behind by a boosting car: a ring of quads shared by all cars. A piece is written once; the shader lets it cool by age.
// The colour says what is burning (fuel, a drift boost, ether, a pad), so you can read a rival from far away.
import * as THREE from 'three';
import { DUST_GLSL, DUST_UNIFORMS } from './render/dust.js';

const TINT = { fuel: [5.0, 1.75, 0.22], mini: [0.70, 2.0, 5.2], ether: [0.80, 4.4, 1.7], pad: [4.4, 2.7, 0.70] }, HALF = 0.17, LIFE = 1.1;

const VERT = /* glsl */`
attribute vec4 aTint; varying vec3 vC, vP; varying float vX, vAge;
${DUST_GLSL}
void main() {
  vAge = mod(uTime - aTint.w + 3600.0, 3600.0) / ${LIFE.toFixed(2)}; if (vAge >= 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vC = aTint.rgb; vX = float(gl_VertexID & 1) * 2.0 - 1.0; vP = position + vec3(0.0, vAge * vAge * 0.35, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const FRAG = /* glsl */`
varying vec3 vC, vP; varying float vX, vAge;
${DUST_GLSL}
void main() {
  float n = texture2D(tNoise, vP.xz * 0.55 + vP.y * 0.3 - uTime * 0.05).r, thin = 1.0 - abs(vX), body = smoothstep(0.0, 0.9, thin) * smoothstep(0.15 + vAge * 0.55, 0.75, n + thin * 0.35);
  float k = body * exp(-vAge * 3.4) * (1.0 - vAge) * smoothstep(2.5, 9.0, length(vP - cameraPosition)); if (k < 0.004) discard;
  gl_FragColor = vec4(mix(vC, vC * vec3(1.0, 0.35, 0.18), vAge) * k * (1.0 - bdFogAmount(vP)), 0.0);
}`;

export function createRibbons(scene, max = 1500) {
  const attr = (n) => new THREE.BufferAttribute(new Float32Array(max * 4 * n), n).setUsage(THREE.DynamicDrawUsage), P = attr(3), C = attr(4), idx = new Uint16Array(max * 6), last = new Map(); let head = 0, used = 0;
  for (let i = 0; i < max; i++) { const v = i * 4; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', P); g.setAttribute('aTint', C); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'boost ribbons', defines: { BDQ: 0 }, uniforms: DUST_UNIFORMS, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
  mesh.name = 'boost ribbons'; mesh.frustumCulled = false; mesh.layers.set(1); mesh.renderOrder = 2; scene.add(mesh);
  return {
    /** Call every frame per exhaust. x, y, z: its mouth in the world; rx, rz: the car's right. kind: car.boostKind, or null to lift the pen. */
    trace(key, x, y, z, rx, rz, kind) {
      let l = last.get(key); if (!kind) { if (l) l.on = false; return; }
      const now = DUST_UNIFORMS.uTime.value, c = TINT[kind] || TINT.fuel; if (!l) last.set(key, l = { on: false, e: new Float32Array(6), x: 0, z: 0, t: 0 });
      const d = Math.hypot(x - l.x, z - l.z); if (l.on && d < 0.6) return;
      const e = l.e, ax = x - rx * HALF, az = z - rz * HALF, bx = x + rx * HALF, bz = z + rz * HALF;
      if (l.on && d < 6) {
        const p = P.array, q = C.array, o = head * 12, k = head * 16; p.set(e, o); p[o + 6] = ax; p[o + 7] = y; p[o + 8] = az; p[o + 9] = bx; p[o + 10] = y; p[o + 11] = bz;
        for (let v = 0; v < 4; v++) { q[k + v * 4] = c[0]; q[k + v * 4 + 1] = c[1]; q[k + v * 4 + 2] = c[2]; q[k + v * 4 + 3] = v < 2 ? l.t : now; }
        P.addUpdateRange(o, 12); C.addUpdateRange(k, 16); P.needsUpdate = C.needsUpdate = true; head = (head + 1) % max; used = Math.max(used, head || max); g.setDrawRange(0, used * 6);
      }
      l.on = true; l.x = x; l.z = z; l.t = now; e[0] = ax; e[1] = y; e[2] = az; e[3] = bx; e[4] = y; e[5] = bz;
    },
    clear() { last.clear(); head = used = 0; g.setDrawRange(0, 0); },
  };
}
