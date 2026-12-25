// Sunlit and shaded dust in the air: a few taps along each view ray into the shadow map the engine bakes for the whole world.
// Cliffs, cranes and flags throw visible shade through the haze. Draws first in the overlay pass, so it needs no new shadow work.
import * as THREE from 'three';
import { fx, DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, toOverlay } from './dust.js';

const FRAG = /* glsl */`
varying vec3 vRay; uniform highp sampler2DShadow tFar; uniform mat4 uFarM; uniform float uFarOn, uSunPower, uThick;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  if (uSoft < 0.5 || uFarOn < 0.5) discard;
  float z = min(bdSceneZ(bdScreenUv()), 140.0), L = length(vRay), len = z * L; vec3 rd = vRay / L;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), lit = 0.0, sum = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jit) / float(STEPS); t *= t; float d = t * len; vec3 p = cameraPosition + rd * d;   // steps grow with distance
    float w = (2.0 * sqrt(t) + 0.06) * exp(-uFogHeight.y * max(p.y - uFogHeight.x, 0.0) - d * 0.006);
    lit += w * texture(tFar, (uFarM * vec4(p, 1.0)).xyz); sum += w;
  }
  lit /= max(sum, 1e-4); float c = max(dot(rd, uSunDir), 0.0), haze = 1.0 - exp(-len * (0.0035 + uFogDensity * 2.2));
  vec3 beam = uSunColor * vec3(1.0, 0.76, 0.50) * uSunPower * (0.026 + 0.24 * pow(c, 5.0));
  gl_FragColor = vec4(beam * lit * haze * uThick, haze * (1.0 - lit) * 0.42 * uThick);
}`;

/** @param {THREE.Scene} scene @param {number} thick 0..1: how dusty the air is */
export function createAir(scene, thick = 0.5) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const m = new THREE.ShaderMaterial({ name: 'air', transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, defines: { STEPS: 12, BDQ: 0 },
    uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, tFar: fx.tFar, uFarM: fx.uFarM, uFarOn: fx.uFarOn, uSunPower: fx.uSunPower, uThick: { value: thick } },
    vertexShader: 'varying vec3 vRay; void main() { vec2 n = position.xy; vRay = transpose(mat3(viewMatrix)) * vec3(n.x / projectionMatrix[0][0], n.y / projectionMatrix[1][1], -1.0); gl_Position = vec4(n, 0.0, 1.0); }', fragmentShader: FRAG });
  const mesh = new THREE.Mesh(g, m); mesh.name = 'air'; mesh.frustumCulled = false; mesh.renderOrder = -20; scene.add(mesh); toOverlay(scene, mesh); return mesh;
}
