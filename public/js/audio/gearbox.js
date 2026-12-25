// Turns a CarState into engine revs and load. Theatre, not physics: the sim has no gearbox.
import { ENGINES } from './engine-voice.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export const newBox = (id) => ({ spec: ENGINES[id] || ENGINES.kingsnake, gear: 0, cut: 0, hold: 0, rpm: (ENGINES[id] || ENGINES.kingsnake).idle, load: 0, v: 0, acc: 0, shifted: false });

/** Advance one frame. `box.rpm`, `box.load`, `box.cut` and `box.shifted` hold the result. */
export function stepBox(box, car, dt) {
  const e = box.spec, G = e.gears, top = G.length - 2, s = Math.max(0, Math.abs(car.v) / (car.top || 48)), air = !car.grounded;
  box.shifted = false; box.cut = Math.max(0, box.cut - dt); box.hold = Math.max(0, box.hold - dt);
  if (!air && box.hold === 0) {
    if (box.gear < top && s > G[box.gear + 1]) { box.gear++; box.cut = 0.075; box.hold = 0.22; box.shifted = true; }
    else if (box.gear > 0 && s < G[box.gear] - 0.045) { box.gear--; box.hold = 0.12; box.shifted = true; }
  }
  const g = box.gear, f = clamp((s - G[g]) / (G[g + 1] - G[g]), 0, 1.08);
  let rpm = (g ? e.low : e.idle) + (e.red - (g ? e.low : e.idle)) * f ** 0.92;
  const free = clamp(1 - s / 0.1, 0, 1) * (car.throttle || 0);                       // on the grid the clutch is in: the throttle revs it
  rpm = Math.max(rpm, e.idle + (e.red - e.idle) * 0.72 * free);
  if (car.boosting) rpm += (e.red - e.idle) * 0.07;
  if (car.drift) rpm += (e.red - e.idle) * (0.05 + 0.03 * (car.driftTier || 0));       // wheels spin faster than the road
  if (air) rpm += (e.red - e.idle) * 0.2 * (car.throttle || 0);                        // nothing to push against
  if (car.limping) rpm = Math.min(rpm, e.idle + (e.red - e.idle) * 0.42);
  if (car.pumping || car.respawn > 0) rpm = e.idle;
  rpm = Math.min(rpm, e.red * 1.08);
  const rate = (rpm > box.rpm ? 11 : 6) * e.inertia ** 0.5;
  box.rpm += (rpm - box.rpm) * (1 - Math.exp(-dt * (box.cut ? 26 : rate)));

  // Full throttle at a steady speed is not hard work: settle down so cruising does not tire the ear.
  if (dt > 0) box.acc += ((car.v - box.v) / dt - box.acc) * (1 - Math.exp(-dt * 5)); box.v = car.v;
  let load = (car.throttle || 0) * (0.5 + 0.5 * clamp(box.acc / 7, 0, 1));
  if (car.boosting) load = 1; if (car.drift) load = Math.max(load, 0.75 * (car.throttle || 0));
  if (air) load *= 0.7; if (car.limping) load = 0.45 * (car.throttle || 0); if (car.pumping || car.respawn > 0) load = 0;
  box.load += (Math.max(0.04, load) - box.load) * (1 - Math.exp(-dt * 14));
  return box;
}
