// How the cars feel, in numbers. `node tools/feel.mjs` prints the tables; the tests import the same measurements.
//   node tools/feel.mjs [carId]   one car on every surface instead of the overview
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { SURF, SURF_NAMES } from '../public/js/sim/surfaces.js';
import { DT } from '../public/js/config.js';
import { createKart, stepKart, collideWorld, placeKart, TUNE } from '../public/js/sim/kart.js';
import { createTestTerrain } from '../public/js/sim/terrain-test.js';

export const NO_INPUT = Object.freeze({ throttle: 0, brake: 0, steer: 0, boost: false, drift: false, item: 0, look: false, reset: false, pitch: 0 });
export const input = (o) => ({ ...NO_INPUT, ...o });
export const MODS = Object.freeze({ capMul: 1, accelMul: 1, gripMul: 1, boost: null, limp: false, massMul: 1 });
const FUEL_BOOST = { ...MODS, boost: 'fuel' };

/** A car on endless flat ground of one surface, rolling at `speed`. Water is `depth` metres deep. */
export function flatRun(carId, surf = SURF.tar, speed = 0, depth = 0.5) {
  const isWater = surf === SURF.water || surf === SURF.deep, height = isWater ? -3 - depth : 0;
  const terrain = createTestTerrain({ surface: surf, height }), kart = createKart(carId);
  placeKart(kart, 0, height, 0, 0, speed);
  return { kart, terrain };
}

/** Runs one car alone. `inp` and `mods` may be functions of (time, kart). `until(kart, t)` stops early. Returns the time used. */
export function run(kart, terrain, inp, seconds, { mods = MODS, dt = DT, until, each } = {}) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    stepKart(kart, typeof inp === 'function' ? inp(t, kart) : inp, terrain, dt, typeof mods === 'function' ? mods(t, kart) : mods);
    collideWorld(kart, terrain, dt);
    each?.(kart, t + dt);
    if (until?.(kart, t + dt)) return t + dt;
  }
  return seconds;
}

export function topSpeed(carId, surf, { boost = false, dt = DT, depth } = {}) {
  const { kart, terrain } = flatRun(carId, surf, 0, depth);
  run(kart, terrain, input({ throttle: 1 }), 25, { dt, mods: boost ? FUEL_BOOST : MODS });
  return kart.v;
}

export function timeTo(carId, share, surf = SURF.tar, { boost = false, dt = DT, massMul = 1 } = {}) {
  const goal = topSpeed(carId, surf, { boost }) * share, { kart, terrain } = flatRun(carId, surf);
  return run(kart, terrain, input({ throttle: 1 }), 40, { dt, mods: { ...(boost ? FUEL_BOOST : MODS), massMul }, until: (k) => k.v >= goal });
}

export function stopping(carId, surf = SURF.tar, from = CARS[carId].top, inp = input({ brake: 1 }), dt = DT) {
  const { kart, terrain } = flatRun(carId, surf, from);
  const seconds = run(kart, terrain, inp, 60, { dt, mods: { ...MODS, noReverse: true }, until: (k) => k.v <= 0.01 });
  return { seconds, metres: kart.z };
}

/** Steady corner: radius (m), speed and slip after 5 s at full lock. drift: undefined, or the stick while drifting (1 in, 0 neutral, -1 out). */
export function corner(carId, surf = SURF.tar, { drift, dt = DT } = {}) {
  const { kart, terrain } = flatRun(carId, surf, CARS[carId].top * 0.95);
  let maxSlip = 0;
  run(kart, terrain, (t) => input({ throttle: 1, drift: drift !== undefined, steer: drift === undefined || t < 0.6 ? 1 : drift }), 4, { dt, each: (k) => { maxSlip = Math.max(maxSlip, Math.abs(k.slip)); } });
  const h0 = Math.atan2(kart.vx, kart.vz); let turned = 0, last = h0, dist = 0;
  run(kart, terrain, input({ throttle: 1, drift: drift !== undefined, steer: drift ?? 1 }), 2, { dt, each: (k) => {
    const h = Math.atan2(k.vx, k.vz); turned += Math.atan2(Math.sin(last - h), Math.cos(last - h)); last = h; dist += k.speed * dt; } });
  return { radius: dist / Math.abs(turned), speed: kart.speed, slip: Math.abs(kart.slip), maxSlip };
}

/** Extra metres over 10 s from top speed, for a push of `seconds` of the given kind ('fuel' or a [mul, seconds] mini). */
export function boostGain(carId, surf, seconds, { mini, dt = DT } = {}) {
  const goal = topSpeed(carId, surf), dist = (boosted) => {
    const { kart, terrain } = flatRun(carId, surf, goal);
    if (boosted && mini) { kart.ph.turbo = seconds; kart.ph.turboMul = mini; kart.ph.turboKind = 'mini'; }
    run(kart, terrain, input({ throttle: 1 }), 10, { dt, mods: (t) => (boosted && !mini && t < seconds ? FUEL_BOOST : MODS) });
    return kart.z;
  };
  return dist(true) - dist(false);
}

/** Drives over one ramp on flat ground at `speed`. Returns lip speed, air time, distance, impact, and what the formula says. */
export function jump(carId, { angle = 15, length = 20, speed = 46, press, pitch = 0, dt = DT, boost = false } = {}) {
  const terrain = createTestTerrain({ ramps: [{ x: 0, z: 40, yaw: 0, width: 14, length, angle }] }), kart = createKart(carId), lip = 40 + length;
  placeKart(kart, 0, 0, 40 - speed * 0.5, 0, speed);
  const out = { events: [], trickAt: null };
  let off = null;
  const cruise = speed / CARS[carId].top;          // hold the approach speed on the ramp itself
  run(kart, terrain, () => input({ throttle: 1, pitch: off ? pitch : 0, drift: press ? press(kart, lip, off) : false }), 8, {
    dt, mods: () => ({ ...MODS, capMul: off ? 1 : cruise, boost: boost && kart.z > lip - 30 ? 'fuel' : null }),
    each: (k, t) => {
      if (!off && k.z > 45 && !k.ph.contact && !k.ph.hopping) off = { t, z: k.z, y: k.y, vy: k.vy, vz: k.vz };
      out.events.push(...k.ev); k.ev.length = 0;
    },
    until: (k) => off && k.ph.contact,
  });
  const e = out.events.find((x) => x.type === 'land' && !x.hop), G = TUNE.gravity;
  const T = (off.vy + Math.sqrt(off.vy ** 2 + 2 * G * off.y)) / G;
  return { ...out, lipSpeed: Math.hypot(off.vy, off.vz), height: off.y, air: e?.air ?? 0, impact: e?.impact ?? 0, distance: kart.z - off.z, formulaAir: T, formulaDistance: off.vz * T, kart, terrain };
}

const f = (x, n = 1) => x.toFixed(n);
const table = (head, rows) => {
  const all = [head, ...rows].map((r) => r.map(String)), w = head.map((_, i) => Math.max(...all.map((r) => r[i].length)));
  for (const [i, r] of all.entries()) { console.log(r.map((c, j) => (j ? c.padStart(w[j]) : c.padEnd(w[j]))).join('  ')); if (!i) console.log(w.map((n) => '-'.repeat(n)).join('  ')); }
  console.log();
};

function overview() {
  console.log('ON TAR\n');
  table(['car', 'top', 'boost top', '0-50% s', '0-95% s', 'boost 0-95% s', 'stop s', 'stop m', 'radius', 'drift in', 'neutral', 'out', 'drift deg', '1 s boost m', '3 s boost m'], CAR_IDS.map((id) => {
    const stop = stopping(id), c = corner(id), a = corner(id, SURF.tar, { drift: 1 }), n = corner(id, SURF.tar, { drift: 0 }), o = corner(id, SURF.tar, { drift: -1 });
    return [id, f(topSpeed(id, SURF.tar)), f(topSpeed(id, SURF.tar, { boost: true })), f(timeTo(id, 0.5), 2), f(timeTo(id, 0.95), 2), f(timeTo(id, 0.95, SURF.tar, { boost: true }), 2),
      f(stop.seconds, 2), f(stop.metres), f(c.radius), f(a.radius), f(n.radius), f(o.radius), f(n.slip * 180 / Math.PI, 0), f(boostGain(id, SURF.tar, 1)), f(boostGain(id, SURF.tar, 3))];
  }));
  console.log('TOP SPEED BY SURFACE, m/s (boosting)\n');
  table(['car', ...SURF_NAMES], CAR_IDS.map((id) => [id, ...SURF_NAMES.map((n) => { const s = SURF[n], o = n === 'deep' ? { depth: 1.2 } : {}; return `${f(topSpeed(id, s, o))} (${f(topSpeed(id, s, { boost: true, ...o }), 0)})`; })]));
  console.log('JUMPS: metres in the air (seconds), 15 degree ramp 20 m long\n');
  table(['car', '46 m/s', '60 m/s', '46 + air boost', 'formula 46', 'impact 46'], CAR_IDS.map((id) => {
    const a = jump(id), b = jump(id, { speed: 60 }), c = jump(id, { boost: true });
    return [id, `${f(a.distance)} (${f(a.air, 2)})`, `${f(b.distance)} (${f(b.air, 2)})`, `${f(c.distance)} (${f(c.air, 2)})`, f(a.formulaDistance), f(a.impact)];
  }));
}

function oneCar(id) {
  console.log(`${CARS[id].name.toUpperCase()} BY SURFACE\n`);
  table(['surface', 'top', 'boost top', '0-50% s', '0-95% s', 'coast s', 'stop s', 'stop m', 'radius', 'slip deg', 'drift in', 'neutral', 'out', 'drift deg'], SURF_NAMES.slice(0, 8).map((n) => {
    const s = SURF[n], stop = stopping(id, s, 48), coast = stopping(id, s, 48, NO_INPUT), c = corner(id, s), d = [1, 0, -1].map((k) => corner(id, s, { drift: k }));
    return [n, f(topSpeed(id, s)), f(topSpeed(id, s, { boost: true })), f(timeTo(id, 0.5, s), 2), f(timeTo(id, 0.95, s), 2), f(coast.seconds), f(stop.seconds, 2), f(stop.metres),
      f(c.radius), f(c.maxSlip * 180 / Math.PI), ...d.map((x) => f(x.radius)), f(d[1].slip * 180 / Math.PI, 0)];
  }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const id = process.argv[2];
  if (id && !CARS[id]) { console.error(`unknown car "${id}". Cars: ${CAR_IDS.join(', ')}`); process.exit(1); }
  if (id) oneCar(id); else overview();
}
