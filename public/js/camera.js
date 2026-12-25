// Chase, grid and attract cameras. Smoothing happens in the car's own frame (yaw and offsets),
// because damping a world position trails by speed / k and changes the framing with speed.
import * as THREE from 'three';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

function spring(s, target, f, z, dt) {               // f in Hz, z = damping ratio
  const w = 2 * Math.PI * f, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; }
  return s.x;
}

/** Vertical field of view that gives horizontal angle hDeg at this aspect, kept in a sane range. */
export const vFov = (hDeg, aspect, lo = 40, hi = 74) => clamp(2 * Math.atan(Math.tan(hDeg * Math.PI / 360) / aspect) * 180 / Math.PI, lo, hi);

export class ChaseCam {
  constructor(car) {
    this.dist = car.cam?.dist ?? 6.8; this.height = car.cam?.height ?? 2.7; this.look = 6;
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.25, 2600);
    this.camera.layers.enableAll();
    this.yaw = null; this.back = 0; this.y = { x: 0, v: 0 }; this.kick = { x: 0, v: 0 }; this.lift = 0; this.trauma = 0; this.t = Math.random() * 50; this.fovKick = 0; this.shake = 1;
  }
  hit(a) { this.trauma = Math.min(1, this.trauma + a); }
  land(v) { if (v > 8) { this.kick.v -= Math.min(20, (v - 8) * 1.5) * this.shake; this.hit(Math.min(0.5, (v - 8) * 0.03)); } }
  /** p: interpolated pose { x, y, z, yaw, heading, speed01, boost, air, lookBack }. */
  update(p, terrain, hFov, aspect, dt) {
    if (this.yaw === null) { this.yaw = p.yaw; this.y.x = p.y; }
    this.t += dt;
    const want = p.speed01 > 0.15 ? p.yaw + wrap(p.heading - p.yaw) * 0.55 : p.yaw;      // lean towards where the car really goes, so drifts show their angle
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * (1 - Math.exp(-(p.air ? 2.2 : 6.5) * dt)));
    const yaw = this.yaw + (p.lookBack ? Math.PI : 0), sx = Math.sin(yaw), cz = Math.cos(yaw);
    this.back = damp(this.back, (p.boost ? 1.5 : 0) + 0.8 * p.speed01, p.boost ? 7 : 3, dt);
    const d = this.dist + this.back, cx = p.x - sx * d, czz = p.z - cz * d;
    if (Math.abs(this.y.x - p.y) > 12) { this.y.x = p.y; this.y.v = 0; }
    const base = clamp(spring(this.y, p.y, p.air ? 1.6 : 3.2, 1, dt), p.y - 2, p.y + 5);
    let cy = base + this.height + spring(this.kick, 0, 3.5, 0.55, dt), up = 0;
    for (let i = 1; i <= 3; i++) {                                                        // keep the boom out of the ground
      const k = i / 3, g = terrain.height(p.x + (cx - p.x) * k, p.z + (czz - p.z) * k, p.y + 2) + 0.8, line = p.y + 1 + (cy - p.y - 1) * k;
      if (line < g) up = Math.max(up, (g - line) / k);
    }
    this.lift = up > this.lift ? up : damp(this.lift, up, 4, dt); cy += Math.min(this.lift, 14);
    this.fovKick = damp(this.fovKick, this.shake * (7 * p.speed01 * p.speed01 + (p.boost ? 9 : 0)), p.boost ? 9 : 3.5, dt);
    this.trauma = Math.max(0, this.trauma - 1.5 * dt);
    const s = this.trauma * this.trauma * this.shake, n = (f) => Math.sin(this.t * f) * 0.6 + Math.sin(this.t * f * 1.73 + 1.3) * 0.4;
    const c = this.camera; c.position.set(cx, cy, czz);
    c.up.set(0, 1, 0); c.lookAt(p.x + sx * this.look, p.y + 1.15, p.z + cz * this.look);
    if (s > 1e-4) { c.rotateZ(s * 0.05 * n(61)); c.rotateX(s * 0.04 * n(53)); }
    c.aspect = aspect; c.fov = vFov(hFov, aspect) + this.fovKick; c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
}

/** Film-style cameras for the title screen: cuts between trackside, crane and car-mounted shots of a live race. */
export class AttractCam {
  constructor(track, terrain) { this.track = track; this.terrain = terrain; this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 2600); this.camera.layers.enableAll(); this.left = 0; this.kind = -1; this.pos = new THREE.Vector3(); this.aim = new THREE.Vector3(); this.p = {}; this.loc = {}; }
  cut() { this.left = 0; this.kind = 0; }
  /** centred: frame the car high in the middle (results panel below) instead of on the right (logo on the left). */
  update(poses, order, aspect, dt, centred = false) {
    const lead = poses[order[Math.min(2, order.length - 1)]] || poses[0]; if (!lead) return;
    this.left -= dt; const c = this.camera;
    if (this.left <= 0 || (this.kind === 0 && Math.hypot(lead.x - this.pos.x, lead.z - this.pos.z) > 150)) {
      this.kind = centred ? 1 : (this.kind + 1) % 3; this.left = centred ? 1e9 : [9, 8, 7][this.kind];
      const at = this.track.at(lead.s + 85, 0, undefined, this.p); this.pos.set(at.x - at.tz * (at.hw - 1.4), 0, at.z + at.tx * (at.hw - 1.4)); this.pos.y = this.terrain.height(this.pos.x, this.pos.z) + 1.5;
      this.aim.set(lead.x, lead.y + 1, lead.z); this.ang = lead.yaw + 2.4;
    }
    if (this.kind === 0) { c.fov = 30; }                                                   // trackside, long lens
    else if (this.kind === 1) { this.ang += dt * 0.25; this.pos.set(lead.x + Math.sin(this.ang) * 10.5, lead.y + 2.6, lead.z + Math.cos(this.ang) * 10.5); c.fov = 42; }
    else { const y = lead.yaw + 0.5; this.pos.set(lead.x - Math.sin(y) * 21, lead.y + 9, lead.z - Math.cos(y) * 21); c.fov = 46; }
    if (this.kind > 0) {                                                                   // stay over the road, out of cliffs and grandstands
      const l = this.track.locate(this.pos.x, this.pos.z, null, this.loc), room = l.hw - 1.2;
      if (Math.abs(l.lat) > room) { const q = this.track.at(l.along, Math.sign(l.lat) * room, l.route, this.p); this.pos.x = damp(this.pos.x, q.x, 60, dt); this.pos.z = damp(this.pos.z, q.z, 60, dt); }
    }
    this.pos.y = Math.max(this.pos.y, this.terrain.height(this.pos.x, this.pos.z) + 1.2, lead.y + 1.2 + Math.max(0, 9 - Math.hypot(this.pos.x - lead.x, this.pos.z - lead.z)) * 0.9);
    this.aim.x = damp(this.aim.x, lead.x, 8, dt); this.aim.y = damp(this.aim.y, lead.y + 0.9, 8, dt); this.aim.z = damp(this.aim.z, lead.z, 8, dt);
    c.position.copy(this.pos); c.up.set(0, 1, 0); c.lookAt(this.aim); c.aspect = aspect; c.setViewOffset(aspect, 1, centred ? 0 : -0.2 * aspect, centred ? 0.24 : 0, aspect, 1); c.updateProjectionMatrix();    // the logo owns the left side c.updateMatrixWorld();
  }
}
