import test from 'node:test';
import assert from 'node:assert/strict';
import { createRace, RULES } from '../public/js/sim/race.js';
import { placeKart } from '../public/js/sim/kart.js';
import { world } from '../tools/race-sim.mjs';
import { humanRace } from '../tools/human-sim.mjs';
import { createLine } from '../public/js/sim/line.js';

const w = world(), { track, terrain } = w;
const idle = { throttle: 0, brake: 0, steer: 0, boost: false, drift: false, item: 0, look: false, reset: false, pitch: 0 }, gas = { ...idle, throttle: 1 };
const tick = (race, seconds, input, each) => { const out = []; for (let i = 0; i < seconds * 120; i++) { race.tick([typeof input === 'function' ? input(race) : input]); out.push(...race.drainEvents()); each?.(race.cars[0]); } return out; };
function at(difficulty, s, lat, speed, turn = 0) {
  const race = createRace({ track, terrain, entrants: [{ carId: 'kingsnake', human: 0, name: 'P1', color: '#fff' }], laps: 3, seed: 4, difficulty }), c = race.cars[0]; tick(race, 4.05, idle);
  const p = track.at(s, lat); placeKart(c, p.x, terrain.height(p.x, p.z), p.z, p.yaw + turn, speed); c.loc = track.locate(p.x, p.z, null, {}); c.s = c.loc.s; c.lat = c.loc.lat; c.rule.stillX = c.x; c.rule.stillZ = c.z; return { race, c };
}

test('the road help holds a car that is steered off the road: a lot on easy, less on normal, never on hard', () => {
  const widest = (d) => { const { race, c } = at(d, 230, -4, 46); let most = 0; tick(race, 1.3, { ...gas, steer: -0.45 }, (k) => { most = Math.max(most, Math.abs(k.lat)); }); return most; };
  const easy = widest('easy'), normal = widest('normal'), hard = widest('hard');
  assert.ok(easy < normal && normal < hard, `${easy} ${normal} ${hard}`); assert.ok(easy < track.at(270).hw, `${easy}`);
});

test('hugging the left edge at a station is enough: the car is drawn into the lane, stops with the gas off and fills up, on hard too', () => {
  for (const st of track.stations) {
    const { race, c } = at('hard', st.s - 70, -(track.at(st.s - 70).hw - 2), 40); c.fuel = 12; let inside = false;
    tick(race, 6, () => (c.station >= 0 ? idle : { ...gas, throttle: 0.6, steer: -0.25 }), () => { inside ||= c.pumping; });
    assert.ok(inside && c.fuel > 30, `${st.name}: fuel ${c.fuel.toFixed(0)}, s ${c.s.toFixed(0)} lat ${c.lat.toFixed(1)}`);
    tick(race, 4, gas); assert.ok(c.station < 0 && c.speed > 25, `${st.name}: drove off at ${c.speed.toFixed(0)}`);
  }
});

test('driving past a station on the road is not disturbed', () => {
  const { race, c } = at('hard', track.stations[0].s - 90, 0, 45); tick(race, 3, gas, (k) => assert.equal(k.station, -1)); assert.ok(c.speed > 40);
});

test('a car that gets no further is put back, one that waits at a pump is not', () => {
  const { race, c } = at('hard', 700, 0, 0, Math.PI / 2), events = []; const spot = [c.x, c.z];
  for (let i = 0; i < (RULES.lostTime + 1) * 120; i++) { c.x = spot[0] + 2 * Math.sin(i / 40); c.z = spot[1]; race.tick([gas]); events.push(...race.drainEvents()); if (events.some((e) => e.t === 'respawn')) break; }
  assert.ok(events.some((e) => e.t === 'respawn'));
  const p = at('hard', track.stations[0].s, track.stations[0].lane, 0); assert.ok(!tick(p.race, 12, { ...gas, brake: 1 }).some((e) => e.t === 'respawn'));
});

test('side roads do not lift the main road: only ramps launch a car that is not boosting', () => {
  const h = (s, l) => { const p = track.at(s, l); return terrain.height(p.x, p.z, terrain.ground(p.x, p.z)); };
  for (let s = 0; s < track.L; s += 4) for (const f of [-0.5, 0, 0.5]) {
    const l = f * track.at(s).hw; if (terrain.ramps.some((r) => Math.abs(track.delta(r.s, s)) < 30 && Math.hypot(r.lipX - track.at(r.s, r.lat).x, r.lipZ - track.at(r.s, r.lat).z) < 2)) continue;
    const c = (2 * h(s, l) - h(s - 5, l) - h(s + 5, l)) / 25; assert.ok(c < 46 / 52 ** 2, `s ${s} lat ${l.toFixed(0)} launches at ${Math.sqrt(46 / c).toFixed(0)} m/s`);
  }
});

test('a headless casual player finishes a normal race without getting lost', () => {
  const r = humanRace(w, createLine(track, terrain), { level: 'casual', device: 'keys', difficulty: 'normal', seed: 2, carId: 'thornback' });
  assert.ok(r.finished && r.time < 235, `${r.time}`); assert.ok(r.longest < 5 && r.off < 25 && r.respawns <= 2, JSON.stringify({ stuck: r.longest, off: r.off, respawns: r.respawns }));
});
