import test from 'node:test';
import assert from 'node:assert/strict';
import { KEY_LABELS, isPlayStation, labelsFor, playstation } from '../public/js/input/mapping.js';
import { PROMPTS, createCoach, setTips, tips } from '../public/js/ui/coach.js';
import { createTrack } from '../public/js/sim/track.js';

const track = createTrack(), DT = 1 / 60;
const makeCar = (over = {}) => ({ i: 0, human: 0, name: 'P1', x: 0, y: 0, z: 0, yaw: 0, s: 300, speed: 40, grounded: true, fuel: 60, tank: 60, needNext: 9, needFinish: 90, station: -1, pumping: false, item: null, respawn: 0, finished: false, drafting: false,
  nextPump: { station: 1, dist: 900 }, stats: { boostTime: 0, stops: 0 }, loc: { d: 0, hw: 8 }, ...over });
const makeRace = (car) => ({ time: 0, phase: 'racing', track, cars: [car], pickups: [] });
const view = (car, source = 'kb1') => ({ car, source });
/** Runs the coach for some seconds and returns the ids in the order they came up. */
function run(coach, v, race, seconds, o = {}, each = () => {}) {
  const seen = []; let last = null;
  for (let t = 0; t < seconds; t += DT) { race.time += DT; each(race.time); const tip = coach.step(v, race, DT, o); if (tip !== last && tip) seen.push(tip.id); last = tip; }
  return seen;
}
test.beforeEach(() => { setTips(true); });

test('steering first, then boost, each once per driver, also after a rematch', () => {
  const coach = createCoach(), car = makeCar(), race = makeRace(car);
  assert.deepEqual(run(coach, view(car), race, 20).slice(0, 3), ['drive', 'boost', 'gauge']);
  coach.reset(); race.time = 0; assert.deepEqual(run(coach, view(car), race, 20).filter((id) => ['drive', 'boost', 'gauge'].includes(id)), []);
  coach.reset(); race.time = 0; car.name = 'Sam'; assert.equal(run(coach, view(car), race, 3)[0], 'drive');         // somebody else took the seat
});
test('who already boosts is not told how, and doing it ends the prompt early', () => {
  const a = makeCar({ stats: { boostTime: 3, stops: 0 } }), ra = makeRace(a); assert.ok(!run(createCoach(), view(a), ra, 15).includes('boost'));
  const b = makeCar({ name: 'B' }), rb = makeRace(b), coach = createCoach(); run(coach, view(b), rb, 8.5); assert.equal(coach.step(view(b), rb, DT)?.id, 'boost');
  b.stats.boostTime = 2; run(coach, view(b), rb, 0.6); assert.notEqual(coach.step(view(b), rb, DT)?.id, 'boost');
});
test('the pump prompt interrupts, and the last chance to stop comes before it', () => {
  const car = makeCar(), race = makeRace(car), coach = createCoach(); run(coach, view(car), race, 1); assert.equal(coach.step(view(car), race, DT).id, 'drive');
  car.nextPump.dist = 300; run(coach, view(car), race, 0.3); assert.equal(coach.step(view(car), race, DT).id, 'pump');
  const low = makeCar({ name: 'Low', fuel: 12, nextPump: { station: 1, dist: 250 } }), r2 = makeRace(low); assert.equal(run(createCoach(), view(low), r2, 1)[0], 'stop');
});
test('in the lane a thirsty driver is told to hold the brake until the hose runs', () => {
  const car = makeCar({ station: 1, fuel: 20, speed: 12 }), race = makeRace(car), coach = createCoach(); assert.equal(run(coach, view(car), race, 1.5)[0], 'lane');
  car.pumping = true; run(coach, view(car), race, 1.5); assert.notEqual(coach.step(view(car), race, DT)?.id, 'lane');
});
test('something urgent on screen hides a prompt, and it returns when it was not read', () => {
  const car = makeCar(), race = makeRace(car), coach = createCoach(); run(coach, view(car), race, 1); assert.equal(coach.step(view(car), race, DT, { blocked: true }), null);
  assert.equal(run(coach, view(car), race, 1.5)[0], 'drive');
});
test('an item prompt lasts until the item is used', () => {
  const car = makeCar({ item: 'oil' }), race = makeRace(car), coach = createCoach(); run(coach, view(car), race, 0.4); assert.equal(coach.step(view(car), race, DT).id, 'oil');
  car.item = null; run(coach, view(car), race, 1.2); assert.notEqual(coach.step(view(car), race, DT)?.id, 'oil');
});
test('nobody is taught while tips are off, the AI drives, the clock has not started or the race is run', () => {
  const quiet = (over, time = 0, off = false) => { const car = makeCar(over), race = makeRace(car); race.time = time; if (off) setTips(false); return run(createCoach(), view(car), race, 1).length; };
  assert.equal(quiet({}, 0, true), 0); setTips(true); assert.equal(quiet({ autopilot: true }), 0); assert.equal(quiet({}, -3), 0); assert.equal(quiet({ finished: true }), 0);
});
test('switching tips on again teaches everybody again and tells the settings', () => {
  const car = makeCar(), race = makeRace(car), coach = createCoach(), told = []; run(coach, view(car), race, 6); tips.changed = (on) => told.push(on);
  setTips(false); setTips(true); tips.changed = null; assert.deepEqual(told, [false, true]); coach.reset(); race.time = 0; assert.equal(run(coach, view(car), race, 1)[0], 'drive');
});
test('every prompt names a real key on every kind of control and stays short', () => {
  for (const source of ['kb1', 'kb2', 'pad0', 'phone']) for (const auto of [false, true]) for (const def of PROMPTS) {
    const kind = source === 'phone' ? 'phone' : source.startsWith('pad') ? 'pad' : 'kb', [head, body] = def.text({ kind, auto, car: makeCar(), race: null });
    for (const line of [head, body ?? []]) { let n = 0; for (const p of line) { if (p.key) assert.ok(labelsFor(source)[p.key], `${def.id}: ${source} has no ${p.key}`); n += typeof p === 'string' ? p.length : p.key ? labelsFor(source)[p.key].length + 1 : 2; } assert.ok(n <= 60, `${def.id}: ${n} characters`); }
  }
});
test('PlayStation pads get their own words', () => {
  assert.ok(isPlayStation('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')); assert.ok(!isPlayStation('Xbox 360 Controller (XInput STANDARD GAMEPAD)'));
  playstation[1] = true; assert.equal(labelsFor('pad1').boost, 'CROSS'); assert.equal(labelsFor('pad0').boost, 'A'); playstation[1] = false; assert.deepEqual(Object.keys(KEY_LABELS.ps), Object.keys(KEY_LABELS.pad));
});
