// Hitting rivals on purpose. kart.js trades momentum between two cars; this decides who rammed whom and what it costs the one who was hit.
import { spinKart } from './kart.js';

export const RAM = {
  min: 6, hard: 15,             // closing speed (m/s, after the factors below) that makes a rival slip, and that spins them
  slow: 0.16, slip: 0.8,        // share of speed lost, seconds of lost grip
  spin: 0.75, rest: 1.8,        // seconds of spin, seconds nobody can touch them afterwards
  boost: 1.45, aiOnHuman: 0.7,  // a boosting rammer hits harder; rivals hit people a little softer
  keep: 0.6,                    // share of the speed lost in the hit that the rammer gets back
};

/**
 * Call right after collideKarts. `av`, `bv` are [vx, vz] from before the contact, `force` is what collideKarts returned.
 * Emits 'rammed' { car, by, hard } and returns the rammer, or null when it was only a brush.
 */
export function ram(a, b, av, bv, force, emit) {
  if (force < RAM.min * 0.6) return null;
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 1, pushA = (av[0] * dx + av[1] * dz) / d, pushB = -(bv[0] * dx + bv[1] * dz) / d;
  if (Math.abs(pushA - pushB) < 2) return null;                     // both drove into it
  const [by, car, was] = pushA > pushB ? [a, b, av] : [b, a, bv];
  if (car.immune > 0 || car.finished || by.finished || car.pumping || car.spin > 0) return null;
  const weight = Math.sqrt(Math.min(2, Math.max(0.55, by.mass / car.mass)));
  const blow = force * weight * (by.boosting ? RAM.boost : 1) * (by.human < 0 && car.human >= 0 ? RAM.aiOnHuman : 1);
  if (blow < RAM.min) return null;
  const hard = blow >= RAM.hard, keep = 1 - RAM.slow * (hard ? 1.4 : 1);
  car.vx *= keep; car.vz *= keep; car.slickTime = Math.max(car.slickTime, RAM.slip); car.immune = RAM.rest;
  if (hard && car.speed > 10) spinKart(car, RAM.spin);
  by.vx += (was[0] - by.vx) * RAM.keep; by.vz += (was[1] - by.vz) * RAM.keep;
  emit('rammed', { car: car.i, by: by.i, hard, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 0.6, z: (a.z + b.z) / 2 });
  return by;
}
