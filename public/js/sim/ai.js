// AI drivers. They use the same controls, tank, burn and pumps as a human. What differs between them is judgement:
//   plan    how many stops to make and where a litre of boost is worth it (once every second or so)
//   choose  shortcuts, ramps, cans, crates, who to pass and on which side (ten times a second)
//   steer   pure pursuit along the chosen path, speed from the path's profile (every tick)
import { SURF } from './surfaces.js';
import { DT } from '../config.js';
import { clamp } from './noise.js';
import { FUEL, litresFor, boostBurn } from './fuel.js';
import { BAYS } from './stations.js';
import { nearest, speedProfile, boostMap, fullLock, hazardsOn } from './line.js';
import { hazardStrip } from './hazards.js';
import { ITEMS } from './items.js';

/**
 * Four ways to spend a tank.
 *   hot     how much a second gained by boosting feels worth, against a second lost at the pump
 *   margin  spare fuel they insist on; fill = share of the tank they wait for when they will stop again
 *   skill   share of the limit they use in corners; draft, aggro = how much they like tows and tight passes
 *   detour  chance to take a shortcut; stunt = chance to take a ramp; greed = interest in cans and crates
 */
export const PERSONAS = {
  camel:   { tag: 'never thirsty',   hot: 0.75, margin: 0.12, fill: 1.0,  skill: 0.990, draft: 0.9, aggro: 0.25, detour: 0.25, stunt: 0.2, greed: 0.9 },
  trader:  { tag: 'does the maths',  hot: 1.00, margin: 0.07, fill: 1.0,  skill: 0.985, draft: 0.6, aggro: 0.50, detour: 0.40, stunt: 0.4, greed: 0.7 },
  furnace: { tag: 'burns it all',    hot: 1.32, margin: 0.05, fill: 1.0,  skill: 0.980, draft: 0.2, aggro: 0.95, detour: 0.45, stunt: 0.8, greed: 0.5 },
  gambler: { tag: 'one more corner', hot: 1.12, margin: 0.02, fill: 0.75, skill: 0.985, draft: 0.5, aggro: 0.70, detour: 0.75, stunt: 0.6, greed: 0.6 },
};
const CAST = ['trader', 'furnace', 'camel', 'gambler'];

/** pace = share of top speed, skill = share of the corner limit, react = chance to see a hazard in time, start = spread of the rocket-start timing,
 * wait = how far they ease off when well ahead of the people. Beginners should still see a rival's dust. */
export const DIFFICULTY = {
  easy:   { pace: 0.905, skill: 0.87, react: 0.70, start: 0.38, items: 0.5, wait: 0.14 },
  normal: { pace: 0.965, skill: 0.95, react: 0.88, start: 0.24, items: 0.8, wait: 0.12 },
  hard:   { pace: 1.0,   skill: 1.0,  react: 0.97, start: 0.14, items: 1, wait: 0.08 },
};

/** Seconds a stop costs before any fuel flows. An empty lane costs 3.6 to 4.2 (tools/race-sim.mjs --pit); the rest is the traffic you rejoin. */
export const STOP_LOSS = 5.0;
const RESERVE = 0.012;                 // of the tank, always kept back
const THINK = 0.1, PLAN = 2, CALM = 2.6;

/** Gives every AI (and every human slot, for when a phone drops) a personality. Any two AI cars differ; both extremes are always there. */
export function assignPersonas(cars, entrants, rng) {
  const order = []; while (order.length < cars.length) order.push(...rng.shuffle([...CAST]));
  const ai = cars.filter((c) => c.human < 0);
  ai.forEach((c, k) => { c.persona = order[k]; });
  if (ai.length === 2 || ai.length === 3) { ai[0].persona = 'camel'; ai[1].persona = 'furnace'; }
  cars.forEach((c, i) => { if (entrants[i].persona) c.persona = entrants[i].persona; });
}

/**
 * Catch-up for AI cars only, by distance to a target point near the middle human: at most 4 % faster when behind, `wait` slower when
 * ahead. Help fades out over the last fifth of the race; easing off does not.
 */
export function catchUp(gap, done, wait = 0.04, most = 0.04) {
  const taper = done < 0.8 ? 1 : Math.max(0, (1 - done) / 0.2), x = clamp(gap / 150, -1, 1);
  return 1 + x * (x > 0 ? most * taper : wait);
}

const point = { x: 0, z: 0 }, strip = {}, spot = {}, strips = [];       // scratch
const profiles = new WeakMap();        // line -> car id -> what this car can do on every path
function knowledge(line, carId) {
  let m = profiles.get(line); if (!m) profiles.set(line, m = {});
  if (!m[carId]) {
    const main = speedProfile(line.main, carId), side = {};
    for (const p of [...Object.values(line.shortcuts), ...line.pits, ...line.ramps]) side[p.id] = speedProfile(p, carId);
    const map = boostMap(line.main, main, carId);
    m[carId] = { main, side, map, average: line.main.len / map.time };
  }
  return m[carId];
}

export function createDriver(car, { race, line, items, hazards, rng, difficulty, help }) {
  const { track, terrain } = race, L = track.L, spec = car.spec, diff = DIFFICULTY[difficulty], know = knowledge(line, car.id), map = know.map;
  const me = { ...PERSONAS[car.persona || 'trader'], ...(typeof car.persona === 'object' ? car.persona : {}) };
  const seed = rng() * 6.283, chance = (p) => rng() < p;
  const shortcuts = Object.values(line.shortcuts);

  const d = {
    path: line.main, prof: know.main, i: 0, off: 0, wantOff: 0, miss: 0, bend: 0,     // where on which path, metres right of it; heading error, wanted curvature
    thinkIn: rng() * THINK, planIn: 0, lambda: 0.1, stops: 0,                         // seconds a litre must save before it is burnt
    pit: -1, bay: -1, toBay: 0, fill: 0, decided: -1, stopped: false, leaving: false, asked: false,
    fork: '', forkYes: false, rampId: -1, toLip: 0, seen: {}, side: 0, sideFor: 0, limit: 99, push: 1, crowded: false, left: 99, right: 99,     // free metres beside the car
    boostOn: false, driftOn: false, driftFor: 0, driftDir: 1, driftAge: 0, itemWait: 16 + rng() * 22, useNow: false, hookedFor: 0,
    slowFor: 0, backFor: 0, backSteer: 1, askReset: 0, fails: 0, revAt: -1, busy: false,
  };
  const driver = { pace: 1, state: d, drive, start, idle };
  return driver;

  /** Called when the car is put on the road: at the start and after a respawn. */
  function start() {
    toMain(); d.wantOff = d.off; d.bay = car.bay = -1; d.fork = ''; d.stopped = d.leaving = d.asked = d.driftOn = false;
    d.slowFor = d.backFor = d.askReset = d.thinkIn = d.planIn = 0; d.pit = d.decided = -1; d.revAt = clamp(rng.normal(-1, diff.start), -2.4, -0.05);
  }
  /** A human drives this car. If the phone drops out, the next drive() starts afresh from wherever the car is. */
  function idle() { driver.pace = 1; d.busy = false; }

  function toMain() {
    d.path = line.main; d.prof = know.main; d.i = nearest(line.main, car.x, car.z, Math.round(car.s / track.ds) % track.n, 12, 12);
    d.off = keepIn(car.lat - line.main.lat[d.i]);
  }
  function take(path, i) { d.path = path; d.prof = know.side[path.id]; d.i = i; }
  function room(i, right) { return right ? Math.max(0, d.path.hi[i]) : Math.min(0, d.path.lo[i]); }
  function keepIn(off) { return clamp(off, room(d.i, 0), room(d.i, 1)); }
  // The path point `metres` further on.
  function further(metres) { const p = d.path, i = d.i + Math.round(metres * p.n / p.len); return p.closed ? i % p.n : Math.min(p.n - 1, i); }

  // ---- every tick ----

  function drive(q) {
    q.throttle = 0; q.brake = 0; q.steer = 0; q.boost = false; q.drift = false; q.item = 0; q.reset = false; q.pitch = 0; q.look = false;
    if (!d.busy) { d.busy = true; start(); }
    if (race.time < 0) { q.throttle = race.time >= d.revAt ? 1 : 0; return; }
    if (car.respawn > 0) return;
    follow();
    if ((d.thinkIn -= DT) <= 0) { d.thinkIn += THINK; think(); }
    d.off += clamp(d.wantOff - d.off, -1, 1) * Math.min(Math.abs(d.wantOff - d.off), (2.5 + 0.11 * car.speed) * DT);
    if (d.left < 9 || d.right < 9) { const at = car.lat - d.path.lat[d.i]; d.off = d.left + d.right < 0 ? at : clamp(d.off, at - d.left, at + d.right); }      // never steer into the car alongside
    if (d.askReset > 0) { d.askReset -= DT; q.reset = true; return; }
    if (d.backFor > 0) { d.backFor -= DT; q.brake = 1; q.steer = d.backSteer; return; }
    if (car.pumping || d.stopped) return atThePump(q);
    steer(q); pedals(q); drift(q); boost(q);
    if (d.useNow) { d.useNow = false; q.item = 1; }
    unstick(q);
  }

  function follow() {
    const p = d.path; d.i = nearest(p, car.x, car.z, d.i);
    if (!p.closed && d.i >= p.n - 3) { toMain(); d.pit = d.bay = -1; }
  }

  // The spot `ahead` metres down the path, moved `off` metres to the right.
  function lookTo(ahead, off, out = point) {
    const p = d.path, i = Math.min(further(ahead), p.closed ? p.n - 1 : p.n - 2), j = p.closed ? (i + 1) % p.n : i + 1;
    const tx = p.x[j] - p.x[i], tz = p.z[j] - p.z[i], l = Math.hypot(tx, tz) || 1, o = clamp(off, Math.min(0, p.lo[i]), Math.max(0, p.hi[i]));
    out.x = p.x[i] - tz / l * o; out.z = p.z[i] + tx / l * o; out.i = i; return out;
  }

  function steer(q) {
    const ahead = 4.5 + 0.3 * car.speed, t = lookTo(ahead, d.off), v = Math.max(3, car.speed);
    const heading = car.speed > 6 && car.v > 0 ? Math.atan2(car.vx, car.vz) : car.yaw;
    const want = Math.atan2(t.x - car.x, t.z - car.z), e = Math.atan2(Math.sin(want - heading), Math.cos(want - heading)), dist = Math.hypot(t.x - car.x, t.z - car.z) || 1;
    d.miss = e; d.bend = -2 * Math.sin(e) / dist;                               // wanted curvature, + = right
    q.steer = clamp(d.bend * v / fullLock(v), -1, 1);
    if (Math.abs(e) > 1.9) q.steer = -Math.sign(e);
  }

  function pedals(q) {
    const mood = 1 - 0.02 * Math.max(0, Math.sin(race.time * 0.063 + seed));   // everybody has a weak half minute now and then
    let v = Math.min(d.limit, d.prof.limit[further(car.speed * 0.07 + 2)] * me.skill * diff.skill * mood);
    if (car.finished) v = Math.min(v, 30); else if (car.autopilot) v = Math.min(v, car.top * 0.86);
    if (d.pit >= 0 && d.path.station === d.pit) v = Math.min(v, laneSpeed());
    if (Math.abs(d.miss) > 0.7) v = Math.min(v, 14);
    const over = car.v - v;
    q.throttle = over < 0 ? clamp(-over / 1.5, 0.35, 1) : 0; q.brake = over > 2.2 ? clamp(over / 7, 0.25, 1) : 0;
  }

  // ---- drifting: more for the show than for the clock, so only sometimes ----

  function drift(q) {
    const p = d.path; d.driftFor = Math.max(0, d.driftFor - DT);
    if (d.toLip > 0 && d.toLip < car.speed * 0.2 && car.grounded) { q.drift = true; return; }      // a tap on the lip is a trick
    const near = p.k[further(6)], mid = p.k[further(24)], far = p.k[further(46)], dir = Math.sign(mid);
    if (!d.driftOn) {
      if (d.driftFor > 0 || !car.grounded || car.speed < 27 || d.pit >= 0 || car.spin > 0 || d.crowded || car.drafting) return;
      const long = Math.abs(near) > 0.0085 && Math.abs(mid) > 0.009 && Math.abs(far) > 0.0085 && near * mid > 0 && far * mid > 0 && Math.max(Math.abs(mid), Math.abs(far)) < 0.021
        && [4, 20, 36, 52].every((m) => p.edge[further(m)] < SURF.loose && p.rise[further(m)] < 0.008);
      if (!long || Math.abs(d.miss) > 0.2 || d.off * dir > 1.5 + Math.abs(room(d.i, dir > 0 ? 1 : 0))) return;
      d.driftFor = 0.5; d.driftDir = dir; d.driftOn = chance(0.25 + 0.35 * me.aggro); d.driftAge = 0;
      if (!d.driftOn) { d.driftFor = 2.5; return; }
    }
    // Held: the stick sets the radius. steer 1 is the tightest arc, steer -1 the widest; both keep the slide alive.
    d.driftAge += DT; q.drift = true; q.boost = false;
    const s = d.driftDir, v = Math.max(15, car.speed), wish = d.bend * s * v, lock = fullLock(v) / fullLock(48);
    if (d.driftAge < 0.32) { q.steer = s * Math.max(0.5, Math.abs(q.steer)); return; }                             // the hop
    q.steer = s * clamp((wish / lock - 0.9) / 0.4, -1, 1);
    const wide = wish < 0.34 * lock, done = p.k[further(14)] * s < 0.006, paid = car.driftTier === 2 && Math.abs(far) < 0.009;
    if (!car.drift || wide || done || paid || Math.abs(d.miss) > 0.5) { d.driftOn = false; d.driftFor = 0.9; q.drift = false; }
  }

  // ---- fuel ----

  function boost(q) {
    d.boostOn = false;
    if (car.finished || car.autopilot || car.limping || car.station >= 0 || d.driftOn || d.backFor > 0 || q.throttle < 0.9 || race.time < 0.2) return;
    if (d.pit >= 0 && d.toBay < 190) return;
    if (!car.grounded && car.airTime > 0.2) return;
    // A policy for balance runs: 'always' holds the button whenever the car can use it, 'never' does not own one.
    if (me.policy === 'never') return;
    const free = d.prof.limit[further(8)] * diff.skill > car.speed + 2.5 && d.prof.limit[further(28)] * diff.skill > Math.min(car.speed + 2, spec.top * spec.boostMul * 0.9) && d.limit > car.speed + 4 && Math.abs(d.miss) < 0.3;
    if (me.policy === 'always') { q.boost = car.fuel > 0.4 && Math.abs(d.miss) < 0.35 && d.limit > car.speed; return; }
    if (!free || !canSpend()) return;
    const value = map.value[Math.floor(car.s / map.size) % map.m] * d.push / Math.min(FUEL.rampMax, 1 + FUEL.rampRate * car.hold);
    // A little hysteresis: a tap is at least a third of a second long.
    d.boostOn = car.boostKind === 'fuel' ? value > d.lambda * 0.94 : value > d.lambda * 1.12;
    q.boost = d.boostOn;
  }

  function cruise(metres) { return litresFor(spec, metres, know.average * driver.pace); }
  function keep() { return spec.tank * RESERVE + 0.3; }
  // Never burn what it takes to reach the next pump.
  function canSpend() {
    const toFlag = race.laps * L - car.progress, dist = Math.min(toFlag, d.pit >= 0 ? d.toBay : car.nextPump.dist);
    return car.fuel > cruise(dist) * (1 + me.margin) + keep();
  }

  // What the boost rule spends and saves over a stretch, for a given price per litre.
  function spend(lambda, from, metres) {
    let hold = 0, litres = 0, saved = 0; const blocks = Math.min(420, Math.floor(metres / map.size)), b0 = Math.floor(track.wrap(from) / map.size), v = spec.top * 1.08;
    for (let k = 0; k < blocks; k++) {
      const b = (b0 + k) % map.m, dt = map.size / v; let left = dt;
      while (left > 1e-6) {
        const t = Math.min(left, 0.25), value = map.value[b] / Math.min(FUEL.rampMax, 1 + FUEL.rampRate * hold);
        if (value > lambda) { const l = boostBurn(spec, hold) * t; litres += l; saved += l * value; hold += t; } else hold = Math.max(0, hold - 2 * t);
        left -= t;
      }
    }
    return { litres, saved };
  }
  function priceFor(budget, from, metres) {
    if (budget <= 0) return 9;
    let a = 0.01, b = 0.6; if (spend(a, from, metres).litres <= budget) return a;
    for (let r = 0; r < 9; r++) { const m = (a + b) / 2; if (spend(m, from, metres).litres > budget) a = m; else b = m; }
    return b;
  }

  // Picks the number of stops that should finish soonest, and with it the price of a litre.
  function plan() {
    const left = race.laps * L - car.progress;
    if (!Number.isFinite(left)) { d.stops = 1; d.lambda = 0.1 / me.hot; return; }
    if (left <= 0) return;
    const need = cruise(left) * (1 + me.margin * 0.4) + keep(), usable = spec.tank * me.fill * 0.93;
    let best = -1e9;
    for (let n = 0; n <= 6; n++) {
      const budget = car.fuel + n * usable - need;
      if (budget < 0) continue;
      const price = priceFor(budget, car.s, left), s = spend(price, car.s, left), pumped = Math.max(0, need + s.litres - car.fuel);
      const score = s.saved * me.hot - (n * (STOP_LOSS + FUEL.latch) + pumped / FUEL.pumpRate);
      if (score > best) { best = score; d.stops = n; d.lambda = Math.max(price, n ? 1 / FUEL.pumpRate / me.hot : 0.02); }
    }
    if (best === -1e9) { d.stops = 1; d.lambda = 9; }
  }

  // Asked once per station, about 230 m before it.
  function stopHere(k) {
    const st = track.stations[k], toBay = track.wrap(st.s - car.s), toFlag = race.laps * L - car.progress, nextOne = track.stations[(k + 1) % track.stations.length];
    const here = car.fuel - cruise(toBay), after = track.wrap(nextOne.s - st.s), toEnd = toFlag - toBay;
    if (toEnd < 0) return false;
    if (car.fuel > spec.tank * 0.82) return false;
    const reach = Math.min(after + 20, toEnd), want = cruise(reach) * (1 + me.margin) + keep();
    if (here < want) return true;                                                // cannot make the next one
    if (me.policy === 'always') return here < want + reach / (spec.top * 1.15) * spec.boostBurn * 2.2 && here < cruise(toEnd) * 2.5;
    if (here > cruise(toEnd) * (1 + me.margin * 0.4) + spend(d.lambda, st.s, toEnd).litres * 0.9 + keep()) return false;   // enough for the flag
    if (d.stops === 0) return false;
    // Enough for the next one, but not for boosting on the way there. Stop now only if the way there is worth boosting.
    if (crowd(k) >= 3) return false;
    const plannedBoost = spend(d.lambda, st.s, reach).litres;
    return here < want + plannedBoost * 0.75;
  }
  function crowd(k) { return race.cars.reduce((a, c) => a + (c !== car && c.station === k ? 1 : 0), 0); }

  function fillTarget() {
    const toEnd = race.laps * L - car.progress; if (!Number.isFinite(toEnd)) return spec.tank * me.fill;
    const boostLitres = me.policy === 'never' ? 0 : me.policy === 'always' ? toEnd / (spec.top * 1.15) * spec.boostBurn * 2.3 : spend(d.lambda, car.s, toEnd).litres;
    const all = cruise(toEnd) * (1 + me.margin * 0.5) + boostLitres + keep() + 0.6;
    return all <= spec.tank ? all : Math.min(spec.tank, spec.tank * me.fill);
  }

  // ---- pumps ----

  function laneSpeed() {
    const p = d.path, at = p.dist[d.i], entry = p.dist[Math.round(114 / track.ds)], end = d.bay >= 0 ? p.bays[d.bay] : p.bays[0];
    d.toBay = end - at;
    if (d.leaving) return 40;
    const slow = at < entry ? Math.sqrt(19.5 ** 2 + 2 * 20 * (entry - at)) : 19.5;
    const stop = d.toBay > 0.4 ? Math.sqrt(2 * 15 * Math.max(0, d.toBay - 0.4)) + 0.6 : 0;
    if (d.toBay < 1.6 && car.speed < FUEL.pumpSpeed + 1.5 && !d.leaving) d.stopped = true;
    return Math.min(slow, stop);
  }

  function atThePump(q) {
    if (car.station < 0) { d.stopped = false; d.leaving = true; return; }
    if (!d.asked) { d.asked = true; d.fill = fillTarget(); }
    q.brake = 1; q.throttle = 0;
    if (car.fuel >= Math.min(d.fill, spec.tank - 0.05)) { d.stopped = false; d.leaving = true; q.brake = 0; q.throttle = 1; plan(); }
  }

  // Front bay first, so the ones behind can still get in. A bay is taken if somebody stands there or is heading for it.
  function chooseBay(k) {
    const st = track.stations[k];
    for (let b = BAYS.length - 1; b >= 0; b--) {
      const s = st.s + BAYS[b]; let free = true;
      for (const c of race.cars) if (c !== car && (Math.abs(c.lat - st.lane) < 4 && Math.abs(track.delta(s, c.s)) < 5.5 && c.speed < 6 || c.bay === k * 10 + b)) { free = false; break; }
      if (free) { d.bay = b; car.bay = k * 10 + b; return; }
    }
    d.bay = 0; car.bay = -1;
  }

  // ---- ten times a second ----

  function think() {
    d.limit = 99; d.push = 1; d.crowded = false;
    if ((d.planIn -= THINK) <= 0) { d.planIn = PLAN + rng() * 0.4; if (!car.finished) plan(); }
    pacing(); stationsAhead(); if (d.pit < 0) { car.bay = -1; forks(); }
    let goal = 0;
    if (d.path === line.main && d.pit < 0) ramps();
    d.toLip = d.path.ramp ? track.delta(car.s, d.path.ramp.s) : 0;
    if (!car.finished && d.pit < 0) goal = treasure(goal);
    if (d.pit < 0 || !d.leaving) goal = traffic(goal);
    goal = dodge(goal);
    if (race.time < CALM && !race.attract) goal = clamp(car.lat - d.path.lat[d.i], room(d.i, 0), room(d.i, 1));     // everybody keeps their grid lane off the line
    d.wantOff = keepIn(car.finished ? goal + 3 : goal);
    useItem(); unhook();
  }

  function pacing() {
    let p = diff.pace;
    const people = race.cars.filter((c) => c.human >= 0);
    if (help && people.length && car.human < 0 && !race.attract) {
      const sorted = people.map((c) => c.progress).sort((a, b) => a - b), middle = sorted[sorted.length >> 1], done = clamp(Math.max(...sorted) / (race.laps * L), 0, 1);
      const rank = d.rank ??= race.cars.filter((c) => c.human < 0).indexOf(car), way = clamp(done / 0.8, 0, 1);
      const [a, b] = OFFSETS[rank % OFFSETS.length], target = middle + a + (b - a) * way;
      p *= catchUp(target - car.progress, done, diff.wait);
    }
    driver.pace = car.finished ? 1 : p;
  }

  function stationsAhead() {
    if (car.finished) { if (d.pit >= 0 && d.path.station === undefined) d.pit = -1; return; }
    if (d.pit >= 0) { if (d.path.station !== d.pit) joinPit(); return; }
    const k = car.nextPump.station, dist = car.nextPump.dist;
    if (dist > 235) d.decided = -1;
    if (dist > 235 || dist < 62 || d.decided === k) return;
    d.decided = k;
    if (stopHere(k)) { d.pit = k; d.asked = d.leaving = d.stopped = false; d.toBay = dist; d.bay = -1; joinPit(); }
  }
  // Changes over to the lane's path as soon as the main line (or the end of a shortcut) reaches it.
  function joinPit() {
    const p = line.pits[d.pit], at = track.delta(p.s[0], car.s); d.toBay = track.delta(car.s, track.stations[d.pit].s);
    if (d.toBay < 55) { d.pit = -1; return; }                                       // came out of a shortcut too late for the lane
    if (at < 0 || car.loc.route !== track.main) return;
    take(p, nearest(p, car.x, car.z, clamp(Math.round(at / track.ds), 0, p.n - 1), 20, 20)); d.off = 0; chooseBay(d.pit);
  }

  function forks() {
    if (!d.path.closed || car.finished || car.autopilot) return;
    for (const p of shortcuts) {
      const to = track.delta(car.s, p.s[0]);
      if (d.fork !== p.id && to > 0 && to < 60) {
        d.fork = p.id;
        // A shortcut that ends beside a pump is no use to a driver who needs that pump.
        const s = car.nextPump, gap = track.wrap(p.route.s1 - car.s), blocked = s.dist < gap + 60 && car.fuel < cruise(s.dist + 800) + keep();
        const slow = p.id === 'pier' && car.speed < 30;
        d.forkYes = !blocked && !slow && chance(me.detour * (spec.mass > 2500 && p.id === 'ledge' ? 0.4 : 1) * (0.6 + 0.4 * diff.items));
      }
      if (d.fork === p.id && d.forkYes && to <= 0 && to > -30) { take(p, nearest(p, car.x, car.z, 0, 0, 30)); d.off = keepIn(d.off); d.forkYes = false; }
    }
  }

  // Ramps are never on the line. Now and then a driver goes for one anyway, on a path of its own.
  function ramps() {
    if (car.finished || car.autopilot) return;
    for (const p of line.ramps) {
      const to = track.delta(car.s, p.s[0]); if (to > 0 || to < -25 || d.rampId === p.ramp.id) continue;
      d.rampId = p.ramp.id; const pump = track.delta(car.s, track.stations[car.nextPump.station].s);
      if (!chance(me.stunt * 0.6) || car.speed < 34 || car.limping || (pump > 0 && pump < 380)) continue;
      take(p, nearest(p, car.x, car.z, 0, 0, 20)); d.wantOff = 0; return;
    }
    if (d.rampId >= 0 && line.ramps.every((p) => Math.abs(track.delta(car.s, p.s[0])) > 60)) d.rampId = -1;
  }

  function treasure(goal) {
    let best = null, score = 0;
    for (const p of items.pickups) {
      if (!p.live) continue;
      const to = track.delta(car.s, p.s); if (to < 12 || to > 75 || (p.route || 'main') !== (d.path.closed ? 'main' : d.path.id)) continue;
      const i = d.path.closed ? Math.round(p.s / track.ds) % track.n : -1; if (i < 0) continue;
      const off = p.lat - line.main.lat[i], cost = Math.abs(off - d.off);
      if (off < line.main.lo[i] - 1 || off > line.main.hi[i] + 1 || cost > to * 0.16) continue;
      const want = p.kind === 'crate' ? (car.item || d.itemWait < 0 ? 0 : 0.7 * diff.items) : clamp(1.1 - 1.4 * car.fuel / spec.tank, 0, 1);
      const value = want * me.greed * 5 - cost; if (value > score) { score = value; best = off; }
    }
    return best ?? goal;
  }

  // Cars around: pass on the side with more room, tuck in behind when that pays, leave space for whoever is beside.
  function traffic(goal) {
    let nearestDs = 99, block = null; d.sideFor = Math.max(0, d.sideFor - THINK); d.left = d.right = 99;
    for (const o of race.cars) {
      if (o === car || o.respawn > 0 || o.loc.route !== car.loc.route || Math.abs(o.y - car.y) > 4) continue;
      const ds = track.delta(car.s, o.s); if (ds < -9 || ds > 45) continue;
      const side = o.lat - car.lat, closing = car.v - o.v, touch = car.ph.reach + o.ph.reach, wide = car.ph.radius + o.ph.radius, gap = ds - touch, person = o.human >= 0 && !o.autopilot;
      // Somebody alongside, or about to be: keep to this side of them. People get more room, they swerve.
      if (Math.abs(ds) < touch + 1.5 + 0.35 * Math.abs(closing) && Math.abs(side) > 0.5 * wide) { const free = Math.abs(side) - wide - (person ? 1.4 : 0.7); if (side > 0) d.right = Math.min(d.right, free); else d.left = Math.min(d.left, free); if (free < 1) d.crowded = true; }
      if (ds <= 0 || Math.abs(side) > wide + 0.6) continue;
      // Not enough time to get round: match its speed instead of ramming it. Never arrive faster than the brakes can undo.
      if (closing > 0 && gap < closing * (0.25 + (wide + 0.4 - Math.abs(side)) / (3 + 0.1 * car.speed))) d.limit = Math.min(d.limit, Math.max(5, o.v + Math.max(-2, gap - 1) * 1.2));
      if (Math.abs(side) < wide + 0.2) d.limit = Math.min(d.limit, Math.max(5, o.v + Math.sqrt(24 * Math.max(0, gap - (person ? 2.5 : 1)))));
      if (ds < nearestDs && (closing > 0.5 || gap < 5)) { nearestDs = ds; block = o; }
    }
    if (Math.min(d.left, d.right) < 0) return d.off;
    if (!block) { if (d.sideFor <= 0) d.side = 0; return drafting(goal); }
    const closing = car.v - block.v, soon = nearestDs < 8 + Math.max(0, closing) * 1.5, need = car.ph.radius + block.ph.radius + 1.1;
    if (!soon) return me.draft > 0.3 && closing < 4 ? drafting(goal) : goal;
    const base = d.path.lat[d.i], lo = base + room(d.i, 0), hi = base + room(d.i, 1), left = block.lat - need, right = block.lat + need;
    if (!d.side || d.sideFor <= 0) {
      const a = left - lo, b = hi - right; d.side = a > 0 && b > 0 ? (Math.abs(left - car.lat) < Math.abs(right - car.lat) ? -1 : 1) : a > b ? -1 : 1; d.sideFor = 1.2;
    }
    const lat = d.side < 0 ? left : right; d.crowded = true; d.push = 1 + 0.25 * me.aggro;
    return keepIn(lat - base);
  }

  function drafting(goal) {
    if (me.draft < 0.3 || car.finished || !d.path.closed) return goal;
    for (const o of race.cars) {
      if (o === car || o.station >= 0 || o.loc.route !== track.main) continue;
      const ds = track.delta(car.s, o.s); if (ds < 5 || ds > 24 || Math.abs(o.v - car.v) > 5 || Math.abs(o.lat - car.lat) > 4 * me.draft + 1) continue;
      if (ds < 6.5) d.limit = Math.min(d.limit, o.v + 0.5);
      return keepIn(o.lat - line.main.lat[d.i]);
    }
    return goal;
  }

  // Hazards and oil: look at where each one will be when this car gets there, then take the lateral position that meets the least of it.
  function dodge(goal) {
    const p = d.path, v = Math.max(8, car.speed); let n = 0;
    const add = (to, shut, sure) => { const q = strips[n] || (strips[n] = {}); q.a = strip.a; q.b = strip.b; q.lo = p.lo[spot.i]; q.hi = p.hi[spot.i]; q.to = to; q.shut = shut; q.cost = (sure ? 30 : 3) / (1 + to / 45); n++; };
    for (const w of hazardsOn(p, terrain.hazards)) {
      const h = hazards.list[w.h], to = (p.closed && w.i < d.i ? p.dist[w.i] + p.len : p.dist[w.i]) - p.dist[d.i], k = w.h;
      if (to < 1 || to > 25 + 1.9 * car.speed) { if (to > 140 || to < 0) d.seen[k] = undefined; continue; }
      d.seen[k] ??= chance(diff.react) ? 1 : 0; if (!d.seen[k]) continue;
      aimAt(to); const due = hazardStrip(h, race.time + to / v, lateralHere, strip);
      if (due || strip.b - strip.a < 9) add(to, h.type === 'crusher', due);
    }
    for (const q of items.slicks) {
      const to = track.delta(car.s, q.s ??= track.locate(q.x, q.z, null).s); if (to < 1 || to > 60 || q.hit.has(car.i)) continue;
      if (!((q.noticed ??= [])[car.i] ??= chance(diff.react * 0.8) ? 1 : 0)) continue;
      aimAt(to); const at = lateralHere(q.x, q.z); strip.a = at - 2.9; strip.b = at + 2.9; add(to, false, true);
    }
    if (!n) return goal;
    let best = goal, low = 1e9, stuck = null;
    for (let k = -10; k <= 10; k++) {
      const o = k === 0 ? goal : goal + k * 0.9; let c = Math.abs(o - goal) + 0.5 * Math.abs(o - d.off), bad = null;
      for (let j = 0; j < n; j++) {
        const q = strips[j], can = (2 + 0.1 * v) * q.to / v, there = clamp(o, d.off - can, d.off + can);       // how far it gets by then
        const at = clamp(there, q.lo - 0.4, q.hi + 0.4); if (at > q.a && at < q.b) { c += q.cost; if (q.cost > 6 && (!bad || q.to < bad.to)) bad = q; }
        c += 2 * Math.max(0, q.lo - 0.4 - o, o - q.hi - 0.4);
      }
      if (c < low) { low = c; best = o; stuck = bad; }
    }
    if (stuck) d.limit = Math.min(d.limit, stuck.shut ? (stuck.to < 16 ? 2 : Math.sqrt(Math.max(4, 28 * (stuck.to - 12)))) : Math.max(27, car.speed * 0.75));
    return best;
  }
  // The stretch of path `to` metres ahead, as the frame for lateralHere().
  function aimAt(to) {
    const p = d.path; lookTo(to, 0, spot); const i = spot.i, j = p.closed ? (i + 1) % p.n : Math.min(p.n - 1, i + 1);
    const tx = p.x[j] - p.x[i], tz = p.z[j] - p.z[i], l = Math.hypot(tx, tz) || 1; spot.x = p.x[i]; spot.z = p.z[i]; spot.tx = tx / l; spot.tz = tz / l;
  }
  function lateralHere(x, z) { return -(x - spot.x) * spot.tz + (z - spot.z) * spot.tx; }

  // ---- items ----

  function useItem() {
    if (!car.item || car.finished || car.autopilot) { d.itemWait = 3 + rng() * (12 - 4 * diff.items); return; }
    if ((d.itemWait -= THINK) > 0 || car.station >= 0) return;
    let go = false;
    if (car.item === 'oil') go = race.cars.some((o) => { const b = track.delta(o.s, car.s); return o !== car && b > 7 && b < 24 && Math.abs(o.lat - car.lat) < 3 && o.v > car.v - 4; }) || aimsOil();
    else if (car.item === 'harpoon') { const o = items.target(car, race.cars); go = !!o && o.immune <= 0 && o.fuel > o.tank * 0.12 && Math.hypot(o.x - car.x, o.z - car.z) < ITEMS.harpoon.range * 0.85 && car.fuel < car.tank * 0.97; }
    else go = car.limping || (!car.boosting && d.prof.limit[d.i] > spec.top * 1.2 && Math.abs(d.miss) < 0.1 && car.grounded && map.value[Math.floor(car.s / map.size) % map.m] > 0.12);
    if (go && car.item === 'oil' && !chance(0.2)) { d.itemWait = 4; go = false; }            // not every chance is taken, or the road would be one long slick
    if (go) { d.useNow = true; d.itemWait = 1.5; } else d.itemWait = 0.1;
  }

  // Throwing it ahead: worth it at a rival who is not already in trouble, on a straight enough piece of road.
  function aimsOil() { const o = items.target(car, race.cars, ITEMS.oil); return !!o && o.immune <= 0 && o.speed > 20 && Math.hypot(o.x - car.x, o.z - car.z) > 12; }

  // Braking tears the cable off. Good drivers know that.
  function unhook() {
    d.hookedFor = car.hooked >= 0 ? d.hookedFor + THINK : 0;
    if (d.hookedFor > 0.5 && d.hookedFor < 1.1 && me.aggro < 0.8 && diff.react > 0.75) d.limit = Math.min(d.limit, car.speed * 0.8);
  }

  // ---- stuck ----

  function unstick(q) {
    const trying = q.throttle > 0.3 && car.spin <= 0 && car.grounded;
    d.slowFor = trying && Math.abs(car.v) < 2.5 ? d.slowFor + DT : Math.max(0, d.slowFor - 3 * DT);
    if (car.speed > 18) d.fails = 0;
    if (d.slowFor < 0.9) return;
    d.slowFor = 0; d.fails++;
    if (d.fails > 2) { d.askReset = 0.7; d.fails = 0; } else { d.backFor = 1.1; d.backSteer = Math.sign(d.miss) || 1; }
  }
}

// Metres ahead (+) or behind (-) of the middle human that each AI aims for: at the start, and at four fifths of the race.
const OFFSETS = [[20, 0], [150, 0], [60, -60], [120, 20], [40, -100], [0, -160], [-20, -200], [80, -30]];
