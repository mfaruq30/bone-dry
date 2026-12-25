import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { SURF, SURFACES, SURF_NAMES } from '../public/js/sim/surfaces.js';
import { createKart, stepKart, placeKart, grantBoost } from '../public/js/sim/kart.js';
import { createTestTerrain } from '../public/js/sim/terrain-test.js';
import { input, MODS, NO_INPUT, run, flatRun, topSpeed, timeTo, stopping, boostGain } from '../tools/feel.mjs';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(3)}, want ${want} +/- ${tol}`);
const FUEL = { ...MODS, boost: 'fuel' };

test('top speed is the car times the surface, within 1 %, at 120 and 60 Hz', () => {
  for (const id of CAR_IDS) for (const name of SURF_NAMES) {
    const surf = SURF[name], cap = name === 'mud' ? CARS[id].mud : SURFACES[surf].cap, want = CARS[id].top * cap;
    const depth = name === 'deep' ? 1.2 : 0.5;
    near(topSpeed(id, surf, { depth }), want, want * 0.01, `${id} on ${name}`);
    near(topSpeed(id, surf, { depth, dt: 1 / 60 }), want, want * 0.01, `${id} on ${name} at 60 Hz`);
  }
});

test('boost top speed softens the surface instead of ignoring it', () => {
  for (const id of CAR_IDS) for (const name of ['tar', 'sand', 'mud', 'loose']) {
    const cap = name === 'mud' ? CARS[id].mud : SURFACES[SURF[name]].cap, want = CARS[id].top * (0.35 + 0.65 * cap) * CARS[id].boostMul;
    near(topSpeed(id, SURF[name], { boost: true }), want, want * 0.01, `${id} boosting on ${name}`);
  }
});

test('Kingsnake accelerates like the research prototype', () => {
  near(timeTo('kingsnake', 0.5), 1.45, 0.08, 'to half speed');
  near(timeTo('kingsnake', 0.95), 4.35, 0.15, 'to 95 %');
  near(timeTo('kingsnake', 0.95, SURF.mud), 4.3, 0.4, 'to 95 % of mud speed');
});

test('the garage bars are true: acceleration order matches accel, and a full tank costs 2 to 4 %', () => {
  const t = Object.fromEntries(CAR_IDS.map((id) => [id, timeTo(id, 0.95)]));
  assert.ok(t.thornback < t.blacklung && t.blacklung < t.kingsnake && t.kingsnake < t.oxcart && t.oxcart < t.motherlode, JSON.stringify(t));
  for (const id of CAR_IDS) {
    const c = CARS[id], full = timeTo(id, 0.5, SURF.tar, { massMul: 1 + 0.8 * c.tank / c.mass }), empty = timeTo(id, 0.5);
    assert.ok(full >= empty && full / empty < 1.05, `${id}: ${empty.toFixed(3)} empty, ${full.toFixed(3)} full`);
  }
});

test('braking and coasting distances', () => {
  const b = stopping('kingsnake', SURF.tar, 48);
  near(b.seconds, 1.4, 0.05, 'brake seconds'); near(b.metres, 34, 1, 'brake metres');
  const c = stopping('kingsnake', SURF.tar, 48, NO_INPUT);
  near(c.seconds, 9.3, 0.5, 'coast seconds');
  assert.ok(stopping('kingsnake', SURF.mud, 48, NO_INPUT).metres < 70, 'mud stops a coasting car');
});

test('one second of boost is worth 0.2 to 0.34 s, and minis match the research', () => {
  for (const id of CAR_IDS) {
    const s = boostGain(id, SURF.tar, 1) / CARS[id].top;
    assert.ok(s > 0.19 && s < 0.34, `${id}: ${s.toFixed(3)} s`);
  }
  near(boostGain('kingsnake', SURF.tar, 1), 12.8, 0.8, '1 s boost, metres');
  near(boostGain('kingsnake', SURF.tar, 3), 44, 2, '3 s boost, metres');
  near(boostGain('kingsnake', SURF.tar, 0.6, { mini: 1.18 }), 3.5, 0.6, 'short mini, metres');
  near(boostGain('kingsnake', SURF.tar, 1.2, { mini: 1.22 }), 10.8, 1.2, 'long mini, metres');
});

test('boost kicks: almost 5 m/s in the first 0.15 s', () => {
  const { kart, terrain } = flatRun('kingsnake', SURF.tar, 49.2);
  run(kart, terrain, input({ throttle: 1 }), 0.15, { mods: FUEL });
  assert.ok(kart.v > 54, `${kart.v}`);
});

test('tapping boost never buys more time per litre than one-second bursts', () => {
  const c = CARS.kingsnake, value = (on, off) => {
    const { kart, terrain } = flatRun('kingsnake', SURF.tar, c.top); let litres = 0;
    run(kart, terrain, input({ throttle: 1 }), 20, { mods: (t) => (t < 14 && t % (on + off) < on ? FUEL : MODS), each: (k) => { if (k.boosting) litres += c.boostBurn * Math.min(2.5, 1 + 0.35 * k.hold) / 120; } });
    return (kart.z - 20 * c.top) / c.top / litres;
  };
  const burst = value(1, 2), tap = value(0.13, 1.02), quick = value(0.3, 1.1), held = value(14, 1);
  assert.ok(tap < burst * 1.08 && quick < burst * 1.08, `tap ${tap.toFixed(3)}, quick ${quick.toFixed(3)}, burst ${burst.toFixed(3)} s/L`);
  assert.ok(held < burst * 0.7, `holding must be wasteful: ${held.toFixed(3)} s/L`);
});

test('boost state: kind, hold and events', () => {
  const { kart, terrain } = flatRun('kingsnake', SURF.tar, 40);
  run(kart, terrain, input({ throttle: 1 }), 1, { mods: FUEL });
  assert.equal(kart.boostKind, 'fuel'); assert.ok(kart.boosting); near(kart.hold, 1, 0.01, 'hold');
  run(kart, terrain, input({ throttle: 1 }), 0.25);
  assert.equal(kart.boostKind, null); near(kart.hold, 0.5, 0.02, 'hold recovers at twice the speed');
  run(kart, terrain, input({ throttle: 1 }), 0.5, { mods: { ...MODS, boost: 'ether' } });
  assert.equal(kart.boostKind, 'ether'); assert.equal(kart.hold, 0);
  assert.deepEqual(kart.ev.map((e) => e.type), ['boost', 'boostEnd', 'boost']);
  run(kart, terrain, input({ brake: 1 }), 0.1, { mods: FUEL });
  assert.equal(kart.boosting, false, 'the brake cancels a boost');
});

test('limping: 45 % of top speed and no fuel boost, but ether still works', () => {
  const limp = { ...MODS, limp: true, boost: 'fuel' }, { kart, terrain } = flatRun('blacklung', SURF.tar);
  run(kart, terrain, input({ throttle: 1 }), 15, { mods: limp });
  near(kart.v, CARS.blacklung.top * 0.45, 0.3, 'limp speed'); assert.equal(kart.boosting, false);
  run(kart, terrain, input({ throttle: 1 }), 1.6, { mods: { ...limp, boost: 'ether' } });
  assert.ok(kart.v > 40, `${kart.v}`);
});

test('rocket start and pit limiter', () => {
  const a = flatRun('kingsnake'), b = flatRun('kingsnake');
  grantBoost(a.kart, 1.4);
  for (const r of [a, b]) run(r.kart, r.terrain, input({ throttle: 1 }), 2);
  assert.ok(a.kart.z - b.kart.z > 15, `perfect start gains ${(a.kart.z - b.kart.z).toFixed(1)} m in 2 s`);
  const c = flatRun('kingsnake', SURF.tar, 48);
  run(c.kart, c.terrain, input({ throttle: 1 }), 1.2, { mods: { ...MODS, maxSpeed: 20 } });
  near(c.kart.v, 20, 0.3, 'pit lane speed');
});

test('two wheels off the road: half slowed, and only a light pull to the side', () => {
  const off = createTestTerrain({ surface: (x) => (x < 0 ? SURF.loose : SURF.tar) }), kart = createKart('kingsnake');
  placeKart(kart, 0, 0, 0, 0, 49);
  run(kart, off, (t, k) => input({ throttle: 1, steer: Math.max(-1, Math.min(1, k.yaw * 6 - k.x * -0.5)) }), 4);
  assert.ok(kart.v > CARS.kingsnake.top * 0.7 && kart.v < CARS.kingsnake.top * 0.9, `${kart.v}`);
  assert.ok(Math.abs(kart.x) < 0.8, 'easy to hold with small corrections');
});

test('water drags harder the deeper it is, and a deck above water is dry', () => {
  const speeds = [0.1, 0.3, 0.5, 0.75, 1.0].map((depth) => topSpeed('kingsnake', SURF.water, { depth }));
  for (let i = 1; i < speeds.length; i++) assert.ok(speeds[i] < speeds[i - 1] - 2, speeds.map((s) => s.toFixed(1)).join(' > '));
  const deck = createTestTerrain({ surface: SURF.water, height: -5, ramps: [{ x: 0, z: -20, yaw: 0, width: 12, length: 4000, blend: 0.01, angle: 0.0001 }] });
  const pier = { ...deck, height: (x, z, hint) => (hint > -2 ? 0 : -5) }, kart = createKart('kingsnake');
  placeKart(kart, 0, 0, 0, 0, 40);
  run(kart, pier, input({ throttle: 1 }), 10);
  near(kart.v, CARS.kingsnake.top * 0.96, 0.5, 'speed on the deck'); assert.equal(kart.depth, 0); assert.equal(kart.surf, SURF.dirt);
});

test('entering water makes one splash', () => {
  const t = createTestTerrain({ surface: (x, z) => (z > 40 && z < 90 ? SURF.water : SURF.dirt), height: (x, z) => (z > 40 && z < 90 ? -3.5 : -3.2) }), kart = createKart('oxcart');
  placeKart(kart, 0, -3.2, 0, 0, 45);
  run(kart, t, input({ throttle: 1 }), 4);
  const s = kart.ev.filter((e) => e.type === 'splash');
  assert.equal(s.length, 1); assert.ok(s[0].force > 10);
});

test('a parked car stays parked, on the flat and on a gentle slope', () => {
  for (const height of [0, (x, z) => z * 0.15 + x * 0.1]) {
    const kart = createKart('wishbone'), t = createTestTerrain({ height });
    placeKart(kart, 0, 0, 0, 0.4);
    run(kart, t, NO_INPUT, 20);
    assert.ok(Math.hypot(kart.x, kart.z) < 0.02, `crept ${Math.hypot(kart.x, kart.z)} m`);
  }
});

test('reverse: brake alone backs up, brake with gas waits half a second, noReverse holds still', () => {
  const go = (inp, seconds, mods) => { const { kart, terrain } = flatRun('kingsnake'); run(kart, terrain, inp, seconds, { mods }); return kart; };
  near(go(input({ brake: 1 }), 4).v, -14, 0.3, 'reverse speed');
  assert.equal(go(input({ brake: 1, throttle: 1 }), 0.45).v, 0);
  assert.ok(go(input({ brake: 1, throttle: 1 }), 2).v < -10, 'a phone player can still back out');
  assert.equal(go(input({ brake: 1 }), 5, { ...MODS, noReverse: true }).z, 0);
});

test('hills: a 9 % climb costs a little, a 45 degree bank cannot be climbed', () => {
  const kart = createKart('kingsnake'), hill = createTestTerrain({ height: (x, z) => z * 0.09 });
  placeKart(kart, 0, 0, 0, 0, 45); run(kart, hill, input({ throttle: 1 }), 12);
  assert.ok(kart.v > 45 && kart.v < 49, `${kart.v}`);
  const bank = createTestTerrain({ height: (x, z) => Math.max(0, z - 30) }), k = createKart('kingsnake');
  let top = 0; placeKart(k, 0, 0, 0, 0, 48); run(k, bank, input({ throttle: 1 }), 12, { each: (q) => { top = Math.max(top, q.y); } });
  assert.ok(top < 30, `climbed ${top.toFixed(1)} m`); assert.ok(k.y < 8, `ended ${k.y.toFixed(1)} m up`);
});

test('bad input cannot break a car', () => {
  const { kart, terrain } = flatRun('kingsnake', SURF.tar, 30);
  for (const bad of [{}, { throttle: NaN, brake: undefined, steer: Infinity, pitch: 'x' }, { throttle: 9, steer: -40 }, { throttle: null, drift: 1, steer: '1' }]) for (let i = 0; i < 60; i++) stepKart(kart, bad, terrain, 1 / 120);
  assert.ok(Number.isFinite(kart.x + kart.v + kart.yaw + kart.susp)); assert.ok(kart.v < 72);
  kart.vx = NaN; stepKart(kart, NO_INPUT, terrain, 1 / 120);
  assert.ok(Number.isFinite(kart.x + kart.v), 'a poisoned velocity is thrown away');
});
