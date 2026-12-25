// Headless people. Each one races seven AI cars and knows only what a player sees: the road for about a second ahead, cars and
// hazards in view, the fuel gauge and the pump boards. They react late, steer with keys or a thumb, brake late and boost too much.
//   node tools/human-sim.mjs                              every level, input and difficulty, 6 races each
//   node tools/human-sim.mjs --races 20 --level casual --difficulty normal --input keys
//   node tools/human-sim.mjs --spots 25                   the places on the lap that cost people most
//   node tools/human-sim.mjs --solo                       no rivals: only the road
//   --boost never                                      greedy, straight, wise or never, whatever the level would do
//   --car kingsnake   --seed 1   --workers 8   --json out.json
//   --tune '{"steerIn":6}'                               tries other numbers for TUNE in sim/kart.js without editing it
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { world } from './race-sim.mjs';
import { createHalf, press, release, stepHalf, readKeys, neutral } from '../public/js/input/mapping.js';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { SURF } from '../public/js/sim/surfaces.js';
import { createRng } from '../public/js/sim/rng.js';
import { createRace } from '../public/js/sim/race.js';
import { TUNE } from '../public/js/sim/kart.js';
import { createLine, fullLock, speedProfile, hazardsOn } from '../public/js/sim/line.js';
import { FUEL, litresFor } from '../public/js/sim/fuel.js';
import { ITEMS } from '../public/js/sim/items.js';

/**
 * delay    seconds from seeing to doing                 look     seconds of road they plan with
 * guess    how well they allow for their own delay      aim      seconds ahead they steer for
 * wobble   metres their chosen lane drifts about        inside   how much of the road they use to straighten a bend (1 = all of it)
 * gain     spread of how hard they steer                tap      seconds between two decisions of the fingers
 * glance   [every so many seconds, for so long] the eyes are on the gauge, the map or the keys
 * brave    how much faster than sane they enter         brakes   chance per bend that they brake for it at all, else they only lift or turn
 * boost    'greedy' whenever there is road (less after every dry tank: people learn), 'straight' on straights, 'wise' on straights and never below what the next pump needs
 * plan     when they stop: share of the tank they feel safe with beyond what the gauge says they need
 */
export const LEVELS = {
  first:  { delay: 0.25, look: 0.95, guess: 0.55, aim: 0.72, wobble: 2.4, inside: 0.10, gain: 0.34, tap: 0.18, glance: [5, 0.55],  brave: 1.18, brakes: 0.45, boost: 'greedy',   plan: 0.02, drift: 0,    side: 0.25, ramp: 0.6, items: 0.35, dodge: 0.55 },
  casual: { delay: 0.21, look: 1.20, guess: 0.75, aim: 0.80, wobble: 1.5, inside: 0.40, gain: 0.20, tap: 0.13, glance: [8, 0.4],   brave: 1.08, brakes: 0.75, boost: 'straight', plan: 0.06, drift: 0.15, side: 0.35, ramp: 0.5, items: 0.7,  dodge: 0.8 },
  good:   { delay: 0.18, look: 1.55, guess: 0.95, aim: 0.85, wobble: 0.7, inside: 0.85, gain: 0.08, tap: 0.08, glance: [14, 0.25], brave: 1.01, brakes: 0.97, boost: 'wise',     plan: 0.05, drift: 0.5,  side: 0.45, ramp: 0.3, items: 0.95, dodge: 0.95 },
};
const FPS = 60, BIN = 20;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), wrapA = (a) => Math.atan2(Math.sin(a), Math.cos(a)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Keys: a finger decides every `tap` seconds and can only press or let go. Part lock is made of taps. */
function keyboard(level, rng) {
  const half = createHalf(), out = neutral(), want = { left: 0, right: 0 }; let decideAt = -9, t = -9;
  const set = (k, on) => { if (on && !half.down[k]) press(half, k, t); else if (!on && half.down[k]) release(half, k, t); };
  return (now, dt, q) => {
    t = now;
    if (t >= decideAt) {
      const span = level.tap * rng.range(0.8, 1.3), share = clamp(Math.abs(q.steer), 0, 1), hold = share > 0.72 ? span * 2 : share < 0.12 ? 0 : Math.max(0.05, share * span * 1.05);
      decideAt = t + span; want.left = q.steer < 0 ? t + hold : 0; want.right = q.steer > 0 ? t + hold : 0;
    }
    set('left', want.left > t); set('right', want.right > t);
    for (const k of ['gas', 'brake', 'boost', 'drift', 'reset']) set(k, q[k]);
    if (q.item) { press(half, 'item', t); release(half, 'item', t); }
    stepHalf(half, dt); readKeys(out, half, null, false); out.item = half.item; return out;
  };
}

/** Phone: a thumb with a top speed on the slider curve of pad/controls.js, automatic gas, one pedal for brake and drift (net/host.js). */
function phone(level, rng) {
  const out = neutral(); let thumb = 0, goal = 0, seen = 0, decideAt = -9, drift = false, straight = 0, rev = false, taps = 0, still = true;
  return (now, dt, q, car) => {
    if (now >= decideAt) { decideAt = now + level.tap * rng.range(0.6, 1); let m = 0; const s = clamp(Math.abs(q.steer), 0, 1); for (let i = 0; i < 8; i++) m += (s - (0.6 * m + 0.4 * m ** 3)) / (0.6 + 1.2 * m * m); goal = Math.sign(q.steer) * clamp(m + rng.normal(0, 0.07 + 0.2 * level.gain), 0, 1) * 72; }
    thumb += clamp(goal - thumb, -520 * dt, 520 * dt); const m = Math.max(0, Math.abs(thumb) - 4) / 68, slider = Math.sign(thumb) * (0.6 * m + 0.4 * m ** 3);
    seen += (slider - seen) * (1 - Math.exp(-dt / 0.04)); out.steer = seen; if (q.item) taps++; out.item = taps; out.reset = q.reset;
    const pedal = q.brake || q.drift, boost = q.boost;
    if (now < 0) { rev = q.gas; out.throttle = rev ? 1 : 0; out.boost = out.drift = false; out.brake = 0; return out; }
    if (!q.gas && !boost) rev = false; if (still && now > 0.4) { still = false; rev = false; }
    out.boost = boost && !rev; const s = Math.abs(slider);
    if (!pedal || car.station >= 0 || car.speed * 3.6 < 45) drift = false; else if (s > 0.3) { drift = true; straight = 0; } else if (drift && s < 0.12 && (straight += dt) > 0.25) drift = false; else if (s >= 0.12) straight = 0;
    out.drift = drift; out.brake = pedal && !drift ? 1 : 0; out.throttle = out.brake ? 0 : 1; return out;
  };
}

/** One person at the wheel of `car`. Call the result every tick; it returns the Input their device makes. */
export function createPerson({ race, car, line, level: name, device = 'keys', seed = 1, boost = LEVELS[name].boost }) {
  const L = { ...LEVELS[name], boost }, rng = createRng(seed * 104729 + 7), { track, terrain } = race, hands = (device === 'phone' ? phone : keyboard)(L, rng), spec = CARS[car.id];
  const q = { steer: 0, gas: false, brake: false, boost: false, drift: false, item: false, reset: false }, past = [], main = track.main, dangers = hazardsOn(line.main, terrain.hazards);
  const me = { lane: 0, push: 1, bendAt: -1, bendGuess: 1, bendBrake: true, forkFor: -1, forkYes: false, ramp: null, rampSeen: -1, pit: -1, asked: -1, stay: 0, fill: 1, stuck: 0, failed: 0, back: 0, backSteer: 1, itemAt: 0, revAt: clamp(rng.normal(name === 'first' ? -1.7 : -1.05, name === 'good' ? 0.16 : 0.45), -2.9, -0.1), boostFor: 0, boostWait: 0, driftOn: false, driftSeen: -1, missed: 0, stops: 0, tries: 0, eyesOff: 4, shy: 0, dry: false, tried: [], frame: 0, out: neutral() };
  const spot = {}, a = {}, b = {}, solid = thingsBesideRoad(track, terrain), noticed = new Map(), blocks = [];
  const curvature = (route, along, d) => { const s = along + d; return route.closed ? main.curv[Math.round(track.wrap(s) / main.ds) % main.n] : s >= route.L - 1 ? 0 : route.curv[clamp(Math.round(s / route.ds), 0, route.n - 1)]; };

  return Object.assign((dt) => { if (me.frame++ % (120 / FPS) === 0) { look(); me.out = hands(race.time, 1 / FPS, q, car); } return me.out; }, { me });

  // What was on the screen `delay` seconds ago, carried forward by a rough sense of the car's own movement.
  function look() {
    past.push({ x: car.x, z: car.z, yaw: car.yaw, vx: car.vx, vz: car.vz, speed: car.speed, v: car.v, rate: past.length ? wrapA(car.yaw - past[past.length - 1].yaw) * FPS : 0 });
    const lag = Math.round(L.delay * FPS), o = past[Math.max(0, past.length - 1 - lag)], ahead = L.delay * L.guess; if (past.length > lag + 2) past.shift();
    const eye = { ...o, x: o.x + o.vx * ahead, z: o.z + o.vz * ahead, yaw: o.yaw + o.rate * ahead };
    if (race.time > 3 && (me.eyesOff -= 1 / FPS) < 0) { if (me.eyesOff < -L.glance[1]) me.eyesOff = L.glance[0] * rng.range(0.4, 1.6); q.item = false; return; }      // the hands go on as they were
    q.gas = q.brake = q.boost = q.drift = q.item = q.reset = false;
    if (race.time < 0) { q.gas = race.time > me.revAt; q.steer = 0; return; }
    if (car.finished) { q.gas = true; }
    if (car.respawn > 0) { me.stuck = 0; me.back = 0; me.pit = -1; me.forkYes = me.driftOn = false; me.ramp = null; return; }
    wander(); const loc = car.loc;
    choose(eye, loc); if (me.pit >= 0 && atPump()) return;
    if (escape(eye)) return;
    wheel(eye, loc); pedals(eye, loc); fuelFoot(eye, loc); toys();
  }

  function wander() {
    me.lane += (-me.lane * 0.7 + rng.normal(0, 1) * L.wobble * 1.2 * Math.sqrt(FPS)) / FPS;         // drifts about its lane and comes back
    me.push += ((1 - me.push) * 0.8 + rng.normal(0, 1) * L.gain * 1.26 * Math.sqrt(FPS)) / FPS;
  }

  // ---- where to go: road, side road, ramp, pump lane, round things ----

  function choose(eye, loc) {
    const s = loc.s, v = Math.max(12, eye.speed), view = L.look * v;
    if (loc.route === main && me.pit < 0) for (const [k, r] of track.shortcuts.entries()) {
      const to = track.delta(s, r.s0); if (to > 0 && to < view + 25 && me.forkFor !== k) { me.forkFor = k; me.forkYes = rng() < L.side; }
      if (me.forkFor === k && to < -120) { me.forkFor = -1; me.forkYes = false; }
    }
    for (const r of terrain.ramps) if (track.at(r.s, r.lat, main, a) && Math.hypot(a.x - r.lipX, a.z - r.lipZ) < 2) {
      const to = track.delta(s, r.s); if (to > r.len && to < view + 30 && me.rampSeen !== r.id) { me.rampSeen = r.id; me.ramp = rng() < L.ramp && Math.abs(loc.lat - r.lat) < 12 ? r : null; }
      if (me.ramp === r && to < 2) me.ramp = null; if (me.rampSeen === r.id && to < -60) me.rampSeen = -1;
    }
    // The boards stand 200 m and 100 m before the pumps; the gauge says how far the fuel goes, the HUD how far the next pump is.
    const k = car.nextPump.station, st = track.stations[k], to = track.delta(s, st.s);
    if (me.pit < 0 && to < 190 && to > 60 && me.asked !== k && loc.route === main) { me.asked = k; if (wantsFuel(k, to)) { me.pit = k; me.tries++; me.tried.push([k, 0]); me.fill = fillShare(); me.ramp = null; } }
    if (to > 260) me.asked = -1;
    if (me.pit >= 0 && track.delta(s, track.stations[me.pit].s) < -34 && car.station < 0) { if (!me.tried.at(-1)[1]) me.missed++; me.pit = -1; me.stay = 0; }
  }

  function needs(metres) { return litresFor(spec, metres); }
  function wantsFuel(k, to) {
    if (car.finished) return false;
    const left = race.laps * track.L - car.progress; if (left < to) return false;
    const next = track.stations[(k + 1) % 4], reach = Math.min(left, to + track.wrap(next.s - track.stations[k].s)), full = car.fuel / spec.tank;
    if (car.fuel > needs(left) * (1 + L.plan) + 1) return name !== 'first' && full < 0.35 && car.fuel < needs(left) * 1.35 && left > 1400;
    if (name === 'first') return full < rng.range(0.22, 0.42);                                       // waits for the lamp, more or less
    return car.fuel < needs(reach) * (1.12 + L.plan) + spec.tank * (L.boost === 'wise' ? 0.10 : 0.16);
  }
  function fillShare() {                                                                             // litres they mean to leave with
    const left = race.laps * track.L - car.progress, enough = needs(left) * (1.05 + L.plan) + (L.boost === 'wise' ? 0.35 : 0.2) * spec.tank;
    return name === 'first' ? spec.tank * rng.range(0.6, 1) : Math.min(spec.tank, enough) * rng.range(0.9, 1.05);
  }

  // In the lane: brake, wait for the needle, go.
  function atPump() {
    if (car.station !== me.pit) return false;
    const st = track.stations[me.pit], to = track.delta(car.s, st.s); if (car.pumping) me.tried.at(-1)[1] = 1;
    if (car.pumping && !me.stay) { me.stops++; me.stay = 1; }
    if ((me.stay && car.fuel >= Math.min(spec.tank - 0.1, me.fill)) || to < -34) { me.pit = -1; me.stay = 0; q.gas = true; return false; }
    if (to < 22 || car.speed < 5) { q.brake = true; q.gas = false; q.boost = false; q.steer = car.speed < 4 ? 0 : clamp(q.steer, -0.6, 0.6); return car.speed < 8; }
    return false;
  }

  // ---- steering ----

  function wheel(eye, loc) {
    // Steering for a far point cuts the corner. In a tight bend people look at its inside edge, much closer.
    const v = Math.max(8, eye.speed); let along = loc.route.closed ? loc.s : loc.along, route = loc.route, bend = 1e-3; for (let d = 0; d < 48; d += 8) bend = Math.max(bend, Math.abs(curvature(route, along, d)));
    const reach = Math.min(5 + L.aim * v, Math.max(0.42 * v + 5, Math.sqrt(8 * 3 / bend)));
    if (route === main && me.forkYes) { const r = track.shortcuts[me.forkFor], into = track.delta(r.s0, loc.s) + reach; if (into > reach + 25) me.forkYes = false; else if (into > 0) { route = r; along = into - reach; } }
    let lat = laneAt(route, along, reach, v); const goal = goalAt(route, along, reach); let hw = goal.hw;
    if (route === main) {
      if (me.pit >= 0) {
        const st = track.stations[me.pit], d = track.delta(track.wrap(along + reach), st.s), start = 36 + 0.9 * v;                     // swings over when the lane mouth is close
        if (d < start) { lat = st.lane + me.lane * 0.35; hw = 30; } else lat = lat * 0.4 - (goal.hw - 4) * smooth(start + 70, start, d) * 0.8;
      } else if (me.ramp) lat = me.ramp.lat + me.lane * 0.5; else lat = around(eye, loc, lat, goal.hw);
    } else lat = clamp(lat, -route.hw[0] * 0.5, route.hw[0] * 0.5);
    lat = clamp(lat, -hw + 1, hw - 1); track.at(route.closed ? along + reach : Math.min(route.L, along + reach), lat, route, spot);
    if (!route.closed && along + reach > route.L) track.at(route.s1 + along + reach - route.L, lat, main, spot);
    const heading = eye.speed > 5 && eye.v > 0 ? Math.atan2(eye.vx, eye.vz) + wrapA(eye.yaw - Math.atan2(eye.vx, eye.vz)) * 0.5 : eye.yaw;
    const e = wrapA(Math.atan2(spot.x - eye.x, spot.z - eye.z) - heading), dist = Math.hypot(spot.x - eye.x, spot.z - eye.z) || 1;
    me.miss = e; q.steer = Math.abs(e) > 1.7 ? -Math.sign(e) : clamp(-2 * Math.sin(e) / dist * v / fullLock(v) * me.push * 1.05, -1, 1);
  }
  function goalAt(route, along, reach) { return track.at(route.closed ? along + reach : Math.min(route.L, along + reach), 0, route, b); }

  // People aim for the middle and cut towards the inside of the bend they can see.
  function laneAt(route, along, reach, v) {
    if (route !== main) return me.lane * 0.4;
    const now = curvature(route, along, reach), next = curvature(route, along, Math.min(L.look * v, reach + 30)), hw = main.hw[Math.round(track.wrap(along + reach) / main.ds) % main.n], use = Math.min(hw - 2.5, 9);
    const cut = clamp(now * 45, -1, 1) * use * L.inside - (Math.abs(now) < 0.006 ? clamp(next * 30, -1, 1) * use * L.inside * 0.7 : 0);
    const i = Math.round(track.wrap(along + reach) / main.ds) % main.n, known = line.main.lat[i];                            // the dry line in the mud is painted on the road, everybody sees it
    const mud = inSwamp(i * main.ds) ? 1 : name === 'good' ? 0.7 : 0; return cut * (1 - mud) + known * mud + me.lane * (mud ? 0.75 : 1);
  }
  function inSwamp(s) { return s > 1885 && s < 2125; }

  // What is in the way: cars, hazards, posts, rocks, ramps they do not want. Each one blocks a strip of the road; a person steers for the
  // nearest gap between the strips. Things are noticed with a chance, once per approach.
  function around(eye, loc, lat, hw) {
    const view = L.look * eye.speed; let n = 0;
    const block = (at, half, to) => { const b = blocks[n] ||= {}; b.lo = at - half; b.hi = at + half; b.to = to; n++; }, sees = (o, chance) => { if (!noticed.has(o)) noticed.set(o, rng() < chance); return noticed.get(o); };
    for (const o of race.cars) {
      if (o === car || o.respawn > 0 || o.loc.route !== loc.route) continue;
      const closing = eye.speed - o.speed, ds = track.delta(loc.s, o.s) - Math.max(0, closing) * L.delay * (1 - L.guess); if (ds > 2 && ds < Math.min(view, 8 + closing * 1.8)) block(o.lat, 2.9, ds);
    }
    for (const w of dangers) {
      const h = race.hazards[w.h], to = track.delta(loc.s, w.i * main.ds); if (to < 0 || to > view) { noticed.delete(h); continue; }
      if (!(h.on > 0.2 || h.warn > 0.3) || !sees(h, L.dodge)) continue;
      const at = track.locate(h.x, h.z, { mi: w.i }, {}).lat; if (h.type === 'jet') block(Math.sign(at) * hw * 0.5, hw * 0.55, to); else block(at, (h.r || 2) + 2, to);
    }
    for (const o of solid) {
      const to = track.delta(loc.s, o.s); if (to < 2 || to > view * (o.r > 1 ? 1.9 : 1.4)) { if (to < 0 && to > -40) noticed.delete(o); continue; }
      if (!(o.ramp && me.ramp === o.ramp) && sees(o, 0.6 + 0.4 * L.dodge)) block(o.lat, o.r + 1.8, to);
    }
    if (!n) for (const p of race.pickups) {
      if (!p.live || p.route || (p.kind === 'crate' ? car.item : car.fuel > spec.tank * 0.85)) continue;
      const to = track.delta(loc.s, p.s); if (to > 12 && to < view * 0.9 && Math.abs(p.lat - lat) < 3.5) return p.lat;
    }
    let best = lat, low = 1e9;
    for (let k = 0; k <= 40; k++) {
      const x = k ? -hw + 1.2 + (2 * hw - 2.4) * (k - 1) / 39 : lat; let c = Math.abs(x - lat) + 0.25 * Math.abs(x - loc.lat); for (let j = 0; j < n; j++) if (x > blocks[j].lo && x < blocks[j].hi) c += 40 / (1 + blocks[j].to / 40); if (c < low) { low = c; best = x; }
    }
    return best;
  }

  // ---- feet ----

  function pedals(eye, loc) {
    const v = eye.speed, view = L.look * v, route = loc.route, along = route.closed ? loc.s : loc.along; let worst = 0, at = 0, over = 0;
    q.gas = true;
    for (let d = 4; d < view; d += 4) {
      const k = Math.abs(curvature(route, along, d)); if (k < 1 / 75) continue;
      const wide = (route.closed ? main.hw[Math.round(track.wrap(along + d) / main.ds) % main.n] : route.hw[0]) - 2, r = 1 / k + wide * (0.5 + 1.6 * L.inside);        // room on the road opens the bend up
      const safe = safeSpeed(r) * me.bendGuess, allowed = Math.sqrt(safe * safe + 2 * 24 * Math.max(0, d - v * L.delay)); if (v - allowed > over) { over = v - allowed; worst = safe; at = d; }
      const bend = Math.round(track.wrap(loc.s + d) / 60); if (Math.abs(me.bendAt - bend) > 1 && d > view * 0.4) { me.bendAt = bend; me.bendGuess = L.brave * Math.exp(rng.normal(0, 0.07)); me.bendBrake = rng() < L.brakes; }
    }
    if (loc.route !== main) for (const h of race.hazards) if (h.type === 'crusher' && (h.on > 0.15 || h.warn > 0.6)) {      // the jaws: wait for them if they were seen in time
      const d = (h.x - eye.x) * Math.sin(eye.yaw) + (h.z - eye.z) * Math.cos(eye.yaw); if (d > 0 && d < view && (noticed.has(h) ? noticed.get(h) : noticed.set(h, rng() < L.dodge).get(h))) { const allowed = Math.sqrt(2 * 26 * Math.max(0, d - 9 - v * L.delay)); if (v > allowed) { q.gas = false; q.brake = v > 1; return; } }
    } else if (h.type === 'crusher') noticed.delete(h);
    if (over > 1) { if (me.bendBrake && over > 3) { q.brake = true; q.gas = false; } else if (me.bendBrake || over > 6) q.gas = false; }
    me.slow = worst > 0; if (Math.abs(me.miss) > 1 && v > 26) { q.gas = false; q.brake = true; }
    const off = Math.abs(loc.lat) > loc.hw + 1 && me.pit < 0; if (off && Math.abs(me.miss) > 0.5 && v > 25) q.gas = false;
    if (me.pit >= 0) { const st = track.stations[me.pit], to = track.delta(loc.s, st.s + (car.station >= 0 ? -4 : -40)), aimV = car.station >= 0 ? 4 : name === 'first' ? 44 : name === 'casual' ? 36 : 30; if (v > Math.sqrt(aimV * aimV + 2 * 22 * Math.max(0, to - v * L.delay))) { q.gas = false; q.brake = v > aimV + 4; } }
    drifting(eye, loc);
  }
  function safeSpeed(r) { let v = 48; while (v > 14 && v / Math.min(fullLock(v), 50 / v) > r) v -= 1; return v; }

  function drifting(eye, loc) {
    if (loc.route !== main || me.pit >= 0 || !L.drift || car.surf === SURF.mud || inSwamp(loc.s)) { me.driftOn = false; return; }
    const k = curvature(main, loc.s, 14 + eye.speed * 0.25), bend = Math.round(loc.s / 80);
    if (!me.driftOn && Math.abs(k) > 1 / 70 && eye.speed > 32 && me.driftSeen !== bend) { me.driftSeen = bend; me.driftOn = rng() < L.drift; me.driftDir = Math.sign(k); }
    if (me.driftOn && (k * me.driftDir < 1 / 130 || q.steer * me.driftDir < -0.35 || eye.speed < 26)) me.driftOn = false;
    if (me.driftOn) { q.drift = true; q.brake = false; q.gas = true; if (!car.drift) q.steer = me.driftDir * Math.max(0.6, Math.abs(q.steer)); }
  }

  function fuelFoot(eye, loc) {
    if (car.limping) { if (!me.dry) me.shy = Math.min(0.5, me.shy + 0.18); me.dry = true; return; } me.dry = false;
    if (L.boost === 'never' || q.brake || me.pit >= 0 || car.finished || q.drift) { me.boostFor = 0; return; }
    let straight = true; const view = L.look * eye.speed; for (let d = 0; d < view; d += 6) if (Math.abs(curvature(loc.route, loc.route.closed ? loc.s : loc.along, d)) > (L.boost === 'greedy' ? 1 / 45 : 1 / 85)) { straight = false; break; }
    const left = race.laps * track.L - car.progress, toPump = Math.min(left, car.nextPump.dist), full = car.fuel / spec.tank; let ok = straight;
    if (L.boost === 'greedy') ok &&= full > 0.04 + me.shy; else if (L.boost === 'straight') ok &&= full > 0.22 && car.fuel > needs(toPump) * 1.1; else ok &&= car.fuel > needs(toPump) * 1.12 + 2 && car.hold < 1.3 && !inSwamp(loc.s);
    me.boostWait -= 1 / FPS; if (!ok) { me.boostFor = 0; if (me.boostWait < 0.15) me.boostWait = rng.range(0.15, 0.4); return; }
    if (me.boostWait > 0) return;
    if (me.boostFor <= 0) me.boostFor = L.boost === 'greedy' ? rng.range(1.5, 5) : L.boost === 'straight' ? rng.range(0.8, 2.4) : rng.range(0.7, 1.3);
    q.boost = true; me.boostFor -= 1 / FPS; if (me.boostFor <= 0) me.boostWait = L.boost === 'greedy' ? rng.range(0.3, 1.5) * (1 + 3 * me.shy) : L.boost === 'straight' ? rng.range(1, 4) : rng.range(1.4, 3);
  }

  function toys() {
    if (!car.item) { me.itemAt = race.time + rng.range(1, 9) / Math.max(0.3, L.items); return; }
    if (race.time < me.itemAt) return;
    if (car.item === 'harpoon' && rng() < L.items && !race.aimTarget(car) && race.time < me.itemAt + 15) return;
    if (car.item === 'oil' && rng() < L.items && !race.cars.some((o) => { const d = track.delta(o.s, car.s); return o !== car && d > 5 && d < 30; }) && race.time < me.itemAt + 15) return;
    if (car.item === 'ether' && me.slow) return; q.item = true;
  }

  // Against a wall: about a second of pushing, then backwards with the wheel turned, and after three of those the reset button.
  function escape(eye) {
    if (car.pumping || car.spin > 0 || car.station >= 0) { me.stuck = 0; return false; }
    if (me.back > 0) { me.back -= 1 / FPS; q.brake = true; q.gas = false; q.steer = me.backSteer; me.stuck = 0; return true; }
    if (eye.speed > 14) me.failed = 0;
    me.stuck = Math.abs(eye.v) < 3 ? me.stuck + 1 / FPS : 0; if (me.stuck < 0.9 + 3 * L.delay) return false;
    if (me.failed >= 3) { q.reset = true; if (me.stuck > 2.6) me.failed = me.stuck = 0; return true; }
    me.failed++; me.back = 0.8; me.backSteer = Math.sign(me.miss) || 1; return false;
  }
}

// Solid round things within a few metres of the road, and the ramps on it: { s, lat, r }.
const lists = new WeakMap();
function thingsBesideRoad(track, terrain) {
  let list = lists.get(terrain); if (list) return list; list = []; const loc = {};
  for (const c of terrain.colliders) if (c.type === 'circle' && c.r > 0.15 && terrain.edge(c.x, c.z) < 5) { track.locate(c.x, c.z, null, loc); if (loc.route === track.main) list.push({ s: loc.s, lat: loc.lat, r: c.r }); }
  for (const r of terrain.ramps) { const p = track.at(r.s, r.lat); if (Math.hypot(p.x - r.lipX, p.z - r.lipZ) < 2) for (let d = 0; d <= r.len; d += 5) list.push({ s: r.s - r.len + d, lat: r.lat, r: r.hw, ramp: r }); }
  lists.set(terrain, list); return list;
}

// ---- races ----

/** One race of a person against the AI. Returns plain numbers. */
export function humanRace({ track, terrain }, line, { level, device, difficulty, seed, carId, laps = 3, solo = false, boost }) {
  const rng = createRng(seed * 31 + 5), pool = rng.shuffle(CAR_IDS.filter((c) => c !== carId)), entrants = [];
  if (!solo) for (let i = 0; i < 7; i++) entrants.push({ carId: [...pool, ...CAR_IDS][i], human: -1, name: `ai${i}`, color: '#888' });
  entrants.push({ carId, human: 0, name: level, color: '#fff' });
  const race = createRace({ track, terrain, entrants, laps, difficulty, seed }), car = race.cars.at(-1), person = createPerson({ race, car, line, level, device, seed, boost });
  const bins = Math.ceil(track.L / BIN), time = new Float64Array(bins), n = () => new Float64Array(bins), hits = n(), offAt = n(), stuckAt = n(), respawnAt = n(), launchAt = n(), out = { wall: 0, prop: 0, car: 0, hazard: 0, rammed: 0, slicked: 0, hooked: 0 }, force = { wall: 0, prop: 0, car: 0, hazard: 0 };
  let off = 0, stuck = 0, longest = 0, still = 0, spun = 0; const inputs = [null, null, null, null], places = [];
  while (race.phase !== 'over' && race.time < 600 && !car.finished) {
    inputs[0] = person(1 / 120); race.tick(inputs); const b = Math.floor(car.s / BIN) % bins, dt = 1 / 120;
    if (race.time > 0 && !car.finished) {
      if (!car.pumping && car.station < 0) time[b] += dt;
      const lost = car.loc.d > car.loc.hw + 1 && car.station < 0 && !nearPump(track, car.s, car.lat); if (lost) { off += dt; offAt[b] += dt; }
      if (car.spin > 0) spun += dt;
      if (car.speed < 4 && !car.pumping && car.station < 0 && car.respawn <= 0 && race.time > 2.5) { stuck += dt; stuckAt[b] += dt; still += dt; longest = Math.max(longest, still); } else still = 0;
    }
    for (const e of race.drainEvents()) {
      if (e.t === 'lap' && e.car === car.i) places.push(car.pos);
      if (e.car !== car.i) continue;
      if (e.t === 'hit' && e.force > 5) { out[e.with]++; force[e.with] += e.force; if (e.with !== 'car') hits[b] += 1; }
      if (e.t === 'hit' && e.with === 'car' && e.force > 5) { const o = race.cars.filter((c) => c !== car).sort((p, q) => Math.hypot(p.x - car.x, p.z - car.z) - Math.hypot(q.x - car.x, q.z - car.z))[0]; if (o && (o.x - car.x) * Math.sin(car.yaw) + (o.z - car.z) * Math.cos(car.yaw) < -1.2) out.rammed++; }
      if (e.t === 'respawn') respawnAt[b]++; if (e.t === 'launch') launchAt[b]++; if (e.t === 'slicked') out.slicked++; if (e.t === 'harpoonHit') out.hooked++;
    }
  }
  const st = car.stats, ai = race.cars.filter((c) => c.human < 0).map((c) => (c.finished ? c.finishTime : race.time + (laps * track.L - c.progress) / 42)).sort((x, y) => x - y);
  return { level, device, difficulty, seed, carId, pos: car.pos, finished: car.finished, time: car.finished ? car.finishTime : race.time, laps: car.lapTimes, places, ai: [ai[0] ?? 0, ai[3] ?? 0, ai[6] ?? 0], hits: out, force, off, stuck, longest, spun, respawns: st.respawns, limp: st.limpTime, dry: car.finished && car.fuel <= 0, boost: st.boostTime, stops: st.stops, tries: person.me.tries, missed: person.me.missed, pump: st.pumpTime, lane: st.laneTime, air: st.airTime,
    bins: { time: [...time], hits: [...hits], off: [...offAt], stuck: [...stuckAt], respawn: [...respawnAt], launch: [...launchAt] } };
}
const nearPump = (track, s, lat) => track.stations.some((st) => Math.abs(track.delta(st.s, s)) < 60 && lat < 0 && lat > st.latOut - 3);

// ---- command line ----

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; }, has = (name) => process.argv.includes(`--${name}`);
const mean = (l) => l.reduce((x, y) => x + y, 0) / (l.length || 1), F = (v, k = 1) => v.toFixed(k), pad = (v, n) => String(v).padStart(n);

function runAll(jobs, threads, tune) {
  return new Promise((resolve, reject) => {
    const out = new Array(jobs.length); let next = 0, done = 0;
    for (let k = 0; k < threads; k++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { human: true, numbers: tune } }); let mine = -1;
      w.on('error', reject);
      w.on('message', (m) => { if (m !== 'ready') { out[mine] = m; if (++done === jobs.length) resolve(out); } if (next < jobs.length) { mine = next++; w.postMessage(jobs[mine]); } else w.postMessage(null); });
    }
  });
}

function table(results) {
  console.log('level   input diff      n  place (1st 2nd 3-5 6-8)      time  best lap  off s  wall prop  car (behind) haz  resp stuck long  boost stops missed/tries  limp  dry');
  const groups = {}; for (const r of results) (groups[`${r.level.padEnd(7)} ${r.device.padEnd(5)} ${r.difficulty.padEnd(7)}`] ||= []).push(r);
  for (const [k, l] of Object.entries(groups)) {
    const m = (f, d = 1) => F(mean(l.map(f)), d), count = (f) => l.filter(f).length;
    console.log(`${k}${pad(l.length, 3)}  ${pad(m((r) => r.pos), 4)}  (${pad(count((r) => r.pos === 1), 2)} ${pad(count((r) => r.pos === 2), 2)} ${pad(count((r) => r.pos > 2 && r.pos < 6), 2)} ${pad(count((r) => r.pos > 5), 2)})  ${pad(m((r) => r.time), 9)}${pad(m((r) => Math.min(...r.laps)), 9)}${pad(m((r) => r.off), 8)}${pad(m((r) => r.hits.wall), 6)}${pad(m((r) => r.hits.prop), 5)}${pad(m((r) => r.hits.car), 6)} ${pad(m((r) => r.hits.rammed), 5)}${pad(m((r) => r.hits.hazard), 8)}${pad(m((r) => r.respawns), 6)}${pad(m((r) => r.stuck), 6)}${pad(F(Math.max(...l.map((r) => r.longest))), 5)}${pad(m((r) => r.boost, 0), 7)}${pad(m((r) => r.stops), 6)}${pad(`${m((r) => r.missed)}/${m((r) => r.tries)}`, 11)}${pad(m((r) => r.limp), 9)}${pad(count((r) => r.dry), 4)}${count((r) => !r.finished) ? `  unfinished ${count((r) => !r.finished)}` : ''}`);
  }
}

// Seconds lost per place against a car that holds the ideal line, with what happened there. Neighbouring bins are joined into one spot.
function spots(results, track, line, count) {
  const bins = Math.ceil(track.L / BIN), ideal = {}, sum = (key) => { const a = new Float64Array(bins); for (const r of results) r.bins[key].forEach((v, i) => { a[i] += v / 3; }); return a.map((v) => v / results.length); };
  for (const id of CAR_IDS) { const p = speedProfile(line.main, id), t = new Float64Array(bins); for (let i = 0; i < line.main.n; i++) t[Math.floor(i * track.ds / BIN) % bins] += (line.main.len / line.main.n) / Math.min(p.limit[i], p.cap[i]); ideal[id] = t; }
  const best = new Float64Array(bins); for (const r of results) ideal[r.carId].forEach((v, i) => { best[i] += v / results.length; });
  const time = sum('time'), hits = sum('hits'), off = sum('off'), stuck = sum('stuck'), resp = sum('respawn'), air = sum('launch'), rows = [];
  for (let i = 0; i < bins; i += 2) { const j = Math.min(i + 1, bins - 1), two = (a) => a[i] + a[j]; rows.push({ s: i * BIN, lost: two(time) - two(best), hits: two(hits), off: two(off), stuck: two(stuck), resp: two(resp), air: two(air) }); }
  console.log(`\nper lap and 40 m of road, ${results.length} races:   s     zone       lost s  hits  off s  stuck  resp  launches`);
  for (const r of rows.sort((x, y) => y.lost + y.hits * 0.4 - x.lost - x.hits * 0.4).slice(0, count)) console.log(`${' '.repeat(40)}${pad(r.s, 5)}  ${track.zoneAt(r.s + 20).padEnd(10)}${pad(F(r.lost, 2), 7)}${pad(F(r.hits, 2), 6)}${pad(F(r.off, 2), 7)}${pad(F(r.stuck, 2), 7)}${pad(F(r.resp, 2), 6)}${pad(F(r.air, 2), 8)}`);
}

async function main() {
  const pick = (name, all) => (arg(name) ? arg(name).split(',') : all), n = +arg('races', 6), seed = +arg('seed', 1), jobs = [];
  for (const level of pick('level', Object.keys(LEVELS))) for (const difficulty of pick('difficulty', has('solo') ? ['normal'] : ['easy', 'normal', 'hard'])) for (const device of pick('input', ['keys', 'phone']))
    for (let k = 0; k < n; k++) jobs.push({ level, device, difficulty, seed: seed + k, carId: arg('car') ?? CAR_IDS[(seed + k) % CAR_IDS.length], laps: +arg('laps', 3), solo: has('solo'), boost: arg('boost') });
  const t0 = performance.now(), results = await runAll(jobs, Math.min(jobs.length, +arg('workers', 8)), JSON.parse(arg('tune', '{}')));
  table(results);
  if (has('spots')) { const { track, terrain } = world(); spots(results, track, createLine(track, terrain), +arg('spots', 20) || 20); }
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(results));
  console.log(`\n${jobs.length} races, wall ${F((performance.now() - t0) / 1000)} s`);
}

if (!isMainThread && workerData?.human) {
  Object.assign(TUNE, workerData.numbers);
  const w = world(), line = createLine(w.track, w.terrain);
  parentPort.on('message', (job) => { if (!job) process.exit(0); parentPort.postMessage(humanRace(w, line, job)); });
  parentPort.postMessage('ready');
} else if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) await main();
