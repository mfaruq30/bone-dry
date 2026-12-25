// Fuel rules as pure functions: litres in, litres out. The race owns the state (fuel, timers); nothing here remembers anything.
// Numbers: docs/research/cars.md section 4 and the table in docs/CONTRACT.md. `car` is an entry of CARS.

export const FUEL = {
  idle: 0.2,              // share of cruise burn with the foot off the gas
  rampRate: 0.35, rampMax: 2.5,      // boost burns faster the longer it is held: x1 at once, x2.5 after 4.3 s
  draftSave: 0.35,        // share of cruise burn a slipstream takes off
  weight: 0.8,            // kg per litre
  pumpRate: 20, latch: 0.5,          // L/s, and the seconds before the hose flows
  pumpSpeed: 3, laneSpeed: 20,       // m/s: slow enough to pump; the pit lane limit
  low: 0.2,               // the lamp. At a fifth of a tank every car can still cruise the longest gap between pumps
  towAfter: 8, towLitres: 6,         // seconds of limping, then a one-off splash per lap
  cruiseShare: 0.88,      // average speed over a clean lap as a share of top speed
  floodShare: 0.04,       // of the tank, lost to a flooded start
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Litres per second on the gas pedal alone. */
export function cruiseBurn(car, speed, throttle = 1, drafting = false) {
  const load = FUEL.idle + (1 - FUEL.idle) * clamp(throttle, 0, 1) * Math.min(1, Math.max(0, speed) / car.top + 0.25);
  return car.burn * load * (drafting ? 1 - FUEL.draftSave : 1);
}

/** Extra litres per second while a fuel boost is held. `hold` = seconds held so far (kart.hold). */
export function boostBurn(car, hold) {
  return car.boostBurn * Math.min(FUEL.rampMax, 1 + FUEL.rampRate * Math.max(0, hold));
}

/** Total litres per second for a CarState. Only the 'fuel' boost drinks: mini-turbos, pads and ether are free. */
export function burnRate(car, state) {
  return cruiseBurn(car, state.speed, state.throttle, state.drafting) + (state.boostKind === 'fuel' ? boostBurn(car, state.hold) : 0);
}

/** Fuel left after dt seconds. Never below zero. */
export function burn(car, fuel, state, dt) {
  return Math.max(0, fuel - burnRate(car, state) * dt);
}

/** Acceleration divisor for the fuel on board (mods.massMul): 1 empty, 1.02 to 1.04 full. */
export function massMul(car, fuel) {
  return 1 + FUEL.weight * Math.max(0, fuel) / car.mass;
}

/** May the hose run? In the lane, nearly stopped, and either off the gas or holding the brake (phones have automatic gas). */
export function canPump(inLane, speed, throttle, brake) {
  return inLane && Math.abs(speed) < FUEL.pumpSpeed && (throttle < 0.05 || brake > 0.05);
}

/** Fuel after dt at the pump. `latched` = seconds canPump() had been true before this tick; the first half second only connects the hose. */
export function pump(fuel, tank, latched, dt) {
  const flowing = clamp(latched + dt - FUEL.latch, 0, dt);
  return Math.max(fuel, Math.min(tank, fuel + FUEL.pumpRate * flowing));
}

/** Seconds at the pump to take on some litres. */
export function pumpSeconds(litres) { return litres > 0 ? FUEL.latch + litres / FUEL.pumpRate : 0; }

/** Dry tank: mods.limp. */
export function isLimping(fuel) { return fuel <= 0; }

/** Litres the tow truck brings now: 0, or the splash once a car has limped long enough and has not had one this lap. */
export function towSplash(limpedSeconds, towedThisLap) {
  return !towedThisLap && limpedSeconds >= FUEL.towAfter ? FUEL.towLitres : 0;
}

/** Low-fuel lamp. */
export function isLow(fuel, tank) { return fuel < tank * FUEL.low; }

/** Litres to cover a distance without boosting. Pass a measured average speed once a car has one. */
export function litresFor(car, metres, averageSpeed = car.top * FUEL.cruiseShare) {
  return metres > 0 ? metres / averageSpeed * cruiseBurn(car, averageSpeed) : 0;
}

/** Litres to reach the next pump, or the flag if that comes first. */
export function needNext(car, toPump, toFinish, averageSpeed) { return litresFor(car, Math.min(toPump, toFinish), averageSpeed); }

/** Litres to reach the flag without stopping. */
export function needFinish(car, toFinish, averageSpeed) { return litresFor(car, toFinish, averageSpeed); }

/**
 * What the start is worth. Rev on "1": the closer to one second before GO, the better. Revving too early floods the engine.
 * @param {number|null} pressedAt  when the gas went down, seconds relative to GO (negative = before); null = not held at GO
 * @param {number} tank            litres, to size the flooding loss
 * @returns {{ kind: 'perfect'|'good'|'ok'|'flooded'|'none', boost: number, stall: number, litres: number }}
 *   boost: seconds for grantBoost(); stall: seconds without engine; litres: to subtract from the tank
 */
export function rocketStart(pressedAt, tank = 60) {
  if (pressedAt === null || pressedAt === undefined || pressedAt > 0) return { kind: 'none', boost: 0, stall: 0, litres: 0 };
  if (pressedAt < -1.75) return { kind: 'flooded', boost: 0, stall: 0.7, litres: tank * FUEL.floodShare };
  const error = Math.abs(pressedAt + 1) - 1e-9;       // the window edges count as inside
  if (error <= 0.15) return { kind: 'perfect', boost: 1.4, stall: 0, litres: 0 };
  if (error <= 0.45) return { kind: 'good', boost: 0.7, stall: 0, litres: 0 };
  return { kind: 'ok', boost: 0, stall: 0, litres: 0 };
}
