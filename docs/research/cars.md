# BONE DRY: vehicle design, stats and procedural modelling

Research date 2026-12-24, against three.js **0.188.0** (the version in `package.json`), `WebGLRenderer`.

**Evidence tags**
- **[SRC n]** read in the source listed at the end.
- **[SNIP n]** seen only as a search-result extract; the page itself was blocked or not opened.
- **[MEAS]** measured here, by running the code in this file (headless Edge, three 0.188) or the simulator in section 9.
- **[TUNE]** a design choice of this document. Change it after playtests.

All code is original, written for this file. No third-party code or models are included. three.js is MIT.

## 1. Decisions in short

1. Six cars: **Kingsnake** (muscle coupe), **Thornback** (quilled bug), **Mother Lode** (tanker rig), **Black Lung** (rat-rod), **Wishbone** (one-rear-wheel trike), **Oxcart** (lifted hauler). Sections 5 and 8 build them exactly.
2. Design the **rear view first**. It is what the player sees for the whole race.
3. Build every body from one small kit whose main primitive is a **chamfered hexahedron** (44 triangles), then merge it into **one mesh with one material**. Colour, roughness, metalness, wear and ambient occlusion live in vertex attributes.
4. Per car: 1 body draw, 1 flame draw, 1-2 flag draws. Wheels are `InstancedMesh` shared across the grid. Body 3.0-4.9k triangles, whole car 8-15k [MEAS].
5. Boost burn must **ramp up while the button is held**. Without the ramp, the best plan in every car was to hold boost for the first 100-260 m of each straight. With it, 15-45 m taps win over 3 laps, and holding all the way loses 5-22% [MEAS].
6. Keep cruise top speeds within about +/-7% of 48 m/s. Separate the cars by fuel, boost, mud and weight instead.
7. Put player colour on a **yawed flag** plus a rear marker. A flag that streams straight back is edge-on to the chase camera and disappears [MEAS].
8. **Check which GPU the browser uses.** On this laptop headless Edge ran on the Intel Iris Xe, not the RTX 4060, even with `powerPreference: 'high-performance'` [MEAS]. See section 10.

## 2. What makes a wasteland car convincing

From the film production design (use the principles, never the cars, names or symbols):

- Vehicles were designed the way the people who live there would have built them, not as show cars [SRC 1]. So every added part needs a job: carry fuel, ram, cool, protect, vent.
- Each vehicle is a shell that expresses its driver's motive and must stand on its own visually [SRC 1]. Give each car one sentence of motive (section 5).
- Bodies mix unrelated donor vehicles [SRC 1]. In the kit: at least one panel in the wrong colour, one part at the wrong scale.
- They start from familiar, iconic donor shapes [SRC 1]. The player should name the donor in half a second, then notice what is wrong with it.
- Everything had to run at about 100 km/h off road [SRC 1]. Keep wheels, axles, links and exhaust routing plausible. Oversized wheels sell capability.

**Avoid (originality):** black Australian-style coupe with a single hood blower as the hero car; two stacked luxury car bodies; a truck with a wall of speakers or a guitarist; skull-and-steering-wheel emblems; chrome-sprayed mouths; the terms Interceptor, War Rig, Gigahorse, Fury, Mad Max. Kingsnake is dark red with bone stripes for this reason. The six names here were not checked against trademark registers.

## 3. Readability at split-screen size

- Valve built its nine classes to be recognisable **in silhouette only, with no interior shading**, and used that as the test during concept work [SRC 2]. Rim highlights, not dark outlines, separate the figure from the background [SRC 2].
- Pixel Wheels found a thin black line between split-screen views improved readability [SRC 3].
- A general shape-language article claims about 70% of impact comes from silhouette [SNIP 4]. Treat that number as folklore; the principle is sound.

**Size on screen:** `px = size * viewHeight / (2 * distance * tan(fov/2))`. For a 960x540 quarter view at 60 degrees vertical fov:

| Object | 8 m (own car) | 30 m | 60 m |
|---|---|---|---|
| Car body, 1.5 m | 88 px | 23 px | 12 px |
| Exhaust stack, 0.13 m | 7.6 px | 2.0 px | 1.0 px |
| Bolt head, 0.044 m | 2.6 px | 0.7 px | 0.3 px |

So: silhouette features need at least **0.12 m thickness and 0.4 m protrusion**. Spikes thinner than that vanish; quill base diameter went from 0.07 to 0.10 m for this reason. Bolts matter only on your own car and in the garage.

**Measured silhouettes.** Same chase camera (3.2 m up, 8.5 m back, 40 degree fov), flags on. IoU is overlap of two rear masks, 1.0 being identical [MEAS]:

| | Thornback | Mother Lode | Black Lung | Wishbone | Oxcart |
|---|---|---|---|---|---|
| Kingsnake | .59 | .43 | .61 | .33 | .38 |
| Thornback | | .43 | .61 | .35 | .44 |
| Mother Lode | | | .47 | .21 | .55 |
| Black Lung | | | | .26 | .43 |
| Wishbone | | | | | .16 |

Before Kingsnake got its wide wing and Black Lung its splayed stacks and open cockpit, that pair was .66. Accept a new car only if every IoU is under about .62 **[TUNE]**. Also view all six at 64 px and check that you can name them.

**Second and third cues**
- One hue each: dark red, olive green, ochre, charcoal, teal and bone, grey-blue. The sand is orange-tan, so ochre Mother Lode relies on size and its metal barrel.
- Tail lights differ: full bar, none (four flames), two low blocks, two dots, none, two blocks.
- Flame count and direction differ: 2 back, 4 up-back, 2 tall, 8 in a V, 2 back, 2 tall.
- Player identity is **separate** from car identity, because two players may choose the same car. Use flag, rear plate and HUD border in the player colour.

## 4. Stats and fuel strategy

### What other racers do

- **Mario Kart 8 Deluxe** (150cc, no coins): ground speed is 7.525 at stat level 1 and 8.00 at level 20 [SRC 5]. That is only a **6.3%** spread between the slowest and fastest karts. Displayed stat = (level + 3) / 4. Driver classes trade speed and weight against acceleration and handling: Baby Peach is speed 1, accel 4, weight 0, handling 10; Bowser is 10, 0, 10, 0 [SRC 5].
- **F-Zero GP Legend** pays for boost with machine health. Boost cost divided by maximum Body is 21% (Crazy Bear), 20% (Black Bull), 20% (Sonic Phantom), 20% (Space Angler), 19% (Death Anchor), calculated from [SRC 6]. Every machine gets about **five boosts per full bar**; the machines differ elsewhere. Lesson: balance in *boosts per tank*, not litres.
- **MotorStorm** separates classes by terrain: rally cars are quick but hurt by rough ground, the Mudplugger crosses anything, Big Rigs have high top speed, slow acceleration and win shoves [SRC 7]. An interviewer said its monster trucks dominated [SNIP 8], so give the go-anywhere car a real cost.
- **A racing manager game** by Seabrook Studios uses refuelling as a counter-strategy: more fuel means a slower car and a longer stop, and pit length per track (1.5 to 7 s extra) changes the best number of stops [SNIP 9]. So station spacing and lane length are balance tools per map.

### Fuel model

```js
// litres per second. hold = seconds the boost has been held; it recovers at 2x when released
const ramp = Math.min(2.5, 1 + 0.35 * hold);
const burn = car.burn * (0.2 + 0.8 * throttle * Math.min(1, speed / car.top + 0.25)) + (boosting ? car.bBurn * ramp : 0);
hold = boosting ? hold + dt : Math.max(0, hold - 2 * dt);
const massFactor = 1 + 0.8 * fuel / car.mass;       // divide acceleration by this; a full tank costs 2-4%
```

Pump rate **20 L/s**, lane loss **2.5 s** plus rejoining at 12 m/s, **two stations per 2 km lap**. The ramp is also exactly what the brief asks for: "gas goes down faster and faster".

**Why the numbers work.** `physics.md` measured each boost second as worth about 0.26-0.31 s. For Kingsnake:
- *Held:* a 60 L tank lasts 16.5 s, gains about 4.6 s, and costs 3.0 s pumping + 2.5 s lane + about 1 s regaining speed. Net **-1.9 s**.
- *Tapped at 1.5 s or less:* the same tank gives about 27 s, gains about 7.6 s for the same 6.5 s stop. Net **+1.1 s**.

Rule for retuning: `gain per second (0.28)` must sit between the tapped and held cost, where `cost = burnPerSec/pumpRate + stopLoss/boostSecondsPerTank`.

### Stat table

Baseline is `physics.md`: 48 m/s, 17 m/s2, boost cap x1.30, boost accel +16. `top`, `grip` and `off-road` are what I tuned to equalise race times.

| | Kingsnake | Thornback | Mother Lode | Black Lung | Wishbone | Oxcart |
|---|---|---|---|---|---|---|
| Top speed m/s (km/h) | 49.2 (177) | 46.2 (166) | 47.6 (171) | 51.5 (185) | 47.4 (171) | 47.5 (171) |
| Accel m/s2 | 17.0 | 19.0 | 13.5 | 18.5 | 19.0 | 14.0 |
| Grip multiplier | 1.00 | 1.02 | .965 | .985 | 1.02 | .955 |
| Mass kg | 1500 | 900 | 3600 | 1250 | 620 | 2800 |
| Tank L | 60 | 45 | 130 | 55 | 30 | 90 |
| Cruise burn L/s | .42 | .33 | .62 | .46 | .24 | .52 |
| **Cruise s per tank** | 143 | 136 | 210 | 120 | 125 | 173 |
| Boost cap | x1.30 | x1.27 | x1.26 | x1.36 | x1.24 | x1.27 |
| Boost top m/s | 64.0 | 58.7 | 60.0 | 70.0 | 58.8 | 60.3 |
| Boost accel + | 16 | 14 | 17 | 20 | 12 | 16 |
| Boost burn L/s (start) | 1.40 | 1.10 | 1.90 | 1.90 | .72 | 1.55 |
| **Held boost s per tank** | 16.5 | 15.8 | 25.4 | 11.7 | 15.9 | 21.6 |
| Mud speed fraction | .62 | .76 | .72 | .58 | .69 | .84 |
| Full refuel s (+2.5 lane) | 3.0 | 2.3 | 6.5 | 2.8 | 1.5 | 4.5 |
| Garage bars: speed/accel/grip/weight/tank/thrift/boost/mud | 4/3/3/3/3/3/4/2 | 2/5/5/2/2/4/3/4 | 3/1/2/5/5/1/3/4 | 5/4/3/2/3/2/5/1 | 3/5/5/1/1/5/2/3 | 3/2/2/4/4/2/3/5 |

### Simulated results [MEAS]

2,000 m test lap, 5 long straights, 2 mud sections, 2 stations. "Taps" is the best fixed boost length per straight. "Held" boosts the whole of every straight.

| 3 laps | No boost | Taps (best) | Stops at best | Held |
|---|---|---|---|---|
| Kingsnake | 175.0 s | **168.7** | 1 | 179.6 (5 stops) |
| Thornback | 173.9 | **169.0** | 1 | 186.9 (5) |
| Mother Lode | 177.3 (**0 stops**) | **171.0** | 1 | 187.7 (5) |
| Black Lung | 174.1 | **169.9** | 1 | 206.9 (5) |
| Wishbone | 173.6 | **169.3** | 1 | 185.3 (5) |
| Oxcart | 176.3 (**0 stops**) | **170.9** | 1 | 184.4 (5) |

- All six are within **1.4%** at their best, and a driver who never boosts beats one who always boosts in **every** car. That is the brief's core promise.
- Over 5 laps the best times are 285.4-288.1 s (0.9% spread) with 1 to 4 stops. No-boost is 0.7-4.3% off the best.
- Mother Lode finishes 3 laps with small taps and **no stop** in 171.6 s, only 0.6 s off its best. That is its identity.
- Heavies are deliberately 0.5-1% slower in the sim because it ignores contact, where mass wins.
- **Other track shapes:** on a fast track Black Lung leads and Oxcart is 5.1% back; on a muddy one Oxcart leads and Black Lung is 7.9% back; on a twisty one all are within 4.4%. Mix surfaces so no car owns a map.
- **Ramp switched off:** Kingsnake's best becomes boosting the first 260 m of each straight (164.1 s), and the choice disappears.

**Limits of this evidence.** It is a point-mass lap simulator with my own test track. It has no drifting, ramps, traffic, shortcuts or human error, and stops are taken by a simple rule. Use it to start tuning, then re-run it with real segment lengths from the final map. The optimum is shallow (1-2%), so driving skill will outweigh car choice.

**AI drivers:** give each AI a boost length of 15-45 m per straight (tapping), refuel when fuel is under 1.1 x the need to the next station, and take only what is needed to finish. Make one AI per grid a "held" driver: it leads early and visibly pays for it.

## 5. The six cars

Frame: metres, **+z forward, +y up, +x left**, origin on the ground under the car centre. L x W x H is body without flag, wheels included. `Wheel` is radius x width / rim radius. Every remaining part and dimension is in the commented recipe in section 8.

| | L x W x H | Wheelbase | Track F / R | Wheels F | Wheels R | Triangles body / total |
|---|---|---|---|---|---|---|
| Kingsnake | 4.81 x 2.22 x 1.50 | 2.76 | 1.72 / 1.80 | .36x.30/.21 | .42x.42/.23 | 4,112 / 11,616 |
| Thornback | 4.29 x 3.12 (2.5 at wheels) x 2.00 | 2.23 | 2.04 / 2.12 | .42x.28/.20 | .52x.42/.24 | 3,232 / 11,168 |
| Mother Lode | 6.58 x 2.40 x 3.07 | 3.94 to mid rear axles | 1.96 / 1.84 | .52x.34/.28 | 4 of .56x.52/.28 | 3,056 / 14,920 |
| Black Lung | 4.68 x 2.34 x 2.44 | 3.54 | 1.96 / 1.84 | .42x.16/.30 | .60x.50/.27 | 4,908 / 13,340 |
| Wishbone | 3.88 x 2.56 x 1.32 | 2.67 | 2.36 / single | .36x.20/.22 | 1 of .62x.56/.26 | 2,988 / 8,136 |
| Oxcart | 4.9 x 2.82 x 2.64 | 3.24 | 2.24 / 2.24 | .78x.58/.34 | same | 3,264 / 11,472 |

**Kingsnake.** *Outrun it or eat its dust.*
- Rear read: low wide trapezoid, 2.16 m wing, full-width tail bar.
- Parts: tub, doors, hood, deck, glasshouse with sail panels, 4 arch flares, bone stripes, V8 with blower and scoop through the hood, 8 header pipes into 1.6 m side pipes, long-range tank behind the glass, tube ram bar, 4 lamps. The driver is hidden by dark glass.
- Paint `#8f1d14`, roughness .42, metalness 0, wear .55. Stripes `#d8c9a0`.
- Fuel plan: the all-rounder. One stop in 3 laps, boost out of corners.

**Thornback.** *Nobody touches me.*
- Rear read: half-circle with a crown of quills, four upswept flames, wide open wheels.
- Parts: floor, wedge nose, .80 m dome, 4 rings of quills (.86 to .65 m long, .10 m base), open cockpit with driver, flat-four, 4 pipes, plate cycle-fenders, nose spikes, 2 big lamps, brass tank.
- Paint `#3f5a34`, roughness .62, wear .8.
- Fuel plan: grip and mud routes, short boosts, small stops.

**Mother Lode.** *I brought my own station.*
- Rear read: tall circle (tank end) between two high stacks. The biggest thing on track.
- Parts: ladder frame, hood, chrome slatted grille, cab with visor, .88 m radius lathe tank with 3 straps, catwalk and hatch, 3.0 m stacks, 2.36 m plough with 6 spikes, brass saddle tanks, six wheels, 4 lamps, bolts.
- Paint `#c98a1e`, roughness .55, wear .75. Tank `#9a968e`, metalness 1, roughness .38.
- Fuel plan: no-stop. Slow to start, best shove. A 6.5 s full refuel punishes waste.

**Black Lung.** *All engine, no brakes.*
- Rear read: two diverging fans of 4 stacks, open coffin tub, red drum between fat tyres.
- Parts: thin frame rails, coffin tub, driver with chrome helmet, hoop, V8 at 1.3 scale with 8 stacks, brass radiator shell with slats, horned skull cap, dropped axle with .16 m wide front tyres, rear fuel drum.
- Paint `#23262b`, roughness .78, wear .9.
- Fuel plan: most stops, highest peak. Worst in mud.

**Wishbone.** *Weigh nothing, waste nothing.*
- Rear read: inverted T. One fat paddle tyre, thin arms out to small wheels, tall mast.
- Parts: bone-coloured tube cage, belly pan, beak, 6 suspension arms, brass coilovers, finned single, swingarm, 2 pannier tanks, mudguard, fully visible driver, mast flag.
- Paint `#1f7f86`, roughness .5, wear .55. Tubes `#c9bb96`.
- Fuel plan: sips fuel, very quick splash stops, gets shoved by everyone.

**Oxcart.** *It will get there.*
- Rear read: H shape. Huge tyres, daylight under a high body, diff ball, coloured drums.
- Parts: raised rails, snub hood, pyramid cab with vision slits, bed with mismatched side plates, 3 drums, canvas sack, solid axles with diffs, brass coilovers, ram beam with 4 spikes, 2 stacks, 4 roof lamps, bolts.
- Paint `#6f7a80`, roughness .6, wear .85.
- Fuel plan: cut through mud and rough ground, 0 or 1 stop.

**Collision circles** for the two-circle model in `physics.md` (radius, +/- z offset) **[TUNE]**: Kingsnake 1.05, 1.30. Thornback 1.15, 1.00. Mother Lode 1.20, 1.95 plus a third circle at 0. Black Lung 1.05, 1.35. Wishbone 1.0, .95. Oxcart 1.30, 1.25. Quills and flags do not collide.

**Real-world scale check:** a Chevy 350 is about 0.71 m high, 0.76 m long, 0.66 m wide [SNIP 10]. The kit's V8 is roughly that size at scale 1 without the blower. The 1.3 scale on Black Lung is a deliberate exaggeration.

## 6. Why primitives look like toys, and the fixes

| Symptom | Fix in this kit |
|---|---|
| Razor edges with no highlight | Chamfer everything. `hexa()` gives flat faces their own normal, and the chamfer strip blends between them. This is the area-weighted normal idea [SRC 11] without extra segments: 44 triangles, against 300 for `RoundedBoxGeometry` with `segments: 2` |
| Everything is axis-aligned | `taper()` takes separate bottom and top rectangles with offsets: raked glass, tumblehome, wedge hoods |
| One flat colour | World-scale grunge texture, rust blotches, dust on upward and low surfaces, all in the shader |
| Perfect paint edges | `aEdge` stores metres to the panel edge. Noise-warped wear exposes rust, then bare steel |
| No panel joints | A dark line 45 mm inside each panel edge, from the same attribute. No texture needed |
| Parts float together | Voxel ambient occlusion baked per vertex when the car is built |
| Uniform scale of detail | Rule of thirds: big mass, medium parts (engine, drums), small (bolts, slats). Leave about half the surface quiet |
| Perfect symmetry | Mirror the structure, but break it with cargo, an odd-coloured panel, flag position |

Pitfalls found while testing [MEAS]:
- **Chamfer width:** 30 mm on body panels, 6-15 mm on small parts. Uniform bright metal on every edge looks like a cartoon outline, so bare steel only appears where noise allows.
- **Do not take `dFdx` of thresholded masks for bump.** It produced white dotted stitching along every seam. Sample the height texture at offset positions instead, as below.
- **Dust destroys colour identity.** The first pass turned all six cars tan. Keep `uDust` at .5 or less and exclude glass and lamps.
- **Object-space height does not work for wheels**, since their origin is the hub. Use the `wheel` material variant.
- **`ExtrudeGeometry` grows outward by `bevelSize`** and adds `2 * bevelThickness` to depth [SRC 12]. `plate()` sets `bevelOffset: -bevelSize` and reduces depth to compensate.
- **`mergeGeometries` returns `null`** if inputs mix indexed and non-indexed, or if attributes differ [SRC 13]. The kit converts everything to non-indexed and strips unknown attributes. `RoundedBoxGeometry` is already non-indexed.
- **Mirroring with `scale.x = -1` flips winding.** `flipX()` swaps vertices 2 and 3 of each triangle. For wheels rotate 180 degrees about y instead.
- `LoftGeometry` now ships in `three/addons` (seen in 0.188) and would suit a curvier body later.

### Material values

Vertex attribute `aSurf = (roughness, metalness, wear, AO)`. Metalness -1 marks a lamp.

| Material | Base colour | Rough | Metal | Note |
|---|---|---|---|---|
| Paint | per car | .42-.78 | 0 | Paint on metal is a dielectric |
| Bare steel | linear .53 .51 .49 | .36 | 1 | Iron value from [SRC 14] |
| Chrome | `#d2d8da` | .12 | 1 | Lighter than measured chromium (linear .654 .685 .701 [SRC 14]) |
| Rust | linear .12 .035 .012 to .34 .13 .045 | .9 | 0 | Oxide is treated as non-metal [SNIP 15] |
| Rubber | `#1b1a19` | .88 | 0 | Measured tyre is linear .023, roughness .7 [SRC 14] |
| Sand dust | linear .44 .30 .17 | .95 | 0 | Measured sand is .44 .386 .231 [SRC 14]; warmed to match the map |
| Glass | `#07090a` | .08 | 0 | Opaque. Avoids transparency sorting |
| Wet mud | linear .07 .045 .028 | .28 | 0 | Low roughness makes it look wet |

Chrome needs something to reflect. Set `scene.environment` from a small PMREM of your sky, or metals go black. three.js reads roughness from the green channel and metalness from blue; both maps must stay `NoColorSpace` [SRC 12].

### Animation

- **Wheel spin:** `spin += speed * dt / R`. Cap the visual rate near 40 rad/s to avoid strobing at 60 Hz **[TUNE]**.
- **Steer:** front wheels up to .45 rad at rest, .15 at top speed. Positive steer in `WheelSet` turns **left** (+x). `physics.md` uses positive = right, so pass `-steer`.
- **Suspension:** pass per-wheel `travel`, clamped. Kingsnake +/-.08, Black Lung .06, Mother Lode .12, Thornback .18, Wishbone .20, Oxcart .28 m.
- **Lean:** apply `Lean` to the body mesh only, never the wheels: `body.rotation.set(lean.pitch, 0, lean.roll)`. `latAcc` is positive toward +x (left), `longAcc` positive forward, both in m/s2; the body leans out of the turn and dives under braking [MEAS]. `soft`: Black Lung .5, Kingsnake .8, Mother Lode 1.2, Oxcart 1.6.
- **Engine shake:** y offset `.004 * sin(t * 55)` at idle, .010 while boosting.
- **Flames:** `uBoost` 0 to 1, attack .06 s, release .25 s. At 0 a 10% pilot flame remains. Shift-up or lift-off: pulse to .5 for .08 s. Flame colours exceed 1.0, so render to a half-float target and let bloom pick them up. Without bloom they look like solid cones, so do not judge them before post-processing is in.
- **Mud:** raise `uMud` toward .75 over 1.5 s in mud, wash to 0 over 1 s in water, dry out over 20 s. Give each car its own body material for this; `customProgramCacheKey` keeps one compiled program.

## 7. Performance budget

- Six cars total **70,652 triangles** including wheels and flames [MEAS]. An eight-car grid built with the assembly code below rendered **94,670 triangles and 45 draw calls** per view, ground included, plus 29 calls for one shadow pass [MEAS]. Four views are about 380k triangles and 180 calls. That is small for an RTX 4060. Frame rate was not measured.
- The calls are 8 bodies + 8 flames + 16 flag and pole + 11 instanced wheel sets + the scene. Render the shadow map once per frame, not once per view (`shadowMap.autoUpdate = false` after the first view). Merge the pole into the body to save 8. Skip flames when `uBoost` is 0 and the car is over 40 m away.
- Building one car, with its wheels and AO bake, took 100-290 ms on this laptop [MEAS]. Build all six behind the loading screen (about 1 s) and reuse geometry for duplicates.
- Do not instance bolts per car. An instanced mesh is an extra draw call for each bolt group; at 24 triangles each, merging is cheaper. Instancing pays for wheels because it spans the whole grid.
- After `setMatrixAt`, set `instanceMatrix.needsUpdate = true`. `InstancedMesh` culls by a cached bounding sphere, so recompute it or disable culling [SRC 16]. `WheelSet` disables culling.
- LOD, only if needed: past 60 m drop lugs, bolts and slats. That removes about 60% of wheel triangles.

## 8. Code

These five files and the assembly snippet were extracted from this document and rendered as an eight-car grid without console errors [MEAS]. Suggested location: `public/js/cars/`. They need an import map for `three` and `three/addons/`.

### kit.js

```js
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FACES = [[1,3,7,5],[0,4,6,2],[2,6,7,3],[0,1,5,4],[4,5,7,6],[0,2,3,1]];

// Chamfered hexahedron from 8 corners; corner bit0=+x, bit1=+y, bit2=+z. 44 triangles.
export function hexa(c, ch = 0.03) {
  const cen = c.reduce((a, p) => a.add(p), V(0,0,0)).divideScalar(8);
  const pos = [], nor = [], edge = [], F = [];
  const tri = (a, b, d) => {               // each arg {p,n,e}; auto-fix winding
    const g = b.p.clone().sub(a.p).cross(d.p.clone().sub(a.p));
    const m = a.p.clone().add(b.p).add(d.p).divideScalar(3).sub(cen);
    for (const v of g.dot(m) < 0 ? [a, d, b] : [a, b, d]) { pos.push(...v.p); nor.push(...v.n); edge.push(...v.e); }
  };
  for (const f of FACES) {
    const q = f.map(i => c[i]);
    const n = q[2].clone().sub(q[0]).cross(q[3].clone().sub(q[1])).normalize();
    const hu = (q[0].distanceTo(q[1]) + q[2].distanceTo(q[3])) / 4, hv = (q[1].distanceTo(q[2]) + q[3].distanceTo(q[0])) / 4;
    const k = Math.min(ch, hu * .45, hv * .45), m = {};
    f.forEach((id, i) => {
      const p = q[i].clone().addScaledVector(q[(i+1)%4].clone().sub(q[i]).normalize(), k)
                            .addScaledVector(q[(i+3)%4].clone().sub(q[i]).normalize(), k);
      const su = i === 0 || i === 3 ? -1 : 1, sv = i < 2 ? -1 : 1;
      m[id] = { p, n, e: [su*(hu-k), sv*(hv-k), hu-k, hv-k] };
    });
    F.push(m); const a = f.map(i => m[i]); tri(a[0], a[1], a[2]); tri(a[0], a[2], a[3]);
  }
  const w = v => ({ p: v.p, n: v.n, e: [0,0,0,0] });      // chamfer: distance-to-edge 0 => fully worn
  for (let a = 0; a < 8; a++) {
    for (const bit of [1, 2, 4]) { const b = a | bit; if (b === a) continue;
      const [f, g] = F.filter(m => m[a] && m[b]); tri(w(f[a]), w(g[a]), w(g[b])); tri(w(f[a]), w(g[b]), w(f[b])); }
    tri(...F.filter(m => m[a]).map(m => w(m[a])));
  }
  return raw(pos, nor, edge);
}
function raw(pos, nor, edge) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 4));
  return g;
}
export class Kit {
  constructor() { this.parts = []; this.M = new THREE.Matrix4(); }
  add(g, mat, p = [0,0,0], r = [0,0,0], mirror = false) {
    if (g.index) g = g.toNonIndexed();
    const m = new THREE.Matrix4().compose(V(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), V(1,1,1));
    g.applyMatrix4(m); this._push(g, mat);
    if (mirror) { const h = g.clone(); flipX(h); this._push(h, mat); }
    return this;
  }
  _push(g, { c, r = .8, m = 0, w = .5 }) {
    const n = g.attributes.position.count, col = new THREE.Color(c), C = new Float32Array(n*3), S = new Float32Array(n*4);
    for (let i = 0; i < n; i++) { C.set([col.r, col.g, col.b], i*3); S.set([r, m, w, 1], i*4); }
    g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aSurf', new THREE.BufferAttribute(S, 4));
    if (!g.attributes.aEdge) g.setAttribute('aEdge', new THREE.BufferAttribute(new Float32Array(n*4).map((_, i) => i % 4 < 2 ? 0 : 9), 4));
    for (const k of Object.keys(g.attributes)) if (!['position','normal','color','aSurf','aEdge'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {}; this.parts.push(g);
  }
  // w,h,l box centred at p
  box(w, h, l, mat, p, r, mirror, ch = .03) { return this.taper([w,l,0,0],[w,l,0,0],h,mat,p,r,mirror,ch); }
  // bottom [w,l,ox,oz] -> top [w,l,ox,oz], height h: raked cabins, hoods, wedges, fenders
  taper(b, t, h, mat, p, r, mirror, ch = .03) {
    const c = []; for (let i = 0; i < 8; i++) { const s = i & 2 ? t : b;
      c.push(V((i&1?.5:-.5)*s[0] + (s[2]||0), (i&2?.5:-.5)*h, (i&4?.5:-.5)*s[1] + (s[3]||0))); }
    return this.add(hexa(c, ch), mat, p, r, mirror);
  }
  // profile: [[radius,y],...] revolved round y
  lathe(pts, seg, mat, p, r, mirror) {
    return this.add(toCreasedNormals(new THREE.LatheGeometry(pts.map(a => new THREE.Vector2(...a)), seg), .6), mat, p, r, mirror); }
  cyl(r0, r1, h, seg, mat, p, r, mirror, ch = .015) {
    ch = Math.min(ch, r0*.4 || 9, r1*.4 || 9, h*.3); const H = h/2;
    return this.lathe([[0,-H],[r0-ch,-H],[r0,-H+ch],[r1,H-ch],[r1-ch,H],[0,H]], seg, mat, p, r, mirror); }
  spike(rad, len, mat, p, r, mirror, seg = 5) { return this.lathe([[rad*1.35,0],[rad,len*.12],[0,len]], seg, mat, p, r, mirror); }
  bar(a, b, rad, mat, mirror, seg = 6) {       // straight tube between two points (cage, axles, links)
    const A = V(...a), B = V(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(rad, rad, d.length() + rad, seg, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,1,0), d.clone().normalize()));
    return this.add(g, mat, A.add(B).multiplyScalar(.5).toArray(), [0,0,0], mirror); }
  pipe(pts, rad, mat, mirror, n = 8, seg = 7) {
    return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p))), n, rad, seg), mat, [0,0,0], [0,0,0], mirror); }
  // side-profile panel in (z,y), thickness t along x, bevelled
  plate(pts, t, mat, p, mirror, bev = .02) {
    const s = new THREE.Shape(pts.map(a => new THREE.Vector2(...a)));
    const g = new THREE.ExtrudeGeometry(s, { depth: t - 2*bev, bevelThickness: bev, bevelSize: bev, bevelOffset: -bev, bevelSegments: 1, curveSegments: 4 });
    g.translate(0, 0, -t/2 + bev); g.rotateY(-Math.PI/2);
    const k = toCreasedNormals(g, .5), N = k.attributes.normal, e = new Float32Array(N.count*4);
    for (let i = 0; i < N.count; i++) { const rim = Math.abs(N.getX(i)) < .95; e[i*4+2] = e[i*4+3] = rim ? 0 : 9; }   // cut edges fully worn
    k.setAttribute('aEdge', new THREE.BufferAttribute(e, 4)); return this.add(k, mat, p, [0,0,0], mirror); }
  nut(rad, h, mat, p, r) { return this.lathe([[rad,0],[rad,h],[0,h]], 6, mat, p, r); }      // 24 tris
  bolts(list, axis, mat, rad = .022) { for (const p of list) this.nut(rad, .02, mat, p, axis === 'x' ? [0,0,-Math.PI/2] : axis === 'z' ? [Math.PI/2,0,0] : [0,0,0]); return this; }
  build(ao = true) { const g = mergeGeometries(this.parts); if (!g) throw new Error('merge failed'); if (ao) bakeAO(g); g.computeBoundingSphere(); return g; }
}
function flipX(g) {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); n.setX(i, -n.getX(i)); }
  for (const k in g.attributes) { const a = g.attributes[k], s = a.itemSize, t = a.array;
    for (let i = 0; i < a.count; i += 3) for (let j = 0; j < s; j++) { const x = (i+1)*s+j, y = (i+2)*s+j, q = t[x]; t[x] = t[y]; t[y] = q; } }
}
// Voxel ambient occlusion written into aSurf.w
export function bakeAO(g, cell = .07, reach = .9, rays = 20) {
  const P = g.attributes.position, N = g.attributes.normal, S = g.attributes.aSurf, solid = new Set();
  const key = (x, y, z) => (Math.floor(x/cell)+512) + (Math.floor(y/cell)+512)*1024 + (Math.floor(z/cell)+512)*1048576;
  const a = V(), b = V(), c = V(), q = V();
  for (let i = 0; i < P.count; i += 3) { a.fromBufferAttribute(P,i); b.fromBufferAttribute(P,i+1); c.fromBufferAttribute(P,i+2);
    const s = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / cell * 1.3));
    for (let u = 0; u <= s; u++) for (let v = 0; v <= s-u; v++) { q.copy(a).multiplyScalar((s-u-v)/s).addScaledVector(b,u/s).addScaledVector(c,v/s); solid.add(key(q.x,q.y,q.z)); } }
  const dirs = [...Array(rays)].map((_, i) => { const y = 1-2*(i+.5)/rays, r = Math.sqrt(1-y*y), t = i*2.39996; return V(Math.cos(t)*r, y, Math.sin(t)*r); });
  const memo = new Map();
  for (let i = 0; i < P.count; i++) { a.fromBufferAttribute(P,i); b.fromBufferAttribute(N,i);
    const k = [a.x,a.y,a.z,b.x,b.y,b.z].map(v => v.toFixed(2)).join(); let o = memo.get(k);
    if (o === undefined) { let hit = 0, tot = 0;
      for (const d of dirs) { const w = d.dot(b); if (w < .1) continue; tot += w;
        for (let t = cell*2.2; t < reach; t += cell) { const y = a.y+d.y*t; if (solid.has(key(a.x+d.x*t, y, a.z+d.z*t))) { hit += w*(1-t/reach*.6); break; } } }
      o = Math.max(.25, 1 - .95*hit/tot); memo.set(k, o); }
    S.setW(i, o); }
}
```

### material.js

```js
import * as THREE from 'three';
export function grungeTexture(size = 256, seed = 7) {            // R fbm blotches, G vertical streaks, B fine grain
  const h = (x, y, s) => { const n = Math.sin(x*127.1 + y*311.7 + s*74.7 + seed) * 43758.5453; return n - Math.floor(n); };
  const vn = (u, v, fx, fy, s) => { const x = u*fx, y = v*fy, i = Math.floor(x), j = Math.floor(y), a = x-i, b = y-j;
    const e = a*a*(3-2*a), f = b*b*(3-2*b), H = (p, q) => h(p % fx, q % fy, s);        // wraps => tileable
    return (H(i,j)*(1-e)+H(i+1,j)*e)*(1-f) + (H(i,j+1)*(1-e)+H(i+1,j+1)*e)*f; };
  const fbm = (u, v, f) => { let a = .5, t = 0, n = 0; for (let o = 0; o < 5; o++) { t += a*vn(u,v,f<<o,f<<o,o); n += a; a *= .5; } return t/n; };
  const d = new Uint8Array(size*size*4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x/size, v = y/size, k = (y*size+x)*4;
    d[k] = 255*THREE.MathUtils.clamp((fbm(u,v,4)-.5)*1.7+.5, 0, 1); d[k+1] = 255*vn(u,v,64,4,9); d[k+2] = 255*fbm(u,v,32); d[k+3] = 255; }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export function carMaterial(grunge, uniforms = { uDust: { value: .5 }, uMud: { value: 0 } }, wheel = false) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms, { tG: { value: grunge } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aSurf, aEdge; varying vec4 vSurf, vEdge; varying vec3 vOP, vON;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vSurf = aSurf; vEdge = aEdge; vOP = position; vON = normal;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tG; uniform float uDust, uMud; varying vec4 vSurf, vEdge; varying vec3 vOP, vON;
      vec4 gTex; vec2 gp; float gBare, gRust, gDust;
      float hgt(vec2 p){ return texture2D(tG, p*.55).r*.6 + texture2D(tG, p*2.3+.37).b*.4; }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 an = abs(vON); gp = an.x > max(an.y, an.z) ? vOP.zy : an.y > an.z ? vOP.xz : vOP.xy;
      gTex = texture2D(tG, gp*.55); vec4 g2 = texture2D(tG, gp*2.3 + .37);
      vec2 ed2 = vEdge.zw - abs(vEdge.xy); float ed = min(ed2.x, ed2.y);           // metres to nearest panel edge
      float n = gTex.r*.65 + g2.b*.35, wear = vSurf.z, met = step(.5, vSurf.y);
      float e = 1. - smoothstep(0., .03, ed - (n-.47)*.13);
      float blot = smoothstep(.76 - wear*.17, .79 - wear*.16, n);
      gRust = clamp(max(e, blot), 0., 1.) * smoothstep(0., .25, wear);
      gBare = .75 * e * smoothstep(.52, .62, g2.r) * smoothstep(.1, .5, wear) * (1.-met);
      float seam = (1. - smoothstep(.004, .012, abs(ed - .045))) * step(vEdge.z, 8.);       // recessed panel line
      vec3 rust = mix(vec3(.12,.035,.012), vec3(.34,.13,.045), g2.b);
      diffuseColor.rgb *= .78 + .44*gTex.r;
      diffuseColor.rgb = mix(diffuseColor.rgb, rust, gRust*mix(.92,.55,met));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.53,.51,.49), gBare);
      diffuseColor.rgb *= 1. - .6*seam;
      float up = ${wheel ? '.25' : 'clamp(vON.y, 0., 1.)'}, low = ${wheel ? '.15' : '1. - smoothstep(.25, 1.1, vOP.y)'};
      float clean = step(wear, .01) * step(vSurf.x, .2);                                   // glass, lamps
      gDust = clamp((up*.40 + low*.60 + (1.-vSurf.w)*.30) * smoothstep(.35,.85,gTex.r + uDust*.4 - .1) * uDust*1.5, 0., .8) * (1.-.8*clean);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.44,.30,.17), gDust);
      float mud = smoothstep(.5,.56, n + low*.5 - (1.-uMud)*.75) * step(.001,uMud);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07,.045,.028), mud);
      diffuseColor.rgb *= mix(.35, 1., vSurf.w);                                            // baked AO`)
    .replace('#include <roughnessmap_fragment>', `float roughnessFactor = vSurf.x * (.8 + .4*gTex.g);
      roughnessFactor = mix(roughnessFactor, .9, gRust*mix(1.,.6,met)); roughnessFactor = mix(roughnessFactor, .36, gBare);
      roughnessFactor = mix(roughnessFactor, .95, gDust); roughnessFactor = clamp(mix(roughnessFactor, .28, mud), .05, 1.);`)
    .replace('#include <metalnessmap_fragment>', `float metalnessFactor = mix(max(vSurf.y, 0.), 0., gRust*.8);
      metalnessFactor = mix(metalnessFactor, 1., gBare) * (1.-gDust) * (1.-mud);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1); float h0 = hgt(gp);
        vec3 gr = sign(det) * ((hgt(gp+dFdx(gp))-h0)*r1 + (hgt(gp+dFdy(gp))-h0)*r2) * (.006 + .012*gRust);
        normal = normalize(abs(det)*normal - gr); }`)
    .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vColor.rgb * step(vSurf.y, -.5) * 2.5;`);     // m:-1 = lamp
  };
  m.customProgramCacheKey = () => 'bonedry-car-' + wheel;
  return m;
}
```

### flame.js

```js
import * as THREE from 'three';
// One additive mesh per car, all exhaust tips merged. nozzle: {p:[x,y,z], d:[dx,dy,dz], r, len}
export function flames(nozzles, uniforms = { uTime: { value: 0 }, uBoost: { value: 0 } }) {
  const pos = [], ax = [], t = [], S = 8, R = 6;
  nozzles.forEach((n, k) => { const d = new THREE.Vector3(...n.d).normalize();
    const u = new THREE.Vector3(0,1,.01).cross(d).normalize(), w = d.clone().cross(u);
    const at = (i, j) => { const f = i/S, r = n.r*(1+1.1*Math.sin(f*Math.PI*.75))*(1-f*f*.98), a = j/R*6.28318;
      const c = Math.cos(a)*r, s = Math.sin(a)*r; pos.push(n.p[0]+u.x*c+w.x*s, n.p[1]+u.y*c+w.y*s, n.p[2]+u.z*c+w.z*s);
      ax.push(d.x*n.len*f, d.y*n.len*f, d.z*n.len*f); t.push(f, k*1.7); };
    for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) { at(i,j); at(i+1,j); at(i+1,j+1); at(i,j); at(i+1,j+1); at(i,j+1); } });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('aAxis', new THREE.Float32BufferAttribute(ax,3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(t,2));
  const m = new THREE.ShaderMaterial({ uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 aAxis; attribute vec2 aT; uniform float uTime, uBoost; varying float vT;
      void main(){ vT = aT.x; float fl = .72 + .18*sin(uTime*47.+aT.y*3.) + .10*sin(uTime*91.+aT.y*7.);
        float L = mix(.10, 1., uBoost)*fl; vec3 p = position + aAxis*L;
        p += vec3(sin(uTime*38.+aT.x*9.+aT.y), cos(uTime*31.+aT.x*8.), 0.)*.05*aT.x*uBoost;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
    fragmentShader: `varying float vT; uniform float uBoost;
      void main(){ vec3 c = mix(vec3(.5,.9,3.), vec3(3.2,1.15,.16), smoothstep(.04,.28,vT)); c = mix(c, vec3(1.4,.12,.01), smoothstep(.45,1.,vT));
        float a = (1.-smoothstep(.55,1.,vT)) * mix(.25,1.,uBoost); gl_FragColor = vec4(c*a*.55, a); }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
}
```

### anim.js

```js
import * as THREE from 'three';
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
// One InstancedMesh per wheel geometry, shared by every car on the grid that uses it.
export class WheelSet {
  constructor(geo, mat, max) { const m = this.mesh = new THREE.InstancedMesh(geo, mat, max); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; }
  begin() { this.mesh.count = 0; }
  // carM: body matrix WITHOUT the cosmetic roll. side +1 left, -1 right. travel: suspension offset (m). spin, steer: rad
  put(carM, x, y, z, side, travel, steer, spin) {
    _e.set(spin * side, steer + (side < 0 ? Math.PI : 0), 0); _r.makeRotationFromEuler(_e).setPosition(x * side, y + travel, z);
    this.mesh.setMatrixAt(this.mesh.count++, _m.multiplyMatrices(carM, _r)); }
  end() { this.mesh.instanceMatrix.needsUpdate = true; }
}
// Cosmetic chassis lean: critically damped spring toward acceleration-driven targets. Apply to the body mesh only.
export class Lean {
  constructor(k = 90, z = .55) { this.k = k; this.c = 2*z*Math.sqrt(k); this.roll = this.pitch = this.vr = this.vp = 0; }
  step(dt, latAcc, longAcc, soft = 1) { const R = THREE.MathUtils.clamp(latAcc*.006*soft, -.14, .14), P = THREE.MathUtils.clamp(-longAcc*.005*soft, -.10, .10);
    this.vr += (this.k*(R - this.roll) - this.c*this.vr)*dt; this.roll += this.vr*dt; this.vp += (this.k*(P - this.pitch) - this.c*this.vp)*dt; this.pitch += this.vp*dt; }
}
export function flagMesh(color, uTime, w = .9, h = .52) {                  // hoist at origin, streams to -z, yawed so it reads from behind
  const g = new THREE.PlaneGeometry(w, h, 12, 4); g.translate(-w/2, 0, 0); g.rotateY(-Math.PI/2 + .6);
  const m = new THREE.MeshStandardMaterial({ color, roughness: .95, side: THREE.DoubleSide });
  m.onBeforeCompile = s => { s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `float q = length(position.xz); vec3 transformed = position;
        transformed.x += sin(q*7. - uTime*14.)*.13*q; transformed.y += sin(q*5. - uTime*9.)*.05*q - .10*q*q;`);
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if NUM_DIR_LIGHTS > 0
        float back = max(dot(-normal, directionalLights[0].direction), 0.);          // sun on the far side => cloth glows
        totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * back * .16;
      #endif`); };
  m.customProgramCacheKey = () => 'bonedry-flag'; const o = new THREE.Mesh(g, m); o.castShadow = true; return o;
}
```

### cars.js: the exact part lists

Reading it: `box(w, h, l, mat, centre, rotation, mirror, chamfer)`. `taper([w, l, offsetX, offsetZ] bottom, [same] top, height, mat, centre, rotation, mirror)`. `cyl(r0, r1, height, segments, mat, centre, rotation, mirror)`. `bar(from, to, radius, mat, mirror)`. `mirror = true` also adds the -x copy. `at` lists axles as `[wheel set, half track, z]`; x = 0 is a single wheel.

```js
import { Kit } from './kit.js';
import * as THREE from 'three';
export const MAT = {
  chrome:{c:0xd2d8da,r:.12,m:1,w:.15}, steel:{c:0x8a8884,r:.42,m:1,w:.5}, iron:{c:0x5a5652,r:.62,m:1,w:.7},
  rust:{c:0x6b3018,r:.92,m:0,w:.9}, black:{c:0x141312,r:.7,m:0,w:.45}, rubber:{c:0x1b1a19,r:.88,m:0,w:0},
  glass:{c:0x07090a,r:.08,m:0,w:0}, bone:{c:0xc9bb96,r:.85,m:0,w:.2}, canvas:{c:0x8c7a55,r:.96,m:0,w:0},
  leather:{c:0x3b2415,r:.75,m:0,w:.2}, lamp:{c:0xffdf9a,r:.15,m:-1,w:0}, tail:{c:0xd01808,r:.15,m:-1,w:0}, brass:{c:0xe0bf62,r:.3,m:1,w:.3},
};
const P = Math.PI, S = MAT;
export function wheel(R, W, rr, { lugs = 12, rim = S.steel, spikes = 0 } = {}) {      // axis x, outer face +x
  const k = new Kit(), h = W/2;
  k.lathe([[rr,-h*.84],[rr+.02,-h],[R*.86,-h],[R,-h*.72],[R,h*.72],[R*.86,h],[rr+.02,h],[rr,h*.84]], 20, S.rubber);
  for (let i = 0; i < lugs*2; i++) { const a = i*P/lugs, y = (i&1?1:-1)*W*.23;
    k.box(R*P/lugs*.95, W*.44, .07, S.rubber, [Math.cos(a)*(R+.01), y, Math.sin(a)*(R+.01)], [0, P/2-a, (i&1?.35:-.35)], false, .012); }
  k.lathe([[0,h*.30],[rr*.24,h*.30],[rr*.3,h*.12],[rr*.62,h*.05],[rr*.86,h*.55],[rr*.93,h*.98],[rr*1.03,h*.98],[rr*1.02,h*.8]], 18, rim);
  k.lathe([[rr*1.0,-h*.9],[rr*.8,-h*.6],[0,-h*.5]].reverse(), 12, S.black, [0,0,0], [P,0,0]);
  for (let i = 0; i < 6; i++) { const a = i*P/3; k.nut(rr*.035+.012, .03, S.iron, [Math.cos(a)*rr*.45, h*.10, Math.sin(a)*rr*.45]);
    k.add(new THREE.CircleGeometry(rr*.11,8), S.black, [Math.cos(a+.52)*rr*.72, h*.30, Math.sin(a+.52)*rr*.72], [-P/2,0,0]); }
  for (let i = 0; i < spikes; i++) { const a = i*2*P/spikes; k.spike(.03,.16,S.steel,[Math.cos(a)*rr*.6,h*.2,Math.sin(a)*rr*.6]); }
  const g = k.build(true); g.rotateZ(-P/2); return g;
}
export function v8(k, [x,y,z], s = 1, { blower = true, scoop = true, headers = 'zoomie', cover = S.chrome } = {}) {
  const o = (a,b,c) => [x+a*s, y+b*s, z+c*s], noz = [];
  k.taper([.36*s,.72*s],[.50*s,.72*s],.34*s,S.iron,o(0,0,0));                                     // block
  k.box(.20*s,.13*s,.70*s,S.iron,o(.23,.22,0),[0,0,-P/4],true);                                   // heads
  k.box(.15*s,.09*s,.68*s,cover,o(.31,.30,0),[0,0,-P/4],true,.025);                               // valve covers
  k.cyl(.12*s,.12*s,.06*s,14,S.steel,o(0,-.08,.40),[P/2,0,0]);                                    // crank pulley
  if (blower) {
    k.box(.30*s,.10*s,.52*s,S.steel,o(0,.28,0));                                                  // manifold
    k.box(.34*s,.24*s,.54*s,S.chrome,o(0,.45,0),[0,0,0],false,.06*s);                             // blower case
    for (let i=0;i<7;i++) k.box(.36*s,.25*s,.022*s,S.steel,o(0,.455,-.21+i*.07),[0,0,0],false,.006); // ribs
    k.cyl(.10*s,.10*s,.08*s,14,S.steel,o(0,.45,.40),[P/2,0,0]); k.box(.17*s,.50*s,.05*s,S.rubber,o(0,.19,.40)); // pulley+belt
  }
  if (scoop) { const h = blower ? .68 : .42;
    k.taper([.34*s,.46*s,0,0],[.44*s,.40*s,0,.05*s],.20*s,S.chrome,o(0,h,0),[0,0,0],false,.03);   // injector hat
    for (const d of [-.13,0,.13]) k.cyl(.055*s,.055*s,.02*s,10,S.rust,o(d,h+.02,.232),[P/2,0,0]); // butterflies
  }
  for (let i=0;i<4;i++) { const c = -.26+i*.17;
    if (headers === 'zoomie') { k.pipe([o(.33,.16,c),o(.46,.12,c-.02),o(.55,.24,c-.10),o(.62,.50,c-.22)],.042*s,S.steel,true); noz.push({p:o(.62,.50,c-.22),d:[.2,.9,-.45],r:.05*s,len:.75*s}); }
    if (headers === 'stack')  { k.pipe([o(.33,.16,c),o(.50,.14,c),o(.56,.34,c),o(.78,1.28,c-.10)],.05*s,S.chrome,true); noz.push({p:o(.78,1.28,c-.10),d:[.2,1,-.15],r:.055*s,len:.85*s}); }
  }
  return noz.flatMap(n => [n, { ...n, p: [2*x-n.p[0], n.p[1], n.p[2]], d: [-n.d[0], n.d[1], n.d[2]] }]);
}
export function driver(k, [x,y,z], { wheelZ = .42, col = S.leather, helm = S.bone } = {}) {
  k.taper([.34,.24],[.46,.26],.50,col,[x,y+.25,z],[-.12,0,0],false,.05);
  k.add(new THREE.SphereGeometry(.155,12,9),helm,[x,y+.68,z+.02]);
  k.box(.27,.085,.10,S.black,[x,y+.69,z+.12],[0,0,0],false,.03);
  for (const s of [-1,1]) k.cyl(.045,.045,.03,8,S.brass,[x+s*.065,y+.69,z+.175],[P/2,0,0]);
  for (const s of [-1,1]) { k.bar([x+s*.24,y+.44,z],[x+s*.27,y+.24,z+.22],.055,col); k.bar([x+s*.27,y+.24,z+.22],[x+s*.13,y+.32,z+wheelZ],.045,col); }
  k.add(new THREE.TorusGeometry(.17,.018,5,16),S.black,[x,y+.31,z+wheelZ+.02],[-.35,0,0]);
  k.box(.36,.05,.22,S.canvas,[x,y+.52,z-.02],[-.1,0,0],false,.02);                                 // scarf
}
const drum = (k,p,mat,r=[0,0,0],R=.29,L=.85) => k.lathe([[0,-L/2],[R*.92,-L/2],[R,-L/2+.02],[R,-L*.18],[R*1.05,-L*.16],[R,-L*.14],[R,L*.14],[R*1.05,L*.16],[R,L*.18],[R,L/2-.02],[R*.92,L/2],[0,L/2]],14,mat,p,r);
const paint = (c,r=.5,w=.6,m=0) => ({c,r,m,w});

export const CARS = {
 // 1 -------- KINGSNAKE: low, wide fastback coupe
 kingsnake() { const k = new Kit(), A = paint(0x8f1d14,.42,.55), B = paint(0xd8c9a0,.55,.5);
  k.box(1.66,.30,4.30,A,[0,.52,0]);                                   // sill tub
  k.box(1.70,.34,1.60,A,[0,.83,-.05]);                                // doors
  k.taper([1.78,1.70,0,0],[1.60,1.62,0,-.03],.30,A,[0,.80,1.22]);     // hood
  k.taper([1.84,1.35,0,0],[1.62,1.20,0,.02],.36,A,[0,.83,-1.42]);     // rear deck
  k.taper([1.62,2.05,0,0],[1.18,.95,0,-.10],.46,S.glass,[0,1.17,-.42]); // greenhouse
  k.taper([1.24,1.02,0,0],[1.14,.88,0,0],.07,A,[0,1.42,-.52]);        // roof
  k.taper([.14,2.05,.0,0],[.12,.95,-.21,-.10],.48,A,[.76,1.17,-.42],[0,0,0],true); // pillars/sail panels
  for (const z of [1.36,-1.40]) k.taper([.30,1.06,0,0],[.22,.62,-.03,0],.30,A,[.88,.92,z],[0,0,0],true); // wheel arches
  for (const x of [-.24,.24]) { k.box(.22,.015,1.60,B,[x*1.9,.957,1.20]); k.box(.22,.02,.86,B,[x,1.462,-.52]); } // stripes
  k.taper([2.10,.34,0,0],[2.16,.46,0,-.10],.07,A,[0,1.30,-2.10]); k.taper([.06,.40],[.06,.30],.34,S.iron,[.62,1.13,-2.05],[0,0,0],true); // wing + struts
  k.box(1.60,.26,.10,S.black,[0,.66,2.16]);                          // grille
  for (const x of [.62,.40]) k.cyl(.095,.095,.06,12,S.lamp,[x,.70,2.20],[P/2,0,0],true);
  k.bar([-.80,.44,2.36],[.80,.44,2.36],.05,S.iron); k.bar([-.66,.80,2.34],[.66,.80,2.34],.045,S.iron);
  k.bar([.66,.42,2.35],[.66,.82,2.33],.045,S.iron,true); k.bar([.5,.44,2.36],[.5,.5,1.95],.045,S.iron,true); // ram bar
  k.box(1.40,.10,.06,S.tail,[0,.82,-2.13]); k.box(1.66,.16,.14,S.iron,[0,.52,-2.18]);
  v8(k,[0,.78,1.18],.92,{headers:'none'});
  for (let i=0;i<4;i++) k.pipe([[.60,.74,1.55-i*.17],[.92,.62,1.45-i*.17],[1.00,.40,1.2-i*.14],[1.00,.36,.6]],.04,S.steel,true); // headers
  k.bar([1.00,.36,.75],[1.02,.36,-.85],.075,S.chrome,true,8);         // side pipes
  k.cyl(.24,.24,1.10,14,S.steel,[0,1.12,-1.72],[0,0,P/2]);            // long-range tank
  k.bolts([-.7,-.35,0,.35,.7].flatMap(x=>[[x,.96,1.92],[x,1.02,-1.0]]),'y',S.iron);
  return { k, noz:[1,-1].map(s=>({p:[1.02*s,.36,-.9],d:[.12*s,.05,-1],r:.08,len:1.5})),
   wheels:{ f:[.36,.30,.21,{}], r:[.42,.42,.23,{}] }, at:[['f',.86,1.36],['r',.90,-1.40]], flag:[-.70,1.0,-2.0,.9] }; },
 // 2 -------- THORNBACK: round quilled bug
 thornback() { const k = new Kit(), A = paint(0x3f5a34,.62,.8);
  k.box(1.10,.16,2.60,S.iron,[0,.52,.05]);                            // floor
  k.taper([1.16,.95,0,0],[.72,.55,0,-.12],.34,A,[0,.78,1.10]);        // nose
  k.add(new THREE.SphereGeometry(.80,16,8,0,P*2,0,P/2),A,[0,.60,-.55]); // dome shell
  k.taper([.92,.05],[.70,.05],.26,S.glass,[0,1.02,.92],[-.6,0,0]);    // fly screen
  driver(k,[0,.44,.36],{wheelZ:.36,col:S.canvas,helm:S.brass});
  for (let r=0;r<4;r++) { const el=.30+r*.36, c=Math.round(9*Math.cos(el)); // quills: 4 rings over the back 220 deg
   for (let i=0;i<=c;i++) { const a=-P/2+(i/c-.5)*3.85, d=new THREE.Vector3(Math.cos(a)*Math.cos(el),Math.sin(el),Math.sin(a)*Math.cos(el));
    const e=new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d));
    k.spike(.05,.86-.07*r,r&1?S.iron:S.bone,[d.x*.78,.60+d.y*.78,-.55+d.z*.78],[e.x,e.y,e.z]); } }
  { k.bar([.50,.56,.95],[.98,.50,1.18],.04,S.steel,true); k.bar([.50,.70,.80],[.98,.54,1.18],.03,S.steel,true);
   k.bar([.55,.56,-.75],[1.00,.56,-1.05],.05,S.steel,true); k.pipe([[.62,.95,-.9],[.80,.80,-.98],[.92,.62,-1.05]],.045,S.brass,true); }
  k.box(.95,.07,.50,S.rust,[1.00,1.02,1.18],[.05,0,.08],true); k.box(.55,.05,.80,S.rust,[1.02,1.18,-1.05],[-.05,0,.1],true); // cycle fenders
  k.taper([.70,.62],[.50,.50],.34,S.iron,[0,.66,-1.55]);              // rear flat-four
  for (const x of [.17,.33]) { k.pipe([[x,.62,-1.8],[x,.62,-2.02],[x+.04,.86,-2.12],[x+.05,1.10,-2.14]],.05,S.chrome,true); }
  k.bar([-.62,.42,1.78],[.62,.42,1.78],.05,S.iron); k.bar([.42,.44,1.76],[.36,.60,1.40],.04,S.iron,true);
  for (const x of [-.45,-.15,.15,.45]) k.spike(.04,.30,S.steel,[x,.42,1.80],[P/2,0,0]);
  k.cyl(.15,.15,.12,12,S.lamp,[.34,1.02,1.34],[P/2-.2,0,0],true); drum(k,[0,.95,.98],S.brass,[0,0,P/2],.13,.5);
  return { k, noz:[.21,.38,-.21,-.38].map(x=>({p:[x,1.12,-2.14],d:[0,.7,-.7],r:.06,len:.95})),
   wheels:{ f:[.42,.28,.20,{}], r:[.52,.42,.24,{spikes:6}] }, at:[['f',1.02,1.18],['r',1.06,-1.05]], flag:[0,1.3,-.55,1.3] }; },
 // 3 -------- MOTHER LODE: tanker rig
 motherlode() { const k = new Kit(), A = paint(0xc98a1e,.55,.75), T = {c:0x9a968e,r:.38,m:1,w:.8};
  for (const x of [-.42,.42]) k.box(.14,.24,5.70,S.iron,[x,.66,-.20]); // ladder frame
  k.taper([1.24,1.35,0,0],[.98,1.30,0,-.02],.74,A,[0,1.20,1.98]);     // hood
  k.box(.92,.72,.08,S.chrome,[0,1.14,2.68]); for (let i=0;i<7;i++) k.box(.05,.66,.05,S.black,[-.36+i*.12,1.14,2.72],[0,0,0],false,.01);
  k.box(1.86,1.02,1.12,A,[0,1.36,.74]); k.taper([1.86,1.12,0,0],[1.60,.86,0,-.06],.56,S.glass,[0,2.13,.74]); // cab, windows
  k.box(1.70,.10,1.02,A,[0,2.44,.70]); k.taper([.12,1.12],[.12,.86,-.12,-.06],.56,A,[.88,2.13,.74],[0,0,0],true);
  k.box(1.74,.16,.10,S.iron,[0,2.02,1.34]);                           // slit visor
  k.taper([.46,1.30,0,0],[.36,.80,0,0],.22,A,[.95,1.18,2.02],[0,0,0],true); // front fenders
  k.lathe([[0,-1.55],[.50,-1.52],[.80,-1.38],[.88,-1.22],[.88,1.22],[.80,1.38],[.50,1.52],[0,1.55]],20,T,[0,1.72,-1.52],[P/2,0,0]); // tank barrel r .88
  for (const z of [-2.55,-1.52,-.50]) k.lathe([[.88,-.05],[.925,-.05],[.925,.05],[.88,.05]],20,S.rust,[0,1.72,z],[P/2,0,0]); // straps
  k.box(.50,.08,2.40,S.iron,[0,2.62,-1.52]); k.cyl(.24,.24,.14,12,S.brass,[0,2.72,-1.52]);   // catwalk, hatch
  k.lathe([[.0,-.03],[.34,-.03],[.34,.03],[0,.03]],12,S.rust,[0,1.72,-3.07],[P/2,0,0]);      // rear valve plate
  k.bar([.98,.9,.05],[1.0,3.02,.02],.09,S.chrome,true,10); k.cyl(.12,.12,.9,10,S.iron,[.99,1.85,.04],[0,0,0],true); // stacks
  k.taper([2.36,.50,0,0],[2.16,.10,0,-.16],.62,S.rust,[0,.68,2.98]);  // plough
  for (const x of [-.95,-.57,-.19,.19,.57,.95]) k.spike(.05,.38,S.steel,[x,.66,3.10],[P/2,0,0]);
  k.box(.44,.60,1.0,S.brass,[.98,.86,-.30],[0,0,0],true,.06);         // saddle tanks
  for (const x of [.42,.62]) k.cyl(.10,.10,.08,12,S.lamp,[x*1.35,1.22,2.72],[P/2,0,0],true);
  k.box(.26,.12,.05,S.tail,[.74,.92,-3.05],[0,0,0],true); k.box(1.9,.12,.12,S.iron,[0,.82,-3.02]);
  k.bolts([-.7,-.35,0,.35,.7].flatMap(x=>[[x,1.7,1.312],[x,1.0,1.312]]),'z',S.steel,.03);
  return { k, noz:[1,-1].map(s=>({p:[1.0*s,3.04,.02],d:[0,1,-.35],r:.11,len:1.5})),
   wheels:{ f:[.52,.34,.28,{}], r:[.56,.52,.28,{lugs:14}] }, at:[['f',.98,2.02],['r',.92,-1.35],['r',.92,-2.48]], flag:[0,2.6,-2.45,1.0] }; },
 // 4 -------- BLACK LUNG: rat-rod
 blacklung() { const k = new Kit(), A = paint(0x23262b,.78,.9);
  for (const x of [-.36,.36]) k.taper([.10,4.30],[.10,4.30],.15,S.rust,[x,.52,.20]);
  k.taper([.78,1.30,0,0],[.90,1.40,0,0],.20,A,[0,.66,-1.06]);         // coffin tub floor
  k.taper([.08,1.40],[.08,1.30,.05,0],.40,A,[.42,.96,-1.06],[0,0,0],true); k.taper([.92,.08],[.98,.08],.40,A,[0,.96,-.40]); k.taper([.92,.10],[.70,.10],.72,A,[0,1.10,-1.72]); // sides, cowl, coffin back
  k.taper([.80,.04],[.70,.04],.22,S.glass,[0,1.24,-.42],[-.35,0,0]); k.bar([.38,1.1,-1.68],[.30,1.62,-1.66],.035,S.steel,true); k.bar([-.30,1.62,-1.66],[.30,1.62,-1.66],.035,S.steel); // screen, hoop
  driver(k,[0,.72,-1.18],{wheelZ:.44,col:S.black,helm:S.chrome});
  k.taper([.50,.16,0,0],[.62,.14,0,0],.84,S.brass,[0,.92,2.02]); k.box(.44,.62,.05,S.black,[0,.92,2.12]); // radiator shell
  for (let i=0;i<9;i++) k.box(.42,.02,.03,S.steel,[0,.66+i*.065,2.155],[0,0,0],false,.004);
  const n = v8(k,[0,.76,.98],1.30,{headers:'stack'});
  k.bar([-.92,.42,1.98],[.92,.42,1.98],.05,S.chrome,false,8); k.pipe([[-.86,.44,1.98],[0,.62,2.06],[.86,.44,1.98]],.035,S.iron); // dropped axle
  k.bar([.36,.50,.40],[.86,.42,1.96],.03,S.steel,true); k.bar([.36,.5,-1.0],[.72,.52,-1.56],.045,S.steel,true); k.bar([-.8,.54,-1.56],[.8,.54,-1.56],.08,S.iron,false,8);
  drum(k,[0,.92,-1.98],{c:0xa03015,r:.6,m:0,w:.9},[0,0,P/2],.24,.92); // rear drum tank
  k.cyl(.11,.11,.12,12,S.lamp,[.46,.98,1.86],[P/2,0,0],true); k.cyl(.07,.07,.05,10,S.tail,[.40,.70,-2.0],[P/2,0,0],true);
  k.add(new THREE.SphereGeometry(.13,10,8),S.bone,[0,1.46,2.02]); k.box(.15,.09,.12,S.bone,[0,1.36,2.08],[0,0,0],false,.03);      // skull cap
  k.spike(.03,.30,S.bone,[.10,1.52,2.0],[0,0,-1.0],true);
  return { k, noz:n, wheels:{ f:[.42,.16,.30,{lugs:14,rim:S.brass}], r:[.60,.50,.27,{}] }, at:[['f',.98,1.98],['r',.92,-1.56]], flag:[0,1.1,-2.15,1.0] }; },
 // 5 -------- WISHBONE: reverse trike, one paddle wheel, tall mast
 wishbone() { const k = new Kit(), A = paint(0x1f7f86,.5,.55), C = S.bone;
  const cage = [[[.12,.42,1.45],[.42,.42,.30]],[[.42,.42,.30],[.34,.50,-.62]],[[.34,.50,-.62],[.20,.56,-1.42]],[[.42,.42,.30],[.36,1.22,-.10]],[[.36,1.22,-.10],[.34,.50,-.62]],[[.12,.42,1.45],[.36,.86,.42]],[[.36,.86,.42],[.36,1.22,-.10]],[[.36,1.22,-.10],[.20,.56,-1.42]]];
  for (const [a,b] of cage) k.bar(a,b,.038,C,true); k.bar([-.36,1.22,-.10],[.36,1.22,-.10],.038,C); k.bar([-.42,.42,.30],[.42,.42,.30],.034,C);
  k.taper([.60,1.80,0,0],[.44,1.50,0,-.10],.10,A,[0,.42,.55]);        // belly pan
  k.taper([.42,.80,0,0],[.14,.30,0,-.10],.24,A,[0,.62,1.22]);         // beak
  k.bar([.14,.40,1.20],[1.10,.42,1.05],.034,C,true); k.bar([.36,.44,.42],[1.10,.42,1.05],.034,C,true); k.bar([.20,.62,1.05],[1.08,.50,1.05],.026,C,true); // wishbones
  k.bar([.34,.86,.45],[.88,.46,1.02],.05,S.brass,true,8);             // coilovers
  k.bar([.17,.56,-1.42],[.24,.60,-1.62],.05,C,true); k.bar([.26,.60,-.70],[.29,.60,-1.65],.045,S.steel,true); // swingarm
  k.cyl(.19,.16,.40,12,S.steel,[0,.72,-.62],[.5,0,0]); for (let i=0;i<5;i++) k.cyl(.24,.24,.018,12,S.steel,[0,.62+i*.055,-.68+i*.03],[.5,0,0]); // radial jug
  k.pipe([[.14,.62,-.55],[.40,.60,-.80],[.46,.78,-1.25],[.44,.98,-1.75]],.055,S.chrome,true,12);
  for (const x of [-.44,.44]) drum(k,[x,.66,-.18],A,[P/2,0,0],.12,.55); // pannier tanks
  k.taper([.50,1.05,0,0],[.40,.55,0,-.20],.05,A,[0,1.24,-1.60],[.12,0,0]); k.bar([.2,.6,-1.35],[.18,1.2,-1.45],.025,C,true); // rear mudguard
  k.cyl(.10,.10,.08,10,S.lamp,[0,.80,1.42],[P/2,0,0]);
  driver(k,[0,.46,-.12],{col:S.leather,helm:S.bone});
  return { k, noz:[1,-1].map(s=>({p:[.44*s,.99,-1.78],d:[.05*s,.35,-1],r:.065,len:1.1})),
   wheels:{ f:[.36,.20,.22,{lugs:10}], r:[.62,.56,.26,{lugs:10}] }, at:[['f',1.18,1.05],['r',0,-1.62]], flag:[.30,1.20,-.12,1.55] }; },
 // 6 -------- OXCART: lifted armoured hauler
 oxcart() { const k = new Kit(), A = paint(0x6f7a80,.6,.85), R = S.rust;
  for (const x of [-.40,.40]) k.box(.16,.22,3.90,S.iron,[x,1.18,0]);
  k.taper([1.30,1.20,0,0],[1.10,.95,0,-.10],.62,A,[0,1.62,1.42]);     // snub armoured hood
  k.taper([1.56,1.18,0,0],[1.20,.72,0,-.06],1.02,A,[0,1.88,.34]);     // cab pyramid
  k.box(.98,.16,.10,S.glass,[0,2.10,.83],[-.30,0,0]); k.box(.06,.16,.50,S.glass,[.70,2.12,.32],[0,0,.17],true); // vision slits
  k.box(1.50,.12,1.90,S.iron,[0,1.36,-1.12]);                         // bed
  for (const z of [-.50,-1.12,-1.74]) k.box(.08,.66,.50,z===-1.12?R:A,[.76,1.66,z],[0,0,-.06],true); // mismatched side plates
  k.box(1.46,.60,.08,R,[0,1.64,-2.08]);                               // tailgate
  drum(k,[.36,1.84,-.62],{c:0xa8320f,r:.55,m:0,w:.8}); drum(k,[-.36,1.84,-.62],{c:0xc9a227,r:.55,m:0,w:.8}); drum(k,[.05,1.84,-1.24],{c:0x2f5d62,r:.55,m:0,w:.8}); // cargo drums
  k.box(.60,.55,.55,S.canvas,[-.36,1.70,-1.76],[0,.3,0],false,.08);
  k.bar([-1.02,.62,1.72],[1.02,.62,1.72],.09,S.iron,false,8); k.bar([-1.02,.62,-1.52],[1.02,.62,-1.52],.09,S.iron,false,8); // axles
  k.add(new THREE.SphereGeometry(.20,10,8),S.iron,[.12,.62,1.72]); k.add(new THREE.SphereGeometry(.20,10,8),S.iron,[.12,.62,-1.52]); // diffs
  for (const z of [1.72,-1.52]) { k.bar([.62,.68,z],[.44,1.34,z-.12*Math.sign(z)],.06,S.brass,true,8); k.bar([.40,1.10,z*.35],[.78,.62,z],.035,S.steel,true); }
  k.taper([1.90,.20,0,0],[1.70,.16,0,-.10],.44,R,[0,1.20,2.14]); k.taper([.24,.9],[.10,.5],.26,R,[0,1.24,2.34],[P/2,0,0]);   // ram beam
  for (const x of [-.8,-.4,.4,.8]) k.spike(.05,.26,S.steel,[x,1.20,2.24],[P/2,0,0]);
  k.pipe([[.60,1.5,1.0],[.84,1.6,.95],[.88,2.0,.90],[.90,2.62,.70]],.07,S.chrome,true);
  k.cyl(.11,.11,.10,12,S.lamp,[.46,2.50,.34],[P/2,0,0],true); k.cyl(.11,.11,.10,12,S.lamp,[.16,2.50,.34],[P/2,0,0],true); k.bar([-.6,2.42,.30],[.6,2.42,.30],.03,S.iron);
  k.box(.22,.10,.05,S.tail,[.58,1.42,-2.13],[0,0,0],true);
  k.bolts([-.5,-.25,0,.25,.5].flatMap(x=>[[x,1.42,-2.125],[x,1.86,-2.125]]),'z',S.steel,.03);
  return { k, noz:[1,-1].map(s=>({p:[.90*s,2.64,.68],d:[0,1,-.5],r:.085,len:1.2})),
   wheels:{ f:[.78,.58,.34,{lugs:14}], r:[.78,.58,.34,{lugs:14}] }, at:[['f',1.12,1.72],['r',1.12,-1.52]], flag:[-.60,2.0,-1.95,1.2] }; },
};
```

### Assembly

```js
const grunge = grungeTexture(), wheelMat = carMaterial(grunge, undefined, true);
function makeCar(id, playerColor, time) {
  const d = CARS[id](), group = new THREE.Group(), fx = { uDust: { value: .5 }, uMud: { value: 0 } };
  const body = new THREE.Mesh(d.k.build(), carMaterial(grunge, fx)); body.castShadow = body.receiveShadow = true;
  const boost = { uTime: time, uBoost: { value: 0 } }, [x, y, z, h] = d.flag;
  const flag = flagMesh(playerColor, time); flag.position.set(x, y + h - .27, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.016, .022, h, 5), new THREE.MeshStandardMaterial({ color: 0x444444 }));   // or k.bar() before build()
  pole.position.set(x, y + h/2, z);
  body.add(flames(d.noz, boost), flag, pole); group.add(body);          // lean rotates body, so these follow
  return { group, body, fx, boost, wheels: d.wheels, at: d.at };
}
// Per frame, for each car and axle [set, x, z] (R = wheel radius, .045 = lug height):
// sets[id + set].put(group.matrixWorld, x, R + .045, z, side, travel, set === 'f' ? steer : 0, spin)
// wheel geometry: wheel(...d.wheels.f)  ->  new WheelSet(geometry, wheelMat, maxCars * 4)
```

## 9. Balance simulator

Run `node sim.mjs 3` for 3 laps. Columns are race time / stops for increasing boost length. Replace `TRACK` with the real map's segments, then adjust `top` until the best times match.

```js
// Lap-time / fuel simulator. SI units, litres.
export const CARS = {
 kingsnake:  { top:49.2, acc:17.0, grip:1.00, mass:1500, tank:60, burn:.42, bTop:1.30, bA:16, bBurn:1.40, rough:.62 },
 thornback:  { top:46.2, acc:19.0, grip:1.02, mass:900,  tank:45, burn:.33, bTop:1.27, bA:14, bBurn:1.10, rough:.76 },
 motherlode: { top:47.6, acc:13.5, grip:.965, mass:3600, tank:130,burn:.62, bTop:1.26, bA:17, bBurn:1.90, rough:.72 },
 blacklung:  { top:51.5, acc:18.5, grip:.985, mass:1250, tank:55, burn:.46, bTop:1.36, bA:20, bBurn:1.90, rough:.58 },
 wishbone:   { top:47.4, acc:19.0, grip:1.02, mass:620,  tank:30, burn:.24, bTop:1.24, bA:12, bBurn:.72,  rough:.69 },
 oxcart:     { top:47.5, acc:14.0, grip:.955, mass:2800, tank:90, burn:.52, bTop:1.27, bA:16, bBurn:1.55, rough:.84 },
};
// segment: [length m, corner speed cap m/s at grip 1 (Infinity=straight), surface 0 road 1 mud/water]
export const TRACK = [[420,1e9,0],[90,27,0],[260,1e9,0],[70,22,0],[130,1e9,1],[110,31,0],[380,1e9,0],[80,24,0],[180,1e9,0],[60,20,0],[90,1e9,1],[130,34,0]];
export const RULE = { fill:20, stopFixed:2.5, ramp:.35, rampMax:2.5, reserve:.5, fuelKg:.8, brake:34, muBoostMud:.5 };
export function race(c, { boostM, rampOn = true, laps = 5, track = TRACK, rule = RULE, dt = 1/60 }) {
  let hold = 0, v = 0, fuel = c.tank, t = 0, stops = 0, used = 0, boosted = 0; const lapLen = track.reduce((a,s)=>a+s[0],0);
  const total = laps*lapLen; let done = 0; const half1 = track.slice(0,6).reduce((a,s)=>a+s[0],0), half2 = lapLen-half1;
  for (let L = 0; L < laps; L++) {
    for (let i = 0; i < track.length; i++) { const [len, cap, surf] = track[i]; const next = track[(i+1)%track.length];
      const vn = Math.min(next[1]*c.grip, 1e3); let x = 0;
      while (x < len) {
        const m = 1 + rule.fuelKg*fuel/c.mass, vmaxS = surf ? c.rough : 1;
        const boost = cap > 1e8 && x < boostM && fuel > 0, dry = fuel <= 0;
        let top = c.top*vmaxS*(boost ? (surf ? 1+(c.bTop-1)*rule.muBoostMud : c.bTop) : 1)*(dry ? .35 : 1);
        const vc = Math.min(top, cap*c.grip);
        const canBrake = v > vn && (v*v - vn*vn)/(2*rule.brake) >= len - x;
        let thr = 1;
        if (canBrake) { v -= rule.brake*dt; thr = 0; }
        else if (v < vc) v = Math.min(vc, v + (c.acc + (boost ? c.bA : 0))/m*Math.max(.07, 1-(v/top)**2)*dt);
        else { v = Math.max(vc, v - (cap < 1e8 ? rule.brake : 7)*dt); }
        const b = c.burn*(.2 + .8*thr*Math.min(1, v/c.top+.25)) + (boost ? c.bBurn*(rampOn ? Math.min(rule.rampMax, 1 + rule.ramp*hold) : 1) : 0);
        hold = boost ? hold + dt : Math.max(0, hold - 2*dt);
        fuel -= b*dt; used += b*dt; if (boost) boosted += dt; x += v*dt; t += dt;
      }
      done += len;
      if ((i === 5 || i === 11) && done < total) {                     // two stations per lap
        const perM = used/done, gap = i === 5 ? half2 : half1, left = total - done;
        const need = Math.min(left, gap)*perM*1.10 + rule.reserve;
        if (fuel < need) { const want = Math.min(c.tank, left*perM*1.06 + rule.reserve) - Math.max(0,fuel);
          t += rule.stopFixed + want/rule.fill; fuel = Math.max(0,fuel)+want; stops++; v = 12; } }
    }
  }
  return { t:+t.toFixed(1), stops, used:+used.toFixed(0), boosted:+boosted.toFixed(0), endFuel:+fuel.toFixed(1) };
}
if (process.argv[1].endsWith('sim.mjs')) {
 const laps=+process.argv[2]||5, B=[0,15,30,45,60,80,100,130,160,200,260,420];
 console.log('lap m', TRACK.reduce((a,s)=>a+s[0],0), 'laps', laps);
 for (const [n,c] of Object.entries(CARS)) { const r=B.map(b=>({b,...race(c,{boostM:b,laps})})); const best=r.reduce((a,b)=>b.t<a.t?b:a);
  console.log(n.padEnd(11), r.map(q=>`${q.t}/${q.stops}`).join(' '), '| best', best.b, best.t, 'stops', best.stops, 'L', best.used, 'frugal+', (100*(r[0].t/best.t-1)).toFixed(1)+'%', 'hot+', (100*(r.at(-1).t/best.t-1)).toFixed(1)+'%'); }
}
```

## 10. Risks and checks

- **GPU choice.** Chrome on Windows uses the adapter it already assigned to its other work, usually integrated graphics on laptops, and `powerPreference` has no effect there. That page is about WebGPU [SRC 17]; my WebGL test behaved the same way in headless Edge. A normal window was not tested. Fixes for the user: Windows Settings > Display > Graphics > set the browser to High performance (not tested here), or `chrome://flags/#force-high-performance-gpu`. Show the renderer name in a debug overlay through `WEBGL_debug_renderer_info`, and warn if it contains "Intel".
- **`onBeforeCompile` works only with `WebGLRenderer`** [SRC 12]. Moving to `WebGPURenderer` means rewriting `material.js` in TSL.
- **Shader chunk names can change** between three.js releases. Pin 0.188 exactly (`package.json` has `^0.188.0`, which allows patch releases only).
- **Mother Lode is 6.6 m long.** Gates, station lanes and ramps need at least 4 m clear width and 3.6 m clear height.
- **Oxcart and Mother Lode block the view** of the car behind. Raise their chase camera to about 4.2 m and 11 m back **[TUNE]**.
- **Lamps clip to white** at the current 2.5 multiplier. Set it together with bloom.

## 11. Could not verify

- Trademark status of the six names.
- Frame rate in four views, and behaviour on the RTX 4060.
- Seabrook and Hagerty pages returned 403, so those claims rest on search extracts.
- Zoomie header dimensions; the pipe sizes are by eye.
- Any published three.js edge-wear method like the `aEdge` attribute used here.
- Whether real players find the stats fair.

## 12. Sources

1. Jalopnik, interview with the film's production designer: https://jalopnik.com/how-the-man-behind-the-machines-of-mad-max-put-a-hellsc-1704037927
2. Mitchell, Francke, Eng, "Illustrative Rendering in Team Fortress 2": https://www.cs.princeton.edu/courses/archive/fall07/cos597B/papers/mitchell-team-fortress.pdf
3. Pixel Wheels devlog: https://agateau.itch.io/pixelwheels/devlog/521774/more-progress-on-split-screen-revival
4. RocketBrush, shape language: https://rocketbrush.com/blog/shape-language-in-game-character-design-how-to-make-characters-readable-and-consistent
5. Mario Kart 8 Deluxe in-game statistics: https://www.mariowiki.com/Mario_Kart_8_Deluxe_in-game_statistics
6. F-Zero GP Legend machine data: https://tasvideos.org/GameResources/GBA/FZeroGPLegend
7. MotorStorm vehicle classes: https://blog.playstation.com/2008/10/06/motorstorm-monday-the-vehicles-all-of-them/
8. MotorStorm Pacific Rift interview: https://www.psu.com/news/motorstorm-pacific-rift-interview
9. Seabrook Studios, "Fuel": https://medium.com/seabrook-studios/fuel-f95390bfd592
10. Speedway Motors, engine dimensions: https://www.speedwaymotors.com/the-toolbox/engines-that-fit-my-car-dimensions-for-common-engine-swaps/130014
11. Runevision, automatic smooth edges: https://blog.runevision.com/2017/01/the-quest-for-automatic-smooth-edges.html
12. three.js docs, ExtrudeGeometry, MeshStandardMaterial, Material (MIT): https://github.com/mrdoob/three.js/tree/dev/docs/pages
13. three.js BufferGeometryUtils: https://github.com/mrdoob/three.js/blob/dev/examples/jsm/utils/BufferGeometryUtils.js
14. Physically Based database: https://physicallybased.info/ (API: https://api.physicallybased.info/materials)
15. Adobe PBR Guide, part 2: https://www.adobe.com/learn/substance-3d-designer/web/the-pbr-guide-part-2
16. three.js migration guide and InstancedMesh docs: https://github.com/mrdoob/three.js/wiki/Migration-Guide
17. Chrome, WebGPU troubleshooting: https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips
