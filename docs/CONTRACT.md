# BONE DRY: build contract

One page of truth for everyone building in parallel. If your research file disagrees with this page, **this page wins**.
Research lives in `docs/research/*.md` (read the one for your part; it has tested code you should port).

## The game in five lines

A 1-4 player wasteland kart racer. Three laps of one big desert loop (2.9 km, 8 zones, about 65-70 s a lap), 8 cars on the grid.
Boost makes you fast and drains the tank faster and faster while you hold it. Four gas stations sit beside the road. Stopping costs time.
So a driver who boosts everywhere stops more often, and a driver who boosts in the right places wins.
Split screen on the laptop. Players use the keyboard, a gamepad, or a phone that scanned the QR code.
Original names and shapes only: no Mad Max or Mario Kart names, characters, logos or copied vehicles.

## House rules

- Plain JavaScript ES modules. No build step, no framework, no TypeScript. JSDoc on exported functions only.
- `three` 0.188 with **WebGLRenderer** (not WebGPU). Import as `three` and `three/addons/...` (import map below). r188 facts: `PCFSoftShadowMap` is gone (use `PCFShadowMap` or `VSMShadowMap`), there is no `SSAOPass`/`GTAOPass` for WebGL in addons.
- Files under `public/js/sim/` are pure: no `three`, no DOM, no `Math.random` (use the seeded rng), no `Date`. They must run in Node.
- Only write files you own (your task lists them). Need a change elsewhere? Say so in your final report. Never edit `docs/CONTRACT.md`, `config.js`, `sim/cars.js`, `sim/surfaces.js`, `render/shared.js`.
- Do not run `git` commands that change anything. The lead commits.
- Do not install packages unless your task says so. Everything must work offline: no CDN, no web fonts from the internet.
- No placeholder, no TODO, no dead code. Comments explain why, briefly.
- Look at what you make. `node tools/shot.mjs dev/yourpage.html --out shots/yourpage.png --wait 1500 --eval "window.__something"` renders on the real RTX 4060 and prints console errors. Then open the PNG with the Read tool and judge it like an art director. Pass the path without a leading slash. Set `window.__ready = false` at the top of a dev page and `true` once it has drawn.
- Keep each check under about a minute. Other agents share this machine, so close what you open.

Import map (copy into every page):

```html
<script type="importmap">{"imports":{"three":"/vendor/three/build/three.module.js","three/addons/":"/vendor/three/examples/jsm/"}}</script>
```

URLs: `/` is `public/`, `/vendor/three/*` is `node_modules/three/*`, `/vendor/qrcode.mjs` is the QR library. `tools/static.mjs` serves these for dev; the real server serves the same URLs.

## Frame and units

Metres, seconds, m/s, litres, radians. `+x` east, `+z` south, `+y` up. Origin at the map centre.
Yaw 0 faces `+z`. Forward is `(sin yaw, 0, cos yaw)`. **Right is `(-cos yaw, 0, sin yaw)`** (so a car's local `+x` is its left).
Positive steer turns right and *lowers* yaw. The sim runs at 120 Hz (`DT` in `config.js`); rendering interpolates.
A car's `(x, y, z)` is the ground point under its centre. Its up vector is `(nx, ny, nz)`.

## Decisions that settle conflicts between research files

| Topic | Value |
|---|---|
| Gravity | 28 m/s2 (physics.md). Ignore the 20 m/s2 in track-and-fuel.md |
| Car numbers | `sim/cars.js`, in litres |
| Boost burn | `boostBurn * min(2.5, 1 + 0.35 * hold)` L/s on top of cruise; `hold` recovers at 2x when released. No overheat lockout |
| Cruise burn | `burn * (0.2 + 0.8 * throttle * min(1, speed / top + 0.25))`; slipstream takes 35 % off |
| Pump | 20 L/s after a 0.5 s latch |
| Pumping rule | Inside a station's lane, speed under 3 m/s and (no throttle or brake held). Throttle leaves at once. Phones have automatic gas, so they hold BRAKE to stay |
| Pit lane | Limited to 20 m/s. Always on the driver's **left** |
| Empty tank | Limp at 45 % of top speed, no boost. After 8 s of limping a one-off +6 L "tow" splash per lap |
| Drift | Mini-turbo costs no fuel. Tiers at 0.9 and 1.9 |
| Items | Jerrycan pickup (instant fuel), oil slick, siphon harpoon, ether flask (fuel-free boost). One item slot |
| Catch-up | Humans get no hidden help. AI pace moves at most 4 % |
| Player colours | `config.js` |
| Server port | 8377 |
| Security | Local game: join code in the QR, input checks and path safety are enough. Keep it simple |

## Input (one per human, every tick)

```js
{ throttle: 0..1, brake: 0..1, steer: -1..1 /* + = right */, boost: bool, drift: bool,
  item: int /* press counter; the sim fires when it changes */, look: bool /* look back */, reset: bool, pitch: -1..1 /* air, + = nose up */ }
```

Phones have one BRAKE/DRIFT button. Its mapper sends `drift` when |steer| > 0.3 and otherwise `brake`.

## Race state (made by `sim/race.js`; read by cameras, HUD, audio, particles, phones)

```js
race.time       // seconds from GO, negative during the countdown
race.phase      // 'countdown' | 'racing' | 'over'
race.laps       // number of laps
race.track      // see sim/track.js
race.cars[i]    // CarState
race.order      // car indices, leader first
race.hazards    // [{ id, zone, type, x, y, z, yaw, r, on: 0..1, warn: 0..1, ... }]  moving things, positions already updated
race.pickups    // [{ id, kind: 'jerrycan' | 'crate', x, y, z, live: bool }]
race.slicks     // [{ id, x, y, z, r, age, life }]
race.harpoons   // [{ id, from: carIndex, to: carIndex | -1, t: 0..1, x, y, z }]
race.drainEvents() // array of events since the last call
```

CarState:

```js
{ i, id /* 'kingsnake' */, human /* 0..3 or -1 */, name, color, persona /* AI only */,
  x, y, z, yaw, nx, ny, nz, vx, vy, vz,
  v /* forward speed */, speed /* total */, top /* this car's top speed */,
  steer, throttle, braking, boosting, boostKind /* 'fuel'|'mini'|'ether'|'pad'|null */, hold /* boost hold s */,
  drift /* -1|0|1 */, driftTier /* 0..2 */, slip /* rad between nose and travel */,
  grounded, airTime, surf /* SURF id */, susp /* visual -0.35..0.25 */, impact /* last landing, m/s */,
  fuel, tank, limping, pumping, station /* 0..3 or -1 */, drafting, item /* null|'oil'|'harpoon'|'ether' */,
  lap /* 1-based */, s /* metres along the lap */, progress /* total metres */, pos /* 1-based place */, wrongWay,
  finished, finishTime, lapTimes: [], bestLap,
  respawn /* s left, 0 = driving */, immune /* s left */, spin /* s left */,
  zone /* 'canyon' ... */, nextPump: { station, dist }, needNext, needFinish /* litres at cruise burn */,
  stats: { boostTime, pumpTime, stops, burned, airTime, stolen, topSpeed, trace: [[progress, fuel, boosting], ...] },
  prev: { x, y, z, yaw, nx, ny, nz, susp } /* last tick, for interpolation */ }
```

Events (`car` is the index; other fields as listed):

`count {n: 3|2|1|0}` (0 is GO), `rocket {car, kind: 'perfect'|'good'|'ok'|'flooded'}`, `boost {car, kind}`, `boostEnd {car}`, `driftTier {car, tier}`, `hit {car, force, x, y, z, with: 'wall'|'car'|'prop'|'hazard'}`, `launch {car}`, `land {car, impact, air}`, `trick {car}`, `splash {car, force}`, `pumpStart {car, station}`, `pumpEnd {car, litres}`, `full {car}`, `lowFuel {car}`, `empty {car}`, `tow {car}`, `pickup {car, kind}`, `itemGet {car, item}`, `itemUse {car, item}`, `slicked {car}`, `harpoonHit {car, by}`, `respawn {car}`, `lap {car, lap, time, best: bool}`, `finalLap {car}`, `finish {car, pos, time}`, `overtake {car, pos}`, `hazard {id, kind: 'warn'|'fire', x, y, z}`, `over {}`.

## Players (roster entry)

```js
{ slot: 0..3, name, color, shape, source: 'kb1' | 'kb2' | 'pad0'..'pad3' | 'phone', carId, ready: bool }
```

`slot` is the player number everywhere: view, colour, phone slot.

## Modules and signatures

### render/ (owner: RENDER)

```js
// engine.js
createEngine(canvas, { quality: 'low'|'medium'|'high'|'ultra' }) => {
  renderer, scene, sun /* DirectionalLight */,
  render(views, dt),      // draws every view, then one post chain
  setQuality(q), resize(), dispose(),
  info: { fps, ms, calls, tris, scale }   // refreshed twice a second
}
// view: { rect: [x, y, w, h] /* 0..1, y from the TOP */, camera: PerspectiveCamera /* caller sets pose and fov; engine sets aspect */,
//         focus: Vector3 /* the car */, zone: 'canyon', speed01: 0..1, boost01: 0..1 }

// materials.js : every material gets the dust fog and is safe to share
dustify(material)                                   // adds height + distance dust fog to any built-in lit material
makeTerrainMaterial({ surfaceTexture, size, res })  // procedural noise sand and splatting from the baked surface grid (effect 1), caustics below water (8)
makeRock({ color, scale, crack })                   // triplanar cracked rock (2)
makeMetal({ chrome: 0..1, rust: 0..1, color })      // roughness map splits chrome from rust (3)
makeWood({color}), makePaint({ color, wear }), makeRubber(), makeConcrete({color})
makeCloth({ color, stripe })                        // back-lit flag with wind in the vertex shader (6)
makeSpike({ color })                                // Fresnel rim (9)
makeGlow({ color, intensity })                      // HDR emissive for bloom (11)
makeWater({ size })                                 // planar reflection, ripples, depth tint, foam (7)
makeFire()                                          // billboarded procedural flame, HDR (11)

// particles.js
createParticles(scene, { max }) => { emit(kind, x, y, z, vx, vy, vz, scale = 1, color?), update(dt), points }
// kinds: 'dust','sand','mud','water','spark','smoke','fire','boost','salt','debris'

// sky.js
createSky(scene) => { update(dt) }                  // dusk wasteland sky, sun disc, far mesas, haze; also sets scene.environment
```

Effects 4 (ambient occlusion), 5 (soft sun shadows), 10 (dust fog), 12 (ACES) live in the engine.
Meshes that must not appear in water reflections use layer `LAYER.NOREFLECT`.

### cars/ (owner: CARS)

```js
// kit.js : chamfered boxes, tubes, bolts, merge helpers from cars.md section 8. Zone builders reuse it, so write it first and document it.
// index.js
createCar(carId, { color, shape, number }) => {
  group,                   // caller sets position and orientation
  update(dt, state),       // state: CarState or the same fields subset; animates wheels, steer, suspension squash, body roll, flames, flag
  setFocus(level),         // 0 = far or AI, 1 = near: may hide bolts
  exhausts: [Vector3], wheels: [Vector3], length, height, dispose()
}
```

### sim/ (owners: lead for track and terrain, KART for kart.js, RACE for the rest)

```js
// kart.js
createKart(carId) => kart                       // the physics half of CarState
stepKart(kart, input, terrain, dt, mods)        // mods: { capMul, accelMul, gripMul, boost: null|'fuel'|'ether', limp: bool, massMul, maxSpeed?: number }
collideWorld(kart, terrain, dt) => force        // walls, props
collideKarts(a, b) => force
// terrain (sim/terrain.js, by the lead)
terrain.height(x, z, yHint) ; terrain.surface(x, z) => SURF id ; terrain.query(x, z, r, out) => nearby colliders
// collider: { type: 'circle', x, z, r, top, bounce } or { type: 'seg', ax, az, bx, bz, r, top, nx?, nz? /* one-sided */ }
```

### ui/, input/ (owner: UI)

```js
createMenus(root, { link, settings, roster, gamepads }) => { show(screen, data), hide(), on(event, fn), update(dt) }
//   screens: 'title', 'lobby', 'pause', 'results'.  events: 'start' {roster, settings}, 'resume', 'restart', 'quit', 'again', 'car' {slot, carId}, 'quality' {q}
createHud(canvas) => { draw(race, views, dt), resize(), note(slot, text, tone), handle(event, race) }   // views: [{ rect, car: CarState }]; 3 players: views[3] = { rect, war: true }
createInputs({ link }) => { read(slot, source) => Input, poll(), sources() => ['kb1','kb2','pad0',...], autoGas: { kb1, kb2 }, clear() }
```

### net/, pad/, server/ (owner: PHONES)

```js
createPhoneLink() => {
  code, urls /* [{url, name}] best first */, phones /* [{ slot, name, connected, carId, ready }] */,
  on('change' | 'join' | 'leave' | 'start' | 'pause', fn),
  input(slot) => Input | null,         // null when that slot has no phone
  setLocal(slots),                     // slots taken by keyboard/gamepad players; phones get the lowest free one
  sendLobby(rosterLikeInfo), sendHud(slot, obj), fx(slot, kind), setPhase('lobby' | 'race' | 'results', data), kick(slot)
}
```

`npm start` runs `server/index.js`: serves the URLs above on 0.0.0.0:8377, relays phone input, prints the address, opens the browser.

### audio/ (owner: AUDIO)

```js
createAudio() => { unlock(), frame(race, humans /* CarState[] */, dt), event(e, race), music(mode /* 'menu'|'race'|'final'|'results'|null */), ui(kind /* 'move'|'ok'|'back'|'join' */), setVolumes({ music, sfx }), pause(bool) }
```

### world/ (owners: WORLD for the shared parts, ZONES for the zone files; second wave)

The lead writes `sim/track.js`, `sim/terrain.js` and the zone interface first. Zone builders get their own page.

## Look

Late sun, long shadows, orange sand against teal-grey shade. Hand-built, dented, sun-bleached, over-engineered. Things look *used for something*.
UI feels painted, stamped and welded: stencilled numbers, gauges, hazard paint, scratched enamel, oil. No rounded bordered cards, no gradient pills, no default AI fonts (Inter, Roboto, Orbitron, Space Grotesk and friends).
Road reads at speed: it is always at least 25 % lighter or darker than the ground beside it.

## Performance budget

60 fps with 4 views at 1920x1080 on the RTX 4060 laptop, and playable on the Intel Iris Xe at 'low'.
Per view: at most about 350 draw calls and 1.2 M triangles. Instance everything that repeats. No allocation in per-frame code.
