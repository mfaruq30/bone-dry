import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS } from '../public/js/sim/cars.js';
import { account, awards, compare, fuelAt, range, ribbon, verdict } from '../public/js/ui/story.js';

const car = (i, human, name, time, st = {}, over = {}) => ({ i, human, name, id: 'kingsnake', tank: 60, fuel: 10, finished: true, finishTime: time, ...over, stats: { boostTime: 20, pumpTime: 4, stops: 1, burned: 90, airTime: 3, stolen: 0, trace: [], ...st } });
const race = (...cars) => ({ cars, order: cars.map((c) => c.i).sort((a, b) => cars[a].finishTime - cars[b].finishTime) });

test('the loser is told why', () => {
  const r = race(car(0, 0, 'P1', 201.8, { boostTime: 61, pumpTime: 11, stops: 3 }), car(1, 1, 'P2', 200));
  assert.deepEqual(verdict(r), { head: 'P2 won by 1.8 s.', why: 'P1 boosted 41 s longer but lost 14 s more at the pumps.' });
});
test('an AI win still compares the two best humans', () => {
  const r = race(car(0, 0, 'Ann', 205), car(1, 1, 'Bo', 203.5, { boostTime: 30 }), car(2, -1, 'Rust', 199));
  assert.equal(verdict(r).head, 'Rust won. Bo beat Ann by 1.5 s.'); assert.match(verdict(r).why, /^Bo boosted 10 s longer/);
});
test('one human behind an AI, and a car that never finished', () => {
  assert.equal(verdict(race(car(0, 0, 'P1', 204.2), car(1, -1, 'Rust', 200))).head, 'Rust won. P1 came in 4.2 s later.');
  assert.equal(compare(car(0, 0, 'P1', 1), car(1, 1, 'P2', 2, {}, { finished: false, dnf: true })), 'P2 never reached the line.');
});
test('every pair of stats gives a sentence without broken numbers', () => {
  for (const b of [0, 10, 20, 30, 60]) for (const p of [0, 2, 4, 6, 20]) for (const s of [0, 1, 3]) assert.doesNotMatch(compare(car(0, 0, 'A', 1), car(1, 1, 'B', 2, { boostTime: b, pumpTime: p, stops: s })), /NaN|undefined|-\d/);
});
test('boost seconds become time won, stops become time lost', () => { const a = account(car(0, 0, 'A', 1)); assert.ok(Math.abs(a.won - 6) < 1e-9); assert.ok(Math.abs(a.lost - 7.5) < 1e-9); });
test('each human gets one award and no award is given twice', () => {
  const r = race(car(0, 0, 'A', 1, { boostTime: 50 }), car(1, 1, 'B', 2, { burned: 40 }), car(2, 2, 'C', 3, { stolen: 12 }), car(3, 3, 'D', 4, { airTime: 9 }), car(4, -1, 'X', 5));
  const w = awards(r); assert.deepEqual([...w.entries()].sort((p, q) => p[0] - q[0]).map(([, v]) => v.id), ['furnace', 'camel', 'thief', 'albatross']);
});
test('ribbon marks stops and boosts; fuelAt reads the trace', () => {
  const c = car(0, 0, 'A', 1, { trace: [[0, 60, false], [100, 50, true], [200, 30, true], [300, 28, false], [300, 58, false], [400, 55, false]] }), r = ribbon(c, 400);
  assert.equal(r.stops.length, 1); assert.ok(Math.abs(r.stops[0].litres - 30) < 1e-6); assert.equal(r.hot.length, 1); assert.equal(r.hot[0].length, 3); assert.equal(ribbon(c, 400, () => false).stops.length, 0);
  c.stats.trace.push([420, 60, false]); assert.deepEqual(ribbon(c, 420).stops.map((x) => Math.round(x.litres)), [30]);          // a small jump more than the counted stops: a jerrycan
  assert.equal(fuelAt(c, 400, 0.5), 30); assert.equal(fuelAt({ stats: { trace: [] } }, 400, 0.5), null);
});
test('garage numbers: the rig goes furthest, the rat-rod boosts shortest', () => {
  const all = Object.values(CARS).map((c) => [c.id, range(c)]); const by = (k) => [...all].sort((a, b) => b[1][k] - a[1][k]).map((x) => x[0]);
  assert.equal(by('cruise')[0], 'motherlode'); assert.equal(by('seconds').at(-1), 'blacklung');
  for (const [, r] of all) assert.ok(r.cruise > 1.2 && r.cruise < 4 && r.boost < r.cruise);
});
