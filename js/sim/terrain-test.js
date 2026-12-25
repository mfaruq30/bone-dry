// A small stand-in for sim/terrain.js: same interface, any ground you like. For tests, tools and dev pages.
import { SURF } from './surfaces.js';

const STEP_UP = 0.7;          // a ramp or deck higher than this above the car is not the car's ground (it drives under or beside it)
const FACE = 0.1;             // half thickness of a ramp face

// Height of a ramp above its base at (x, z); 0 outside.
function rampHeight(ramp, x, z) {
  const s = Math.sin(ramp.yaw), c = Math.cos(ramp.yaw), dx = x - ramp.x, dz = z - ramp.z;
  const along = dx * s + dz * c, across = dx * c - dz * s;
  if (along < 0 || along > ramp.length || Math.abs(across) > ramp.width / 2) return 0;
  return rampProfile(ramp, along);
}

/** Height of a ramp `along` metres from its foot. The entry curves up over `blend` metres. */
export function rampProfile(ramp, along) {
  const m = Math.tan(ramp.angle * Math.PI / 180);
  return along < ramp.blend ? m * along * along / (2 * ramp.blend) : m * (along - ramp.blend / 2);
}

/**
 * @param {object} [o]
 * @param {number | ((x: number, z: number) => number)} [o.surface]  SURF id, or a function
 * @param {number | ((x: number, z: number) => number)} [o.height]   metres, or a function
 * @param {{x, z, yaw, width, length, angle, blend?}[]} [o.ramps]    angle in degrees; the car enters at (x, z) heading `yaw`
 * @param {number[][]} [o.walls]   [ax, az, bx, bz, top = 2]
 * @param {{x, z, r, top?, bounce?}[]} [o.props]
 * @param {number} [o.box]         half side of a closed square wall; 0 = open
 * @param {number} [o.waterY]
 * @returns {{ height, surface, query, waterY: number, colliders: object[], ramps: object[] }}
 */
export function createTestTerrain({ surface = SURF.tar, height = 0, ramps = [], walls = [], props = [], box = 0, waterY = -3 } = {}) {
  const base = typeof height === 'function' ? height : () => height;
  const surfaceAt = typeof surface === 'function' ? surface : () => surface;
  const placed = ramps.map((r) => ({ yaw: 0, width: 10, length: 20, angle: 15, blend: 8, ...r }));
  const colliders = [];

  for (const [ax, az, bx, bz, top = 2] of walls) colliders.push({ type: 'seg', ax, az, bx, bz, r: 0.3, top });
  for (const p of props) colliders.push({ type: 'circle', top: 3, bounce: 0.3, ...p });
  if (box) for (const [ax, az, bx, bz] of [[-box, -box, box, -box], [box, -box, box, box], [box, box, -box, box], [-box, box, -box, -box]]) colliders.push({ type: 'seg', ax, az, bx, bz, r: 0.5, top: 1e3 });
  for (const r of placed) addRampFaces(colliders, r, base);

  return {
    waterY, colliders, ramps: placed,
    height(x, z, yHint = Infinity) {
      const ground = base(x, z);
      let h = ground;
      for (const r of placed) { const t = ground + rampHeight(r, x, z); if (t > h && t <= yHint + STEP_UP) h = t; }
      return h;
    },
    surface: surfaceAt,
    query(x, z, r, out = []) {
      out.length = 0;
      for (const c of colliders) if (distanceTo(c, x, z) <= r + c.r) out.push(c);
      return out;
    },
  };
}

function distanceTo(c, x, z) {
  if (c.type === 'circle') return Math.hypot(x - c.x, z - c.z);
  const ex = c.bx - c.ax, ez = c.bz - c.az;
  const t = Math.max(0, Math.min(1, ((x - c.ax) * ex + (z - c.az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - c.ax - ex * t, z - c.az - ez * t);
}

// Sides and back of a ramp as one-sided segments, cut into short pieces so the top follows the slope.
// One-sided, and lower than the drivable surface, so a car that is ON the ramp never hits its own ramp.
function addRampFaces(out, ramp, base) {
  const s = Math.sin(ramp.yaw), c = Math.cos(ramp.yaw), half = ramp.width / 2, n = Math.max(1, Math.round(ramp.length / 4));
  const at = (along, across) => [ramp.x + s * along + c * across, ramp.z + c * along - s * across];
  const add = (a, b, along, nx, nz) => {
    const rise = rampProfile(ramp, along) - STEP_UP;
    if (rise > 0) out.push({ type: 'seg', ax: a[0], az: a[1], bx: b[0], bz: b[1], r: FACE, top: base((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) + rise, nx, nz });
  };
  for (let i = 0; i < n; i++) {
    const a0 = ramp.length * i / n, a1 = ramp.length * (i + 1) / n;
    for (const side of [-1, 1]) add(at(a0, half * side), at(a1, half * side), a0, c * side, -s * side);
  }
  add(at(ramp.length, -half), at(ramp.length, half), ramp.length, s, c);
}
