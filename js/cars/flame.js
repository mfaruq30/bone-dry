// Exhaust flames: one additive HDR mesh per car, all pipes merged. Two noisy shells per pipe plus a camera-facing flare.
import * as THREE from 'three';
import { grungeTexture } from './material.js';

// Colours from the pipe outwards (linear, above 1 so bloom picks them up).
const LOOKS = {
  fuel:  { core: [2.2, 3.4, 9.0], mid: [9.0, 4.4, .95], tail: [4.6, .95, .08] },
  mini:  { core: [7.0, 7.4, 9.0], mid: [1.1, 3.6, 9.0], tail: [.25, .7, 4.6] },
  ether: { core: [8.0, 9.0, 8.0], mid: [1.3, 8.0, 3.4], tail: [.10, 2.8, 1.5] },
  pad:   { core: [9.0, 8.0, 6.0], mid: [9.0, 5.6, 1.2], tail: [4.6, 1.5, .10] },
};

const VERT = /* glsl */`
attribute vec3 aDir, aRad; attribute vec4 aT;                      // aT: along 0..1, around 0..1, pipe seed, layer (0 outer, 1 core, 2 flare)
uniform float uClock, uPower, uLen; uniform sampler2D tG;
varying vec4 vT; varying float vFace, vFade;
void main() {
  float f = aT.x, layer = aT.w, on = smoothstep(0., .25, uPower);
  float flick = texture2D(tG, vec2(uClock * .83 + aT.z * .37, aT.z * .61)).b;             // each pipe burns on its own
  float len = uLen * (.66 + .80 * flick) * on;
  vec3 p = position;
  if (layer < 1.5) {
    float core = layer, belly = mix(.75 + 1.75 * pow(f, .55) * (1. - f * .55), .62 + .25 * sin(f * 3.14), core);
    float r = belly * pow(max(0., 1. - f), mix(.42, .75, core)) * (.8 + .4 * flick);
    len *= mix(1., .46, core);
    float wob = f * f * .15 * uLen;
    vec3 side = normalize(cross(aDir, vec3(.31, .87, .22))), up = cross(side, aDir);
    vec3 sway = side * (texture2D(tG, vec2(uClock * 1.9 - f * .6, aT.z)).r - .5) + up * (texture2D(tG, vec2(aT.z, uClock * 1.7 - f * .6)).r - .42);
    p += aDir * len * f + aRad * r + sway * wob;
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    vec3 nv = normalize(normalMatrix * normalize(aRad)), av = normalize(normalMatrix * aDir), e = normalize(-mv.xyz);
    float axial = abs(dot(av, e)); vFace = mix(pow(abs(dot(nv, e)), 1.4), .55, axial * axial);   // soft rim from the side, full body from behind
    vFade = on; gl_Position = projectionMatrix * mv;
  } else {
    vec4 mv = modelViewMatrix * vec4(p + aDir * .10 * uLen, 1.);
    mv.xy += aRad.xy * (2.6 + 2.2 * flick) * (.4 + .6 * on); mv.z += .12;
    vFace = 1.; vFade = on * (.5 + .7 * flick); gl_Position = projectionMatrix * mv;
  }
  vT = aT;
}`;

const FRAG = /* glsl */`
uniform float uClock; uniform sampler2D tG; uniform vec3 uCore, uMid, uTail;
varying vec4 vT; varying float vFace, vFade;
void main() {
  if (vT.w > 1.5) {                                                // flare at the mouth
    float d = length(vT.xy); float a = exp(-d * d * 5.) * (1. - smoothstep(.7, 1., d));
    gl_FragColor = vec4((uMid * .34 + uCore * .16 * exp(-d * d * 22.)) * a * vFade, 0.); return;
  }
  float f = vT.x, core = vT.w;
  float n = texture2D(tG, vec2(vT.y + vT.z * .37, f * .55 - uClock * 2.6)).r * .6 + texture2D(tG, vec2(vT.y * 2. + vT.z, f * 1.2 - uClock * 4.4)).b * .4;
  float body = smoothstep(f * 1.05 - .28, f * 1.05 + .12, n + .12 - f * .22);              // tongues tear off towards the tip
  vec3 c = mix(uMid, uTail, smoothstep(.18, .75, f + (n - .5) * .4));
  if (core > .5) { float beads = .65 + .55 * sin(f * 26. - uClock * 60.); c = mix(uCore, uMid, smoothstep(.15, .95, f)) * beads; body = 1. - smoothstep(.55, 1., f); }
  else c = mix(uCore * .5, c, smoothstep(0., .16, f));
  gl_FragColor = vec4(c * body * vFace * vFade * mix(.42, .62, core), 0.);
}`;

/**
 * @param {{ p: number[], d: number[], r: number, len: number }[]} nozzles pipe mouths in the parent's space
 * @returns {{ mesh: THREE.Mesh, set(power: number, stretch: number, kind: string, clock: number): void, dispose(): void }}
 */
export function createFlames(nozzles) {
  const pos = [], dir = [], rad = [], t = [], d = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3();
  nozzles.forEach((n, k) => {
    d.set(...n.d).normalize(); u.set(0, 1, .013).cross(d).normalize(); w.crossVectors(d, u);
    const put = (f, a, layer, radius) => { const c = Math.cos(a * 6.28318) * radius, s = Math.sin(a * 6.28318) * radius; pos.push(...n.p); dir.push(d.x * n.len, d.y * n.len, d.z * n.len); rad.push(u.x * c + w.x * s, u.y * c + w.y * s, u.z * c + w.z * s); t.push(f, a, k * 1.37 + .21, layer); };
    for (const [layer, S, R, size] of [[0, 9, 9, 1], [1, 6, 6, .8]]) for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) put((i + a) / S, (j + b) / R, layer, n.r * size);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(...n.p); dir.push(d.x * n.len, d.y * n.len, d.z * n.len); rad.push(x * n.r, y * n.r, 0); t.push(x, y, k * 1.37 + .21, 2); }
  });
  const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute('position', F(pos, 3)); g.setAttribute('aDir', F(dir, 3)); g.setAttribute('aRad', F(rad, 3)); g.setAttribute('aT', F(t, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, -1), 6);
  const uniforms = { tG: { value: grungeTexture() }, uClock: { value: 0 }, uPower: { value: 0 }, uLen: { value: 1 }, uCore: { value: new THREE.Vector3(...LOOKS.fuel.core) }, uMid: { value: new THREE.Vector3(...LOOKS.fuel.mid) }, uTail: { value: new THREE.Vector3(...LOOKS.fuel.tail) } };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const mesh = new THREE.Mesh(g, mat); mesh.visible = false; mesh.renderOrder = 5;
  return {
    mesh,
    set(power, stretch, kind, clock) {
      mesh.visible = power > .01; if (!mesh.visible) return;
      const l = LOOKS[kind] || LOOKS.fuel;
      uniforms.uPower.value = power; uniforms.uLen.value = stretch; uniforms.uClock.value = clock;
      uniforms.uCore.value.set(...l.core); uniforms.uMid.value.set(...l.mid); uniforms.uTail.value.set(...l.tail);
    },
    dispose() { g.dispose(); mat.dispose(); },
  };
}
