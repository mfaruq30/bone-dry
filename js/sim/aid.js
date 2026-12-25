// A hand on the wheel for people, never for the AI. Two things, both felt more than seen:
//   road   when the car is about to run off, the wheel leans back towards the road, and hands off the wheel it follows the road's direction
//          (Easy a lot, Normal a little, Hard not at all)
//   pumps  hug the left edge at a station and the car is drawn into the lane; let go of the gas there and it stops by itself;
//          on the gas again it is led back onto the road (always)
import { LANE } from './track.js';
import { clamp } from './noise.js';
import { fullLock } from './line.js';

/** wheel = largest push towards the road (1 = full lock), follow = the same with hands off, foot = also lift the player's foot when a bend is lost anyway. */
export const AID = { easy: { wheel: 0.65, follow: 0.4, foot: true }, normal: { wheel: 0.35, follow: 0.25, foot: false }, hard: { wheel: 0, follow: 0, foot: false } };
const AHEAD = 0.6, EDGE = 1.6;                    // seconds looked ahead; metres from the road edge where it begins to care
const DRAW = { before: 40, after: 50, grab: 3.5, wheel: 0.75 };        // metres before and after the lane, metres from the left road edge, share of the wheel

/**
 * @param {object} track      from createTrack()
 * @param {string} difficulty 'easy' | 'normal' | 'hard'
 * @returns {(car: object, q: object) => void} changes the player's input `q` for this tick
 */
export function createAid(track, difficulty) {
  const { wheel, follow, foot } = AID[difficulty] || AID.normal, main = track.main, p = {};
  // Metres to the right of the route's middle after `t` seconds on the arc the car is on now, and how wide the road is there.
  function later(car, t) {
    const r = car.loc.route, turn = clamp(Math.atan2(Math.sin(car.yaw - car.prev.yaw), Math.cos(car.yaw - car.prev.yaw)) * 120, -1.6, 1.6), h = Math.atan2(car.vx, car.vz) + turn * t / 2;
    const x = car.x + Math.sin(h) * car.speed * t, z = car.z + Math.cos(h) * car.speed * t, k = car.loc.i + Math.round(car.speed * t / r.ds), i = r.closed ? k % r.n : Math.min(r.n - 1, k);
    p.lat = -(x - r.x[i]) * r.tz[i] + (z - r.z[i]) * r.tx[i]; p.hw = r.hw[i]; return p;
  }

  // Near a station or a side road the driver may be on the way over there.
  function choice(car) {
    if (car.loc.route !== main) return false;
    return car.nextPump.dist < 150 || track.shortcuts.some((r) => { const past = track.delta(r.s0, car.s); return past > -45 && past < 45; });
  }

  function road(car, q) {
    const loc = car.loc;
    if (Math.abs(q.steer) < 0.15 && !q.drift && Math.abs(loc.lat) < loc.hw + 3 && !choice(car)) {
      const r = loc.route, k = loc.i + Math.round(car.speed * 0.35 / r.ds), i = r.closed ? k % r.n : Math.min(r.n - 1, k), e = Math.atan2(r.tx[i], r.tz[i]) - Math.atan2(car.vx, car.vz);
      q.steer = clamp(q.steer - Math.atan2(Math.sin(e), Math.cos(e)) * 2.2, -follow, follow);
    }
    const out = later(car, AHEAD), over = Math.abs(out.lat) - (out.hw - EDGE), side = Math.sign(out.lat);
    if (over <= 0) return;
    if (loc.route === main) {                                                     // steering for a side road or for the pumps is not a mistake
      if (side < 0 && car.nextPump.dist < 150 && q.steer < 0.1) return;
      for (const r of track.shortcuts) { const past = track.delta(r.s0, car.s); if (past > -45 && past < 70 && q.steer * side > 0.4) return; }
    }
    q.steer = clamp(q.steer - side * Math.min(wheel, over * 0.22), -1, 1);
    if (foot && over > 1.5 && car.speed > 26) { q.boost = false; q.throttle *= 1 - 0.8 * clamp((over - 1.5) / 3, 0, 1); }
  }

  // Leans the wheel towards a spot `reach` metres on, `lat` metres right of the road's middle.
  function draw(car, q, reach, lat, share) {
    const at = track.at(car.s + reach, lat, undefined, p), e = Math.atan2(at.x - car.x, at.z - car.z) - car.yaw, miss = Math.atan2(Math.sin(e), Math.cos(e));
    if (car.speed > 4) q.steer = clamp(q.steer * (1 - share) + share * clamp(-2 * Math.sin(miss) / reach * car.speed / fullLock(car.speed), -1, 1), -1, 1);
  }

  // True while the car is at a station, on the lane's side, and its driver is not steering away.
  function pumps(car, q) {
    if (car.loc.route !== main || car.lat > DRAW.grab - car.loc.hw) return false;
    let st = null, to = 0; for (const o of track.stations) { to = track.delta(car.s, o.s); if (to < LANE.half + DRAW.before && to > -LANE.half - DRAW.after) { st = o; break; } }
    if (!st || q.steer > 0.3) return false;
    const inLane = car.station >= 0, going = q.throttle > 0.05 && !q.brake;
    if (going && (to < -12 || (inLane && car.fuel > car.tank * 0.97))) {               // fuelled up: back onto the road, unless the driver has other plans
      if (car.lat > -car.loc.hw || q.steer < -0.3) return false;
      draw(car, q, 12 + 0.6 * car.speed, 4 - car.loc.hw, DRAW.wheel); return true;
    }
    if (!inLane && (to < 0 || !(q.brake || q.steer < -0.2 || car.lat < -car.loc.hw))) return false;
    if (!(inLane && going && car.speed < 12)) draw(car, q, 6 + 0.4 * car.speed, st.lane, DRAW.wheel);
    if (inLane && q.throttle < 0.05 && !q.brake) q.brake = 0.7;
    return true;
  }

  return (car, q) => {
    if (car.finished || car.spin > 0 || car.respawn > 0 || !car.loc) return;
    if (pumps(car, q)) return;
    if (wheel && car.grounded && car.v > 14) road(car, q);
  };
}
