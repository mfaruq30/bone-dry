// What a zone's visual file receives (docs/ZONES.md), and small helpers shared by the world modules.
import { noise2, fbm, ridge, smooth, clamp } from '../sim/noise.js';
import { createRng } from '../sim/rng.js';

/**
 * ctx for world/zones/<zone>.js: { track, terrain, props, hazards, ramps, walls, at, height, edge, rng, kit, mat, particles, quality }
 * @param {{ track, terrain, zone: string, kit, mat, particles?, quality?: string }} o
 */
export function zoneContext({ track, terrain, zone, kit, mat, particles = null, quality = 'high' }) {
  const mine = (list) => list.filter((e) => e.zone === zone), route = (id) => (id ? track.shortcuts.find((r) => r.id === id) : track.main);
  return {
    track, terrain, zone, kit, mat, particles, quality,
    props: mine(terrain.props), hazards: mine(terrain.hazards), ramps: mine(terrain.ramps), walls: mine(terrain.walls), pickups: mine(terrain.pickups),
    at: (s, lat = 0, id) => track.at(s, lat, route(id)),
    height: terrain.ground, edge: terrain.edge, top: (x, z) => terrain.height(x, z),
    rng: createRng('look-' + zone), noise2, fbm, ridge, smooth, clamp,
  };
}

/** Draw calls and triangles an object costs when everything in it is in view (one pass, no shadows). */
export function costOf(root) {
  let calls = 0, tris = 0;
  root.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine) || !o.visible) return;
    const g = o.geometry, n = g.index ? g.index.count : g.attributes.position?.count || 0, range = Math.min(n, g.drawRange.count);
    calls += Array.isArray(o.material) ? Math.max(1, g.groups.length) : 1; tris += range / 3 * (o.isInstancedMesh ? o.count : g.isInstancedBufferGeometry ? g.instanceCount : 1);
  });
  return { calls, tris: Math.round(tris) };
}
