// The lobby scene: up to four chosen cars parked across the start straight, seen from the front, turning slowly.
import * as THREE from 'three';
import { createCar } from './cars/index.js';

const SPACING = 4.3, S = 136, AWAY = 30, SPAN = 17.6;                 // metres between bays, where on the lap, camera distance, width that must fit
// The window the lobby panels leave open, in rem from each side (css/game.css: .lobby .board, .phone, .go).
const OPEN = { left: 50.4, right: 41.4, bottom: 61 };

export function createGarage({ scene, track, terrain }) {
  const bays = [null, null, null, null], group = new THREE.Group(); scene.add(group); group.visible = false;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.3, 2600); camera.layers.enableAll();
  const mid = track.at(S), focus = new THREE.Vector3(mid.x, mid.y, mid.z), idle = { v: 0, speed: 0, steer: 0, throttle: 0, grounded: true, susp: 0, slip: 0, drift: 0, surf: 1 };
  let t = 0, seen = '', rem = 10;
  const drop = (i) => { if (bays[i]) { group.remove(bays[i].model.group); bays[i].model.dispose(); bays[i] = null; } };
  return {
    camera, focus,
    show(on) { group.visible = on; if (!on) for (let i = 0; i < 4; i++) drop(i); },
    update(dt, roster, aspect) {
      t += dt;
      for (let i = 0; i < 4; i++) {
        const p = roster.find((r) => r.slot === i), b = bays[i];
        if (!p) { drop(i); continue; }
        if (!b || b.carId !== p.carId) { const turn = b ? b.turn : 0.5; drop(i); const model = createCar(p.carId, { color: p.color, shape: p.shape, number: i + 1 }); group.add(model.group); bays[i] = { carId: p.carId, model, turn, drop: 1.1, v: 0 }; }
      }
      for (let i = 0; i < 4; i++) {
        const b = bays[i]; if (!b) continue;
        const pose = track.at(S, (i - 1.5) * -SPACING), g = b.model.group;              // slot 0 on the left of the picture (camera looks back along the track)
        b.v -= 30 * dt; b.drop += b.v * dt; if (b.drop < 0) { b.drop = 0; b.v = b.v < -2 ? -b.v * 0.28 : 0; }
        g.position.set(pose.x, terrain.height(pose.x, pose.z) + b.drop, pose.z); g.rotation.set(0, pose.yaw + 0.62 * Math.sin(t * 0.35 + i * 1.3), 0);
        idle.susp = -b.drop * 0.1; b.model.update(dt, idle);
      }
      const W = innerWidth, H = innerHeight; if (seen !== `${W}x${H}`) { seen = `${W}x${H}`; rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10; }
      const x0 = OPEN.left * rem, x1 = W - OPEN.right * rem, room = Math.max(0.3, (x1 - x0) / W), low = Math.max(0.3 * H, H - OPEN.bottom * rem);
      const eye = track.at(S + AWAY, 0), y = terrain.height(eye.x, eye.z);
      camera.position.set(eye.x, y + 3.1, eye.z); camera.up.set(0, 1, 0); camera.lookAt(focus.x, focus.y + 1.2, focus.z);
      camera.aspect = aspect; camera.fov = 2 * Math.atan(SPAN / 2 / AWAY / room / aspect) * 180 / Math.PI;
      camera.setViewOffset(W, H, W / 2 - (x0 + x1) / 2, H / 2 - low * 0.65, W, H);         // the row of cars stands in the middle of that window
      camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    },
  };
}
