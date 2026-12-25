import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrack } from '../public/js/sim/track.js';
import { createTerrain } from '../public/js/sim/terrain.js';
import zones from '../public/js/sim/zones/index.js';
import { SURF } from '../public/js/sim/surfaces.js';

const track = createTrack(), T = createTerrain(track, zones);

test('the lap is a closed loop of about 2.9 km with no needle corners', () => {
  assert.ok(Math.abs(track.L - 2915) < 15, `length ${track.L}`);
  let min = 1e9; for (let i = 0; i < track.n; i++) min = Math.min(min, 1 / Math.abs(track.curv[i]));
  assert.ok(min > 27, `tightest radius ${min.toFixed(1)}`);
});
test('locate() finds the point that at() produced, all the way round', () => {
  let hint = null;
  for (let s = 0; s < track.L; s += 3) for (const lat of [-8, 0, 7]) {
    const p = track.at(s, lat), o = track.locate(p.x, p.z, hint); hint = { mi: o.mi };
    assert.ok(Math.abs(track.delta(o.s, s)) < 1.5, `s ${s} -> ${o.s}`); assert.ok(Math.abs(o.lat - lat) < 0.7);
  }
});
test('a point on a shortcut maps to lap distance that only moves forward', () => {
  for (const r of track.shortcuts) {
    let last = r.s0 - 1, hint = null;
    for (let a = 0; a < r.L; a += 4) { const p = track.at(a, 0, r), o = track.locate(p.x, p.z, hint); hint = { mi: o.mi }; const s = o.s < r.s0 - 200 ? o.s + track.L : o.s; assert.ok(s >= last - 3, `${r.id} at ${a}: ${s} after ${last}`); last = Math.max(last, s); }
    assert.ok(last > r.s1 - 12, `${r.id} ends at ${last}, wanted ${r.s1}`);
  }
});
test('the drivable road is smooth: no cliffs, no steps, crests a boosting car can follow', () => {
  const n = {}, p = {};
  for (let s = 0; s < track.L; s += 2) {
    track.at(s, 0, undefined, p); assert.ok(Math.abs(T.ground(p.x, p.z) - p.y) < 1.1, `height off by ${T.ground(p.x, p.z) - p.y} at s ${s}`);
    for (const f of [-0.95, 0, 0.95]) { const q = track.at(s, f * p.hw); T.normal(q.x, q.z, n); assert.ok(Math.hypot(n.x, n.z) / n.y < 0.42, `slope at s ${s}`); }
  }
});
test('nothing solid stands on the main road centre line', () => {
  for (let s = 0; s < track.L; s += 2) { const p = track.at(s), y = T.ground(p.x, p.z);
    for (const c of T.query(p.x, p.z)) { if (c.kind === 'ramp' || y > c.top) continue; const d = c.type === 'circle' ? Math.hypot(c.x - p.x, c.z - p.z) - c.r : segDist(c, p.x, p.z); assert.ok(d > 2, `${c.kind} is ${d.toFixed(1)} m from the centre at s ${s}`); } }
});
test('every gas station lane is flat, dry, free of props and on the left', () => {
  const n = {};
  for (const st of track.stations) for (let d = -34; d <= 34; d += 4) { const p = track.at(st.s + d, st.lane); T.normal(p.x, p.z, n); assert.ok(n.y > 0.985, `${st.name} slopes`); assert.ok(st.lane < 0); assert.notEqual(T.surface(p.x, p.z), SURF.water);
    for (const c of T.query(p.x, p.z)) if (c.type === 'circle') assert.ok(Math.hypot(c.x - p.x, c.z - p.z) - c.r > 1.2, `${c.kind} in the lane of ${st.name}`); }
});
test('the pier has two decks, a 14 m gap, and deep water below', () => {
  const pier = track.shortcuts.find((r) => r.id === 'pier'); assert.equal(T.decks.length, 2);
  const mid = track.at((pier.gap[0] + pier.gap[1]) / 2, 0, pier); assert.ok(Math.abs(pier.gap[1] - pier.gap[0] - 14) < 4.1); assert.equal(T.surface(mid.x, mid.z), SURF.deep);
  const on = track.at(pier.gap[0] - 14, 0, pier); assert.ok(T.height(on.x, on.z, on.y) > T.ground(on.x, on.z) + 1); assert.equal(T.height(on.x, on.z, -6), T.ground(on.x, on.z));
});
function segDist(c, x, z) { const ex = c.bx - c.ax, ez = c.bz - c.az, t = Math.max(0, Math.min(1, ((x - c.ax) * ex + (z - c.az) * ez) / (ex * ex + ez * ez))); return Math.hypot(x - c.ax - ex * t, z - c.az - ez * t) - (c.r || 0); }
