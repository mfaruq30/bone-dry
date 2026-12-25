import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR_IDS } from '../public/js/sim/cars.js';
import { createKart, placeKart, TUNE } from '../public/js/sim/kart.js';
import { createTestTerrain } from '../public/js/sim/terrain-test.js';
import { input, run, jump } from '../tools/feel.mjs';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(3)}, want ${want.toFixed(3)} +/- ${tol}`);

test('jumps match the ballistic formula: air time within 0.02 s, distance within 1.5 m', () => {
  for (const [angle, length, speed] of [[10, 22, 46], [15, 20, 46], [20, 18, 45], [25, 18, 45], [12, 22, 60], [15, 20, 60], [20, 18, 60]]) for (const dt of [1 / 120, 1 / 60]) {
    const j = jump('kingsnake', { angle, length, speed, dt }), what = `${angle} degrees at ${speed} m/s, ${Math.round(1 / dt)} Hz`;
    near(j.air, j.formulaAir, 0.021 + dt / 2, `${what}, air`); near(j.distance, j.formulaDistance, 1.5, `${what}, distance`);
    near(Math.atan2(j.events.length && j.lipSpeed ? Math.sqrt(Math.max(0, j.lipSpeed ** 2 - (j.formulaDistance / j.formulaAir) ** 2)) : 0, j.formulaDistance / j.formulaAir) * 180 / Math.PI, angle, 0.6, `${what}, launch angle`);
  }
});

test('the boost gate holds: a 70 m gap after a 20 degree ramp needs boost, for every car', () => {
  for (const id of CAR_IDS) {
    const plain = jump(id, { angle: 20, length: 18, speed: 46 }), boosted = jump(id, { angle: 20, length: 18, speed: 58 });
    assert.ok(plain.distance < 66, `${id} plain ${plain.distance.toFixed(1)}`); assert.ok(boosted.distance > 76, `${id} boosted ${boosted.distance.toFixed(1)}`);
  }
});

test('a pebble is not a jump: launch and land come only after 0.1 s, once each', () => {
  const j = jump('kingsnake'), types = j.events.map((e) => e.type);
  assert.deepEqual(types, ['launch', 'land']);
  const land = j.events[1]; near(land.air, j.air, 1e-9, 'air'); assert.ok(land.impact > 15 && land.impact < 22);
  const kart = createKart('kingsnake'), washboard = createTestTerrain({ height: (x, z) => 0.03 * Math.sin(z * 0.9) });
  placeKart(kart, 0, 0, 0, 0, 46); let air = 0, ticks = 0;
  run(kart, washboard, input({ throttle: 1 }), 5, { each: (k) => { ticks++; if (!k.grounded) air++; } });
  assert.equal(kart.ev.length, 0); assert.ok(air / ticks < 0.02);
});

test('crests: 46 m/s stays down on a 60 m radius and flies off a 40 m one', () => {
  const over = (R) => { const kart = createKart('kingsnake'), t = createTestTerrain({ height: (x, z) => { const d = z - 60, w = R * 0.3; return Math.abs(d) < w ? Math.sqrt(R * R - d * d) - Math.sqrt(R * R - w * w) : 0; } });
    let air = 0; placeKart(kart, 0, 0, 60 - R * 0.28, 0, 46); kart.y = t.height(0, kart.z); run(kart, t, input({ throttle: 1 }), R * 0.5 / 46, { each: (k) => { air = Math.max(air, k.airTime); } }); return air; };
  assert.ok(over(60) < 0.05, `R 60: ${over(60)}`); assert.ok(over(40) > 0.1, `R 40: ${over(40)}`);
});

test('tricks: button near the lip, before or after, without changing the jump', () => {
  const plain = jump('kingsnake'), at = (press) => { const j = jump('kingsnake', { press }); return [j.events.filter((e) => e.type === 'trick').length, j]; };
  for (const m of [13, 8, 2]) { const [n, j] = at((k, lip) => k.z > lip - m && k.z < lip + 5); assert.equal(n, 1, `${m} m before`); near(j.distance, plain.distance, 0.5, 'same distance'); }
  for (const s of [0.03, 0.15]) assert.equal(at((k, lip, off) => !!off && k.airTime > s)[0], 1, `${s} s after`);
  assert.equal(at((k, lip, off) => !!off && k.airTime > 0.25)[0], 0, 'too late');
  assert.equal(jump('kingsnake', { angle: 5, length: 14, speed: 46, press: (k, lip) => k.z > lip - 8 }).events.filter((e) => e.type === 'trick').length, 0, 'too little air');
});

test('a landed trick pays a free boost, longer after long air; a plain landing pays nothing', () => {
  const after = (o) => { const j = jump('kingsnake', o); return j.kart.ph.turbo; }, press = (k, lip) => k.z > lip - 8;
  assert.equal(after({}), 0); near(after({ press }), 0.7, 0.02, 'short'); near(after({ press, angle: 25, length: 22, speed: 50 }), 1.2, 0.02, 'long');
});

test('landing penalty: nothing under 22 m/s, at most 15 % for a brutal one', () => {
  const drop = (h) => { const kart = createKart('kingsnake'), t = createTestTerrain({ height: (x, z) => (z > 10 ? -h : 0) }); placeKart(kart, 0, 0, 0, 0, 46); let vz = 0;
    run(kart, t, input({ throttle: 0 }), 5, { each: (k) => { if (!k.ph.contact) vz = k.vz; }, until: (k) => k.impact > 0 }); return { kept: kart.vz / vz, impact: kart.impact }; };
  const soft = drop(6), hard = drop(12), brutal = drop(40);
  assert.ok(soft.impact < 22 && soft.kept > 0.999, JSON.stringify(soft)); assert.ok(hard.impact > 24 && hard.kept < 0.96 && hard.kept > 0.88, JSON.stringify(hard)); near(brutal.kept, 0.85, 0.005, 'brutal');
});

test('pitch trades hang time, air steering bends the flight a little', () => {
  const up = jump('kingsnake', { pitch: 1 }), flat = jump('kingsnake'), down = jump('kingsnake', { pitch: -1 });
  assert.ok(up.air > flat.air + 0.08 && down.air < flat.air - 0.06, `${down.air} ${flat.air} ${up.air}`);
  assert.ok(up.kart.prev.nz < -0.15, 'nose up'); assert.ok(down.kart.prev.nz > 0.15, 'nose down');
  const kart = createKart('kingsnake'), t = createTestTerrain({ height: (x, z) => (z > 5 ? -30 : 0) }); placeKart(kart, 0, 0, 0, 0, 46);
  run(kart, t, input({ steer: 1 }), 3, { until: (k) => k.airTime > 1.3 });
  const heading = -Math.atan2(kart.vx, kart.vz); assert.ok(heading > 0.15 && heading < 0.5, `turned ${heading.toFixed(2)} rad`);
});

test('boost in the air pushes at 40 %: worth a little, never as much as boosting before the lip', () => {
  const go = (air, ground) => { const kart = createKart('kingsnake'), t = createTestTerrain({ ramps: [{ x: 0, z: 40, yaw: 0, width: 14, length: 18, angle: 20 }] }); let from = null; placeKart(kart, 0, 0, 10, 0, 47);
    run(kart, t, input({ throttle: 1 }), 5, { mods: (s, k) => ({ capMul: 1, accelMul: 1, gripMul: 1, limp: false, massMul: 1, boost: (from === null ? ground : air) ? 'fuel' : null }), each: (k) => { if (from === null && k.z > 50 && !k.ph.contact) from = k.z; }, until: (k) => from !== null && k.ph.contact }); return kart.z - from; };
  const plain = go(false, false), late = go(true, false), early = go(false, true);
  assert.ok(late > plain + 3 && late < 70, `${late}`); assert.ok(early > late + 5, `${plain.toFixed(1)} plain, ${late.toFixed(1)} in the air, ${early.toFixed(1)} before the lip`);
});

test('the visible suspension squashes on landing, settles, and stays in range', () => {
  const j = jump('oxcart'); let low = 0;
  run(j.kart, j.terrain, input({ throttle: 1 }), 1.5, { each: (k) => { low = Math.min(low, k.susp); assert.ok(k.susp >= -0.35 && k.susp <= 0.25); } });
  assert.ok(low < -0.15, `${low}`); near(j.kart.susp, 0, 0.005, 'settled');
});

test('ramp approached from the front, side, back and corners: never lifted onto it', () => {
  const t = createTestTerrain({ ramps: [{ x: 0, z: 0, yaw: 0.5, width: 12, length: 20, angle: 20 }] }), cx = Math.sin(0.5) * 10, cz = Math.cos(0.5) * 10;
  let jumps = 0, worst = 0;
  for (const dt of [1 / 120, 1 / 60]) for (const speed of [30, 46, 62]) for (let a = 0; a < 24; a++) for (const side of [-7, -3, 0, 3, 7]) {
    const yaw = a * Math.PI / 12, kart = createKart('kingsnake');
    placeKart(kart, cx - Math.sin(yaw) * 45 - Math.cos(yaw) * side, 0, cz - Math.cos(yaw) * 45 + Math.sin(yaw) * side, yaw, speed);
    run(kart, t, input({ throttle: 1 }), 2.2, { dt, each: (k) => { const up = k.y - k.prev.y - Math.max(0, k.vy) * dt; worst = Math.max(worst, up); if (up > 0.5) jumps++; } });
  }
  assert.equal(jumps, 0, `worst lift ${worst.toFixed(2)} m in a tick`);
});

test('gravity and downforce are what the track designer was told', () => { assert.equal(TUNE.gravity, 28); assert.equal(TUNE.gravity + TUNE.downforce, 46); });
