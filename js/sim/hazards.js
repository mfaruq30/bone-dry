// Moving dangers. Every pose is a pure function of the race clock, so all four views agree and players can learn the rhythm.
// Zone files only declare hazards (docs/ZONES.md); this file moves them and decides what happens to a car that touches one.
import { clamp, smooth } from './noise.js';
import { TUNE, collideOne, spinKart } from './kart.js';

const mod = (a, n) => ((a % n) + n) % n;
const WARN = { drop: 1.5, roll: 2, jet: 0.6, geyser: 0.8, crusher: 1.5 };
const LIE = 2.4, LIFT = 1.8;             // seconds a dropped thing lies on the road, and is pulled up again
const SHUT_TIME = 0.35, OPEN_TIME = 0.7; // crusher jaws
const BODY = 1.3;                        // rough half width of a car, for soft hazards
const LOUD = new Set(['drop', 'roll', 'jet', 'geyser', 'crusher']);       // the ones that strike at a moment and announce it

// ---- paths: [[x, z], ...] ----

function pathOf(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, cum, len: cum[cum.length - 1] };
}
function alongPath(p, u, out) {                       // u = 0..1
  const d = clamp(u, 0, 1) * p.len; let i = 1;
  while (i < p.cum.length - 1 && p.cum[i] < d) i++;
  const a = p.points[i - 1], b = p.points[i], l = p.cum[i] - p.cum[i - 1] || 1, t = (d - p.cum[i - 1]) / l;
  out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.dx = (b[0] - a[0]) / l; out.dz = (b[1] - a[1]) / l;
  return out;
}

/**
 * Pose of a hazard at race time t, written into `out`: x, z, lift (metres above the ground), yaw, on, warn, vx, vz, and
 * `gone` (0..1 along its path). A pure function: the AI calls it with a future time to see whether a gap will be open.
 */
export function hazardPose(h, t, out) {
  const u = h.period ? mod(t + (h.phase || 0), h.period) : 0, left = h.period - u, w = WARN[h.type] || 0;
  out.x = h.x0; out.z = h.z0; out.yaw = h.yaw0; out.lift = 0; out.on = 0; out.warn = 0; out.vx = 0; out.vz = 0; out.gone = 0;
  const warnBefore = () => (left < w ? 0.35 + 0.65 * (1 - left / w) : 0);     // jumps to visible, then grows
  switch (h.type) {
    case 'drop': {                                    // falls at u = 0
      const height = h.height ?? 14, fall = Math.sqrt(2 * height / TUNE.gravity);
      if (u < fall) { out.lift = height - 0.5 * TUNE.gravity * u * u; out.on = 1; out.warn = 1; }
      else if (u < fall + LIE) out.on = 1;
      else out.lift = height * smooth(fall + LIE, fall + LIE + LIFT, u);
      if (!out.on) { out.on = out.lift < 1.6 ? 1 : 0; out.warn = warnBefore(); }
      break; }
    case 'roll': {
      const travel = h.travel ?? 4, g = u / travel;
      if (g < 1) { moveAlong(h, 0.35 * g + 0.65 * g * g, (0.35 + 1.3 * g) / travel, out); out.on = 1; out.warn = 1; }   // gathers speed
      else { alongPath(h.track, 0, out); out.warn = warnBefore(); }
      break; }
    case 'jet': case 'geyser': {
      const active = h.active ?? 1.2;
      if (u < active) { out.on = Math.min(1, u / 0.12, (active - u) / 0.2 + 0.05); out.warn = 1; } else out.warn = warnBefore();
      break; }
    case 'devil': case 'sway': {
      const a = 2 * Math.PI * u / h.period; moveAlong(h, 0.5 - 0.5 * Math.cos(a), Math.PI / h.period * Math.sin(a), out); out.on = 1;
      break; }
    case 'crusher': {
      const shut = h.shut ?? 1.2;
      out.on = u < SHUT_TIME ? (u / SHUT_TIME) ** 2 : u < SHUT_TIME + shut ? 1 : 1 - smooth(SHUT_TIME + shut, SHUT_TIME + shut + OPEN_TIME, u);
      out.warn = u < SHUT_TIME + shut ? 1 : warnBefore();
      break; }
    case 'tumble': moveAlong(h, u / h.period, 1 / h.period, out); out.on = 1; break;
    default: throw new Error(`unknown hazard type: ${h.type}`);
  }
  return out;
}
function moveAlong(h, g, speed, out) {
  alongPath(h.track, g, out); out.gone = g; out.vx = out.dx * speed * h.track.len; out.vz = out.dz * speed * h.track.len;
  if (Math.hypot(out.vx, out.vz) > 0.5) out.yaw = Math.atan2(out.vx, out.vz);
}

/** Runs the hazards declared by the zones. `emit(type, fields)` receives the contract's `hazard` events. */
export function createHazards(terrain, emit) {
  const pose = {};
  // y = the ground under it plus its height above the road; `rolled` = metres rolled so far, for turning a boulder or wheel.
  const list = terrain.hazards.map((def, i) => {
    const h = { ...def, id: def.id ?? i, on: 0, warn: 0, vx: 0, vz: 0, lift: 0, rolled: 0, r: def.r ?? 2 };
    if (def.path) h.track = pathOf(def.path);
    h.x0 = def.x ?? def.path[0][0]; h.z0 = def.z ?? def.path[0][1]; h.yaw0 = def.yaw || 0; h.x = h.x0; h.z = h.z0; h.yaw = h.yaw0; h.y = terrain.ground(h.x, h.z);
    if (h.type === 'tumble') h.items = Array.from({ length: h.count ?? 4 }, () => ({ x: h.x, y: h.y, z: h.z, yaw: 0, rolled: 0 }));
    if (h.type === 'crusher') h.jaws = crusherShape(h);
    return h;
  });

  function update(t) {
    for (const h of list) {
      const was = h.on, warned = h.warn, above = h.lift;
      hazardPose(h, t, pose);
      h.x = pose.x; h.z = pose.z; h.yaw = pose.yaw; h.on = pose.on; h.warn = pose.warn; h.vx = pose.vx; h.vz = pose.vz; h.lift = pose.lift;
      if (h.track) { h.y = terrain.height(h.x, h.z) + pose.lift; h.rolled = pose.gone * h.track.len; } else h.y = h.y0 === undefined ? (h.y0 = terrain.height(h.x, h.z)) + pose.lift : h.y0 + pose.lift;
      if (h.type === 'tumble') h.items.forEach((q, k) => {
        const g = mod(pose.gone + k / h.items.length + 0.13 * (k % 3), 1); alongPath(h.track, g, scratch);
        const side = ((k * 37) % 7 - 3) * 0.8, bounce = Math.abs(Math.sin(g * h.track.len * 0.32 + k)) * 1.3;
        q.x = scratch.x - scratch.dz * side; q.z = scratch.z + scratch.dx * side; q.y = terrain.ground(q.x, q.z) + bounce; q.yaw = Math.atan2(scratch.dx, scratch.dz); q.rolled = g * h.track.len;
      });
      if (LOUD.has(h.type)) {                                              // a dropped thing "fires" when it lands
        if (h.warn > 0 && warned === 0 && h.on < 0.5) emit('hazard', { id: h.id, kind: 'warn', x: h.x, y: h.y, z: h.z });
        if (h.type === 'drop' ? h.on && above > 0 && h.lift === 0 : h.on > 0 && was === 0) emit('hazard', { id: h.id, kind: 'fire', x: h.x, y: h.y, z: h.z });
      }
    }
  }
  const scratch = {};

  /**
   * One car against every hazard near it. Solid things push the car out (kart.js reports the hit); the rest are effects.
   * `hurt(car, force, x, y, z)` reports a hit. A car that was just hit is spared for `immune` seconds, but walls stay walls.
   */
  function touch(car, dt, hurt) {
    for (const h of list) {
      const dx = car.x - h.x, dz = car.z - h.z, far = (h.track ? h.r + 6 : 0) + (h.len || 0) + (h.wid || 0) + h.r + 4;
      if (h.type !== 'tumble' && dx * dx + dz * dz > far * far) continue;
      const d = Math.hypot(dx, dz), safe = car.immune > 0;
      switch (h.type) {
        case 'drop': {
          if (!h.on || car.y > h.y + 3 || h.lift > 2.2) break;
          if (d < h.r + BODY && !safe) { spinKart(car, 0.9, dx * car.vz - dz * car.vx); slow(car, 0.6); car.immune = 2; hurt(car, 16, h.x, h.y + 1, h.z); }
          solid.x = h.x; solid.z = h.z; solid.r = h.r * 0.8; solid.top = h.y + 2.5; solid.vx = 0; solid.vz = 0; collideOne(car, solid);
          break; }
        case 'roll': {
          if (!h.on || car.y > h.y + 2 * h.r) break;
          if (d < h.r + BODY && !safe) {
            slow(car, 0.55); car.vx += h.vx * 0.5; car.vz += h.vz * 0.5; spinKart(car, 1.0, dx * h.vz - dz * h.vx);
            car.immune = 2; hurt(car, 24, h.x, h.y + 1, h.z);
          }
          break; }
        case 'sway':
          if (car.y > h.y + (h.top ?? 3)) break;
          solid.x = h.x; solid.z = h.z; solid.r = h.r; solid.top = h.y + (h.top ?? 3); solid.vx = h.vx; solid.vz = h.vz; solid.soft = h.r <= TUNE.thin; collideOne(car, solid); solid.soft = false;      // a cage gives way, a boat does not
          break;
        case 'crusher':
          if (h.on < 0.12 || car.y > h.y + 4) break;
          if (caught(h, dx, dz)) {                                       // between the jaws: chewed once and spat out forwards, never held
            if (h.on > 0.55 && !safe) { const s = Math.sin(h.yaw0), c = Math.cos(h.yaw0); car.vx = s * 17; car.vz = c * 17; car.yaw = h.yaw0; car.immune = 2; hurt(car, 15, car.x, car.y + 1, car.z); }
            break;
          }
          for (const jaw of h.jaws(h.on)) { jaw.top = h.y + 4; collideOne(car, jaw); }
          break;
        case 'jet': {
          if (h.on < 0.3 || safe || Math.abs(car.y - h.y) > 3) break;
          const s = Math.sin(h.yaw), c = Math.cos(h.yaw), a = clamp(dx * s + dz * c, 0, h.len ?? 10);
          if (Math.hypot(dx - s * a, dz - c * a) < h.r + BODY * 0.7) { slow(car, 0.7); car.immune = 1.5; hurt(car, 7, car.x, car.y + 0.8, car.z); }
          break; }
        case 'geyser':
          if (h.on < 0.3 || safe || d > h.r + BODY * 0.6 || car.y > h.y + 1.5) break;
          launch(car, 8.5); car.immune = 1.2; hurt(car, 5, h.x, h.y, h.z);
          break;
        case 'devil': {
          if (d > h.r + 1 || car.y > h.y + 8) break;
          // A devil spins one way only, so it always throws you to the same side.
          const push = 46 * (1 - smooth(h.r * 0.35, h.r + 1, d)) * (h.id & 1 ? 1 : -1) * dt, l = Math.hypot(car.vx, car.vz) || 1;
          if (car.speed > 4) { car.vx += -car.vz / l * push; car.vz += car.vx / l * push; }
          break; }
        case 'tumble':
          if (safe) break;
          for (const q of h.items) if (Math.abs(q.x - car.x) < 3 && Math.hypot(q.x - car.x, q.z - car.z) < h.r + BODY && car.y < q.y + 2) { slow(car, 0.93); car.immune = 0.8; hurt(car, 3, q.x, q.y + 0.6, q.z); break; }
          break;
        default:
      }
    }
  }
  const solid = { type: 'circle', x: 0, z: 0, r: 1, top: 0, bounce: 0.35, vx: 0, vz: 0, what: 'hazard', soft: false };
  const caught = (h, dx, dz) => Math.abs(dx * Math.sin(h.yaw0) + dz * Math.cos(h.yaw0)) < (h.wid ?? 4) / 2 + 0.6 && Math.abs(dx * Math.cos(h.yaw0) - dz * Math.sin(h.yaw0)) < (h.len ?? 12) / 2;

  return { list, update, touch };
}

const slow = (car, keep) => { car.vx *= keep; car.vy *= keep; car.vz *= keep; };

// Throws a car up from the ground. The kart model owns the flight from here on.
function launch(car, up) {
  car.vy = Math.max(car.vy, 0) + up; car.y += 0.05; car.grounded = false; car.airTime = 0; car.drift = 0;
  car.ph.contact = false; car.ph.hopping = false; car.ph.launched = false;
}

// Two jaws that meet in the middle of the lane. yaw = the driving direction, len = lane width they span, wid = thickness along the lane.
function crusherShape(h) {
  const span = (h.len ?? 12) / 2, thick = (h.wid ?? 4) / 2, s = Math.sin(h.yaw0), c = Math.cos(h.yaw0);
  const jaw = () => ({ type: 'seg', ax: 0, az: 0, bx: 0, bz: 0, r: thick, top: 0, bounce: 0.3, vx: 0, vz: 0, what: 'hazard' }), pair = [jaw(), jaw()];
  return (on) => {
    pair.forEach((q, k) => {
      const side = k ? 1 : -1, tip = side * Math.max(0, span * (1 - on)) + side * thick, root = side * (span + thick + 2);     // to the driver's right is (-cos, sin)
      q.ax = h.x0 - c * root; q.az = h.z0 + s * root; q.bx = h.x0 - c * tip; q.bz = h.z0 + s * tip;
    });
    return pair;
  };
}

/**
 * What this hazard blocks for a car that crosses it at race time t. Used by the AI. `lateral(x, z)` turns a world point into metres
 * to the right of the driver's path there. Writes [out.a, out.b], the strip it strikes, and returns
 * true if it is dangerous at that moment.
 */
export function hazardStrip(h, t, lateral, out) {
  const early = hazardPose(h, t - 0.25, pose).on > 0.2, late = hazardPose(h, t + 0.3, pose).on > 0.2, now = hazardPose(h, t, pose).on > 0.2, due = early || now || late, room = h.r + 1.7;
  if (h.type === 'crusher') { out.a = -99; out.b = 99; return due; }
  if (h.type === 'jet') {
    const len = h.len ?? 10, p = lateral(h.x0, h.z0), q = lateral(h.x0 + Math.sin(h.yaw0) * len, h.z0 + Math.cos(h.yaw0) * len);
    out.a = Math.min(p, q) - room; out.b = Math.max(p, q) + room; return due;
  }
  const at = lateral(pose.x, pose.z); out.a = at - room; out.b = at + room;
  return due;
}
const pose = {};
