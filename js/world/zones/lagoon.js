// Lagoon, drawn: a fairground that drowned in an oasis. The ferris wheel stands in the pond dead ahead of the ford,
// the pier crosses the deep pool, and the shallows are clear enough to see what lies on the bed.
// Positions of everything solid come from sim/zones/lagoon.js. The water plane itself belongs to WORLD.
import * as THREE from 'three';
import { Kit } from '../../cars/kit.js';
import { kitMaterial, kitUniforms } from '../../cars/material.js';
import { WHEEL, POOL, POND } from '../../sim/zones/lagoon.js';
import { scatter, solid, cable, poseOf } from './wet/place.js';
import { palm, reeds, floraMaterial } from './wet/flora.js';
import { makeHalos, makeBirds } from './wet/effects.js';
import { boulder } from './wet/stone.js';
import * as fair from './wet/fairground.js';

const TAU = Math.PI * 2, AMBER = [1.0, 0.52, 0.15], V = new THREE.Vector3(), M = new THREE.Matrix4();
const worldPoint = (o, p) => V.set(...p).applyMatrix4(poseOf(o, M)).toArray();
const DYES = [[0.62, 0.07, 0.04], [0.05, 0.30, 0.30], [0.70, 0.34, 0.03], [0.80, 0.74, 0.60], [0.10, 0.16, 0.42]];
const CARS = 16, MISSING = new Set([2, 9, 13]);                  // wheel cars that fell off long ago

/** Lily pads with a few flowers: a disc with a slit, floating just above the water. */
function lilyGeometry() {
  const P = [], N = [], C = [], F = [], I = [], pad = (x, z, r, a0, c) => {
    const o = P.length / 3; P.push(x, 0, z); N.push(0, 1, 0); C.push(...c.map((q) => q * 0.75)); F.push(0, 0.5, 0, 1);
    for (let i = 0; i <= 9; i++) { const a = a0 + 0.22 + i / 9 * (TAU - 0.44); P.push(x + Math.cos(a) * r, 0.02, z + Math.sin(a) * r); N.push(0, 1, 0); C.push(...c); F.push(0, 0.5, 0, 1); }
    for (let i = 1; i <= 9; i++) I.push(o, o + i + 1, o + i);
  };
  pad(0, 0, 0.42, 0.3, [0.085, 0.190, 0.040]); pad(0.62, 0.30, 0.31, 2.1, [0.120, 0.215, 0.050]); pad(-0.38, 0.58, 0.27, 4.0, [0.160, 0.200, 0.045]); pad(0.22, -0.66, 0.35, 5.2, [0.070, 0.160, 0.045]);
  const col = [[0.80, 0.22, 0.34], [0.85, 0.52, 0.55]];                       // flower: two rings of petals
  for (const [n, r, y, c] of [[7, 0.17, 0.10, 0], [5, 0.09, 0.16, 1]]) for (let i = 0; i < n; i++) { const a = i / n * TAU + r * 9, k = P.length / 3; for (const [q, w, h, m] of [[0.02, 0, 0.03, 1], [r * 0.7, 0.045, y * 0.6, 0], [r, 0, y, 0], [r * 0.7, -0.045, y * 0.6, 0]]) { P.push(0.10 + Math.cos(a) * q - Math.sin(a) * w, h + 0.03, 0.05 + Math.sin(a) * q + Math.cos(a) * w); N.push(0, 1, 0); C.push(...(m ? col[1] : col[c])); F.push(0, 0.8, 0, 1); } I.push(k, k + 2, k + 1, k, k + 3, k + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aFlora', new THREE.Float32BufferAttribute(F, 4)); g.setIndex(I); return g;
}

export default {
  id: 'lagoon',
  build(ctx) {
    const { props, hazards, rng, height, edge, at, terrain } = ctx, WY = terrain.waterY, R = rng.range, group = new THREE.Group(); group.name = 'lagoon';
    const of = (kind) => props.filter((p) => p.kind === kind), add = (...m) => group.add(...m), halos = [], birds = [];
    const kit = kitMaterial({ dirt: [WY - 0.4, WY + 0.9], dust: 0.45 }), leaf = floraMaterial(), wetU = kitUniforms({ dirt: [-0.2, 0.7], dust: 0.3 }); wetU.uWet.value = 0.4; const soaked = kitMaterial({ uniforms: wetU });

    // ---- arch, booth, bus, carousel, small wrecks: one mesh
    const parts = [], arch = of('arch'), tower = fair.archTower(); for (const a of arch) parts.push({ g: tower, ...a });
    { const o = { x: (arch[0].x + arch[1].x) / 2, y: (arch[0].y + arch[1].y) / 2 + 10.2, z: (arch[0].z + arch[1].z) / 2, yaw: arch[0].yaw, roll: 0.012 }; parts.push({ g: fair.archHeader(), ...o }); for (const [x, y, z, s] of fair.ARCH_LAMPS) { const w = worldPoint(o, [x, y, z]); halos.push({ x: w[0], y: w[1], z: w[2], size: 0.55 * s, color: AMBER, power: 1.5 }); } }
    for (const b of of('booth')) { parts.push({ g: fair.booth(), ...b }); const w = worldPoint(b, [0, 1.75, -1.75]); halos.push({ x: w[0], y: w[1], z: w[2], size: 2, color: AMBER, power: 3 }); }
    for (const b of of('bus')) parts.push({ g: fair.bus(), ...b, y: WY - 0.95, pitch: 0.13, roll: 0.16 });
    for (const c of of('carousel')) { const o = { ...c, y: WY - 0.35, pitch: c.lean, roll: 0.07 }; parts.push({ g: fair.carousel(), ...o }); for (let i = 0; i < 16; i += 3) { const a = i / 16 * TAU, w = worldPoint(o, [Math.cos(a) * 5.9, 4.55, Math.sin(a) * 5.9]); halos.push({ x: w[0], y: w[1], z: w[2], size: 0.9, color: AMBER, power: 2 }); } }
    const gates = of('piergate'); for (const g of gates) parts.push({ g: fair.pierPost(g.side), ...g, y: terrain.height(g.x, g.z) });
    { const c = at(40, 0, 'pier'), o = { x: c.x, y: terrain.height(c.x, c.z) + 6.35, z: c.z, yaw: c.yaw, roll: 0.02 }; parts.push({ g: fair.pierBoard(), ...o }); for (const x of [-5.6, 5.4]) { const w = worldPoint(o, [x, -0.96, 0]); halos.push({ x: w[0], y: w[1], z: w[2], size: 2.2, color: AMBER, power: 3.4 }); } }
    const boatG = fair.rowboat(), tinG = fair.tinSheet();
    for (const [s, lat, up] of [[2202, -19, 0], [2168, 18.5, 0.1], [2328, 15.6, 0]]) { const p = at(s, lat); parts.push({ g: boatG, x: p.x, y: height(p.x, p.z) - 0.1 + up, z: p.z, yaw: R(0, TAU), roll: R(-0.35, 0.35), pitch: R(-0.1, 0.1) }); }
    for (const [s, lat] of [[2144, -17], [2186, 15.5], [2344, -15.5], [2376, 14]]) { const p = at(s, lat); parts.push({ g: tinG, x: p.x, y: height(p.x, p.z) - 0.08, z: p.z, yaw: R(0, TAU) }); }
    { const poleG = fair.lightPole(), lp = of('lightpole').map((p) => ({ ...p, roll: p.lean, pitch: p.tip })), wire = new Kit(); lp.forEach((p) => parts.push({ g: poleG, ...p }));
      for (let i = 0; i + 1 < lp.length; i++) if (lp[i].run === lp[i + 1].run) for (const p of fair.lightString(wire, cable(worldPoint(lp[i], [0, 4.45, 0]), worldPoint(lp[i + 1], [0, 4.45, 0]), R(0.8, 1.2), 7), i + 3)) halos.push({ x: p[0], y: p[1], z: p[2], size: 0.75, color: AMBER, power: 1.8 });
      parts.push({ g: wire.build({ ao: false }) }); }
    { const jump = new Kit(); fair.plankRamp(jump, ctx.ramps.find((r) => !r.route && r.s === 2236) || ctx.ramps[0], terrain, 7); parts.push({ g: jump.build({ ground: null }) }); }
    add(solid(parts, kit));

    // ---- pier
    const pier = fair.pier(ctx), deck = new THREE.Mesh(pier.geometry, kit); deck.castShadow = deck.receiveShadow = true; add(deck);
    for (const l of pier.lamps) halos.push({ x: l[0], y: l[1], z: l[2], size: 1.7, color: AMBER, power: 3 });
    pier.perches.forEach((p, i) => { if (i % 8 === 2) birds.push({ x: p[0], y: p[1] - 0.02, z: p[2], yaw: R(0, TAU), size: R(1.3, 1.7) }); });

    // ---- the wheel: a leaning frame, a rim that rocks a little, cars that hang plumb
    const lean = new THREE.Group(), rim = new THREE.Group(), white = new THREE.Color(); lean.position.set(WHEEL.x, WHEEL.y, WHEEL.z); lean.rotation.set(-WHEEL.lean, -WHEEL.yaw, 0, 'YXZ'); add(lean); lean.add(rim);
    const solidMesh = (g, m = kit) => { const q = new THREE.Mesh(g, m); q.castShadow = q.receiveShadow = true; return q; };
    const iron = kitMaterial({ dirt: [-WHEEL.r - 2, -WHEEL.r - 1], dust: 0.15 }); lean.add(solidMesh(fair.wheelStand(WHEEL.y - WY + 5), iron)); rim.add(solidMesh(fair.wheel(WHEEL.r, CARS), iron));
    const cars = [...Array(CARS).keys()].filter((i) => !MISSING.has(i)), hung = new THREE.InstancedMesh(fair.gondola(), iron, cars.length); hung.castShadow = hung.receiveShadow = true; hung.instanceMatrix.setUsage(THREE.DynamicDrawUsage); cars.forEach((i, k) => hung.setColorAt(k, white.setRGB(...DYES[i % 5]))); hung.frustumCulled = false; lean.add(hung);
    const bulbs = []; for (let i = 0; i < 64; i++) if (rng() < 0.55) { const a = i / 64 * TAU, p = V.set(Math.cos(a) * (WHEEL.r + 0.25), Math.sin(a) * (WHEEL.r + 0.25), -1.2); lean.updateMatrixWorld(true); p.applyMatrix4(lean.matrixWorld); if (p.y > WY + 0.5) bulbs.push({ x: p.x, y: p.y, z: p.z, size: 1.1, color: i % 5 ? AMBER : [1, 0.25, 0.12], power: 2.6, blink: i % 4 === 0 ? 3.2 : 0 }); }
    halos.push(...bulbs);

    // ---- bumper cars, depth poles
    add(scatter(fair.dodgem(), soaked, of('dodgem').map((d) => ({ ...d, y: d.y - d.sink, tint: DYES[d.hue] })), { cast: true }));
    const poles = of('marker').map((m) => ({ ...m, y: Math.max(m.y, WY - 0.6), roll: m.lean, pitch: m.tip })); add(scatter(fair.marker(), kit, poles, { cast: true })); for (const p of poles) { const w = worldPoint(p, [0, 2.43, 0]); halos.push({ x: w[0], y: w[1], z: w[2], size: 1.3, color: p.side < 0 ? [1, 0.20, 0.08] : AMBER, power: 3.4 }); }

    // ---- palms
    const palms = of('palm'); for (let v = 0; v < 3; v++) add(scatter(palm(v + 2), leaf, palms.filter((p) => p.v === v).map((p) => { const d = 0.8 + 0.45 * p.tone; return { ...p, roll: R(-0.07, 0.07), pitch: R(-0.07, 0.07), tint: [d * (0.95 + 0.25 * p.tone), d, d * 0.9] }; }), { cast: true }));

    // ---- rock: the solid ones, and a scatter of stones on the bed that nothing collides with
    const rock = ctx.mat.makeRock({ color: '#b08a66', scale: 0.8, crack: 0.8 }), stones = of('rock').map((r) => { const d = 0.75 + 0.5 * r.tone; return { ...r, y: r.y - r.scale * 0.22, scale: [r.scale * 1.15, r.scale * R(0.75, 1.1), r.scale * R(0.95, 1.3)], pitch: R(-0.2, 0.2), tint: [d, d, d] }; });
    const small = []; for (let i = 0, t = 0; i < 210 && t < 2600; t++) { const b = rng() < 0.6 ? POOL : POND, a = rng() * TAU, d = R(b.drop[0] - 5, b.shore[0]), x = b.x + Math.cos(a) * d * b.k, z = b.z + Math.sin(a) * d, y = height(x, z); if (y > WY + 0.25 || y < WY - 2.2 || edge(x, z) < 0.6) continue; const s = R(0.14, 0.42), q = R(0.6, 1.4); small.push({ x, y: y - s * 0.25, z, yaw: rng() * TAU, scale: [s * 1.3, s * 0.8, s], tint: [q * 0.95, q, q * 0.95] }); i++; }
    for (const v of [0, 1]) add(scatter(boulder(v), rock, stones.filter((r) => r.v === v), { cast: true })); add(scatter(boulder(2, 1), rock, small));

    // ---- reeds on the waterline, grass on the beach, lilies on the still side of the pool
    const rd = [], gr = [], lil = [], clear = (x, z) => { for (const g of gates) if (Math.hypot(g.x - x, g.z - z) < 3) return false; return true; };
    for (let t = 0; t < 5200 && rd.length < 250; t++) {
      const b = rng() < 0.56 ? POOL : POND, a = rng() * TAU, d = R(b.shore[1] - 8, b.shore[0] + 6), x = b.x + Math.cos(a) * d * b.k, z = b.z + Math.sin(a) * d, y = height(x, z), e = edge(x, z);
      if (e < 2.4 || !clear(x, z) || (z > 84 && e < 17 && x > -24) || y < WY - 0.7 || y > WY + 0.45 || ctx.noise2(x / 8, z / 8) < -0.05) continue; const deckY = terrain.height(x, z); if (deckY > y + 0.5) continue; const s = R(0.8, 1.35); rd.push({ x, y, z, yaw: rng() * TAU, scale: [s, s * R(0.85, 1.25), s], tint: Array(3).fill(R(0.75, 1.25)) });
    }
    for (let t = 0; t < 2400 && gr.length < 170; t++) { const g = rng() < 0.6 ? -1 : 1, p = at(R(2126, 2408), g * (11.5 + 30 * rng() ** 1.7)), y = height(p.x, p.z), e = edge(p.x, p.z); if (e < 1.3 || y < WY + 0.2 || terrain.height(p.x, p.z) > y + 0.3 || ctx.noise2(p.x / 13, p.z / 13) < -0.1) continue; const s = R(0.7, 1.3); gr.push({ x: p.x, y, z: p.z, yaw: rng() * TAU, scale: s, tint: Array(3).fill(R(0.75, 1.2)) }); }
    add(scatter(reeds(1, { h: 2.0, cat: 3, blades: 11 }), leaf, rd)); add(scatter(reeds(2, { h: 0.85, cat: 0, blades: 12, base: [0.10, 0.115, 0.035], tip: [0.42, 0.37, 0.15], bend: 0.7 }), leaf, gr, { clutter: true }));
    for (const [cx, cz, n, r] of [[-26, 34, 26, 11], [22, -20, 24, 9], [-30, -12, 16, 7], [-28, 118, 16, 8], [50, 22, 10, 5]]) for (let i = 0; i < n; i++) { const a = rng() * TAU, d = r * Math.sqrt(rng()), x = cx + Math.cos(a) * d * 1.4, z = cz + Math.sin(a) * d; if (height(x, z) < WY - 0.3 && edge(x, z) > 3) lil.push({ x, y: WY + 0.015, z, yaw: rng() * TAU, scale: R(0.8, 1.6), tint: Array(3).fill(R(0.8, 1.2)) }); }
    add(scatter(lilyGeometry(), leaf, lil, { clutter: true }));

    // ---- birds: white ones over the pool, a few on the wheel
    for (let i = 0; i < 11; i++) birds.push({ x: 6 + R(-22, 22), y: R(7, 17), z: 40 + R(-30, 50), yaw: 0, size: R(1.7, 2.3), circle: R(12, 30) });
    add(makeBirds(birds, 0xd9d2c2)); add(makeHalos(halos));

    // ---- the swan drifts; it floats on the water plane, not on the bed
    const boat = solidMesh(fair.swan()); boat.material = kitMaterial({ dirt: [-0.4, 0.35], dust: 0.25 }); boat.rotation.order = 'YXZ'; add(boat);
    const def = hazards.find((h) => h.type === 'sway'), yaw0 = def ? Math.atan2(def.path[1][0] - def.path[0][0], def.path[1][1] - def.path[0][1]) : 0; let slot = -1;
    if (def) boat.position.set(def.path[0][0], WY, def.path[0][1]);

    const pos = new THREE.Vector3(), turn = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), axis = new THREE.Vector3(0, 0, 1); let time = 0;
    return { group, update(dt, race) {
      time += dt; const rock1 = 0.045 * Math.sin(time * 0.31) + 0.012 * Math.sin(time * 1.13); rim.rotation.z = rock1;
      for (let k = 0; k < cars.length; k++) { const a = cars[k] / CARS * TAU + rock1; pos.set(Math.cos(a) * WHEEL.r, Math.sin(a) * WHEEL.r, 0); turn.setFromAxisAngle(axis, 0.10 * Math.sin(time * 1.4 + k * 1.9)); hung.setMatrixAt(k, M.compose(pos, turn, one)); }
      hung.instanceMatrix.needsUpdate = true;
      if (!def) return;
      if (slot < 0) slot = race.hazards.findIndex((h) => h.id === def.id); const h = race.hazards[slot]; if (!h) return;
      boat.position.set(h.x, WY + 0.05 * Math.sin(time * 1.7), h.z); boat.rotation.set(0.04 * Math.sin(time * 1.3), yaw0 + 0.35 + 0.22 * Math.sin(time * 0.6), 0.05 * Math.sin(time * 1.1 + 1));
    } };
  },
};
