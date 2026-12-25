// Things that appear during a race: jerrycans, crates, oil, harpoons, the ether glow, the tow drop, and a pillar of light over
// the next pump for whoever runs dry. Everything is instanced and only what is near a camera is submitted.
import * as THREE from 'three';
import { Kit, MAT, paint } from '../cars/kit.js';
import { kitMaterial } from '../cars/material.js';
import { jerrycan } from '../cars/parts.js';
import { dustify } from '../render/materials.js';
import { shared, LAYER } from '../render/shared.js';
import { clamp, smooth } from '../sim/noise.js';
import { Faces } from './build.js';

const NEAR = 170;                                      // metres: pickups farther than this from every camera are not drawn
const CAN = new THREE.Color('#ff9a1e'), CRATE = new THREE.Color('#c6ff3a');
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s3 = new THREE.Vector3(), n = {}, up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3(), qa = new THREE.Quaternion();

/** Fades light effects with distance the way the dust does, without the full fog sum. */
const FADE = 'float fade = exp(-pow(length(vW - cameraPosition) * uFogDensity, 2.0));';
const additive = (o) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, ...o, uniforms: { uTime: shared.uTime, uFogDensity: shared.uFogDensity, ...o.uniforms } });
const VERT = `varying vec2 vUv; varying vec3 vW, vN; varying vec3 vTint; void main() { vUv = uv; mat4 M = modelMatrix;
#ifdef USE_INSTANCING
  M = M * instanceMatrix;
#endif
#ifdef USE_INSTANCING_COLOR
  vTint = instanceColor;
#else
  vTint = vec3(1.0);
#endif
  vN = normalize(mat3(M) * normal); vec4 w = M * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

/** Halo under a pickup: a ring on the ground and a short curtain of light. uv.y: 0..1 curtain, 2..3 ring. */
function haloGeometry() {
  const curtain = new THREE.CylinderGeometry(1.0, .92, 2.6, 24, 1, true).translate(0, 1.32, 0), ring = new THREE.RingGeometry(.55, 1.5, 32, 1).rotateX(-Math.PI / 2).translate(0, .06, 0), u = ring.attributes.uv, pos = ring.attributes.position;
  for (let i = 0; i < u.count; i++) u.setXY(i, Math.atan2(pos.getZ(i), pos.getX(i)) / 6.2832 + .5, 2 + (Math.hypot(pos.getX(i), pos.getZ(i)) - .55) / .95);
  const a = curtain.toNonIndexed(), b = ring.toNonIndexed(), g = new THREE.BufferGeometry();
  for (const [k, w] of [['position', 3], ['normal', 3], ['uv', 2]]) { const A = a.attributes[k].array, B = b.attributes[k].array, c = new Float32Array(A.length + B.length); c.set(A); c.set(B, A.length); g.setAttribute(k, new THREE.BufferAttribute(c, w)); }
  return g;
}

function pool(geometry, material, max, { color = false, shadow = false } = {}) {
  const m = new THREE.InstancedMesh(geometry, material, max); m.frustumCulled = false; m.count = 0; m.castShadow = shadow; m.receiveShadow = shadow; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.userData.dynamic = true; m.visible = false;
  if (color) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
  return { m, n: 0, put(x, y, z, yaw, sc, c, tilt = 0) { if (this.n >= max) return; m.setMatrixAt(this.n, m4.compose(p.set(x, y, z), q.setFromEuler(e.set(tilt, yaw, 0, 'YXZ')), typeof sc === 'number' ? s3.set(sc, sc, sc) : s3.copy(sc))); if (c) m.setColorAt(this.n, c); this.n++; }, flush() { m.count = this.n; m.visible = this.n > 0; if (this.n) { m.instanceMatrix.needsUpdate = true; if (color) m.instanceColor.needsUpdate = true; } this.n = 0; } };
}

export function buildPickups({ track, terrain, signs, cables }) {
  const group = new THREE.Group(); group.name = 'pickups'; group.userData.dynamic = true; const metal = kitMaterial({ dust: .18, dirt: [-9, -8] });
  // --- models
  const kc = new Kit(); jerrycan(kc, [0, 0, 0], undefined, paint('#c23a12', .42, .35), false, 2.5); kc.box(.62, .05, .43, paint('#eadfc4', .6, .4), [0, -.18, 0], undefined, false, .01); const canGeo = kc.build({ ground: null, cell: .06, reach: .4 });
  const kx = new Kit(); kx.box(1.12, 1.12, 1.12, MAT.wood, [0, 0, 0], undefined, false, .04);
  for (const a of [-1, 1]) for (const b of [-1, 1]) { kx.box(1.26, .13, .13, MAT.iron, [0, a * .565, b * .565], undefined, false, .02); kx.box(.13, 1.26, .13, MAT.iron, [a * .565, 0, b * .565], undefined, false, .02); kx.box(.13, .13, 1.26, MAT.iron, [a * .565, b * .565, 0], undefined, false, .02); }
  kx.rivets([-.5, .64, .565], [.5, .64, .565], 5, 'y', MAT.brass, .03); const crateGeo = kx.build({ ground: null, cell: .1, reach: .5 });
  const f = new Faces(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; f.quad('crate', .98, .98, [Math.sin(a) * .575, 0, Math.cos(a) * .575], [0, a, 0]); } const crateFaces = f.build();
  const kh = new Kit(); kh.bar([0, 0, -.7], [0, 0, .3], .05, MAT.steel); kh.thorn([0, 0, .25], [0, 0, .85], .09, MAT.chrome); for (const a of [0, 2.09, 4.19]) kh.pipe([[0, 0, .55], [Math.cos(a) * .20, Math.sin(a) * .20, .35], [Math.cos(a) * .30, Math.sin(a) * .30, .02]], .03, MAT.steel, false, 5, 5, { rad2: .012 }); kh.ring(.09, .025, MAT.brass, [0, 0, -.72], [0, 0, 0]); const hookGeo = kh.build({ ao: false });
  // tow drop: a can under a patched parachute, origin at the can
  const kt = new Kit(); jerrycan(kt, [0, .5, 0], undefined, paint('#c23a12', .42, .35), false, 2.3); const rim = 2.0, chute = []; for (let i = 0; i <= 5; i++) { const a = i / 5 * Math.PI * .5; chute.push([Math.cos(a) * rim + .02, 4.6 + Math.sin(a) * 1.25]); } kt.lathe([...chute, [.02, 5.8], ...chute.slice(0, -1).reverse().map(([r, y]) => [r - .03, y - .03])], 16, { ...MAT.canvas, c: 0xd8a02a }, [0, 0, 0]); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; kt.bar([0, 1.15, 0], [Math.cos(a) * rim, 4.6, Math.sin(a) * rim], .014, MAT.canvas, false, 4, false); } const towGeo = kt.build({ ao: false, ground: null });

  const cans = pool(canGeo, metal, 48, { shadow: true }), crates = pool(crateGeo, metal, 72, { shadow: true }), labels = pool(crateFaces, signs, 72), hooks = pool(hookGeo, metal, 8, { shadow: true }), tows = pool(towGeo, metal, 4, { shadow: true });
  const halos = pool(haloGeometry(), additive({ name: 'halo', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, vertexShader: VERT, fragmentShader: `uniform float uTime, uFogDensity; varying vec2 vUv; varying vec3 vW, vN, vTint; void main() { ${FADE} float a;
  if (vUv.y > 1.5) { float r = vUv.y - 2.0; a = smoothstep(0.0, 0.42, r) * smoothstep(1.0, 0.5, r) * (0.75 + 0.25 * sin(vUv.x * 75.4 + uTime * 3.0)); }
  else { float s = 0.5 + 0.5 * sin(vUv.x * 50.3 + uTime * 1.4) * sin(vUv.x * 31.4 - uTime * 0.9); vec3 to = normalize(cameraPosition - vW); float rim = pow(1.0 - abs(dot(normalize(vN.xz), normalize(to.xz))), 1.5); a = pow(1.0 - vUv.y, 2.0) * (0.03 + 0.26 * s * rim + 0.20 * rim); }
  gl_FragColor = vec4(vTint * a * 2.4 * fade, 1.0); }` }), 120, { color: true });

  // --- oil: a black mirror with a rainbow skin
  const oilMat = new THREE.MeshStandardMaterial({ color: 0x050403, roughness: .06, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }); oilMat.name = 'oil slick';
  oilMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = shared.uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vOil; varying float vOilSeed, vOilK;').replace('#include <begin_vertex>', `#include <begin_vertex>
vOil = position.xz; vOilSeed = 0.0; vOilK = 1.0;
#ifdef USE_INSTANCING_COLOR
  vOilSeed = instanceColor.r * 40.0; vOilK = instanceColor.g;
#endif`).replace('#include <color_vertex>', '');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vOil; varying float vOilSeed, vOilK;').replace('#include <color_fragment>', `
float oR = length(vOil), oA = atan(vOil.y, vOil.x), oN = texture2D(tNoise, vOil * 0.11 + vOilSeed).r, oEdge = 0.70 + 0.20 * sin(oA * 3.0 + vOilSeed) + 0.10 * sin(oA * 7.0 - vOilSeed * 2.0) + (oN - 0.5) * 0.35;
diffuseColor.a = smoothstep(0.0, 0.10, oEdge - oR) * 0.94 * vOilK; if (diffuseColor.a < 0.01) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float th = oN * 5.0 + oR * 3.5 + uTime * 0.05, fr = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0); totalEmissiveRadiance += (0.5 + 0.5 * cos(6.2832 * (th + vec3(0.0, 0.33, 0.67)))) * (0.035 + 0.22 * fr) * smoothstep(0.0, 0.3, oEdge - oR); }`);
  };
  oilMat.customProgramCacheKey = () => 'world-oil'; dustify(oilMat);
  const slicks = pool(new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2), oilMat, 48, { color: true }); slicks.m.receiveShadow = true; slicks.m.layers.set(LAYER.NOREFLECT); const oc = new THREE.Color();

  // --- ether: vapour streaks torn off the car, mostly empty air between them
  const shell = new THREE.CylinderGeometry(1, 1, 1, 26, 10, true).rotateX(Math.PI / 2), sp = shell.attributes.position;
  for (let i = 0; i < sp.count; i++) { const t = .5 - sp.getZ(i), w = t < .22 ? .72 + .46 * smooth(0, .22, t) : 1.18 - .95 * smooth(.22, 1, t); sp.setXYZ(i, sp.getX(i) * w * 1.35, sp.getY(i) * w * .82, 2.6 - t * 9.4); shell.attributes.uv.setY(i, t); }   // nose at t = 0, tail at t = 1
  const ether = pool(shell, additive({ name: 'ether', vertexShader: VERT, fragmentShader: `uniform float uTime, uFogDensity; varying vec2 vUv; varying vec3 vW, vN, vTint; void main() { ${FADE}
  float l = vUv.y, lane = vUv.x * 26.0, id = floor(lane), h = fract(sin(id * 37.7) * 437.5), across = 1.0 - abs(fract(lane) - 0.5) * 2.0, run = fract(l * (0.7 + h * 0.6) - uTime * (2.4 + h * 1.8) + h * 7.0);
  float a = pow(across, 1.6) * smoothstep(0.0, 0.12, run) * pow(1.0 - run, 1.5) * step(0.30, h) * smoothstep(0.02, 0.30, l) * smoothstep(1.0, 0.55, l);
  gl_FragColor = vec4(mix(vec3(0.25, 0.80, 1.0), vec3(0.95, 0.70, 1.0), h) * a * 2.6 * vTint.r * fade, 1.0); }` }), 8, { color: true });

  // --- pillar of light, chosen per camera: three calls LOD.update for every camera it draws
  const uP = { uAmt: { value: 0 } }, pillar = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 5.2, 170, 20, 1, true).translate(0, 85, 0), additive({ name: 'fuel pillar', blending: THREE.NormalBlending, uniforms: uP, vertexShader: VERT, fragmentShader: `uniform float uTime, uFogDensity, uAmt; varying vec2 vUv; varying vec3 vW, vN; void main() {
  vec3 to = cameraPosition - vW; float d = length(to.xz), r = pow(abs(dot(normalize(vN.xz), normalize(to.xz))), 1.6), h = vUv.y;
  float s = 0.75 + 0.25 * sin(h * 90.0 - uTime * 6.0 + sin(vUv.x * 12.6) * 2.0);
  gl_FragColor = vec4(vec3(2.1, 0.80, 0.10) * (0.8 + 0.5 * s), r * s * pow(1.0 - h, 1.1) * uAmt * 0.62 * smoothstep(18.0, 70.0, d) * (0.55 + 0.45 * exp(-d * uFogDensity))); }` }));
  pillar.frustumCulled = false; const beacon = new THREE.Object3D(); beacon.isLOD = true; beacon.autoUpdate = true; beacon.levels = []; beacon.add(pillar); const wants = new Map();
  beacon.update = (camera) => { const w = wants.get(camera); pillar.visible = !!w && w.amt > .01; if (pillar.visible) { const st = track.stations[w.station]; pillar.position.set(st.x, st.y - 2, st.z); pillar.updateMatrixWorld(true); uP.uAmt.value = w.amt; pillar.material.uniformsNeedUpdate = true; } };
  group.add(cans.m, crates.m, labels.m, hooks.m, tows.m, halos.m, slicks.m, ether.m, beacon);

  const anim = new Map(), ropes = new Map(), drops = [], glowOf = [], a = new THREE.Vector3(), b = new THREE.Vector3(); let time = 0;
  const seen = (x, z, views) => { if (!views?.length) return true; for (const v of views) { const c = v.focus || v.camera.position, dx = c.x - x, dz = c.z - z; if (dx * dx + dz * dz < NEAR * NEAR) return true; } return false; };
  return {
    group,
    update(dt, race, views) {
      time += dt;
      for (const k of race.pickups) {
        let w = anim.get(k.id); if (!w) anim.set(k.id, w = { on: k.live ? 1 : 0, pop: 1 }); if (k.live) { w.on = Math.min(1, w.on + dt * 2.5); w.pop = 0; } else { w.pop = Math.min(1, w.pop + dt * 4.5); w.on = 0; }
        if (!seen(k.x, k.z, views)) continue; const isCan = k.kind === 'jerrycan', phase = time * 1.6 + k.id * 1.3, y = k.y + 1.02 + Math.sin(phase * 1.3) * .13, yaw = phase, size = k.live ? 1 + .25 * Math.sin(Math.PI * w.on) * (1 - w.on) + (w.on - 1) : (1 - w.pop) * (1 + w.pop * 1.2), rise = k.live ? 0 : w.pop * 1.6;
        if (size > .01) { if (isCan) cans.put(k.x, y + rise, k.z, yaw, size, null, .16); else { crates.put(k.x, y + rise, k.z, yaw * .8, size, null, .10); labels.put(k.x, y + rise, k.z, yaw * .8, size, null, .10); } }
        if (k.live || w.pop < 1) {                       // the halo lies on the slope; when the pickup is taken it flares once
          terrain.normal(k.x, k.z, n); qa.setFromUnitVectors(up, nv.set(n.x, n.y, n.z)); const r = k.live ? .75 + .25 * w.on : 1 + w.pop * .35; oc.copy(isCan ? CAN : CRATE).multiplyScalar(k.live ? 1 : 1.6 * (1 - w.pop) ** 2);
          if (halos.n < 120) { halos.m.setMatrixAt(halos.n, m4.compose(p.set(k.x, k.y + .10, k.z), qa, s3.set(r, k.live ? 1 : 1 + w.pop, r))); halos.m.setColorAt(halos.n, oc); halos.n++; }
        }
      }
      for (const o of race.thrown || []) if (seen(o.x, o.z, views)) cans.put(o.x, o.y, o.z, o.id + o.t * 11, 1.15, null, o.t * 5);      // the can somebody just threw, tumbling
      for (const o of race.slicks) { if (!seen(o.x, o.z, views)) continue; const g = smooth(0, .35, o.age), fade = smooth(0, 1.5, o.life - o.age); terrain.normal(o.x, o.z, n); qa.setFromUnitVectors(up, nv.set(n.x, n.y, n.z)); const r = (o.r + .5) * 1.35 * (.35 + .65 * g); if (slicks.n < 48) { slicks.m.setMatrixAt(slicks.n, m4.compose(p.set(o.x, o.y + .035, o.z), qa, s3.set(r, 1, r))); slicks.m.setColorAt(slicks.n, oc.setRGB((o.id * .137) % 1, fade, 0)); slicks.n++; } }
      // harpoons: a cable from the firing car's nose to the hook; taut once it holds
      for (const [id, r] of ropes) r.live = false;
      for (const h of race.harpoons) {
        const c = race.cars[h.from]; if (!c) continue; let r = ropes.get(h.id); if (!r) ropes.set(h.id, r = { id: cables.add({ radius: .045, color: 0x2a2622 }) }); r.live = true; const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw); a.set(c.x + sn * 1.9, c.y + 1.05, c.z + cs * 1.9); b.set(h.x, h.y, h.z); const held = h.to >= 0, d = a.distanceTo(b);
        if (held) { nv.subVectors(b, a).normalize(); b.addScaledVector(nv, -1.6); } cables.set(r.id, a, b, held ? .10 + .05 * Math.sin(time * 40) : Math.min(1.6, d * .05), held ? .03 * Math.sin(time * 57) : .5 * Math.sin(time * 26) * Math.min(1, d / 20)); hooks.put(b.x, b.y, b.z, held ? Math.atan2(nv.x, nv.z) : h.yaw ?? c.yaw, 1.1);
      }
      for (const [id, r] of ropes) if (!r.live) { cables.remove(r.id); ropes.delete(id); }
      for (const c of race.cars) {
        const want = c.boosting && c.boostKind === 'ether' ? 1 : 0, g = glowOf[c.i] = clamp((glowOf[c.i] || 0) + (want ? dt * 6 : -dt * 3), 0, 1);
        if (g > .01) { nv.set(c.nx, c.ny, c.nz); qa.setFromUnitVectors(up, nv); q.setFromAxisAngle(up, c.yaw); if (ether.n < 8) { ether.m.setMatrixAt(ether.n, m4.compose(p.set(c.x + c.nx * .75, c.y + c.ny * .75, c.z + c.nz * .75), qa.multiply(q), s3.set(1, 1, .8 + .25 * g + .04 * Math.sin(time * 50)))); ether.m.setColorAt(ether.n, oc.setRGB(g, g, g)); ether.n++; } }
        // tow drop: the parachute starts so that it lands when the fuel does (8 s of limping, once a lap)
        const r = c.rule; if (r && c.limping && r.limped > 6.4 && r.towedLap !== c.lap && !drops.some((d) => d.car === c.i)) drops.push({ car: c.i, t: 0 });
      }
      for (let i = drops.length - 1; i >= 0; i--) { const d = drops[i], c = race.cars[d.car]; d.t += dt; if (d.t > 2.1 || !c) { drops.splice(i, 1); continue; } const u = Math.min(1, d.t / 1.6), h = 15 * (1 - u) * (1 - .25 * u), out = Math.max(0, (d.t - 1.6) / .5); tows.put(c.x + Math.sin(time * 2.2) * (1 - u) * .8, c.y + 1.1 + h + out * 3.2, c.z, c.yaw + Math.sin(time * 1.4) * .3 * (1 - u), 1 - out * out, null, Math.sin(time * 3) * .12 * (1 - u)); }
      wants.clear(); if (views) for (const v of views) { let c = v.car; if (typeof c === 'number') c = race.cars[c]; if (!c && v.focus) { let bd = 25; for (const k of race.cars) { const d = Math.hypot(k.x - v.focus.x, k.z - v.focus.z); if (k.human >= 0 && d < bd) { bd = d; c = k; } } }
        if (!c || c.finished) continue; const low = c.fuel / c.tank, st = c.nextPump?.station ?? track.nextStation(c.s).station; v.pillar = clamp((v.pillar || 0) + (low < .30 && !c.pumping ? dt : -dt) * 1.5, 0, 1); if (v.pillar > 0) { if (c.station < 0 || v.pillarAt === undefined) v.pillarAt = st; wants.set(v.camera, { station: v.pillarAt, amt: v.pillar * (.75 + .25 * smooth(.3, .1, low) + (low < .1 ? .3 * Math.sin(time * 5) : 0)) }); } }
      for (const k of [cans, crates, labels, hooks, tows, halos, slicks, ether]) k.flush();
    },
    dispose() { group.traverse((o) => { o.geometry?.dispose(); }); metal.dispose(); oilMat.dispose(); group.removeFromParent(); },
  };
}
