// Everything you drive through: ground, water, eight zones, stations, signs, the start line and whatever lies on the road.
import * as THREE from 'three';
import * as mat from '../render/materials.js';
import * as kit from '../cars/kit.js';
import { pourPhotos } from '../render/photo.js';
import { createAir } from '../render/air.js';
import { ZONE_FILES, loadZone } from './zones/index.js';
import { zoneContext, costOf } from './ctx.js';
import { createTerrainMesh } from './terrain-mesh.js';
import { loadPaintFonts, makeSignAtlas, makePaintAtlas } from './art.js';
import { signMaterial } from './build.js';
import { SceneLod, hideBehind } from './lod.js';
import { addRoadWear, buildRoadPaint, buildLampPools } from './roads.js';
import { createCables } from './cables.js';
import { buildStations } from './stations.js';
import { buildStart } from './start.js';
import { buildSigns } from './signs.js';
import { buildPickups } from './pickups.js';
import { buildBarriers } from './barriers.js';

const breathe = () => new Promise((f) => setTimeout(f));

/** Terrain material with surface colours, tyre wear and the road layer. */
export function makeGround(track, terrain, line) {
  const surfaceTexture = mat.makeSurfaceTexture(terrain.S, terrain.n), material = mat.makeTerrainMaterial({ surfaceTexture, size: terrain.size, res: terrain.n, roadTexture: mat.makeRoadTexture?.(track, { size: terrain.size, res: terrain.n }) });
  addRoadWear(material, track, terrain, line); return material;
}

/**
 * One flat sheet over every cell of the map that lies under the water line, plus a margin for the shore.
 * Two materials: from afar the lake is only a bright strip, and a planar reflection for it would draw the world twice for nothing.
 */
export function makeLake(terrain, { mirrorRange = 110 } = {}) {
  const { H, n: N, cell: C, min: M0, waterY } = terrain; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let Z = 0; Z < N; Z++) for (let X = 0; X < N; X++) if (H[Z * N + X] < waterY && Math.abs(M0 + X * C) < 420 && Math.abs(M0 + Z * C) < 420) { x0 = Math.min(x0, X); x1 = Math.max(x1, X); z0 = Math.min(z0, Z); z1 = Math.max(z1, Z); }
  if (x1 < x0) return null;
  const w = (x1 - x0 + 10) * C, d = (z1 - z0 + 10) * C, geometry = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), size = Math.max(w, d), group = new THREE.Object3D(), box = new THREE.Box3(), eye = new THREE.Vector3();
  const near = new THREE.Mesh(geometry, mat.makeWater({ size })), far = new THREE.Mesh(geometry, mat.makeWater({ size })); far.material.userData.water = false;    // the engine mirrors only for materials marked as water
  group.position.set(M0 + (x0 + x1) / 2 * C, waterY, M0 + (z0 + z1) / 2 * C); group.name = 'water'; near.name = far.name = 'water'; group.add(near, far);
  box.min.set(M0 + x0 * C, waterY - 1, M0 + z0 * C); box.max.set(M0 + x1 * C, waterY + 1, M0 + z1 * C);
  group.isLOD = group.autoUpdate = true; group.levels = []; group.update = (camera) => { const close = box.distanceToPoint(eye.setFromMatrixPosition(camera.matrixWorld)) < mirrorRange; near.visible = close; far.visible = !close; };
  group.userData.dispose = () => { geometry.dispose(); near.material.dispose(); far.material.dispose(); group.removeFromParent(); }; return group;
}

/** The shared pieces without ground, water and zones. Used by createWorld and by dev/zone.html?world=1. */
export async function createFixtures({ scene, track, terrain, line, quality = 'high', onStep = () => {} }) {
  await loadPaintFonts(); const group = new THREE.Group(); group.name = 'fixtures'; scene.add(group);
  const signTexture = makeSignAtlas(); await breathe(); const paintTexture = makePaintAtlas(), signs = signMaterial(signTexture), cables = createCables(); group.add(cables.mesh); await breathe();
  const o = { track, terrain, mat, signs, cables, line }, parts = [];
  parts.push(buildStart(o)); onStep(); await breathe();
  const g = buildStations(o); let r = g.next(); while (!r.done) { onStep(); await breathe(); r = g.next(); } parts.push(r.value);
  parts.push(buildSigns(o)); onStep(); await breathe();
  parts.push(buildPickups(o)); onStep(); await breathe();
  for (const p of parts) group.add(p.group);
  group.traverse((o) => { if (o instanceof SceneLod) o.setQuality(quality); });
  const paint = [buildRoadPaint(track, terrain, paintTexture, { line }), buildLampPools(track, terrain, paintTexture)]; group.add(...paint); onStep();
  return {
    group,
    update(dt, race, views) { for (const p of parts) p.update(dt, race, views); },
    setQuality(q) { group.traverse((o) => { if (o instanceof SceneLod) o.setQuality(q); }); },
    dispose() { for (const p of parts) p.dispose(); cables.dispose(); for (const m of paint) { m.geometry.dispose(); m.material.dispose(); } signTexture.dispose(); paintTexture.dispose(); signs.dispose(); group.removeFromParent(); },
  };
}

/**
 * Builds the whole world a piece at a time, so the page stays alive. Resolves when everything stands.
 * @param {{ scene: THREE.Scene, track, terrain, quality?: string, particles?, line?, onProgress?: (p: number) => void, onPiece?: (o: THREE.Object3D) => void }} o
 *   onPiece: called with every piece once it stands in the scene, so its shaders can start compiling while the next one is built
 *   line: the AI's racing line (sim/line.js createLine) if you have it; tyre marks then follow it exactly
 * @returns {Promise<{ update(dt: number, race: object, views: object[]): void, setQuality(q: string): void, dispose(): void, stats(): object[], groups: object }>}
 *   views: the engine views; give each one `car` (its CarState) so the fuel pillar knows whose tank is low
 */
export async function createWorld({ scene, track, terrain, quality = 'high', particles = null, line = null, onProgress = () => {}, onPiece = () => {} }) {
  const total = ZONE_FILES.length + 13; let done = 0; const step = () => onProgress(Math.min(1, ++done / total)); hideBehind(terrain);
  await pourPhotos(quality); const ground = makeGround(track, terrain, line); await breathe(); const land = createTerrainMesh(terrain, ground, { quality }); scene.add(land.group); onPiece(land.group); step(); await breathe();
  const lake = makeLake(terrain); if (lake) { scene.add(lake); onPiece(lake); }
  const air = createAir(scene); air.visible = quality !== 'low';
  const fixtures = await createFixtures({ scene, track, terrain, line, quality, onStep: step }); onPiece(fixtures.group); await breathe();

  const zones = [], missing = [];
  for (const id of ZONE_FILES) {
    const t0 = performance.now(); let z = null;
    try { const def = await loadZone(id), out = def.build(zoneContext({ track, terrain, zone: id, kit, mat, particles, quality })); z = { id, update: out.update, dispose: out.dispose, group: out.group, cost: costOf(out.group), lod: new SceneLod(out.group, { quality }) }; z.lod.name = `zone ${id}`; scene.add(z.lod); await breathe(); { const t1 = performance.now(); z.lod.collect(); z.split = Math.round(performance.now() - t1); } onPiece(z.lod); z.ms = Math.round(performance.now() - t0); zones.push(z); }
    catch (err) { console.warn(`[world] zone ${id} is not drawn: ${err.stack || err}`); missing.push(id); }
    step(); await breathe();
  }
  const barriers = buildBarriers({ terrain, zones: missing }); if (barriers) scene.add(barriers.group);
  onProgress(1);

  return {
    groups: { land, lake, fixtures, zones, barriers },
    update(dt, race, views) { fixtures.update(dt, race, views); for (const z of zones) z.update?.(dt, race, views); },
    setQuality(q) { air.visible = q !== 'low'; land.setQuality(q); fixtures.setQuality(q); for (const z of zones) z.lod.setQuality(q); },
    /** What each zone costs when all of it is in view. */
    stats: () => zones.map((z) => ({ id: z.id, ms: z.ms, split: z.split, ...z.cost })),
    dispose() { land.dispose(); ground.dispose(); air.geometry.dispose(); air.material.dispose(); air.removeFromParent(); lake?.userData.dispose(); fixtures.dispose(); barriers?.dispose(); for (const z of zones) { z.dispose?.(); z.group.traverse((o) => o.geometry?.dispose()); z.lod.removeFromParent(); } },
  };
}
