# Open-source transfers for BONE DRY

Checked 2026-12-24. Source files were read, not just search results. Items marked **tested** ran on the real engine (a scratch copy of `public/js`, RTX 4060, 1600x900). Nothing in the game code was changed.

By the time this was written the team had already built most of the wish list, and built it well. The biggest gap left was **photographed surface detail**. Second was **light in the air**.

Pictures (`shots/` is git-ignored): `shots/oss-before-after.png` (left = now, right = with items 1 and 2), `shots/oss-all-on.png`, `shots/oss-salt-rejected.png`.

## Fix first

`server/files.js` and `tools/static.mjs` answer 404 for `.jpg` and `.hdr`, so none of the new assets load. Add to both MIME tables: `'.jpg': 'image/jpeg', '.hdr': 'application/octet-stream'`.

## The ten, in order

| # | Transfer | Source file | Licence | Status | Gain | Effort |
|---|---|---|---|---|---|---|
| 1 | Photo rust, paint, cliffs, rock, sand | our own loader + `public/assets/textures` | CC0 | tested | High | 1 h |
| 2 | Shadowed dust in the air | [three-good-godrays `godrays.frag`](https://github.com/Ameobea/three-good-godrays/blob/main/src/godrays.frag) | zlib | tested | Medium-high | 30 min |
| 3 | Tyre marks that last a lap | [Starter-Kit-Racing `DriftMarks.js`](https://github.com/mrdoob/Starter-Kit-Racing/blob/main/js/DriftMarks.js) | MIT | arithmetic | Medium | 5 min |
| 4 | Light ribbons behind boosting cars | [folio-2025 `Trails.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Trails.js) | MIT | tested | Medium | 45 min |
| 5 | Heat haze on the horizon | no source needed | ours | tested | Small-medium | 15 min |
| 6 | Camera rolls away from a hit | [folio-2025 `View.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/View.js) lines 360-371, 721-725 | MIT | not run | Medium (feel) | 15 min |
| 7 | Real sky in the chrome | `public/assets/hdri` | CC0 | tested | Small | 20 min |
| 8 | Scattered props culled one by one | [three.js `webgl_mesh_batch`](https://github.com/mrdoob/three.js/blob/r187/examples/webgl_mesh_batch.html) | MIT | not run | Speed only | 1-2 h per zone |
| 9 | Wheels carve real ruts in sand and mud | [folio-2025 `Tracks.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Tracks.js) | MIT | not run | Medium | 3-4 h |
| 10 | Sand streamers blowing over the road | [folio-2025 `WindLines.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/World/WindLines.js) | MIT | not run | Small | 30 min after 4 |

The code below was written for this project, so no notices are needed. If anyone copies MIT or zlib text instead, keep its copyright notice in the repo.

### 1. Photo surfaces (tested)

`noise.js` packs each texture as slope, height and mask. The loader pours a photo into the *same* texture object, with the same channels, and matches the old spread of values. So no material, uniform or `rust`/`wear` setting changes. One exception: at `wear` 0.2-0.4 the paint shows fewer chips than before, so raise it a little.

What the tests showed:

- **`rust-plate` into `tex('metal')`: the clearest win.** Rust and chipped paint run down the plate instead of forming round blobs.
- **`cliff-layers` for walls: a clear win.** Real sandstone beds replace the cracked-shell look. It needs its own texture, because layers look wrong on flat ground.
- **`rock-cracked` into `tex('rock')`: good** for ground and boulders.
- **`sand-ripples` into `tex('sand')`: good.** The procedural ripples swirl like wood grain; these do not.
- **`salt-pan` into `tex('plates')`: rejected.** Our procedural salt looks better. Keep it.
- 512 px looks the same as 1024 px from the chase camera. Loading took 1-2 s on a busy machine, so do it behind the loading screen.
- `mud-dry`, `dirt-gravel` and `paint-flaking` are there to try. `paint-flaking` made a plaid pattern on metal when tiled; `rust-plate` is better.
- The `rough.jpg` of the ground sets is almost flat (standard deviation 0.01-0.06). Skip loading those.

`public/js/render/photo.js`:

```js
// Photo sets poured into noise.js's packed textures. Same channels, same value distribution, so no shader or parameter changes.
const pixels = async (url, w) => { const b = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: w, resizeHeight: w, resizeQuality: 'high' }), x = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0); return x.getImageData(0, 0, b.width, b.height).data; };
const lum = (r, g, b) => 0.3 * r + 0.6 * g + 0.1 * b;
/** Gives `v` the value distribution that channel `ch` of the old texture had: every threshold in the shaders keeps its meaning. */
function matchTo(v, old, ch) {
  const n = v.length, H = new Uint32Array(65536), Q = new Uint8Array(1024), hist = new Uint32Array(256); let lo = Infinity, hi = -Infinity;
  for (const a of v) { if (a < lo) lo = a; if (a > hi) hi = a; } const bin = (a) => ((a - lo) / (hi - lo || 1) * 65535) | 0;
  for (const a of v) H[bin(a)]++; for (let i = 1; i < 65536; i++) H[i] += H[i - 1];
  for (let i = ch; i < old.length; i += 4) hist[old[i]]++; for (let q = 0, s = 0, k = 0; q < 1024; q++) { while (s + hist[k] < (q + 0.5) / 1024 * old.length / 4 && k < 255) s += hist[k++]; Q[q] = k; }
  return (i) => Q[Math.min(1023, (H[bin(v[i])] / n * 1024) | 0)];
}
/**
 * t: tex('rock') | tex('sand') | tex('metal'). kind 'stone' writes slope, height, crack mask; 'metal' writes rust field, (old scratches), (old dents), pitting.
 * Call once, before the first frame.
 */
export async function pourPhoto(t, dir, { kind = 'stone', slope = 1, size = 512 } = {}) {
  const [c, n] = await Promise.all([pixels(dir + 'color.jpg', size), kind === 'stone' ? pixels(dir + 'normal.jpg', size) : null]), N = c.length / 4, w = size, old = t.image.data, ow = t.image.width, out = new Uint8Array(N * 4), L = new Float32Array(N), K = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) { L[i] = lum(c[j], c[j + 1], c[j + 2]); K[i] = kind === 'metal' ? (c[j] - c[j + 2]) / (L[i] + 30) : -L[i]; }     // rust = orange; cracks = dark
  const a = kind === 'metal' ? matchTo(K, old, 0) : matchTo(L, old, 2), b = kind === 'metal' ? matchTo(L, old, 3) : matchTo(K, old, 3);
  for (let i = 0, j = 0; i < N; i++, j += 4) {
    if (n) { out[j] = 127.5 + (n[j] - 127.5) * slope; out[j + 1] = 127.5 - (n[j + 1] - 127.5) * slope; out[j + 2] = a(i); }                                  // photo rows run down, so green flips
    else { const o = (((i / w | 0) * ow / w | 0) * ow + ((i % w) * ow / w | 0)) * 4; out[j] = a(i); out[j + 1] = old[o + 1]; out[j + 2] = old[o + 2]; }
    out[j + 3] = b(i);
  }
  t.dispose(); t.image = { data: out, width: w, height: w }; t.needsUpdate = true; return t;
}
```

Wiring: add `cliff() { return make.rock(); },` to `make` in `noise.js`. In `terrain-material.js` add the uniform `tCliff: { value: tex('cliff') }`, declare the sampler, and change the four `texture2D(tRock, P.` taps in the cliff block to `tCliff`. That makes about 12 of the 16 texture slots the GPU allows. Then, before the first frame:

```js
const T = '/assets/textures/';
await Promise.all([pourPhoto(tex('metal'), T + 'rust-plate/', { kind: 'metal' }), pourPhoto(tex('cliff'), T + 'cliff-layers/'),
  pourPhoto(tex('rock'), T + 'rock-cracked/', { slope: 1.3 }), pourPhoto(tex('sand'), T + 'sand-ripples/', { slope: 1.6 })]).catch(() => {});   // a missing file leaves the procedural texture in place
```

### 2 and 5. Air: dust shafts and heat haze (tested)

The engine already bakes one shadow map of the whole world (`fx.tFar`). Twelve taps along each view ray turn it into sunlit and shaded dust, with no new shadow work. It uses the existing overlay pass, so `engine.js` stays as it is.

Cost: four views, both effects switched on and off in the same run: 3.97 ms off, 4.01 ms on. That is inside the noise. Leave both off at `low`; the Iris Xe was not measured.

Honest limits: it reads as glowing depth, not as separate beams, and at full strength it washes out dark metal. Keep `k` near 0.55. The haze is subtle in a still picture.

`public/js/render/air.js`, called once as `createShafts(scene); createHaze(scene);`:

```js
// Sunlit and shaded air, read from the shadow map the engine already bakes for the whole world. Draws in the overlay pass.
import * as THREE from 'three';
import { fx, DUST_GLSL, DUST_UNIFORMS, SOFT_GLSL, SOFT_UNIFORMS, toOverlay } from './dust.js';
const FULL = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); return g; };
const RAY_VERT = `varying vec3 vRay; void main() { vec2 n = position.xy; vRay = transpose(mat3(viewMatrix)) * vec3(n.x / projectionMatrix[0][0], n.y / projectionMatrix[1][1], -1.0); gl_Position = vec4(n, 0.0, 1.0); }`;
export function createShafts(scene, k = 0.55) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { ...DUST_UNIFORMS, ...SOFT_UNIFORMS, tFar: fx.tFar, uFarM: fx.uFarM, uFarOn: fx.uFarOn, uSunPower: fx.uSunPower, uK: { value: k } }, vertexShader: RAY_VERT,
    fragmentShader: `#define BDQ 0
varying vec3 vRay; uniform highp sampler2DShadow tFar; uniform mat4 uFarM; uniform float uFarOn, uSunPower, uK;
${DUST_GLSL}${SOFT_GLSL}
void main() {
  if (uSoft < 0.5 || uFarOn < 0.5) discard;
  float z = min(bdSceneZ(bdScreenUv()), 150.0), L = length(vRay), len = z * L; vec3 rd = vRay / L;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), lit = 0.0, sum = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + j) / float(STEPS); t *= t; float d = t * len; vec3 p = cameraPosition + rd * d;      // steps grow with distance
    float w = (2.0 * sqrt(t) + 0.06) * exp(-uFogHeight.y * max(p.y - uFogHeight.x, 0.0) - d * 0.006);
    lit += w * texture(tFar, (uFarM * vec4(p, 1.0)).xyz); sum += w;
  }
  lit /= max(sum, 1e-4); float c = max(dot(rd, uSunDir), 0.0), haze = 1.0 - exp(-len * (0.0035 + uFogDensity * 2.2));
  vec3 beam = uSunColor * vec3(1.0, 0.76, 0.50) * uSunPower * (0.030 + 0.26 * pow(c, 5.0));
  gl_FragColor = vec4(beam * lit * haze * uK, haze * (1.0 - lit) * 0.42 * uK);
}`, defines: { STEPS: 12 } });
  const o = new THREE.Mesh(FULL(), m); o.frustumCulled = false; o.renderOrder = -20; o.name = 'shafts'; scene.add(o); toOverlay(scene, o); return o;
}
export function createHaze(scene, k = 1) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { ...SOFT_UNIFORMS, tScene: fx.tScene, tNoise: fx.tNoise, uTime: DUST_UNIFORMS.uTime, uK: { value: k } }, vertexShader: RAY_VERT,
    fragmentShader: `varying vec3 vRay; uniform sampler2D tScene, tNoise; uniform float uTime, uK; ${SOFT_GLSL}
void main() {
  vec2 uv = bdScreenUv(); float z = bdSceneZ(uv); vec3 p = cameraPosition + vRay * min(z, 900.0);
  float low = 1.0 - smoothstep(1.0, 9.0, abs(p.y - cameraPosition.y + 1.5)), a = smoothstep(45.0, 160.0, z) * low * uK; if (uSoft < 0.5 || a < 0.02) discard;
  vec2 q = vec2(atan(vRay.x, vRay.z) * 26.0, vRay.y * 60.0 - uTime * 0.9);
  float w = texture2D(tNoise, q * 0.11).r + texture2D(tNoise, q * vec2(0.31, 0.23) - uTime * 0.07).g - 1.0;
  vec2 o = vec2(w * 0.0022, abs(w) * 0.0050) * a;                                  // upward pull fakes the mirage's folded sky
  float zz = bdSceneZ(uv + o); if (zz < 40.0) discard;                              // never smear a near car into the distance
  gl_FragColor = vec4(texture2D(tScene, min(uv + o, uSceneMax)).rgb, min(a * 1.4, 1.0));
}` });
  const o = new THREE.Mesh(FULL(), m); o.frustumCulled = false; o.renderOrder = -30; o.name = 'haze'; scene.add(o); toOverlay(scene, o); return o;
}
```

### 3. Tyre marks that last (arithmetic only)

`skids.js` keeps 2,600 quads for everyone. On sand, loose ground and mud every nearby car marks all the time. At 60 fps and 45 m/s that is 60 quads a second per wheel, so four cars with two rear wheels use up the buffer in about **5 seconds**. mrdoob's version keeps 4,096 *per wheel*.

```js
export function createSkids(scene, terrain, max = 48000) {   // about 100 s for four cars: longer than a lap, 9 MB
```

Only new quads are uploaded, so the cost is up to 96k flat triangles per view.

### 4. Boost ribbons (tested)

Shows who is burning fuel, and which kind, from far away. One draw call for all cars. Folio-2025 keeps a trail texture per car and is written for WebGPU, so only the idea carries over.

`public/js/ribbons.js`:

```js
// Light left behind by a boosting car: a ring of quads shared by all cars. A quad is written once; the shader fades it by age.
import * as THREE from 'three';
import { DUST_GLSL, DUST_UNIFORMS } from './render/dust.js';
import { shared } from './render/shared.js';
const TINT = { fuel: [9, 3.6, 0.5], mini: [1.4, 3.6, 9], ether: [1.6, 8, 3.2], pad: [8, 5, 1.4] };
export function createRibbons(scene, max = 1600) {
  const idx = new Uint16Array(max * 6), g = new THREE.BufferGeometry(), last = new Map(); let head = 0;
  for (let i = 0; i < max; i++) { const v = i * 4; idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6); }
  const attr = (n, s) => { const a = new THREE.BufferAttribute(new Float32Array(max * 4 * s), s).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; };
  const P = attr('position', 3), C = attr('aTint', 4); C.array.fill(-1e4); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const m = new THREE.ShaderMaterial({ uniforms: DUST_UNIFORMS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'attribute vec4 aTint; varying vec4 vT; varying float vX; varying vec3 vP; void main() { vT = aTint; vX = float(gl_VertexID & 1) * 2.0 - 1.0; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
    fragmentShader: `#define BDQ 0
varying vec4 vT; varying float vX; varying vec3 vP; ${DUST_GLSL}
void main() { float age = mod(uTime - vT.w, 3600.0), k = exp(-age * 2.6) * (1.0 - vX * vX); k *= 0.75 + 0.5 * texture2D(tNoise, vP.xz * 0.7).r; if (k < 0.004) discard; gl_FragColor = vec4(vT.rgb * k * (1.0 - bdFogAmount(vP)), 1.0); }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.layers.set(1); mesh.renderOrder = 2; scene.add(mesh);
  return {
    /** Call every frame per exhaust side. a, b: world points of the two edges; kind: car.boostKind, or null to lift the pen. */
    trace(key, a, b, kind) {
      const l = last.get(key); if (!kind) { if (l) l.on = false; return; }
      const now = shared.uTime.value, t = TINT[kind] || TINT.fuel; if (!l) { last.set(key, { on: true, a: a.clone(), b: b.clone(), t: now }); return; }
      if (l.on && l.a.distanceToSquared(a) < 0.5) return;
      if (l.on) { const v = head * 4; [l.a, l.b, a, b].forEach((q, i) => { P.setXYZ(v + i, q.x, q.y, q.z); C.setXYZW(v + i, t[0], t[1], t[2], i < 2 ? l.t : now); }); P.addUpdateRange(v * 3, 12); C.addUpdateRange(v * 4, 16); P.needsUpdate = C.needsUpdate = true; head = (head + 1) % max; }
      l.on = true; l.a.copy(a); l.b.copy(b); l.t = now;
    },
  };
}
```

In `effects.js`, once per car and frame, for the first and last exhaust `e` (world points, 0.16 m either side):

```js
ribbons.trace(car.i * 2 + side, edgeL, edgeR, car.boosting ? car.boostKind : null);
```

### 6. Directional roll on a hit (not run)

`ChaseCam` shakes the same way whatever hit you. A stiff spring that starts towards the impact tells the player which side it was.

```js
// constructor: this.roll = { x: 0, v: 0 };
knock(side, force) { this.roll.v += side * Math.min(1.2, force * 0.05) * this.shake; }      // side: -1 hit on the left, +1 on the right
// update, after lookAt:  c.rotateZ(spring(this.roll, 0, 1.6, 0.25, dt));                   // about 1.6 Hz, dies in under a second
// effects.js, case 'hit': cam?.knock(Math.sign((x - c.x) * -Math.cos(c.yaw) + (z - c.z) * Math.sin(c.yaw)), e.force);
```

### 7. Real sky in chrome (tested as the scene environment; the per-material form below was not run)

Chrome gains a believable horizon with hills. The ground half turns a little greener than our orange, so use it on car chrome only (`material.envMap`), not on the scene.

```js
const t = await new HDRLoader().loadAsync('/assets/hdri/desert-dusk_1k.hdr');              // three/addons/loaders/HDRLoader.js
// Clamp values above 12: this sun reaches 24,484 and the sun light already makes that highlight.
t.mapping = THREE.EquirectangularReflectionMapping; chrome.envMap = t; chrome.envMapIntensity = 0.55;
chrome.envMapRotation.y = 0.628 - Math.atan2(uSunDir.z, uSunDir.x);                        // its sun sits at 36 degrees
```

The sign of that rotation was not checked. The bright spot in the chrome must face the game's sun; flip it if not.

### 8. Cull scattered props one by one (not run)

An `InstancedMesh` is drawn whole if any part of it is in view, and again for each view, shadow and mirror. `BatchedMesh` ships with three 0.188, culls every object itself, and `dust.js` already handles `USE_BATCHING`. Try it only where a zone goes over budget.

```js
const b = new THREE.BatchedMesh(list.length, geo.attributes.position.count, geo.index.count, mat.makeRock({}));
const g = b.addGeometry(geo); for (const m of list) b.setMatrixAt(b.addInstance(g), m);    // perObjectFrustumCulled is on by default
```

### 9. Ruts (not run)

Draw the tyre marks from above into a small texture that follows each view's car, then read it in the terrain shader. Per view: 80 m across at 512 px is 16 cm a pixel. Do item 3 first; it may be enough.

```js
top.position.set(focus.x, focus.y + 50, focus.z); renderer.setRenderTarget(rutRT); renderer.render(skidScene, top);
// terrain: float r = texture2D(tRut, (X - uRut.xy) / 80.0 + 0.5).r; col *= 1.0 - 0.35 * r; slope += vec2(dFdx(r), dFdy(r)) * 0.8;
```

### 10. Sand streamers (not run)

Reuse item 4 with a dim sand tint and a slow fade: a few ribbons a second, 20-40 m ahead of each car, drifting along `shared.uWind`.

## Looked at and not needed

| What | Licence | Why not |
|---|---|---|
| [N8AO](https://github.com/N8python/n8ao), [three.js GTAOPass](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/postprocessing/GTAOPass.js) (last in r187) | CC0, MIT | `post.js` already has half-size occlusion that respects each view. Both of these assume a full-screen picture |
| [hextile-demo](https://github.com/mmikk/hextile-demo), [three-hex-tiling](https://github.com/Ameobea/three-hex-tiling) | MIT | Tested on the road: no visible difference, because our noise already hides the repeat |
| [racing-line-optimizer](https://github.com/yessin-hamdi/racing-line-optimizer) | MIT | `sim/line.js` already does this. My separate check on our track agrees a line is worth it: 62.99 s against 65.57 s down the centre (simple grip model, 45 m/s cap) |
| [Starter-Kit-Racing](https://github.com/mrdoob/Starter-Kit-Racing) engine and impact sounds | MIT | Our engine voice models six different cars, and `kit.js` already layers crash, metal and debris |
| [THREE.Fire](https://github.com/mattatz/THREE.Fire) | MIT | 20 steps of 3-layer 3D noise per pixel, for an old three.js. Ours is far cheaper |
| [threejs-caustics](https://github.com/martinRenou/threejs-caustics) | BSD-3 | Needs extra passes from the light. Ours already looks right |
| [pmndrs racing-game](https://github.com/pmndrs/racing-game) skid marks | MIT | 500 separate squares; ours is better |
| [three.quarks](https://github.com/Alchemist0823/three.quarks), [instanced-mesh](https://github.com/agargaro/instanced-mesh), [postprocessing](https://github.com/pmndrs/postprocessing) | MIT, MIT, zlib | Good, but new dependencies that would duplicate what we have. Source not read |
| [webgl-water](https://github.com/evanw/webgl-water), [kart-rush](https://github.com/kiva-9/kart-rush), [kart-racer](https://github.com/Bilalm354/kart-racer), [TrailRendererJS](https://github.com/mkkellogg/TrailRendererJS) | none found | No licence means no copying. Code not opened |
| [SuperTuxKart](https://github.com/supertuxkart/stk-code) | GPL | Ideas only |

Split screen and crowds: GitHub search returned nothing licensed and useful for either.

**Kaggle:** nothing useful. Its public dataset search gives Forza and Assetto Corsa telemetry and Mario Kart stat tables, all for other physics; our own simulator makes better tuning data. Notebooks were not searched.

## Seen along the way (not changed)

- Tiny white dots flicker on the ground near the camera. They look like the sand glints and may read as noise.
- Where a shortcut leaves the road (seen at s 520), the tyre-wear texture swirls into fine rings.

Texture sources, authors and licences: `public/assets/CREDITS.md`.
