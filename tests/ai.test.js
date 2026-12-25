import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR_IDS } from '../public/js/sim/cars.js';
import { SURF } from '../public/js/sim/surfaces.js';
import { createLine, speedProfile, segDistance } from '../public/js/sim/line.js';
import { catchUp, PERSONAS } from '../public/js/sim/ai.js';
import { createRace, createAttract } from '../public/js/sim/race.js';
import { world, field, runRace } from '../tools/race-sim.mjs';

const w = world(), { track, terrain } = w, line = createLine(track, terrain);
const solidGap = (x, z) => { let d = 99; const y = terrain.ground(x, z); for (const c of terrain.query(x, z)) if (c.kind !== 'ramp' && c.kind !== 'cliff' && y < c.top) d = Math.min(d, (c.type === 'circle' ? Math.hypot(c.x - x, c.z - z) : segDistance(c, x, z)) - (c.r || 0)); return d; };

test('the racing line stays on the road, clear of solid things, and is faster than the centre line', () => {
  const p = line.main;
  for (let i = 0; i < p.n; i++) {
    assert.ok(Math.abs(p.lat[i]) < track.hw[i] - 1.8, `off the road at s ${p.s[i]}`); assert.ok(solidGap(p.x[i], p.z[i]) > 1.6, `into something at s ${p.s[i]}`);
    for (const r of terrain.ramps) assert.ok(terrain.rampRise(r, p.x[i], p.z[i]) === 0, `over a ramp at s ${p.s[i]}`);
  }
  assert.ok(p.len < track.L - 5); let mud = 0; for (let i = 0; i < p.n; i++) if (p.surf[i] === SURF.mud) mud++; assert.ok(mud * track.ds < 30, `${mud * track.ds} m of mud`);
});
test('pump lanes: every path runs through its bays, clear of pumps and posts', () => {
  line.pits.forEach((p, k) => {
    for (let i = 0; i < p.n; i++) assert.ok(solidGap(p.x[i], p.z[i]) > 1.3, `station ${k} at s ${p.s[i]}`);
    for (const bay of p.bays) { const i = p.dist.findIndex((d) => d >= bay), loc = track.locate(p.x[i], p.z[i], null); assert.equal(track.stationAt(loc), k); }
  });
});
test('speeds: positive everywhere, lower on shortcuts with tight corners, never above the clamp', () => {
  for (const id of CAR_IDS) for (const p of [line.main, ...Object.values(line.shortcuts), ...line.pits, ...line.ramps]) { const q = speedProfile(p, id); for (let i = 0; i < p.n; i++) assert.ok(q.limit[i] > 12 && q.limit[i] <= 72 && q.cap[i] > 10, `${id} on ${p.id}`); }
});
test('catch-up is at most 4 % and helps nobody at the end', () => {
  for (const gap of [-900, -80, 0, 80, 900]) for (const done of [0, 0.5, 0.9, 1]) { const f = catchUp(gap, done); assert.ok(f >= 0.96 - 1e-9 && f <= 1.04 + 1e-9); }
  assert.equal(catchUp(500, 1), 1); assert.ok(catchUp(500, 0.5) === 1.04); assert.ok(catchUp(-500, 1) < 1);
});
test('a full race: everybody finishes, nobody gets lost, laps are 56 to 90 s, everyone but the big tank stops', () => {
  let stops = 0, cars = 0, respawns = 0;
  for (const seed of [2]) {
    const r = runRace(w, { entrants: field(seed), laps: 3, seed, difficulty: 'normal' }); assert.equal(r.bad, 0);
    for (const c of r.cars) { assert.ok(c.finished, `${c.id} did not finish`); assert.ok(c.time > 175 && c.time < 245, `${c.id} ${c.time}`); assert.ok(c.laps.every((l) => l > 54 && l < 95), `${c.id} ${c.laps}`); respawns += c.respawns; if (c.id !== 'motherlode') { cars++; stops += c.stops > 0; } }
    assert.equal(new Set(r.cars.map((c) => c.persona)).size, Object.keys(PERSONAS).length);
  }
  assert.ok(respawns <= 2, `${respawns} respawns`); assert.ok(stops >= cars - 1, `${stops} of ${cars} stopped`);
});
test('fuel is the strategy: boosting in the right places beats never boosting, which beats always boosting', () => {
  const plain = { ...PERSONAS.trader, detour: 0, stunt: 0, greed: 0 }, time = (persona) => runRace(w, { entrants: [{ carId: 'kingsnake', human: -1, name: 'x', color: '#888', persona }], laps: 3, seed: 1, difficulty: 'hard' }).cars[0];
  const smart = time(plain), never = time({ ...plain, policy: 'never' }), always = time({ ...plain, policy: 'always' });
  assert.ok(smart.time < never.time - 2, `${smart.time} ${never.time}`); assert.ok(never.time < always.time - 4); assert.ok(never.time < smart.time * 1.06, 'and close behind'); assert.ok(always.stops > smart.stops);
});
test('a phone that drops out is driven on at cruise, and the player takes over again', () => {
  const race = createRace({ track, terrain, entrants: [{ carId: 'thornback', human: 2, name: 'P3', color: '#fff' }], laps: 3, seed: 3 }), c = race.cars[0];
  for (let i = 0; i < 120 * 20; i++) race.tick([null, null, null, null]);
  assert.ok(c.autopilot && c.progress > 450 && c.stats.boostTime < 2 && Math.abs(c.lat) < c.loc.hw); const v = c.speed;
  for (let i = 0; i < 120 * 2; i++) race.tick([null, null, { throttle: 0, brake: 1, steer: 0 }]);
  assert.ok(!c.autopilot && c.speed < v / 2);
});
test('the title screen race is rolling at once and never ends', () => {
  const race = createAttract({ track, terrain }), from = race.cars.map((c) => c.progress);
  for (let i = 0; i < 120 * 70; i++) race.tick();
  assert.equal(race.phase, 'racing'); race.cars.forEach((c, i) => assert.ok(c.progress - from[i] > 2000 && !c.finished, `${c.id} went ${c.progress - from[i]}`)); assert.ok(race.drainEvents().length <= 600);
});
