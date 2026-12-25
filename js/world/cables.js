// All hanging lines of the map in one draw call: pump hoses and harpoon cables. One tube, bent in the vertex shader.
import * as THREE from 'three';
import { dustify } from '../render/materials.js';

const MAX = 32, SEG = 20, SIDES = 7;

export function createCables() {
  const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
  for (let i = 0; i <= SEG; i++) for (let j = 0; j < SIDES; j++) { const a = j / SIDES * Math.PI * 2; pos.push(i / SEG, Math.cos(a), Math.sin(a)); }
  for (let i = 0; i < SEG; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES, c = a + SIDES, d = b + SIDES; idx.push(a, b, c, b, d, c); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const mk = (n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const aA = mk(4), aB = mk(4), aTint = mk(4); g.setAttribute('aA', aA); g.setAttribute('aB', aB); g.setAttribute('aTint', aTint); g.instanceCount = 0;   // A: start + radius, B: end + sag, tint: colour + sideways swing
  const m = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1 }); m.name = 'cables';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aA, aB, aTint; varying vec3 vTint;
vec3 cabPoint(float t) { vec3 d = aB.xyz - aA.xyz, side = normalize(vec3(-d.z, 0.0, d.x) + vec3(1e-4, 0.0, 0.0)); float k = 4.0 * t * (1.0 - t); return aA.xyz + d * t - vec3(0.0, aB.w * k, 0.0) + side * aTint.w * k; }`)
      .replace('#include <beginnormal_vertex>', `vTint = aTint.rgb; float cT = position.x; vec3 cP = cabPoint(cT), cD = normalize(cabPoint(min(cT + 0.02, 1.0)) - cabPoint(max(cT - 0.02, 0.0)) + vec3(1e-5));
vec3 cU = normalize(cross(cD, abs(cD.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), cW = cross(cU, cD), objectNormal = cU * position.y + cW * position.z;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = cP + objectNormal * aA.w;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTint;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vTint;');
  };
  m.customProgramCacheKey = () => 'world-cables'; dustify(m);
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.userData.dynamic = true; mesh.name = 'cables';
  const c = new THREE.Color(); let used = 0; const spare = [];
  return {
    mesh,
    /** Reserve a cable. Returns its id. */
    add({ radius = .03, color = 0x222222 } = {}) { const id = spare.length ? spare.pop() : used++; if (id >= MAX) return -1; c.set(color); aA.setW(id, radius); aTint.setXYZ(id, c.r, c.g, c.b); aTint.needsUpdate = true; g.instanceCount = Math.max(g.instanceCount, id + 1); return id; },
    set(id, a, b, sag = 0, swing = 0) { if (id < 0) return; aA.setXYZ(id, a.x, a.y, a.z); aB.setXYZW(id, b.x, b.y, b.z, sag); aTint.setW(id, swing); aA.needsUpdate = aB.needsUpdate = aTint.needsUpdate = true; },
    /** Collapse a cable to a point (hidden) and give its slot back. */
    remove(id) { if (id < 0) return; aA.setXYZ(id, 0, -999, 0); aB.setXYZW(id, 0, -999, 0, 0); aA.needsUpdate = aB.needsUpdate = true; spare.push(id); },
    dispose() { g.dispose(); m.dispose(); mesh.removeFromParent(); },
  };
}
