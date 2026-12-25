// Turns car state and race events into particles, tyre marks and camera shake.
import { SURF } from './sim/surfaces.js';
import { createRibbons } from './ribbons.js';

const SPRAY = { [SURF.dirt]: ['dust', 1], [SURF.rock]: ['dust', 0.55], [SURF.sand]: ['sand', 1.15], [SURF.loose]: ['sand', 1.5], [SURF.salt]: ['salt', 1], [SURF.mud]: ['mud', 1.1], [SURF.water]: ['water', 1.5], [SURF.deep]: ['water', 1.5] };

// Soft ground takes a print from every wheel that rolls over it; hard ground only shows slides and brakes.
const TRACK = { [SURF.dirt]: 0.20, [SURF.salt]: 0.32, [SURF.sand]: 0.45, [SURF.loose]: 0.6, [SURF.mud]: 0.6 };

export function createEffects({ particles, skids, terrain }) {
  const acc = [], rnd = () => Math.random() * 2 - 1, ribbons = createRibbons(particles.points.parent);
  const burst = (kind, n, x, y, z, vx, vy, vz, spread, scale = 1) => { for (let i = 0; i < n; i++) particles.emit(kind, x + rnd() * 0.5, y + Math.random() * 0.4, z + rnd() * 0.5, vx + rnd() * spread, vy + Math.random() * spread, vz + rnd() * spread, scale * (0.7 + Math.random() * 0.6)); };

  return {
    /** car: CarState, p: interpolated pose, rig: car model, near: 0..1 (1 = close to some player). */
    car(car, p, rig, near, dt) {
      const a = acc[car.i] || (acc[car.i] = { dust: 0, boost: 0, smoke: 0 }), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
      const at = (v, out) => { out.x = p.x + cy * v.x + sy * v.z; out.z = p.z - sy * v.x + cy * v.z; return out; };   // local (+x left, +z forward) to world
      const rear = rig.rear, slide = Math.min(1, Math.abs(car.slip) * 2.2 + (car.drift ? 0.5 : 0));
      if (car.grounded && car.speed > 3 && !car.respawn) {
        const spray = SPRAY[car.surf];
        if (spray) {
          a.dust += dt * spray[1] * near * (0.2 + 0.6 * Math.min(1, car.speed / 40) + slide * 1.1 + (car.boosting ? 0.4 : 0)) * (spray[0] === 'water' ? 95 : 40);
          while (a.dust > 1) { a.dust--; const w = rear[(Math.random() * rear.length) | 0], q = at(w, tmp); const k = 0.18 + Math.random() * 0.2;
            particles.emit(spray[0], q.x + rnd() * 0.25, p.y + 0.12, q.z + rnd() * 0.25, car.vx * k + rnd() * 1.6, 0.9 + Math.random() * (2 + car.speed * 0.06), car.vz * k + rnd() * 1.6, spray[0] === 'water' ? 0.55 + Math.random() * 0.55 : 0.6 + Math.random() * 0.55 + slide * 0.4); }
        } else if (slide > 0.45) { a.dust += dt * slide * near * 30; while (a.dust > 1) { a.dust--; const q = at(rear[(Math.random() * rear.length) | 0], tmp); particles.emit('smoke', q.x, p.y + 0.15, q.z, car.vx * 0.2 + rnd(), 0.8 + Math.random(), car.vz * 0.2 + rnd(), 0.7); } }
      }
      if (near > 0.3) for (let i = 0; i < rear.length; i++) { const q = at(rear[i], tmp); skids.mark(car.i * 8 + i, q.x, p.y, q.z, p.yaw, car.surf, car.grounded && !car.respawn ? Math.max(slide > 0.3 ? slide : 0, car.braking && car.speed > 12 ? 0.6 : 0, TRACK[car.surf] || 0) : 0); }
      if (car.boosting) { a.boost += dt * 70 * near; while (a.boost > 1) { a.boost--; const e = rig.exhausts[(Math.random() * rig.exhausts.length) | 0], q = at(e, tmp); particles.emit('boost', q.x, p.y + e.y, q.z, car.vx * 0.72 + rnd() * 1.2, 0.4 + Math.random(), car.vz * 0.72 + rnd() * 1.2, 0.7 + Math.random() * 0.5); } }
      const pipes = rig.exhausts, kind = car.boosting && near > 0 ? car.boostKind : null;
      for (let i = 0; i < 2; i++) { const e = pipes[i ? pipes.length - 1 : 0], q = at(e, tmp); ribbons.trace(car.i * 2 + i, q.x, p.y + e.y, q.z, -cy, sy, kind); }
      if (car.limping) { a.smoke += dt * 14; while (a.smoke > 1) { a.smoke--; const q = at(rig.engine, tmp); particles.emit('smoke', q.x, p.y + rig.engine.y, q.z, car.vx * 0.4 + rnd() * 0.5, 1.8 + Math.random(), car.vz * 0.4 + rnd() * 0.5, 1.2); } }
    },
    /** e: race event. cam: the chase camera of that car's player, if it has one. */
    event(e, race, cam) {
      const c = race.cars[e.car];
      switch (e.t) {
        case 'hit': {
          const f = Math.min(1, e.force / 26), x = e.x ?? c.x, y = (e.y ?? c.y) + 0.6, z = e.z ?? c.z;
          burst('spark', 6 + f * 26, x, y, z, c.vx * 0.4, 2, c.vz * 0.4, 5 + f * 8); if (f > 0.35) burst('debris', f * 10, x, y, z, c.vx * 0.5, 3, c.vz * 0.5, 5);
          cam?.hit(0.2 + f * 0.55); break; }
        case 'land': { cam?.land(e.impact); if (e.impact > 7) { const k = SPRAY[c.surf]?.[0] || 'dust'; burst(k, Math.min(34, e.impact * 1.6), c.x, c.y + 0.1, c.z, c.vx * 0.35, 1, c.vz * 0.35, 5, 1.3); if (e.impact > 18) burst('spark', 14, c.x, c.y + 0.2, c.z, c.vx * 0.6, 1, c.vz * 0.6, 5); } break; }
        case 'splash': {                                       // two wings of water thrown sideways, so the driver still sees the road
          const l = Math.hypot(c.vx, c.vz) || 1, px = -c.vz / l, pz = c.vx / l, n = Math.min(22, 8 + e.force * 0.8), y = Math.max(c.y, terrain.waterY);
          for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const o = 4 + Math.random() * (4 + e.force * 0.3); particles.emit('water', c.x + px * s * 1.3 + rnd() * 0.4, y + 0.1, c.z + pz * s * 1.3 + rnd() * 0.4, c.vx * 0.55 + px * s * o, 2.5 + Math.random() * (2 + e.force * 0.16), c.vz * 0.55 + pz * s * o, 0.6 + Math.random() * 0.7); }
          cam?.hit(0.15); break; }
        case 'trick': burst('spark', 18, c.x, c.y + 0.8, c.z, c.vx * 0.8, 2, c.vz * 0.8, 6); break;
        case 'boost': cam?.hit(e.kind === 'fuel' ? 0.16 : 0.1); break;
        case 'rocket': if (e.kind === 'perfect' || e.kind === 'good') burst('dust', 40, c.x, c.y + 0.1, c.z, -c.vx * 0.2, 2, -c.vz * 0.2, 6, 1.5); else if (e.kind === 'flooded') burst('smoke', 24, c.x, c.y + 0.9, c.z, 0, 2, 0, 2, 1.4); break;
        case 'pickup': case 'itemGet': burst('spark', 14, c.x, c.y + 1, c.z, c.vx, 2, c.vz, 4); break;
        case 'empty': burst('smoke', 26, c.x, c.y + 1, c.z, c.vx * 0.5, 2, c.vz * 0.5, 2, 1.5); break;
        case 'rammed': burst('spark', e.hard ? 44 : 24, e.x, e.y, e.z, c.vx * 0.6, 3, c.vz * 0.6, 10); burst('debris', e.hard ? 16 : 7, e.x, e.y, e.z, c.vx * 0.6, 4, c.vz * 0.6, 6); cam?.hit(e.hard ? 0.7 : 0.45); break;
        case 'oilLand': burst('mud', 26, e.x, e.y + 0.1, e.z, 0, 2, 0, 5, 1.1); break;
        case 'slicked': case 'harpoonHit': cam?.hit(0.35); break;
        case 'respawn': burst('dust', 40, c.x, c.y, c.z, 0, 3, 0, 5, 1.6); break;
        default:
      }
    },
    reset() { acc.length = 0; skids.clear(); ribbons.clear(); },
  };
}
const tmp = { x: 0, z: 0 };
