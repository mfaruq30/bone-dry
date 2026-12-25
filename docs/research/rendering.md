# BONE DRY: rendering plan

Research and a tested prototype, 2026-12-24. three.js **0.188.0 (r188)**, the version `npm view three version` returns today and the one already in `node_modules`. Target: Chrome/Edge on a Windows 11 laptop with an RTX 4060, 1 to 4 split-screen views, 60 fps, and a usable picture on an integrated GPU.

**How to read the claims.**
`[SRC]` = I read it in the r188 source under `node_modules/three`.
`[T]` = I ran it on this laptop: headless Chrome 159, ANGLE on Direct3D 11, "NVIDIA GeForce RTX 4060 Laptop GPU", Core i7-13700H, panel 2560x1600 at 240 Hz.
`[S#]` = web source in section 14. `[D]` = a value I chose; tune it. `[U]` = not verified.

The `js` blocks that start with a numbered banner comment are the parts of one ES module, `bd.js`; the banner number (0 to 10) is the order in the file. The text is pasted from the file that ran, not retyped. That module rendered the test scene with **0 shader errors, 0 GL errors and 0 console warnings** in the final runs `[T]`. All of it was written for this project. The test page and its screenshots lived in a temporary folder and are not in the repo. A person has only looked at still frames, never at motion.

---

## 1. Decisions in one table

| Topic | Decision |
|---|---|
| Renderer | `WebGLRenderer`. Not `WebGPURenderer` (section 2) |
| Frame | Every view is drawn into **one** RGBA16F target, each inside its own viewport + scissor box. One post chain then runs over the whole frame: bloom, then a composite that tone maps and writes sRGB to the canvas |
| Viewports | Set `target.viewport`, `target.scissor`, `target.scissorTest` on the **render target**. `renderer.setViewport()` breaks as soon as shadows are on (section 4) |
| Target size | Round so every view is a multiple of 32 px: 1920x1080 in a 2x2 grid becomes 1920x1088. Needed for seam-free bloom |
| Seams | Bloom taps are clamped to the view that owns the pixel. Measured leak across a seam: 0 with the clamp, up to 22/255 without |
| Tone mapping | `renderer.toneMapping = ACESFilmicToneMapping`, exposure 0.85. It runs once, in the composite pass. Nothing is tone mapped while drawing into the HDR target |
| Never draw straight to the canvas | Even on Low. Alpha-blended particles went white when each material tone mapped itself `[T]` |
| Shadows | Two layers. (a) A baked **shadow-height map** gives terrain shadows on everything, at any distance, for one texture fetch. (b) One `DirectionalLight` with `PCFShadowMap`; its 120 m box is refitted and redrawn before each view. Terrain does not go into (b) |
| AO | Baked per-vertex AO, `aoMap` on rocks, and analytic sphere occluders under the cars. No SSAO: three removed its WebGL AO passes in r188, and my own test pass had artefacts (section 8) |
| Water | `Reflector` addon with our own shader passed in as `options.shader`. One water level for the whole map, so one mirror pass per view, and only for views whose frustum touches water |
| Fog | Analytic height fog, installed once by replacing four `ShaderChunk` entries. Every built-in material gets it without being patched |
| Materials | `MeshStandardMaterial` + one `patch()` helper built on `onBeforeCompile`. It chains with a patch that is already there, such as the car paint shader |
| Textures | All baked on the GPU at load: 7 tiling 512x512 textures took 200 to 454 ms in total `[T]` |
| Particles | One instanced quad, 4,096 slots, motion computed in the vertex shader. Dust, fire and sparks share one draw call |
| Draw calls | The real limit. Plan for **at most 1,500 per frame in total**, counting every view, shadow pass and mirror pass (section 9) |
| Frame pacing | The panel is 240 Hz. Render every Nth `requestAnimationFrame` tick, N = round(refresh / 60) |
| Dynamic resolution | Steps 1.0, 0.85, 0.7, 0.6, 0.5 of the internal target. Driven by late frames, with back-off (section 10) |

---

## 2. WebGLRenderer or WebGPURenderer

**Use `WebGLRenderer`.** Reasons, strongest first.

1. **Main-thread cost per draw call.** Split screen multiplies draw calls: each view has a main pass, a shadow pass and sometimes a mirror pass. I measured `render()` time for 2,000 shadow-casting boxes, one view, r188, three interleaved rounds `[T]`:

   | Round (machine load) | WebGLRenderer | WebGPURenderer, WebGPU backend | WebGPURenderer, `forceWebGL` |
   |---|---|---|---|
   | 1 (quiet) | 6.1 ms | 8.6 ms | 9.0 ms |
   | 2 (busy) | 10.8 ms | 13.9 ms | 14.2 ms |
   | 3 (busy) | 9.9 ms | 16.8 ms | 18.2 ms |

   `WebGPURenderer` took 1.3 to 1.7 times as long. A forum report on r183 found about 2x on a 4,000-mesh scene, on both backends [S3]. The cause is tracked in three.js issue #30560, a uniform buffer per object, which was still open when I read it [S4].
2. **The manual still calls it experimental.** It describes the renderer as "still in an experimental state" and warns that, depending on the scene, features may be missing or `WebGLRenderer` may simply be faster [S2].
3. **No GLSL.** `ShaderMaterial`, `RawShaderMaterial` and `onBeforeCompile` do not work there; everything must be rewritten in TSL node materials [S2]. The car paint shader in `cars.md` and all the code below are GLSL.
4. **Split screen is simple and explicit in WebGL**: one target, a viewport per view, verified below. With `RenderPipeline` each `pass()` owns its own render target `[SRC: PassNode.js]`; four views mean four pass targets and a TSL composite. I did not build that `[U]`.
5. **Reach.** WebGL 2 runs on every integrated GPU of the last decade. WebGPU can be blocklisted or software-only on old drivers [S5].

**What you give up.** In r188 the WebGL post-processing addons lost `GTAOPass`, `SSAOPass`, `SAOPass`, `SSRPass` and `TAARenderPass`; their replacements exist only as TSL nodes for `WebGPURenderer` [S1]. `EffectComposer` now carries a note that modern effects need `WebGPURenderer` `[SRC]`. Nothing on our list needs them.

**What would change the answer:** issue #30560 closed and a repeat of the table above within 10%, plus a wish for GTAO or SSR. Then port materials to TSL in one go. Do not mix: `WebGPURenderer` cannot run these shaders.

---

## 3. What is different in r188 (read before copying older examples)

| Area | r188 fact | Since |
|---|---|---|
| Shadow types | `PCFSoftShadowMap` is gone. Setting it logs a warning and falls back to `PCFShadowMap` `[SRC]`. `PCFShadowMap` is the default and is now soft: 5 Vogel-disc taps with hardware depth compare, rotated per pixel `[SRC]`. `light.shadow.radius` is in shadow texels and now works with PCF | r182 [S1] |
| Shadow type switch | Changing `renderer.shadowMap.type` at run time marks every material for recompile `[SRC]`. Pick it once | |
| Shadow strength | `light.shadow.intensity` (0..1) exists `[SRC]` | |
| HDR output | `new WebGLRenderer({ outputBufferType: HalfFloatType })` + `renderer.setEffects([pass, ...])` gives a built-in HDR target and post chain; tone mapping and sRGB are applied for you, so an `OutputPass` in the list is redundant and logs a warning `[SRC]`. It was called `colorBufferType` before r182 [S1]. We do not use it (section 4) | r18x |
| `setViewport` | With a render target bound, `setViewport()` and `setScissor()` no longer multiply by the pixel ratio | r187 [S1] |
| Removed in WebGL | `GTAOPass`, `SAOPass`, `SSAOPass`, `SSRPass`, `TAARenderPass`, `Water2`, `Refractor`, `SavePass`, `GammaCorrectionShader` | r188 [S1] |
| Lights | `AmbientLight` and `HemisphereLight` now add specular to Standard and Physical materials; lower them if you also set `scene.environment`. AO is multi-bounce, so it is weaker on bright surfaces | r188 [S1] |
| `LightProbe` | Deprecated, no longer lights anything | r188 [S1] |
| Clock | `THREE.Clock` is deprecated and warns. Use `THREE.Timer`: `timer.update(timestamp)`, `getDelta()`, `getElapsed()` `[SRC]` | r183 [S1] |
| Sky addon | No `up` uniform (always +Y), old gamma removed, `turbidity` deprecated, clouds built in `[SRC]` | r183, r186, r188 |
| Sun light | New addon `three/addons/lights/SunLight.js`: a directional light with two cascades fitted to the view camera, texel-snapped, 1024 per cascade by default `[SRC]`. Works with `WebGLRenderer` and with the patches below `[T]` | r18x |
| Builds | The npm package has no `.min.js` builds. `three.module.js` imports `./three.core.js`. The CommonJS entry is a deprecation stub `[SRC]` | |
| PMREM | Rebuilt on cube render targets; rough reflections look slightly different | r187 [S1] |

Import map for a no-bundler setup (the Node server must serve `node_modules/three`):

```html
<script type="importmap">
{ "imports": { "three": "/node_modules/three/build/three.module.js", "three/addons/": "/node_modules/three/examples/jsm/" } }
</script>
```

Colour, tone mapping and light units, all `[SRC]`:

- `new THREE.Color(0xff8800)` and CSS strings are sRGB and are converted to linear. `new THREE.Color(0.95, 0.62, 0.36)` takes the three floats **as linear**. Mixing the two up is the usual cause of washed-out or too-dark colours.
- Colour textures need `texture.colorSpace = THREE.SRGBColorSpace`. Normal maps, roughness/metalness/AO, masks and the shadow-height map stay `NoColorSpace`. A render target created with `colorSpace: SRGBColorSpace` is stored as `SRGB8_ALPHA8`.
- Tone mapping and the sRGB transfer are applied **only when the current render target is `null`** (the canvas). Anything drawn into a `WebGLRenderTarget` is written linear and un-tone-mapped. That is why one composite pass can do both for all views.
- A `ShaderMaterial` joins in by ending its fragment shader with `#include <tonemapping_fragment>` and `#include <colorspace_fragment>`. Do **not** include `tonemapping_pars_fragment` or `colorspace_pars_fragment`: the renderer already puts them in front of every non-raw shader, and a second copy is a redefinition error.
- Programs are compiled per output setting. The same material needs one program for the HDR target and another for the canvas: my program count rose from 18 to 27 when I also drew straight to the canvas `[T]`. Warm up with the HDR target bound.
- Light colour reaches the shader as `color * intensity` with no division by pi, and the Lambert BRDF contains 1/pi. A white diffuse surface facing a `DirectionalLight` of intensity 3.14 has radiance 1.0. `PointLight.intensity` is candela; `power` is lumens = 4 pi x candela.
- `ACESFilmicToneMapping` multiplies by `toneMappingExposure / 0.6` before the curve.
- `UnrealBloomPass` multiplies its `strength` by 3 inside the shader.

---

## 4. The frame

```
per frame
  sim, cameras, particles spawn            (once)
  for each view v                          (1 to 4)
      fit the sun's shadow box to v        -> shadow pass, drawn inside render()
      hdr.viewport / hdr.scissor = cell v
      clear that box
      water.visible = frustum(v) touches water
      renderer.render(scene, camera v)     -> [shadow pass] [mirror pass] main pass, MSAA resolve of the box
  bloom: 5 half-size steps down, 4 back up (taps clamped to the view)
  composite to canvas: scene + bloom, vignette, ACES, sRGB, dither
HUD and the 4 px gutters: DOM, on top
```

Rules that were checked on this machine `[T]`:

1. **Viewport on the target, not on the renderer.** At the start of every `render()` the shadow pass binds the shadow map and afterwards restores the previous target with `setRenderTarget()`, which copies `target.viewport` and `target.scissor` back into the GL state `[SRC]`. `Reflector` does the same after its mirror pass. A viewport set with `renderer.setViewport()` after `setRenderTarget(hdr)` is therefore lost before the first object is drawn. I rendered it both ways: with `renderer.setViewport()` every view was stretched over the whole target and they overwrote each other.
2. **MSAA resolve is per `render()` call and obeys the scissor.** After each `render()` into a multisampled target three.js blits the whole target to its texture `[SRC]`. With `scissorTest` on, the blit is limited to the box. I filled the multisampled buffer with magenta before each view to imitate a driver that discards it; the other three views stayed intact. So four views cost one full-frame resolve in total.
3. **A clear alone never reaches the texture of an MSAA target.** For an unused cell (3 players) clear it and then render an empty scene into it, or last frame's pixels stay.
4. **Turn depth resolve off** (`resolveDepthBuffer: false`) unless something samples scene depth. The default is on.
5. **`light.target` must be in the scene**, or the refitted shadow box never moves.
6. `renderer.info.autoReset = false` and one `renderer.info.reset()` per frame, or the counters only show the last pass.
7. Camera aspect comes from the on-screen cell, not from the rounded target. 1088 instead of 1080 rows is a 0.7% difference in sampling density, not in shape.

The stock route, and why not: `outputBufferType: HalfFloatType` + `setEffects([new UnrealBloomPass(...)])` + an `ArrayCamera` whose sub-cameras carry a `viewport` renders all views in one `render()` call. It works `[T]`. But objects are culled against the union of the four frusta and then drawn for **every** sub-camera `[SRC]`, there is one shadow fit for all views, and the stock bloom blurs across the seams. With `setEffects()` and separate `render()` calls per view, the whole chain would run once per call `[SRC]`.

```js
// BONE DRY rendering snippets under test. three r188, WebGLRenderer.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

// ---------------------------------------------------------------------------------------------
// 0. fullscreen helpers
// ---------------------------------------------------------------------------------------------

const FS_GEO = new THREE.BufferGeometry();
FS_GEO.setAttribute( 'position', new THREE.Float32BufferAttribute( [ - 1, - 1, 0, 3, - 1, 0, - 1, 3, 0 ], 3 ) );
FS_GEO.setAttribute( 'uv', new THREE.Float32BufferAttribute( [ 0, 0, 2, 0, 0, 2 ], 2 ) );
const FS_CAM = new THREE.OrthographicCamera( - 1, 1, 1, - 1, 0, 1 );
const FS_MESH = new THREE.Mesh( FS_GEO );
FS_MESH.frustumCulled = false;
const EMPTY_SCENE = new THREE.Scene();
export const FS_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

export function blit( renderer, material, target ) {

	FS_MESH.material = material;
	renderer.setRenderTarget( target );
	renderer.render( FS_MESH, FS_CAM );

}
```

```js
// ---------------------------------------------------------------------------------------------
// 9. the frame: every view into ONE HDR target, then one post chain
// ---------------------------------------------------------------------------------------------

// Needs: renderer.autoClear = false, renderer.toneMapping = ACESFilmicToneMapping, renderer.shadowMap.enabled = true
// (autoUpdate left at true: the shadow map is redrawn at the start of every renderer.render() call, i.e. once per view).
export class SplitPipeline {

	constructor( renderer ) {

		this.renderer = renderer;
		this.grid = new THREE.Vector2( 1, 1 );
		this.size = { width: 0, height: 0, cellW: 0, cellH: 0 };
		this.hdr = null;
		this.bloom = new SplitBloom( 5 );
		this.composite = makeComposite();
		this.threshold = 1.1; this.knee = 0.4; this.bloomStrength = 0.85;
		this.stage = ( label, fn ) => fn(); // replace to wrap stages in GPU timer queries
		this._frustum = new THREE.Frustum();
		this._pm = new THREE.Matrix4();

	}

	// canvasW, canvasH: drawing buffer in physical pixels. cols x rows: 1x1, 2x1, 1x2 or 2x2. scale: dynamic resolution.
	configure( canvasW, canvasH, cols, rows, { scale = 1, msaa = 4, packed = false } = {} ) {

		this.grid.set( cols, rows );
		const size = alignSize( canvasW, canvasH, scale, this.grid, this.bloom.levels );
		const same = this.hdr && size.width === this.size.width && size.height === this.size.height && this.hdr.samples === msaa && this._packed === packed;
		this.size = size;
		if ( same ) return size;
		if ( this.hdr ) this.hdr.dispose();
		this.hdr = new THREE.WebGLRenderTarget( size.width, size.height, {
			type: packed ? THREE.UnsignedInt101111Type : THREE.HalfFloatType, // R11F_G11F_B10F: half the memory, no alpha
			format: packed ? THREE.RGBFormat : THREE.RGBAFormat,
			samples: msaa,
			depthBuffer: true,
			resolveDepthBuffer: false                                          // nothing samples scene depth: skip that blit
		} );
		this._packed = packed;
		this.bloom.setSize( size.width, size.height );
		return size;

	}

	// views: [ { camera, focus: Vector3 (centre of the shadow box), col, row } ], row 0 is the top row.
	render( scene, views, options = {} ) {

		this.renderViews( scene, views, options );
		this.post( options );

	}

	renderViews( scene, views, { sun = null, sunDirW = G.bdSunDirW.value, shadowHalf = 60, water = null, waterBox = null } = {} ) {

		const { renderer, hdr, size, grid } = this;

		this.stage( 'scene', () => {

			// Unused cells (3 players): clear them AND run an empty render() so the multisampled clear is resolved into
			// the texture. A clear alone never reaches the texture of an MSAA target; only render() resolves.
			for ( let cell = 0; cell < grid.x * grid.y && views.length < grid.x * grid.y; cell ++ ) {

				const col = cell % grid.x, row = Math.floor( cell / grid.x );
				if ( views.some( ( v ) => v.col === col && v.row === row ) ) continue;
				hdr.viewport.set( col * size.cellW, ( grid.y - 1 - row ) * size.cellH, size.cellW, size.cellH );
				hdr.scissor.copy( hdr.viewport );
				hdr.scissorTest = true;
				renderer.setRenderTarget( hdr );
				renderer.clear();
				renderer.render( EMPTY_SCENE, FS_CAM );

			}

			for ( const view of views ) {

				if ( sun ) fitSunShadow( sun, sunDirW, view.focus, shadowHalf );

				// Viewport and scissor go ON THE RENDER TARGET. renderer.setViewport() does not survive the shadow pass.
				const x = view.col * size.cellW, y = ( grid.y - 1 - view.row ) * size.cellH; // GL origin: bottom left
				hdr.viewport.set( x, y, size.cellW, size.cellH );
				hdr.scissor.set( x, y, size.cellW, size.cellH );
				hdr.scissorTest = true;
				renderer.setRenderTarget( hdr );
				renderer.clear(); // limited to the scissor box

				if ( water ) { // run the mirror pass only for views that can see water

					this._pm.multiplyMatrices( view.camera.projectionMatrix, view.camera.matrixWorldInverse );
					this._frustum.setFromProjectionMatrix( this._pm );
					water.visible = waterBox === null || this._frustum.intersectsBox( waterBox );

				}

				renderer.render( scene, view.camera ); // shadow pass + (mirror pass) + main pass + MSAA resolve of this box

			}

		} );

		hdr.scissorTest = false;
		hdr.viewport.set( 0, 0, size.width, size.height );

	}

	post( { bloom = true, haze = 0, vignette = 0.35 } = {} ) {

		const { renderer, hdr, size, grid } = this;

		if ( bloom ) this.stage( 'bloom', () => this.bloom.render( renderer, hdr.texture, size.width, size.height, grid, this.threshold, this.knee ) );

		this.stage( 'composite', () => {

			const u = this.composite.uniforms;
			u.tScene.value = hdr.texture;
			u.tBloom.value = this.bloom.texture;
			u.uBloom.value = bloom ? this.bloomStrength : 0;
			u.uHaze.value = haze;
			u.uVignette.value = vignette;
			u.uGrid.value.copy( grid );
			u.uSceneTexel.value.set( 1 / size.width, 1 / size.height );
			u.uBloomTexel.value.set( 2 / size.width, 2 / size.height );
			blit( renderer, this.composite, null ); // tone mapping + sRGB happen here, once

		} );

	}

}
```

Wiring, condensed from the test page (same calls, same values):

```js
import * as THREE from 'three';
import * as BD from './bd.js';

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);                               // we size the drawing buffer ourselves
renderer.toneMapping = THREE.ACESFilmicToneMapping;      // used by the composite pass only
renderer.toneMappingExposure = 0.85;
renderer.shadowMap.enabled = true;                       // type stays PCFShadowMap, autoUpdate stays true
renderer.autoClear = false;
renderer.info.autoReset = false;

BD.installHeightFog({ baseY: 0, falloff: 0.06, density: 0.010 });   // before any material compiles
BD.installShadowEdgeFade();

const G = BD.G;
G.bdNoise.value    = BD.bakeTexture(renderer, 512, BD.BAKE_NOISE_PACK);
G.bdCaustics.value = BD.bakeTexture(renderer, 512, BD.BAKE_CAUSTICS);
const rockN   = BD.bakeTexture(renderer, 512, BD.bakeNormalFrag(BD.HEIGHT_ROCK, 0.035));
const rippleN = BD.bakeTexture(renderer, 512, BD.bakeNormalFrag(BD.HEIGHT_RIPPLE, 0.012));
const rockOrm = BD.bakeTexture(renderer, 512, BD.BAKE_ROCK_ORM);
G.bdShadowH.value = BD.bakeShadowHeight(heightAt, { minX: -600, minZ: -600, size: 1200, res: 512, steps: 128, sunDirW: G.bdSunDirW.value });
G.bdMap.value.set(-600, -600, 1 / 1200, 1 / 1200);
G.bdWater.value.x = WATER_Y;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(new THREE.Color(0.95, 0.62, 0.36), 0.0011);   // linear floats, same as the sky horizon
const sun = new THREE.DirectionalLight(0xffe2b8, 3.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2;
scene.add(sun, sun.target, new THREE.HemisphereLight(0x9bb7e8, 0x6b4a2c, 0.35), BD.makeSky());
{ // chrome needs something to reflect
  const env = new THREE.Scene(); env.add(BD.makeSky());
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0, 0.1, 100).texture;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();
}

const pipe = new BD.SplitPipeline(renderer), dyn = new BD.DynRes(), timer = new THREE.Timer();
const layout = { cols: 2, rows: 2 };                     // 1x1, 2x1 (2P left/right), 1x2, 2x2
function resize() {
  renderer.setSize(Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio), false);
  pipe.configure(canvas.width, canvas.height, layout.cols, layout.rows, { scale: dyn.scale, msaa: 4 });
  for (const v of views) { v.camera.aspect = (canvas.width / layout.cols) / (canvas.height / layout.rows); v.camera.updateProjectionMatrix(); }
}

function frame(time) {                                   // views = [{ camera, focus: Vector3, col, row }]
  timer.update(time);
  G.bdTime.value = timer.getElapsed();
  cars.forEach((c, i) => G.bdCars.value[i].set(c.x, c.y - 0.3, c.z, 1.5));
  for (const v of views) v.focus.copy(v.car.position).addScaledVector(v.car.forward, 36);   // box reaches 24 m behind, 96 m ahead
  particles.flush();
  renderer.info.reset();
  pipe.render(scene, views, { sun, shadowHalf: 60, water, waterBox, bloom: true, haze: 0, vignette: 0.35 });
  if (dyn.update(frameMs, targetMs)) resize();
}
```

Warm-up, not run by me `[U]`: bind the HDR target, then `await renderer.compileAsync(scene, camera)`, then unbind. Compiling with the canvas bound builds the wrong program variants (section 3).

---

## 5. Post chain

**Bloom.** Stock `UnrealBloomPass` blurs with kernels up to 22 texels at 1/32 resolution, about 700 px at full size `[SRC]`, so fire in one view glows into the next. `SplitBloom` below is a 5-level down/up chain: 5 taps per pixel going down (a 4x4 box), a 9-tap tent going up, added into the next larger level with additive blending. Two things keep it inside a view:

- every tap is clamped to `[cellMin + half a texel, cellMax - half a texel]` of the texture being read;
- the target is sized so a view edge is a texel edge at every level. With 5 levels a view must be a multiple of 32 px. `alignSize()` does the rounding: 1920x1080 in 2x2 gives 1920x1088; 2560x1600 needs none; 1366x768 at scale 0.5 gives 704x384.

Check `[T]`: the sun sat near the top of the lower-left view. In a 560x40 px band just across the seam, red channel 0..255, clamped bloom differed from no bloom by at most 1 (the dither); unclamped bloom differed by up to 22, mean 0.84.

The first pass also drops NaNs, caps values at 64 and applies a soft-knee threshold (1.1, knee 0.4 `[D]`). Keep lit sand below about 1.0 before tone mapping and fire above 2, or the desert glows.

**Composite.** Reads scene and bloom with the same per-view clamp (so dynamic-resolution upscaling cannot mix two views either), applies a vignette per view, then ACES and sRGB through the two standard includes, then a +-0.5/255 dither against banding in the sky.

**Anti-aliasing.** MSAA 4x on the HDR target on High. It cost 0.75 to 1.6 ms at 2560x1600 `[T]`. MSAA resolves before tone mapping, so very bright edges (sun glints) still alias a little; bloom hides most of it. Off on Medium and Low.

**Measured post cost**, GPU timer queries `[T]`: bloom 0.07 to 0.12 ms at 1920x1088, 0.14 to 0.17 ms at 2560x1600, 0.31 to 0.33 ms at 3840x2176. Composite 0.05 to 0.09, 0.10 to 0.13 and 0.22 to 0.27 ms.

```js
// ---------------------------------------------------------------------------------------------
// 8. post: split-screen safe bloom + composite (tone map, sRGB, vignette, optional heat haze)
// ---------------------------------------------------------------------------------------------

const GLSL_CELL = /* glsl */`
uniform vec2 uGrid;   // number of views across and down: ( 1,1 ) ( 2,1 ) ( 1,2 ) ( 2,2 )
// uv limits of the view that owns this fragment, pulled in by half a texel of the texture being sampled
void bdCell( vec2 uv, vec2 texel, out vec2 lo, out vec2 hi ) {
	vec2 cell = floor( uv * uGrid );
	lo = cell / uGrid + 0.5 * texel;
	hi = ( cell + 1.0 ) / uGrid - 0.5 * texel;
}`;

export class SplitBloom {

	constructor( levels = 5 ) {

		this.levels = levels;
		this.strength = 0.9;
		this.mips = [];
		for ( let i = 0; i < levels; i ++ ) {

			const rt = new THREE.WebGLRenderTarget( 1, 1, { type: THREE.HalfFloatType, depthBuffer: false } );
			rt.texture.name = 'bloom' + i;
			this.mips.push( rt );

		}

		const base = { vertexShader: FS_VERT, depthTest: false, depthWrite: false };

		this.down = new THREE.ShaderMaterial( { ...base,
			uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGrid: { value: new THREE.Vector2( 1, 1 ) }, uPrefilter: { value: new THREE.Vector3( 1.0, 0.5, 0 ) } },
			fragmentShader: /* glsl */`
				uniform sampler2D tSrc;
				uniform vec2 uTexel;       // 1 / size of tSrc
				uniform vec3 uPrefilter;   // threshold, knee, 1 = first pass
				varying vec2 vUv;
				${ GLSL_CELL }
				void main() {
					vec2 lo, hi;
					bdCell( vUv, uTexel, lo, hi );
					// centre + 4 diagonal bilinear taps = 4x4 source texels, never leaves this view
					vec3 c = texture2D( tSrc, clamp( vUv, lo, hi ) ).rgb * 4.0;
					c += texture2D( tSrc, clamp( vUv + uTexel * vec2( - 1.0, - 1.0 ), lo, hi ) ).rgb;
					c += texture2D( tSrc, clamp( vUv + uTexel * vec2( 1.0, - 1.0 ), lo, hi ) ).rgb;
					c += texture2D( tSrc, clamp( vUv + uTexel * vec2( - 1.0, 1.0 ), lo, hi ) ).rgb;
					c += texture2D( tSrc, clamp( vUv + uTexel * vec2( 1.0, 1.0 ), lo, hi ) ).rgb;
					c *= 0.125;
					if ( uPrefilter.z > 0.5 ) {
						if ( any( isnan( c ) ) ) c = vec3( 0.0 );  // one NaN pixel would smear over the whole view
						c = min( c, vec3( 64.0 ) );                 // tame single-pixel fireflies
						float br = max( c.r, max( c.g, c.b ) );
						float soft = clamp( br - uPrefilter.x + uPrefilter.y, 0.0, 2.0 * uPrefilter.y );
						soft = soft * soft / ( 4.0 * uPrefilter.y + 1e-4 );
						c *= max( soft, br - uPrefilter.x ) / max( br, 1e-4 );
					}
					gl_FragColor = vec4( c, 1.0 );
				}` } );

		this.up = new THREE.ShaderMaterial( { ...base,
			uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGrid: { value: new THREE.Vector2( 1, 1 ) }, uRadius: { value: 1.0 } },
			blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
			fragmentShader: /* glsl */`
				uniform sampler2D tSrc;
				uniform vec2 uTexel;
				uniform float uRadius;
				varying vec2 vUv;
				${ GLSL_CELL }
				void main() {
					vec2 lo, hi;
					bdCell( vUv, uTexel, lo, hi );
					vec2 d = uTexel * uRadius;
					vec3 c = texture2D( tSrc, clamp( vUv, lo, hi ) ).rgb * 4.0;       // 3x3 tent
					c += texture2D( tSrc, clamp( vUv + vec2( d.x, 0.0 ), lo, hi ) ).rgb * 2.0;
					c += texture2D( tSrc, clamp( vUv - vec2( d.x, 0.0 ), lo, hi ) ).rgb * 2.0;
					c += texture2D( tSrc, clamp( vUv + vec2( 0.0, d.y ), lo, hi ) ).rgb * 2.0;
					c += texture2D( tSrc, clamp( vUv - vec2( 0.0, d.y ), lo, hi ) ).rgb * 2.0;
					c += texture2D( tSrc, clamp( vUv + d, lo, hi ) ).rgb;
					c += texture2D( tSrc, clamp( vUv - d, lo, hi ) ).rgb;
					c += texture2D( tSrc, clamp( vUv + vec2( d.x, - d.y ), lo, hi ) ).rgb;
					c += texture2D( tSrc, clamp( vUv + vec2( - d.x, d.y ), lo, hi ) ).rgb;
					gl_FragColor = vec4( c * 0.0625, 1.0 );
				}` } );

	}

	// width, height: size of the HDR scene target. Must be a multiple of grid * 2^levels (see alignSize()).
	setSize( width, height ) {

		for ( let i = 0; i < this.levels; i ++ ) this.mips[ i ].setSize( width >> ( i + 1 ), height >> ( i + 1 ) );

	}

	get texture() { return this.mips[ 0 ].texture; }

	render( renderer, hdrTexture, hdrWidth, hdrHeight, grid, threshold = 1.0, knee = 0.5 ) {

		const { down, up, mips } = this;
		down.uniforms.uGrid.value.copy( grid );
		up.uniforms.uGrid.value.copy( grid );

		let src = hdrTexture, sw = hdrWidth, sh = hdrHeight;
		for ( let i = 0; i < this.levels; i ++ ) {

			down.uniforms.tSrc.value = src;
			down.uniforms.uTexel.value.set( 1 / sw, 1 / sh );
			down.uniforms.uPrefilter.value.set( threshold, knee, i === 0 ? 1 : 0 );
			blit( renderer, down, mips[ i ] );
			src = mips[ i ].texture; sw = mips[ i ].width; sh = mips[ i ].height;

		}

		for ( let i = this.levels - 1; i > 0; i -- ) { // add each level into the next larger one

			up.uniforms.tSrc.value = mips[ i ].texture;
			up.uniforms.uTexel.value.set( 1 / mips[ i ].width, 1 / mips[ i ].height );
			blit( renderer, up, mips[ i - 1 ] );

		}

	}

	dispose() {

		this.mips.forEach( ( m ) => m.dispose() );
		this.down.dispose(); this.up.dispose();

	}

}

// Round the HDR target so every view edge falls on a texel edge in every bloom mip.
export function alignSize( canvasW, canvasH, scale, grid, levels = 5 ) {

	const q = 1 << levels;
	const cellW = Math.max( q, Math.round( canvasW * scale / grid.x / q ) * q );
	const cellH = Math.max( q, Math.round( canvasH * scale / grid.y / q ) * q );
	return { width: cellW * grid.x, height: cellH * grid.y, cellW, cellH };

}
```

```js
// (section 8, continued)
export function makeComposite() {

	return new THREE.ShaderMaterial( {
		name: 'BdComposite',
		vertexShader: FS_VERT, depthTest: false, depthWrite: false,
		uniforms: {
			tScene: { value: null }, tBloom: { value: null },
			uGrid: { value: new THREE.Vector2( 1, 1 ) }, uBloomTexel: { value: new THREE.Vector2() }, uSceneTexel: { value: new THREE.Vector2() },
			uBloom: { value: 0.85 }, uVignette: { value: 0.35 }, uHaze: { value: 0.0 }, uTime: G.bdTime
		},
		fragmentShader: /* glsl */`
			uniform sampler2D tScene, tBloom;
			uniform vec2 uBloomTexel, uSceneTexel;
			uniform float uBloom, uVignette, uHaze, uTime;
			varying vec2 vUv;
			${ GLSL_CELL }
			void main() {
				vec2 lo, hi, sLo, sHi;
				bdCell( vUv, uBloomTexel, lo, hi );                  // limits for the half-res bloom texture
				bdCell( vUv, uSceneTexel, sLo, sHi );                // limits for the full-res scene texture
				vec2 q = fract( vUv * uGrid );                       // 0..1 inside this view
				vec2 uv = vUv;
				// optional heat shimmer: a thin band around each view's horizon line
				float band = smoothstep( 0.16, 0.0, abs( q.y - 0.52 ) );
				uv.x += sin( q.y * 420.0 + uTime * 11.0 ) * 0.0009 * uHaze * band / uGrid.x;
				vec3 col = texture2D( tScene, clamp( uv, sLo, sHi ) ).rgb;
				col += texture2D( tBloom, clamp( vUv, lo, hi ) ).rgb * uBloom;
				vec2 v = q - 0.5;
				col *= 1.0 - uVignette * dot( v, v ) * 1.6;
				gl_FragColor = vec4( col, 1.0 );
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
				// +-0.5 LSB dither so the sky gradient does not band in 8 bit
				gl_FragColor.rgb += ( fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) - 0.5 ) / 255.0;
			}`
	} );

}
```

---

## 6. The twelve effects

| # | Effect | How | Extra cost per pixel |
|---|---|---|---|
| 1 | Procedural-noise sand | `terrain` patch: 3 fetches of one baked noise texture at 270 m, 16 m and 1.2 m, splat weights from a vertex attribute, baked ripple normal map | 5 fetches |
| 2 | Normal-mapped cracked boulders | Stock `normalMap` with a baked Worley-crack normal map; boulders are spherified boxes so they keep usable UVs | 0 (stock) |
| 3 | Roughness separating chrome from rust | Stock `roughnessMap` + `metalnessMap` + `aoMap` on one baked texture (R AO, G roughness, B metalness). Cars already do this per vertex in `cars.md` | 0 (stock) |
| 4 | Ambient occlusion | `vertexAo` attribute + `aoMap` + `carAo` (8 analytic spheres) | 8 small loops |
| 5 | Soft directional shadows | Per-view fitted `PCFShadowMap` + baked shadow-height map (section 7) | 5 compare taps + 1 fetch |
| 6 | Fake subsurface scattering on flags | `sss` patch: light on the far side leaks through, plus a view-dependent lobe | a few ops |
| 7 | Planar reflection water | `Reflector` with `WaterShader` | 1 mirror pass per view that sees water |
| 8 | Caustics over sunken rocks | `caustics` patch: `min()` of two scrolling fetches of a baked web texture, below the water level only | 2 fetches under water |
| 9 | Fresnel rim on spikes | `rim` patch: `pow(1 - N.V, p)` added to emissive | a few ops |
| 10 | Height fog dust | 4 replaced `ShaderChunk`s: distance haze + exponential height layer, integrated analytically, brighter towards the sun | 2 `exp` |
| 11 | Emissive HDR bloom on fire | Additive particles and `emissiveIntensity` above the bloom threshold | bloom chain |
| 12 | ACES filmic tone mapping | `renderer.toneMapping`, applied in the composite | in composite |

### 6.1 Baked textures

All noise is evaluated once, on the GPU, into tiling mipmapped 512x512 textures. Sampling a mipmapped texture is cheaper than 5 octaves of noise per pixel and does not shimmer at distance. Seven textures took 200 to 454 ms including shader compiles `[T]`.

```js
// ---------------------------------------------------------------------------------------------
// 1. noise GLSL + one-time GPU texture bakes
// ---------------------------------------------------------------------------------------------

export const GLSL_NOISE = /* glsl */`
float bdHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 ); }
vec2 bdHash2( vec2 p ) { return fract( sin( vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) ) ) * 43758.5453123 ); }
// value noise that repeats every 'per' cells
float bdNoiseT( vec2 p, float per ) {
	vec2 i = floor( p ), f = fract( p ), u = f * f * ( 3.0 - 2.0 * f );
	float a = bdHash( mod( i, per ) ), b = bdHash( mod( i + vec2( 1.0, 0.0 ), per ) );
	float c = bdHash( mod( i + vec2( 0.0, 1.0 ), per ) ), d = bdHash( mod( i + vec2( 1.0, 1.0 ), per ) );
	return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}
float bdFbmT( vec2 p, float per ) {
	float s = 0.0, a = 0.5;
	for ( int i = 0; i < 5; i ++ ) { s += a * bdNoiseT( p, per ); p *= 2.0; per *= 2.0; a *= 0.5; }
	return s;
}
// tiling Worley noise, returns ( F1, F2 )
vec2 bdWorleyT( vec2 p, float per ) {
	vec2 i = floor( p ), f = fract( p );
	float f1 = 9.0, f2 = 9.0;
	for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
		vec2 g = vec2( float( x ), float( y ) );
		float d = length( g + bdHash2( mod( i + g, per ) ) - f );
		if ( d < f1 ) { f2 = f1; f1 = d; } else if ( d < f2 ) { f2 = d; }
	}
	return vec2( f1, f2 );
}`;

// Renders 'fragBody' (must define main(), may use vUv and the noise functions) into a tiling, mipmapped texture.
export function bakeTexture( renderer, size, fragBody, { srgb = false, uniforms = {} } = {} ) {

	const rt = new THREE.WebGLRenderTarget( size, size, {
		depthBuffer: false,
		generateMipmaps: true,
		minFilter: THREE.LinearMipmapLinearFilter,
		magFilter: THREE.LinearFilter,
		wrapS: THREE.RepeatWrapping,
		wrapT: THREE.RepeatWrapping,
		anisotropy: 8,
		colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
	} );
	const material = new THREE.ShaderMaterial( {
		uniforms,
		vertexShader: FS_VERT,
		fragmentShader: 'varying vec2 vUv;\n' + GLSL_NOISE + fragBody,
		depthTest: false, depthWrite: false
	} );
	const prev = renderer.getRenderTarget();
	blit( renderer, material, rt );
	renderer.setRenderTarget( prev );
	material.dispose();
	return rt.texture; // keep rt alive as long as the texture is used

}

// R: macro fbm, G: fine grain, B: crack mask (0 in cracks), A: Worley F1
export const BAKE_NOISE_PACK = /* glsl */`
void main() {
	vec2 w = bdWorleyT( vUv * 8.0, 8.0 );
	gl_FragColor = vec4( bdFbmT( vUv * 4.0, 4.0 ), bdFbmT( vUv * 32.0, 32.0 ), smoothstep( 0.02, 0.14, w.y - w.x ), w.x );
}`;

// Tangent-space normal map (rgb) + height (a) from a height function. HEIGHT is a GLSL expression of 'p' (vec2 uv).
export const bakeNormalFrag = ( heightExpr, strength = 0.03 ) => /* glsl */`
float bdHeight( vec2 p ) { return ${ heightExpr }; }
void main() {
	float e = 1.0 / 512.0;
	float h = bdHeight( vUv ), hx = bdHeight( vUv + vec2( e, 0.0 ) ), hy = bdHeight( vUv + vec2( 0.0, e ) );
	vec3 n = normalize( vec3( ( h - hx ) / e * ${ strength.toFixed( 4 ) }, ( h - hy ) / e * ${ strength.toFixed( 4 ) }, 1.0 ) );
	gl_FragColor = vec4( n * 0.5 + 0.5, h );
}`;

export const HEIGHT_ROCK = 'smoothstep( 0.02, 0.14, bdWorleyT( p * 6.0, 6.0 ).y - bdWorleyT( p * 6.0, 6.0 ).x ) * 0.7 + bdFbmT( p * 8.0, 8.0 ) * 0.5';
export const HEIGHT_RIPPLE = '0.5 + 0.5 * sin( ( p.x * 24.0 + bdFbmT( p * 4.0, 4.0 ) * 1.6 ) * 6.2831853 ) * ( 0.6 + 0.4 * bdNoiseT( p * 8.0, 8.0 ) )';

// ORM for cracked rock: R ao (dark in cracks), G roughness, B metalness
export const BAKE_ROCK_ORM = /* glsl */`
void main() {
	vec2 w = bdWorleyT( vUv * 6.0, 6.0 );
	float crack = smoothstep( 0.02, 0.14, w.y - w.x );
	gl_FragColor = vec4( mix( 0.35, 1.0, crack ), mix( 1.0, 0.82, bdFbmT( vUv * 16.0, 16.0 ) ), 0.0, 1.0 );
}`;

// Car body: rust mask decides everything. ORM: chrome = ( 1, 0.12, 1 ), rust = ( 0.75, 0.92, 0 ).
const GLSL_RUST = /* glsl */`
float bdRust( vec2 uv ) {
	float m = bdFbmT( uv * 6.0, 6.0 ) * 0.75 + bdFbmT( uv * 24.0, 24.0 ) * 0.35;
	return smoothstep( 0.50, 0.58, m );
}`;
export const BAKE_CAR_ORM = GLSL_RUST + /* glsl */`
void main() {
	float m = bdRust( vUv );
	float scratches = step( 0.985, bdHash( floor( vUv * vec2( 16.0, 512.0 ) ) ) ) * ( 1.0 - m );
	gl_FragColor = vec4( mix( 1.0, 0.75, m ), mix( 0.12 + 0.25 * scratches, 0.92, m ), 1.0 - m, 1.0 );
}`;
export const BAKE_CAR_ALBEDO = GLSL_RUST + /* glsl */`
void main() {
	float m = bdRust( vUv );
	vec3 chrome = vec3( 0.55, 0.556, 0.554 );                                   // linear F0 of chromium
	vec3 rust = mix( vec3( 0.20, 0.06, 0.02 ), vec3( 0.42, 0.17, 0.06 ), bdFbmT( vUv * 48.0, 48.0 ) );
	gl_FragColor = vec4( mix( chrome, rust, m ), 1.0 );                         // written linear, stored sRGB by the target
}`;

// Caustic web: two warped Worley edge networks
export const BAKE_CAUSTICS = /* glsl */`
float web( vec2 p, float per ) { vec2 w = bdWorleyT( p * per, per ); return pow( 1.0 - smoothstep( 0.0, 0.32, w.y - w.x ), 3.0 ); }
void main() {
	vec2 warp = vec2( bdFbmT( vUv * 4.0, 4.0 ), bdFbmT( vUv * 4.0 + 1.7, 4.0 ) ) * 0.08;
	float c = web( vUv + warp, 5.0 ) + 0.5 * web( vUv - warp * 0.7, 9.0 );
	gl_FragColor = vec4( vec3( c ), 1.0 );
}`;
```

### 6.2 Shared uniforms and height fog

`G` holds one object per uniform. Every patched material receives the same objects, so a single assignment per frame (`G.bdTime.value = t`) updates all of them.

Fog formula. Density `d(y) = density * exp(-falloff * (y - baseY))`. Along a ray of length `t` from a camera at height `c` with vertical direction `dy`:

`opticalDepth = fogDensity * t + density * exp(-falloff * (c - baseY)) * t * (1 - exp(-k)) / k`, with `k = falloff * dy * t`, and `fog = 1 - exp(-opticalDepth)`.

The height term is the closed form from [S6]; the code replaces `(1 - exp(-k)) / k` by `1 - k/2` when `|k| < 0.001` to avoid 0/0 on level rays. The sun tint uses exponent 8 as in [S6]. Values in the test `[D]`: `fogDensity` 0.0011 per metre (half the scene colour is gone at 630 m), dust density 0.010 per metre at `baseY`, falloff 0.06 per metre (dust thins by e every 16.7 m of height, so it pools in canyons).

The height numbers and the sun direction are written into the shader as constants because they do not change during a race. `scene.fog.color` and `scene.fog.density` stay live uniforms, so a dust storm can thicken per frame, or per view by setting them before each `render()`.

```js
// ---------------------------------------------------------------------------------------------
// 2. shared uniforms + global height fog (ShaderChunk override)
// ---------------------------------------------------------------------------------------------

// One object per uniform, shared by reference by every patched material.
export const G = {
	bdTime: { value: 0 },
	bdSunDirW: { value: new THREE.Vector3( 0.45, 0.55, 0.35 ).normalize() }, // world space, surface -> sun
	bdWater: { value: new THREE.Vector4( - 1e4, 2.0, 0.11, 0.035 ) },         // waterY, caustic gain, uv scale 1/m, speed
	bdCaustics: { value: null },
	bdNoise: { value: null },
	bdShadowH: { value: null },                                               // baked shadow-height map (section 7)
	bdMap: { value: new THREE.Vector4( 0, 0, 1, 1 ) },                        // minX, minZ, 1/sizeX, 1/sizeZ of that map
	bdCars: { value: Array.from( { length: 8 }, () => new THREE.Vector4( 0, - 1e4, 0, 1 ) ) } // xyz centre, w radius
};

export const GLSL_GLOBALS = /* glsl */`
#ifndef BD_GLOBALS
#define BD_GLOBALS
uniform float bdTime;
uniform vec3 bdSunDirW;
uniform vec4 bdWater;
uniform sampler2D bdCaustics;
uniform sampler2D bdNoise;
uniform sampler2D bdShadowH;
uniform vec4 bdMap;
uniform vec4 bdCars[ 8 ];
#endif
`;
```

```js
// (section 2, continued)
// Call once per track, before the first material is compiled. The height-dust numbers and the sun are constant for
// a race, so they are written into the shader as literals: every built-in material gets the fog, patched or not.
// scene.fog (FogExp2) stays live: its colour and density are ordinary uniforms and may change per frame or per view.
export function installHeightFog( { baseY = 0, falloff = 0.06, density = 0.010, sunDir = G.bdSunDirW.value, sunTint = new THREE.Color( 1.25, 0.88, 0.44 ) } = {} ) {

	const f = ( n ) => Number( n ).toFixed( 6 );

	THREE.ShaderChunk.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
	varying vec3 vFogWorld;
#endif`;

	// mvPosition exists in every built-in vertex shader that includes this chunk
	THREE.ShaderChunk.fog_vertex = /* glsl */`
#ifdef USE_FOG
	vFogWorld = cameraPosition + mvPosition.xyz * mat3( viewMatrix ); // view -> world, the view matrix is rigid
#endif`;

	THREE.ShaderChunk.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
	uniform vec3 fogColor;
	uniform float fogDensity;      // FogExp2.density, used here as extinction per metre
	varying vec3 vFogWorld;
	const vec3 BD_FOG_H = vec3( ${ f( baseY ) }, ${ f( falloff ) }, ${ f( density ) } );   // base height, falloff 1/m, density at base 1/m
	const vec3 BD_FOG_SUN = vec3( ${ f( sunDir.x ) }, ${ f( sunDir.y ) }, ${ f( sunDir.z ) } );
	const vec3 BD_FOG_TINT = vec3( ${ f( sunTint.r ) }, ${ f( sunTint.g ) }, ${ f( sunTint.b ) } );
	// distance haze + height dust d(y) = density * exp( -falloff * ( y - base ) ), integrated analytically along the ray
	float bdFogFactor( vec3 world, out vec3 dir ) {
		vec3 v = world - cameraPosition;
		float t = length( v );
		dir = v / max( t, 1e-4 );
		float k = BD_FOG_H.y * dir.y * t;
		float integral = abs( k ) > 1e-3 ? ( 1.0 - exp( - k ) ) / k : 1.0 - 0.5 * k;
		float od = fogDensity * t + BD_FOG_H.z * exp( - clamp( BD_FOG_H.y * ( cameraPosition.y - BD_FOG_H.x ), - 8.0, 30.0 ) ) * t * integral;
		return 1.0 - exp( - od );
	}
	vec3 bdFogColor( vec3 dir ) {
		return fogColor + BD_FOG_TINT * pow( max( dot( dir, BD_FOG_SUN ), 0.0 ), 8.0 ); // brighter towards the sun
	}
#endif`;

	THREE.ShaderChunk.fog_fragment = /* glsl */`
#ifdef USE_FOG
	vec3 bdFogDir;
	float fogFactor = bdFogFactor( vFogWorld, bdFogDir );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, bdFogColor( bdFogDir ), fogFactor );
#endif`;

}
```

### 6.3 The material patch

One helper for every lit material. Features are compiled in with `#define`s and become part of the program cache key.

- `terrain`: geometry needs `splat` (vec4: sand, rock, mud, packed dirt). Rock is added on slopes automatically.
- `vertexAo`: geometry needs `ao` (float, 1 = open).
- `carAo`: darkens ambient light near the 8 spheres in `G.bdCars`. The term `dot(n, r) * R^2 / |r|^3` is the point-to-sphere form factor; [S7] discusses the same idea.
- `farShadow`: samples the shadow-height map (section 7).
- `sss`, `rim`, `caustics`: see the table. `sss` and `caustics` read `directLight` after the light loop. That variable still holds the **last directional light with its shadow already applied** `[SRC]`, so keep the sun as the only (or last) `DirectionalLight`.
- `flag`: vertex wave for a plane whose `uv.x` runs from pole (0) to free edge (1). The shadow pass uses its own material, so give the mesh `customDepthMaterial = flagDepthMaterial()` or the shadow will not wave.

Per-material values go in `material.userData.uniforms` before calling `patch()`:

```js
const spikes = new THREE.MeshStandardMaterial({ color: 0x2a2623, roughness: 0.45, metalness: 1 });
spikes.userData.uniforms = { bdRim: { value: new THREE.Vector4(2.6, 1.3, 0.5, 3.0) } };          // rgb, power
BD.patch(spikes, { rim: true, farShadow: true });

const flag = new THREE.MeshStandardMaterial({ color: 0xb3261a, roughness: 0.9, side: THREE.DoubleSide });
flag.userData.uniforms = { bdSss: { value: new THREE.Vector4(1.0, 0.45, 0.25, 0.35) },            // tint, distortion
                           bdSssParams: { value: new THREE.Vector3(5.0, 1.6, 0.4) } };            // power, scale, wrap
BD.patch(flag, { sss: true, flag: true, farShadow: true });

const terrain = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
terrain.userData.uniforms = { bdRippleN: { value: rippleN }, bdRockN: { value: rockN } };
BD.patch(terrain, { terrain: true, vertexAo: true, carAo: true, caustics: true, farShadow: true });

const rock = new THREE.MeshStandardMaterial({ color: 0x8a6a52, normalMap: rockN, normalScale: new THREE.Vector2(1.6, 1.6),
  roughnessMap: rockOrm, metalnessMap: rockOrm, aoMap: rockOrm, roughness: 1, metalness: 1 });    // maps multiply these, so 1
BD.patch(rock, { caustics: true, carAo: true, farShadow: true });
```

```js
// ---------------------------------------------------------------------------------------------
// 3. material patches (onBeforeCompile)
// ---------------------------------------------------------------------------------------------

const VERT_WORLD_PARS = /* glsl */`
varying vec3 vBdWorld;
varying vec3 vBdNormalW;
`;
const VERT_WORLD = /* glsl */`
{
	vec4 bdP = vec4( transformed, 1.0 );
	vec3 bdN = objectNormal;
	#ifdef USE_BATCHING
		bdP = batchingMatrix * bdP;
		bdN = mat3( batchingMatrix ) * bdN;
	#endif
	#ifdef USE_INSTANCING
		bdP = instanceMatrix * bdP;
		bdN = mat3( instanceMatrix ) * bdN;
	#endif
	vBdWorld = ( modelMatrix * bdP ).xyz;
	vBdNormalW = normalize( mat3( modelMatrix ) * bdN );
}
`;

const FRAG_PARS = GLSL_GLOBALS + /* glsl */`
varying vec3 vBdWorld;
varying vec3 vBdNormalW;
uniform vec4 bdRim;      // rgb colour, a power
uniform vec4 bdSss;      // rgb tint, a distortion
uniform vec3 bdSssParams; // power, scale, wrap
#ifdef BD_TERRAIN
	varying vec4 vBdSplat;
	uniform sampler2D bdRippleN;
	uniform sampler2D bdRockN;
	float bdRoughTerrain;
	vec3 bdDetailN;
#endif
#ifdef BD_VERTEX_AO
	varying float vBdAo;
#endif
#ifdef BD_FAR_SHADOW
	// 1 = lit, 0 = inside the shadow of the terrain. One fetch, works for every receiver, any distance.
	float bdSunVis() {
		float shadowTop = texture2D( bdShadowH, ( vBdWorld.xz - bdMap.xy ) * bdMap.zw ).r;
		return smoothstep( - 0.5, 0.9, vBdWorld.y - shadowTop );
	}
#endif
`;

// stock light loop with one extra line: the sun is dimmed by the baked terrain shadow before it is used
const LIGHTS_BEGIN_FAR_SHADOW = THREE.ShaderChunk.lights_fragment_begin.replace(
	'getDirectionalLightInfo( directionalLight, directLight );',
	'getDirectionalLightInfo( directionalLight, directLight );\n\t\t#ifdef BD_FAR_SHADOW\n\t\tdirectLight.color *= bdSunVis();\n\t\t#endif' );

// terrain: albedo + roughness + detail normal from splat weights (x sand, y rock, z mud, w packed dirt)
const FRAG_TERRAIN_ALBEDO = /* glsl */`
#ifdef BD_TERRAIN
{
	vec2 p = vBdWorld.xz;
	vec4 nA = texture2D( bdNoise, p * 0.0037 );          // 270 m macro variation, hides tiling
	vec4 nB = texture2D( bdNoise, p * 0.061 );           // 16 m
	vec4 nC = texture2D( bdNoise, p * 0.83 );            // 1.2 m grain
	vec4 w = vBdSplat;
	float slope = 1.0 - vBdNormalW.y;
	w.y = max( w.y, smoothstep( 0.30, 0.55, slope + ( nB.r - 0.5 ) * 0.25 ) ); // rock on steep ground
	w.xzw *= 1.0 - w.y;
	w /= dot( w, vec4( 1.0 ) ) + 1e-4;
	vec3 sand = mix( vec3( 0.52, 0.33, 0.16 ), vec3( 0.70, 0.50, 0.28 ), nA.r ) * ( 0.82 + 0.36 * nC.g );
	vec3 rock = mix( vec3( 0.20, 0.13, 0.09 ), vec3( 0.36, 0.26, 0.19 ), nB.r ) * mix( 0.55, 1.0, nB.b );
	vec3 mud = vec3( 0.09, 0.06, 0.04 ) * ( 0.8 + 0.4 * nC.r );
	vec3 dirt = mix( vec3( 0.30, 0.21, 0.13 ), vec3( 0.40, 0.29, 0.18 ), nB.g );
	diffuseColor.rgb = sand * w.x + rock * w.y + mud * w.z + dirt * w.w;
	bdRoughTerrain = dot( w, vec4( 0.95, 0.88, 0.28, 0.92 ) );               // mud is wet
	// detail normals, sampled in world XZ: sand ripples fade out with distance, rock cracks stay
	float fade = 1.0 - smoothstep( 40.0, 160.0, length( vViewPosition ) );
	vec2 rip = ( texture2D( bdRippleN, p * 0.35 ).xy * 2.0 - 1.0 ) * w.x * fade;
	vec2 crk = ( texture2D( bdRockN, p * 0.12 ).xy * 2.0 - 1.0 ) * w.y * 1.6;
	bdDetailN = vec3( rip.x + crk.x, 0.0, rip.y + crk.y );
}
#endif
`;
const FRAG_TERRAIN_ROUGH = /* glsl */`
#ifdef BD_TERRAIN
	roughnessFactor = bdRoughTerrain;
#endif
`;
const FRAG_TERRAIN_NORMAL = /* glsl */`
#ifdef BD_TERRAIN
	normal = normalize( normal + mat3( viewMatrix ) * bdDetailN ); // world-space tilt added to the view-space normal
#endif
`;

// after <lights_fragment_begin>: directLight still holds the sun (the last directional light), colour already shadowed
const FRAG_AFTER_LIGHTS = /* glsl */`
#if NUM_DIR_LIGHTS > 0 || NUM_SUN_LIGHTS > 0
	#ifdef BD_SSS
	{
		// thin cloth: light arriving on the far side leaks through (after Barre-Brisebois & Bouchard, GDC 2011)
		vec3 L = directLight.direction;
		float through = saturate( dot( - normal, L ) + bdSssParams.z ) / ( 1.0 + bdSssParams.z );
		vec3 H = normalize( L + normal * bdSss.a );
		float lobe = pow( saturate( dot( geometryViewDir, - H ) ), bdSssParams.x ) * bdSssParams.y;
		reflectedLight.directDiffuse += diffuseColor.rgb * bdSss.rgb * directLight.color * ( through * 0.35 + lobe ) * RECIPROCAL_PI;
	}
	#endif
	#ifdef BD_CAUSTICS
	{
		float depthW = bdWater.x - vBdWorld.y;
		if ( depthW > 0.0 ) {
			// slide the lookup along the sun ray so the pattern stays put on steep rock faces
			vec2 cuv = ( vBdWorld.xz + bdSunDirW.xz / max( bdSunDirW.y, 0.25 ) * depthW ) * bdWater.z;
			float t = bdTime * bdWater.w;
			float c = min( texture2D( bdCaustics, cuv + vec2( t, t * 0.7 ) ).r, texture2D( bdCaustics, cuv * 1.37 - vec2( t * 0.8, t * 0.45 ) ).r );
			float fade = smoothstep( 0.0, 0.25, depthW ) * exp( - depthW * 0.4 );
			float ndl = saturate( dot( normal, directLight.direction ) );
			reflectedLight.directDiffuse += diffuseColor.rgb * RECIPROCAL_PI * directLight.color * ndl * c * fade * bdWater.y;
		}
	}
	#endif
#endif
#ifdef BD_RIM
{
	float rim = pow( 1.0 - saturate( dot( normal, geometryViewDir ) ), bdRim.a );
	totalEmissiveRadiance += bdRim.rgb * rim;
}
#endif
`;

// after <aomap_fragment>: baked vertex AO + analytic sphere occluders for the cars
const FRAG_AO = /* glsl */`
{
	float bdOcc = 1.0;
	#ifdef BD_VERTEX_AO
		bdOcc = vBdAo;
	#endif
	#ifdef BD_CAR_AO
	{
		vec3 nW = normalize( normal * mat3( viewMatrix ) );
		for ( int i = 0; i < 8; i ++ ) {
			vec3 r = bdCars[ i ].xyz - vBdWorld;
			float l2 = dot( r, r );
			bdOcc *= 1.0 - saturate( dot( nW, r ) * bdCars[ i ].w * bdCars[ i ].w / ( l2 * sqrt( l2 ) + 1e-3 ) );
		}
	}
	#endif
	reflectedLight.indirectDiffuse *= bdOcc;
	reflectedLight.indirectSpecular *= mix( 1.0, bdOcc, 0.7 );
	#ifdef BD_CAUSTICS
		// water absorbs red first: tint everything below the surface
		float bdDeep = saturate( ( bdWater.x - vBdWorld.y ) * 0.5 );
		vec3 bdAbsorb = mix( vec3( 1.0 ), vec3( 0.35, 0.72, 0.80 ), bdDeep );
		reflectedLight.directDiffuse *= bdAbsorb;
		reflectedLight.indirectDiffuse *= bdAbsorb;
	#endif
}
`;

const VERT_FLAG_PARS = /* glsl */`
uniform float bdTime;
// x: displacement along the cloth normal, y: its slope along u
vec2 bdFlag( vec3 p, vec2 st, float phase ) {
	float a = bdTime * 7.0 + phase - st.x * 9.0;
	float b = bdTime * 11.0 + phase * 1.7 - st.x * 5.0 + st.y * 4.0;
	float amp = st.x * 0.16;
	return vec2( ( sin( a ) + 0.4 * sin( b ) ) * amp, ( - 9.0 * cos( a ) - 2.0 * cos( b ) ) * amp * 0.16 );
}
float bdFlagPhase() {
	#ifdef USE_INSTANCING
		return instanceMatrix[ 3 ].x * 0.7 + instanceMatrix[ 3 ].z * 1.3;
	#else
		return modelMatrix[ 3 ].x * 0.7 + modelMatrix[ 3 ].z * 1.3;
	#endif
}
`;

/**
 * Patches a built-in lit material. features: { terrain, vertexAo, carAo, sss, rim, caustics, flag }
 * Extra per-material uniforms (bdRim, bdSss, bdSssParams, bdRippleN, bdRockN) go in material.userData.uniforms.
 */
export function patch( material, features = {} ) {

	const names = Object.keys( features ).filter( ( k ) => features[ k ] ).sort();
	const own = Object.assign( {
		bdRim: { value: new THREE.Vector4( 0, 0, 0, 3 ) },
		bdSss: { value: new THREE.Vector4( 1, 1, 1, 0.3 ) },
		bdSssParams: { value: new THREE.Vector3( 6, 1.2, 0.3 ) },
		bdRippleN: { value: null },
		bdRockN: { value: null }
	}, material.userData.uniforms );
	material.userData.uniforms = own;

	const defines = names.map( ( n ) => '#define BD_' + n.replace( /[A-Z]/g, ( c ) => '_' + c ).toUpperCase() ).join( '\n' ) + '\n';

	const prevCompile = material.onBeforeCompile;
	const prevKey = Object.hasOwn( material, 'customProgramCacheKey' ) ? material.customProgramCacheKey : null;

	material.onBeforeCompile = ( shader, renderer ) => {

		prevCompile.call( material, shader, renderer ); // keep an earlier patch (e.g. the car paint shader) working
		Object.assign( shader.uniforms, G, own );

		let vs = shader.vertexShader, fs = shader.fragmentShader;

		vs = vs.replace( '#include <common>', '#include <common>\n' + defines + VERT_WORLD_PARS
			+ ( features.terrain ? 'attribute vec4 splat;\nvarying vec4 vBdSplat;\n' : '' )
			+ ( features.vertexAo ? 'attribute float ao;\nvarying float vBdAo;\n' : '' )
			+ ( features.flag ? VERT_FLAG_PARS : '' ) );
		if ( features.flag ) {

			vs = vs.replace( '#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = normalize( vec3( - bdFlag( position, uv, bdFlagPhase() ).y, 0.0, 1.0 ) );' );
			vs = vs.replace( '#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += bdFlag( position, uv, bdFlagPhase() ).x;' );

		}

		vs = vs.replace( '#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_WORLD
			+ ( features.terrain ? 'vBdSplat = splat;\n' : '' )
			+ ( features.vertexAo ? 'vBdAo = ao;\n' : '' ) );

		fs = fs.replace( '#include <common>', '#include <common>\n' + defines + FRAG_PARS );
		fs = fs.replace( '#include <map_fragment>', '#include <map_fragment>\n' + FRAG_TERRAIN_ALBEDO );
		fs = fs.replace( '#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + FRAG_TERRAIN_ROUGH );
		fs = fs.replace( '#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_TERRAIN_NORMAL );
		fs = fs.replace( '#include <lights_fragment_begin>', LIGHTS_BEGIN_FAR_SHADOW + '\n' + FRAG_AFTER_LIGHTS );
		fs = fs.replace( '#include <aomap_fragment>', '#include <aomap_fragment>\n' + FRAG_AO );

		shader.vertexShader = vs;
		shader.fragmentShader = fs;

	};

	material.customProgramCacheKey = () => ( prevKey ? prevKey.call( material ) : '' ) + '|bd|' + names.join( ',' );
	return material;

}

// Depth material for the shadow pass that follows the same flag motion (assign to mesh.customDepthMaterial).
export function flagDepthMaterial() {

	const m = new THREE.MeshDepthMaterial( { side: THREE.DoubleSide } );
	m.onBeforeCompile = ( shader ) => {

		shader.uniforms.bdTime = G.bdTime;
		shader.vertexShader = shader.vertexShader
			.replace( '#include <common>', '#include <common>\n' + VERT_FLAG_PARS )
			.replace( '#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += bdFlag( position, uv, bdFlagPhase() ).x;' );

	};
	m.customProgramCacheKey = () => 'bd|flagDepth';
	return m;

}
```

### 6.4 Sky

A gradient box that follows the camera, drawn last among opaque objects at depth 1 so covered pixels are rejected early. `uHorizon` must equal `scene.fog.color` or distant hills show a seam against the sky. The sun disc is 60x brighter than the sky so it blooms. The same object in a tiny scene feeds `PMREMGenerator` for `scene.environment`. The `Sky` addon (Preetham scattering, clouds in r188) is the alternative when a physical look matters more than control.

```js
// ---------------------------------------------------------------------------------------------
// 4. sky
// ---------------------------------------------------------------------------------------------

export function makeSky() {

	const material = new THREE.ShaderMaterial( {
		name: 'BdSky',
		uniforms: {
			uZenith: { value: new THREE.Color( 0.10, 0.22, 0.52 ) },
			uHorizon: { value: new THREE.Color( 0.95, 0.62, 0.36 ) },  // keep equal to scene.fog.color
			uGround: { value: new THREE.Color( 0.30, 0.20, 0.12 ) },
			uSunColor: { value: new THREE.Color( 1.0, 0.82, 0.60 ) },
			uSunDir: G.bdSunDirW
		},
		vertexShader: /* glsl */`
			varying vec3 vDir;
			void main() {
				vDir = position;
				vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); // rotate only: stays centred on the camera
				gl_Position = p.xyww;                                                      // depth = 1: drawn behind everything
			}`,
		fragmentShader: /* glsl */`
			uniform vec3 uZenith, uHorizon, uGround, uSunColor, uSunDir;
			varying vec3 vDir;
			void main() {
				vec3 d = normalize( vDir );
				float up = max( d.y, 0.0 );
				vec3 col = mix( uHorizon, uZenith, 1.0 - pow( 1.0 - up, 4.0 ) );
				col = mix( col, uGround, smoothstep( 0.0, - 0.12, d.y ) );
				float mu = max( dot( d, uSunDir ), 0.0 );
				col += uSunColor * ( 0.35 * pow( mu, 6.0 ) + 1.5 * pow( mu, 180.0 ) ); // dust halo
				col += uSunColor * 60.0 * smoothstep( 0.99975, 0.99990, mu );           // HDR disc, feeds bloom
				gl_FragColor = vec4( col, 1.0 );
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}`,
		side: THREE.BackSide,
		depthWrite: false
	} );
	const sky = new THREE.Mesh( new THREE.BoxGeometry( 2, 2, 2 ), material );
	sky.frustumCulled = false;
	sky.renderOrder = 1000; // last of the opaque list: early-z rejects every covered pixel
	return sky;

}
```

### 6.5 Water

`Reflector` renders the scene from a mirrored camera into a half-float target inside `onBeforeRender`, once per `render()` call. It keeps one mirrored camera per view camera in a `WeakMap`, turns shadow updates off for the mirror pass, and clips at the water plane with an oblique near plane `[SRC]`. So "per view" needs no extra code. What we add:

- Our own shader through `options.shader`. It must keep the uniforms `color`, `tDiffuse` and `textureMatrix`.
- **One water level for the whole map** and one mesh that holds all ponds. Then there is one mirror pass per view, not one per pond. `Reflector` mirrors about the mesh's local +Z plane through its origin, so build the ponds in the XY plane and rotate by -90 degrees about X.
- That mesh's bounding sphere covers every pond, so the pipeline tests the view frustum against the water box itself and hides the mesh when it misses. Pass one box per pond group if the ponds are far apart.
- To leave things out of the mirror image, put them on layer 1 and call `water.getReflectionCamera(viewCamera).layers.set(0)` once per view camera `[SRC, not run]`.
- Mirror target: 512x288, no MSAA. In the test the mirror pass added 66 draw calls for the two views that saw water `[T]`.

The surface is alpha blended (0.55 looking down, 1.0 at grazing angles) so sunken rocks and their caustics show through.

```js
// ---------------------------------------------------------------------------------------------
// 5. water: Reflector addon (planar reflection per view) + our own shader
// ---------------------------------------------------------------------------------------------

export const WaterShader = {
	name: 'BdWater',
	uniforms: {
		color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, // required by Reflector
		uNormalMap: { value: null },
		uShallow: { value: new THREE.Color( 0.10, 0.32, 0.30 ) },
		uDeep: { value: new THREE.Color( 0.01, 0.07, 0.09 ) },
		uSunColor: { value: new THREE.Color( 6, 5, 3.5 ) },
		uDistort: { value: 0.035 },
		...THREE.UniformsLib.fog
	},
	vertexShader: /* glsl */`
		uniform mat4 textureMatrix;
		varying vec4 vUv;
		varying vec3 vWorld;
		#include <fog_pars_vertex>
		void main() {
			vUv = textureMatrix * vec4( position, 1.0 );
			vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
			vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
			gl_Position = projectionMatrix * mvPosition;
			#include <fog_vertex>
		}`,
	fragmentShader: /* glsl */`
		uniform vec3 color;
		uniform sampler2D tDiffuse;
		uniform sampler2D uNormalMap;
		uniform vec3 uShallow, uDeep, uSunColor;
		uniform float uDistort;
		varying vec4 vUv;
		varying vec3 vWorld;
		#include <common>
		#include <fog_pars_fragment>
		${ GLSL_GLOBALS }
		void main() {
			vec2 p = vWorld.xz;
			vec2 n1 = texture2D( uNormalMap, p * 0.11 + bdTime * vec2( 0.021, 0.013 ) ).xy * 2.0 - 1.0;
			vec2 n2 = texture2D( uNormalMap, p * 0.27 - bdTime * vec2( 0.017, 0.029 ) ).xy * 2.0 - 1.0;
			vec3 N = normalize( vec3( n1.x + n2.x, 5.0, n1.y + n2.y ) );            // world space, +Y up
			vec3 V = normalize( cameraPosition - vWorld );
			float fresnel = 0.02 + 0.98 * pow( 1.0 - max( dot( N, V ), 0.0 ), 5.0 );
			vec4 uvp = vUv;
			uvp.xy += N.xz * uDistort * uvp.w;                                       // wobble the mirror image
			vec3 reflection = texture2DProj( tDiffuse, uvp ).rgb;
			vec3 body = mix( uShallow, uDeep, saturate( dot( N, V ) ) ) * color;
			vec3 col = mix( body, reflection, fresnel );
			vec3 H = normalize( V + bdSunDirW );
			col += uSunColor * pow( max( dot( N, H ), 0.0 ), 600.0 );               // HDR sun glint
			gl_FragColor = vec4( col, mix( 0.55, 1.0, fresnel ) );                  // shallow angles are opaque mirror
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
			#include <fog_fragment>
		}`
};

export function makeWater( geometry, normalMap, { size = 512, aspect = 16 / 9 } = {} ) {

	const water = new Reflector( geometry, {
		shader: WaterShader,
		textureWidth: size, textureHeight: Math.round( size / aspect ),
		multisample: 0, clipBias: 0.003, color: 0xffffff
	} );
	const u = water.material.uniforms;
	Object.assign( u, G );             // Reflector cloned the uniforms: re-share the globals by reference
	u.uNormalMap.value = normalMap;
	water.material.fog = true;
	water.material.transparent = true;
	water.material.depthWrite = false;
	water.rotation.x = - Math.PI / 2; // Reflector mirrors about local +Z
	return water;

}
```

### 6.6 Particles

One `InstancedBufferGeometry` quad. Each instance stores where and when it was born and how it looks; the vertex shader computes where it is now, so the CPU only writes spawns. Slots are reused in a ring. Output is premultiplied: alpha 0 makes a pixel additive (fire, sparks), alpha above 0 makes it a normal blend (dust), so all three kinds are **one draw call** per view.

Additive particles pile up. With about 100 live flame particles overlapping, a per-particle peak of `2.2 * heat^2` already reads as a white-hot core `[T, stills]`; at 14 it was a white blob.

```js
// ---------------------------------------------------------------------------------------------
// 6. particles: one instanced quad, stateless ballistic motion in the vertex shader, ring-buffer spawn
// ---------------------------------------------------------------------------------------------

export class Particles {

	constructor( max = 4096 ) {

		this.max = max;
		this.cursor = 0;
		const g = new THREE.InstancedBufferGeometry();
		g.setAttribute( 'position', new THREE.Float32BufferAttribute( [ - 1, - 1, 0, 1, - 1, 0, 1, 1, 0, - 1, 1, 0 ], 3 ) );
		g.setIndex( [ 0, 1, 2, 0, 2, 3 ] );
		const attr = ( n ) => new THREE.InstancedBufferAttribute( new Float32Array( max * n ), n ).setUsage( THREE.DynamicDrawUsage );
		this.aOrigin = attr( 4 );  // xyz spawn position, w birth time
		this.aVel = attr( 4 );     // xyz velocity m/s, w life s
		this.aLook = attr( 4 );    // x size0, y size1, z kind ( 0 dust, 1 fire, 2 spark ), w seed
		g.setAttribute( 'aOrigin', this.aOrigin );
		g.setAttribute( 'aVel', this.aVel );
		g.setAttribute( 'aLook', this.aLook );
		g.instanceCount = max;
		for ( let i = 0; i < max; i ++ ) this.aOrigin.setW( i, - 1e6 ); // born long ago = dead

		this.material = new THREE.ShaderMaterial( {
			name: 'BdParticles',
			uniforms: { ...THREE.UniformsUtils.clone( THREE.UniformsLib.fog ), ...G, uDustColor: { value: new THREE.Color( 0.55, 0.38, 0.22 ) } },
			vertexShader: /* glsl */`
				attribute vec4 aOrigin, aVel, aLook;
				uniform float bdTime;
				varying vec2 vQuad;
				varying vec4 vInfo; // x age 0..1, y kind, z seed, w fog
				#include <fog_pars_vertex>
				void main() {
					float age = ( bdTime - aOrigin.w ) / aVel.w;
					float kind = aLook.z;
					vQuad = position.xy;
					vInfo = vec4( age, kind, aLook.w, 0.0 );
					if ( age < 0.0 || age > 1.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; } // dead: outside the clip volume
					float t = age * aVel.w;
					float gravity = kind > 1.5 ? - 9.8 : ( kind > 0.5 ? 2.5 : - 0.3 );                  // sparks fall, fire rises, dust settles
					float drag = kind > 1.5 ? 0.6 : 1.8;
					float td = ( 1.0 - exp( - drag * t ) ) / drag;                                       // integral of exp( -drag t )
					vec3 world = aOrigin.xyz + aVel.xyz * td + vec3( 0.0, 0.5 * gravity * t * t, 0.0 );
					vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
					float size = mix( aLook.x, aLook.y, age );
					vec2 corner = position.xy * size;
					if ( kind > 1.5 ) {
						// sparks: stretch the quad along the screen-space velocity
						vec3 v = aVel.xyz * exp( - drag * t ) + vec3( 0.0, gravity * t, 0.0 );
						vec2 dir = normalize( ( viewMatrix * vec4( v, 0.0 ) ).xy + 1e-5 );
						corner = dir * position.x * size * ( 1.0 + length( v ) * 0.06 ) + vec2( - dir.y, dir.x ) * position.y * size * 0.25;
					} else {
						float a = aLook.w * 6.2831853 + age * ( aLook.w - 0.5 ) * 3.0;                   // slow spin
						corner = mat2( cos( a ), sin( a ), - sin( a ), cos( a ) ) * corner;
					}
					mvPosition.xy += corner;
					gl_Position = projectionMatrix * mvPosition;
					#include <fog_vertex>
				}`,
			fragmentShader: /* glsl */`
				uniform vec3 uDustColor;
				varying vec2 vQuad;
				varying vec4 vInfo;
				#include <common>
				#include <fog_pars_fragment>
				${ GLSL_GLOBALS }
				void main() {
					float r = length( vQuad );
					if ( r > 1.0 ) discard;
					float age = vInfo.x, kind = vInfo.y;
					float soft = 1.0 - smoothstep( 0.0, 1.0, r );
					vec3 rgb; float alpha;
					if ( kind < 0.5 ) {                                             // dust: alpha blended, unlit sun-tinted puff
						float n = texture2D( bdNoise, vQuad * 0.21 + vInfo.z ).r;
						alpha = soft * smoothstep( 0.0, 0.12, age ) * ( 1.0 - age ) * 0.45 * ( 0.5 + n );
						rgb = uDustColor * alpha;
					} else if ( kind < 1.5 ) {                                      // fire: additive HDR, white core -> orange -> red
						float n = texture2D( bdNoise, vQuad * 0.35 + vec2( vInfo.z, vInfo.z - bdTime * 0.9 ) ).r;
						float heat = soft * ( 0.6 + 0.8 * n ) * ( 1.0 - age );
						rgb = mix( vec3( 1.0, 0.12, 0.01 ), vec3( 1.0, 0.75, 0.25 ), saturate( heat * 1.6 ) ) * heat * heat * 2.2;
						alpha = 0.0;
					} else {                                                        // sparks
						rgb = vec3( 1.0, 0.55, 0.15 ) * ( 1.0 - age ) * 12.0 * soft;
						alpha = 0.0;
					}
					// premultiplied output: alpha 0 = additive, alpha > 0 = normal blend, one draw call for all kinds
					#ifdef USE_FOG
						vec3 fogDir;
						float f = bdFogFactor( vFogWorld, fogDir );
						rgb = kind < 0.5 ? mix( rgb, bdFogColor( fogDir ) * alpha, f ) : rgb * ( 1.0 - f ); // additive kinds fade to nothing
					#endif
					gl_FragColor = vec4( rgb, alpha );
					#include <tonemapping_fragment>
					#include <colorspace_fragment>
				}`,
			fog: true,
			transparent: true,
			depthWrite: false,
			blending: THREE.CustomBlending,
			blendEquation: THREE.AddEquation,
			blendSrc: THREE.OneFactor,
			blendDst: THREE.OneMinusSrcAlphaFactor,
			blendSrcAlpha: THREE.ZeroFactor,   // leave destination alpha alone
			blendDstAlpha: THREE.OneFactor
		} );
		this.mesh = new THREE.Mesh( g, this.material );
		this.mesh.frustumCulled = false; // instances are placed in the shader
		this.mesh.renderOrder = 10;

	}

	// kind: 0 dust, 1 fire, 2 spark
	spawn( time, x, y, z, vx, vy, vz, life, size0, size1, kind ) {

		const i = this.cursor;
		this.cursor = ( i + 1 ) % this.max;
		this.aOrigin.setXYZW( i, x, y, z, time );
		this.aVel.setXYZW( i, vx, vy, vz, life );
		this.aLook.setXYZW( i, size0, size1, kind, Math.random() );
		this._dirty = true;

	}

	// call once per frame after spawning
	flush() {

		if ( ! this._dirty ) return;
		this._dirty = false;
		this.aOrigin.needsUpdate = this.aVel.needsUpdate = this.aLook.needsUpdate = true; // 3 x 64 KB at max = 4096

	}

}
```

### 6.7 Heat haze (optional)

Built into the composite: a horizontal UV wobble inside a band around each view's horizon line, switched by `haze` (0 or 1). It needs no depth and costs nothing extra. It also wobbles near objects that cross the band, which is visible on flag poles `[T, stills]`. Leave it off unless it survives a look in motion.

---

## 7. Shadows

**Layer 1, the shadow-height map.** The sun does not move during a race and the ground is a height field. For each map texel, march towards the sun and keep `max(height(p_i) - i * risePerStep)`: the height below which that spot is in the terrain's shadow. At run time any fragment compares its own world height with one bilinear fetch. This gives soft terrain shadows on the ground, cars, rocks and flags at any distance, in every view, with no shadow pass. 512x512 with 96 steps took 244 ms in plain JS `[T]`. For the 1200 m map that is 2.3 m per texel, fine for dunes and mesas. The penumbra is a fixed 1.4 m band of height `[D]`.

**Layer 2, the fitted map.** One `DirectionalLight`, one shadow map, redrawn before every view because `shadowMap.autoUpdate` stays `true`. `fitSunShadow()` centres an orthographic box on a point ahead of the car and moves it in whole texels so edges do not crawl.

| Mode | Map | Half size | Texel | Covers |
|---|---|---|---|---|
| 3 or 4 views | 2048 (1024 on Medium) | 60 m | 5.9 cm (11.7 cm) | 24 m behind to 96 m ahead with the focus 36 m ahead |
| 1 or 2 views | 2048 (4096 on High) | 90 m | 8.8 cm (4.4 cm) | 36 m behind to 144 m ahead with the focus 54 m ahead |

`bias` -0.0004, `normalBias` 0.04, `radius` 2 `[D]`. Only cars and props cast into it. The terrain does not: layer 1 covers it, and that keeps the shadow pass at a few dozen draw calls.

Why not one shared map: on a 1200 m map cars are often 1 km apart. 1200 m over 4096 texels is 29 cm per texel, five times coarser than a 120 m box at 2048, and the pass would have to draw every caster on the map.

`installShadowEdgeFade()` fades the fitted shadow out over the last 8% of the box, because stock three.js stops shadows with a hard line where the map ends. It compiled and rendered; I did not inspect the fade on its own `[T, partly]`.

`SunLight` (two cascades fitted to the camera) is a drop-in alternative for 1-player mode: it rendered correctly with these patches `[T]`. It draws two cascades per view, so it doubles shadow passes in split screen, and `farShadow` is only wired to `DirectionalLight`.

```js
// ---------------------------------------------------------------------------------------------
// 7. sun shadow: one map, refitted (and texel snapped) to each view before that view renders
// ---------------------------------------------------------------------------------------------

const _basis = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _c = new THREE.Vector3(), _zero = new THREE.Vector3(), _up = new THREE.Vector3( 0, 1, 0 ), _to = new THREE.Vector3();

// sunDirW: unit vector surface -> sun. focus: world point the box is centred on. half: half size of the box in metres.
export function fitSunShadow( sun, sunDirW, focus, half, depth = 400 ) {

	const cam = sun.shadow.camera;
	_to.copy( sunDirW ).negate();
	_basis.lookAt( _zero, _to, _up );          // same orientation Object3D.lookAt gives the shadow camera
	_inv.copy( _basis ).transpose();
	const texel = 2 * half / sun.shadow.mapSize.x;
	_c.copy( focus ).applyMatrix4( _inv );
	_c.x = Math.round( _c.x / texel ) * texel; // move in whole shadow texels only: no crawling edges
	_c.y = Math.round( _c.y / texel ) * texel;
	_c.applyMatrix4( _basis );
	sun.target.position.copy( _c );
	sun.position.copy( _c ).addScaledVector( sunDirW, depth * 0.5 );
	if ( cam.right !== half || cam.far !== depth ) {

		cam.left = - half; cam.right = half; cam.top = half; cam.bottom = - half;
		cam.near = 1; cam.far = depth;
		cam.updateProjectionMatrix();

	}

}

// Shadow-height map: for every map texel, the height below which the terrain blocks the sun. Static sun only.
// heightAt( x, z ) -> terrain height in metres. Assign the result to G.bdShadowH and fill G.bdMap.
export function bakeShadowHeight( heightAt, { minX, minZ, size, res = 512, steps = 96, sunDirW } ) {

	const cell = size / res, H = new Float32Array( res * res );
	for ( let j = 0; j < res; j ++ ) for ( let i = 0; i < res; i ++ ) H[ j * res + i ] = heightAt( minX + ( i + 0.5 ) * cell, minZ + ( j + 0.5 ) * cell );
	const horiz = Math.hypot( sunDirW.x, sunDirW.z );
	const dx = sunDirW.x / horiz, dz = sunDirW.z / horiz; // one texel towards the sun
	const rise = sunDirW.y / horiz * cell;                // height a sun ray gains over one texel
	const sample = ( x, z ) => {

		x = Math.min( Math.max( x, 0 ), res - 1.001 ); z = Math.min( Math.max( z, 0 ), res - 1.001 );
		const i = x | 0, j = z | 0, a = x - i, b = z - j, k = j * res + i;
		return ( H[ k ] * ( 1 - a ) + H[ k + 1 ] * a ) * ( 1 - b ) + ( H[ k + res ] * ( 1 - a ) + H[ k + res + 1 ] * a ) * b;

	};
	const out = new Uint16Array( res * res );
	for ( let j = 0; j < res; j ++ ) for ( let i = 0; i < res; i ++ ) {

		let top = - 1e4;
		for ( let s = 1; s <= steps; s ++ ) { const h = sample( i + dx * s, j + dz * s ) - rise * s; if ( h > top ) top = h; }
		out[ j * res + i ] = THREE.DataUtils.toHalfFloat( top );

	}

	const tex = new THREE.DataTexture( out, res, res, THREE.RedFormat, THREE.HalfFloatType );
	tex.minFilter = tex.magFilter = THREE.LinearFilter;
	tex.needsUpdate = true;
	return tex;

}

// (this function sits in section 2 of the file, after the fog chunks)
// Soft edge for the fitted sun shadow box: stock three.js cuts shadows off with a hard line where the map ends.
// Patches the first (2D PCF) getShadow() only. Call once before the first material is compiled.
export function installShadowEdgeFade( width = 0.08 ) {

	const before = THREE.ShaderChunk.shadowmap_pars_fragment;
	const after = before.replace( 'return mix( 1.0, shadow, shadowIntensity );',
		`vec2 bdEdge = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
			shadow = mix( 1.0, shadow, smoothstep( 0.0, ${ width.toFixed( 3 ) }, min( bdEdge.x, bdEdge.y ) ) );
			return mix( 1.0, shadow, shadowIntensity );` );
	if ( after === before ) console.warn( 'installShadowEdgeFade: chunk text changed, patch not applied' );
	THREE.ShaderChunk.shadowmap_pars_fragment = after;

}
```

---

## 8. Ambient occlusion: why baked and analytic

- r188 has no WebGL AO pass [S1]. Keeping an old copy of `GTAOPass` would also assume one camera for the whole frame.
- I wrote a small depth-only obscurance pass (8 taps, half resolution) to see what it buys. It cost about 0.05 ms at 1080p and 0.19 ms at 1440p `[T]`, so cost is not the problem. The picture was: normals rebuilt from depth are per triangle, which drew the terrain grid as dark lines; and because it runs after everything, it darkened water, dust and fog. Fixing that needs a split opaque/transparent render and a normal buffer. Not worth it for a racer seen at speed.
- What ships instead: `ao` per terrain vertex (the test used "how far below the local average height"), `aoMap` in the rock texture where cracks are, the `aSurf.w` AO the cars already bake (`cars.md`), and `carAo` for contact darkening under and beside cars.

---

## 9. Cost

Stress scene `[T]`: 700 m terrain with 80,000 triangles, 320 instanced boulders of 1,200 triangles, 8 box cars, 64 spikes, 24 flags, an 80 m pond with mirror pass, 4,096 particles, a 2048 shadow map per view. Four views came to **263 draw calls and 5.44 million triangles per frame**, counting 4 shadow passes and 2 mirror passes.

"Burst" = 40 frames rendered back to back, then one 1-pixel read-back to wait for the GPU, divided by 40. It is CPU and GPU together with no vsync. Ranges are over three runs; the slow end is from runs made while other jobs kept the CPU at 41% to 100%. The first run predates the shadow-height fetch and the fog rewrite; the other two used the code printed here.

| Configuration | Internal target | Burst ms per frame |
|---|---|---|
| 1920x1080, 4 views, MSAA 4x, bloom, mirror | 1920x1088 | 2.6 to 3.5 |
| same, no MSAA | 1920x1088 | 1.9 to 3.2 |
| same, no mirror pass | 1920x1088 | 1.8 to 2.5 |
| 1920x1080, 1 view, MSAA 4x | 1920x1088 | 1.8 to 2.5 |
| **2560x1600 (this panel), 4 views, MSAA 4x, everything on** | 2560x1600 | **3.5 to 4.8** |
| 2560x1600, 4 views, no MSAA | 2560x1600 | 2.7 to 3.2 |
| 2560x1600, 1 view, MSAA 4x | 2560x1600 | 3.2 to 3.4 |
| 2560x1600, 2 views side by side, MSAA 4x | 2560x1600 | 4.1 to 4.2 |
| 2560x1600 panel, scale 0.7, R11G11B10, no MSAA | 1792x1152 | 2.1 to 2.2 |
| 2560x1600 panel, scale 0.5, no MSAA, no mirror, 1024 shadows | 1280x832 | 1.2 to 1.5 |
| 3840x2160, 4 views, MSAA 4x | 3840x2176 | 5.9 to 6.0 |

Reading: on the RTX 4060 the whole pipeline at native panel resolution uses under a third of a 16.7 ms frame. **The GPU is not the limit on this laptop.**

**Draw calls are.** Adding unique shadow-casting meshes (one geometry, one material, the cheapest possible case) `[T]`:

| Draw calls per frame (4 views) | `render()` JS time, quiet run | Busy runs |
|---|---|---|
| 263 | 1.2 ms | 2.1 to 5.1 ms |
| 2,011 | | 8.8 to 11.2 ms |
| 3,647 | | 14 to 17 ms |
| about 6,800 | 11.0 ms | 27 to 32 ms |

That is about 1.5 microseconds per call on a quiet machine and about 4.3 when the CPU is shared. Real scenes switch materials, which costs more. **Budget: 1,000 draw calls per frame as the target, 1,500 as the ceiling**, over all views and passes. That is roughly 110 for a main pass, 40 for a shadow pass and 40 for a mirror pass, times four.

How to stay inside it: `InstancedMesh` per prop type per map chunk (an `InstancedMesh` is culled as one sphere, so chunk it); `BatchedMesh` for static one-off props (one material, per-instance culling, `[SRC]`); merge each car body into one mesh and instance wheels across the grid (`cars.md` measured 45 calls per view and 29 per shadow pass for 8 cars); keep small props off the shadow and mirror layers.

Timer queries: `EXT_disjoint_timer_query_webgl2` is available in Chrome 159 here `[T]`. For the small post passes it gave stable numbers. For the scene stage it reported 4 to 5 ms in almost every configuration, including ones whose whole frame took 1.3 ms in the burst test, so it includes pipeline waiting. Do not read it as pure GPU cost.

Memory at 2560x1600 with MSAA 4x, computed: multisampled colour 131 MB, multisampled depth 66 MB, resolve texture 33 MB, bloom chain about 11 MB, shadow map 16 MB, baked textures about 10 MB. About 270 MB. Without MSAA and with `R11F_G11F_B10F` the scene target is 16 MB plus depth.

**Integrated GPUs** `[U]`. None was available: this laptop exposes only the NVIDIA adapter. Notebookcheck's Time Spy graphics averages are roughly 10,180 for the RTX 4060 Laptop, 2,985 for a Radeon 780M and 1,676 for Iris Xe 96EU [S8], so 3.4x and 6.1x slower. If fill cost scales that way, the Low line above (1.2 to 1.5 ms) becomes roughly 8 ms on Iris Xe and 5 ms on a 780M. The stress scene's 5.4 million triangles would hurt there; aim for under 1.5 million per frame on Low with terrain chunks and LOD.

---

## 10. Presets, dynamic resolution, pacing

| | Low | Medium | High |
|---|---|---|---|
| Meant for | Intel UHD / Iris Xe | Radeon 780M, Arc, old GTX | RTX 4060 |
| Starting scale | 0.6 | 0.85 | 1.0 |
| Scale floor | 0.5 | 0.6 | 0.7 |
| HDR target | `R11F_G11F_B10F` | `R11F_G11F_B10F` | RGBA16F |
| MSAA | off | off | 4x |
| Fitted shadow map | 1024, half 45 m | 1024 (3-4 views), 2048 (1-2) | 2048 (3-4 views), 4096 (1-2) |
| Shadow-height map | on | on | on |
| Mirror target | 256x144, sky and terrain only | 512x288, plus rocks | 512x288 (1024x576 for 1 view), plus cars |
| Bloom | on | on | on |
| Particles | 1,024 | 2,048 | 4,096 |
| Texture anisotropy | 2 | 4 | 8 |
| Heat haze | off | off | optional |

`R11F_G11F_B10F` (`type: UnsignedInt101111Type, format: RGBFormat`) rendered the same picture as RGBA16F at half the memory `[T]`. It has no alpha, which nothing here needs.

Pick the starting preset from `WEBGL_debug_renderer_info`: "NVIDIA", "RTX", "GTX", "Radeon RX" or "Arc" start on High or Medium, "Intel" or "Radeon(TM) Graphics" on Low, and "SwiftShader" or "Basic Render" means software rendering: show a warning. Then let `DynRes` settle it.

**Which GPU.** Chrome uses one adapter for everything and on hybrid laptops that is usually the integrated one; for WebGPU the docs say `powerPreference` has no effect there, and the fix is `chrome://flags/#force-high-performance-gpu` or the Windows per-app graphics setting [S5]. Whether the WebGL hint behaves the same on Windows I could not confirm `[U]`. On this laptop Chrome picked the RTX 4060 with and without the flag `[T]`, but only one adapter was active. Log the renderer string at start-up, and if a player on a gaming laptop sees "Intel", tell them: Windows Settings, System, Display, Graphics, add the browser, High performance.

**Pacing.** `requestAnimationFrame` fires at the display rate, 240 times a second on this panel. Measure the median tick interval over the first 60 ticks, then render every Nth tick with `N = max(1, round(refreshHz / 60))`: 240 Hz gives 60 fps, 144 Hz gives 72, 165 Hz gives 55, 120 Hz gives 60. Run the fixed-step physics on every tick's elapsed time regardless. `targetMs` for `DynRes` is `N * tickInterval`.

**Dynamic resolution.** `DynRes` counts frames in blocks of 30. A frame is late if it took more than 1.25 target intervals. 6 or more late frames in a block: one step down. No late frames for 10 blocks (5 s): try one step up. If that step fails within 3 s, wait twice as long before the next try, up to 60 s. Changing scale reallocates the HDR target and bloom chain, which is why it moves in steps. A simulation of the class `[T, Node]`: a GPU that needs 22 ms at full scale settled at 0.7 in 4 s and probed upward at 10, 22, 45 and 87 s; a light scene with one 50 ms hitch per second never changed scale. If a GPU time is supplied the controller steps up without probing, but see the timer-query caveat in section 9.

```js
// ---------------------------------------------------------------------------------------------
// 10. dynamic resolution controller
// ---------------------------------------------------------------------------------------------

export class DynRes {

	constructor( steps = [ 1.0, 0.85, 0.7, 0.6, 0.5 ] ) {

		this.steps = steps;
		this.index = 0;
		this.n = 0; this.late = 0; this.gpu = 0; // running 30-frame block
		this.hold = 4;                            // blocks to wait after a change (and at start-up: shaders compile)
		this.calm = 0;                            // consecutive blocks with no late frame
		this.probe = 10;                          // calm blocks needed before trying a higher scale (10 blocks = 5 s)
		this.sinceUp = 1e9;                       // blocks since the last step up
		this.trial = false;                       // true while a step up is still on probation

	}

	get scale() { return this.steps[ this.index ]; }

	// Call once per rendered frame.
	// frameMs: time since the previous rendered frame. targetMs: the interval we want (16.7 for 60 fps).
	// gpuMs: GPU time of a recent frame from EXT_disjoint_timer_query_webgl2, or null when there is none.
	// Returns true when the scale changed: call pipeline.configure() again with the new scale.
	update( frameMs, targetMs = 16.7, gpuMs = null ) {

		this.n ++;
		if ( frameMs > targetMs * 1.25 ) this.late ++; // this frame missed its slot
		if ( gpuMs !== null ) this.gpu += gpuMs;
		if ( this.n < 30 ) return false;

		const late = this.late, gpu = gpuMs !== null ? this.gpu / this.n : null;
		this.n = this.late = this.gpu = 0;
		this.sinceUp ++;
		if ( this.hold > 0 ) { this.hold --; return false; }

		const tooSlow = late >= 6 || ( gpu !== null && gpu > targetMs * 0.8 );
		if ( tooSlow && this.index < this.steps.length - 1 ) {

			if ( this.sinceUp < 6 ) this.probe = Math.min( this.probe * 2, 120 ); // the last step up failed: wait longer next time
			this.index ++; this.calm = 0; this.hold = 2; this.trial = false;
			return true;

		}

		const roomy = late === 0 && ( gpu === null || gpu < targetMs * 0.45 );
		this.calm = roomy ? this.calm + 1 : 0;
		// With a GPU time we can see the headroom. Without one vsync hides it, so the only way to find out is to try.
		const wait = gpu !== null ? 4 : this.probe;
		if ( this.calm >= wait && this.index > 0 ) {

			this.index --; this.calm = 0; this.hold = 2; this.sinceUp = 0; this.trial = true;
			return true;

		}

		if ( this.trial && this.sinceUp >= 20 ) { this.probe = 10; this.trial = false; } // it held for 10 s: forget the back-off
		return false;

	}

}
```

---

## 11. Pitfalls, short list

1. Viewport, scissor and scissor test belong on the render target (section 4, rule 1).
2. Never mix "tone map in the composite" with drawing some things straight to the canvas. Blending then happens on tone-mapped sRGB values; premultiplied dust came out white `[T]`.
3. `sun.target` in the scene. `sun.shadow.camera.updateProjectionMatrix()` after changing its bounds.
4. `PCFSoftShadowMap` is gone; `shadow.radius` is the softness now, in texels.
5. A material patched with `onBeforeCompile` needs `customProgramCacheKey`, or two differently patched materials can share one program. `patch()` sets it.
6. The shadow pass ignores vertex changes made in `onBeforeCompile`. Give such meshes a `customDepthMaterial`.
7. `ShaderMaterial` with `fog: true` must carry the fog uniforms (`THREE.UniformsUtils.clone(THREE.UniformsLib.fog)`) and include the four fog chunks; its vertex shader needs a variable named `mvPosition`.
8. `InstancedMesh`: call `computeBoundingSphere()` after writing matrices, or set `frustumCulled = false`. Particles placed in the shader always need `frustumCulled = false`.
9. Chrome metal is black without `scene.environment`.
10. `HemisphereLight` now adds specular (r188). With an environment map keep it low; the test used 0.35.
11. Float colour constructors are linear, hex is sRGB (section 3).
12. Clearing an MSAA target does not change its texture (section 4, rule 3).
13. Every `render()` into an MSAA target ends with a resolve blit. Do not draw overlays into the HDR target with extra `render()` calls; use the DOM.
14. One NaN pixel fed to bloom turns the view black. The first bloom pass removes NaNs; keep that line.
15. `UnsignedInt101111Type` targets have no alpha. A custom blend that reads destination alpha will not work there.
16. `renderer.shadowMap.type` and the fog chunks must be final before the first compile.
17. `farShadow` with `G.bdShadowH` still `null` samples an empty texture and reads height 0: everything below y = 0 goes dark. Bake the map first.
18. `sss` and `caustics` assume the sun is the last `DirectionalLight` in the scene. A second directional light added later would take its place in `directLight`.

---

## 12. Where this changes the other research files

- `split-screen-ux-audio.md` section 2 shows `renderer.setViewport` / `setScissor` per view. That is right only when drawing straight to the canvas. With the HDR target use `SplitPipeline` (rule 1).
- The same file and `cars.md` section 7 say to draw the shadow map once per frame with `shadowMap.autoUpdate = false`. Keep `autoUpdate` at `true` and refit per view (section 7). When every human car fits in one 120 m box a shared pass would save three small passes; at the measured costs it is not worth a second code path `[D]`.
- `cars.md` `carMaterial()` keeps working: call `BD.patch(carMaterial(...), { farShadow: true })` afterwards. Chaining onto an existing `onBeforeCompile` and cache key was tested with a stand-in patch `[T]`; the real car shader was not run here `[U]`. The height fog reaches it with no change.
- Gutters and HUD stay in the DOM as that file says; the composite draws no borders.
- FOV per layout from that file is unchanged; only `aspect` must come from the on-screen cell.

---

## 13. Not verified

- No integrated GPU, no Firefox, no Safari, no Edge run by me; no phone. Low and Medium are estimates.
- Headless Chrome only: real vsync, frame pacing and the 240 Hz logic were not observed. `DynRes` was simulated in Node, not driven by a real display.
- Nobody has watched it move. Shimmer, shadow crawl, haze and bloom strength need a human pass. All colour and strength values are starting points.
- Draw-call cost was measured with identical boxes; mixed materials cost more.
- Numbers moved by up to 3x between runs because other jobs were using the CPU. The ranges show it.
- `installShadowEdgeFade()` patches the first `getShadow()` in a core chunk by string match; it warns if the text ever changes. The fade itself was not isolated in a screenshot.
- `renderer.compileAsync()` with the HDR target bound, reflection-camera layers, and `BatchedMesh` were read in source, not run.
- Reversed depth (`reversedDepthBuffer: true`, `EXT_clip_control` is present here) was not tried. The sky's "depth = 1" trick would need changing. Near 0.3 m / far 1500 m with 24-bit depth showed no z-fighting in the stills.
- The WebGPU split-screen route was not built.
- Caustics were faint in the stills at gain 2.0; the RGB split from [S9] is not implemented.

---

## 14. Sources and licences

Code: everything in `bd.js` was written for this project. It calls three.js r188 (MIT) and its `Reflector` addon (MIT), and string-patches three.js shader chunks at run time. No third-party shader code is copied; the value-noise and Worley functions are standard constructions.

- [S1] three.js Migration Guide, entries r175 to r188. https://github.com/mrdoob/three.js/wiki/Migration-Guide
- [S2] three.js manual, "WebGPURenderer" (read through Context7 from `manual/pages/webgpurenderer.html`; the threejs.org URL returned 404 to my fetcher). https://github.com/mrdoob/three.js/blob/dev/manual/pages/webgpurenderer.html
- [S3] three.js forum, 2026-05-29, "WebGPURenderer ~2x slower CPU ... than WebGLRenderer on many-mesh scenes (r183, same on both backends)". https://discourse.threejs.org/t/webgpurenderer-2x-slower-cpu-and-5-10x-slower-first-frame-than-webglrenderer-on-many-mesh-scenes-r183-same-on-both-backends/91904
- [S4] three.js issue #30560, "WebGPURenderer: Current UBO system has severe performance issues with many render items". https://github.com/mrdoob/three.js/issues/30560
- [S5] Chrome for Developers, "WebGPU: Troubleshooting tips and fixes". https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips
- [S6] Inigo Quilez, "Fog" (height fog integral, sun tint). https://iquilezles.org/articles/fog/
- [S7] Inigo Quilez, "Sphere ambient occlusion". The formula is an image there and could not be read by my fetcher; the code here uses the textbook form factor. https://iquilezles.org/articles/sphereao/
- [S8] Notebookcheck GPU comparison pages (Time Spy graphics averages; the pages differ slightly). https://www.notebookcheck.net/Radeon-780M-vs-NVIDIA-GeForce-RTX-4060-Laptop-GPU_11564_11455.247598.0.html
- [S9] Alan Zucconi, "Believable Caustics Reflections" (two samples combined with `min`, RGB split). https://www.alanzucconi.com/2019/09/13/believable-caustics-reflections/
- [S10] Barre-Brisebois and Bouchard, GDC 2011, "Approximating Translucency for a Fast, Cheap and Convincing Subsurface Scattering Look". Idea only; the slides' code was not readable today. https://ea.com/frostbite/news/approximating-translucency-for-a-fast-cheap-and-convincing-subsurface-scattering-look
- [S11] three.js example `webgl_postprocessing_effects` (`outputBufferType` + `setEffects`), via Context7. https://github.com/mrdoob/three.js/blob/dev/examples/webgl_postprocessing_effects.html
- [S12] Seen in search results only: a three.js forum thread on composer continuity across viewports, and pmndrs/postprocessing discussion #513 saying that library has no viewport/scissor support. https://discourse.threejs.org/t/problem-of-continuity-in-the-rendering-in-multiple-views-viewport-scissor-with-the-composer/70176
- Source files read in `node_modules/three` (r188): `src/renderers/WebGLRenderer.js`, `src/renderers/webgl/WebGLOutput.js`, `WebGLShadowMap.js`, `WebGLTextures.js`, `WebGLProgram.js`, `WebGLPrograms.js`, `WebGLLights.js`, `src/renderers/shaders/ShaderChunk/*` (fog, shadowmap, lights, tonemapping), `src/core/RenderTarget.js`, `src/nodes/display/PassNode.js`, `examples/jsm/postprocessing/{EffectComposer,UnrealBloomPass,OutputPass}.js`, `examples/jsm/objects/{Reflector,Sky}.js`, `examples/jsm/lights/{SunLight,SunLightShadow}.js`.
