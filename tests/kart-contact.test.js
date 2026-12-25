import test from 'node:test';
import assert from 'node:assert/strict';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { SURF } from '../public/js/sim/surfaces.js';
import { createRng } from '../public/js/sim/rng.js';
import { createKart, placeKart, stepKart, collideKarts, collideWorld, collideOne, kartOk } from '../public/js/sim/kart.js';
import { createTestTerrain } from '../public/js/sim/terrain-test.js';
import { input, run, MODS } from '../tools/feel.mjs';

const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(2)}, want ${want} +/- ${tol}`);
const DT = 1 / 120, DEG = Math.PI / 180;

function hitWall(id, degrees, speed = 48, seconds = 2) {
  const t = createTestTerrain({ walls: [[-900, 0, 900, 0]] }), kart = createKart(id), yaw = Math.PI / 2 + degrees * DEG;
  placeKart(kart, -Math.sin(yaw) * 20, 0, -Math.cos(yaw) * 20, yaw, speed);
  run(kart, t, input({ throttle: 1 }), 5, { until: (k) => k.ev.length > 0 });
  const hit = kart.ev[0]; let slowest = 99, back = 0;
  run(kart, t, input({ throttle: 1 }), seconds, { each: (k) => { slowest = Math.min(slowest, k.speed); back = Math.max(back, k.vz * Math.sign(k.z)); } });
  return { hit, slowest, after: kart.speed, back, kart };
}

test('a wall turns a car along itself: a glance is cheap, 45 degrees costs a third, head-on stops it', () => {
  for (const [angle, slow, after] of [[10, 46, 48.5], [20, 44, 48.5], [35, 39, 45.5], [45, 33, 42]]) {
    const r = hitWall('kingsnake', angle);
    assert.ok(r.slowest > slow - 2.5, `${angle} degrees: slowest ${r.slowest.toFixed(1)}`); near(r.after, after, 3, `${angle} degrees, after 2 s`);
    assert.equal(r.hit.with, 'wall'); near(r.hit.force, 48 * Math.sin(angle * DEG), 1.5, 'force is the closing speed');
  }
  near(hitWall('kingsnake', 90, 48, 1 / 60).kart.speed, 14, 1, 'head-on rebound');
  for (const id of CAR_IDS) assert.ok(hitWall(id, 12).slowest > 40, id);
});

test('grinding along a wall is a scrape, not a hail of hits', () => {
  const t = createTestTerrain({ walls: [[-900, 0, 900, 0]] }), kart = createKart('kingsnake'); let scrape = 0;
  placeKart(kart, 0, 0, -1.6, Math.PI / 2 - 0.02, 45);
  run(kart, t, input({ throttle: 1, steer: 0.15 }), 3, { each: (k) => { if (k.scrape > 20) scrape++; } });      // leaning on the wall
  assert.ok(scrape > 40, `${scrape} scraping ticks`); assert.ok(kart.ev.length < 6, `${kart.ev.length} events`); assert.ok(kart.speed > 38);
});

test('a car nose-first against a wall can steer away without reversing', () => {
  const t = createTestTerrain({ walls: [[-900, 0, 900, 0]] }), kart = createKart('motherlode');
  placeKart(kart, 0, 0, -3.4, 0);
  run(kart, t, input({ throttle: 1, steer: 1 }), 3);
  assert.ok(kart.speed > 10 && kart.z < 0, `speed ${kart.speed.toFixed(1)}`);
});

test('nothing passes a thin wall or a post at full speed, at 60 Hz either', () => {
  const rng = createRng(3); let through = 0;
  for (const dt of [DT, 1 / 60]) for (const id of CAR_IDS) for (let i = 0; i < 40; i++) {
    const thin = createTestTerrain(); thin.colliders.push({ type: 'seg', ax: -200, az: 0, bx: 200, bz: 0, r: 0.02, top: 9 });
    const kart = createKart(id), yaw = rng.range(-1.2, 1.2), d = 12 + rng() * 2;
    placeKart(kart, -Math.sin(yaw) * d, 0, -Math.cos(yaw) * d, yaw, 72);
    run(kart, thin, input({ throttle: 1, steer: rng.range(-1, 1) }), 1.2, { dt, mods: { ...MODS, capMul: 1.6 }, each: (k) => { if (k.z > 0) through++; } });
  }
  assert.equal(through, 0);
  const post = createTestTerrain({ props: [{ x: 0, z: 0, r: 2, bounce: 0.5 }] }), kart = createKart('wishbone');
  placeKart(kart, 0.2, 0, -20, 0, 70); run(kart, post, input({ throttle: 1 }), 0.6);
  assert.equal(kart.ev[0]?.with, 'prop');
});

test('clipping the end of a barrier or the edge of a ramp shoulders the car aside, never stops it dead', () => {
  for (const id of ['kingsnake', 'motherlode']) for (const off of [0.15, 0.5, 0.9]) {
    const rail = createTestTerrain({ walls: [[0, 0, 0, 80]] }), kart = createKart(id); let slowest = 99;
    placeKart(kart, off, 0, -25, 0, 47); run(kart, rail, input({ throttle: 1 }), 2, { each: (k) => { slowest = Math.min(slowest, k.speed); } });
    assert.ok(slowest > 40, `${id} ${off} m off the end: ${slowest.toFixed(1)}`); assert.ok(kart.x > 1 && kart.z > 60);
    const ramp = createTestTerrain({ ramps: [{ x: 0, z: 0, yaw: 0, width: 8, length: 16, angle: 13 }] }), k = createKart(id); slowest = 99;
    placeKart(k, 4 + off, 0, -25, 0, 47); run(k, ramp, input({ throttle: 1 }), 1.5, { each: (q) => { slowest = Math.min(slowest, q.speed); } });
    assert.ok(slowest > 38, `${id} ${off} m off the ramp edge: ${slowest.toFixed(1)}`);
  }
});

test('a thin post shoulders a car aside, a rock stops it', () => {
  const into = (r, off) => { const t = createTestTerrain({ props: [{ x: 0, z: 0, r }] }), kart = createKart('kingsnake'); let slowest = 99; placeKart(kart, off, 0, -30, 0, 48);
    run(kart, t, input({ throttle: 1 }), 2, { each: (k) => { slowest = Math.min(slowest, k.speed); } }); return { slowest, kart }; };
  for (const r of [0.3, 0.8, 1.5]) for (const off of [0, -0.4, 0.8]) { const q = into(r, off); assert.ok(q.slowest > 25 && q.slowest < 46, `r ${r}, ${off} m off: ${q.slowest.toFixed(1)}`); assert.ok(q.kart.z > 45 && Math.abs(q.kart.x) > r, 'past it'); assert.equal(q.kart.ev[0].with, 'prop'); }
  assert.ok(into(3, 0).slowest < 5);
});

test('leaning on a wall is slower than steering', () => {
  const t = createTestTerrain({ walls: [[-900, 0, 900, 0]] }), kart = createKart('kingsnake'); placeKart(kart, -400, 0, -1.4, Math.PI / 2, 48);
  run(kart, t, input({ throttle: 1, steer: 0.2 }), 4); assert.ok(kart.speed > 30 && kart.speed < 46, `${kart.speed}`);
});

test('one-sided faces and low walls: pass from inside or from above', () => {
  const t = createTestTerrain(); t.colliders.push({ type: 'seg', ax: -50, az: 0, bx: 50, bz: 0, r: 0.1, top: 2, nx: 0, nz: -1 });
  const go = (z, yaw, y) => { const k = createKart('kingsnake'); placeKart(k, 0, y, z, yaw, 30); k.ph.contact = y === 0; run(k, y ? { ...t, height: () => y } : t, input({ throttle: 1 }), 1.5); return k.z; };
  assert.ok(go(-20, 0, 0) < 0, 'blocked from the front'); assert.ok(go(20, Math.PI, 0) < -5, 'free from behind'); assert.ok(go(-20, 0, 3) > 5, 'free above');
});

test('a cliff in the terrain is a wall, not a lift', () => {
  const cliff = createTestTerrain({ height: (x) => (x > 20 ? 8 : 0) });
  for (const off of [0, 20, 45, 70, 80]) for (const id of ['kingsnake', 'motherlode']) {
    const kart = createKart(id); let top = 0; placeKart(kart, 0, 0, 0, (90 - off) * DEG, 48);
    run(kart, cliff, input({ throttle: 1 }), 4, { each: (k) => { top = Math.max(top, k.y); } });
    assert.ok(top < 0.4, `${id} at ${off}: lifted ${top.toFixed(2)} m`); assert.ok(kart.x < 20.5);
    if (off === 80) assert.ok(kart.speed > 40, `a glance keeps its speed: ${kart.speed.toFixed(1)}`);
  }
});

test('car hits respect mass and conserve momentum', () => {
  const crash = (ida, idb, va, vb, boosting) => { const a = createKart(ida), b = createKart(idb); placeKart(a, 0, 0, 0, 0, va); placeKart(b, 0, 0, a.ph.reach + b.ph.reach - 0.3, 0, vb); a.boosting = !!boosting;
    const p0 = a.mass * a.vz + b.mass * b.vz, force = collideKarts(a, b); return { a, b, force, p0, p1: a.mass * a.vz + b.mass * b.vz }; };
  const even = crash('kingsnake', 'kingsnake', 48, 30); near(even.force, 18, 0.01, 'closing speed'); near(even.p1 / even.p0, 1, 1e-9, 'momentum');
  const heavy = crash('motherlode', 'wishbone', 48, 30), light = crash('wishbone', 'motherlode', 48, 30);
  assert.ok(heavy.b.vz > 48 && heavy.a.vz > 43, 'the tanker barely notices'); assert.ok(light.a.vz < 32 && light.b.vz < 34.5, 'the trike bounces off');
  const ram = crash('kingsnake', 'kingsnake', 60, 45, true), plain = crash('kingsnake', 'kingsnake', 60, 45);
  near((ram.b.vz - 45) / (plain.b.vz - 45), 1.3, 0.01, 'boosting rammer'); near(ram.a.vz, plain.a.vz, 1e-9, 'rammer pays the same');
  assert.deepEqual(even.a.ev.map((e) => [e.type, e.with]), [['hit', 'car']]); assert.equal(even.b.ev.length, 1);
  const over = createKart('kingsnake'), under = createKart('kingsnake'); placeKart(over, 0, 3, 0, 0, 40); placeKart(under, 0, 0, 1, 0, 40); assert.equal(collideKarts(over, under), 0, 'flying over');
});

test('a shove on the tail makes a car fishtail and recover, without throwing it off its line', () => {
  const t = createTestTerrain(), a = createKart('kingsnake'), b = createKart('wishbone'); let most = 0;
  placeKart(a, 0, 0, 0, 0, 62); placeKart(b, 1.2, 0, 6, 0, 45); a.boosting = true;
  for (let i = 0; i < 240; i++) { stepKart(a, input({ throttle: 1 }), t, DT, { ...MODS, boost: 'fuel' }); stepKart(b, input({ throttle: 1 }), t, DT); collideKarts(a, b); most = Math.max(most, Math.abs(b.slip)); }
  assert.ok(most > 0.12 && most < 0.6, `swung ${most.toFixed(2)} rad`); assert.ok(Math.abs(b.slip) < 0.02, 'settled'); assert.ok(Math.abs(b.yaw) < 0.12, `heading ${b.yaw.toFixed(2)}`);
});

test('two cars side by side separate gently and no one is launched', () => {
  const t = createTestTerrain(), a = createKart('kingsnake'), b = createKart('oxcart'); placeKart(a, 0, 0, 0, 0, 40); placeKart(b, 1.9, 0, 0.5, 0, 40);
  for (let i = 0; i < 240; i++) { stepKart(a, input({ throttle: 1, steer: -0.3 }), t, DT); stepKart(b, input({ throttle: 1, steer: 0.3 }), t, DT); collideKarts(a, b); assert.equal(a.y, 0); }
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 1.9); assert.ok(a.speed > 35 && b.speed > 35);
});

test('a moving hazard pushes a parked car', () => {
  const kart = createKart('kingsnake'); placeKart(kart, 0, 0, 0, 0);
  const force = collideOne(kart, { type: 'circle', x: -2, z: 1, r: 1.2, top: 3, bounce: 0.3, vx: 12, vz: 0, what: 'hazard' });
  assert.ok(force > 8 && kart.vx > 10, `${force} ${kart.vx}`); assert.equal(kart.ev[0].with, 'hazard');
});

function soak(seed, minutes, check) {
  const rng = createRng(seed), box = 130;
  const surface = (x, z) => ((Math.floor((x + 200) / 28) + Math.floor((z + 200) / 28) * 3) % 9 + 9) % 9;
  const height = (x, z) => 2.2 * Math.sin(x / 26) * Math.cos(z / 31) + (Math.hypot(x - 70, z - 70) < 12 ? 7 : 0);       // waves and one sheer block
  const terrain = createTestTerrain({ surface, height, box, ramps: [{ x: -30, z: -40, yaw: 0.6, angle: 20, length: 18 }, { x: 40, z: -60, yaw: -2, angle: 14, length: 22 }],
    props: Array.from({ length: 14 }, () => ({ x: rng.range(-110, 110), z: rng.range(-110, 110), r: rng.range(0.5, 3) })), walls: [[-60, 20, 10, 60], [20, -20, 60, 0]] });
  const cars = Array.from({ length: 8 }, (_, i) => { const k = createKart(CAR_IDS[i % CAR_IDS.length]); placeKart(k, -100 + i * 6, height(-100 + i * 6, -90), -90, rng.range(-3, 3)); return k; });
  const inputs = cars.map(() => input({})), mods = cars.map(() => ({ ...MODS }));
  const ticks = Math.round(minutes * 60 / DT);
  for (let n = 0; n < ticks; n++) {
    for (let i = 0; i < 8; i++) {
      if (rng.chance(0.02)) Object.assign(inputs[i], { throttle: rng.chance(0.85) ? 1 : rng(), brake: rng.chance(0.12) ? rng() : 0, steer: rng.chance(0.3) ? 0 : rng.range(-1, 1), drift: rng.chance(0.4), pitch: rng.range(-1, 1) });
      if (rng.chance(0.01)) Object.assign(mods[i], { boost: rng.chance(0.4) ? rng.pick(['fuel', 'ether']) : null, limp: rng.chance(0.05), massMul: rng.range(1, 1.04), gripMul: rng.chance(0.05) ? 0.35 : 1, capMul: rng.range(0.96, 1.05) });
      stepKart(cars[i], inputs[i], terrain, DT, mods[i]);
    }
    for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) collideKarts(cars[a], cars[b]);
    for (let i = 0; i < 8; i++) { collideWorld(cars[i], terrain, DT); check?.(cars[i], terrain, n); cars[i].ev.length = 0; }
  }
  return cars;
}

test('8 cars, random input, 5 simulated minutes: no NaN, no escape, nobody under the ground', { timeout: 30000 }, () => {
  let worst = 0, deepest = 0, fastest = 0, moved = 0;
  const t0 = performance.now();
  soak(11, 5, (k, terrain) => {
    if (!kartOk(k)) throw new Error('bad number');
    worst = Math.max(worst, Math.abs(k.x), Math.abs(k.z)); fastest = Math.max(fastest, k.speed); moved += k.speed * DT;
    deepest = Math.max(deepest, terrain.height(k.x, k.z, k.y) - k.y);
  });
  const ms = (performance.now() - t0) / (5 * 60 * 120);
  console.log(`soak: ${ms.toFixed(3)} ms per tick for 8 cars, ${(moved / 1000).toFixed(0)} km driven, fastest ${fastest.toFixed(1)} m/s, deepest ${deepest.toFixed(2)} m`);
  assert.ok(worst < 130, `escaped to ${worst}`); assert.ok(fastest <= 75, `${fastest}`); assert.ok(moved > 20000, 'they really drove');
  assert.ok(ms < 0.5, `${ms} ms per tick`);
});

test('same seed, same race', () => {
  const pose = (cars) => JSON.stringify(cars.map((k) => [k.x, k.y, k.z, k.yaw, k.vx, k.vz, k.hold]));
  assert.equal(pose(soak(5, 0.5)), pose(soak(5, 0.5))); assert.notEqual(pose(soak(5, 0.2)), pose(soak(6, 0.2)));
});

test('the seeded generator is even, repeatable and forkable', () => {
  const a = createRng('grid'), b = createRng('grid'), list = Array.from({ length: 20000 }, () => a());
  assert.deepEqual(list.slice(0, 50), Array.from({ length: 50 }, () => b()));
  near(list.reduce((s, x) => s + x, 0) / list.length, 0.5, 0.01, 'mean'); assert.ok(Math.min(...list) >= 0 && Math.max(...list) < 1);
  const c = createRng(7), before = c.state; c.fork('ai'); assert.equal(c.state, before, 'a fork does not advance the parent'); assert.notEqual(c.fork('a')(), c.fork('b')());
  const normal = Array.from({ length: 20000 }, () => c.normal(-1, 0.18)); near(normal.reduce((s, x) => s + x, 0) / 20000, -1, 0.01, 'normal mean');
  assert.equal(new Set(createRng(1).shuffle([1, 2, 3, 4, 5])).size, 5);
});

test('unknown car ids fail loudly', () => { assert.throws(() => createKart('nope'), /unknown car/); assert.equal(Object.keys(CARS).length, CAR_IDS.length); assert.equal(createKart('oxcart').surf, SURF.tar); });
