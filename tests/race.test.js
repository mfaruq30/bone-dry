import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../public/js/sim/track.js';
import { createTerrain } from '../public/js/sim/terrain.js';
import zones from '../public/js/sim/zones/index.js';
import { stationColliders } from '../public/js/sim/stations.js';
import { createRace, RULES } from '../public/js/sim/race.js';
import { createHazards, hazardPose } from '../public/js/sim/hazards.js';
import { ITEMS } from '../public/js/sim/items.js';
import { createKart, placeKart } from '../public/js/sim/kart.js';
import { SURF } from '../public/js/sim/surfaces.js';

const track = createTrack(), terrain = createTerrain(track, zones);
for (const c of stationColliders(track, terrain)) terrain.addCollider(c);
const idle = { throttle: 0, brake: 0, steer: 0, boost: false, drift: false, item: 0, look: false, reset: false, pitch: 0 }, gas = { ...idle, throttle: 1 };
const human = (slot, carId = 'kingsnake') => ({ carId, human: slot, name: `P${slot + 1}`, color: '#fff' }), ai = (i, carId = 'oxcart') => ({ carId, human: -1, name: `ai${i}`, color: '#888' });
const start = (entrants, more = {}) => createRace({ track, terrain, entrants, laps: 3, seed: 5, ...more });

/** Runs for some seconds and returns the events. input(slot) or one input for everybody. */
function run(race, seconds, input = idle, each) {
  const out = [];
  for (let i = 0; i < Math.round(seconds * 120); i++) { race.tick([0, 1, 2, 3].map((s) => (typeof input === 'function' ? input(s, race) : input))); out.push(...race.drainEvents()); each?.(race); }
  return out;
}
/** Puts a car somewhere on the road, as if it had driven there. */
function put(race, car, s, lat = 0, speed = 0, turn = 0) {
  const p = track.at(s, lat); placeKart(car, p.x, terrain.height(p.x, p.z), p.z, p.yaw + turn, speed);
  car.loc = track.locate(p.x, p.z, null, {}); car.s = car.loc.s; car.lat = car.loc.lat; car.rule.stillX = car.x; car.rule.stillZ = car.z;
}
const begun = (entrants, more) => { const r = start(entrants, more); run(r, 4.05); return r; };
const of = (events, t, car) => events.filter((e) => e.t === t && (car === undefined || e.car === car));

test('the grid: AI in front, humans behind, all on the road, nobody moves before GO', () => {
  const race = start([human(0), ai(0), ai(1), human(1), ai(2), ai(3), ai(4), ai(5)]);
  assert.equal(race.time, -4); assert.equal(race.phase, 'countdown');
  assert.deepEqual(race.order.slice(6).map((i) => race.cars[i].human >= 0), [true, true]);
  const at = race.cars.map((c) => [c.x, c.z]);
  for (const c of race.cars) { assert.ok(Math.abs(c.lat) < c.loc.hw - 2, 'on the road'); assert.ok(c.progress < 0 && c.progress > -80); }
  const events = run(race, 3.9, gas);
  race.cars.forEach((c, i) => assert.ok(Math.hypot(c.x - at[i][0], c.z - at[i][1]) < 0.3, `${c.name} crept`));
  assert.deepEqual(of(events, 'count').map((e) => e.n), [3, 2, 1]);
  assert.deepEqual(of(run(race, 0.2, gas), 'count').map((e) => e.n), [0]); assert.equal(race.phase, 'racing');
});

test('rocket start: judged by the last press; automatic gas uses the boost button', () => {
  const kind = (input) => { const race = start([human(0)]), e = of(run(race, 4.1, input), 'rocket'); return [e[0]?.kind, race.cars[0]]; };
  assert.equal(kind((s, r) => (r.time > -1.05 ? gas : idle))[0], 'perfect');
  assert.equal(kind((s, r) => (r.time > -0.7 ? gas : idle))[0], 'good');
  const [flood, car] = kind((s, r) => (r.time > -2.5 ? gas : idle)); assert.equal(flood, 'flooded'); assert.ok(car.fuel < 58 && car.speed < 0.5, 'the engine is wet');
  assert.equal(kind(gas)[0], undefined, 'gas that was down all along is not a press');
  assert.equal(kind((s, r) => ({ ...gas, boost: r.time > -1.05 }))[0], 'perfect');
  assert.equal(kind((s, r) => ((r.time > -1.05 && r.time < -0.5) ? gas : idle))[0], undefined, 'let go before GO');
});

test('pumps: 20 L/s after the latch, with automatic gas and the brake held; the lane is limited', () => {
  const race = begun([human(0)]), c = race.cars[0], st = track.stations[1];
  put(race, c, st.s - 30, st.lane, 40); run(race, 1, gas); assert.equal(c.station, 1); assert.ok(c.speed < 20.5, `lane speed ${c.speed}`);
  put(race, c, st.s, st.lane, 0); c.fuel = 10;
  const phone = { ...gas, brake: 1 }; let events = run(race, 0.45, phone); assert.equal(c.pumping, false); assert.ok(c.fuel <= 10);
  events = run(race, 1.05, phone); assert.equal(of(events, 'pumpStart')[0].station, 1); assert.ok(c.pumping); assert.ok(Math.abs(c.fuel - 30) < 0.8, `fuel ${c.fuel}`);
  const end = of(run(race, 0.1, gas), 'pumpEnd')[0]; assert.ok(Math.abs(end.litres - (c.fuel - 10)) < 0.5); assert.equal(c.stats.stops, 1);
  put(race, c, st.s, st.lane, 0); events = run(race, 4, phone); assert.equal(c.fuel, c.tank); assert.equal(of(events, 'full').length, 1); assert.equal(of(events, 'pumpEnd').length, 1);
  put(race, c, st.s, 0, 0); c.fuel = 10; run(race, 1.5, phone); assert.ok(c.fuel < 10, 'no fuel on the road');
});

test('a dry tank limps at 45 %, cannot boost, and is towed once per lap', () => {
  const race = begun([human(0)]), c = race.cars[0]; put(race, c, 2860, 0, 0); c.fuel = 0.01;
  const events = run(race, 7.8, { ...gas, boost: true }); assert.equal(of(events, 'empty').length, 1); assert.ok(c.limping); assert.ok(c.speed < 49.2 * 0.5 && c.speed > 15, `limps at ${c.speed}`); assert.equal(c.boosting, false);
  assert.equal(of(run(race, 0.5, gas), 'tow').length, 1); assert.ok(c.fuel > 5 && c.fuel <= 6); assert.equal(c.limping, false);
  c.fuel = 0; const more = run(race, 9, gas); assert.equal(of(more, 'tow').length, 0, 'one tow per lap'); assert.ok(c.limping);
});

test('lost cars come back to the main road: deep water, far away, stuck, reset. Never ahead of where they were, never with more fuel', () => {
  const race = begun([human(0), ai(0)]), c = race.cars[0]; race.cars[1].finished = true; put(race, race.cars[1], 900);
  const pier = track.shortcuts.find((r) => r.id === 'pier');
  const lost = (move, seconds, input) => {
    put(race, c, 2050, 0, 30); c.fuel = 40; run(race, 0.5, gas); const before = c.progress, fuel = c.fuel; move(); const events = run(race, seconds, input);
    assert.equal(of(events, 'respawn', 0).length, 1); assert.ok(Math.abs(c.lat) < c.loc.hw && c.loc.route === track.main, `back on the road, lat ${c.lat}`); assert.ok(c.fuel <= fuel); assert.ok(c.respawn > 0 || c.immune > 0);
    return c.progress - before;
  };
  const drop = (x, z) => { placeKart(c, x, terrain.height(x, z, -1e6), z, c.yaw, 0); };
  const mid = track.at((pier.gap[0] + pier.gap[1]) / 2, 0, pier); assert.equal(terrain.surface(mid.x, mid.z), SURF.deep);
  assert.ok(lost(() => drop(mid.x, mid.z), 1.4, idle) < 25);
  const q = track.at(2050, 0); assert.ok(lost(() => drop(q.x - q.tz * 90, q.z + q.tx * 90), 2.2, idle) < 25);
  assert.ok(lost(() => {}, 0.7, { ...idle, reset: true }) < 15);
  const calm = run(race, 1, { ...idle, reset: false }); assert.equal(of(calm, 'respawn').length, 0);
});

test('driving backwards raises the wrong-way flag, turning round clears it', () => {
  const race = begun([human(0)]), c = race.cars[0]; put(race, c, 2880, 0, 20, Math.PI); run(race, 1.2, gas); assert.equal(c.wrongWay, true);
  put(race, c, 2800, 0, 20); run(race, 0.2, gas); assert.equal(c.wrongWay, false);
});

test('laps, best lap, finish and the end of the race', () => {
  const race = begun([human(0), human(1), ai(0)], { laps: 2 }), [a, b] = race.cars, L = track.L;
  put(race, a, 150, 0, 40); a.progress = L - 10; a.rule.far = a.progress; put(race, b, 1300, 12); race.time = 70;
  let events = run(race, 1, (s) => (s ? idle : gas)); const lap = of(events, 'lap', 0)[0]; assert.equal(lap.lap, 1); assert.ok(lap.time > 69.9 && lap.time < 70.4); assert.equal(of(events, 'finalLap', 0).length, 1); assert.equal(a.lap, 2);
  put(race, a, 150, 0, 40); a.progress = 2 * L - 10; a.rule.far = a.progress; race.time = 130;
  events = run(race, 1, (s) => (s ? idle : gas)); const f = of(events, 'finish', 0)[0]; assert.equal(f.pos, 1); assert.ok(a.finished && a.lapTimes.length === 2 && a.bestLap < 61); assert.equal(race.phase, 'racing');
  events = run(race, RULES.lastCall - 2, idle); assert.equal(race.phase, 'racing', 'the others get a minute');
  events = run(race, 3, idle); assert.equal(race.phase, 'over'); assert.equal(of(events, 'over').length, 1); assert.ok(b.dnf && b.finishTime > a.finishTime); assert.equal(race.cars[race.order[0]], a);
});

test('slipstream: 0.6 s behind another car, then cheaper fuel', () => {
  const race = begun([human(0), human(1)]), [a, b] = race.cars; put(race, a, 1290, 14, 45); put(race, b, 1280, 14, 45);
  run(race, 0.4, gas); assert.equal(b.drafting, false); run(race, 0.5, gas); assert.equal(b.drafting, true); assert.equal(a.drafting, false);
});

test('items: can, crate, oil, harpoon, ether', () => {
  const race = begun([human(0), human(1)]), [a, b] = race.cars;
  const can = race.pickups.find((p) => p.kind === 'jerrycan' && !p.route), crate = race.pickups.find((p) => p.kind === 'crate');
  put(race, b, 1500, 0); put(race, a, can.s, can.lat); a.fuel = 20; let events = run(race, 0.05);
  assert.equal(of(events, 'pickup')[0].kind, 'jerrycan'); assert.ok(Math.abs(a.fuel - 20 - a.tank * ITEMS.can.litres) < 0.1); assert.equal(can.live, false);
  assert.equal(a.item, 'oil', 'everybody starts with a can of oil'); a.item = null;
  put(race, a, crate.s, crate.lat); events = run(race, 0.05); assert.ok(a.item); assert.equal(of(events, 'itemGet')[0].item, a.item);
  run(race, ITEMS.can.back); assert.equal(can.live, true, 'cans come back');
  // The counter in the input fires the item once, however long the button is held.
  let n = 7; const press = (s) => (s === 0 ? { ...gas, item: n } : gas);
  run(race, 0.1, press); put(race, a, 1300, 14, 40); put(race, b, 1284, 14, 44); a.item = 'oil'; b.immune = 0; n++; events = run(race, 1.6, press);
  assert.equal(of(events, 'itemUse').length, 1); assert.equal(a.item, null); assert.equal(of(events, 'slicked')[0].car, 1); assert.ok(b.speed < 40);
  put(race, a, 1300, 14, 40); put(race, b, 1322, 14, 40); a.item = 'harpoon'; a.fuel = 10; b.fuel = 40; b.immune = 0; b.spin = 0; assert.equal(race.aimTarget(a), b); n++; events = run(race, 2.5, press);
  assert.equal(of(events, 'harpoonHit')[0].car, 1); assert.ok(a.stats.stolen > 4, `stole ${a.stats.stolen}`); assert.ok(b.hooked === 0 || race.harpoons.length === 0);
  put(race, a, 1300, 14, 40); a.item = 'ether'; a.fuel = 30; n++; events = run(race, 1, press); assert.equal(a.boostKind, 'ether'); assert.ok(a.speed > a.top * 1.05); assert.ok(a.fuel > 29.4, 'ether is free');
});

test('hazards: poses depend on the clock alone, and every type does what it says', () => {
  const flat = (hazards) => ({ hazards, ground: () => 0, height: () => 0 }), base = { x: 0, z: 0, r: 2 }, path = [[-10, 0], [10, 0]];
  const defs = [{ type: 'drop', ...base, height: 14, period: 9, phase: 0 }, { type: 'roll', path, r: 2, period: 12, phase: 0, travel: 4 }, { type: 'jet', ...base, yaw: 0, len: 8, r: 1.3, period: 4, phase: 0, active: 1.2 }, { type: 'devil', path, r: 5, period: 15 },
    { type: 'geyser', ...base, period: 3.5, phase: 0, active: 1 }, { type: 'sway', path, r: 1.5, period: 6, top: 3 }, { type: 'crusher', ...base, yaw: 0, len: 12, wid: 5, period: 5, phase: 0, shut: 1.6 }, { type: 'tumble', path, r: 0.9, period: 11, phase: 0, count: 3 }];
  const events = [], hz = createHazards(flat(defs), (t, f) => events.push({ t, ...f })), hits = [], a = {}, b = {};
  for (let i = 0; i < 12 * 120; i++) hz.update(i / 120);
  for (const kind of ['warn', 'fire']) for (const id of [0, 1, 2, 4, 6]) assert.ok(events.some((e) => e.kind === kind && e.id === id), `${defs[id].type} ${kind}`);
  for (const h of hz.list) { hazardPose(h, 3.3, a); hazardPose(h, 3.3 + 10 * h.period, b); for (const k of ['x', 'z', 'on', 'warn', 'lift']) assert.ok(Math.abs(a[k] - b[k]) < 1e-6, `${h.type}.${k}`); assert.ok(a.on >= 0 && a.on <= 1 && a.warn >= 0 && a.warn <= 1); }
  // One car, driven into each of them while it is live.
  const meet = (type, time, x, z, yaw = 0, speed = 30) => {
    const h = createHazards(flat([defs.find((d) => d.type === type)]), () => {}); h.update(time); const c = createKart('kingsnake'); placeKart(c, x, 0, z, yaw, speed); c.immune = 0; hits.length = 0;
    h.touch(c, 1 / 120, (car, force) => hits.push(force)); return c;
  };
  assert.ok(meet('drop', 1.5, 0, -1).spin > 0); assert.ok(meet('drop', 6.5, 0, -1).spin === 0, 'safe while it hangs');
  assert.ok(meet('roll', 2.2, -1, -1).spin > 0 && hits[0] > 20); let c = meet('jet', 0.5, 0, 4); assert.ok(Math.abs(Math.hypot(c.vx, c.vz) - 21) < 0.1); assert.equal(Math.hypot(meet('jet', 2.5, 0, 4).vx, meet('jet', 2.5, 0, 4).vz), 30);
  assert.ok(Math.abs(meet('devil', 7.5, 10, 0).vx) > 0.2); assert.ok(meet('geyser', 0.5, 0, 0).vy > 6); assert.ok(meet('sway', 0, -10, -2).vz < 28 && meet('sway', 0, -10, -2).vz > 15, 'a cage shoulders the car aside'); defs[5].r = 2.4; assert.ok(meet('sway', 0, -10, -2.5).vz < 5, 'a boat is solid'); assert.ok(meet('crusher', 1, 2.5, -4.3).vz < 5, 'shut'); c = meet('crusher', 1, 0, 0); assert.ok(c.vz > 15 && c.immune > 1, 'between the jaws: spat out forwards'); assert.equal(meet('crusher', 4, 0, -3).vz, 30, 'open');
});

test('the same seed and inputs give the same race', () => {
  const hash = () => { const race = start([human(0), ai(0, 'wishbone'), ai(1, 'blacklung'), human(1, 'thornback')], { seed: 9 }); run(race, 26, (s, r) => (s ? null : { ...gas, steer: Math.sin(r.time), boost: r.time % 3 > 2, item: Math.floor(r.time / 5) })); return race.cars.map((c) => [c.x, c.z, c.yaw, c.fuel, c.progress, c.item]).join(); };
  assert.equal(hash(), hash());
});
