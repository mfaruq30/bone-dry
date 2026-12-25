// The dunes, drawn: a leviathan's skeleton arching over the road, its skull staring down the bend, dead pylons with cut cables,
// trucks going under, sand streaming off the crests, geysers in the rib cut. Layout and collisions: sim/zones/dunes.js.
import * as THREE from 'three';
import { Kit, MAT, curve, paint, skin } from '../../cars/kit.js';
import { kitMaterial } from '../../cars/material.js';
import { LAYER } from '../../render/shared.js';
import { DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, fx, patch, toOverlay } from '../../render/dust.js';
import { tex } from '../../render/noise.js';
import { CUT_ARCHES, NECK, PYLONS, RIBS, TAIL, WIND, crestLine, duneHeight } from '../../sim/zones/dunes.js';
import { noise2 } from '../../sim/noise.js';
import { groundStrips, instanced, makeDrift, merged, pose } from './salt.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), lerp = (a, b, t) => a + (b - a) * t, clamp = (x, a, b) => (x < a ? a : x > b ? b : x), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (i, j = 0) => { const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return n - Math.floor(n); };
const BONE = { c: '#ffffff', r: .8, m: 0, w: .2 }, STAIN = { c: '#c9a878', r: .85, m: 0, w: .3 }, DARKBONE = { c: '#6e5337', r: .9, m: 0, w: .3 };

// ================================================================ bone
/** Old bone in the sun: chalky, split along the grain, stained where it meets the sand. Reads the kit's vertex colours and baked shade. */
function makeBone() {
  const m = new THREE.MeshStandardMaterial({ color: '#d8c7a4', vertexColors: true, roughness: .78 }); m.name = 'bone';
  return patch(m, {
    key: 'bone', object: true, uniforms: { tRock: { value: tex('rock') }, tMetal: { value: tex('metal') } }, vPars: 'attribute vec4 aSurf, aEdge; varying vec4 vSf, vGr;', vBegin: 'vSf = aSurf; vGr = aEdge;',
    fPars: 'uniform sampler2D tRock, tMetal; varying vec4 vSf, vGr;',
    surface: /* glsl */`
vec3 No = normalize(sN * vO2W), Wt = bdTriW(No), Po = vOPos; float m1, m2;
vec4 a = bdTri(tRock, Po * 0.105, Wt, m1), b = bdTri(tRock, Po * 0.43 + 0.2, Wt, m2); vec4 n = bdTriRaw(tNoise, Po * 0.045, Wt), p = bdTriRaw(tMetal, Po * 0.5, Wt);
// long drying splits follow the grain: aEdge.xy = metres along and around the bone
vec4 g1 = texture2D(tNoise, vec2(vGr.x * 0.035, vGr.y * 0.55)), g2 = texture2D(tNoise, vec2(vGr.x * 0.10 + 0.3, vGr.y * 1.9));
float split = smoothstep(0.60, 0.70, g1.g * 0.65 + g2.r * 0.40) * step(vGr.z, 8.0), ck = max(m1 * 0.75, m2 * 0.35) * smoothstep(0.35, 0.65, n.g);
sAlbedo *= (0.74 + 0.42 * n.r) * (0.86 + 0.26 * p.a);
sAlbedo = mix(sAlbedo, sAlbedo * vec3(0.70, 0.50, 0.32), smoothstep(0.46, 0.72, n.g * 0.6 + g1.r * 0.4) * 0.60);
sAlbedo = mix(sAlbedo, sAlbedo * vec3(0.30, 0.205, 0.13), clamp(split * 0.62 + ck * 0.80, 0.0, 0.9));
float ao = vSf.w; sAlbedo *= mix(vec3(0.24, 0.165, 0.115), vec3(1.0), smoothstep(0.12, 0.95, ao));
sN = normalize(vO2W * (No + a.xyz * 0.38 + b.xyz * 0.24)); sRough = 0.72 + 0.22 * p.a; sAO = mix(0.30, 1.0, ao) * (1.0 - 0.45 * max(ck, split * 0.8));
float gr = texture2D(tNoise, vWPos.xz * 0.21).r, up = smoothstep(0.62, 0.94, sN.y + (gr - 0.5) * 0.7);
sAlbedo = mix(sAlbedo, vec3(0.56, 0.29, 0.115) * (0.8 + 0.4 * gr), up * 0.42);`,
    light: /* glsl */`
#if NUM_DIR_LIGHTS > 0
{ float thin = pow(1.0 - clamp(abs(dot(sN, normalize(cameraPosition - vWPos))), 0.0, 1.0), 2.5), into = pow(max(dot(normalize(vWPos - cameraPosition), uSunDir), 0.0), 2.0);
  reflectedLight.directDiffuse += directionalLights[0].color * vec3(0.95, 0.52, 0.24) * thin * into * 0.16; }
#endif`,
  });
}
/** Bent, tapering bone through points. rad(t) => [across, thick]; `flat` is the direction the wide side faces. Writes grain coordinates into aEdge. */
function boneTube(pts, rad, wide, { rings = 20, seg = 11, broken = false, seed = 1, lump = .07 } = {}) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), L = c.getLength(), R = [], t = V(0, 0, 0), u = V(0, 0, 0), w = V(0, 0, 0);
  for (let i = 0; i <= rings; i++) {
    const q = i / rings, p = c.getPointAt(q); c.getTangentAt(q, t); u.copy(wide).addScaledVector(t, -wide.dot(t)).normalize(); w.crossVectors(t, u); const [a, b] = rad(q), ring = [];
    for (let j = 0; j < seg; j++) { const an = j / seg * Math.PI * 2, k = 1 + lump * noise2(q * L * .33 + seed * 7.1, j * .9 + seed) + lump * .6 * noise2(q * L * 1.1, j * 1.7 + seed * 3), ca = Math.cos(an) * a * k, sa = Math.sin(an) * b * k * (Math.sin(an) < 0 ? .82 : 1), e = broken && i === rings ? (hash(j, seed) - .3) * a * 1.7 : 0; ring.push([p.x + u.x * ca + w.x * sa + t.x * e, p.y + u.y * ca + w.y * sa + t.y * e, p.z + u.z * ca + w.z * sa + t.z * e]); }
    R.push(ring);
  }
  const s = skin(R, { crease: 1.2, seamI: [0, rings], seamJ: [0, seg] }); for (let i = 0; i < s.edge.length; i += 4) { s.edge[i + 2] = 1; s.edge[i + 3] = 1; } return s;
}

function skeleton(ctx) {
  const { at, height, props } = ctx, k = new Kit(), verts = [], up = V(0, 1, 0);
  const road = (s, lat, y, sand) => { const p = at(s, lat); return V(p.x, sand ? height(p.x, p.z) + y : Math.max(at(s, 0).y, 0) + y, p.z); };
  const top = curve(RIBS.map((r) => [r.s, r.h]));
  // Rib pairs
  for (const r of RIBS) for (const side of [-1, 1]) {
    const p0 = at(r.s), reach = p0.hw + r.out, left = side < 0 ? r.brokenL : r.brokenR, pts = [], along = V(p0.tx, 0, p0.tz), foot = road(r.s, side * reach, -1.8, true), spine = p0.y + r.h, N = 9;
    for (let i = 0; i <= N; i++) { const u = i / N, th = u * Math.PI / 2, lat = side * (reach + 1.1 * Math.sin(Math.PI * u)) * Math.pow(Math.sin(th), .80), y = foot.y + (spine - .5 - foot.y) * Math.pow(Math.max(0, Math.cos(th)), .66), ds = r.sweep * Math.pow(1 - u, 1.4) + .5 * Math.sin(u * 5 + r.i), q = at(r.s + ds, lat); pts.push(V(q.x, i === N ? foot.y : y, q.z)); }
    const rad = (t) => { const a = r.rad * (.80 + .42 * Math.sin(Math.PI * clamp(t * 1.25 + .12, 0, 1)) - .30 * t); return [a * 1.42, a * .74]; };
    if (left) { // stump from the sand up, and the rest of it lying at its foot
      const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal'), st = []; for (let i = 0; i <= 6; i++) st.push(c.getPointAt(1 - left * i / 6)); k.add(boneTube(st, (t) => rad(1 - left * t), along, { broken: true, seed: r.i * 2 + side, rings: 12 }), BONE);
      if (left < .8) { const hang = []; for (let i = 0; i <= 4; i++) hang.push(c.getPointAt((1 - left) * .5 * i / 4)); k.add(boneTube(hang, (t) => rad((1 - left) * .5 * t), along, { broken: true, seed: r.i + 31, rings: 10 }), BONE); }
    } else k.add(boneTube(pts, rad, along, { seed: r.i * 2 + side + 3, rings: 24 }), BONE);
  }
  // The shortcut's own arches: two crossed tusks each
  for (const [n, a] of CUT_ARCHES.entries()) for (const side of [-1, 1]) { const f = at(a.s, side * 8.6, 'ribcut'), al = V(f.tx, 0, f.tz), pts = []; for (let i = 0; i <= 8; i++) { const u = i / 8, th = u * 1.86, q = at(a.s + side * u * .9, side * (8.6 + .9 * Math.sin(u * 3.1)) * Math.cos(th * .92), 'ribcut'); pts.push(V(q.x, height(f.x, f.z) - 1.5 + (a.h + 1.5) * Math.sin(Math.min(th, 1.75)) / Math.sin(1.57) * (1 - .06 * u), q.z)); }
    k.add(boneTube(pts, (t) => { const q = .62 * (1.08 - .86 * t * t); return [q * 1.1, q * .85]; }, al, { seed: 60 + n * 2 + side, rings: 18, seg: 9 }), n === 1 ? STAIN : BONE); }
  // Loose bones by the road
  for (const [s, lat, len, yaw, r] of [[1552, -26, 9, 1.7, .5], [1604, 21, 7, 2.2, .45], [1690, 18, 6, 1.1, .4], [1664, -17.4, 5, .3, .34], [1500, 23, 10, 1.9, .55]]) { const p = at(s, lat), d = V(Math.sin(p.yaw + yaw), 0, Math.cos(p.yaw + yaw)), pts = []; for (let i = 0; i <= 4; i++) { const u = i / 4 - .5, x = p.x + d.x * u * len, z = p.z + d.z * u * len; pts.push(V(x, height(x, z) + .1 + (i % 4 ? .75 : -.35) * r * 2, z)); } k.add(boneTube(pts, (t) => { const q = r * (.75 + .6 * Math.abs(t - .5) * 2 * Math.abs(t - .5) * 2); return [q * 1.2, q * .8]; }, up, { rings: 10, seg: 8, seed: s, broken: true }), STAIN); }
  const cage = k.build({ cell: .85, reach: 7, ground: null });

  // Spine: neck, back, tail. One vertebra shape, turned and scaled along the curve.
  const path = [...NECK.map(([s, lat, y, sand]) => road(s, lat, y, sand))]; for (let s = 1618; s <= 1674; s += 7) path.push(road(s, 0, top(s) + .4)); path.push(...TAIL.map(([s, lat, y, sand]) => road(s, lat, y, sand)));
  const c = new THREE.CatmullRomCurve3(path, false, 'centripetal'), L = c.getLength(), t = V(0, 0, 0), X = V(0, 0, 0), Y = V(0, 0, 0), M = new THREE.Matrix4(); let d = 1.2, i = 0;
  while (d < L - 1) { const u = d / L, size = u < .16 ? lerp(.72, 1.1, u / .16) : u < .62 ? 1.12 : lerp(1.12, .34, Math.pow((u - .62) / .38, .85)), p = c.getPointAt(u); c.getTangentAt(u, t); X.crossVectors(up, t).normalize(); Y.crossVectors(t, X); const tilt = (hash(i, 5) - .5) * .16; X.applyAxisAngle(t, tilt); Y.applyAxisAngle(t, tilt); const m = new THREE.Matrix4().makeBasis(X, Y, t); m.setPosition(p); m.multiply(M.makeScale(size, size * (.9 + .2 * hash(i, 8)), size)); verts.push({ m, c: i % 4 === 2 ? '#e2c9a0' : '#ffffff' }); d += 3.05 * size; i++; }
  return { cage, verts };
}
function vertebraKit() {                              // +z runs from the head to the tail
  const k = new Kit(); k.lathe([[0, -1.3], [.9, -1.28], [1.36, -1.16], [1.22, -.7], [.98, 0], [1.2, .7], [1.34, 1.16], [.9, 1.28], [0, 1.3]], 13, BONE, [0, 0, 0], [Math.PI / 2, 0, 0], false, { crease: 1.1 });
  k.plate([[-.75, .7], [.95, .75], [1.5, 2.7], [2.2, 4.6], [1.75, 5.0], [.75, 4.6], [.1, 2.8]], .46, BONE, [0, 0, 0], false, .16); for (const s of [-1, 1]) { k.hex([[s * .7, -.35, -.55], [s * 2.9, .1, .25], [s * .7, .45, -.55], [s * 2.9, .42, .25], [s * .7, -.35, .75], [s * 2.9, .1, .95], [s * .7, .45, .75], [s * 2.9, .42, .95]], BONE, false, .1); k.ball(.42, STAIN, [s * .95, 1.0, .95], undefined, false, 7); }
  const g = k.build({ cell: .3, reach: 2, ground: null }); return g;
}
function skullKit() {                                 // 25 m from the back of the head to the snout (+z), about 12 m high
  const k = new Kit(), W = curve([[-9.5, 2.0], [-8, 4.3], [-5.5, 5.9], [-2, 5.7], [1.5, 4.9], [5, 3.6], [9, 3.0], [12.5, 2.75], [14.6, 1.9], [15.6, .25]]), T = curve([[-9.5, 6.3], [-7.5, 8.6], [-4, 9.7], [-.5, 9.5], [2, 8.3], [5, 6.6], [9, 5.5], [12.5, 5.1], [14.6, 4.4], [15.6, 3.6]]), B = curve([[-9.5, 4.8], [-7, 3.9], [-3, 3.5], [3, 3.1], [9, 2.8], [13, 3.0], [15.6, 3.3]]);
  const seg = 40, N = 54, R = [], pit = (p, x, y, z, rx, ry, rz) => { const q = ((Math.abs(p[0]) - x) / rx) ** 2 + ((p[1] - y) / ry) ** 2 + ((p[2] - z) / rz) ** 2; return q < 1 ? (1 - q) ** 1.1 : 0; };
  for (let i = 0; i <= N; i++) { const z = lerp(-9.5, 15.6, i / N), w = W(z), t = T(z), b = B(z), mid = lerp(b, t, .42), ring = [];
    for (let j = 0; j < seg; j++) { const a = j / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); let x = Math.sign(ca) * Math.pow(Math.abs(ca), .72) * w, y = mid + (sa > 0 ? t - mid : mid - b) * Math.sign(sa) * Math.pow(Math.abs(sa), .82);
      const crest = Math.max(0, sa) ** 14; y += crest * (1.5 * smooth(-1, -6, z) + .35); y += .9 * Math.max(0, 1 - ((z - .6) / 2.6) ** 2) * Math.max(0, 1 - ((Math.abs(x) - 3.7) / 1.5) ** 2) * (sa > 0 ? 1 : 0);          // sagittal crest, brow
      x *= 1 + .13 * Math.max(0, 1 - ((z + 3.5) / 4) ** 2) * Math.max(0, 1 - ((y - 4.6) / 1.4) ** 2);                                                                             // cheek bone
      const p = [x, y, z], e = pit(p, 4.5, 6.9, .4, 2.6, 1.75, 2.35), f = pit(p, 5.0, 7.1, -5.3, 2.8, 1.5, 2.5), n = pit(p, 1.8, 5.2, 11.6, 1.5, 1.2, 1.9), g = pit(p, 3.4, 4.9, 5.6, 1.6, .9, 2.2); p[0] *= 1 - .62 * e - .52 * f - .55 * n - .30 * g; p[1] += (-.35 * e - .5 * f - .6 * n);
      const r = .16 * noise2(z * .8 + 3, j * .7) + .10 * noise2(z * 2.3, j * 1.9 + 9); p[0] += r * ca; p[1] += r * sa; ring.push(p); }
    R.push(ring); }
  const s = skin(R, { crease: 1.25, seamI: [0, N], seamJ: [0, seg] }); for (let i = 0; i < s.edge.length; i += 4) { s.edge[i + 2] = 1; s.edge[i + 3] = 1; } k.add(s, BONE);
  const tooth = (p, len, r, down, out) => { const c = [[0, 0, 0], [out * .10, down * len * .45, -.10 * len], [out * .02, down * len * .8, -.30 * len], [-out * .05, down * len, -.52 * len]].map((q) => V(p[0] + q[0], p[1] + q[1], p[2] + q[2])); k.add(boneTube(c, (t) => { const q = r * (1 - t) ** .75 + .02; return [q, q * .8]; }, V(0, 0, 1), { rings: 5, seg: 6, lump: 0 }), { c: '#fff2d6', r: .5, m: 0, w: .1 }); };
  for (let i = 0; i < 15; i++) for (const sd of [-1, 1]) { if (hash(i, sd + 4) < .13) continue; const z = lerp(1.8, 14.7, i / 14), w = W(z) * .80; tooth([sd * w, B(z) + .55, z], (1.5 + 1.5 * Math.abs(Math.sin(i * 1.7))) * (i > 11 ? 1.25 : 1), .42 + .16 * hash(i, 9), -1, sd); }
  // Lower jaw: two rami that meet at the chin, dropped wide open
  const J = -.36, jaw = (z, y) => { const dz = z + 6.2, dy = y - 4.0; return [dy * Math.cos(J) - dz * -Math.sin(J) + 4.0, dy * Math.sin(-J) * -1 + dz * Math.cos(J) - 6.2]; };
  for (const sd of [-1, 1]) { const pts = [[5.0, 5.0, -7.2], [5.3, 3.0, -6.0], [5.1, 1.9, -2], [4.2, 1.6, 3], [3.1, 1.6, 8], [2.2, 1.7, 12], [.7, 1.9, 14.4]].map(([x, y, z]) => { const [a, b] = jaw(z, y); return V(sd * x, a, b); }); k.add(boneTube(pts, (t) => { const h = 1.55 * (1 - .52 * t) * (t < .15 ? .75 + t * 1.6 : 1); return [h, .62]; }, up0, { rings: 26, seg: 11, seed: 90 + sd }), BONE);
    for (let i = 0; i < 12; i++) { if (hash(i, sd + 14) < .16) continue; const z = lerp(2.6, 13.4, i / 11), x = lerp(4.1, 1.6, Math.pow((z - 2.6) / 10.8, 1.1)), [y, zz] = jaw(z, 2.5); tooth([sd * x, y, zz], 1.2 + 1.2 * Math.abs(Math.sin(i * 2.1 + 1)), .38, 1, sd); } }
  return k.build({ cell: .42, reach: 5, ground: null });
}
const up0 = V(0, 1, 0);

// ================================================================ people's things
const RUSTY = paint('#8d5a3c', .8, .95), GREY = paint('#a39c90', .7, .75), WHITE = paint('#ffffff', .6, .7), DARK = paint('#1b1a1a', .7, .4), HAZARD = paint('#e2a51f', .6, .6), RED = paint('#b5341a', .6, .65), CREAM = paint('#d8ccb0', .7, .55);
export const PYLON = { h: 31, arms: [[19.5, 7.2], [24, 8.6], [28.5, 5.8]] };
function pylonKit() {
  const k = new Kit(), H = PYLON.h, w = (y) => (y < 17 ? lerp(3.7, 1.25, y / 17) : lerp(1.25, .5, (y - 17) / (H - 17))), Y = [-1.5, 3.4, 7.8, 11.6, 14.6, 17, 19.5, 21.8, 24, 26.3, 28.5, H], c = (y, q) => { const a = w(Math.max(0, y)); return [q & 1 ? a : -a, y, q & 2 ? a : -a]; };
  for (let i = 0; i + 1 < Y.length; i++) { const a = Y[i], b = Y[i + 1], t = lerp(.15, .075, i / 11); for (let q = 0; q < 4; q++) k.bar(c(a, q), c(b, q), t, GREY, false, 4, false); for (const [q, r] of [[0, 1], [1, 3], [3, 2], [2, 0]]) { k.bar(c(a, q), c(b, r), t * .5, GREY, false, 3, false); k.bar(c(a, r), c(b, q), t * .5, GREY, false, 3, false); k.bar(c(b, q), c(b, r), t * .55, GREY, false, 3, false); } }
  for (const [y, l] of PYLON.arms) for (const s of [-1, 1]) { const a = w(y), T = [s * l, y + .15, 0]; for (const z of [-a, a]) { k.bar([s * a, y, z], T, .075, GREY, false, 4, false); k.bar([s * a, y + 1.5, z * .9], T, .06, GREY, false, 3, false); for (const u of [.33, .66]) k.bar([lerp(s * a, T[0], u), y, lerp(z, 0, u)], [lerp(s * a, T[0], u), y + 1.5 * (1 - u), lerp(z * .9, 0, u)], .04, GREY, false, 3, false); }
    k.lathe([[.05, -1.9], [.05, 0]], 4, MAT.iron, [T[0], y + .1, 0]); for (let i = 0; i < 6; i++) k.cyl(.2, .13, .12, 7, paint('#6f8f86', .2, .1), [T[0], y - .35 - i * .25, 0]); }
  for (let q = 0; q < 4; q++) { const p = c(0, q); k.box(1.3, 1.6, 1.3, paint('#94897a', .95, .1), [p[0], -.4, p[2]], undefined, false, .1); } k.box(1.3, .9, .06, HAZARD, [0, 3.6, -w(3.4) - .1], undefined, false, .01); return k.build({ ao: false });
}
function truckKit() {                                 // six-wheel tanker lorry, 10 m; +z is the cab end. Cab and tank take the instance colour.
  const k = new Kit(); for (const s of [-1, 1]) k.box(.22, .34, 9.6, DARK, [s * .55, 1.05, -.1], undefined, false, .03);
  k.taper([2.4, 2.3, 0, 0], [2.2, 1.7, 0, -.2], 1.25, WHITE, [0, 2.75, 3.6], undefined, false, .1); k.box(2.45, 1.0, 2.45, WHITE, [0, 1.7, 3.6], undefined, false, .1); k.taper([2.1, 1.5, 0, 0], [1.8, 1.2, 0, -.1], .85, WHITE, [0, 1.75, 5.1], undefined, false, .1); k.hex([[-1.0, 2.35, 4.72], [1.0, 2.35, 4.72], [-.92, 3.2, 4.32], [.92, 3.2, 4.32], [-1.0, 2.35, 4.78], [1.0, 2.35, 4.78], [-.92, 3.2, 4.38], [.92, 3.2, 4.38]], MAT.void); for (const s of [-1, 1]) k.box(.05, .7, 1.1, MAT.void, [s * 1.14, 2.75, 3.65], [0, 0, s * .08], false, .01);
  k.slats(1.4, .7, 5, MAT.iron, [0, 1.75, 5.87], undefined, { t: .05 }); k.box(2.5, .28, .25, HAZARD, [0, 1.05, 5.9], undefined, false, .04); for (const s of [-1, 1]) { k.cyl(.17, .17, .12, 9, MAT.steel, [s * .85, 1.75, 5.9], [Math.PI / 2, 0, 0]); k.box(.5, .1, 1.35, DARK, [s * 1.12, 1.45, 4.35], undefined, false, .03); }
  k.tank(1.18, 6.6, WHITE, [0, 2.45, -1.35], [Math.PI / 2, 0, 0], 18, false, .28); for (const z of [-3.6, -1.35, .9]) { k.ring(1.2, .06, RUSTY, [0, 2.45, z], [Math.PI / 2, 0, 0], false, 20, 4); k.box(1.9, .5, .16, DARK, [0, 1.35, z], undefined, false, .02); } for (const z of [-2.6, 0]) k.lathe([[.34, 0], [.34, .22], [.4, .24], [0, .34]], 9, RUSTY, [0, 3.58, z]); k.box(.5, .05, 5.4, MAT.iron, [0, 3.66, -1.35], undefined, false, .01); k.ladder([.4, 1.1, -4.72], [.4, 3.6, -4.72], MAT.iron, { step: .4 });
  for (const s of [-1, 1]) for (const z of [4.25, -2.1, -3.45]) { k.cyl(.62, .62, .42, 14, MAT.rubber, [s * 1.05, .62, z], [0, 0, Math.PI / 2], false, .1); k.cyl(.32, .28, .46, 9, RUSTY, [s * 1.06, .62, z], [0, 0, Math.PI / 2]); }
  k.pipe([[1.15, 1.4, 2.2], [1.32, 2.0, 2.15], [1.32, 3.9, 2.15]], .09, MAT.steel, false, 6, 7); return k.build({ cell: .16, reach: 2 });
}
function tyreKit() { const k = new Kit(), P = paint('#ffffff', .85, .05), W = .24, pts = [[.31, -W * .8], [.45, -W * 1.05], [.60, -W], [.67, -W * .6], [.67, W * .6], [.60, W], [.45, W * 1.05], [.31, W * .8], [.31, -W * .8]]; k.add(skin(pts.map(([r, y]) => [...Array(14)].map((_, j) => { const a = j / 14 * Math.PI * 2; return [Math.cos(a) * r, y, -Math.sin(a) * r]; })), { caps: [false, false], crease: .9 }), P);
  for (let i = 0; i < 14; i++) { const a = (i + .5) / 14 * Math.PI * 2, c = (r, y, q) => [Math.cos(a + q) * r, y, -Math.sin(a + q) * r]; k.chunk([c(.62, -W * .8, -.09), c(.71, -W * .8, -.09), c(.62, W * .8, -.09), c(.71, W * .8, -.09), c(.62, -W * .8, .09), c(.71, -W * .8, .09), c(.62, W * .8, .09), c(.71, W * .8, .09)], P); } return k.build({ ao: false }); }
function postKit() { const k = new Kit(); k.bar([0, -.6, 0], [.05, 1.5, 0], .085, MAT.wood, false, 6); k.bar([.05, 1.5, 0], [-.02, 3.0, .03], .075, MAT.wood, false, 6); k.ring(.1, .03, MAT.iron, [.03, 2.5, 0], undefined, false, 7, 4); k.ring(.1, .03, MAT.iron, [.03, 1.2, 0], undefined, false, 7, 4); k.box(.2, .3, .035, RED, [.04, 1.75, -.09], undefined, false, .01); return k.build({ ao: false }); }
function fenceKit() { const k = new Kit(); for (let i = 0; i < 11; i++) { const x = -1.6 + i * .32, h = 1.25 + (hash(i, 3) - .5) * .35, l = (hash(i, 4) - .5) * .12; if (hash(i, 5) < .1) continue; const y0 = -.7; k.chunk([[x - .055, y0, -.02], [x + .055, y0, -.02], [x - .055 + l, h, -.02], [x + .055 + l, h, -.02], [x - .055, y0, .02], [x + .055, y0, .02], [x - .055 + l, h, .02], [x + .055 + l, h, .02]], MAT.wood); } for (const y of [.35, .95]) k.bar([-1.7, y, .04], [1.7, y - .05, .04], .018, MAT.iron, false, 3, false); return k.build({ ao: false }); }
function boardKit() {                                 // scrap board with an arrow to the left; faces -z (the drivers)
  const k = new Kit(); for (const x of [-1.25, 1.25]) { k.bar([x, -.8, .1], [x, 3.1, 0], .09, MAT.wood, false, 6); k.bar([x, 1.9, .05], [x * 1.05, -.3, 1.4], .06, MAT.wood, false, 5); }
  for (let i = 0; i < 4; i++) k.box(3.1 + (hash(i, 1) - .5) * .5, .48, .05, i & 1 ? paint('#fff3d6', .7, .4) : paint('#f2dfb4', .75, .5), [(hash(i, 2) - .5) * .2, 1.25 + i * .5, -.07], [0, 0, (hash(i, 7) - .5) * .06], false, .012);
  for (const x of [-.95, .05, 1.05]) k.plate([[-.45, 0], [.12, .75], [.62, .75], [.05, 0], [.62, -.75], [.12, -.75]].map(([a, b]) => [-a, b]), .035, RED, [x * .85 + .1, 2.0, -.115], false, .008, [0, Math.PI / 2, 0]); k.bolts([[-1.25, 1.3, -.1], [1.25, 1.3, -.1], [-1.25, 2.75, -.1], [1.25, 2.75, -.1]], '-z', MAT.steel, .05); return k.build({ cell: .12, reach: 1 });
}
function noseKit() { const k = new Kit(); k.bar([0, -.5, 0], [0, 3.3, 0], .1, MAT.iron, false, 7); k.box(1.0, 1.0, .06, HAZARD, [0, 2.7, -.1], [0, 0, Math.PI / 4], false, .02); k.box(.16, .55, .05, DARK, [-.13, 2.72, -.15], [0, 0, .75], false, .01); k.box(.16, .55, .05, DARK, [.13, 2.72, -.15], [0, 0, -.75], false, .01); k.lathe([[.14, 0], [.16, .05], [.1, .2], [0, .24]], 8, { ...MAT.lamp, c: 0xff7a1a }, [0, 3.45, 0]); k.drum(RUSTY, [0, .3, 0], undefined, .36, .9); return k.build({ cell: .1, reach: 1 }); }

// ================================================================ sand in the air
function driftGeometry(ctx) {
  const { at, height, edge } = ctx, pos = [], fade = [], idx = [], push = (x, y, z, f, plume) => { pos.push(x, y, z); fade.push(f, plume); return pos.length / 3 - 1; }, W = WIND;
  // over the crests
  for (let k = -9; k <= 3; k++) { let prev = null; for (let al = -60; al <= 440; al += 4) {
    const ac = crestLine(k, al), x = ac * W.x - al * W.z, z = ac * W.z + al * W.x, r = Math.pow(x ** 4 + z ** 4, .25), e = edge(x, z), dh = duneHeight(x, z);
    const near = x < -150 && z > -320 && z < 40 && r < 440 && e > 9 && e < 150 && dh > 5.5; if (!near) { prev = null; continue; }
    const y = height(x, z), row = []; for (const [d, h, f] of [[-1.5, .05, 0], [1.2, .5, 1.5], [6, 1.7, 1.1], [14, 2.8, 0]]) row.push(push(x + W.x * d, y + h, z + W.z * d, f * smooth(5.5, 10, dh), 1)); if (prev) for (let i = 0; i < 3; i++) idx.push(prev[i], prev[i + 1], row[i], row[i], prev[i + 1], row[i + 1]); prev = row; } }
  // across the road: thin snakes of sand just above the ground
  { let prev = null; for (let s = 1476; s <= 1880; s += 4) { const c = at(s), row = []; for (let j = 0; j <= 8; j++) { const p = at(s, (j / 4 - 1) * (c.hw + 7)); row.push(push(p.x, height(p.x, p.z) + .16, p.z, .27 * Math.sin(Math.PI * j / 8) * smooth(1476, 1500, s) * (1 - smooth(1850, 1880, s)), 0)); } if (prev) for (let i = 0; i < 8; i++) idx.push(prev[i], prev[i + 1], row[i], row[i], prev[i + 1], row[i + 1]); prev = row; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 2)); g.setIndex(idx); return g;
}
/** Geyser: a column that shoots up and a crown that falls back. aOn.x = eruption 0..1, aOn.y = warning 0..1. */
function makeGeyser() {
  const m = new THREE.ShaderMaterial({ name: 'geyser', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, uAmbient: fx.uAmbient, uSunPower: fx.uSunPower },
    vertexShader: /* glsl */`
attribute vec2 aOn; varying vec2 vUv, vOn; varying vec3 vWPos, vN; varying float vViewZ, vL;
void main() { vUv = uv; vL = position.y; vOn = aOn; float h = uv.y, jet = vL < 1.5 ? 1.0 : 0.0, H = jet > 0.5 ? mix(1.1 * aOn.y, 11.0, aOn.x) * (1.0 - 0.18 * vL) : mix(0.4 * aOn.y, 4.2, aOn.x);
  float r = jet > 0.5 ? mix(0.55, 1.5 + 0.5 * vL, h * h) * (0.7 + 0.35 * vL) : mix(0.7, 2.7, pow(h, 0.7)); vec3 p = vec3(position.x * r, h * H, position.z * r);
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0); vWPos = w.xyz; vN = vec3(position.x, 0.2, position.z); vec4 v = viewMatrix * w; vViewZ = -v.z; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */`
#define BDQ 0
varying vec2 vUv, vOn; varying vec3 vWPos, vN; varying float vViewZ, vL; uniform vec3 uAmbient; uniform float uSunPower;
${DUST_GLSL}${SOFT_GLSL}
void main() { float t = uTime, h = vUv.y; float n1 = texture2D(tNoise, vec2(vUv.x * 1.0 + vL * 0.3, h * 0.7 - t * 1.5)).r, n2 = texture2D(tNoise, vec2(vUv.x * 4.0, h * 1.6 - t * 2.6 + vL * 0.2)).g;
  vec3 V = normalize(cameraPosition - vWPos), N = normalize(vN); float al = smoothstep(0.30, 0.66, n1 * 0.55 + n2 * 0.55 - 0.16 * h) * pow(abs(dot(N, V)), 0.7) * (1.0 - smoothstep(0.55, 1.0, h + (n2 - 0.5) * 0.4)) * clamp(vOn.x * 1.3 + vOn.y * 0.8, 0.0, 1.0) * 0.92 * bdSoft(vViewZ, 0.6);
  if (al < 0.004) discard; float lit = 0.5 + 0.5 * dot(N, uSunDir); vec3 c = vec3(0.56, 0.335, 0.185) * (uAmbient * 1.3 + uSunColor * uSunPower * (0.05 + 0.15 * lit)) * (0.55 + 0.75 * n2);
  gl_FragColor = vec4(min(bdFog(c, vWPos), vec3(48.0)), al); }` });
  m.onBeforeRender = (r, scene, c, g, object) => { object.renderOrder = 1; toOverlay(scene, object); }; return m;
}
function tubes(layers, A = 18, R = 8) { const pos = [], uv = [], idx = []; for (let l = 0; l < layers; l++) { const b = pos.length / 3; for (let j = 0; j <= R; j++) for (let i = 0; i <= A; i++) { const a = i / A * Math.PI * 2; pos.push(Math.cos(a), l, Math.sin(a)); uv.push(i / A, j / R); } for (let j = 0; j < R; j++) for (let i = 0; i < A; i++) { const a = b + j * (A + 1) + i; idx.push(a, a + 1, a + A + 1, a + 1, a + A + 2, a + A + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g; }

function cables(ctx, pylons) {                        // three pairs of lines; two spans still hang, the rest were cut for copper
  const k = new Kit(), M = pylons.map((p) => p.m), tip = (i, a, s) => V(s * PYLON.arms[a][1], PYLON.arms[a][0] - 1.8, 0).applyMatrix4(M[i]), h = ctx.height;
  const line = (pts) => { for (let i = 0; i + 1 < pts.length; i++) k.bar(pts[i].toArray(), pts[i + 1].toArray(), .055, DARK, false, 3, false); };
  for (let i = 0; i + 1 < M.length; i++) for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    const A = tip(i, a, s), B = tip(i + 1, a, s), whole = (i < 3 && hash(i * 5 + a, s + 2) > (i === 2 ? .18 : .4)) || (i === 4 && a === 1);
    if (whole) { const sag = 5 + 2.5 * hash(i, a + s), pts = []; for (let q = 0; q <= 14; q++) { const t = q / 14, p = A.clone().lerp(B, t); p.y -= 4 * sag * t * (1 - t); pts.push(p); } line(pts); continue; }
    for (const [P, Q, len] of [[A, B, 16 + 14 * hash(i + a, s + 7)], [B, A, 14 + 16 * hash(i - a, s + 9)]]) { if (hash(i * 3 + a, s + len) < .3) continue; const d = Q.clone().sub(P).setY(0).normalize(), pts = [P.clone()]; let x = P.x, z = P.z, y = P.y; for (let q = 1; q <= 12; q++) { const t = q / 12, floor = h(x, z) + .08, step = len * 1.5 / 12; if (y > floor + .1) { y = Math.max(floor, y - step * .97); x += d.x * step * .16; z += d.z * step * .16; } else { x += d.x * step * .8 + (hash(q, i) - .5) * .8; z += d.z * step * .8 + (hash(q, a) - .5) * .8; y = h(x, z) + .08; } pts.push(V(x, y, z)); if (t > .99) break; } line(pts); } }
  return k.build({ ao: false });
}

// ================================================================
export default {
  id: 'dunes',
  build(ctx) {
    const { props, at, height, rng, mat, hazards, walls, edge } = ctx, group = new THREE.Group(); group.name = 'dunes';
    const of = (kind) => props.filter((p) => p.kind === kind), kit = kitMaterial({ dust: .5, dirt: [.2, 2.4] }), bone = makeBone(), add = (o) => { group.add(o); return o; };

    // The leviathan
    const { cage, verts } = skeleton(ctx), ribs = add(new THREE.Mesh(cage, bone)); ribs.castShadow = ribs.receiveShadow = true; ribs.name = 'ribs';
    add(instanced(vertebraKit(), bone, verts, { name: 'spine' }));
    const sk = of('skull')[0], skull = add(new THREE.Mesh(skullKit(), bone)); skull.position.set(sk.x, sk.y + 1.1, sk.z); skull.rotation.set(-.17, sk.yaw, .13, 'YXZ'); skull.castShadow = skull.receiveShadow = true; skull.name = 'skull';

    // Pylons and their cables
    const py = of('pylon').map((p) => ({ m: pose(p.x, p.y - (Math.abs(p.lean) > .15 ? 1.2 : .4), p.z, p.yaw, p.lean, p.lean * .7) })); add(instanced(pylonKit(), kit, py, { name: 'pylons' }));
    const wire = add(new THREE.Mesh(cables(ctx, py), kit)); wire.name = 'cables'; wire.castShadow = true;

    // Trucks going under
    const TINT = ['#c2742c', '#4f7f86', '#b9ae93', '#a23a22']; add(instanced(truckKit(), kit, of('truck').map((t, i) => ({ m: pose(t.x, t.y - t.sink, t.z, t.yaw, t.pitch, t.roll, 1.12), c: TINT[i % 4] })), { name: 'trucks' }));

    // Tyre wall under the ribs: a row standing in the sand, some white, with a few thrown on top
    const tyres = [], tm = (x, y, z, yaw, pitch, roll, c) => tyres.push({ m: pose(x, y, z, yaw, pitch, roll), c });
    for (const w of walls) for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], n = 3; for (let q = 0; q < n; q++) { const t = (q + .5) / n, x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t), y = height(x, z), k = i * n + q; tm(x, y + .40, z, a.yaw, (rng() - .5) * .25, Math.PI / 2 + (rng() - .5) * .3, k % 6 < 2 ? '#d8cdb4' : k % 6 === 2 ? '#a8331b' : '#26221f'); if (k % 7 === 3) tm(x + (rng() - .5), y + 1.2, z + (rng() - .5), rng() * 6, .1, (rng() - .5) * .5, '#26221f'); } }
    add(instanced(tyreKit(), kit, tyres, { name: 'tyres' }));

    // Marker posts with rags, sand fences, arrow boards
    const posts = of('post'), windYaw = Math.atan2(-WIND.z, WIND.x); add(instanced(postKit(), kit, posts.map((p) => ({ m: pose(p.x, p.y, p.z, p.yaw, p.lean * .4, p.lean, p.scale) })), { name: 'posts' }));
    const rag = new THREE.PlaneGeometry(1.7, .5, 8, 2); rag.translate(.85, 0, 0); add(instanced(rag, mat.makeCloth({ color: '#ffffff', flutter: .75 }), posts.map((p, i) => ({ m: pose(p.x - Math.cos(p.yaw) * Math.sin(p.lean) * 2.6 * p.scale, p.y + 2.65 * p.scale, p.z + Math.sin(p.yaw) * Math.sin(p.lean) * 2.6 * p.scale, windYaw + (rng() - .5) * .5, 0, -.25), c: ['#c93a16', '#e6d6ae', '#c93a16', '#2f7078'][i % 4] })), { name: 'rags' }));
    const fences = []; for (const [s0, s1, lat, d] of [[1486, 1536, -22, .1], [1520, 1548, 29, .15], [1700, 1744, 27, .1], [1756, 1800, 18.5, .12], [1762, 1796, 26, .2], [1836, 1866, 17, .1]]) for (let s = s0, q = 0; s < s1; s += 3.35) { q += (rng() - .5) * d * 3; const p = at(s, lat + q); if (rng() < .1 || edge(p.x, p.z) < 4) continue; fences.push({ m: pose(p.x, height(p.x, p.z) - .25 * rng(), p.z, p.yaw + Math.PI / 2 + (rng() - .5) * .16, (rng() - .5) * .55, (rng() - .5) * .08) }); } add(instanced(fenceKit(), kit, fences, { name: 'fences' }));
    const boards = of('board').map((p) => ({ m: pose(p.x, p.y, p.z, p.yaw + .18, .04, (rng() - .5) * .08, 1.4) })); add(instanced(boardKit(), kit, boards, { name: 'boards' })); const ns = of('nose')[0]; add(merged([{ g: noseKit(), m: pose(ns.x, ns.y, ns.z, ns.yaw) }], kit, { name: 'nose' }));

    // Geysers: a crater that stays, and the column
    const crater = new THREE.LatheGeometry([[0, -.25], [.55, -.2], [1.0, .12], [1.5, .3], [2.2, .12], [3.0, -.12]].map(([x, y]) => new THREE.Vector2(x, y)), 26); { const a = crater.attributes.position; for (let i = 0; i < a.count; i++) { const x = a.getX(i), z = a.getZ(i), n = 1 + .16 * noise2(x * 1.3 + 4, z * 1.3); a.setXYZ(i, x * n, a.getY(i) * (1 + .5 * noise2(x * 2, z * 2)), z * n); } crater.computeVertexNormals(); }
    const wet = new THREE.MeshStandardMaterial({ color: '#7a4218', roughness: .8 }); mat.dustify(wet); add(instanced(crater, wet, hazards.map((h, i) => ({ m: pose(h.x, height(h.x, h.z), h.z, i * 2) })), { cast: false, name: 'craters' }));
    const jetG = tubes(3), aOn = new THREE.InstancedBufferAttribute(new Float32Array(hazards.length * 2), 2); aOn.setUsage(THREE.DynamicDrawUsage); jetG.setAttribute('aOn', aOn); const jets = add(instanced(jetG, makeGeyser(), hazards.map((h) => ({ m: pose(h.x, height(h.x, h.z) - .1, h.z) })), { cast: false, receive: false, name: 'geysers' })); jets.frustumCulled = false;

    const drift = add(new THREE.Mesh(driftGeometry(ctx), makeDrift('#e8bc88'))); drift.name = 'drift'; drift.layers.set(LAYER.NOREFLECT);

    const T = groundStrips(ctx), hw = (s) => at(s).hw; T.strip(1, 1492, 1868, (s) => -2.4 + 1.6 * Math.sin(s / 41), 5.4, 28, 4, .03);
    for (let i = 0; i < 13; i++) { const a = (rng() - .62) * 1.25, b = (rng() - .60) * 1.25, q = rng() * 6, f = 26 + rng() * 40; T.strip(0, 1470 + rng() * 40, 1880 - rng() * 30, (s) => clamp(lerp(a, b, (s - 1480) / 390) + .16 * Math.sin(s / f + q), -.9, .9) * (hw(s) - 1.4), 1.0, 12, 4, .045 + i * .0013); }
    for (let i = 0; i < 6; i++) { const a = (rng() - .5) * 7, q = rng() * 6; T.strip(0, 8, 180, (s) => a + 1.8 * Math.sin(s / 17 + q), 1.0, 12, 4, .05 + i * .0015, 'ribcut'); } add(T.mesh());

    let found = null, clock = 0;
    return {
      group,
      update(dt, race) {
        if (!race) return;
        if (!found || found.race !== race) found = { race, list: hazards.map((d) => race.hazards.find((h) => h.id === d.id)) };
        clock += dt; const puff = clock > .05; if (puff) clock = 0; let live = false;
        for (let i = 0; i < found.list.length; i++) { const h = found.list[i]; if (!h) continue; const on = h.on, warn = h.warn; if (on || warn || aOn.array[i * 2] || aOn.array[i * 2 + 1]) live = true; aOn.array[i * 2] = on; aOn.array[i * 2 + 1] = warn;
          if (puff && ctx.particles && (on > .3 || warn > .3)) { const a = Math.random() * 6.283, v = on > .3 ? 1 : .25; ctx.particles.emit('sand', h.x + Math.cos(a) * .8, h.y + .3, h.z + Math.sin(a) * .8, Math.cos(a) * 3 * v, (9 + Math.random() * 5) * v, Math.sin(a) * 3 * v, 1.2); } }
        if (live) aOn.needsUpdate = true;
      },
    };
  },
};
