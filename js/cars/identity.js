// Who is driving: flag, rear plate, painted numbers and the driver's scarf, all in the player's colour with the player's shape.
// One canvas atlas and one mesh per car, so the whole identity is a single draw call.
import * as THREE from 'three';
import { dustify } from '../render/materials.js';
import { grungeTexture } from './material.js';

const W = 1024, H = 512;
const REGION = { flag: [0, 0, 640, 384], scarf: [0, 392, 640, 112], plate: [648, 0, 376, 228], number: [648, 236, 256, 268], shape: [912, 236, 112, 112] };

// Stencil digits as thick strokes in a 0.6 x 1 box. Drawn here so the game needs no font file.
const DIGITS = [
  [[[.1, .1], [.5, .1], [.5, .9], [.1, .9], [.1, .1]]],
  [[[.12, .26], [.32, .1], [.32, .9]], [[.10, .9], [.54, .9]]],
  [[[.1, .28], [.1, .1], [.5, .1], [.5, .46], [.1, .72], [.1, .9], [.54, .9]]],
  [[[.08, .1], [.5, .1], [.5, .9], [.08, .9]], [[.2, .49], [.5, .49]]],
  [[[.42, .96], [.42, .1], [.08, .62], [.58, .62]]],
  [[[.52, .1], [.1, .1], [.1, .46], [.5, .46], [.5, .9], [.06, .9]]],
  [[[.5, .1], [.1, .1], [.1, .9], [.5, .9], [.5, .48], [.1, .48]]],
  [[[.06, .1], [.52, .1], [.52, .22], [.24, .96]]],
  [[[.1, .1], [.5, .1], [.5, .9], [.1, .9], [.1, .1]], [[.1, .49], [.5, .49]]],
  [[[.1, .9], [.5, .9], [.5, .1], [.1, .1], [.1, .52], [.5, .52]]],
];

function stencil(text, height, ink) {
  const s = String(text ?? ''), w = Math.ceil(height * (.66 * s.length + .06)), c = document.createElement('canvas'); c.width = w + 8; c.height = height + 8;
  const g = c.getContext('2d'); g.translate(4, 4); g.strokeStyle = ink; g.lineWidth = height * .19; g.lineJoin = 'bevel'; g.lineCap = 'butt';
  [...s].forEach((ch, i) => {
    const d = DIGITS[+ch]; if (!d) return;
    for (const line of d) {
      g.beginPath();
      const closed = line.length > 3 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1], P = closed ? line.slice(0, -1) : line;
      const at = (q) => [(q[0] + .03 + i * .66) * height, q[1] * height];
      P.forEach((q, k) => {                                        // cut every corner, like tape on sheet metal
        const a = P[(k + P.length - 1) % P.length], b = P[(k + 1) % P.length], end = !closed && (k === 0 || k === P.length - 1);
        const near = (o) => { const L = Math.hypot(o[0] - q[0], o[1] - q[1]) || 1, t = Math.min(.08, L * .4) / L; return at([q[0] + (o[0] - q[0]) * t, q[1] + (o[1] - q[1]) * t]); };
        if (end) (k ? g.lineTo(...at(q)) : g.moveTo(...at(q))); else { const [p, r] = [near(a), near(b)]; k ? g.lineTo(...p) : g.moveTo(...p); g.lineTo(...r); }
      });
      if (closed) g.closePath(); g.stroke();
    }
    g.globalCompositeOperation = 'destination-out'; g.fillRect((.28 + .03 + i * .66) * height, 0, height * .045, height); g.globalCompositeOperation = 'source-over';   // stencil bridge
  });
  return c;
}

// Player shape as a path centred on x, y.
function shapePath(g, shape, x, y, r) {
  g.beginPath();
  if (shape === 'circle') g.arc(x, y, r * .92, 0, 7);
  else if (shape === 'square') g.rect(x - r * .82, y - r * .82, r * 1.64, r * 1.64);
  else if (shape === 'diamond') { g.moveTo(x, y - r * 1.12); g.lineTo(x + r * .92, y); g.lineTo(x, y + r * 1.12); g.lineTo(x - r * .92, y); }
  else if (shape === 'triangle') { g.moveTo(x, y - r); g.lineTo(x + r * 1.08, y + r * .84); g.lineTo(x - r * 1.08, y + r * .84); }
  g.closePath();
}

function paintAtlas({ color, shape, number }) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const tone = new THREE.Color(color), lum = tone.r * .3 + tone.g * .6 + tone.b * .1, ink = lum > .28 ? '#14100c' : '#efe6cc', other = lum > .28 ? '#efe6cc' : '#14100c';
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const put = (img, x, y) => g.drawImage(img, Math.round(x - img.width / 2), Math.round(y - img.height / 2));
  const spray = (x, y, w, h, n, tint, a, max) => { g.fillStyle = tint; for (let i = 0; i < n; i++) { g.globalAlpha = a * rnd(); g.beginPath(); g.arc(x + rnd() * w, y + rnd() * h, max * rnd() ** 2 + .6, 0, 7); g.fill(); } g.globalAlpha = 1; };

  // flag: shape large at the hoist, number at the fly, sewn hem and a patch
  { const [x, y, w, h] = REGION.flag; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = color; g.fillRect(x, y, w, h);
    g.fillStyle = ink; g.fillRect(x, y, 30, h);
    if (shape) { shapePath(g, shape, x + 196, y + h / 2, 132); g.fill(); g.fillStyle = color; put(stencil(number, 118, color), x + 196, y + h / 2 + (shape === 'triangle' ? 34 : 0)); }
    g.fillStyle = ink; put(stencil(number, 250, ink), x + (shape ? 470 : 330), y + h / 2);
    g.strokeStyle = ink; g.globalAlpha = .35; g.lineWidth = 3; g.setLineDash([14, 9]); g.strokeRect(x + 42, y + 14, w - 60, h - 28); g.setLineDash([]); g.globalAlpha = 1;
    spray(x, y, w, h, 260, '#3a2a18', .20, 26); g.restore(); }
  { const [x, y, w, h] = REGION.scarf; g.fillStyle = color; g.fillRect(x, y, w, h); g.fillStyle = other; g.fillRect(x + w * .72, y, 26, h); g.fillRect(x + w * .82, y, 26, h); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); spray(x, y, w, h, 60, '#3a2a18', .2, 20); g.restore(); }
  // plate: enamel sign, player colour field, black frame, scratches
  { const [x, y, w, h] = REGION.plate; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#14100c'; g.fillRect(x, y, w, h); g.fillStyle = color; g.fillRect(x + 11, y + 11, w - 22, h - 22);
    g.fillStyle = ink; if (shape) { shapePath(g, shape, x + 108, y + h / 2 + (shape === 'triangle' ? 8 : 0), 68); g.fill(); }
    put(stencil(number, 164, ink), x + (shape ? 262 : w / 2), y + h / 2);
    g.fillStyle = '#6b5f50'; for (const [a, b] of [[24, 24], [w - 24, 24], [24, h - 24], [w - 24, h - 24]]) { g.beginPath(); g.arc(x + a, y + b, 6.5, 0, 7); g.fill(); }
    spray(x, y, w, h, 34, '#5a2c14', .9, 10); spray(x, y + h * .6, w, h * .4, 60, '#6d4a2a', .25, 24); g.restore(); }
  // door number: brushed on, no background
  { const [x, y, w, h] = REGION.number; put(stencil(number, 224, '#e9dfc4'), x + w / 2, y + h / 2);
    g.globalCompositeOperation = 'destination-out'; spray(x, y, w, h, 90, '#000', 1, 6); g.globalCompositeOperation = 'source-over'; }
  if (shape) { const [x, y, w, h] = REGION.shape; g.fillStyle = color; shapePath(g, shape, x + w / 2, y + h / 2 + 2, 48); g.fill(); g.strokeStyle = '#14100c'; g.lineWidth = 5; g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const CLOTH_PARS = /* glsl */`
attribute vec4 aCloth; attribute vec4 aRoot; varying vec3 vCloth;  // aCloth: metres from the hoist, height on the hoist, length (0 = rigid), phase. aRoot: hoist point, yaw
uniform float uFlow, uClock, uSway; uniform mat4 uCarrier;`;
// The rest position only matters to passes that skip this shader. Here the cloth is rebuilt from its hoist point every frame.
const CLOTH_POS = /* glsl */`
vCloth = vec3(aCloth.x, aCloth.z, aCloth.w);
vec3 cN = objectNormal;
if (aCloth.x < 0.) { transformed = (uCarrier * vec4(position, 1.)).xyz; cN = mat3(uCarrier) * cN; }   // plate bolted to a mudguard that moves with its wheel
if (aCloth.z > 0.) {
  float s = aCloth.x / aCloth.z, yaw = aRoot.w + uSway * s, slack = 1. - uFlow;
  vec3 dirF = vec3(-sin(yaw), 0., -cos(yaw)), latF = vec3(dirF.z, 0., -dirF.x);
  float k = 6.2 / max(aCloth.z, .5), ph = uClock + aCloth.w, th = slack * 1.32 + .10;
  float env = s * (1.6 - .6 * s) * aCloth.z, a1 = mix(.05, .105, uFlow), a2 = mix(.03, .045, uFlow);
  float w1 = k * aCloth.x - ph + aCloth.y * .9, w2 = 2.3 * k * aCloth.x - ph * 1.7 + aCloth.y * 2.1;
  float lat = env * (a1 * sin(w1) + a2 * sin(w2)), slope = env * k * (a1 * cos(w1) + 2.3 * a2 * cos(w2));
  float run = aCloth.x * cos(th) * (1. - .06 * uFlow), drop = aCloth.x * sin(th) + .05 * env * sin(w1 * .7 + 1.);
  transformed = aRoot.xyz + vec3(0., aCloth.y * (1. - .30 * slack * s) - drop, 0.) + dirF * run + latF * lat;
  cN = normalize(latF - dirF * slope);
}`;

/**
 * @param {{ color: string, shape: string, number: number }} id
 * @param {{ flag: object, plate: object, decals?: object[], scarves?: object[] }} spec placement from the car model
 */
export function createIdentity(id, spec) {
  const pos = [], nor = [], uv = [], cloth = [], root = [], idx = [];
  const at = (region, u, v) => { const [x, y, w, h] = REGION[region]; return [(x + u * w) / W, 1 - (y + v * h) / H]; };
  const quat = new THREE.Quaternion(), eul = new THREE.Euler(), v = new THREE.Vector3();
  const decal = (region, { p, w, h, r = [0, 0, 0], glow = 0, hub }) => {
    quat.setFromEuler(eul.set(...r)); const o = pos.length / 3;
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      v.set((a - .5) * w, (.5 - b) * h, 0).applyQuaternion(quat); pos.push(v.x + p[0], v.y + p[1], v.z + p[2]); v.set(0, 0, 1).applyQuaternion(quat); nor.push(v.x, v.y, v.z);
      uv.push(...at(region, a, b)); cloth.push(hub === undefined ? 0 : -1, 0, 0, glow); root.push(0, 0, 0, 0);
    }
    idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  };
  const strip = (region, { p, len, h, yaw, phase = 0 }, nx, ny) => {
    const o = pos.length / 3;
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) {
      const q = i / nx * len, y = (.5 - j / ny) * h; pos.push(p[0] - Math.sin(yaw) * q, p[1] + y, p[2] - Math.cos(yaw) * q); nor.push(-Math.cos(yaw), 0, Math.sin(yaw));
      uv.push(...at(region, i / nx, j / ny)); cloth.push(q, y, len, phase); root.push(p[0], p[1], p[2], yaw);
      if (i < nx && j < ny) { const a = o + i * (ny + 1) + j, b = a + ny + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    }
  };
  strip('flag', spec.flag, 16, 5);
  for (const s of spec.scarves || []) strip('scarf', s, 10, 1);
  decal('plate', { glow: .35, ...spec.plate });
  for (const d of spec.decals || []) if (d.region !== 'shape' || id.shape) decal(d.region || 'number', d);

  const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n);
  g.setAttribute('position', F(pos, 3)); g.setAttribute('normal', F(nor, 3)); g.setAttribute('uv', F(uv, 2)); g.setAttribute('aCloth', F(cloth, 4)); g.setAttribute('aRoot', F(root, 4)); g.setIndex(idx);
  g.computeBoundingSphere(); g.boundingSphere.radius += .4;
  const map = paintAtlas(id), uniforms = { uFlow: { value: 0 }, uClock: { value: 0 }, uSway: { value: 0 }, uCarrier: { value: new THREE.Matrix4() }, tG: { value: grungeTexture() } };
  const m = new THREE.MeshStandardMaterial({ map, roughness: .82, metalness: 0, side: THREE.DoubleSide, alphaTest: .5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + CLOTH_PARS)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\nvec3 transformed = position;\n${CLOTH_POS}\nobjectNormal = cN;`)
      .replace('#include <begin_vertex>', '');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCloth; uniform sampler2D tG;')
      .replace('#include <map_fragment>', `vec2 cUv = vMapUv;
        if (vCloth.y > 0. && !gl_FrontFacing) cUv.x = ${(640 / W).toFixed(5)} - cUv.x;            // both faces of the flag read left to right
        vec4 cTex = texture2D(map, cUv); diffuseColor *= cTex;
        if (vCloth.y > 0.) {                                                                     // frayed fly edge, moth holes, sun fade
          vec4 cN1 = texture2D(tG, vec2(vMapUv.y * 1.7, vMapUv.x * .6 + vCloth.z)); float s = vCloth.x / vCloth.y;
          if (s > .985 - .30 * cN1.g * cN1.r || (s > .3 && texture2D(tG, vMapUv * 1.1 + vCloth.z).r > .955)) discard;
          diffuseColor.rgb *= .72 + .5 * cN1.r;
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        #if NUM_DIR_LIGHTS > 0
          if (vCloth.y > 0.) totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * max(dot(-normal, directionalLights[0].direction), 0.) * .15;   // sun through cloth
        #endif
        totalEmissiveRadiance += diffuseColor.rgb * (vCloth.y > 0. ? .06 : vCloth.z);                // keeps the player colour readable in shade`);
  };
  m.customProgramCacheKey = () => 'bonedry-identity'; dustify(m);
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, uniforms); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + CLOTH_PARS).replace('#include <begin_vertex>', `vec3 transformed = position, objectNormal = vec3(0.);\n${CLOTH_POS}`); };
  depth.customProgramCacheKey = () => 'bonedry-identity-depth';
  const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; mesh.customDepthMaterial = depth; mesh.matrixAutoUpdate = false;
  return { mesh, uniforms, dispose() { g.dispose(); map.dispose(); m.dispose(); depth.dispose(); } };
}
