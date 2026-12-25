// Builders for the shared world pieces: merge kit parts, painted sign faces, glowing parts, ground-hugging paint.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dustify } from '../render/materials.js';
import { shared, LAYER } from '../render/shared.js';
import { uvOf, SIGN, PAINT } from './art.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), C = new THREE.Color();

/** Matrix from a ground pose { x, y, z, yaw } relative to an origin pose (or the world). */
export function matrixOf(p, origin = null, scale = 1) {
  const m = new THREE.Matrix4().compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E.set(p.pitch || 0, p.yaw || 0, p.roll || 0, 'YXZ')), S.set(scale, scale, scale));
  if (origin) m.premultiply(M.compose(P.set(origin.x, origin.y, origin.z), Q.setFromEuler(E.set(0, origin.yaw || 0, 0, 'YXZ')), S.set(1, 1, 1)).invert());
  return m;
}

/** Merge built kit geometries [{ g, m: Matrix4, tint?: [[fromHex, toHex], ...] }] into one. tint swaps exact paint colours. */
export function mergeKit(list) {
  const geos = list.map(({ g, m, tint }) => {
    const k = g.clone(); if (m) k.applyMatrix4(m);
    if (tint) { const a = k.attributes.color.array; for (const [from, to] of tint) { C.set(from); const r = C.r, q = C.g, b = C.b; C.set(to); for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - r) < 2e-3 && Math.abs(a[i + 1] - q) < 2e-3 && Math.abs(a[i + 2] - b) < 2e-3) { a[i] = C.r; a[i + 1] = C.g; a[i + 2] = C.b; } } }
    return k;
  });
  const out = mergeGeometries(geos, false); for (const k of geos) k.dispose(); out.computeBoundingBox(); out.computeBoundingSphere(); return out;
}

/** Collects atlas-textured quads. pose: Matrix4; w x h metres in the local xy plane, facing local +z. */
export class Faces {
  constructor(atlas = SIGN, size = 2048) { this.atlas = atlas; this.size = size; this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  quad(name, w, h, p = [0, 0, 0], r = [0, 0, 0], { flip = false, matrix = null, crop = null } = {}) {
    let [u0, v0, u1, v1] = uvOf(this.atlas[name], this.size); if (crop) [u0, v0, u1, v1] = [u0 + (u1 - u0) * crop[0], v0 + (v1 - v0) * crop[1], u0 + (u1 - u0) * crop[2], v0 + (v1 - v0) * crop[3]];
    if (flip) [u0, u1] = [u1, u0];
    M.compose(P.set(...p), Q.setFromEuler(E.set(r[0], r[1], r[2], 'YXZ')), S.set(1, 1, 1)); if (matrix) M.premultiply(matrix);
    const n = new THREE.Vector3(0, 0, 1).transformDirection(M), b = this.pos.length / 3, v = new THREE.Vector3();
    for (const [x, y, s, t] of [[-0.5, -0.5, u0, v0], [0.5, -0.5, u1, v0], [0.5, 0.5, u1, v1], [-0.5, 0.5, u0, v1]]) { v.set(x * w, y * h, 0).applyMatrix4(M); this.pos.push(v.x, v.y, v.z); this.nor.push(n.x, n.y, n.z); this.uv.push(s, t); }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3); return this;
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.idx); g.computeBoundingBox(); g.computeBoundingSphere(); return g;
  }
}

/** Material for sign faces: lit paint that keeps a little of its own light, so boards still read in the shade. */
export function signMaterial(texture) {
  const m = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.62, metalness: 0.05, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.28 }); m.name = 'signs'; return dustify(m);
}

/**
 * Glowing parts of a place in one draw call. Every vertex has an HDR colour and an effect:
 *   'steady' | 'chase' (bulbs that run along a line, k = phase 0..1) | 'bay' (k = bay number: green and breathing when free, red when taken) | 'fuel' (k = bay, bubbling glass) | 'neon' (flickers) | 'lamp' (k = start lamp number)
 */
export const FX = { steady: 0, chase: 1, bay: 2, fuel: 4, neon: 5, lamp: 6 };
export class Glow {
  constructor() { this.parts = []; }
  add(geometry, color, gain, fx = 'steady', k = 0, p = [0, 0, 0], r = [0, 0, 0]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone(), n = g.attributes.position.count; for (const a of Object.keys(g.attributes)) if (a !== 'position') g.deleteAttribute(a);
    g.applyMatrix4(M.compose(P.set(...p), Q.setFromEuler(E.set(r[0], r[1], r[2], 'YXZ')), S.set(1, 1, 1))); C.set(color); const c = new Float32Array(n * 3), f = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { c[i * 3] = C.r * gain; c[i * 3 + 1] = C.g * gain; c[i * 3 + 2] = C.b * gain; f[i * 2] = FX[fx]; f[i * 2 + 1] = k; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aFx', new THREE.BufferAttribute(f, 2)); this.parts.push(g); return this;
  }
  build(matrix) { const g = mergeGeometries(this.parts, false); if (matrix) g.applyMatrix4(matrix); g.computeBoundingBox(); g.computeBoundingSphere(); return g; }
}

/** One per place, because uBay (0 free .. 1 taken, per bay) and uLamp (start lights) differ. */
export function glowMaterial() {
  const u = { uBay: { value: new THREE.Vector4() }, uPump: { value: new THREE.Vector4() }, uLamps: { value: new THREE.Vector4() }, uGo: { value: 0 }, uTime: shared.uTime };
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }); m.name = 'world glow'; m.toneMapped = false; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aFx; uniform vec4 uBay, uPump, uLamps; uniform float uGo; varying vec3 vGP; varying float vFuel;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ float T = uTime, k = aFx.y, f = aFx.x, a = 1.0; int b = int(k + 0.5); vGP = position; vFuel = -1.0;
  if (f > 0.5 && f < 1.5) a = 0.35 + 1.9 * step(0.72, fract(k - T * 0.9));
  else if (f < 2.5 && f > 1.5) { a = mix(0.85 + 0.55 * sin(T * 4.5 - position.z * 0.9), 1.0, uBay[b]); vColor.rgb = mix(vColor.rgb, vec3(2.6, 0.10, 0.012), uBay[b]); }
  else if (f < 4.5 && f > 3.5) { a = 0.75 + 0.9 * uPump[b]; vFuel = uPump[b]; }
  else if (f < 5.5 && f > 4.5) a = 0.86 + 0.14 * sin(T * 31.0 + k * 9.0) * step(0.93, fract(sin(floor(T * 7.0) + k * 17.0) * 43.7)) - 0.55 * step(0.975, fract(sin(floor(T * 11.0) + k * 3.0) * 91.3));
  else if (f > 5.5) a = 0.04 + uLamps[b];
  vColor.rgb *= a;
  if (f > 5.5) vColor.rgb = mix(vColor.rgb, vec3(0.5, 6.0, 2.0) * 1.3, uGo); }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying vec3 vGP; varying float vFuel;')
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vFuel >= 0.0) { float w = sin(vGP.y * 26.0 - uTime * (2.0 + 9.0 * vFuel) + sin(vGP.x * 19.0 + vGP.z * 17.0) * 2.0); diffuseColor.rgb *= 0.72 + 0.30 * w * (0.35 + 0.65 * vFuel); }`);
    // the patcher declares uTime itself; keep one declaration
    s.fragmentShader = s.fragmentShader.replace('uniform float uTime; varying vec3 vGP;', 'varying vec3 vGP;');
  };
  m.customProgramCacheKey = () => 'world-glow'; return dustify(m);
}

// ---------------------------------------------------------------- paint on the ground
/** Height of the drawn ground (the finest terrain triangles, not the smooth curve through them). */
export function meshHeight(terrain, x, z) {
  const { H, n: N, cell: K, min: M0 } = terrain, fx = Math.min(N - 1.001, Math.max(0, (x - M0) / K)), fz = Math.min(N - 1.001, Math.max(0, (z - M0) / K)), X = fx | 0, Z = fz | 0, u = fx - X, v = fz - Z, c = Z * N + X;
  const a = H[c], b = H[c + 1], d = H[c + N], e = H[c + N + 1];
  if ((X + Z) & 1) return u + v <= 1 ? a + u * (b - a) + v * (d - a) : e + (1 - u) * (d - e) + (1 - v) * (b - e);
  return u >= v ? a + u * (b - a) + v * (e - b) : a + v * (d - a) + u * (e - d);
}

/** Paint, stains and skid marks that follow the road and the ground. Everything ends up in one mesh. */
export class GroundPaint {
  constructor(track, terrain) { this.track = track; this.terrain = terrain; this.pos = []; this.nor = []; this.uv = []; this.col = []; this.idx = []; }
  /**
   * Paint one stamp. It is centred at distance s, lat metres right of the centre line, w metres across the road and l metres along it.
   * turn rotates it on the ground (radians, + = clockwise seen from above). tint multiplies the paint, alpha is its strength.
   */
  stamp(name, s, lat, w, l, { route, turn = 0, tint = 0xffffff, alpha = 1, repeat = 1, step = 0.8, lift = 0.02, matrix = null } = {}) {
    const [u0, v0, u1, v1] = uvOf(PAINT[name], 1024), nx = Math.max(1, Math.round(w / step)), nz = Math.max(1, Math.round(l / repeat / step)), n = {}, p = {}, cs = Math.cos(turn), sn = Math.sin(turn); C.set(tint);
    for (let k = 0; k < repeat; k++) {
      const base = this.pos.length / 3, mid = (k + 0.5) / repeat - 0.5;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const a = (i / nx - 0.5) * w, b = ((j / nz - 0.5) / repeat + mid) * l; let x, z;
        if (matrix) { P.set(-a * cs - b * sn, 0, b * cs - a * sn).applyMatrix4(matrix); x = P.x; z = P.z; } else { this.track.at(s + b * cs - a * sn, lat + a * cs + b * sn, route, p); x = p.x; z = p.z; }
        this.terrain.normal(x, z, n); this.pos.push(x, meshHeight(this.terrain, x, z) + lift, z); this.nor.push(n.x, n.y, n.z);
        this.uv.push(u0 + (u1 - u0) * i / nx, v0 + (v1 - v0) * j / nz); this.col.push(C.r, C.g, C.b, alpha);
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = base + j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1; this.idx.push(a, b, c, b, d, c); }
    }
    return this;
  }
  build(material) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4)); g.setIndex(this.idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material); m.receiveShadow = true; m.layers.set(LAYER.NOREFLECT); m.renderOrder = -5; m.name = 'ground paint'; return m;
  }
}
export function paintMaterial(texture) {
  const m = new THREE.MeshStandardMaterial({ map: texture, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }); m.name = 'ground paint'; return dustify(m);
}
