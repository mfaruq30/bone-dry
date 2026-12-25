// Jerrycans, crates and the three things a crate can hold. One slot per car, no roulette: what you get depends on how far
// behind the leader you are, never on your place.
import { spinKart } from './kart.js';

export const ITEMS = {
  can: { litres: 0.10, back: 20, reach: 2.5 },               // share of the tank; seconds until it returns; grab radius
  crate: { back: 5, reach: 2.6 },
  oil: { r: 2.2, side: 3.6, life: 20, grip: 0.35, time: 1.0, range: 60, aim: 0.3, flight: 0.65, lead: 7, splat: 3 },   // side = gap between the three puddles of a drop; the rest is for a throw
  harpoon: { range: 38, aim: 0.21, speed: 95, time: 3, drain: 0.055, most: 3.4, snap: 48, pull: 5 },   // drain = share of the victim's tank per second
  ether: { time: 1.6 },
};
// [metres behind the leader, then the chances]
const TABLE = [[60, { oil: 60, harpoon: 30, ether: 10 }], [250, { oil: 38, harpoon: 34, ether: 28 }], [1e9, { oil: 20, harpoon: 25, ether: 55 }]];

/** `emit(type, fields)` receives the contract's events; `rng` is the race's seeded generator. */
export function createItems(terrain, rng, emit) {
  const pickups = terrain.pickups.map((p) => ({ id: p.id, kind: p.kind, x: p.x, y: p.y, z: p.z, s: p.s, lat: p.lat, route: p.route, live: true, wait: 0 }));
  const slicks = [], harpoons = [], thrown = [];
  let nextId = 1;

  const roll = (behind) => {
    const chances = TABLE.find(([limit]) => behind < limit)[1];
    let r = rng() * 100; for (const [item, share] of Object.entries(chances)) { r -= share; if (r < 0) return item; }
    return 'oil';
  };

  function grab(car, leaderProgress) {
    for (const p of pickups) {
      if (!p.live) continue;
      const dx = p.x - car.x, dz = p.z - car.z, reach = p.kind === 'crate' ? ITEMS.crate.reach : ITEMS.can.reach;
      if (dx * dx + dz * dz > reach * reach || Math.abs(car.y - p.y) > 3) continue;
      p.live = false; p.wait = p.kind === 'crate' ? ITEMS.crate.back : ITEMS.can.back;
      emit('pickup', { car: car.i, kind: p.kind, x: p.x, y: p.y, z: p.z });
      if (p.kind === 'jerrycan') car.fuel = Math.min(car.tank, car.fuel + ITEMS.can.litres * car.tank);
      else if (!car.item) { car.item = roll(leaderProgress - car.progress); emit('itemGet', { car: car.i, item: car.item }); }
    }
  }

  /** The car in front that a harpoon (or oil, with its own `reach` and `aim`) sent off now would hit, or null. Shared by the shot, the AI and the HUD's aim mark. */
  function target(car, cars, { range, aim } = ITEMS.harpoon) {
    let best = null, bd = range;
    for (const o of cars) {
      if (o === car || o.finished || o.respawn > 0 || Math.abs(o.y - car.y) > 5) continue;
      const dx = o.x - car.x, dz = o.z - car.z, d = Math.hypot(dx, dz);
      const off = Math.atan2(dx, dz) - car.yaw, a = Math.abs(off - Math.round(off / (2 * Math.PI)) * 2 * Math.PI);
      if (d > 2 && d < bd && a < aim + 2 / d) { bd = d; best = o; }
    }
    return best;
  }

  const puddle = (from, x, z, y, r, hit = new Set([from])) => slicks.push({ id: nextId++, from, x, y: terrain.height(x, z, y), z, r, age: 0, life: ITEMS.oil.life, hit });

  /**
   * Fires the item in the slot. False if the slot is empty. Oil flies onto the road just ahead of a rival in front;
   * with nobody there, or while looking back, three puddles drop across the road behind.
   */
  function use(car, cars, behind = false) {
    const item = car.item; if (!item) return false;
    car.item = null;
    if (item === 'oil') {
      const O = ITEMS.oil, o = behind ? null : target(car, cars, O);
      if (o) {
        const v = o.speed || 1, t = O.flight + O.lead / Math.max(12, v);
        thrown.push({ id: nextId++, from: car.i, t: 0, x: car.x, y: car.y + 1.2, z: car.z, x0: car.x, y0: car.y + 1.2, z0: car.z, x1: o.x + o.vx * t, z1: o.z + o.vz * t });
      } else {
        const s = Math.sin(car.yaw), c = Math.cos(car.yaw), hit = new Set([car.i]);
        for (const k of [-1, 0, 1]) puddle(car.i, car.x - s * (4.6 + Math.abs(k)) - c * k * O.side, car.z - c * (4.6 + Math.abs(k)) + s * k * O.side, car.y, O.r, hit);
      }
      emit('itemUse', { car: car.i, item, thrown: !!o }); return true;
    } else if (item === 'harpoon') {
      const o = target(car, cars);
      harpoons.push({ id: nextId++, from: car.i, to: -1, aim: o ? o.i : -1, t: 0, x: car.x, y: car.y + 0.9, z: car.z, yaw: car.yaw, flown: 0, held: 0 });
    } else car.etherTime = ITEMS.ether.time;
    emit('itemUse', { car: car.i, item });
    return true;
  }

  function tickHarpoon(h, cars, dt) {
    const a = cars[h.from], H = ITEMS.harpoon;
    if (h.to < 0) {                                    // in flight: t = share of the range flown
      const o = h.aim >= 0 ? cars[h.aim] : null, step = (H.speed + Math.max(0, a.speed) * 0.6) * dt;
      if (o) {
        const dx = o.x - h.x, dy = o.y + 0.8 - h.y, dz = o.z - h.z, d = Math.hypot(dx, dy, dz);
        if (d < step + 1.6) {
          if (o.immune > 0) return false;
          h.to = o.i; h.t = 0; h.x = o.x; h.y = o.y + 0.8; h.z = o.z; o.hooked = h.from; emit('harpoonHit', { car: o.i, by: h.from });
          return true;
        }
        h.x += dx / d * step; h.y += dy / d * step; h.z += dz / d * step; h.yaw = Math.atan2(dx, dz);
      } else { h.x += Math.sin(h.yaw) * step; h.z += Math.cos(h.yaw) * step; h.y = Math.max(h.y, terrain.ground(h.x, h.z) + 0.6); }
      h.flown += step; h.t = Math.min(1, h.flown / (H.range * 1.8));
      return h.t < 1;
    }
    const o = cars[h.to], dx = o.x - a.x, dz = o.z - a.z, d = Math.hypot(dx, dz) || 1;    // hooked: t = share of the siphon time used
    h.t += dt / H.time; h.x = o.x; h.y = o.y + 0.8; h.z = o.z;
    if (o.braking && o.pumping === false) h.held += dt;
    if (h.t >= 1 || d > H.snap || h.held > 0.35 || o.respawn > 0 || a.respawn > 0 || o.finished) { o.hooked = -1; o.immune = Math.max(o.immune, 2); return false; }
    const litres = Math.min(H.most, H.drain * o.tank) * dt, got = Math.min(litres, o.fuel);
    o.fuel -= got; a.fuel = Math.min(a.tank, a.fuel + got); a.stats.stolen += got;
    if (d > 6) {                                      // the cable pulls the two together, the lighter one more
      const share = o.mass / (a.mass + o.mass), f = H.pull * dt / d;
      a.vx += dx * f * share; a.vz += dz * f * share; o.vx -= dx * f * (1 - share); o.vz -= dz * f * (1 - share);
    }
    return true;
  }

  function tick(cars, dt) {
    for (const p of pickups) if (!p.live && (p.wait -= dt) <= 0) p.live = true;
    for (let i = thrown.length - 1; i >= 0; i--) {
      const o = thrown[i]; o.t = Math.min(1, o.t + dt / ITEMS.oil.flight); const y1 = terrain.height(o.x1, o.z1, o.y0 + 2);
      o.x = o.x0 + (o.x1 - o.x0) * o.t; o.z = o.z0 + (o.z1 - o.z0) * o.t; o.y = o.y0 + (y1 - o.y0) * o.t + 14 * o.t * (1 - o.t);
      if (o.t < 1) continue;
      thrown.splice(i, 1); puddle(o.from, o.x1, o.z1, o.y0 + 2, ITEMS.oil.splat); emit('oilLand', { car: o.from, x: o.x1, y: y1, z: o.z1 });
    }
    for (let i = slicks.length - 1; i >= 0; i--) {
      const s = slicks[i]; s.age += dt;
      if (s.age >= s.life) { slicks.splice(i, 1); continue; }
      for (const c of cars) {
        if (s.hit.has(c.i) || c.immune > 0 || c.respawn > 0 || !c.grounded) continue;
        const dx = c.x - s.x, dz = c.z - s.z; if (dx * dx + dz * dz > (s.r + 0.9) ** 2 || Math.abs(c.y - s.y) > 2) continue;
        s.hit.add(c.i); c.slickTime = ITEMS.oil.time; c.immune = 2; s.life -= 7;                     // every tyre carries some of it away
        if (c.speed > 14) spinKart(c, ITEMS.oil.time);
        emit('slicked', { car: c.i, by: s.from });
      }
    }
    for (let i = harpoons.length - 1; i >= 0; i--) if (!tickHarpoon(harpoons[i], cars, dt)) harpoons.splice(i, 1);
  }

  return { pickups, slicks, harpoons, thrown, grab, target, use, tick };
}
