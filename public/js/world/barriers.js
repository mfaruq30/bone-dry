// Plain barriers and ramps for zones whose visual file is missing, so nothing a car can hit is ever invisible.
import * as THREE from 'three';
import { Kit, MAT, paint } from '../cars/kit.js';
import { kitMaterial } from '../cars/material.js';

/** @returns {{ group: THREE.Group, dispose(): void } | null} null when there is nothing to stand in for */
export function buildBarriers({ terrain, zones }) {
  const walls = terrain.walls.filter((w) => zones.includes(w.zone)), ramps = terrain.ramps.filter((r) => zones.includes(r.zone)); if (!walls.length && !ramps.length) return null;
  const k = new Kit(), yellow = paint('#c98a16', .55, .8), plate = paint('#6d6558', .6, .85);
  for (const w of walls) for (let i = 0; i + 1 < w.pts.length; i++) { const a = w.pts[i], b = w.pts[i + 1], h = w.top; k.box(.16, h + .5, .16, MAT.rust, [a.x, a.y + h / 2 - .1, a.z], [0, a.yaw, 0]); for (const f of [.45, .85]) k.bar([a.x, a.y + h * f, a.z], [b.x, b.y + h * f, b.z], .10, i & 1 ? yellow : plate, false, 6); }
  for (const r of ramps) {
    const n = 8, at = (u, side) => { const x = r.x + r.sin * u + r.cos * side, z = r.z + r.cos * u - r.sin * side; return [x, terrain.base(x, z) + (u < r.blend ? r.m * u * u / (2 * r.blend) : r.m * (u - r.blend / 2)), z]; };
    for (let i = 0; i < n; i++) { const A = r.len * i / n, B = r.len * (i + 1) / n, p = [at(A, -r.hw), at(A, r.hw), at(B, -r.hw), at(B, r.hw)], low = (q, d) => [q[0], q[1] - d, q[2]]; k.hex([low(p[0], .5), low(p[1], .5), p[0], p[1], low(p[2], .5), low(p[3], .5), p[2], p[3]], i & 1 ? yellow : plate, false, .02); }
  }
  const material = kitMaterial({ dust: .5 }), mesh = new THREE.Mesh(k.build({ ao: false }), material); mesh.castShadow = mesh.receiveShadow = true; const group = new THREE.Group(); group.name = 'stand-in barriers'; group.add(mesh);
  return { group, dispose() { mesh.geometry.dispose(); material.dispose(); group.removeFromParent(); } };
}
