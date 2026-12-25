// The driving model. Kinematic contact: the car is glued to a plane through four ground samples and leaves it only when
// the ground falls away faster than gravity plus downforce can follow. Yaw is a number and up is a vector, so a car can
// never roll over. Everything here is plain arithmetic on one object per car; nothing is allocated per tick except events.
// Numbers and reasons: docs/research/physics.md.
import { CARS } from './cars.js';
import { SURF, SURFACES } from './surfaces.js';
import { WATER_Y } from './track.js';

/** Every tunable that is not per car (cars.js) or per surface (surfaces.js). Metres, seconds, radians. */
export const TUNE = {
  gravity: 28,            // m/s2. Heavy, as the genre expects: jumps are long but never floaty
  downforce: 18,          // m/s2 of extra glue on the ground; sets how sharp a crest launches a car
  maxFall: 55,
  maxSpeed: 72,           // hard clamp
  slopeForce: 0.4,        // share of gravity that pulls along a slope; full gravity would stop cars on the hills

  minAccel: 1.2,          // keeps the top speed reachable in finite time
  brake: 34, reverseAccel: 12, reverseTop: 14,
  reverseDelay: 0.12,     // brake must be held this long at a standstill before the car backs up
  reverseDelayGas: 0.5,   // the same while the gas is also down (phones have automatic gas)
  dragLinear: 0.05, dragSquare: 0.0009,
  limpTop: 0.45, limpAccel: 0.6,
  limiterBrake: 28,       // how hard mods.maxSpeed (pit lane) pulls a fast car down

  steerIn: 9, steerOut: 15,         // steering speed, full locks per second. Slower costs keyboard players time and crashes (tools/human-sim.mjs --tune)
  gripReserve: 0.9, driftReserve: 1.05,   // turn rate may use this share of the grip, or the car spins by itself
  cornerKeep: 0.85,                 // share of the speed lost to sideways grip that is handed back
  edgePull: 0.06,                   // rad/s towards the draggier side when the wheels are on different ground

  hop: 3.8, hopTurn: 1.6,           // m/s up: 0.26 m, 0.27 s. The nose swings faster in a hop, so the car lands already sliding
  driftSteer: 0.3, driftMin: 0.5, driftStop: 0.4,   // stick needed; share of top speed to start and to hold
  driftSlip: 0.42,                  // rad between nose and travel that a drift settles towards
  driftAir: 0.25,                   // a drift survives air shorter than this
  tier1: 0.9, tier2: 1.9,           // charge seconds
  miniAccel: 12, mini1: [1.18, 0.6], mini2: [1.22, 1.2],   // [cap multiplier, seconds]

  boostSoft: 0.35,                  // boost cap = top * (0.35 + 0.65 * surface cap) * boostMul
  punchAccel: 36, punchTime: 0.12, punchRest: 1.0,          // the kick when a rested boost lights...
  punchRepay: 5,                    // ...is borrowed speed, paid back over the next second. Tapping then buys as much time per litre as holding 1 s
  airBoost: 0.4,                    // share of boost thrust that works in the air

  coyote: 0.10,                     // still counts as on the ground this long after leaving it
  buffer: 0.12,                     // a drift press this long before touchdown still hops
  trickBefore: 0.30, trickAfter: 0.17, trickAir: 0.6,
  trickShort: [1.18, 0.7], trickLong: [1.18, 1.2], trickLongAir: 1.3,
  hardLanding: 22, landingLoss: 0.02, landingLossMax: 0.15,
  airYaw: 1.0, airYawFull: 0.5, airYawEnd: 1.17, airTurn: 0.35, airPitch: 0.15,

  spinTime: 0.9, spinDrag: 13, spinCounter: 0.7,
  steepStart: 0.85, steepEnd: 0.66, cliff: 0.6,   // normal.y: tyres start to slip, have no hold, slope acts as a wall
  steepDrag: 24,                    // m/s2 lost while scrabbling up such a slope

  wallPivot: 2.0,                   // rad/s: a car pressed against a wall can always turn away from it
  wallBounce: 0.30, bounceFrom: 6, wallLoss: 0.5, wallTurn: 0.08,   // a wall turns the car along itself; the share of speed it takes grows with the square of how head-on it was
  scrapeDrag: 6,                    // m/s2 while touching a wall: leaning on one is slower than steering
  thin: 1.6, thinLoss: 0.28,        // posts, drums and trees up to this radius shoulder a car aside, and cost at most this share of its speed (thick ones a little more)
  cancelDrift: 4,                   // a wall hit harder than this ends a drift
  carBounce: 0.35, carShoveMax: 26, ram: 1.3, clearance: 1.6,
  swayKick: 0.28, swayMax: 4, swaySpring: 60, swayDamp: 8,       // a shove makes the tail wag; the path is not touched
};

const HALF_BASE = 1.3, HALF_TRACK = 0.9;             // where the four ground samples are

// Collision circles along each car's length: [radius, offsets]. cars.md section 5.
const BODY = {
  kingsnake: [1.05, [1.30, -1.30]], thornback: [1.15, [1.00, -1.00]], motherlode: [1.20, [1.95, 0, -1.95]],
  blacklung: [1.05, [1.35, -1.35]], wishbone: [1.00, [0.95, -0.95]], oxcart: [1.30, [1.25, -1.25]],
};

// Highest turn rate by speed: [m/s, rad/s]
const TURN = [[0, 0], [5, 1.5], [15, 1.9], [30, 1.45], [48, 1.05], [72, 0.80]];
const turnRate = (v) => {
  for (let i = 1; i < TURN.length; i++) if (v <= TURN[i][0]) { const a = TURN[i - 1], b = TURN[i]; return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); }
  return TURN[TURN.length - 1][1];
};
const TURN_AT_TOP = turnRate(48);

// Salt lets go of the tyres slowly: the car keeps gliding for a third of a second after the wheel is straight.
const SURFACE = SURFACES;
const FILM = { cap: 0.90, trac: 0.80, over: 1.2, roll: 5.0, k: 5.5, aLat: 42 };   // a puddle; water gets heavier with depth from here
const FORD_DEPTH = 0.5, DEEP_DEPTH = 1.0;                                        // depth at which the 'water' and 'deep' rows apply
const FIELDS = ['cap', 'trac', 'over', 'roll', 'k', 'aLat'];

const NO_MODS = Object.freeze({ capMul: 1, accelMul: 1, gripMul: 1, boost: null, limp: false, massMul: 1 });

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const finite = (x, a, b) => clamp(+x || 0, a, b);     // undefined, null and NaN become 0

// ---- scratch, reused by every car ----
const I = { throttle: 0, brake: 0, steer: 0, pitch: 0, drift: false, gasHeld: false };   // cleaned input
const G = { cap: 1, trac: 1, over: 1, roll: 4, k: 9, aLat: 60, pull: 0 };          // the ground under this car, averaged over the wheels
const F = { x: 0, y: 0, z: 1 }, R = { x: -1, y: 0, z: 0 };                       // forward and right along the ground
const plane = { h: 0, nx: 0, ny: 1, nz: 0 };
const wet = { ...FILM };
const near = [];
const wheelX = [0, 0, 0, 0], wheelZ = [0, 0, 0, 0];                              // front left, front right, rear left, rear right

/**
 * The physics half of a CarState. `ev` collects events ({ type, car, ... }); the race reads and empties it.
 * Besides the contract fields: `mass` (kg with fuel), `depth` (m of water), `scrape` (m/s along a wall being touched, else 0),
 * `trick` (true while a trick is in the air), `wheelSurf` (surface id under each wheel: FL, FR, RL, RR).
 */
export function createKart(carId) {
  const car = CARS[carId];
  if (!car) throw new Error(`unknown car: ${carId}`);
  const [radius, offsets] = BODY[carId];
  return {
    i: -1, id: carId, top: car.top, mass: car.mass,
    x: 0, y: 0, z: 0, yaw: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0,
    v: 0, speed: 0, steer: 0, throttle: 0, braking: false,
    boosting: false, boostKind: null, hold: 0,
    drift: 0, driftTier: 0, slip: 0,
    grounded: true, airTime: 0, surf: SURF.tar, susp: 0, impact: 0, spin: 0,
    depth: 0, scrape: 0, trick: false, wheelSurf: [0, 0, 0, 0],
    ev: [],
    prev: { x: 0, y: 0, z: 0, yaw: 0, nx: 0, ny: 1, nz: 0, susp: 0 },
    ph: {                                   // private to this file
      car, radius, offsets, reach: radius + Math.max(...offsets),
      heft: clamp((1500 / car.mass) ** 0.15, 0.85, 1.14),        // heavy cars answer the wheel a little later
      nx: 0, ny: 1, nz: 0,                                       // true ground normal; the public one is smoothed for the eye
      contact: true, hopping: false, hopDir: 0, launched: false,
      driftHeld: false, buffer: 0, trickArm: 0,
      slide: 0, charge: 0,                                       // current drift angle, drift charge
      turbo: 0, turboMul: 1, turboKind: 'mini', punch: 0, debt: 0, rested: 9,
      reverseWait: 0, backing: false, spinFull: 1, spinDir: 1, spinFrom: 0, heading: 0,
      suspV: 0, wet: false, splashWait: 0, sinceLand: 9, hitWait: 0, postWait: 0, hitForce: 0, touch: 0, cap: 1,
      sway: 0, swayV: 0,                                         // nose angle and rate left over from being shoved
    },
  };
}

/** Puts a car somewhere, at rest or rolling, and forgets drift, boost, air and spin. For the grid and for respawns. */
export function placeKart(kart, x, y, z, yaw, speed = 0) {
  const ph = kart.ph;
  kart.x = x; kart.y = y; kart.z = z; kart.yaw = yaw; kart.nx = 0; kart.ny = 1; kart.nz = 0;
  kart.vx = Math.sin(yaw) * speed; kart.vy = 0; kart.vz = Math.cos(yaw) * speed; kart.v = speed; kart.speed = Math.abs(speed);
  kart.steer = 0; kart.drift = 0; kart.driftTier = 0; kart.slip = 0; kart.spin = 0; kart.boosting = false; kart.boostKind = null;
  kart.grounded = true; kart.airTime = 0; kart.susp = 0; kart.trick = false; kart.scrape = 0; kart.depth = 0;
  ph.nx = 0; ph.ny = 1; ph.nz = 0; ph.contact = true; ph.hopping = false; ph.launched = false; ph.buffer = 0; ph.trickArm = 0;
  ph.slide = 0; ph.charge = 0; ph.turbo = 0; ph.punch = 0; ph.debt = 0; ph.touch = 0; ph.sway = 0; ph.swayV = 0; ph.suspV = 0; ph.wet = false; ph.sinceLand = 9; ph.heading = yaw; ph.reverseWait = 0;
  savePose(kart);
}

/** Gives a fuel-free push: rocket starts, boost pads. Kind is what the `boost` event and `boostKind` report. */
export function grantBoost(kart, seconds, kind = 'pad') {
  if (seconds > 0) startTurbo(kart, 1, seconds, kind);
}

/** Spins a car out (oil, hazards). One full turn, ending nose-forward; steering against it recovers sooner. False if already spinning. */
export function spinKart(kart, seconds = TUNE.spinTime, dir = 0) {
  const ph = kart.ph;
  if (kart.spin > 0) return false;
  ph.heading = kart.speed > 2 ? Math.atan2(kart.vx, kart.vz) : kart.yaw;
  ph.spinDir = Math.sign(dir) || -Math.sign(kart.steer) || 1;
  ph.spinFrom = wrap(kart.yaw - ph.heading);
  ph.spinFull = kart.spin = seconds;
  ph.turbo = 0; dropDrift(kart);
  return true;
}

/** False if any number in the pose or velocity has gone bad. */
export function kartOk(k) {
  return Number.isFinite(k.x + k.y + k.z + k.vx + k.vy + k.vz + k.yaw + k.nx + k.ny + k.nz);
}

/** Tightest radius (m) this car can hold at a steady speed on a surface. For AI speed planning and for tests. */
export function turnRadius(carId, surf, speed, drifting = false, gripMul = 1) {
  const aLat = SURFACE[surf].aLat * CARS[carId].grip * gripMul;
  const wish = drifting ? 1.3 * turnRate(speed) / TURN_AT_TOP : turnRate(speed);
  return speed / Math.min(wish, (drifting ? TUNE.driftReserve : TUNE.gripReserve) * aLat / Math.max(8, speed));
}

/**
 * Advances one car by dt. Call once per tick, then collideKarts for pairs, then collideWorld.
 * @param mods { capMul, accelMul, gripMul, boost: null|'fuel'|'ether', limp, massMul, maxSpeed?, noReverse? }
 *   noReverse: holding the brake at a standstill keeps the car still (at a pump).
 */
export function stepKart(kart, input, terrain, dt, mods = NO_MODS) {
  const ph = kart.ph, massMul = mods.massMul || 1;
  savePose(kart);
  kart.mass = ph.car.mass * massMul;
  readInput(kart, input);
  tickTimers(kart, dt);
  feelGround(kart, terrain);
  chooseBoost(kart, mods, dt);
  pressDrift(kart, terrain);
  if (kart.spin > 0) turnSpin(kart, dt); else wagTail(kart, dt);
  if (ph.contact) drive(kart, mods, massMul, dt); else fly(kart, mods, massMul, dt);
  kart.x += kart.vx * dt; kart.y += kart.vy * dt; kart.z += kart.vz * dt;
  touchGround(kart, terrain, dt);
  if (!kartOk(kart)) recoverPose(kart);
  settle(kart, dt);
}

// ---- input, timers, boost ----

function savePose(k) {
  const p = k.prev;
  p.x = k.x; p.y = k.y; p.z = k.z; p.yaw = k.yaw; p.nx = k.nx; p.ny = k.ny; p.nz = k.nz; p.susp = k.susp;
}

function recoverPose(k) {
  const p = k.prev;
  k.x = p.x; k.y = p.y; k.z = p.z; k.yaw = p.yaw; k.nx = 0; k.ny = 1; k.nz = 0; k.vx = k.vy = k.vz = 0;
  k.ph.nx = 0; k.ph.ny = 1; k.ph.nz = 0; k.ph.slide = 0;
}

function emit(kart, type, fields) {
  if (kart.ev.length > 63) kart.ev.shift();          // nobody is listening
  kart.ev.push({ type, car: kart.i, ...fields });
}

function readInput(kart, input) {
  I.brake = finite(input.brake, 0, 1); if (I.brake < 0.05) I.brake = 0;
  I.throttle = I.brake ? 0 : finite(input.throttle, 0, 1);
  I.steer = finite(input.steer, -1, 1); I.pitch = finite(input.pitch, -1, 1); I.drift = !!input.drift;
  I.gasHeld = input.throttle > 0.05;
  if (kart.spin > 0) { I.throttle = 0; I.brake = 0; I.drift = false; }
  kart.throttle = I.throttle; kart.braking = I.brake > 0;
}

function tickTimers(kart, dt) {
  const ph = kart.ph;
  ph.buffer = Math.max(0, ph.buffer - dt); ph.trickArm = Math.max(0, ph.trickArm - dt); ph.punch = Math.max(0, ph.punch - dt);
  ph.hitWait = Math.max(0, ph.hitWait - dt); ph.splashWait = Math.max(0, ph.splashWait - dt); ph.sinceLand += dt; ph.touch = Math.max(0, ph.touch - dt); ph.postWait = Math.max(0, ph.postWait - dt);
  if (ph.turbo > 0 && onWheels(kart)) ph.turbo = Math.max(0, ph.turbo - dt);
}

// A turbo stops in a real jump and carries on at touchdown: in the air it would be wasted.
const onWheels = (kart) => kart.ph.contact || kart.ph.hopping || kart.airTime < TUNE.driftAir;

function chooseBoost(kart, mods, dt) {
  const ph = kart.ph, blocked = kart.spin > 0 || I.brake > 0;
  let kind = blocked ? null : mods.boost || null;
  if (kind === 'fuel' && mods.limp) kind = null;
  if (!kind && ph.turbo > 0 && !blocked && onWheels(kart)) kind = ph.turboKind;
  if (kind !== kart.boostKind) {
    if (!kind) emit(kart, 'boostEnd');
    else {
      emit(kart, 'boost', { kind });
      if (kind !== 'mini' && ph.rested >= TUNE.punchRest) { ph.punch = TUNE.punchTime; ph.suspV -= 1.6; }   // tapping cannot farm the kick
    }
  }
  ph.rested = kind ? 0 : ph.rested + dt;
  kart.boostKind = kind; kart.boosting = kind !== null;
  kart.hold = kind === 'fuel' ? kart.hold + dt : Math.max(0, kart.hold - 2 * dt);
  if (kind) kart.throttle = 1;                                    // boost is full gas, whatever the pedal says
}

function startTurbo(kart, mul, seconds, kind) {
  const ph = kart.ph;
  if (ph.turbo > 0 && ph.turboKind === kind) { ph.turboMul = Math.max(ph.turboMul, mul); ph.turbo = Math.max(ph.turbo, seconds); }
  else if (ph.turbo <= 0 || kind !== 'mini') { ph.turboMul = mul; ph.turbo = seconds; ph.turboKind = kind; }     // a mini never replaces a stronger push
}

// ---- the ground under the wheels ----

function placeWheels(kart) {
  const s = Math.sin(kart.yaw), c = Math.cos(kart.yaw);
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? HALF_BASE : -HALF_BASE, b = i & 1 ? HALF_TRACK : -HALF_TRACK;     // ahead, to the right
    wheelX[i] = kart.x + s * a - c * b; wheelZ[i] = kart.z + c * a + s * b;
  }
}
const planeRise = (ph, dx, dz) => -(ph.nx * dx + ph.nz * dz) / ph.ny;     // height of the last contact plane at an offset

// Averages the surface numbers of the four wheels, so a car with two wheels off the road is half slowed.
function feelGround(kart, terrain) {
  const ph = kart.ph, car = ph.car;
  for (const f of FIELDS) G[f] = 0;
  let pull = 0, wetWheels = 0, depth = 0;
  placeWheels(kart);
  for (let i = 0; i < 4; i++) {
    const y = kart.y + planeRise(ph, wheelX[i] - kart.x, wheelZ[i] - kart.z);      // the hint lets decks and ramps answer for themselves
    let id = terrain.surface(wheelX[i], wheelZ[i], y), s = SURFACE[id];
    if (!s) { id = SURF.dirt; s = SURFACE[id]; }
    if (id === SURF.water || id === SURF.deep) {
      const d = waterDepth(terrain, wheelX[i], wheelZ[i], y);
      if (d > 0) { s = waterRow(d); wetWheels++; depth += d; } else { id = SURF.dirt; s = SURFACE[id]; }
    }
    kart.wheelSurf[i] = id;
    const mud = id === SURF.mud, cap = mud ? car.mud : s.cap;
    G.cap += cap / 4; G.trac += (mud ? s.trac * clamp(car.mud / 0.62, 0.85, 1.35) : s.trac) / 4;
    G.over += s.over / 4; G.roll += s.roll / 4; G.k += s.k / 4; G.aLat += s.aLat / 4;
    pull += i & 1 ? -cap : cap;                      // + = the right side is slower
  }
  G.pull = clamp(pull, -1, 1);
  if (!ph.contact && kart.airTime > TUNE.coyote) { ph.wet = false; kart.depth = 0; return; }
  kart.surf = commonSurface(kart.wheelSurf);
  kart.depth = wetWheels ? depth / wetWheels : 0;
  if (G.cap < ph.cap - 0.1) ph.suspV -= 5 * (ph.cap - G.cap) * Math.min(1, kart.speed / 30);     // the nose digs in on soft ground
  ph.cap = G.cap;
  const isWet = wetWheels >= 2;
  if (isWet && !ph.wet && ph.splashWait === 0 && kart.speed > 4) {
    emit(kart, 'splash', { force: Math.max(kart.speed * 0.35, ph.sinceLand < 0.05 ? kart.impact : 0) });
    ph.splashWait = 0.5;
  }
  ph.wet = isWet;
}

// The surface most wheels are on; a tie goes to the slower one, because that is the one you see and hear.
function commonSurface(list) {
  let best = list[0], bestScore = -1;
  for (let i = 0; i < 4; i++) {
    let n = 0; for (let j = 0; j < 4; j++) if (list[j] === list[i]) n++;
    const score = n - SURFACE[list[i]].cap;
    if (score > bestScore) { bestScore = score; best = list[i]; }
  }
  return best;
}

// Metres of water over a wheel's ground, 0 if the wheel is on a deck or ramp above it.
function waterDepth(terrain, x, z, wheelY) {
  const bed = terrain.height(x, z, -1e6);            // a hint far below everything skips decks and ramps
  return wheelY > bed + 0.3 ? 0 : Math.max(0.1, (terrain.waterY ?? WATER_Y) - bed);
}

function waterRow(depth) {
  const shallow = depth < FORD_DEPTH, t = shallow ? depth / FORD_DEPTH : clamp((depth - FORD_DEPTH) / (DEEP_DEPTH - FORD_DEPTH), 0, 1);
  const a = shallow ? FILM : SURFACE[SURF.water], b = shallow ? SURFACE[SURF.water] : SURFACE[SURF.deep];
  for (const f of FIELDS) wet[f] = lerp(a[f], b[f], t);
  return wet;
}

// ---- drift button: hop, drift, trick ----

function pressDrift(kart, terrain) {
  const ph = kart.ph, pressed = I.drift && !ph.driftHeld;
  ph.driftHeld = I.drift;
  if (kart.spin > 0) return;
  if (ph.contact) {
    if (pressed || ph.buffer > 0) {
      ph.buffer = 0;
      if (lipAhead(kart, terrain)) ph.trickArm = TUNE.trickBefore + 0.02;     // no hop here: it would change the jump
      else hop(kart);
    }
  } else if (pressed) {
    if (!kart.trick && !ph.hopping && kart.airTime <= TUNE.trickAfter && longAir(kart, terrain)) startTrick(kart);
    else if (!ph.hopping && kart.airTime <= TUNE.coyote) hop(kart);
    else ph.buffer = TUNE.buffer;
  }
}

function hop(kart) {
  const ph = kart.ph, vn = Math.min(0, kart.vx * ph.nx + kart.vy * ph.ny + kart.vz * ph.nz), up = TUNE.hop - vn;
  kart.vx += ph.nx * up; kart.vy += ph.ny * up; kart.vz += ph.nz * up;
  ph.contact = false; ph.hopping = true; ph.hopDir = 0; ph.launched = false; kart.airTime = 0; ph.suspV += 1.2;
}

function startTrick(kart) { kart.trick = true; kart.ph.trickArm = 0; emit(kart, 'trick'); }

// Will the road drop away within the trick window faster than the car could follow it?
function lipAhead(kart, terrain) {
  for (let t = 0.06; t <= TUNE.trickBefore + 1e-6; t += 0.06) {
    const y = kart.y + kart.vy * t, drop = y - terrain.height(kart.x + kart.vx * t, kart.z + kart.vz * t, y + 0.3);
    if (drop > 0.5 * (TUNE.gravity + TUNE.downforce) * t * t + 0.05) return true;
  }
  return false;
}

// Is the ground still below the car's arc after the minimum trick air?
function longAir(kart, terrain) {
  for (const t of [0.3, 0.45, TUNE.trickAir]) {
    const y = kart.y + kart.vy * t - 0.5 * TUNE.gravity * t * t;
    if (y <= terrain.height(kart.x + kart.vx * t, kart.z + kart.vz * t, y)) return false;
  }
  return true;
}

function steerDrift(kart, v, dt) {
  const ph = kart.ph, top = kart.top;
  if (I.drift && !kart.drift && v > TUNE.driftMin * top) {
    const dir = Math.abs(kart.steer) > TUNE.driftSteer ? Math.sign(kart.steer) : ph.hopDir;
    if (dir) { kart.drift = dir; kart.driftTier = 0; ph.charge = 0; ph.slide = dir * clamp(kart.slip * dir, 0, TUNE.driftSlip); }
  }
  ph.hopDir = 0;
  if (kart.drift && v < TUNE.driftStop * top) dropDrift(kart);
  else if (kart.drift && !I.drift) payDrift(kart);
  if (kart.drift) {
    ph.charge += dt * (kart.steer * kart.drift > 0.4 ? 1 : 0.4);
    const tier = ph.charge >= TUNE.tier2 ? 2 : ph.charge >= TUNE.tier1 ? 1 : 0;
    if (tier > kart.driftTier) { kart.driftTier = tier; emit(kart, 'driftTier', { tier }); }
  }
  ph.slide += (kart.drift * TUNE.driftSlip - ph.slide) * (1 - Math.exp(-(kart.drift ? 5 : 4) * dt));
}

function dropDrift(kart) { kart.drift = 0; kart.driftTier = 0; kart.ph.charge = 0; }
function payDrift(kart) {
  if (kart.driftTier) { const [mul, seconds] = kart.driftTier === 2 ? TUNE.mini2 : TUNE.mini1; startTurbo(kart, mul, seconds, 'mini'); }
  dropDrift(kart);
}

// ---- on the ground ----

// Forward and right along the plane with normal (nx, ny, nz), for a heading.
function frame(yaw, nx, ny, nz) {
  const s = Math.sin(yaw), c = Math.cos(yaw), d = s * nx + c * nz;
  let x = s - nx * d, y = -ny * d, z = c - nz * d;
  const l = 1 / Math.hypot(x, y, z); x *= l; y *= l; z *= l;
  F.x = x; F.y = y; F.z = z;
  R.x = y * nz - z * ny; R.y = z * nx - x * nz; R.z = x * ny - y * nx;
}

function turnWheel(kart, dt) {
  const target = I.steer, growing = Math.abs(target) > Math.abs(kart.steer) && target * kart.steer >= 0;
  const rate = (growing ? TUNE.steerIn : TUNE.steerOut) * kart.ph.heft * dt;
  kart.steer += clamp(target - kart.steer, -rate, rate);
}

function drive(kart, mods, massMul, dt) {
  const ph = kart.ph, grip = ph.car.grip * (mods.gripMul ?? 1), aLat = G.aLat * grip;
  turnWheel(kart, dt);
  frame(kart.yaw - ph.sway, ph.nx, ph.ny, ph.nz);
  let v = kart.vx * F.x + kart.vy * F.y + kart.vz * F.z;
  const speed = Math.hypot(kart.vx, kart.vy, kart.vz), spinning = kart.spin > 0;

  if (spinning) ph.slide = 0;
  else {
    steerDrift(kart, v, dt);
    const wish = kart.drift
      ? kart.drift * (0.9 + 0.4 * kart.steer * kart.drift) * turnRate(Math.abs(v)) / TURN_AT_TOP
      : kart.steer * Math.max(turnRate(Math.abs(v)), ph.touch > 0 && kart.throttle > 0 ? TUNE.wallPivot : 0) * (v < -0.5 ? -1 : 1);
    const limit = (kart.drift ? TUNE.driftReserve : TUNE.gripReserve) * aLat / Math.max(8, speed);
    kart.yaw -= (clamp(wish, -limit, limit) + G.pull * TUNE.edgePull * clamp(v / 20, 0, 1)) * dt;
  }

  // Tyres pull the velocity towards an axis that a drift turns away from the nose. A spinning car slides along its old path.
  frame(spinning ? ph.heading : kart.yaw - ph.sway + ph.slide, ph.nx, ph.ny, ph.nz);
  v = kart.vx * F.x + kart.vy * F.y + kart.vz * F.z;
  let u = kart.vx * R.x + kart.vy * R.y + kart.vz * R.z;
  const before = Math.hypot(v, u), most = aLat * (kart.drift ? 1.2 : 1) * dt;
  u += clamp(-u * (1 - Math.exp(-G.k * grip * dt)), -most, most);
  if (v > 0) v += (before - Math.hypot(v, u)) * TUNE.cornerKeep;

  // On ground steeper than about 32 degrees the tyres lose their hold and gravity takes over.
  const steep = clamp((TUNE.steepStart - ph.ny) / (TUNE.steepStart - TUNE.steepEnd), 0, 1);
  if (spinning) v = Math.max(Math.min(v, 6), v - TUNE.spinDrag * (0.4 + 0.6 * G.trac) * dt);
  else v = longitudinal(kart, v, mods, massMul, 1 - steep, dt);
  v -= (F.y * TUNE.gravity * lerp(TUNE.slopeForce, 1, steep) + (F.y > 0 && v > 0 ? steep * TUNE.steepDrag : 0)) * dt;
  u -= R.y * TUNE.gravity * steep * dt;
  if (!ph.backing && I.throttle === 0 && !kart.boosting && Math.abs(v) < 0.6 && Math.abs(F.y) < 0.35) { v = 0; if (Math.abs(u) < 0.3) u = 0; }   // no creeping
  v = clamp(v, -20, TUNE.maxSpeed);
  kart.vx = F.x * v + R.x * u; kart.vy = F.y * v + R.y * u; kart.vz = F.z * v + R.z * u;
}

// Gas, brake, coasting and the surface speed limit, along the direction of travel.
function longitudinal(kart, v, mods, massMul, hold, dt) {
  const ph = kart.ph, coast = G.roll + TUNE.dragLinear * Math.abs(v) + TUNE.dragSquare * v * v;
  const cap = speedCap(kart, mods) * (1 - 0.25 * clamp(F.y, -0.4, 0.4));
  ph.backing = false;
  if (!I.brake) ph.reverseWait = 0;
  if (kart.throttle > 0) v = thrust(kart, v, cap, coast, mods, massMul, hold, dt);
  else if (I.brake) v = slowDown(kart, v, mods, hold, dt);
  else v = Math.abs(v) <= coast * dt ? 0 : v - Math.sign(v) * coast * dt;
  if (v > cap) v = Math.max(cap, v - (v - cap) * (1 - Math.exp(-G.over * dt)) - 2 * dt);     // bleed, never snap
  if (ph.touch > 0 && v > 12) v -= TUNE.scrapeDrag * dt;
  if (v > mods.maxSpeed) v = Math.max(mods.maxSpeed, v - TUNE.limiterBrake * dt);
  return v;
}

function speedCap(kart, mods) {
  const kind = kart.boostKind;
  let cap = kart.top * G.cap;
  if (kind === 'mini') cap *= kart.ph.turboMul;
  else if (kind) cap = kart.top * (TUNE.boostSoft + (1 - TUNE.boostSoft) * G.cap) * kart.ph.car.boostMul;
  if (mods.limp && kind !== 'ether') cap = Math.min(cap, kart.top * TUNE.limpTop);
  return cap * (mods.capMul ?? 1);
}

function thrust(kart, v, cap, coast, mods, massMul, share, dt) {
  const ph = kart.ph, car = ph.car, kind = kart.boostKind, gas = kart.throttle, push = mods.accelMul ?? 1;
  if (v < 0) {                                       // rolling backwards: gas brakes first, then drives off in the same tick (or a hill would hold the car at zero)
    v += share * TUNE.brake * Math.min(1, 0.4 + 0.6 * G.trac) * dt;
    if (v < 0) return v;
    v = 0;
  }
  let accel = car.accel * G.trac * push;
  if (mods.limp && kind !== 'ether') accel *= TUNE.limpAccel;
  if (kind === 'mini') accel += TUNE.miniAccel;
  else if (kind) accel += car.boostAccel;
  const wish = Math.min(gas < 1 ? cap * Math.sqrt(gas) : cap, mods.maxSpeed ?? Infinity);      // half gas holds about 70 % of top speed
  if (ph.punch > 0) { const kick = Math.min(share * TUNE.punchAccel * dt, Math.max(0, cap - v)); v += kick; ph.debt += kick; }
  else if (ph.debt > 0) { const pay = Math.min(ph.debt, TUNE.punchRepay * dt); v -= pay; ph.debt -= pay; }
  if (v < wish) return Math.min(wish, v + share * gas * (accel / massMul * (1 - (v / cap) ** 2) + TUNE.minAccel * push) * dt);
  return gas < 1 ? Math.max(wish, v - coast * (1 - gas) * dt) : v;
}

function slowDown(kart, v, mods, share, dt) {
  const ph = kart.ph;
  if (v > 0.5) { ph.reverseWait = 0; return Math.max(0, v - share * I.brake * TUNE.brake * Math.min(1, 0.4 + 0.6 * G.trac) * dt); }
  ph.reverseWait += dt;
  ph.backing = !mods.noReverse && (v < -0.5 || ph.reverseWait > (I.gasHeld ? TUNE.reverseDelayGas : TUNE.reverseDelay));
  if (!ph.backing) return v < 0 ? Math.min(0, v + share * TUNE.brake * dt) : 0;
  return Math.max(-TUNE.reverseTop * G.cap, v - I.brake * TUNE.reverseAccel * G.trac * dt);
}

// ---- in the air ----

function fly(kart, mods, massMul, dt) {
  const ph = kart.ph;
  kart.airTime += dt;
  const t = kart.airTime, shortAir = ph.hopping || t < TUNE.coyote;
  turnWheel(kart, dt);
  if (ph.hopping && Math.abs(kart.steer) > TUNE.driftSteer) ph.hopDir = Math.sign(kart.steer);

  const speed = Math.hypot(kart.vx, kart.vz), fade = clamp(1 - (t - TUNE.airYawFull) / (TUNE.airYawEnd - TUNE.airYawFull), 0, 1);
  const rate = kart.spin > 0 ? 0 : ph.hopping ? kart.steer * turnRate(speed) * TUNE.hopTurn : kart.steer * TUNE.airYaw * fade;
  kart.yaw -= rate * dt;
  const a = rate * TUNE.airTurn * dt, ca = Math.cos(a), sa = Math.sin(a), vx = kart.vx, vz = kart.vz;
  kart.vx = vx * ca - vz * sa; kart.vz = vx * sa + vz * ca;

  // Thrust: the engine still pushes through a hop or a pebble; a boost pushes weakly for the whole flight.
  if (kart.throttle > 0 && kart.spin <= 0 && (shortAir || kart.boosting)) {
    if (!shortAir) { G.cap = 1; G.trac = 0; }                                    // no surface to hold it back or push off
    const s = Math.sin(kart.yaw), c = Math.cos(kart.yaw), along = kart.vx * s + kart.vz * c, cap = speedCap(kart, mods);
    if (along > 0 && along < cap) { const dv = thrust(kart, along, cap, 0, mods, massMul, shortAir ? 1 : TUNE.airBoost, dt) - along; kart.vx += s * dv; kart.vz += c * dv; }
  }
  kart.vy = Math.max(-TUNE.maxFall, kart.vy - TUNE.gravity * (1 - TUNE.airPitch * I.pitch) * dt);

  if (kart.drift && t > TUNE.driftAir && !ph.hopping) payDrift(kart);            // the turbo waits for the landing
  if (!ph.launched && t > (ph.hopping ? 0.35 : TUNE.coyote)) { ph.launched = true; ph.hopping = false; emit(kart, 'launch'); }
  ph.slide *= Math.exp(-4 * dt);

  // The nose follows the arc of the jump, plus what the player asks for, and the body leans into air steering.
  const pitch = clamp(0.5 * Math.atan2(kart.vy, Math.max(8, speed)) + 0.35 * I.pitch, -0.6, 0.6), lean = 0.12 * kart.steer;
  const s = Math.sin(kart.yaw), c = Math.cos(kart.yaw), q = ph.hopping ? 0 : 1 - Math.exp(-2.2 * dt), sp = Math.sin(pitch);
  let nx = lerp(ph.nx, -s * sp - c * lean, q), ny = lerp(ph.ny, Math.cos(pitch), q), nz = lerp(ph.nz, -c * sp + s * lean, q);
  const l = 1 / Math.hypot(nx, ny, nz); ph.nx = nx * l; ph.ny = ny * l; ph.nz = nz * l;
}

function wagTail(kart, dt) {
  const ph = kart.ph, was = ph.sway;
  if (was === 0 && ph.swayV === 0) return;
  ph.swayV += (-TUNE.swaySpring * ph.sway - TUNE.swayDamp * ph.swayV) * dt; ph.sway += ph.swayV * dt;
  if (Math.abs(ph.sway) < 0.002 && Math.abs(ph.swayV) < 0.02) ph.sway = ph.swayV = 0;
  kart.yaw += ph.sway - was;
}

function turnSpin(kart, dt) {
  const ph = kart.ph;
  ph.sway = ph.swayV = 0;
  if (Math.hypot(kart.vx, kart.vz) > 2) ph.heading = Math.atan2(kart.vx, kart.vz);
  ph.heading -= I.steer * 0.3 * dt;                                             // a little say in where the slide goes
  const s = Math.sin(ph.heading), c = Math.cos(ph.heading), speed = kart.vx * s + kart.vz * c;
  if (speed > 0) { kart.vx = s * speed; kart.vz = c * speed; }
  kart.spin = Math.max(0, kart.spin - dt * (1 + TUNE.spinCounter * Math.max(0, I.steer * ph.spinDir)));
  const left = kart.spin / ph.spinFull, turned = 1 - left * left;               // fast at first, easing out nose-forward
  kart.yaw += wrap(ph.heading + lerp(ph.spinFrom, 2 * Math.PI * ph.spinDir, turned) - kart.yaw);
}

// ---- contact ----

// Mean height and normal of the ground under the four wheels, at the car's current x, z, yaw.
function samplePlane(kart, terrain, hintY) {
  const ph = kart.ph;
  placeWheels(kart);
  let a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < 4; i++) {
    // Each wheel looks for ground near its own height, or a steep ramp would vanish under the front wheels.
    const rise = planeRise(ph, wheelX[i] - kart.x, wheelZ[i] - kart.z);
    const y = terrain.height(wheelX[i], wheelZ[i], hintY + (ph.contact ? rise : Math.max(0, rise)));
    if (i === 0) a = y; else if (i === 1) b = y; else if (i === 2) c = y; else d = y;
  }
  const s = Math.sin(kart.yaw), co = Math.cos(kart.yaw);
  const ahead = (a + b - c - d) / (4 * HALF_BASE), right = (b + d - a - c) / (4 * HALF_TRACK);
  const nx = -ahead * s + right * co, nz = -ahead * co - right * s, l = 1 / Math.hypot(nx, 1, nz);
  plane.h = (a + b + c + d) / 4; plane.nx = nx * l; plane.ny = l; plane.nz = nz * l;
}

function touchGround(kart, terrain, dt) {
  const ph = kart.ph, hint = Math.max(kart.prev.y, kart.y);
  samplePlane(kart, terrain, hint);
  if (plane.ny < TUNE.cliff && kart.y < plane.h) hitCliff(kart, terrain, hint, dt);

  const { h, nx, ny, nz } = plane, gap = (kart.y - h) * ny, vn = kart.vx * nx + kart.vy * ny + kart.vz * nz;
  const on = ph.contact
    ? gap <= 1e-4 || (vn <= (TUNE.gravity + TUNE.downforce) * dt && gap <= 0.25)
    : gap <= 0 && vn <= 0;
  if (!on) {
    if (ph.contact) {
      ph.contact = false; ph.hopping = false; ph.launched = false; kart.airTime = 0;
      if (ph.trickArm > 0 && longAir(kart, terrain)) startTrick(kart);
    }
    if (kart.y < h) kart.y = h;
    return;
  }
  const speed = Math.hypot(kart.vx, kart.vy, kart.vz), landed = !ph.contact;
  kart.vx -= nx * vn; kart.vy -= ny * vn; kart.vz -= nz * vn;
  // A kink in the road turns the velocity; it must not cost speed. Real landings and walls of earth do.
  if ((ph.contact || kart.airTime < 0.18) && Math.abs(vn) < speed * 0.57) {
    const left = Math.hypot(kart.vx, kart.vy, kart.vz);
    if (left > 0.1) { const q = speed / left; kart.vx *= q; kart.vy *= q; kart.vz *= q; }
  }
  kart.y = h; ph.nx = nx; ph.ny = ny; ph.nz = nz; ph.contact = true;
  if (landed) land(kart, -vn);
  kart.airTime = 0; ph.hopping = false; ph.launched = false;
}

function land(kart, impact) {
  const ph = kart.ph, air = kart.airTime;
  if (air > TUNE.coyote) {
    kart.impact = impact; ph.sinceLand = 0;
    ph.suspV -= Math.min(8, impact * 0.5);
    emit(kart, 'land', { impact, air, hop: ph.hopping });
    if (impact > TUNE.hardLanding) {
      const keep = 1 - Math.min(TUNE.landingLossMax, (impact - TUNE.hardLanding) * TUNE.landingLoss);
      kart.vx *= keep; kart.vy *= keep; kart.vz *= keep;
    }
    if (kart.trick && air >= TUNE.trickAir) { const [mul, seconds] = air > TUNE.trickLongAir ? TUNE.trickLong : TUNE.trickShort; startTurbo(kart, mul, seconds, 'mini'); }
  }
  kart.trick = false; ph.trickArm = 0;
}

// A slope too steep to drive is a wall: slide along its foot instead of being lifted up it.
// Its direction comes from a ring of samples; the plane under the wheels points half backwards when only one wheel is on it.
function hitCliff(kart, terrain, hint, dt) {
  let nx = 0, nz = 0;
  for (let i = 0; i < 12; i++) {
    const s = Math.sin(i * Math.PI / 6), c = Math.cos(i * Math.PI / 6), rise = clamp(terrain.height(kart.x + s * 2, kart.z + c * 2, hint) - kart.y, 0, 3);
    nx -= s * rise; nz -= c * rise;
  }
  if (nx * nx + nz * nz < 0.01) { nx = plane.nx; nz = plane.nz; }
  const l = Math.hypot(nx, nz); nx /= l; nz /= l; kart.ph.touch = 0.15;
  const force = bounce(kart, nx, nz, TUNE.wallBounce, 0, 0);
  kart.x = kart.prev.x + kart.vx * dt + nx * 0.02; kart.z = kart.prev.z + kart.vz * dt + nz * 0.02;
  if (force > 0) reportHit(kart, force, 'wall');
  samplePlane(kart, terrain, hint);
  if (plane.ny >= TUNE.cliff || kart.y >= plane.h) return;
  kart.x = kart.prev.x + nx * 0.05; kart.z = kart.prev.z + nz * 0.05;
  samplePlane(kart, terrain, hint);
  if (plane.ny < TUNE.cliff && plane.h > kart.y + 0.3) { plane.h = kart.prev.y; plane.nx = kart.ph.nx; plane.ny = kart.ph.ny; plane.nz = kart.ph.nz; }
}

// Public values derived from the state, and the visible suspension (it cannot affect the driving).
function settle(kart, dt) {
  const ph = kart.ph, q = 1 - Math.exp(-(ph.contact ? 24 : 40) * dt);
  let nx = lerp(kart.nx, ph.nx, q), ny = lerp(kart.ny, ph.ny, q), nz = lerp(kart.nz, ph.nz, q);
  const l = 1 / Math.hypot(nx, ny, nz); kart.nx = nx * l; kart.ny = ny * l; kart.nz = nz * l;
  kart.grounded = ph.contact || (!ph.hopping && kart.airTime < TUNE.coyote);
  frame(kart.yaw, ph.nx, ph.ny, ph.nz);
  kart.v = kart.vx * F.x + kart.vy * F.y + kart.vz * F.z;
  kart.speed = Math.hypot(kart.vx, kart.vy, kart.vz);
  const moving = clamp((kart.speed - 1) / 3, 0, 1);
  kart.slip = kart.v < 0 && kart.spin <= 0 ? 0 : moving * wrap(Math.atan2(kart.vx, kart.vz) - kart.yaw);
  ph.suspV += (-kart.susp * 320 - ph.suspV * 20) * dt;
  kart.susp = clamp(kart.susp + ph.suspV * dt, -0.35, 0.25);
}

// ---- walls, props, other cars ----

/** Resolves walls and props. Call after collideKarts. Returns the hardest closing speed (m/s), 0 for none. */
export function collideWorld(kart, terrain) {
  const ph = kart.ph, p = kart.prev, dx = kart.x - p.x, dz = kart.z - p.z, travel = Math.hypot(dx, dz);
  kart.scrape = 0;
  const list = terrain.query(kart.x, kart.z, ph.reach + Math.min(travel, 3) + 0.2, near);
  if (!list.length) return 0;
  // Test points along this tick's path at most half a car-radius apart, so nothing thin is ever skipped.
  const steps = travel > 0.5 && travel < 6 ? Math.ceil(travel / 0.5) : 1, endX = kart.x, endZ = kart.z;
  let force = 0;
  for (let n = 1; n <= steps && !force; n++) {
    kart.x = n === steps ? endX : p.x + dx * n / steps; kart.z = n === steps ? endZ : p.z + dz * n / steps;
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < list.length; i++) force = Math.max(force, collideOne(kart, list[i]));
  }
  return force;
}

/**
 * One collider against one car. Hazards can pass a contract collider plus `vx`, `vz` (its own motion), `what` for the hit event and `soft`
 * (true = shoulders the car aside like a thin post).
 * Returns the closing speed, 0 for no contact.
 */
export function collideOne(kart, c) {
  if (kart.y > c.top) return 0;
  const ph = kart.ph, s = Math.sin(kart.yaw), co = Math.cos(kart.yaw), min = ph.radius + c.r;
  let force = 0;
  for (const o of ph.offsets) {
    const px = kart.x + s * o, pz = kart.z + co * o;
    if (!(c.type === 'circle' ? touchCircle(kart, c, px, pz, min) : touchSegment(kart, c, px, pz, min))) continue;
    ph.touch = 0.15;
    if (c.type === 'circle' && (c.soft ?? (c.r <= TUNE.thin && c.vx === undefined)) && kart.speed > TUNE.bounceFrom && kart.spin <= 0) { force = Math.max(force, shoulder(kart, c, px, pz)); continue; }
    const { nx, nz } = hit;
    const push = c.nx !== undefined && kart.vx * nx + kart.vz * nz > 0 ? Math.min(hit.push, 0.25) : hit.push;      // coming back over a low barrier from behind
    kart.x += nx * push; kart.z += nz * push;
    let f = bounce(kart, nx, nz, c.bounce ?? TUNE.wallBounce, c.vx || 0, c.vz || 0);
    if (hit.clip) f = Math.max(f, clipEnd(kart, nx, nz));
    force = Math.max(force, f); kart.scrape = Math.max(kart.scrape, Math.abs(kart.vx * -nz + kart.vz * nx));
  }
  if (force > 0) reportHit(kart, force, c.what || (c.type === 'circle' ? 'prop' : 'wall'));
  return force;
}

const hit = { nx: 0, nz: 0, push: 0, clip: false };                 // result of the two tests below

function touchCircle(kart, c, px, pz, min) {
  hit.clip = false;
  return pushApart(kart, px - c.x, pz - c.z, min);
}

function pushApart(kart, dx, dz, min) {
  let d = Math.hypot(dx, dz);
  if (d >= min) return false;
  hit.push = min - d;
  if (d < 1e-6) { dx = -kart.vx; dz = -kart.vz; d = Math.hypot(dx, dz); if (d < 1e-6) { dx = 1; dz = 0; d = 1; } }
  hit.nx = dx / d; hit.nz = dz / d;
  return true;
}

function touchSegment(kart, c, px, pz, min) {
  const ex = c.bx - c.ax, ez = c.bz - c.az, len = Math.hypot(ex, ez) || 1e-6, tx = ex / len, tz = ez / len, oneSided = c.nx !== undefined;
  const along = (px - c.ax) * tx + (pz - c.az) * tz, past = along < 0 ? -along : Math.max(0, along - len);     // metres beyond an end
  hit.clip = false;
  if (past >= min) return false;
  let nx = oneSided ? c.nx : -tz, nz = oneSided ? c.nz : tx, side = (px - c.ax) * nx + (pz - c.az) * nz;
  if (side < 0) { if (oneSided) return false; nx = -nx; nz = -nz; side = -side; }                              // behind a one-sided face
  // Running into the end of a barrier or ramp edge that lies along the car's path: shoulder it aside instead of stopping dead.
  if (past > 0 && Math.abs(kart.vx * tx + kart.vz * tz) > Math.abs(kart.vx * nx + kart.vz * nz)) {
    const need = Math.sqrt(min * min - past * past) - side;
    if (need <= 0) return false;
    hit.nx = nx; hit.nz = nz; hit.push = Math.min(need, 0.25); hit.clip = true;
    return true;
  }
  const t = clamp(along, 0, len);
  return pushApart(kart, px - c.ax - tx * t, pz - c.az - tz * t, min);
}

// A thin post never stops a car: it slides past on the nearer side. Returns the closing speed to report.
function shoulder(kart, c, px, pz) {
  const ph = kart.ph, l = Math.hypot(kart.vx, kart.vz) || 1, fx = kart.vx / l, fz = kart.vz / l, min = ph.radius + c.r;
  const off = (px - c.x) * fz - (pz - c.z) * fx, side = off < 0 ? -1 : 1, ahead = (c.x - px) * fx + (c.z - pz) * fz;      // metres the car's middle passes beside the post, and to go until it does
  const clear = Math.sqrt(Math.max(0, min * min - ahead * ahead)) - Math.abs(off), push = clamp(clear, 0, 0.25), force = l * (1 - Math.abs(off) / min);
  kart.x += fz * side * push; kart.z -= fx * side * push;
  if (ph.postWait <= 0 && ahead > 0) {
    const keep = 1 - TUNE.thinLoss * Math.max(1, c.r) * Math.min(1, 1.4 * (1 - Math.abs(off) / min)); kart.vx = kart.vx * keep + fz * side * 2.5; kart.vz = kart.vz * keep - fx * side * 2.5;
    if (force > TUNE.cancelDrift * 2) dropDrift(kart);
  }
  ph.postWait = 0.25;
  return force;
}

// Clipping an end costs a little speed and throws the car outwards. Returns the force to report.
function clipEnd(kart, nx, nz) {
  const out = kart.vx * nx + kart.vz * nz, force = Math.min(12, kart.speed * 0.25);
  if (out < 4) { kart.vx = kart.vx * 0.985 + nx * (4 - out) * 0.5; kart.vz = kart.vz * 0.985 + nz * (4 - out) * 0.5; }
  return force;
}

// Turns the speed into the wall along it and gives a little back. The more head-on, the more is lost. Returns the closing speed.
function bounce(kart, nx, nz, restitution, wallVx, wallVz) {
  const rx = kart.vx - wallVx, rz = kart.vz - wallVz, vn = rx * nx + rz * nz;
  if (vn >= 0) return 0;
  const speed = Math.hypot(rx, rz), headOn = -vn / speed, back = vn < -TUNE.bounceFrom ? restitution : 0;   // no buzzing at low speed
  const tx = rx - nx * vn, tz = rz - nz * vn, along = Math.hypot(tx, tz), slide = clamp((0.99 - headOn) / 0.14, 0, 1);      // nearly square: nothing to slide along
  const keep = along > 0.01 ? lerp(1 - 0.25 * headOn, Math.max(1, speed * (1 - TUNE.wallLoss * headOn * headOn) / along), slide) : 1;
  kart.vx = wallVx + tx * keep - nx * vn * back; kart.vz = wallVz + tz * keep - nz * vn * back;
  // It also turns the nose along the wall, so a mistake does not become a stop.
  if (slide > 0 && kart.spin <= 0 && kart.v > 0) kart.yaw += clamp(wrap(Math.atan2(tx, tz) - kart.yaw), -TUNE.wallTurn, TUNE.wallTurn);
  if (-vn > TUNE.cancelDrift) { dropDrift(kart); kart.ph.slide = 0; }
  return -vn;
}

// One event per bang: grinding along a wall is `scrape`, not a hundred hits.
function reportHit(kart, force, what) {
  const ph = kart.ph;
  if (force < 1.5 || (ph.hitWait > 0 && force < ph.hitForce * 1.5)) return;
  ph.hitWait = 0.2; ph.hitForce = force; ph.suspV -= Math.min(3, force * 0.12);
  emit(kart, 'hit', { force, x: kart.x, y: kart.y + 0.6, z: kart.z, with: what });
}

/** Separates two cars and trades momentum by mass. A boosting rammer shoves harder. Returns the closing speed, 0 for none. */
export function collideKarts(a, b) {
  const pa = a.ph, pb = b.ph, gx = a.x - b.x, gz = a.z - b.z, reach = pa.reach + pb.reach;
  if (gx * gx + gz * gz > reach * reach || Math.abs(a.y - b.y) > TUNE.clearance) return 0;
  const as = Math.sin(a.yaw), ac = Math.cos(a.yaw), bs = Math.sin(b.yaw), bc = Math.cos(b.yaw), min = pa.radius + pb.radius;
  const ia = 1 / a.mass, ib = 1 / b.mass, shareA = ia / (ia + ib), shareB = 1 - shareA;
  let force = 0;
  for (const oa of pa.offsets) for (const ob of pb.offsets) {
    let nx = a.x + as * oa - b.x - bs * ob, nz = a.z + ac * oa - b.z - bc * ob, d = Math.hypot(nx, nz);
    if (d >= min) continue;
    if (d < 1e-6) { nx = 1; nz = 0; d = 1; }
    nx /= d; nz /= d;
    const apart = Math.max(0, min - d - 0.02) * 0.5;
    a.x += nx * apart * shareA; a.z += nz * apart * shareA; b.x -= nx * apart * shareB; b.z -= nz * apart * shareB;
    const va = a.vx * nx + a.vz * nz, vb = b.vx * nx + b.vz * nz, closing = vb - va;
    if (closing <= 0) continue;
    const shove = Math.min(closing * (1 + TUNE.carBounce), TUNE.carShoveMax), aRams = -va > vb;
    const da = shove * shareA * (b.boosting && !aRams ? TUNE.ram : 1), db = shove * shareB * (a.boosting && aRams ? TUNE.ram : 1);
    a.vx += nx * da; a.vz += nz * da; b.vx -= nx * db; b.vz -= nz * db;
    knock(a, nx, nz, da, oa); knock(b, -nx, -nz, db, ob);
    force = Math.max(force, closing);
  }
  if (force > 0) { reportHit(a, force, 'car'); reportHit(b, force, 'car'); }
  return force;
}

// A hit on the tail or nose turns the car a little for good and makes it fishtail for half a second.
function knock(kart, nx, nz, dv, offset) {
  if (kart.spin > 0) return;
  const ph = kart.ph, side = nx * Math.cos(kart.yaw) - nz * Math.sin(kart.yaw), turn = side * dv * Math.sign(offset);     // + = shoved towards the car's left
  kart.yaw += clamp(turn * 0.004, -0.04, 0.04);
  ph.swayV = clamp(ph.swayV + turn * TUNE.swayKick, -TUNE.swayMax, TUNE.swayMax);
}
