import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { FUEL, burn, burnRate, boostBurn, cruiseBurn, massMul, canPump, pump, pumpSeconds, isLimping, towSplash, isLow, litresFor, needNext, needFinish, rocketStart } from '../public/js/sim/fuel.js';
import { SURF } from '../public/js/sim/surfaces.js';
import { input, MODS, run, flatRun } from '../tools/feel.mjs';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(3)}, want ${want} +/- ${tol}`);

test('fuel per tank matches cars.md: cruising, boosting and refilling', () => {
  const cruise = { kingsnake: 143, thornback: 136, motherlode: 210, blacklung: 120, wishbone: 125, oxcart: 173 };
  const held = { kingsnake: 16.5, thornback: 15.8, motherlode: 25.4, blacklung: 11.7, wishbone: 15.9, oxcart: 21.6 };
  const refill = { kingsnake: 3.0, thornback: 2.3, motherlode: 6.5, blacklung: 2.8, wishbone: 1.5, oxcart: 4.5 };
  for (const id of CAR_IDS) {
    const c = CARS[id];
    near(c.tank / cruiseBurn(c, c.top), cruise[id], 1, `${id} cruise seconds`);
    let fuel = c.tank, t = 0; while (fuel > 0) { fuel = burn(c, fuel, { speed: c.top, throttle: 1, boostKind: 'fuel', hold: t }, 1 / 120); t += 1 / 120; }
    near(t, held[id], 0.3, `${id} held boost seconds`);
    near(pumpSeconds(c.tank) - FUEL.latch, refill[id], 0.06, `${id} refill seconds`);
  }
});

test('driving a real kart to an empty tank agrees with the formula', () => {
  const c = CARS.kingsnake, { kart, terrain } = flatRun('kingsnake', SURF.tar, c.top); let fuel = c.tank;
  const t = run(kart, terrain, input({ throttle: 1 }), 40, { mods: () => ({ ...MODS, boost: fuel > 0 ? 'fuel' : null, massMul: massMul(c, fuel) }), each: (k) => { fuel = burn(c, fuel, k, 1 / 120); }, until: () => fuel <= 0 });
  near(t, 16.5, 0.3, 'seconds of held boost'); assert.ok(isLimping(fuel));
});

test('burn goes up the longer boost is held, to a limit', () => {
  const c = CARS.kingsnake;
  near(boostBurn(c, 0), 1.4, 1e-9, 'at once'); near(boostBurn(c, 2), 1.4 * 1.7, 1e-9, 'after 2 s'); near(boostBurn(c, 30), 3.5, 1e-9, 'limit');
  for (const kind of [null, 'mini', 'ether', 'pad']) near(burnRate(c, { speed: 49, throttle: 1, boostKind: kind, hold: 2 }), 0.42, 0.001, `${kind} is free`);
});

test('lifting off, idling and drafting save fuel', () => {
  const c = CARS.oxcart;
  near(cruiseBurn(c, 47, 0), c.burn * 0.2, 1e-9, 'idle'); near(cruiseBurn(c, 0, 1), c.burn * 0.4, 1e-9, 'gas at a standstill'); near(cruiseBurn(c, 47.5, 1, true), c.burn * 0.65, 1e-9, 'slipstream');
  near(burnRate(c, { speed: 47.5, throttle: 1, drafting: true, boostKind: null, hold: 0 }), c.burn * 0.65, 1e-9, 'via CarState');
});

test('a full tank weighs 2 to 5 % of acceleration', () => {
  for (const id of CAR_IDS) { const m = massMul(CARS[id], CARS[id].tank); assert.ok(m > 1.02 && m < 1.05, `${id} ${m}`); }
  assert.equal(massMul(CARS.kingsnake, 0), 1); assert.equal(massMul(CARS.kingsnake, -5), 1);
});

test('pumping: rule, half-second latch, 20 L/s, never over the top', () => {
  assert.ok(canPump(true, 0, 0, 0)); assert.ok(canPump(true, 2.9, 1, 1), 'phones hold the brake under automatic gas');
  assert.ok(!canPump(true, 0, 1, 0), 'gas leaves at once'); assert.ok(!canPump(true, 3.2, 0, 1)); assert.ok(!canPump(false, 0, 0, 0));
  let fuel = 10, latched = 0, t = 0;
  while (fuel < 60) { fuel = pump(fuel, 60, latched, 1 / 120); latched += 1 / 120; t += 1 / 120; }
  near(t, pumpSeconds(50), 0.02, 'seconds for 50 L'); assert.equal(fuel, 60); assert.equal(pump(3, 60, 0, 0.1), 3, 'the hose is still being connected'); assert.equal(pumpSeconds(0), 0);
});

test('an empty tank gets one tow splash per lap after 8 s', () => {
  assert.ok(isLimping(0) && !isLimping(0.01)); assert.equal(towSplash(7.9, false), 0); assert.equal(towSplash(8, false), 6); assert.equal(towSplash(20, true), 0);
});

test('the lamp is honest: a lit tank still reaches the farthest pump, for every car', () => {
  for (const id of CAR_IDS) { const c = CARS[id]; assert.ok(isLow(c.tank * 0.19, c.tank) && !isLow(c.tank * 0.2, c.tank)); assert.ok(litresFor(c, 974) <= c.tank * FUEL.low, `${id}: needs ${litresFor(c, 974).toFixed(1)} of ${c.tank * FUEL.low}`); }
});

test('needs from distances', () => {
  const c = CARS.kingsnake;
  near(litresFor(c, 1000), 1000 / (49.2 * 0.88) * 0.42, 1e-6, '1 km'); assert.equal(litresFor(c, -4), 0);
  assert.equal(needNext(c, 900, 300), litresFor(c, 300), 'the flag comes first'); assert.equal(needNext(c, 300, 5000), litresFor(c, 300)); assert.ok(needFinish(c, 3 * 2915) > c.tank, 'three laps need a stop');
  assert.ok(needFinish(CARS.motherlode, 3 * 2915) < CARS.motherlode.tank, 'but not in the tanker');
  assert.ok(needFinish(c, 2000, 30) > needFinish(c, 2000, 45), 'a slower car burns for longer');
});

test('rocket start windows', () => {
  const kind = (t) => rocketStart(t, 60).kind;
  assert.equal(kind(-1), 'perfect'); assert.equal(kind(-1.15), 'perfect'); assert.equal(kind(-0.85), 'perfect'); assert.equal(kind(-1.4), 'good'); assert.equal(kind(-0.6), 'good');
  assert.equal(kind(-1.6), 'ok'); assert.equal(kind(-0.1), 'ok'); assert.equal(kind(-1.76), 'flooded'); assert.equal(kind(null), 'none'); assert.equal(kind(0.2), 'none');
  const f = rocketStart(-3, 60); near(f.litres, 2.4, 1e-9, 'flooding litres'); assert.equal(f.stall, 0.7); assert.equal(rocketStart(-1).boost, 1.4); assert.equal(rocketStart(-0.7).boost, 0.7);
});
