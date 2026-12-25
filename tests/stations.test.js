import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack, LANE } from '../public/js/sim/track.js';
import { createTerrain } from '../public/js/sim/terrain.js';
import zones from '../public/js/sim/zones/index.js';
import { stationLayout, stationColliders, bayAt, BAYS, fuelBoards, chevrons, zoneSigns, gantryLayout } from '../public/js/sim/stations.js';

const track = createTrack(), terrain = createTerrain(track, zones);

test('nothing solid stands on the road, in the pump lane or in its exit', () => {
  const loc = {};
  for (const c of stationColliders(track)) for (const [x, z] of c.type === 'circle' ? [[c.x, c.z]] : [[c.ax, c.az], [c.bx, c.bz]]) {
    track.locate(x, z, null, loc); const past = Math.abs(loc.lat) - loc.hw - c.r;
    assert.ok(past > 1.5, `${c.kind} is ${past.toFixed(2)} m from the road edge`);
    if (c.kind !== 'gantry') assert.ok(-loc.lat - loc.hw - c.r > LANE.gap + LANE.width, `${c.kind} reaches into the pump lane`);
  }
});

test('colliders sit on the ground', () => {
  for (const st of track.stations) for (const p of stationLayout(track, st).pumps) assert.ok(Math.abs(terrain.ground(p.x, p.z) - p.y) < 0.15);
  for (const c of stationColliders(track)) if (c.type === 'circle') { const h = c.top - terrain.ground(c.x, c.z); assert.ok(h > 0.7 && h < 17, `${c.kind} is ${h.toFixed(1)} m high`); }
});

test('bayAt finds the nearest pump', () => {
  for (const st of track.stations) BAYS.forEach((a, i) => { assert.equal(bayAt(track, st, st.s + a), i); assert.equal(bayAt(track, st, st.s + a + 1.4), i); });
  assert.equal(bayAt(track, track.stations[0], track.wrap(track.stations[0].s - 60)), 0);
});

test('boards stand beside the road, not on it or on a shortcut', () => {
  const all = [...fuelBoards(track), ...chevrons(track), ...zoneSigns(track)];
  assert.equal(fuelBoards(track).length, 8); assert.equal(zoneSigns(track).length, 8); assert.ok(chevrons(track).length > 30);
  for (const p of all) assert.ok(terrain.edge(p.x, p.z) > 0.5, `board at s ${p.s.toFixed(0)} is ${terrain.edge(p.x, p.z).toFixed(1)} m from the edge`);
  for (const b of fuelBoards(track)) assert.ok(b.lat < 0, 'fuel boards are on the left, like the lanes');
});

test('the gantry spans road and pump lane exit', () => {
  const g = gantryLayout(track); assert.ok(-g.left.lat > g.mid.hw + LANE.gap + LANE.width + 2); assert.ok(g.right.lat > g.mid.hw + 2);
});
