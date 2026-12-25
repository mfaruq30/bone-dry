import test from 'node:test';
import assert from 'node:assert/strict';
import { createItems, ITEMS } from '../public/js/sim/items.js';
import { ram, RAM } from '../public/js/sim/combat.js';
import { createKart, placeKart, collideKarts } from '../public/js/sim/kart.js';
import { createRng } from '../public/js/sim/rng.js';

const flat = { pickups: [], height: () => 0, ground: () => 0 };
function car(i, id, z, v, extra = {}) { const c = createKart(id); placeKart(c, extra.x ?? 0, 0, z, 0, v); return Object.assign(c, { i, human: i === 0 ? 0 : -1, immune: 0, slickTime: 0, respawn: 0, finished: false, pumping: false, item: null, speed: v, v, grounded: true, progress: z }, extra); }
function meet(a, b) { const av = [a.vx, a.vz], bv = [b.vx, b.vz], out = []; const force = collideKarts(a, b); return { by: ram(a, b, av, bv, force, (t, f) => out.push({ t, ...f })), out, force }; }

test('running into the back of a rival costs the rival speed and grip, not the rammer', () => {
  const a = car(0, 'kingsnake', 0, 48), b = car(1, 'kingsnake', 3.2, 38), r = meet(a, b);
  assert.equal(r.by, a); assert.equal(r.out[0].t, 'rammed'); assert.equal(r.out[0].car, 1);
  assert.ok(b.slickTime >= RAM.slip); assert.ok(a.vz > b.vz, 'the rammer comes out faster'); assert.ok(b.immune > 1);
});
test('a boosting ram spins the rival; a brush at equal speed does nothing', () => {
  const a = car(0, 'kingsnake', 0, 64, { boosting: true }), b = car(1, 'kingsnake', 3.2, 46), hard = meet(a, b);
  assert.equal(hard.out[0].hard, true); assert.ok(b.spin > 0);
  const c = car(0, 'kingsnake', 0, 46), d = car(1, 'kingsnake', 3.2, 45); assert.equal(meet(c, d).by, null); assert.equal(d.slickTime, 0);
});
test('weight counts: the tanker hits harder than the trike', () => {
  const blow = (id) => { const a = car(0, id, 0, 47), b = car(1, 'kingsnake', 3.2, 39.6); return meet(a, b).out.length; };
  assert.equal(blow('motherlode'), 1); assert.equal(blow('wishbone'), 0);
});
test('nobody is rammed twice in a row, at a pump or after the flag', () => {
  for (const safe of [{ immune: 1 }, { pumping: true }, { finished: true }]) { const a = car(0, 'oxcart', 0, 60), b = car(1, 'kingsnake', 3.2, 30, safe); assert.equal(meet(a, b).by, null); }
});
test('oil thrown at a rival lands ahead of them and they slide; the thrower does not', () => {
  const out = [], items = createItems(flat, createRng(1), (t, f) => out.push({ t, ...f })), a = car(0, 'kingsnake', 0, 48, { item: 'oil' }), b = car(1, 'kingsnake', 30, 46), cars = [a, b];
  assert.ok(items.use(a, cars)); assert.equal(items.thrown.length, 1); assert.equal(a.item, null);
  for (let k = 0; k < 240; k++) { for (const c of cars) c.z += c.v / 120; items.tick(cars, 1 / 120); }
  assert.ok(out.some((e) => e.t === 'oilLand')); assert.deepEqual(out.filter((e) => e.t === 'slicked').map((e) => [e.car, e.by]), [[1, 0]]); assert.ok(b.slickTime > 0);
});
test('with nobody ahead, or looking back, oil drops as a wide slick behind', () => {
  for (const [z, behind] of [[-30, false], [30, true]]) {
    const items = createItems(flat, createRng(1), () => {}), a = car(0, 'kingsnake', 0, 48, { item: 'oil' }); items.use(a, [a, car(1, 'oxcart', z, 48)], behind);
    assert.equal(items.slicks.length, 3); assert.ok(items.slicks.every((s) => s.z < -4)); const xs = items.slicks.map((s) => s.x); assert.ok(Math.max(...xs) - Math.min(...xs) >= 2 * ITEMS.oil.side - 0.01);
  }
});
