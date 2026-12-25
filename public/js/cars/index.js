// Cars for the game: createCar(carId, player) gives a finished, animated car. Three draw calls: body, cloth and plates, flames.
import * as THREE from 'three';
import { CarBones, CarPose } from './anim.js';
import { createFlames } from './flame.js';
import { createIdentity } from './identity.js';
import { kitMaterial, kitUniforms } from './material.js';
import { assemble } from './models.js';
import { BONE } from './parts.js';

const cache = new Map();                                           // geometry is welded once per car type and shared by every copy on the grid

function model(id) {
  if (cache.has(id)) return cache.get(id);
  const a = assemble(id), full = a.kit.build({ skinned: true, warp: .007 }), lite = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(full.attributes)) lite.setAttribute(name, attr);
  lite.setIndex(full.index); lite.setDrawRange(0, full.userData.mainCount); lite.boundingSphere = full.boundingSphere;
  full.computeBoundingBox(); const box = full.boundingBox, sphere = full.boundingSphere.clone(); sphere.radius += .5;
  const m = { ...a, kit: null, full, lite, sphere, length: box.max.z - box.min.z, width: box.max.x - box.min.x, height: box.max.y };
  cache.set(id, m); return m;
}

/** Build geometry ahead of time (about 0.1 s per car), for example behind the loading screen. */
export function preloadCar(carId) { const m = model(carId); return { length: m.length, height: m.height, tris: m.full.userData.tris, mainTris: m.full.userData.mainTris, cam: m.def.cam }; }

/**
 * @param {string} carId key of CARS in sim/cars.js
 * @param {{ color: string, shape?: string, number?: number }} player shape may be missing for AI cars
 * @returns {{ group: THREE.Group, update(dt: number, state: object): void, setFocus(level: 0 | 1): void,
 *   exhausts: THREE.Vector3[], wheels: THREE.Vector3[], smoke: THREE.Vector3, cam: { dist: number, height: number },
 *   length: number, width: number, height: number, dispose(): void }}
 *   exhausts, wheels (ground contact) and smoke are in car space: use group.localToWorld() before emitting particles.
 *   cam is the chase distance and height that shows this car well without hiding the road.
 */
export function createCar(carId, { color, shape, number } = {}) {
  const m = model(carId), group = new THREE.Group(); group.name = carId; group.userData.dynamic = true;   // moving things stay out of the engine's baked shadow map
  const uniforms = kitUniforms({ team: color || '#b9b2a3' }), material = kitMaterial({ uniforms });
  const bones = new CarBones(BONE.HUB + m.wheels.length * 3), pose = new CarPose(m, bones);
  const body = new THREE.SkinnedMesh(m.full, material); body.bindMode = THREE.DetachedBindMode; body.skeleton = bones; body.boundingSphere = m.sphere; body.castShadow = body.receiveShadow = true;
  const id = createIdentity({ color: color || '#b9b2a3', shape, number }, m.spec), fire = createFlames(m.spec.noz); fire.mesh.matrixAutoUpdate = false;
  group.add(body, id.mesh, fire.mesh);
  const hub = m.spec.plate.hub, carrier = new THREE.Matrix4(), vec = (p) => new THREE.Vector3(p[0], p[1], p[2]);
  const car = {
    group, exhausts: m.spec.noz.map((n) => vec(n.p)), wheels: m.wheels.map((w) => new THREE.Vector3(w.x, 0, w.z)), smoke: vec(m.spec.smoke), cam: m.def.cam,
    length: m.length, width: m.width, height: m.height,
    update(dt, state) {
      pose.step(dt, state);
      for (const o of [id.mesh, fire.mesh]) { o.matrix.copy(pose.body); o.matrixWorldNeedsUpdate = true; }
      uniforms.uDust.value = pose.dust; uniforms.uMud.value = pose.mud; uniforms.uWet.value = pose.wet; uniforms.uHeat.value = pose.heat; uniforms.uBrake.value = pose.brake; uniforms.uLamp.value = pose.lamp; uniforms.uBlur.value = pose.blur;
      id.uniforms.uFlow.value = pose.flow; id.uniforms.uClock.value = pose.flag; id.uniforms.uSway.value = pose.sway;
      if (hub !== undefined) id.uniforms.uCarrier.value.copy(pose.body).invert().multiply(carrier.fromArray(bones.boneMatrices, (BONE.HUB + hub) * 16));
      fire.set(pose.power, pose.stretch, pose.kind, pose.t);
    },
    setFocus(level) { body.geometry = level ? m.full : m.lite; },
    dispose() { group.removeFromParent(); material.dispose(); bones.dispose(); id.dispose(); fire.dispose(); },
  };
  car.update(0, { v: 0, throttle: 0 });
  return car;
}

/** Free the shared geometry too (only when no car is left). */
export function disposeCarCache() { for (const m of cache.values()) { m.full.dispose(); m.lite.dispose(); } cache.clear(); }
