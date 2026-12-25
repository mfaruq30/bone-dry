// Turns a CarState into motion: body heave, pitch and roll, wheels, driver, loose cargo, flames, lamps, dirt.
// Everything ends up in one small bone texture, so a moving car is still a single draw call.
import * as THREE from 'three';
import { SURF } from '../sim/surfaces.js';
import { BONE } from './parts.js';

const { clamp, lerp } = THREE.MathUtils;
const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
const wobble = (t, s) => Math.sin(t * 1.0 + s) * .5 + Math.sin(t * 2.17 + s * 2.3) * .3 + Math.sin(t * 4.31 + s * 1.7) * .2;   // cheap smooth noise, -1..1

// How rough each surface feels to the wheels (metres of travel at speed) and how fast it paints the car.
const BUMP = []; BUMP[SURF.tar] = .010; BUMP[SURF.dirt] = .026; BUMP[SURF.rock] = .040; BUMP[SURF.salt] = .008; BUMP[SURF.sand] = .022; BUMP[SURF.loose] = .045; BUMP[SURF.mud] = .040; BUMP[SURF.water] = .020; BUMP[SURF.deep] = .015;

class Spring {
  constructor(k, z) { this.k = k; this.c = 2 * z * Math.sqrt(k); this.x = 0; this.v = 0; }
  step(target, dt) { this.v += (this.k * (target - this.x) - this.c * this.v) * dt; this.x += this.v * dt; return this.x; }
}

/** The bit of THREE.Skeleton the renderer needs, without Bone objects: matrices are written here directly, in car space. */
export class CarBones {
  constructor(count) {
    const size = Math.max(4, Math.ceil(Math.sqrt(count * 4) / 4) * 4);
    this.boneMatrices = new Float32Array(size * size * 4); this.bones = []; this.dirty = true;
    this.boneTexture = new THREE.DataTexture(this.boneMatrices, size, size, THREE.RGBAFormat, THREE.FloatType);
    for (let i = 0; i < count; i++) this.boneMatrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
  }
  update() { if (this.dirty) { this.boneTexture.needsUpdate = true; this.dirty = false; } }   // called by the renderer once per pass: upload only once per frame
  dispose() { this.boneTexture.dispose(); }
}

const PIVOT = [0, .35, 0], ENGINE = [0, .7, 0];                      // points the body rocks around
const _a = new THREE.Matrix4(), _b = new THREE.Matrix4(), _e = new THREE.Euler(), _ax = new THREE.Vector3();

/** Pose of one car. rig = { wheels, rig, loose, def } from assemble(). */
export class CarPose {
  constructor(built, bones) {
    this.b = built; this.bones = bones; this.n = built.wheels.length; this.centres = built.wheels.map((w) => [w.x, w.y, w.z]); this.knuckle = new THREE.Matrix4(); this.body = new THREE.Matrix4(); this.driver = new THREE.Matrix4();
    this.t = Math.random() * 60; this.spin = new Float32Array(this.n); this.travel = new Float32Array(this.n);
    this.roll = new Spring(95, .42); this.pitch = new Spring(85, .45); this.heave = new Spring(240, .55); this.swingX = new Spring(38, .16); this.swingZ = new Spring(38, .16); this.lean = new Spring(60, .7);
    this.yaw = null; this.v = 0; this.rate = 0; this.long = 0; this.steer = 0; this.brake = 0; this.power = 0; this.pop = 0; this.heat = 0; this.lamp = 1; this.throttle = 0; this.flow = .1; this.flag = Math.random() * 20; this.sway = 0; this.blur = 0;
    this.kind = 'fuel'; this.stretch = 1; this.mud = 0; this.wet = 0; this.dust = .45;
  }

  // parent * rotation about a pivot, written to bone i. e = Euler angles
  _pivot(i, parent, p, x, y, z, dy = 0, out = _b) {
    _a.makeRotationFromEuler(_e.set(x, y, z)); const m = _a.elements;
    m[12] = p[0] - (m[0] * p[0] + m[4] * p[1] + m[8] * p[2]); m[13] = p[1] + dy - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2]); m[14] = p[2] - (m[2] * p[0] + m[6] * p[1] + m[10] * p[2]);
    if (parent) out.multiplyMatrices(parent, _a); else out.copy(_a);
    if (i >= 0) out.toArray(this.bones.boneMatrices, i * 16);
    return out;
  }

  step(dt, s) {
    dt = clamp(dt || 0, 0, .05); if (!dt) dt = 1e-4;
    const { wheels, def, rig, loose } = this.b, n = this.n, T = def.travel, v = s.v ?? 0, top = s.top || 48, speed = Math.abs(s.speed ?? v), thr = s.throttle ?? 0, grounded = s.grounded !== false, limp = !!s.limping, spd = Math.min(1, speed / top);
    const t = (this.t += dt), surf = s.surf ?? SURF.dirt;

    // accelerations from the state itself, so nobody has to send them
    let rate = 0; if (this.yaw !== null && s.yaw !== undefined) { rate = s.yaw - this.yaw; rate = Math.atan2(Math.sin(rate), Math.cos(rate)) / dt; if (Math.abs(rate) > 9) rate = 0; }
    this.yaw = s.yaw ?? this.yaw; this.rate = damp(this.rate, rate, 18, dt);
    const acc = clamp((v - this.v) / dt, -60, 60); this.v = v; this.long = damp(this.long, Math.abs(v) < .3 && Math.abs(acc) > 50 ? 0 : acc, 14, dt);
    const latA = grounded ? v * this.rate : 0, soft = def.soft, steer = (this.steer = damp(this.steer, s.steer ?? 0, 14, dt)), drift = s.drift || 0;

    // body on its springs
    const rollT = clamp(latA * .0050 * soft - drift * .035 * soft, -.135, .135) - (grounded ? 0 : steer * .08);
    const squat = s.boosting ? .050 : 0, pitchT = clamp(-this.long * .0046 * soft, -.10, .12) - squat * (.6 + .4 * soft);
    const bump = (BUMP[surf] ?? .02) * Math.min(1, speed / 22) * (grounded ? 1 : 0), rough = t * (8 + speed * .55);
    const roll = this.roll.step(rollT + wobble(rough * .7, 1) * bump * .30, dt), pitch = this.pitch.step(pitchT + wobble(rough * .8, 5) * bump * .35, dt);
    const heave = this.heave.step(clamp((s.susp ?? 0) * (.45 + T * 2.2), -T * 1.15, T * .9) + wobble(rough, 9) * bump * .5 + (grounded ? 0 : T * .35), dt);
    // idle shake; a starving engine shudders in fits
    const revs = 34 + 40 * Math.max(thr, spd * .7), idle = .0022 + .0020 * thr + (s.boosting ? .004 : 0);
    const fit = limp ? Math.max(0, wobble(t * 3.1, 2)) ** 2 : 0, buck = fit * Math.sin(t * 46) * .018;
    const B = this._pivot(BONE.BODY, null, PIVOT, pitch + buck * .8 + Math.sin(t * revs * .7) * idle * .25, 0, roll + buck * .7 + Math.sin(t * revs) * idle * .8, heave + Math.sin(t * revs * 1.3) * idle * .5 + Math.abs(buck) * .5, this.body);
    this._pivot(BONE.ENGINE, B, ENGINE, 0, 0, Math.sin(t * revs * 1.1) * (.006 + .008 * thr) * (limp ? 1 + fit * 5 : 1), Math.sin(t * revs * .9) * (.0025 + (s.boosting ? .005 : .001)));

    // driver leans into the bend, looks where he is going, and works the wheel
    const lean = this.lean.step(clamp(-steer * .16 - latA * -.0016 - drift * .10, -.30, .30), dt);
    const D = this._pivot(BONE.DRIVER, B, rig.seat, clamp(-this.long * -.004 + (s.boosting ? -.10 : 0), -.16, .16) + wobble(rough, 3) * bump * .8, 0, lean, 0, this.driver);
    this._pivot(BONE.HEAD, D, rig.neck, (s.boosting ? .10 : 0) + wobble(rough * 1.2, 6) * bump * 1.2, -steer * .55 - drift * .25, -(lean + roll) * .7);
    if (rig.tilt === null) this._pivot(BONE.STEER, B, rig.wheel, 0, -steer * .45, 0);
    else { _a.makeRotationAxis(_ax.set(0, Math.sin(rig.tilt), -Math.cos(rig.tilt)), -steer * 1.9); const m = _a.elements, p = rig.wheel; m[12] = p[0] - (m[0] * p[0] + m[4] * p[1] + m[8] * p[2]); m[13] = p[1] - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2]); m[14] = p[2] - (m[2] * p[0] + m[6] * p[1] + m[10] * p[2]); _b.multiplyMatrices(B, _a).toArray(this.bones.boneMatrices, BONE.STEER * 16); }
    this._pivot(BONE.LOOSE, B, loose, clamp(this.swingX.step(clamp(this.long * .012, -.5, .5) + wobble(rough, 12) * bump * 4, dt), -.8, .8), 0, clamp(this.swingZ.step(clamp(-latA * .010, -.5, .5), dt), -.8, .8));

    // wheels
    const lock = s.braking && speed > 6 && !(s.boosting) ? .45 : 1, max = lerp(.42, .16, spd);
    let fastest = 0;
    for (let i = 0; i < n; i++) {
      const w = wheels[i], rear = w.z < 0, c = this.centres[i];
      const target = grounded ? Math.max(0, wobble(rough + i * 1.7 - w.z * .8, i * 2.1)) * bump * Math.min(1.6, T * 9) : -T * .75;
      this.travel[i] = damp(this.travel[i], target, grounded ? 30 : 9, dt);
      let rps = v / w.R; if (rear && thr > .8 && speed < 12 && !limp) rps += (12 - speed) * 1.6 * (s.boosting ? 1.6 : 1); if (rear && !grounded) rps += thr * 14;
      rps = Math.sign(rps) * 42 * Math.tanh(Math.abs(rps * lock) / 42); fastest = Math.max(fastest, Math.abs(rps));   // cap below the rate where lugs strobe backwards
      this.spin[i] = (this.spin[i] + rps * dt) % (Math.PI * 2);
      this._pivot(BONE.HUB + i, null, c, 0, 0, 0, this.travel[i]);
      const K = this._pivot(BONE.HUB + n + i, null, c, 0, w.steer ? -steer * max : 0, 0, this.travel[i], this.knuckle);
      this._pivot(BONE.HUB + 2 * n + i, K, c, this.spin[i], 0, 0);
    }
    this.blur = clamp((fastest - 14) / 18, 0, .9);
    this.bones.dirty = true;

    // lamps, heat, flames
    this.brake = damp(this.brake, s.braking || s.pumping ? 1 : 0, s.braking ? 40 : 14, dt);
    this.lamp = damp(this.lamp, limp ? .25 + .5 * (wobble(t * 9, 4) > .1) : 1, 20, dt);
    if (this.throttle > .6 && thr < .3 && speed > 14 && !limp) this.pop = .16; if (limp && fit > .55 && this.pop <= 0) this.pop = .07;   // backfires
    this.throttle = damp(this.throttle, thr, 12, dt); this.pop -= dt;
    const on = !!s.boosting; if (on) this.kind = s.boostKind || 'fuel';
    this.power = on ? damp(this.power, 1, 22, dt) : damp(this.power, this.pop > 0 ? .5 : 0, this.pop > 0 ? 40 : 9, dt);
    this.stretch = damp(this.stretch, on ? .95 + .42 * Math.min(1, (s.hold || 0) / 3.5) : .5, on ? 10 : 5, dt);     // the longer you hold it, the more it burns
    this.heat = damp(this.heat, on ? .75 + .35 * Math.min(1, (s.hold || 0) / 3) : .12 * thr, on ? 1.6 : .7, dt);

    // cloth
    const vf = s.vx === undefined ? v : s.vx * Math.sin(s.yaw || 0) + s.vz * Math.cos(s.yaw || 0), vl = s.vx === undefined ? 0 : s.vx * Math.cos(s.yaw || 0) - s.vz * Math.sin(s.yaw || 0);
    this.flow = damp(this.flow, .10 + .90 * (1 - Math.exp(-speed / 11)), 4, dt); this.flag += dt * (2.2 + 17 * this.flow);
    this.sway = damp(this.sway, speed > 3 ? clamp(Math.atan2(vl, Math.max(Math.abs(vf), 3)), -.9, .9) : .25 * wobble(t * .7, 8), 7, dt);

    // dirt: mud goes on in a second or two, water takes it off, sun dries it
    const deepWater = surf === SURF.water || surf === SURF.deep;
    if (grounded) this.mud = surf === SURF.mud ? Math.min(.78, this.mud + dt * .5 * Math.min(1, speed / 10)) : deepWater ? Math.max(0, this.mud - dt * .9) : Math.max(0, this.mud - dt * .035);
    this.wet = deepWater && grounded ? Math.min(1, this.wet + dt * 3) : Math.max(0, this.wet - dt * .10);
    this.dust = clamp(this.dust + dt * (deepWater ? -.35 : surf === SURF.sand || surf === SURF.loose || surf === SURF.dirt ? .008 * spd : .001), .30, .78);
  }
}
