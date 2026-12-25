import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { SURF, SURF_NAMES } from '../public/js/sim/surfaces.js';
import { createKart, placeKart, spinKart, turnRadius, TUNE } from '../public/js/sim/kart.js';
import { createTestTerrain } from '../public/js/sim/terrain-test.js';
import { input, MODS, run, flatRun, corner } from '../tools/feel.mjs';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(2)}, want ${want} +/- ${tol}`);
const DEG = 180 / Math.PI;
const drifting = (hold, stick = 1) => (t) => input({ throttle: 1, drift: t < hold, steer: t < hold ? (t < 0.4 ? 1 : stick) : 0 });

test('full lock never spins a car out: slip stays under 15 degrees on every surface', () => {
  for (const id of CAR_IDS) for (const name of SURF_NAMES) {
    const c = corner(id, SURF[name]);
    assert.ok(c.maxSlip * DEG < 15, `${id} on ${name}: ${(c.maxSlip * DEG).toFixed(1)} degrees`);
  }
});

test('corner radius at speed, plain and drifting', () => {
  const plain = corner('kingsnake'), tight = corner('kingsnake', SURF.tar, { drift: 1 }), mid = corner('kingsnake', SURF.tar, { drift: 0 }), wide = corner('kingsnake', SURF.tar, { drift: -1 });
  near(plain.radius, 47, 2, 'full lock'); near(tight.radius, 37, 2, 'drift, stick in'); near(mid.radius, 49, 3, 'drift, neutral'); near(wide.radius, 90, 6, 'drift, stick out');
  for (const d of [tight, mid, wide]) assert.ok(d.slip * DEG > 24 && d.slip * DEG < 36, `drift angle ${(d.slip * DEG).toFixed(0)}`);
  assert.ok(tight.speed > CARS.kingsnake.top * 0.94, 'a drift keeps its speed');
});

test('turnRadius() predicts what the car does, for AI speed planning', () => {
  for (const name of ['tar', 'dirt', 'sand', 'mud']) { const c = corner('kingsnake', SURF[name]); near(turnRadius('kingsnake', SURF[name], c.speed) / c.radius, 1, 0.12, name); }
});

test('salt is the slidiest road', () => {
  const slip = (n) => corner('kingsnake', SURF[n]).slip;
  assert.ok(slip('salt') > slip('tar') * 1.7 && slip('salt') > slip('dirt') * 1.4 && slip('salt') > slip('sand') * 1.2);
});

test('hop, then a drift starts on touchdown in the direction of the flick', () => {
  const { kart, terrain } = flatRun('kingsnake', SURF.tar, 45); let height = 0;
  run(kart, terrain, input({ throttle: 1, drift: true, steer: -1 }), 0.24, { each: (k) => { height = Math.max(height, k.y); } });
  near(height, 0.26, 0.03, 'hop height'); assert.equal(kart.drift, 0); assert.equal(kart.grounded, false);
  run(kart, terrain, input({ throttle: 1, drift: true, steer: 0 }), 0.2);       // stick already back at the centre
  assert.equal(kart.drift, -1); assert.ok(kart.ev.some((e) => e.type === 'land' && e.hop)); assert.ok(!kart.ev.some((e) => e.type === 'launch'), 'a hop is not a jump');
});

test('no drift without steering, or below half speed', () => {
  for (const [speed, steer] of [[45, 0], [20, 1]]) {
    const { kart, terrain } = flatRun('kingsnake', SURF.tar, speed);
    run(kart, terrain, input({ throttle: speed > 30 ? 1 : 0.2, drift: true, steer }), 0.6);
    assert.equal(kart.drift, 0);
  }
});

test('mini-turbo tiers at 0.9 s and 1.9 s of charge, paid on release', () => {
  const pay = (hold, stick) => {
    const { kart, terrain } = flatRun('kingsnake', SURF.tar, 46), tiers = []; let start = null;
    run(kart, terrain, drifting(hold, stick), hold + 0.05, { each: (k, t) => { if (k.drift && start === null) start = t; for (const e of k.ev) if (e.type === 'driftTier') tiers.push([e.tier, t - start]); k.ev.length = 0; } });
    return { tiers, kind: kart.boostKind, left: kart.ph.turbo };
  };
  assert.equal(pay(0.9, 1).kind, null, 'too short');
  const one = pay(1.5, 1), two = pay(2.6, 1), neutral = pay(2.4, 0);
  assert.equal(one.kind, 'mini'); near(one.left, 0.6, 0.06, 'tier 1 seconds'); near(one.tiers[0][1], 0.9, 0.03, 'tier 1 at');
  assert.equal(two.kind, 'mini'); near(two.left, 1.2, 0.06, 'tier 2 seconds'); near(two.tiers[1][1], 1.9, 0.03, 'tier 2 at');
  assert.deepEqual(neutral.tiers.map((x) => x[0]), [1], 'a lazy drift charges at 40 %');
});

test('a drift survives a bump, not a jump; the turbo then waits for the wheels', () => {
  const step = (drop) => createTestTerrain({ height: (x, z) => (z > 50 ? -drop : 0) });
  const go = (drop) => { const kart = createKart('kingsnake'), log = []; placeKart(kart, 0, 0, 0, 0, 46);
    run(kart, step(drop), (t) => input({ throttle: 1, drift: t < 1.55, steer: t < 1.45 ? 1 : 0 }), 2.6, { each: (k) => { log.push([k.drift, k.airTime, k.ph.turbo, k.ph.contact, k.boostKind]); } }); return log; };
  const bump = go(0.5), jump = go(5);
  assert.ok(bump.some((r) => r[1] > 0.12 && r[1] < 0.25 && !r[3]), 'the bump really lifts the car');
  assert.ok(bump.slice(80, 180).every((r) => r[0] === 1), 'still drifting');
  const flying = jump.filter((r) => r[1] > 0.3), landed = jump.slice(jump.lastIndexOf(flying.at(-1)) + 1);
  assert.ok(flying.length > 10 && flying.every((r) => r[0] === 0 && r[4] === null), 'a real jump ends the drift, and nothing burns in the air');
  assert.ok(flying.at(-1)[2] === flying[0][2], 'the turbo does not run down'); assert.ok(flying[0][2] > 0.3); assert.equal(landed[2][4], 'mini', 'it lights at touchdown');
});

test('a wall ends a drift with no reward', () => {
  const t = createTestTerrain({ walls: [[-60, -50, -60, 400], [-400, 75, 400, 75]] }), kart = createKart('kingsnake'); let boosted = false, was = 0;
  placeKart(kart, 0, 0, 0, 0, 46);
  run(kart, t, (s, k) => input({ throttle: 1, drift: s < 1.2 || !!k.drift, steer: 1 }), 3, { until: (k) => { was ||= k.drift; boosted ||= k.boostKind === 'mini'; return k.ev.some((e) => e.type === 'hit'); } });
  assert.equal(was, 1); assert.equal(kart.drift, 0); assert.equal(boosted, false); assert.equal(kart.ph.turbo, 0);
});

test('a drift press just before touchdown still hops', () => {
  const kart = createKart('kingsnake'), t = createTestTerrain({ height: (x, z) => (z > 20 ? -4 : 0) }); let pressed = null, hopped = false;
  placeKart(kart, 0, 0, 0, 0, 46);
  run(kart, t, (s, k) => { if (pressed === null && k.vy < -14.0) pressed = s; return input({ throttle: 1, drift: pressed !== null && s < pressed + 0.03 }); }, 3, { each: (k) => { hopped ||= k.ph.hopping; } });
  assert.ok(pressed !== null); assert.ok(hopped, 'buffered');
});

test('oil: one full turn in 0.9 s, nose forward at the end, speed lost, countersteer is quicker', () => {
  const spin = (steer) => { const { kart, terrain } = flatRun('kingsnake', SURF.tar, 46); spinKart(kart, undefined, 1); let turned = 0, most = 0;
    const t = run(kart, terrain, input({ throttle: 1, steer }), 3, { each: (k) => { turned += k.yaw - k.prev.yaw; most = Math.max(most, Math.abs(k.slip)); }, until: (k) => k.spin === 0 }); return { t, turned, most, kart }; };
  const free = spin(0), counter = spin(1);
  near(free.t, TUNE.spinTime, 0.03, 'seconds'); near(free.turned, 2 * Math.PI, 0.05, 'turn'); assert.ok(free.most > 3); near(free.kart.slip, 0, 0.05, 'slip after');
  assert.ok(free.kart.speed > 30 && free.kart.speed < 38, `${free.kart.speed}`); assert.ok(counter.t < free.t * 0.65);
  assert.equal(spinKart(free.kart), true); assert.equal(spinKart(free.kart), false, 'no double spin');
  assert.ok(free.kart.boosting === false);
});

test('60 Hz and 120 Hz drive the same lap', () => {
  const lap = (dt) => { const kart = createKart('kingsnake'), t = createTestTerrain({ surface: SURF.dirt, height: (x, z) => 1.5 * Math.sin(x / 40) * Math.cos(z / 50) }); placeKart(kart, 0, 0, 0, 0, 30);
    run(kart, t, (s) => input({ throttle: 1, steer: Math.sin(s * 0.9) * 0.8, drift: s % 6 > 3 && s % 6 < 5 }), 12, { dt, mods: (s) => ({ ...MODS, boost: s % 5 < 1 ? 'fuel' : null }) }); return kart; };
  const a = lap(1 / 120), b = lap(1 / 60), way = a.speed * 12;
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < way * 0.05, `${Math.hypot(a.x - b.x, a.z - b.z).toFixed(1)} m apart after ${way.toFixed(0)} m`);
  near(a.speed / b.speed, 1, 0.03, 'speed ratio');
});
