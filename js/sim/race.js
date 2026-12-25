// One race: the clock, the rules and everything the cars share. Pure and deterministic: the same seed and the same inputs
// give the same race. Cameras, HUD, audio, particles and phones only read what this file writes.
import { CARS } from './cars.js';
import { SURF } from './surfaces.js';
import { createRng } from './rng.js';
import { DT } from '../config.js';
import { clamp } from './noise.js';
import { createKart, placeKart, stepKart, collideWorld, collideKarts, grantBoost, kartOk } from './kart.js';
import { FUEL, burn, canPump, pump, isLimping, towSplash, isLow, massMul, needNext, needFinish, rocketStart } from './fuel.js';
import { createHazards } from './hazards.js';
import { ram } from './combat.js';
import { createItems } from './items.js';
import { createLine, segDistance } from './line.js';
import { createDriver, assignPersonas } from './ai.js';
import { createAid } from './aid.js';
import { START_S } from './stations.js';

export const RULES = {
  countdown: 4,
  grid: { first: 9, step: 6.2, lat: 4.6 },               // metres behind the line, metres between slots, metres off the centre
  draft: { near: 3, far: 14, side: 2.2, after: 0.6, cap: 1.05 },
  offRoad: 55, offTime: 1.5, deepTime: 0.7,               // out of bounds
  stuckTime: 2.5, lostTime: 7, resetHold: 0.5,             // s without moving, s without getting any further along the lap (trapped in a yard, circling, driving back)
  respawn: { wait: 0.8, back: 14, speed: 18, immune: 2 },
  lastCall: 60,                                           // seconds the others get after the first human (or the first car) finishes
  traceStep: 20,
};

const va = [0, 0], vb = [0, 0];                            // velocities before a contact, scratch
const lines = new WeakMap();                               // the racing line depends only on the baked terrain
const lineFor = (track, terrain) => { let l = lines.get(terrain); if (!l) lines.set(terrain, l = createLine(track, terrain)); return l; };
const NO_INPUT = Object.freeze({ throttle: 0, brake: 0, steer: 0, boost: false, drift: false, item: 0, look: false, reset: false, pitch: 0 });
const blankInput = () => ({ ...NO_INPUT });
const still = blankInput();                                // for cars that wait: on the grid, after a respawn

/**
 * @param {{ track, terrain, entrants: { carId: string, human: number, name: string, color: string, persona?: string|object }[], laps?: number,
 *   difficulty?: 'easy'|'normal'|'hard', seed?: number, attract?: boolean, help?: boolean }} o
 *   attract: an endless all-AI race for the menus, already rolling. help: false switches the AI's catch-up pace off (balance runs).
 * @returns the race state of docs/CONTRACT.md plus tick(inputs) and drainEvents()
 */
export function createRace({ track, terrain, entrants, laps = 3, difficulty = 'normal', seed = 1, attract = false, help = true }) {
  const rng = createRng(seed), L = track.L, events = [];
  const emit = (t, fields) => { events.push({ t, type: t, ...fields }); if (events.length > 600) events.splice(0, 200); };
  const hazards = createHazards(terrain, emit), items = createItems(terrain, rng.fork('items'), emit), line = lineFor(track, terrain);
  const cars = entrants.map((e, i) => makeCar(e, i));
  const race = {
    time: attract ? 0 : -RULES.countdown, phase: attract ? 'racing' : 'countdown', laps: attract ? Infinity : laps, attract, difficulty, seed, track, terrain,
    cars, order: [], hazards: hazards.list, pickups: items.pickups, slicks: items.slicks, harpoons: items.harpoons, thrown: items.thrown,
    endsAt: null,                                          // race time at which stragglers are flagged off, null while unknown
    aimTarget: (car) => items.target(car, cars),           // the car a harpoon would hit now, for an aim mark
    drainEvents: () => events.splice(0, events.length),
    tick,
  };
  const humans = cars.filter((c) => c.human >= 0);
  assignPersonas(cars, entrants, rng.fork('persona'));
  const drivers = cars.map((c) => createDriver(c, { race, line, items, hazards, rng: rng.fork(`driver${c.i}`), difficulty, help }));
  const aid = createAid(track, difficulty);
  const inputs = cars.map(blankInput), mods = cars.map(() => ({ capMul: 1, accelMul: 1, gripMul: 1, boost: null, limp: false, massMul: 1, maxSpeed: undefined, noReverse: false }));
  lineUp();
  return race;

  function makeCar(e, i) {
    const spec = CARS[e.carId], c = createKart(e.carId);
    return Object.assign(c, {
      i, spec, human: e.human ?? -1, name: e.name, color: e.color, persona: null,
      fuel: spec.tank, tank: spec.tank, limping: false, pumping: false, station: -1, drafting: false, item: 'oil',      // everybody starts with one can to throw
      lap: 1, s: 0, lat: 0, progress: 0, pos: i + 1, wrongWay: false, finished: false, finishTime: 0, lapTimes: [], bestLap: 0,
      respawn: 0, immune: 0, zone: 'scrapyard', nextPump: { station: 0, dist: 0 }, needNext: 0, needFinish: 0,
      autopilot: false, dnf: false, hooked: -1,            // hooked = index of the car whose harpoon holds this one, or -1
      stats: { boostTime: 0, pumpTime: 0, laneTime: 0, limpTime: 0, stops: 0, burned: 0, airTime: 0, stolen: 0, topSpeed: 0, respawns: 0, trace: [] },
      etherTime: 0, slickTime: 0,
      loc: null,                                           // track.locate() result, reused
      rule: { lapStart: 0, far: 0, latch: 0, filled: false, litres: 0, draft: 0, limped: 0, towedLap: 0, low: false, ghost: 0, off: 0, deep: 0, still: 0, stillX: 0, stillZ: 0, mark: -1e9, lost: 0, reset: 0,
        back: 0, safeS: 0, safeLat: 0, safeWait: 0, pressed: null, autoGas: null, wasDown: false, stall: 0, itemCount: null, traced: -1e9 },
    });
  }

  // ---- the grid ----

  // AI cars ahead, humans behind them. The seed shuffles who stands where inside each group.
  function lineUp() {
    const ai = rng.shuffle(cars.filter((c) => c.human < 0)), people = rng.shuffle([...humans]), grid = [...ai, ...people];
    grid.forEach((c, k) => {
      const back = attract ? -60 * k : RULES.grid.first + k * RULES.grid.step, s = START_S - back, p = track.at(s, (k & 1 ? 1 : -1) * RULES.grid.lat);
      putDown(c, p, attract ? 30 : 0);
      c.progress = -back; c.rule.far = c.progress; c.rule.safeS = c.s; c.pos = k + 1; race.order[k] = c.i;
      if (attract) c.fuel = c.tank * rng.range(0.35, 1);
      drivers[c.i].start();
    });
  }

  function putDown(c, p, speed) {
    placeKart(c, p.x, terrain.height(p.x, p.z, p.y + 2), p.z, p.yaw, speed);
    c.loc = track.locate(c.x, c.z, p.i === undefined ? null : { mi: p.i }, c.loc || {});
    c.s = c.loc.s; c.lat = c.loc.lat; c.zone = track.zoneAt(c.s);
  }

  // ---- one tick ----

  /** Advances the race by DT. inputs[slot] = Input of a human; null or missing = the AI drives that car for now. */
  function tick(humanInputs = []) {
    const before = race.time; race.time += DT;
    if (before < 0) countDown(before);
    hazards.update(race.time);
    for (const c of cars) readInput(c, humanInputs);
    for (const c of cars) stepCar(c);
    for (const c of cars) if (c.pumping) c.mass = 1e6;                       // nobody gets shoved off a pump
    for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) if (canTouch(cars[a], cars[b])) bump(cars[a], cars[b]);
    for (const c of cars) {
      if (c.respawn > 0) continue;
      collideWorld(c, terrain, DT);
      hazards.touch(c, DT, hurt);
    }
    items.tick(cars, DT);
    const lead = cars[race.order[0]].progress;
    for (const c of cars) { place(c); if (c.respawn <= 0) items.grab(c, lead); pumpFuel(c); guard(c); flushKart(c); }
    slipstream();
    rank();
    if (race.phase === 'racing') checkEnd();
  }

  function hurt(car, force, x, y, z) { emit('hit', { car: car.i, force, x, y, z, with: 'hazard' }); }
  function bump(a, b) {
    va[0] = a.vx; va[1] = a.vz; vb[0] = b.vx; vb[1] = b.vz;
    const force = collideKarts(a, b); if (force > 0 && race.phase === 'racing') ram(a, b, va, vb, force, emit);
  }
  function canTouch(a, b) { return a.respawn <= 0 && b.respawn <= 0 && a.rule.ghost <= 0 && b.rule.ghost <= 0; }

  function countDown(before) {
    for (let n = 3; n >= 0; n--) if (before < -n && race.time >= -n) emit('count', { n });
    if (race.time < 0) return;
    race.phase = 'racing';
    for (const c of cars) {
      const start = rocketStart(c.rule.pressed, c.tank);
      if (start.kind === 'none') continue;
      emit('rocket', { car: c.i, kind: start.kind });
      if (start.boost) grantBoost(c, start.boost, 'pad');
      c.rule.stall = start.stall; c.fuel -= start.litres;
    }
  }

  // Copies this tick's input for a car: from its player, or from its AI.
  function readInput(c, humanInputs) {
    const q = inputs[c.i], h = c.human >= 0 && !c.finished ? humanInputs[c.human] : null;
    c.autopilot = !h && c.human >= 0;
    if (h) { for (const k in q) q[k] = h[k] ?? NO_INPUT[k]; drivers[c.i].idle(); if (race.time > 0) aid(c, q); } else drivers[c.i].drive(q);
    const r = c.rule;
    if (r.itemCount === null || c.autopilot) r.itemCount = h ? h.item | 0 : r.itemCount;
    if (h ? (h.item | 0) !== r.itemCount : q.item) { if (h) r.itemCount = h.item | 0; if (race.time > 0 && c.respawn <= 0 && c.spin <= 0 && !c.finished) items.use(c, cars, q.look); }
    if (race.time < 0) rev(c, q);
    r.reset = q.reset ? r.reset + DT : 0;
  }

  // Rocket start. The press that counts is the last one still held at GO. A gas pedal that was already down when the countdown
  // began is automatic gas, not a press: those players time the BOOST button instead.
  function rev(c, q) {
    const r = c.rule, gas = q.throttle > 0.4;
    if (r.autoGas === null) { r.autoGas = gas; r.wasDown = gas; }
    if (r.autoGas && !gas) r.autoGas = r.wasDown = false;
    const down = r.autoGas ? !!q.boost : gas;
    if (down && !r.wasDown) r.pressed = race.time; else if (!down) r.pressed = null;
    r.wasDown = down;
  }

  function stepCar(c) {
    const q = inputs[c.i], m = mods[c.i], r = c.rule, waiting = race.time < 0 || c.respawn > 0;
    if (waiting) {
      const gas = race.time < 0 ? q.throttle : 0;
      still.steer = q.steer; m.boost = null; stepKart(c, still, terrain, DT, m); c.throttle = gas; c.braking = false;
      if (c.respawn > 0 && (c.respawn -= DT) <= 0) { c.respawn = 0; c.immune = r.ghost = RULES.respawn.immune; const s = RULES.respawn.speed; c.vx = Math.sin(c.yaw) * s; c.vz = Math.cos(c.yaw) * s; }
      return;
    }
    c.immune = Math.max(0, c.immune - DT); r.ghost = Math.max(0, r.ghost - DT); c.etherTime = Math.max(0, c.etherTime - DT); c.slickTime = Math.max(0, c.slickTime - DT);
    if (r.stall > 0) { r.stall -= DT; q.throttle = 0; q.boost = false; }
    const inLane = c.station >= 0, dry = isLimping(c.fuel) && !c.finished;
    m.limp = dry; m.massMul = massMul(c.spec, c.fuel); m.gripMul = c.slickTime > 0 ? 0.35 : 1;
    m.capMul = drivers[c.i].pace * (c.drafting ? RULES.draft.cap : 1);
    m.maxSpeed = inLane ? FUEL.laneSpeed : undefined; m.noReverse = inLane;
    m.boost = c.etherTime > 0 ? 'ether' : q.boost && !dry && !inLane && !c.finished && r.stall <= 0 ? 'fuel' : null;
    stepKart(c, q, terrain, DT, m);
    burnFuel(c, dry);
    const st = c.stats; if (!c.finished) { if (c.boosting) st.boostTime += DT; if (!c.grounded) st.airTime += DT; if (c.speed > st.topSpeed) st.topSpeed = c.speed; if (inLane) st.laneTime += DT; }
  }

  function burnFuel(c, wasDry) {
    const r = c.rule;
    if (c.finished) { c.limping = false; return; }
    if (c.pumping || (r.filled && c.station >= 0 && c.speed < FUEL.pumpSpeed)) return;      // engine off at the pump
    const left = burn(c.spec, c.fuel, c, DT); c.stats.burned += c.fuel - left; c.fuel = left;
    const dry = isLimping(left); c.limping = dry;
    if (dry && !wasDry) emit('empty', { car: c.i });
    if (dry) {
      c.stats.limpTime += DT; r.limped += DT;
      const splash = towSplash(r.limped, r.towedLap === c.lap);
      if (splash) { c.fuel += splash; r.towedLap = c.lap; r.limped = 0; c.limping = false; emit('tow', { car: c.i }); }
    } else r.limped = 0;
    const low = isLow(c.fuel, c.tank); if (low && !r.low) emit('lowFuel', { car: c.i });
    r.low = low || (r.low && c.fuel < c.tank * (FUEL.low + 0.08));
  }

  // ---- pumps ----

  function pumpFuel(c) {
    const r = c.rule, q = inputs[c.i], ok = race.time > 0 && c.respawn <= 0 && !c.finished && canPump(c.station >= 0, c.speed, q.throttle, q.brake) && !q.boost;
    if (!ok || r.filled) {
      if (c.pumping) { c.pumping = false; emit('pumpEnd', { car: c.i, litres: r.litres }); }
      if (!ok) { r.latch = 0; r.litres = 0; if (c.station < 0 || c.fuel < c.tank * 0.97) r.filled = false; }
      return;
    }
    c.stats.pumpTime += DT;
    const fuel = pump(c.fuel, c.tank, r.latch, DT); r.latch += DT;
    if (r.latch >= FUEL.latch && !c.pumping) { c.pumping = true; c.stats.stops++; emit('pumpStart', { car: c.i, station: c.station }); }
    r.litres += fuel - c.fuel; c.fuel = fuel;
    if (c.fuel >= c.tank - 1e-6 && c.pumping) { r.filled = true; emit('full', { car: c.i }); }
  }

  // ---- where everybody is ----

  function place(c) {
    const r = c.rule, loc = track.locate(c.x, c.z, c.loc, c.loc), step = track.delta(c.s, loc.s);
    c.s = loc.s; c.lat = loc.lat; c.progress += step;
    c.zone = track.zones[loc.route.zone[loc.i]]; c.station = track.stationAt(loc);
    track.nextStation(c.s, c.nextPump);
    if (race.time < 0) return;
    const toFinish = race.laps * L - c.progress;
    c.needNext = needNext(c.spec, c.nextPump.dist, toFinish); c.needFinish = Number.isFinite(toFinish) ? needFinish(c.spec, toFinish) : 0;
    const along = c.vx * loc.route.tx[loc.i] + c.vz * loc.route.tz[loc.i];
    r.back = along < -4 && c.spin <= 0 ? r.back + DT : along > 1 ? 0 : r.back; c.wrongWay = r.back > 0.8;
    if (c.finished) return;
    if (c.progress - r.traced >= RULES.traceStep) { r.traced = c.progress; c.stats.trace.push([Math.round(c.progress), Math.round(c.fuel * 10) / 10, c.boostKind === 'fuel' ? 1 : 0]); if (attract && c.stats.trace.length > 400) c.stats.trace.length = 0; }
    if (c.progress > r.far) { r.far = c.progress; if (c.progress >= c.lap * L) crossLine(c); }
    r.safeWait -= DT;
    if (r.safeWait <= 0 && c.grounded && loc.route === track.main && Math.abs(c.lat) < loc.hw - 1.5 && along > 0.75 * c.speed && c.speed > 5 && c.surf !== SURF.deep && c.surf !== SURF.water) { r.safeWait = 0.25; r.safeS = c.s; r.safeLat = c.lat; }
  }

  function crossLine(c) {
    const at = race.time - (c.progress - c.lap * L) / Math.max(5, c.speed), time = at - c.rule.lapStart;      // to a fraction of a tick
    const best = !c.bestLap || time < c.bestLap; if (best) c.bestLap = time;
    c.lapTimes.push(time); if (attract && c.lapTimes.length > 9) c.lapTimes.shift();
    c.rule.lapStart = at; emit('lap', { car: c.i, lap: c.lap, time, best: best && c.lap > 1 });
    if (c.lap >= race.laps) {
      c.finished = true; c.finishTime = at; c.stats.trace.push([Math.round(c.progress), Math.round(c.fuel * 10) / 10, 0]);
      if (c.pumping) c.pumping = false;
      rank(); emit('finish', { car: c.i, pos: c.pos, time: at });
      if (race.endsAt === null && (c.human >= 0 || !humans.length)) race.endsAt = race.time + RULES.lastCall;
      return;
    }
    c.lap++; if (c.lap === race.laps) emit('finalLap', { car: c.i });
  }

  // Insertion sort with half a metre of patience, so two cars side by side do not trade places sixty times a second.
  function rank() {
    const o = race.order;
    const ahead = (a, b) => (a.finished || b.finished ? (a.finished && b.finished ? a.finishTime < b.finishTime : a.finished) : a.progress > b.progress + 0.5);
    for (let k = 1; k < o.length; k++) for (let j = k; j > 0 && ahead(cars[o[j]], cars[o[j - 1]]); j--) {
      const c = cars[o[j]], d = cars[o[j - 1]]; o[j] = d.i; o[j - 1] = c.i;
      if (race.time > 1 && !c.finished && !d.finished && d.respawn <= 0) emit('overtake', { car: c.i, pos: j });
    }
    for (let k = 0; k < o.length; k++) cars[o[k]].pos = k + 1;
  }

  function slipstream() {
    const D = RULES.draft;
    for (const c of cars) {
      let tow = false;
      if (c.speed > 22 && c.grounded && c.station < 0) for (const o of cars) {
        if (o === c || o.speed < 18) continue;
        const dx = o.x - c.x, dz = o.z - c.z, s = Math.sin(c.yaw), k = Math.cos(c.yaw), ahead = dx * s + dz * k;
        if (ahead > D.near && ahead < D.far && Math.abs(dx * k - dz * s) < D.side && Math.abs(o.y - c.y) < 3) { tow = true; break; }
      }
      c.rule.draft = tow ? Math.min(D.after + 0.35, c.rule.draft + DT) : Math.max(0, c.rule.draft - 2 * DT);
      c.drafting = c.drafting ? c.rule.draft > 0.2 : c.rule.draft >= D.after;
    }
  }

  // ---- lost cars ----

  function guard(c) {
    const r = c.rule;
    if (c.respawn > 0 || race.time < 0) return;
    if (!kartOk(c) || Math.abs(c.x) > 590 || Math.abs(c.z) > 590) { respawn(c); return; }
    r.off = c.loc.d - c.loc.hw > RULES.offRoad ? r.off + DT : 0;
    r.deep = c.surf === SURF.deep && c.grounded && c.depth > 0.6 ? r.deep + DT : 0;
    const wantsToGo = inputs[c.i].throttle > 0.5 && !inputs[c.i].brake && c.spin <= 0;
    if (!wantsToGo || Math.hypot(c.x - r.stillX, c.z - r.stillZ) > 1.5) { r.still = 0; r.stillX = c.x; r.stillZ = c.z; } else r.still += DT;
    if (c.progress > r.mark + 6) { r.mark = c.progress; r.lost = 0; } else if (wantsToGo && !c.finished) r.lost += DT;
    if (r.off > RULES.offTime || r.deep > RULES.deepTime || r.still > RULES.stuckTime || r.lost > RULES.lostTime * (c.human >= 0 && !c.autopilot ? 1 : 0.6) || r.reset > RULES.resetHold) respawn(c);
  }

  // Back to the last safe spot of the main road, a little earlier and in a free lane. Fuel stays as it was.
  function respawn(c) {
    const r = c.rule; let best = null, score = -1e9;
    for (const back of [RULES.respawn.back, RULES.respawn.back + 10, RULES.respawn.back + 22]) for (const lat of [0, -4, 4, -7, 7]) {
      const s = r.safeS - back, p = track.at(s, clamp(r.safeLat * 0.5 + lat, -100, 100));
      if (Math.abs(clamp(r.safeLat * 0.5 + lat, -100, 100)) > p.hw - 2.5) continue;
      let room = 8; const y = terrain.height(p.x, p.z, p.y + 2);
      for (const o of cars) if (o !== c) room = Math.min(room, Math.hypot(o.x - p.x, o.z - p.z) - 1);
      for (const q of terrain.query(p.x, p.z)) if (y < q.top) room = Math.min(room, (q.type === 'circle' ? Math.hypot(q.x - p.x, q.z - p.z) : segDistance(q, p.x, p.z)) - (q.r || 0));
      for (const h of hazards.list) if (h.type !== 'tumble' && h.type !== 'devil') room = Math.min(room, Math.hypot(h.x - p.x, h.z - p.z) - h.r - 2);
      if (terrain.surface(p.x, p.z) >= SURF.mud) room -= 3;
      const value = Math.min(room, 5) - back * 0.05 - Math.abs(lat) * 0.1; if (value > score) { score = value; best = { ...p }; }
    }
    best ??= track.at(r.safeS - RULES.respawn.back);
    const s0 = c.s;
    putDown(c, best, 0);
    c.progress += track.delta(s0, c.s);
    c.y += 1.1; c.grounded = false; c.ph.contact = false;                      // dropped in, so it lands with a thump
    c.respawn = RULES.respawn.wait; c.immune = 0; c.etherTime = 0; c.slickTime = 0; c.station = -1; c.wrongWay = false;
    r.off = r.deep = r.still = r.lost = r.reset = r.back = r.latch = 0; r.mark = c.progress; r.stillX = c.x; r.stillZ = c.z; r.filled = false;
    if (c.pumping) { c.pumping = false; emit('pumpEnd', { car: c.i, litres: r.litres }); }
    c.prev.x = c.x; c.prev.y = c.y; c.prev.z = c.z; c.prev.yaw = c.yaw;
    c.stats.respawns++; drivers[c.i].start(); emit('respawn', { car: c.i });
  }

  function flushKart(c) {
    for (const e of c.ev) { const { type, car, ...fields } = e; emit(type, { car: c.i, ...fields }); }
    c.ev.length = 0;
  }

  // ---- the end ----

  function checkEnd() {
    const group = humans.length ? humans : cars;
    if (attract || !(group.every((c) => c.finished) || (race.endsAt !== null && race.time >= race.endsAt))) return;
    race.phase = 'over';
    // Cars still out there are ranked where they stand, with the time they were heading for.
    for (const c of cars) if (!c.finished) { c.dnf = c.human >= 0; c.finishTime = race.time + (race.laps * L - c.progress) / clamp(c.progress / Math.max(1, race.time), 20, 60); }
    emit('over', {});
  }
}

/** An endless all-AI race for the title screen: cars spread along the lap, already at speed. */
export function createAttract({ track, terrain, entrants, seed = 7 }) {
  const cast = entrants || Object.keys(CARS).map((carId) => ({ carId, human: -1, name: CARS[carId].name, color: CARS[carId].paint }));
  return createRace({ track, terrain, entrants: cast, difficulty: 'hard', seed, attract: true });
}
