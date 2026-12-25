// Toxic swamp, drawn: tar pools, dead mangroves, stilt huts, the leaning radio mast, and a corduroy road that shows the dry line.
// Positions of everything solid come from sim/zones/swamp.js.
import * as THREE from 'three';
import { Kit, MAT } from '../../cars/kit.js';
import { kitMaterial, kitUniforms } from '../../cars/material.js';
import { dryLine, MUD } from '../../sim/zones/swamp.js';
import { scatter, solid, cable, poseOf } from './wet/place.js';
import { mangrove, reeds, floraMaterial } from './wet/flora.js';
import { makeHalos, makeMist, makeTar, makeBubbles, makeGobs, makeBirds, geyserUniforms } from './wet/effects.js';
import * as hw from './wet/hardware.js';

const AMBER = [1.0, 0.50, 0.13], GREEN = [0.30, 1.0, 0.16], RED = [1.0, 0.07, 0.03], STEAM = new THREE.Color(0.22, 0.30, 0.13), OOZE = new THREE.Color(0.05, 0.11, 0.02), TAU = Math.PI * 2;
const V = new THREE.Vector3(), M = new THREE.Matrix4();
const worldPoint = (o, p) => V.set(...p).applyMatrix4(poseOf(o, M)).toArray();

/** Sheets of tar: one polar-ish grid per pool that follows the road's bend, plus a round puddle under every geyser. */
function tarGeometry(ctx, pools, geysers) {
  const pos = [], bog = [], idx = [], nor = [];
  const vert = (x, y, z, d, g, r) => { pos.push(x, y, z); nor.push(0, 1, 0); bog.push(d, g, r); return pos.length / 3 - 1; };
  for (const p of pools) {
    const rings = 7, seg = 30, at = (i, j) => { const k = i / rings * 1.14, a = j / seg * TAU, c = ctx.at(p.s + Math.cos(a) * k * p.a, p.lat + Math.sin(a) * k * p.b); return vert(c.x, p.y, c.z, p.y - ctx.height(c.x, c.z), 0, k); };
    const first = pos.length / 3; for (let i = 0; i <= rings; i++) for (let j = 0; j < seg; j++) at(i, j);
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = first + i * seg + j, b = first + i * seg + (j + 1) % seg; idx.push(a, a + seg, b, b, a + seg, b + seg); }
  }
  geysers.forEach((h, n) => {
    const rings = 6, seg = 48, first = pos.length / 3;
    for (let i = 0; i <= rings; i++) for (let j = 0; j < seg; j++) { const k = i / rings, a = j / seg * TAU, r = k * h.r * (1.08 + 0.13 * Math.sin(a * 3 + n) + 0.05 * Math.sin(a * 7 + n * 2)), x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r; vert(x, ctx.height(x, z) + 0.035, z, 0.7 * (1 - Math.pow(k, 3)), n + 1, k); }
    for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) { const a = first + i * seg + j, b = first + i * seg + (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  });
  // every triangle must face up, whichever way the road runs
  for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3]; if ((pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) < 0) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aBog', new THREE.Float32BufferAttribute(bog, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
}

export default {
  id: 'swamp',
  build(ctx) {
    const { props, hazards, rng, height, edge, at } = ctx, group = new THREE.Group(); group.name = 'swamp';
    const of = (kind) => props.filter((p) => p.kind === kind), R = rng.range, add = (...m) => group.add(...m);
    const kit = kitMaterial({ dirt: [-1.6, 1.6], dust: 0.35 }), mudU = kitUniforms({ dirt: [-1.2, 0.8], dust: 0.2 }); mudU.uMud.value = 0.62; mudU.uWet.value = 0.5; const muddy = kitMaterial({ uniforms: mudU });
    const halos = [], birds = [], pools = of('pool'), n = Math.max(1, hazards.length), U = geyserUniforms(n);

    // ---- trees
    const bark = floraMaterial(), trees = of('tree');
    for (const far of [0, 1]) for (let v = 0; v < (far ? 2 : 4); v++) add(scatter(mangrove(v + 1, !!far), bark, trees.filter((t) => t.far === far && (far ? t.v & 1 : t.v) === v).map((t) => { const d = 0.72 + 0.6 * t.tone; return { ...t, pitch: R(-0.09, 0.09), roll: R(-0.09, 0.09), tint: [d, d * (0.97 + 0.08 * t.tone), d * 0.95] }; }), { cast: true }));

    // ---- everything welded or nailed: one mesh
    const parts = [], hutG = [hw.hut(0), hw.hut(1)];
    for (const h of of('hut')) { const o = { ...h, roll: R(-0.05, 0.05), pitch: R(-0.05, 0.05) }; parts.push({ g: hutG[h.v], ...o }); for (const l of hw.HUT_LAMPS) { const [x, y, z] = worldPoint(o, l); halos.push({ x, y: y - 0.4, z, size: 1.9, color: AMBER, power: 3.4 }); } }
    const mast = { ...of('mast')[0] }; mast.roll = mast.lean; mast.yaw -= 0.15; const mastG = hw.mast(); parts.push({ g: mastG, ...mast });
    for (const [p, s] of [[[hw.MAST.tip[0] - 0.1, hw.MAST.tip[1] + 0.4, hw.MAST.tip[2]], 5.5], [[0, 39.7, 0], 4], [[1, 26.7, 1], 3]]) { const [x, y, z] = worldPoint(mast, p); halos.push({ x, y, z, size: s, color: RED, power: 9, blink: 2.4 }); }
    const anchorG = hw.anchorBlock(), wires = new Kit();
    of('anchor').forEach((a, i) => { parts.push({ g: anchorG, ...a }); const top = worldPoint(mast, [0, i < 2 ? 38.5 : 26, 0]); wires.pipe(cable(top, [a.x, a.y + 1, a.z], i < 2 ? 2.4 : 1.2, 8), 0.045, MAT.iron, false, 12, 4); });
    { const t = worldPoint(mast, [0, 38.5, 0]); wires.pipe([t, [t[0] - 3, t[1] - 9, t[2] - 2], [t[0] - 2.5, t[1] - 19, t[2] - 3.5], [t[0] - 4.5, t[1] - 27, t[2] - 3]], 0.045, MAT.iron, false, 12, 4); }   // the one that snapped
    const gp = of('gatepost'); for (const g of gp) parts.push({ g: hw.gatepost(g.side), ...g });
    { const c = at(1880), beam = { x: (gp[0].x + gp[1].x) / 2, y: (gp[0].y + gp[1].y) / 2 + 7.5, z: (gp[0].z + gp[1].z) / 2, yaw: c.yaw, roll: 0.03 }; parts.push({ g: hw.gatebeam(), ...beam });
      for (const [x, y, z] of hw.GATE_LAMPS) { const w = worldPoint(beam, [x, y - 0.48, z]); halos.push({ x: w[0], y: w[1], z: w[2], size: 2.2, color: AMBER, power: 3.6 }); } }
    const poleG = hw.pole(), poles = of('pole').map((p) => ({ ...p, roll: p.lean, pitch: p.tip })); for (const p of poles) parts.push({ g: poleG, ...p });
    for (let i = 0; i + 1 < poles.length; i++) for (const t of hw.POLE_TIES) {
      const a = worldPoint(poles[i], t), b = worldPoint(poles[i + 1], t), P = cable(a, b, R(0.7, 1.5), 8); wires.pipe(P, 0.022, MAT.black, false, 8, 3);
      if (R(0, 1) < 0.62) for (let k = 0, m = 1 + rng.int(4); k < m; k++) { const q = 1 + rng.int(6), f = rng(); birds.push({ x: P[q][0] + (P[q + 1][0] - P[q][0]) * f, y: P[q][1] + (P[q + 1][1] - P[q][1]) * f - 0.02, z: P[q][2] + (P[q + 1][2] - P[q][2]) * f, yaw: poles[i].yaw + (rng.chance(0.5) ? 1.57 : -1.57), size: R(1.2, 1.55) }); }
    }
    parts.push({ g: wires.build({ ao: false }) }); add(solid(parts, kit));
    const drumG = hw.toxicDrum();
    const wreckG = [hw.wreck(0), hw.wreck(1)]; add(solid(of('wreck').map((w) => ({ g: wreckG[w.v], ...w, y: w.y - w.sink * 0.8 + 0.1 })), muddy)); add(solid(of('drum').map((d) => { if (d.tip) halos.push({ x: d.x, y: d.y + 0.3, z: d.z, size: 1.6, color: GREEN, power: 0.9 }); return { g: drumG, ...d, y: d.y + (d.tip ? 0.18 : 0.26 - 0.2 * d.tone), pitch: d.tip ? 1.5 : d.lean, roll: d.lean, tint: Array(3).fill(0.7 + 0.5 * d.tone) }; }), kit));

    // ---- the road edge: stakes with lamps and reflectors, closer together on the outside of the bend
    const lamps = [], cats = [], flags = [];
    for (let s = 1890, i = 0; s < 2132; s += 5.5, i++) for (const g of [-1, 1]) {
      const hwid = at(s).hw, p = at(s + R(-0.5, 0.5), g * (hwid + R(0.7, 1.1))), y = height(p.x, p.z), o = { x: p.x, y, z: p.z, yaw: p.yaw + R(-0.3, 0.3), roll: R(-0.14, 0.14), pitch: R(-0.12, 0.12), scale: R(0.85, 1.12) };
      if ((i + (g > 0 ? 2 : 0)) % 4 === 0) { lamps.push(o); const w = worldPoint(o, [0, 1.2, -0.2]); halos.push({ x: w[0], y: w[1], z: w[2], size: 1.25, color: AMBER, power: 3 }); }
      else { cats.push(o); if ((i + (g > 0 ? 1 : 0)) % 3 === 0) { const w = worldPoint(o, [0, 1.35, 0]); flags.push({ x: w[0], y: w[1] - 0.22, z: w[2], yaw: rng() * TAU, scale: [R(0.7, 1.1), R(0.4, 0.55), 1] }); } }
    }
    add(scatter(hw.stake(true), kit, lamps, { cast: true }), scatter(hw.stake(false), kit, cats, { cast: true }));
    const cloth = new THREE.PlaneGeometry(1, 1, 8, 4); cloth.translate(0.5, 0, 0); add(scatter(cloth, ctx.mat.makeCloth({ color: '#9a6a24', flutter: 0.35 }), flags));

    // ---- corduroy: split boards sunk into the firm line, thinner where the bog has eaten them
    const whole = [], split = [], n1 = {};
    for (let s = MUD.s0 + 2; s < MUD.s1 - 1; s += R(0.72, 1.0)) {
      const gone = 0.5 + 0.5 * Math.sin(s / 13) + 0.35 * Math.sin(s / 4.7); if (gone < 0.42) { if (rng() < 0.75) continue; }
      const lat = dryLine(s) + R(-0.45, 0.45), slope = (dryLine(s + 1) - dryLine(s - 1)) / 2, p = at(s, lat); ctx.terrain.normal(p.x, p.z, n1);
      (rng() < 0.24 || gone < 0.6 ? split : whole).push({ x: p.x, y: height(p.x, p.z) - 0.012 + R(-0.02, 0.012), z: p.z, yaw: p.yaw - Math.atan(slope) + R(-0.09, 0.09) + (rng() < 0.2 ? Math.PI : 0), roll: R(-0.012, 0.012), scale: [R(0.82, 1.1), 1, R(0.8, 1.2)], tint: Array(3).fill(R(0.42, 0.85)) });
    }
    add(scatter(hw.board(4.6, false), kit, whole, { clutter: true }), scatter(hw.board(4.6, true), kit, split, { clutter: true }));

    // ---- tar
    const tar = new THREE.Mesh(tarGeometry(ctx, pools, hazards), makeTar(U, n)); tar.receiveShadow = true; tar.renderOrder = -1; add(tar);
    const bub = hazards.map((h, i) => ({ x: h.x, y: height(h.x, h.z), z: h.z, r: h.r * 0.62, period: 1, phase: 0, geyser: i + 1 }));
    hazards.forEach((h) => { for (let k = 0; k < 3; k++) { const a = rng() * TAU, r = h.r * R(0.45, 0.8), x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r; bub.push({ x, y: height(x, z), z, r: R(0.16, 0.34), period: R(1.6, 3), phase: rng() }); } halos.push({ x: h.x, y: height(h.x, h.z) + 0.12, z: h.z, size: 2.3, color: GREEN, power: 0.38 }); });
    for (const p of pools) for (let k = 0, m = Math.round(p.a * 0.45); k < m; k++) { const a = rng() * TAU, r = Math.sqrt(rng()) * 0.72, c = at(p.s + Math.cos(a) * r * p.a, p.lat + Math.sin(a) * r * p.b); if (p.y - height(c.x, c.z) > 0.25) bub.push({ x: c.x, y: p.y, z: c.z, r: R(0.2, 0.7), period: R(2.4, 6), phase: rng() }); }
    add(makeBubbles(bub, U, n), makeGobs(hazards.map((h) => ({ x: h.x, y: height(h.x, h.z), z: h.z })), U, rng));

    // ---- reeds on the shores and dead sedge on the banks
    const sedge = [];
    for (const p of pools) for (let k = 0, m = Math.round((p.a + p.b) * 0.48); k < m; k++) { const a = rng() * TAU, r = R(0.88, 1.12), c = at(p.s + Math.cos(a) * r * p.a, p.lat + Math.sin(a) * r * p.b); if (edge(c.x, c.z) > 1.6) sedge.push([c.x, c.z]); }
    for (let k = 0; k < 120; k++) { const g = rng() < 0.5 ? -1 : 1, c = at(R(1866, 2134), g * (11.4 + 16 * rng() ** 1.6)); if (edge(c.x, c.z) > 1.1) sedge.push([c.x, c.z]); }
    add(scatter(reeds(3, { h: 1.35, cat: 1, blades: 11, base: [0.050, 0.050, 0.018], tip: [0.215, 0.175, 0.075], bend: 0.5 }), bark, sedge.map(([x, z]) => { const q = R(0.65, 1.3); return { x, y: height(x, z), z, yaw: rng() * TAU, scale: [q, q * R(0.8, 1.2), q], tint: Array(3).fill(R(0.7, 1.2)) }; }), { clutter: true }));

    // ---- crows on the mast and in the air, fireflies, mist
    for (let i = 0; i < 9; i++) { const w = worldPoint(mast, [R(-4, 2), R(36, 48), R(-3, 3)]); birds.push({ x: w[0], y: w[1], z: w[2], yaw: 0, size: R(2.0, 2.7), circle: R(9, 24) }); }
    for (const h of of('hut')) if (rng() < 0.8) { const w = worldPoint(h, [R(-0.6, 0.6), h.v ? 6.1 : 6.5, R(-1.5, 1.5)]); if (!h.v) birds.push({ x: w[0], y: w[1], z: w[2], yaw: rng() * TAU, size: 1.4 }); }
    add(makeBirds(birds));
    for (let i = 0; i < 150; i++) { const g = rng() < 0.5 ? -1 : 1, c = at(R(1872, 2130), g * R(11, 40)); halos.push({ x: c.x, y: height(c.x, c.z) + R(0.5, 3.2), z: c.z, size: R(0.10, 0.20), color: rng() < 0.75 ? [0.62, 1.0, 0.22] : AMBER, power: R(1.5, 4), drift: R(0.5, 1.8), blink: rng() < 0.6 ? R(2.5, 6) : 0 }); }
    add(makeHalos(halos));
    const mist = []; for (let i = 0; i < 40; i++) { const g = i & 1 ? 1 : -1, c = at(1860 + i * 7.1, g * R(17, 46)); mist.push({ x: c.x, y: height(c.x, c.z) + R(1.0, 1.9), z: c.z, w: R(10, 17), h: R(1.8, 3.4), a: R(0.25, 0.48) }); }
    add(makeMist(mist, { tint: [0.92, 1.04, 0.78] }));

    let slots = null; const was = new Uint8Array(n), { uSwell, uAge } = U;
    return { group, update(dt, race) {
      if (!slots) slots = hazards.map((h) => race.hazards.findIndex((q) => q.id === h.id));
      for (let i = 0; i < slots.length; i++) {
        const h = race.hazards[slots[i]]; if (!h) continue; const on = h.on > 0.5 ? 1 : 0; uAge.value[i] += dt;
        if (on && !was[i]) { uAge.value[i] = 0; if (ctx.particles) for (let k = 0; k < 24; k++) { const a = k * 2.4, q = 1 + (k % 5) * 0.8; ctx.particles.emit('mud', h.x, bub[i].y + 0.3, h.z, Math.cos(a) * q, 6 + (k % 7) * 1.5, Math.sin(a) * q, 1.3, OOZE); if (k < 7) ctx.particles.emit('smoke', h.x, bub[i].y + 0.5, h.z, Math.cos(a) * 1.8, 2 + (k & 3), Math.sin(a) * 1.8, 0.75, STEAM); } }
        was[i] = on; uSwell.value[i] = on ? 0 : h.warn;
      }
    } };
  },
};
