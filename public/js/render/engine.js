// The renderer: per view it fits the sun shadow, mirrors the world into the water if that view can see any, draws the scene,
// adds occlusion, then water, fire and dust on top; at the end one bloom and film pass covers the whole frame.
//
// Shadow decision: a crisp map is redrawn for every view (four cars can be a kilometre apart, one shared map would be 30 cm
// per texel everywhere), tight around the car. Beyond it all views share one map of the whole world, baked once.
import * as THREE from 'three';
import { shared, LAYER, ZONE_FOG } from './shared.js';
import { fx, overlays, setShaderQuality, standIn, FX_LAYER, FX_REFLECT_LAYER } from './dust.js';
import { createPost } from './post.js';
import { gpuName, qualityFor } from './gpu.js';

const PRESETS = {
  //        MSAA  shadow px, half box m   far map   ao taps  mirror scale/far  bloom levels  max pixels  lowest scale
  low:    { q: 0, samples: 0, near: 1024, box: 44, far: 2048, ao: 0,  mirror: 0,    reach: 0,   bloom: 4, pixels: 1280 * 720,  floor: 0.6,  rush: false },
  medium: { q: 1, samples: 2, near: 1536, box: 50, far: 4096, ao: 6,  mirror: 0.4,  reach: 260, bloom: 5, pixels: 1920 * 1080, floor: 0.6,  rush: true },
  high:   { q: 2, samples: 4, near: 2048, box: 58, far: 4096, ao: 8,  mirror: 0.5,  reach: 420, bloom: 5, pixels: 1920 * 1200, floor: 0.65, rush: true },
  ultra:  { q: 3, samples: 4, near: 3072, box: 66, far: 4096, ao: 14, mirror: 0.75, reach: 700, bloom: 6, pixels: 2560 * 1600, floor: 0.8,  rush: true },
};
const TARGET_MS = 13.2;                                             // GPU time we aim for at 60 frames a second: leaves slack inside 16.7 ms
const FOG_TIME = 1.5;                                               // seconds to blend into a new zone's air

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ quality?: 'auto'|'low'|'medium'|'high'|'ultra', dynamic?: boolean, sunElevation?: number|null }} o
 *   quality: 'auto' picks by the name of the graphics chip; read the result from engine.quality.
 *   dynamic: lower the internal resolution when the GPU falls behind.
 *   sunElevation: degrees above the horizon. 21 puts the sun in the top of a chase view and stretches the shadows; the compass
 *   direction comes from shared.js. null keeps shared.uSunDir untouched. Set before createSky(), which bakes the sun into its reflections.
 */
export function createEngine(canvas, { quality = 'high', dynamic = true, sunElevation = 21 } = {}) {
  if (sunElevation !== null) { const d = shared.uSunDir.value, e = THREE.MathUtils.degToRad(sunElevation), k = Math.cos(e) / Math.hypot(d.x, d.z); d.set(d.x * k, Math.sin(e), d.z * k); }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;   // post.js does both, once
  renderer.autoClear = false; renderer.info.autoReset = false; renderer.setClearColor(0x000000, 1);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  // Reading a program's log stalls until it is compiled: keep that for the dev pages, where a broken shader must shout.
  renderer.debug.checkShaderErrors = /\/dev\//.test(location.pathname) || location.search.includes('debug');
  // three re-derives a material's whole program key (10-20 us) whenever it switches between plain, instanced and tinted-instance meshes.
  // So each kind is drawn in one run, and the shadow pass, which three does not sort, gets its own depth material per kind.
  const kind = (o) => (o.isInstancedMesh ? (o.instanceColor ? 2 : 1) : 0), depthOf = [null, new THREE.MeshDepthMaterial(), new THREE.MeshDepthMaterial()];
  renderer.setOpaqueSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.material.id - b.material.id || kind(a.object) - kind(b.object) || a.z - b.z || a.id - b.id);
  const pickDepth = (o) => { if (o.isInstancedMesh && o.castShadow && o.customDepthMaterial === undefined && !Array.isArray(o.material) && !(o.material.alphaTest > 0) && !o.material.displacementMap) o.customDepthMaterial = depthOf[kind(o)]; };
  const gl = renderer.getContext(), gpu = gpuName(gl); if (!PRESETS[quality]) quality = qualityFor(gpu);

  const scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = false;      // updated once per frame here, not once per draw pass
  const sun = new THREE.DirectionalLight(0xffffff, 6.8), hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  sun.castShadow = true; sun.color.copy(shared.uSunColor.value); scene.add(sun, sun.target, hemi);
  sun.shadow.camera.layers.enable(LAYER.NOREFLECT);                          // casters come from both scene layers, whichever camera draws first
  const donor = new THREE.DirectionalLight(), farShadow = donor.shadow; farShadow.camera.layers.enable(LAYER.NOREFLECT);

  // Materials that draw in the overlay pass report there on their first draw. Asking them now keeps that first draw out of the wrong pass.
  const admit = (o) => { pickDepth(o); if (o.isInstancedMesh) o.material = standIn(o); const m = o.material; if (m && Object.hasOwn(m, 'onBeforeRender')) m.onBeforeRender(renderer, scene, above, o.geometry, o); };
  scene.addEventListener('childadded', (e) => e.child.traverse(admit));

  // scene.updateMatrixWorld() without the work for things that stand still: ten comparisons instead of two matrix products each.
  const stock = THREE.Object3D.prototype.updateMatrixWorld;
  function settle(o, force) {
    if (o.updateMatrixWorld !== stock) return o.updateMatrixWorld(force);     // skinned meshes and cameras do more than this
    if (o.matrixAutoUpdate) {
      const p = o.position, q = o.quaternion, s = o.scale, k = o.bdPose || (o.bdPose = new Float64Array(10).fill(NaN));
      if (k[0] !== p.x || k[1] !== p.y || k[2] !== p.z || k[3] !== q.x || k[4] !== q.y || k[5] !== q.z || k[6] !== q.w || k[7] !== s.x || k[8] !== s.y || k[9] !== s.z) { k[0] = p.x; k[1] = p.y; k[2] = p.z; k[3] = q.x; k[4] = q.y; k[5] = q.z; k[6] = q.w; k[7] = s.x; k[8] = s.y; k[9] = s.z; o.updateMatrix(); }
    }
    if (o.matrixWorldNeedsUpdate || force) { if (o.matrixWorldAutoUpdate) { if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix); } o.matrixWorldNeedsUpdate = false; force = true; }
    for (const c of o.children) settle(c, force);
  }

  const above = new THREE.OrthographicCamera(-900, 900, 900, -900, 1, 4000); above.position.set(0, 2000, 0); above.up.set(0, 0, -1); above.lookAt(0, 0, 0); above.layers.enableAll(); above.updateMatrixWorld();   // sees the whole map
  const post = createPost(renderer), layer = new THREE.Scene(), pool = new THREE.Scene(); layer.matrixWorldAutoUpdate = pool.matrixWorldAutoUpdate = false;
  const mirror = new THREE.PerspectiveCamera(); mirror.matrixAutoUpdate = mirror.matrixWorldAutoUpdate = false; mirror.layers.set(LAYER.MAIN); mirror.layers.enable(FX_REFLECT_LAYER);
  const info = { fps: 0, ms: 0, gpu: 0, calls: 0, tris: 0, scale: 1 };
  const slots = Array.from({ length: 4 }, () => ({ zone: null, color: new THREE.Color(), density: 0, base: 0, sees: false, fade: 0, query: null, waiting: false, now: { boost: 0, speed: 0 } }));

  let P = PRESETS[quality] || PRESETS.high, viewRT = null, mirrorRT = null, frameRT = null, W = 0, H = 0, FW = 0, FH = 0, key = '', scale = 1, baked = false, busy = false, target = TARGET_MS, frames = 0;
  const V = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), C = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), q4 = new THREE.Vector4(), flip = new THREE.Matrix4().makeScale(-1, 1, 1), reflectM = new THREE.Matrix4(), sphere = new THREE.Sphere(), shadowAt = new THREE.Vector3(), col = new THREE.Color();
  const bufs = { color: null, depth: null, near: 0, far: 0, w: 0, h: 0, rtW: 0, rtH: 0, tanX: 0, tanY: 0 };

  // --- GPU clock: the only honest signal for dynamic resolution (frame intervals hide behind vsync)
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'), clock = { free: [], busy: [], took: new Float32Array(240), n: 0 };
  const beginClock = () => { if (!timer || clock.busy.length > 6) return null; const q = clock.free.pop() || gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, q); return q; };
  const endClock = (q) => { if (!q) return; gl.endQuery(timer.TIME_ELAPSED_EXT); clock.busy.push(q); };
  const readClock = () => { while (clock.busy.length && gl.getQueryParameter(clock.busy[0], gl.QUERY_RESULT_AVAILABLE)) { const q = clock.busy.shift(); if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) clock.took[clock.n++ % 240] = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; clock.free.push(q); } };

  function applyPreset() {
    setShaderQuality(P.q); sun.shadow.mapSize.set(P.near, P.near); sun.shadow.map?.dispose(); sun.shadow.map = null;
    farShadow.mapSize.set(P.far, P.far); farShadow.map?.dispose(); farShadow.map = null; fx.uFarOn.value = 0; baked = false; key = '';
  }
  function free() { for (const t of [viewRT, mirrorRT, frameRT]) { t?.depthTexture?.dispose(); t?.dispose(); } viewRT = mirrorRT = frameRT = null; }

  function allocate(rects) {
    free();
    const vw = Math.max(...rects.map((r) => Math.ceil(r.w * FW))), vh = Math.max(...rects.map((r) => Math.ceil(r.h * FH)));
    const half = { ...(P.q ? { type: THREE.HalfFloatType } : { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat }), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };   // low: packed floats, half the bandwidth
    viewRT = new THREE.WebGLRenderTarget(vw, vh, { ...half, samples: P.samples }); viewRT.depthTexture = new THREE.DepthTexture(vw, vh, THREE.UnsignedIntType);
    frameRT = new THREE.WebGLRenderTarget(FW, FH, { ...half, depthBuffer: false });
    if (P.mirror) mirrorRT = new THREE.WebGLRenderTarget(Math.ceil(vw * P.mirror), Math.ceil(vh * P.mirror), half);
    post.allocate(vw, vh, FW, FH, P, half);
  }

  /**
   * Sun box around the car, pushed ahead of the camera, moved in whole texels so edges never crawl. A smaller picture gets a smaller box.
   * `reuse`: a map was already drawn this frame for another view. Cars in a pack share it instead of drawing the same shadows four times.
   */
  function fitShadow(focus, camera, reuse) {
    const s = sun.shadow, b = P.box / Math.sqrt(camera.userData.coarse), texel = (2 * b) / P.near;
    Z.copy(shared.uSunDir.value).normalize(); X.crossVectors(UP, Z).normalize(); Y.crossVectors(Z, X);
    V.set(0, 0, -1).transformDirection(camera.matrixWorld); V.y = 0; if (V.lengthSq() > 1e-6) V.normalize();
    C.copy(focus).addScaledVector(V, b * 0.55); if (reuse && C.distanceTo(shadowAt) < b * 0.22) return; shadowAt.copy(C);
    const x = Math.round(C.dot(X) / texel) * texel, y = Math.round(C.dot(Y) / texel) * texel, z = Math.round(C.dot(Z) / 4) * 4;
    C.set(0, 0, 0).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z);
    sun.target.position.copy(C); sun.position.copy(C).addScaledVector(Z, 260); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const c = s.camera; if (c.right !== b) { c.left = c.bottom = -b; c.right = c.top = b; c.near = 1; c.far = 260 + b * 2.2; c.updateProjectionMatrix(); }
    s.bias = -0.0003; s.normalBias = texel * 2.6; s.intensity = 1;
    renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Bakes the shadow of everything that stands still into one map of the whole world; every view uses it beyond the crisp map.
   * Runs by itself on the first frame. Call it again after the scenery changes. Subtrees with userData.dynamic = true are left out.
   */
  function bakeShadows(root = scene) {
    scene.updateMatrixWorld(true); scene.traverse((o) => { pickDepth(o); if (o.isLOD && o.autoUpdate) o.update(above); });      // show every piece, whatever the last view needed
    Z.copy(shared.uSunDir.value).normalize(); X.crossVectors(UP, Z).normalize(); Y.crossVectors(Z, X);
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], hidden = [];
    root.traverseVisible((o) => {
      if (o.userData.dynamic) { hidden.push(o); return; }
      if (!o.isMesh || !o.castShadow) return;
      for (let p = o; p; p = p.parent) if (p.userData.dynamic) return;
      if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); sphere.copy(o.boundingSphere); } else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); sphere.copy(o.geometry.boundingSphere); }
      sphere.applyMatrix4(o.matrixWorld); if (!(sphere.radius < 2000)) return;
      [X, Y, Z].forEach((a, i) => { const d = sphere.center.dot(a); lo[i] = Math.min(lo[i], d - sphere.radius); hi[i] = Math.max(hi[i], d + sphere.radius); });
    });
    baked = true; if (hi[0] < lo[0]) return;                       // nothing casts a shadow
    for (const o of hidden) o.visible = false;
    const c = farShadow.camera, near = sun.shadow, hw = Math.min(800, (hi[0] - lo[0]) / 2), hh = Math.min(800, (hi[1] - lo[1]) / 2);
    c.left = -hw; c.right = hw; c.bottom = -hh; c.top = hh; c.near = 1; c.far = Math.min(3000, hi[2] - lo[2] + 20); c.updateProjectionMatrix();
    C.set(0, 0, 0).addScaledVector(X, (lo[0] + hi[0]) / 2).addScaledVector(Y, (lo[1] + hi[1]) / 2).addScaledVector(Z, hi[2] - c.far + 10);
    sun.target.position.copy(C); sun.position.copy(C).addScaledVector(Z, c.far); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    farShadow.normalBias = 0; farShadow.bias = 0; sun.shadow = farShadow; renderer.shadowMap.needsUpdate = true;
    const eye = new THREE.PerspectiveCamera(1, 1, 0.01, 0.02); eye.position.set(0, 1e5, 0); eye.lookAt(0, 2e5, 1); eye.updateMatrixWorld();   // sees nothing: we only want the shadow pass
    renderer.setRenderTarget(null); renderer.render(scene, eye);
    sun.shadow = near; for (const o of hidden) o.visible = true;
    fx.tFar.value = farShadow.map?.depthTexture || null; fx.uFarM.value.copy(farShadow.matrix); fx.uFarOn.value = fx.tFar.value ? 1 : 0;
  }

  function setAir(slot, view, dt) {
    const f = ZONE_FOG[view.zone] || ZONE_FOG.scrapyard, k = slot.zone === null || slot.zone === undefined ? 1 : 1 - Math.exp(-dt * 3 / FOG_TIME);
    col.setRGB(f.color[0], f.color[1], f.color[2], THREE.LinearSRGBColorSpace); slot.color.lerp(col, k); slot.density += (f.density - slot.density) * k;
    const y = view.focus ? view.focus.y : view.camera.position.y; slot.base += (y - slot.base) * (slot.zone ? 1 - Math.exp(-dt * 1.2) : 1); if (!Number.isFinite(slot.base)) slot.base = Number.isFinite(y) ? y : 0;   // one bad pose must not poison the fog for good
    slot.zone = view.zone || 'scrapyard';
    shared.uFogColor.value.copy(slot.color); shared.uFogDensity.value = slot.density; shared.uFogHeight.value.x = slot.base;
    fx.uAmbient.value.setRGB(0.24 + slot.color.r * 0.16, 0.29 + slot.color.g * 0.16, 0.34 + slot.color.b * 0.16);
    hemi.color.setRGB(0.44, 0.55, 0.72); hemi.groundColor.setRGB(0.38, 0.27, 0.20); hemi.intensity = 1.6;
  }

  /** Mirrored camera with its near plane tilted onto the water, so nothing under the surface leaks into the reflection. */
  function drawMirror(camera, w, h) {
    const wy = shared.uWaterY.value; reflectM.set(1, 0, 0, 0, 0, -1, 0, 2 * wy, 0, 0, 1, 0, 0, 0, 0, 1);
    mirror.matrixWorld.multiplyMatrices(reflectM, camera.matrixWorld).multiply(flip); mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
    mirror.fov = camera.fov; mirror.aspect = camera.aspect; mirror.near = camera.near; mirror.far = Math.min(P.reach / mirror.userData.coarse ** 2, camera.far); mirror.updateProjectionMatrix();
    plane.setFromNormalAndCoplanarPoint(UP, V.set(0, wy - 0.06, 0)).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); const e = mirror.projectionMatrix.elements;
    q4.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); clip.multiplyScalar(2 / clip.dot(q4));
    e[2] = clip.x; e[6] = clip.y; e[10] = clip.z + 1; e[14] = clip.w; mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    const mw = Math.max(1, Math.floor(w * P.mirror)), mh = Math.max(1, Math.floor(h * P.mirror));
    mirrorRT.viewport.set(0, 0, mw, mh); mirrorRT.scissor.set(0, 0, mw, mh); mirrorRT.scissorTest = true;
    renderer.setRenderTarget(mirrorRT); renderer.clear(); renderer.render(scene, mirror);
    fx.uReflMax.value.set(mw / mirrorRT.width, mh / mirrorRT.height);
  }

  const pause = (ms) => new Promise((f) => setTimeout(f, ms));
  /** Starts compiling every material under `root`, seen or not, on the driver's own threads. Cheap enough to call for each piece while the world is still being built. */
  function prepare(root = scene) {
    root.traverse(admit);
    const late = (o) => o.layers.mask & (1 << FX_LAYER), solid = { traverse: (f) => root.traverse((o) => { if (!late(o) && !o.userData.split) f(o); }), traverseVisible() {} };
    renderer.compile(solid, above, scene); root.traverse((o) => { if (late(o)) renderer.compile({ traverse: (f) => f(o), traverseVisible() {} }, above, layer); });
  }
  /** Resolves when the driver has finished every shader asked for so far. */
  async function compiled(onProgress = () => {}) {
    for (;;) { let left = 0; const all = renderer.info.programs; for (const p of all) if (!p.isReady()) left++; onProgress(1 - left / all.length); if (!left) return; await pause(25); }
  }
  /**
   * Draws every mesh, effect and level of detail of the whole map once, into a corner of the real targets, so that nothing is new to the
   * driver when it first comes into view. For the loading screen: compiles first (without blocking), then takes about one long frame.
   * @param {object[]} views  @param {(p: number) => void} [onProgress]
   */
  async function warm(views, onProgress) {
    measure(); arrange(views); post.prepare(); prepare(); await compiled(onProgress); if (!baked) bakeShadows();
    const lods = [], hidden = [], empty = [], list = overlays.get(scene) || [];
    scene.traverse((o) => { if (o.isLOD && o.autoUpdate) { o.update(above); lods.push(o); } }); for (const o of lods) o.autoUpdate = false;
    scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } if (o.isInstancedMesh && !o.count && o.instanceMatrix.count) { empty.push(o); o.count = 1; } }); scene.updateMatrixWorld(true);
    setAir(slots[0], views[0], 1); viewRT.viewport.set(0, 0, 64, 64); viewRT.scissor.set(0, 0, 64, 64); viewRT.scissorTest = true; renderer.setRenderTarget(viewRT); renderer.clear();
    above.layers.set(LAYER.MAIN); above.layers.enable(LAYER.NOREFLECT); renderer.render(scene, above); above.layers.enableAll();
    frameRT.viewport.set(0, 0, 64, 64); frameRT.scissor.set(0, 0, 64, 64); frameRT.scissorTest = true; overlay(list, above, 1, 0, 0, 64, 64);
    for (const o of lods) o.autoUpdate = true; for (const o of hidden) o.visible = false; for (const o of empty) o.count = 0;
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); while (gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED) await pause(10); gl.deleteSync(done);
  }

  const alive = (o) => { for (let p = o; p; p = p.parent) { if (!p.visible) return false; if (p === scene) return true; } return false; };

  /** Buffers and rectangles for this split of the screen. */
  function arrange(views) {
    const rects = views.map((v) => ({ x: v.rect[0], y: 1 - v.rect[1] - v.rect[3], w: v.rect[2], h: v.rect[3] })), k = rects.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join('|') + `@${FW}x${FH}`;
    if (k !== key) { allocate(rects); key = k; layoutKey = ''; } return rects;
  }
  /** Water first (it hides what is under it), then flame and dust, into the part of the frame at x, y. Returns true when there was water. */
  function overlay(list, cam, reflection, x, y, w, h, query = null) {
    fx.uSoft.value = 1; fx.tDepth.value = viewRT.depthTexture; fx.tScene.value = viewRT.texture; fx.uSceneUv.value.set(1 / viewRT.width, 1 / viewRT.height, x, y); fx.uSceneMax.value.set(w / viewRT.width, h / viewRT.height);
    fx.uNearFar.value.set(cam.near, cam.far); fx.uReflOn.value = reflection; if (mirrorRT) fx.tRefl.value = mirrorRT.texture;
    layer.children.length = pool.children.length = 0; for (const o of list) if (alive(o)) (o.material.userData.water ? pool : layer).children.push(o);
    const wet = pool.children.length > 0; renderer.setRenderTarget(frameRT);
    if (wet) { if (query) gl.beginQuery(gl.ANY_SAMPLES_PASSED, query); renderer.render(pool, cam); if (query) gl.endQuery(gl.ANY_SAMPLES_PASSED); }
    if (layer.children.length) renderer.render(layer, cam);
    fx.uSoft.value = 0; fx.tDepth.value = fx.tScene.value = fx.tRefl.value = tiny; return wet;
  }

  function render(views, dt) {
    if (busy) return;                                                    // new shaders are on their way: keep the last picture
    const t0 = performance.now(); dt = Math.min(dt, 0.1);
    shared.uTime.value = (shared.uTime.value + dt) % 3600; fx.uSunPower.value = sun.intensity; sun.color.copy(shared.uSunColor.value);
    if (stale) measure(); if (!W || !H || !views.length) return;
    const rects = arrange(views), uw = Math.max(16, Math.round(FW * scale)), uh = Math.max(16, Math.round(FH * scale));
    if (layoutKey !== `${uw}x${uh}`) { post.layout(rects, uw / FW, uh / FH); layoutKey = `${uw}x${uh}`; }

    frames++; renderer.info.reset(); settle(scene, false); if (!baked) bakeShadows();
    readClock(); const tick = beginClock();
    const list = overlays.get(scene) || []; for (let i = list.length - 1; i >= 0; i--) { let p = list[i]; while (p.parent) p = p.parent; if (p !== scene) { list[i].layers.set(LAYER.MAIN); list.splice(i, 1); } }

    for (let i = 0; i < views.length; i++) {
      const v = views[i], cam = v.camera, s = slots[i], r = rects[i];
      const x = Math.round(r.x * uw), y = Math.round(r.y * uh), w = Math.min(Math.round((r.x + r.w) * uw) - x, viewRT.width), h = Math.min(Math.round((r.y + r.h) * uh) - y, viewRT.height);
      cam.aspect = (r.w * W) / (r.h * H); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); cam.layers.enable(LAYER.MAIN); cam.layers.enable(LAYER.NOREFLECT);
      // For world/lod.js: half the height is half the pixels, so scenery may drop detail sooner; and whose view this is.
      for (const c of [cam, mirror]) { c.userData.coarse = 1 / Math.sqrt(r.h); c.userData.slot = i; c.userData.frame = frames; }
      if (v.before) v.before(v);                                          // the game may hide things for this view only
      setAir(s, v, dt); fitShadow(v.focus || cam.position, cam, i > 0);
      const wet = P.mirror > 0 && s.sees && cam.position.y > shared.uWaterY.value + 0.05; if (wet) drawMirror(cam, w, h);
      s.fade = wet ? Math.min(1, s.fade + dt * 4) : 0;

      viewRT.viewport.set(0, 0, w, h); viewRT.scissor.set(0, 0, w, h); viewRT.scissorTest = true;
      renderer.setRenderTarget(viewRT); renderer.clear(); renderer.render(scene, cam);

      const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
      Object.assign(bufs, { color: viewRT.texture, depth: viewRT.depthTexture, near: cam.near, far: cam.far, w, h, rtW: viewRT.width, rtH: viewRT.height, tanX: ty * cam.aspect, tanY: ty });
      post.composeView(bufs, frameRT, x, y, w, h);

      if (s.waiting && gl.getQueryParameter(s.query, gl.QUERY_RESULT_AVAILABLE)) { s.sees = !!gl.getQueryParameter(s.query, gl.QUERY_RESULT); s.waiting = false; }
      const ask = s.waiting ? null : (s.query ||= gl.createQuery());                             // does this view see water at all? answered a frame or two later
      cam.layers.enableAll(); const water = overlay(list, cam, s.fade, x, y, w, h, ask); cam.layers.set(LAYER.MAIN); cam.layers.enable(LAYER.NOREFLECT);
      if (!water) s.sees = false; else if (ask) s.waiting = true;
      s.now.boost += ((v.boost01 || 0) - s.now.boost) * (1 - Math.exp(-dt * 8)); s.now.speed = v.speed01 || 0;
      post.film.uniforms.uBoost.value.setComponent(i, s.now.boost); post.film.uniforms.uSpeed.value.setComponent(i, s.now.speed);
    }
    renderer.setRenderTarget(null); renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H);
    post.finish(frameRT, shared.uTime.value);
    endClock(tick); tally(performance.now() - t0, dt);
  }
  const tiny = fx.tDepth.value; let layoutKey = '';

  // --- statistics and dynamic resolution, twice a second
  const stat = { t: performance.now(), frames: 0, cpu: 0, calm: 0, busy: 0, warm: 0 };
  function tally(cpu, dt) {
    stat.frames++; stat.cpu += cpu; const now = performance.now(), span = now - stat.t; if (span < 500) return;
    const n = Math.min(clock.n, 240), gpu = n ? clock.took.subarray(0, n).sort()[n >> 1] : 0; clock.n = 0;       // the median: one shader compile must not cost us resolution
    Object.assign(info, { fps: Math.round(stat.frames * 1000 / span), ms: +(stat.cpu / stat.frames).toFixed(2), gpu: +gpu.toFixed(2), calls: renderer.info.render.calls, tris: renderer.info.render.triangles, scale: +scale.toFixed(2) });
    if (dynamic && ++stat.warm > 4) {
      // The clock runs from the first command to the last, so when the processor is the slow one it only measures the wait. Fewer pixels would not help then.
      const waits = gpu < stat.cpu / stat.frames * 1.25, load = gpu || (span / stat.frames > target * 1.44 && stat.cpu / stat.frames < target * 0.75 ? target * 1.25 : target * 0.9);
      const lowest = target < 9 ? Math.max(P.floor, 0.85) : P.floor, want = THREE.MathUtils.clamp(scale * Math.sqrt(target / Math.max(load, 1)), lowest, 1);      // beyond 60 frames a second, sharpness comes first
      stat.busy = want < scale - 0.04 && !waits ? stat.busy + 1 : 0; stat.calm = want > scale + 0.06 || (waits && scale < 1) ? stat.calm + 1 : 0;
      if (stat.busy > 1) { scale = Math.max(lowest, Math.floor((want + (scale - want) * 0.3) * 20) / 20); stat.busy = 0; }      // a second of trouble, then most of the way down
      else if (stat.calm > (want > scale + 0.2 ? 1 : 4)) { scale = Math.min(1, scale + 0.05); stat.calm = 0; }                       // back up in small steps, so it does not hunt
    }
    stat.t = now; stat.frames = stat.cpu = 0;
  }

  // The canvas is only measured when something changed: reading its size every frame can force a page layout.
  let stale = true; const resize = () => { stale = true; }, watcher = new ResizeObserver(resize); watcher.observe(canvas);
  function measure() {
    stale = false; const r = Math.min(window.devicePixelRatio || 1, 2), w = Math.max(1, Math.floor((canvas.clientWidth || canvas.width) * r)), h = Math.max(1, Math.floor((canvas.clientHeight || canvas.height) * r));
    if (w === W && h === H && FW) return;
    W = w; H = h; renderer.setSize(W, H, false); const cap = Math.min(1, Math.sqrt(P.pixels / (W * H))); FW = Math.round(W * cap); FH = Math.round(H * cap); key = '';
  }

  applyPreset();
  return {
    renderer, scene, sun, render, resize, info, bakeShadows, prepare, warm, post,
    /** Name of the graphics chip, and the quality in use. */
    gpu, get quality() { return Object.keys(PRESETS).find((q) => PRESETS[q] === P); },
    /** True while a new quality is being prepared: render() keeps the last picture, so the game should hold still. */
    get busy() { return busy; },
    /** Tell the engine how many milliseconds a frame may take, so it knows when to lower the resolution. */
    setBudget(ms) { target = Math.min(TARGET_MS, ms * 0.8); },
    /** Resolves when the new shaders are ready. */
    async setQuality(q) {
      if (!PRESETS[q] || PRESETS[q] === P) return; P = PRESETS[q]; scale = 1; stat.warm = 0; FW = 0; stale = true; applyPreset();
      busy = true; post.prepare(); prepare(); await compiled(); if (P === PRESETS[q]) busy = false;
    },
    dispose() { watcher.disconnect(); free(); post.dispose(); sun.shadow.dispose(); farShadow.dispose(); for (const s of slots) if (s.query) gl.deleteQuery(s.query); for (const q of [...clock.free, ...clock.busy]) gl.deleteQuery(q); fx.tFar.value = null; fx.uFarOn.value = 0; for (const m of depthOf) m?.dispose(); renderer.dispose(); },
  };
}
