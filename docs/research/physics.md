# BONE DRY: vehicle physics

Research and measured prototype, 2026-12-24. Builder-facing.

Evidence labels used below:
- **[SRC]** read in the project's own source file.
- **[MEAS]** measured in a Node prototype of the exact code in section 10, at 60 and 120 Hz.
- **[SUM]** read through a search or page summary, not the raw text.
- **[TUNE]** a starting value chosen by feel or arithmetic; nobody has driven it yet.

No one has played this. The numbers are stable and self-consistent; "fun" still needs a playtest.

## 1. Decisions

| Question | Decision |
|---|---|
| Engine | Hand-written kart model. No Rapier, no cannon-es. |
| Contact | **Kinematic contact**: 4 height samples fit a plane, the car is glued to it, and the visible suspension is cosmetic. Not 4 physical springs. |
| Tick | Fixed 120 Hz, max 6 ticks per rendered frame, render interpolates. 60 Hz also works. |
| Orientation | Yaw is a scalar, up is a vector. There is no roll or pitch state, so a car cannot flip. |
| Speed on a surface | A speed **cap** per surface that the car bleeds down to, not just more drag. |
| Top speed | 48 m/s (173 km/h), fuel boost 62.4 m/s, hard clamp 72 m/s |
| Gravity | 28 m/s2 (2.85 g) |
| Walls | Two circles (r 1.05 m, +/-1.1 m along the car) against segments; ramp faces are one-sided |
| Cost | 8 cars + 28 pair tests + 18 walls: about 0.10-0.19 ms per tick, so under 2.5% of one core at 120 Hz **[MEAS]** (excludes your real terrain noise function) |

## 2. Options compared

| | Rapier vehicle | cannon-es `RaycastVehicle` | Hand-written (chosen) |
|---|---|---|---|
| What it is | Port of Bullet's `btRaycastVehicle` **[SRC 1]** | Same family of algorithm **[SRC 2]** | About 120 lines, section 10 |
| Licence, version | Apache-2.0, 0.21.0 | MIT, 0.20.0, npm entry last touched 2022-08 | Ours |
| Unpacked npm size | 5.0 MB (`rapier3d`), 15.0 MB (`-compat`) | 0.77 MB | 0 |
| Tuning drift and mini-turbo | Indirect: friction slip, side stiffness | Indirect | Direct: turn radius and slip are parameters |
| Flip risk | Real; needs recovery code | Real | None by construction |
| Ramps and analytic terrain | Must be built as colliders | Must be built as colliders | Calls your height function |
| Determinism | Plain packages dropped `enhanced-determinism`; use `rapier3d-deterministic` across machines **[SRC 3]** | Not checked | Same engine and build: identical in test **[MEAS]** |

Why not Rapier here: the car needs to *disobey* rigid-body physics (hop, hold a drift angle, keep speed through kinks, never roll). Shipped projects show the work-arounds this costs:

- Rapier's defaults are `suspension_stiffness 5.88`, `compression 0.83`, `damping 0.88`, `friction_slip 10.5`, `max_suspension_force 6000`, `roll_influence 0.1` **[SRC 1]**. Its own comment warns that a large friction slip can flip the vehicle.
- Bruno Simon's folio-2025 (three.js + Rapier, MIT) uses stiffness 20/30/40, compression 10, relaxation 2.7, friction slip 0.9, side stiffness 3, and also has separate upside-down, stuck and flip-recovery systems **[SRC 4]**.
- pmndrs racing-game (cannon, MIT) uses force 1800, steer 0.3, `maxSpeed 88`, friction slip 1.5, rest length 0.35, stiffness 30, and `rollInfluence 0` to stop roll-over **[SRC 5]**.
- SuperTuxKart (Bullet) sets friction slip to 10,000,000 to switch tyre slip off, then implements skidding itself. It adds a downward impulse, a track-connection force and a self-righting torque **[SRC 6, 7]**.

Use Rapier only for loose props (tumbling barrels, wreckage), and never let props push back on the car simulation.

**Cheapest alternative:** Kenney's Starter-Kit-Racing (MIT) and mrdoob's three.js port roll a sphere (r 0.5, mass 1000, `gravityFactor 1.5`, linear cast) and lay the car model over it **[SRC 8, 9]**. It is good for a flat toy track. It gives you no real control over grip, drift or launch angle, so it does not fit this game.

## 3. What real kart racers do

**Mario Kart Wii**, from Kinoko, a C++ reimplementation **[SRC 10]**. Frames are 60 per second. To convert units, map a base speed of 80 units/frame to 48 m/s, so 1 unit = 1 cm. That mapping is mine **[TUNE]**.

| Rule | Source value | Meaning for us |
|---|---|---|
| Gravity | -1.3 u/frame2 | 46.8 m/s2 at 1 cm/unit. Heavy gravity is normal in this genre. |
| Mushroom | x1.4 speed, 90 frames, limit 115; hard limit 120 | 1.5 s |
| Mini-turbo | x1.2 speed | |
| Trick boost | x1.3 speed, 40/70/85 frames | 0.67 / 1.17 / 1.42 s |
| Drift charge | +2 per frame, +3 more if stick > 0.4; tiers at 270 then 300 | 0.9 s then +1.0 s steering in; 2.25 s then +2.5 s with neutral stick |
| Drift needs | speed > 55% of base | |
| Over the cap | soft limit falls 3 u/frame | Speed bleeds off, it does not snap |
| Wall hit | cap x 0.4 x (1 - head-on-ness) | A glance is cheap, a head-on hit is not |
| Air steering | full to 30 frames, zero by 70 | 0.5 s to 1.17 s |
| Air levelling | after 20 frames, up blends to world up at 3% per frame | about 1.8 per second |
| Nose up / down in air | gravity x0.8 / x1.2 | Lets the player trade hang time for an early landing |
| Trick input | buffered 14 frames; must start in the first 10 airborne frames | Forgiving window |
| Respawn | 110 frames lowering | 1.8 s |

**SuperTuxKart** **[SRC 6, 7]**:
- Physics runs at **120 fps**.
- Top speed is 25 m/s. Turn radius by speed is 2 m at 0, 7.5 at 10, 15 at 25, 30 at 45 m/s. Steering takes about 0.17-0.28 s per half.
- Skid tiers are at 1.0 s and 3.0 s, giving +4.5 and +6.5 m/s.
- Terrain is a max-speed fraction plus a fade time, and the speed cap is **removed in the air**.
- Auto-rescue triggers when roll > 60 degrees and speed < 3 m/s, or when 17 m below the track, or more than 25 m off the driving line.

**Real tyres**, for ordering only: peak friction is 0.80-0.90 on dry asphalt, 0.68 on dry earth, 0.60 on gravel. Car rolling resistance is 0.013 on asphalt, 0.05 on unpaved road, 0.30 on sand **[SUM 11]**. That source has no mud values. Real numbers would cap lateral grip near 9 m/s2, and this game needs about 60, so copy the *order* and not the values.

## 4. Starting constants [TUNE]

### Car

| Constant | Value | | Constant | Value |
|---|---|---|---|---|
| Top speed `vTop` | 48 m/s | | Wheelbase x track | 2.6 x 1.8 m |
| Engine accel `A0` | 17 m/s2 | | Steer attack / release | 7 / 11 per second |
| Floor accel `Amin` | 1.2 m/s2 | | Drift slip offset | 0.42 rad |
| Brake / reverse | 34 / 12 m/s2, reverse to 14 m/s | | Drift minimum speed | 50% of `vTop` |
| Fuel boost | cap x1.30, +16 m/s2 | | Hop | 3.8 m/s up (0.26 m, 0.27 s) |
| Mini-turbo | cap x1.18 for 0.6 s; x1.22 for 1.2 s; +12 m/s2 | | Mass | 1000 kg |
| Gravity | 28 m/s2 | | Extra downforce `stick` | 18 m/s2 |

Acceleration while on throttle and below the cap, with `x = v / cap`:

```
a = A0 * traction * (1 - x^2) + Amin        // Amin makes the cap reachable in finite time
```

Coasting deceleration is `roll + 0.05 v + 0.0009 v^2`. Slopes add `0.4 * g * sin(angle)`, because full gravity makes 28 m/s2 hills undriveable.

### Surfaces

`cap` and `trac` are fractions. `over` is how fast speed above the cap bleeds (per second). `k` is lateral grip rate (per second) and `aLat` its limit (m/s2).

| Surface | cap | trac | over | roll | k | aLat |
|---|---|---|---|---|---|---|
| Asphalt | 1.00 | 1.00 | 0.9 | 3.5 | 9.0 | 62 |
| Packed dirt | 0.96 | 0.92 | 1.0 | 4.0 | 7.0 | 54 |
| Loose sand | 0.78 | 0.70 | 1.3 | 6.0 | 4.5 | 36 |
| Mud | 0.52 | 0.55 | 2.4 | 9.0 | 5.0 | 26 |
| Shallow water | 0.62 | 0.60 | 2.0 | 7.0 | 4.0 | 28 |
| Oil | 1.00 | 0.25 | 0.2 | 0.5 | 0.8 | 7 |

Measured result **[MEAS, 120 Hz; 60 Hz agrees within about 3%]**:

| Surface | Top m/s | Boost top | Time to 50% / 95% | 48 m/s down to cap+5% | Coast to stop | Brake from 48 | Full-lock radius at top |
|---|---|---|---|---|---|---|---|
| Asphalt | 48.0 | 62.4 | 1.4 / 4.3 s | - | 10.0 s, 243 m | 1.4 s, 34 m | 46 m |
| Dirt | 46.1 | 60.8 | 1.5 / 4.4 s | - | 8.9 s, 213 m | 1.5 s, 35 m | 45 m |
| Sand | 37.4 | 53.5 | 1.6 / 4.5 s | 1.0 s | 5.8 s, 124 m | 1.6 s, 37 m | 45 m |
| Mud | 25.0 | 42.9 | 1.3 / 3.6 s | 1.0 s | 3.1 s, 50 m | 1.5 s, 28 m | 27 m |
| Water | 29.8 | 47.0 | 1.4 / 4.0 s | 1.0 s | 4.3 s, 78 m | 1.6 s, 33 m | 37 m |
| Oil | 48.0 | 62.4 | 4.7 / 12.1 s | - | 29 s | 2.5 s, 61 m | 398 m |

Boost softens the surface cap instead of ignoring it: `cap = vTop * (0.35 + 0.65 * surfaceCap) * 1.30`. Boosting across sand or mud is a real, expensive shortcut.

Sample the surface under all 4 wheels and average the constants if you want half-on, half-off edges. The prototype samples only the centre.

Deep water: above about 0.9 m, treat it as out of bounds after 0.7 s and respawn.

### What boost is worth, for the fuel designer [MEAS]

Extra distance over 10 s starting at top speed:

| Action | Asphalt | Sand |
|---|---|---|
| 1 s fuel boost | +12.3 m (0.26 s) | +11.7 m |
| 3 s fuel boost | +42.8 m (0.89 s) | +44.2 m |
| Mini-turbo 0.6 s | +3.5 m (0.07 s) | +2.5 m |
| Mini-turbo 1.2 s | +10.8 m (0.22 s) | +7.8 m |

Each second of boost buys **about 0.26-0.31 s**. A pit stop costing 6 s in total therefore has to be repaid by about 20-23 s of boost. If the boost between stops is well under that, boosting loses. Tune burn rate and pump time around this ratio. Mini-turbo should cost **no fuel**: it is the frugal driver's weapon.

### Different cars

Change only these, each by the range shown, and keep the total roughly even: `vTop` +/-5%, `A0` +/-20%, `k` and `aLat` +/-12%, drift charge rate +/-20%, mass 700-1600 kg (car-to-car hits only), fuel tank and burn +/-25%, `trac` on sand and mud +/-15%.

## 5. Steering, grip and drift

Yaw rate limit by speed (rad/s, linear between points): 0 at 0, 1.5 at 5, 1.9 at 15, 1.45 at 30, 1.05 at 48, 0.80 at 72 m/s.

**Clamp yaw rate by available grip.** This is the most important line in the model:

```
limit = 0.9 * aLat / max(8, speed)       // 1.05 * aLat while drifting
```

Without it the prototype spun out by itself. On sand, full lock went to a 48 degree slip and 22 m/s; with it, 10.5 degrees and 38 m/s **[MEAS]**.

Lateral velocity `u` decays exponentially, and its change is limited so a car can slide:

```
du = clamp(-u * (1 - exp(-k*dt)), -aLat*dt, +aLat*dt)
```

Plain friction would also eat forward speed in every corner. Give back 85% of the speed lost (`keep = 0.85`). Lower it to punish cornering.

**Drift** uses the same code. Grip acts along an axis rotated away from the nose by up to 0.42 rad, so the car travels sideways without a second physics mode.

| Drift stick | Radius on asphalt [MEAS] | Radius on dirt |
|---|---|---|
| Fully in | 36 m | 38 m |
| Neutral | 47 m | 44 m |
| Fully out | 86 m | 80 m |
| (No drift, full lock) | 46 m | 45 m |

The visible angle between nose and travel is about 27-34 degrees.

- Start: drift button, stick > 0.3, speed > 24 m/s. Direction is locked until release.
- Charge: 1.0 per second steering in, 0.4 otherwise. Tiers at **0.9** and **1.9**.
- Cancel with no reward: wall hit, or speed under 40% of top.
- The prototype cancels a drift when airborne. In the game, keep it through a hop or any air under 0.25 s, and buffer the button for 0.12 s so players can land into a drift.
- Phone steering is noisy: use a 0.08 deadzone and the curve `s = sign(s) * |s|^1.4`.

**Track design consequences:** make sweepers R >= 50 m, drift corners R 36-46 m, and put a braking zone before anything tighter. Road width 18-24 m suits 8 cars.

## 6. Ground contact, crests and bumps

Sample height at the 4 wheels. The mean is the ride height; front minus rear and right minus left give the slope and normal. Then:

1. If the car is on or in the ground, set `y` to the plane and remove velocity along the normal.
2. If it was grounded a moment ago, rescale the speed so a kink does not cost any. Otherwise a 20 degree kink takes 6%.
3. If the ground falls away, stay glued while the separation speed per tick is <= `(G + stick) * dt`. A ramp lip exceeds this hugely, so it launches with no special case.
4. Use the **true** contact normal for motion. A smoothed normal lags behind the slope, so the car would launch along an old angle. With the true normal, launch speed matched `v * sin(angle)` exactly **[MEAS]**. Smooth only the rendered body.

**Limit the curvature of the drivable terrain.** A car leaves the ground when `v^2 / R > G + stick = 46`:

| Speed | Crest radius below which the car takes off |
|---|---|
| 48 m/s | 50 m |
| 62 m/s | 84 m |

Checked: at 46 m/s it launched off R 40 m and stayed down at R 60 m **[MEAS]**.

For rolling noise of amplitude A and wavelength L, the limit is `A = 46 L^2 / (4 pi^2 v^2)`. At 48 m/s:

| Wavelength | 10 m | 20 m | 40 m | 80 m |
|---|---|---|---|---|
| Largest amplitude | 0.05 m | 0.20 m | 0.81 m | 3.2 m |

This matters more than any tuning value. With 0.1 m bumps 3-7 m apart the car was airborne 50% of the time **[MEAS]**. So the physics height function must contain only the smooth layers. Put ripples, stones and cracks in the normal map or in a render-only layer of 3 cm or less, and fake the rattle on the body mesh.

Physics and rendering must call **the same** height function for the large layers, or wheels will sink or float.

## 7. Jumps

With lip height `h` above the landing point and lip angle `a`:

```
vy  = v * sin(a)
T   = (vy + sqrt(vy^2 + 2*G*h)) / G
d   = v * cos(a) * T
```

The simulation matched the formula to 0.01 s in every case **[MEAS]**. Ramps below have an 8 m curved entry then a straight section, on flat ground:

| Lip angle | Ramp length | Speed at lip | Lip height | Air time | Distance | Landing impact |
|---|---|---|---|---|---|---|
| 10 | 22 m | 46 m/s | 3.0 m | 0.82 s | 37 m | 15 m/s |
| 15 | 20 m | 46 | 4.0 | 1.10 | 49 | 19 |
| 20 | 18 m | 45 | 4.7 | 1.35 | 58 | 22 |
| 25 | 18 m | 45 | 5.9 | 1.62 | 66 | 26 |
| 12 | 22 m | 60 (boost) | 3.6 | 1.12 | 66 | 19 |
| 15 | 20 m | 60 (boost) | 4.0 | 1.32 | 77 | 21 |
| 20 | 18 m | 60 (boost) | 4.6 | 1.66 | 93 | 26 |

- Use 10-12 degrees for flow jumps, 15-20 for showpieces, 25 as the limit.
- **Boost gate:** a 20 degree ramp carries 58 m normally and 93 m with boost, so a gap of about 70 m needs boost. Always give the short jump a safe, slower road.
- Always curve the ramp entry over about 8 m.
- Land on a slope facing down the track, near the expected distance. A flat landing keeps the most predictable timing.

**In the air:** no speed cap and no drag. Air yaw 1.0 rad/s, full until 0.5 s and zero by 1.17 s, with 35% of it also turning the velocity. Pitch input changes gravity by +/-15%. Level the car at 1.8 per second.

**Forgiveness rules [TUNE, partly from section 3]:**
- *Coyote:* accept throttle, hop and trick input for 0.10 s after leaving the ground. Gameplay counts as airborne only after 0.10 s.
- *Trick:* press within 0.23 s before or 0.17 s after take-off, and at least 0.6 s of air is required.
- *Landing boost:* clean landing with a trick gives x1.18 for 0.7 s, or 1.2 s if air time was over 1.3 s. No boost without a trick.
- *Landing impact:* under 12 m/s nothing; 12-22 squash, dust and a small shake; over 22 heavy shake and lose `2% per m/s above 22`, at most 15%. Never spin a car out on landing.

The visible squash is a damped spring that only the mesh reads: stiffness 320, damping 20, kicked by `min(8, impact/2)`, clamped to -0.35 / +0.25 m. It cannot destabilise the simulation.

## 8. Walls, ramps and other cars

**Walls.** Rocks are zero-length segments with a radius; barriers are segments. Push out fully, then:
- bounce 0.30 of the normal speed if it exceeds 6 m/s, otherwise 0 (this prevents buzzing);
- scale tangential speed by `1 - 0.25 * severity`, where severity is 1 for head-on;
- turn the nose toward the wall direction by at most 0.06 rad per contact.

Results from 48 m/s **[MEAS]**:

| Hit | Slowest | After 2 s |
|---|---|---|
| 10 degree glance | 44.8 | 47.7 m/s |
| 20 degree | 39.2 | 45.6 |
| 35 degree | 29.3 | 40.3 |
| Head-on | rebounds at 13.5 m/s | |

Use a grid (16 m cells) once there are more than about 100 segments.

**Ramps need two protections.** Both failures happened in the prototype:
- *Driving into the side or back teleported the car on top.* Pass the car's current `y` to the height function, and ignore a ramp whose surface is more than 0.7 m above it.
- *The back face blocked the car's own launch,* because the front circle reached it before the lip. Make ramp faces **one-sided** (skip if the circle is on the inner side), with the wall top 0.7 m below the ramp surface, and omit faces whose top would be at or below ground.

After both fixes, 720 approaches at 30, 46 and 62 m/s, across angles and offsets at 60 and 120 Hz, gave zero teleports **[MEAS]**.

**Cars.** Test 2 circles against 2 circles, skipping pairs more than 1.6 m apart in height. Separate by mass share at 50% per tick with 2 cm of slop. Impulse uses restitution 0.35 with closing speed after bounce limited to 26 m/s. Never add upward velocity or roll. SuperTuxKart shares this idea: its hit is a timed sideways shove scaled by mass and speed, limited to 0.8-1.25 before a ramming bonus, and it zeroes spin **[SRC 7]**. For a Mad Max feel, scale the shove on the slower car by 1.3 when the attacker is boosting **[TUNE]**.

## 9. Failure modes

| Problem | Cause | Fix |
|---|---|---|
| Tunnelling through terrain | none possible | `y` is clamped to a height function |
| Tunnelling through walls | travel per tick > car radius + wall radius | Keep the product `v*dt` under 1.15 m. At 72 m/s: 0.60 m at 120 Hz, but 1.2 m at 60 Hz, so at 60 Hz run walls in 2 sub-steps. No car passed a thin wall in 200 starts per case **[MEAS]** |
| Escaping the arena | corners, car pile-ups | 2 wall passes per tick, walls run **after** car-car. 8 cars, 10 simulated minutes, random input: 0 escapes, 0 NaN **[MEAS]** |
| Visual jitter | rendering raw ticks | Interpolate position, yaw (shortest arc) and up. The camera follows interpolated values too |
| Stationary creep | slope force on a stopped car | Zero speed when under 0.6 m/s, no throttle and slope < 0.35 |
| Buzzing on walls | bouncing at tiny speeds | No restitution under 6 m/s |
| Flipping | rigid-body torque | No roll or pitch state |
| NaN | `normalize` of zero, `0/0` slip, bad phone input | Clamp inputs and reject non-finite ones at the network edge; guard divisions with `max(8, speed)`; the guard below |
| Spiral of death | tab stall, slow frame | Clamp frame time, at most 6 ticks, drop the rest |
| Uneven behaviour with frame rate | `lerp(a, b, 0.1)` per frame | Always `1 - exp(-rate*dt)` |
| Desync in replays | `Math.random`, changing iteration order | Seeded RNG, fixed car order, store inputs per tick |

`Math.sin` and `Math.cos` may differ between browsers and platforms; Rapier's docs give the same warning **[SUM 12]**. The simulation runs on one laptop and phones only send inputs, so same-machine determinism is enough. Do not build cross-machine lockstep on this without your own trig.

Fixed-step loop, after Gaffer's "Fix Your Timestep" **[SUM 13]**; he clamps the frame at 0.25 s, which is too long for a racer:

```js
const DT = 1 / 120, MAX_TICKS = 6;
let acc = 0, last = performance.now();
function frame(now) {
  acc += Math.min((now - last) / 1000, 0.1); last = now;
  let n = 0;
  while (acc >= DT && n < MAX_TICKS) { savePrev(); tick(DT); acc -= DT; n++; }
  if (n === MAX_TICKS) acc = Math.min(acc, DT);     // drop time, never spiral
  render(Math.min(1, acc / DT));                    // blend prev -> current
  requestAnimationFrame(frame);
}
```

At 30 fps a frame needs 4 ticks, so 6 leaves headroom; under 20 fps the game slows down instead of stuttering.

**Tick order:** read inputs, step every car, fuel, car-car pairs, walls, NaN and out-of-bounds guard, checkpoints.

### Stuck and respawn [TUNE; section 3 shows the precedents]

| Trigger | Action |
|---|---|
| Any non-finite state | Respawn at once and log it |
| Below the kill height, or outside the map edge | Respawn after 0.4 s |
| In deep water | Respawn after 0.7 s |
| Throttle held, moved < 1.5 m in 2.5 s (not at a pump) | Offer "hold to reset"; an AI car resets by itself |
| Wrong way for 3 s | Warn only |
| Player holds reset for 0.6 s | Respawn |
| Out of fuel | **Not** a respawn. Limp at 25% of top speed so a station is always reachable |

Respawn at the last safe pose: save one every 0.5 s while all four wheels are on a normal surface, the car is moving forward, and no wall is within 3 m. Go back about 20 m along the racing line and slide sideways to a free slot (4 m clear of other cars). Face along the track, drop from 2 m, lock controls for 1.0 s, start at 12 m/s, and be untouchable for 2 s. Total cost is about 2.5-3 s. Keep fuel unchanged, or resetting becomes free fuel. Never move a car forward past a checkpoint.

```js
const ok = c => Number.isFinite(c.x + c.y + c.z + c.vx + c.vy + c.vz + c.yaw + c.nx + c.ny + c.nz);
if (!ok(c)) respawn(c, 'nan');       // the sum is non-finite if any term is; not yet run in the prototype
```

## 10. Reference code

Original code written for this file; no third-party code. This is the code that produced every **[MEAS]** number. It is terse on purpose: format it and add names when porting. Hop, tricks, fuel, landing penalty and respawn are **not** in it.

`world` provides `h(x, z, yHint)`, `surf(x, z)`, `segs` and optionally `lip(x, z)`. `inp` is `{t: throttle -1..1, s: steer (+ right), b: boost, d: drift, p: air pitch}`. Forward is `(sin yaw, 0, cos yaw)` with y up, and steering right lowers yaw.

```js
// kinematic-contact kart, tick = fixed dt. y up, fwd=(sin yaw,0,cos yaw), steer>0 = right
export const S = { // cap, traction, over(1/s bleed above cap), roll(m/s2), k(1/s), aLat(m/s2)
  asphalt:{cap:1.00,trac:1.00,over:0.9,roll:3.5,k:9.0,aLat:62},
  dirt:   {cap:0.96,trac:0.92,over:1.0,roll:4.0,k:7.0,aLat:54},
  sand:   {cap:0.78,trac:0.70,over:1.3,roll:6.0,k:4.5,aLat:36},
  mud:    {cap:0.52,trac:0.55,over:2.4,roll:9.0,k:5.0,aLat:26},
  water:  {cap:0.62,trac:0.60,over:2.0,roll:7.0,k:4.0,aLat:28},
  oil:    {cap:1.00,trac:0.25,over:0.2,roll:0.5,k:0.8,aLat:7},
};
export const C = { vTop:48, A0:17, Amin:1.2, brake:34, rev:12, lin:0.05,drag:0.0009, G:28, slope:0.4,
  boostMul:1.30, boostA:16, mtMul:1.18, mtA:12, vMax:72, vyMin:-55,
  wb:2.6, tr:1.8, r:1.05, off:1.1, mass:1000,
  steerIn:7, steerOut:11, stick:18, keep:0.85, driftMin:0.5, slip:0.42, hop:3.8 };
const W=[[0,0],[5,1.5],[15,1.9],[30,1.45],[48,1.05],[72,0.80]];
export function omega(v){ for(let i=1;i<W.length;i++) if(v<=W[i][0]){const a=W[i-1],b=W[i];return a[1]+(b[1]-a[1])*(v-a[0])/(b[0]-a[0]);} return .8; }
const cl=(x,a,b)=>x<a?a:x>b?b:x;
export function car(x=0,z=0,yaw=0){return{x,y:0,z,vx:0,vy:0,vz:0,yaw,nx:0,ny:1,nz:0,st:0,gr:true,air:0,lastAir:0,drift:0,ds:0,chg:0,mt:0,mtMul:1,impact:0,surf:'asphalt',susp:0,suspV:0};}
const E={x:0,y:0,z:0};
export function step(c,inp,w,dt){
  const t=inp.t,steer=inp.s; const rate=(Math.abs(steer)>Math.abs(c.st)&&steer*c.st>=0?C.steerIn:C.steerOut)*dt;
  c.st+=cl(steer-c.st,-rate,rate);
  if(c.mt>0)c.mt-=dt;
  // --- probe
  let sy=Math.sin(c.yaw),cy=Math.cos(c.yaw), hb=C.wb/2,ht=C.tr/2;
  const hint=c.y;
  const g=(a,b)=>w.h(c.x+sy*a-cy*b, c.z+cy*a+sy*b, hint);
  const s=w.surf(c.x,c.z), P=S[s]; c.surf=s;
  if(c.gr){
    const n=c; // tangent frame from the last contact normal
    let d=sy*n.nx+cy*n.nz; let fx=sy-n.nx*d,fy=-n.ny*d,fz=cy-n.nz*d; let l=1/Math.hypot(fx,fy,fz); fx*=l;fy*=l;fz*=l;
    let rx=fy*n.nz-fz*n.ny, ry=fz*n.nx-fx*n.nz, rz=fx*n.ny-fy*n.nx;
    let v=c.vx*fx+c.vy*fy+c.vz*fz; const spd=Math.hypot(c.vx,c.vy,c.vz);
    // drift state
    if(inp.d&&!c.drift&&Math.abs(c.st)>.3&&v>C.driftMin*C.vTop){c.drift=Math.sign(c.st);c.chg=0;}
    if(c.drift&&(!inp.d||v<.4*C.vTop)){ if(c.chg>=1.9){c.mt=1.2;c.mtMul=1.22}else if(c.chg>=.9){c.mt=.6;c.mtMul=C.mtMul} c.drift=0;c.chg=0;}
    if(c.drift)c.chg+=dt*(c.st*c.drift>.4?1:.4);
    c.ds+=(c.drift*C.slip-c.ds)*(1-Math.exp(-(c.drift?5:4)*dt));
    // yaw
    const om=c.drift? c.drift*(0.9+0.4*c.st*c.drift)*omega(Math.abs(v))/omega(48) : c.st*omega(Math.abs(v))*Math.sign(v||1);
    const lim=(c.drift?1.05:.9)*P.aLat/Math.max(8,spd); const omg=cl(om,-lim,lim); c.yaw-=omg*dt; c.om=omg;
    // recompute grip axis = yaw offset by drift slip (velocity lags heading)
    const gy=c.yaw+c.ds; sy=Math.sin(gy);cy=Math.cos(gy);
    d=sy*n.nx+cy*n.nz; fx=sy-n.nx*d;fy=-n.ny*d;fz=cy-n.nz*d;l=1/Math.hypot(fx,fy,fz);fx*=l;fy*=l;fz*=l;
    rx=fy*n.nz-fz*n.ny;ry=fz*n.nx-fx*n.nz;rz=fx*n.ny-fy*n.nx;
    v=c.vx*fx+c.vy*fy+c.vz*fz; let u=c.vx*rx+c.vy*ry+c.vz*rz;
    const sp0=Math.hypot(v,u);
    // lateral: exponential, clamped
    let du=-u*(1-Math.exp(-P.k*dt)); const m=P.aLat*(c.drift?1.2:1)*dt; du=cl(du,-m,m); u+=du;
    const sp1=Math.hypot(v,u); if(v>0&&sp1>1e-3) v+= (sp0-sp1)*C.keep;
    // longitudinal
    let cap=C.vTop*P.cap,A=C.A0*P.trac;
    const bo=inp.b&&t>0;
    if(bo){cap=C.vTop*(.35+P.cap*.65)*C.boostMul;A+=C.boostA;} else if(c.mt>0){cap*=c.mtMul;A+=C.mtA;}
    cap*=1-0.25*cl(fy,-.4,.4);
    if(t>0){ if(v<cap){const x=Math.max(0,v)/cap; v=Math.min(cap,v+t*(A*(1-x*x)+C.Amin)*dt);} }
    else if(t<0){ if(v>.5)v=Math.max(0,v-C.brake*Math.min(1,.4+P.trac*.6)*dt); else v=Math.max(-14*P.cap,v-C.rev*P.trac*dt); }
    else { const dec=(P.roll+C.lin*Math.abs(v)+C.drag*v*v)*dt; v=Math.abs(v)<=dec?0:v-Math.sign(v)*dec; }
    if(v>cap)v=Math.max(cap,v-(v-cap)*(1-Math.exp(-P.over*dt))-2*dt);
    v-=fy*C.G*C.slope*dt;
    if(t===0&&Math.abs(v)<.6&&Math.abs(fy)<.35)v=0;
    v=cl(v,-20,C.vMax);
    c.vx=fx*v+rx*u;c.vy=fy*v+ry*u;c.vz=fz*v+rz*u; c.v=v;c.u=u;
  } else {
    c.air+=dt; const k=cl(1-(c.air-.5)/.67,0,1);
    const om=c.st*1.0*k; c.yaw-=om*dt; // air yaw
    // rotate velocity by a fraction of it (air control)
    const a=om*.35*dt,ca=Math.cos(a),sa=Math.sin(a),vx=c.vx,vz=c.vz; c.vx=vx*ca-vz*sa;c.vz=vx*sa+vz*ca;
    c.vy=Math.max(C.vyMin,c.vy-C.G*(1-.15*(inp.p||0))*dt);
    const q=1-Math.exp(-1.8*dt); c.nx-=c.nx*q;c.nz-=c.nz*q;c.ny+=(1-c.ny)*q; const l=1/Math.hypot(c.nx,c.ny,c.nz);c.nx*=l;c.ny*=l;c.nz*=l;
    c.ds*=Math.exp(-4*dt);
  }

  c.x+=c.vx*dt;c.y+=c.vy*dt;c.z+=c.vz*dt;
  // --- contact: plane from 4 samples
  sy=Math.sin(c.yaw);cy=Math.cos(c.yaw);
  const a=g(hb,-ht),b=g(hb,ht),e=g(-hb,-ht),f=g(-hb,ht);
  const H=(a+b+e+f)/4, sf=(a+b-e-f)/(2*C.wb), sr=(b+f-a-e)/(2*C.tr);
  // normal = up - sf*fwd - sr*right
  let nx=-sf*sy+sr*cy, ny=1, nz=-sf*cy-sr*sy; let l=1/Math.hypot(nx,ny,nz);nx*=l;ny*=l;nz*=l;
  const gap=(c.y-H)*ny; let vn=c.vx*nx+c.vy*ny+c.vz*nz;
  let on=false;
  if(c.gr){ // stay glued unless ground falls away faster than (g+stick) can follow
    const lim=w.lip&&w.lip(c.x,c.z)?0:C.stick; 
    on = gap<=1e-4 || vn <= (C.G+lim)*dt && gap <= .25;
  } else on = gap<=0 && vn<=0;
  if(on){
    if(!c.gr&&c.air>.1){c.impact=-vn;c.lastAir=c.air;c.suspV-=Math.min(8,-vn*.5);}
    const s0=Math.hypot(c.vx,c.vy,c.vz);
    c.vx-=nx*vn;c.vy-=ny*vn;c.vz-=nz*vn;
    if(c.gr||c.air<.18){const s1=Math.hypot(c.vx,c.vy,c.vz); if(s1>.1&&Math.abs(vn)<s0*.57){const q=s0/s1;c.vx*=q;c.vy*=q;c.vz*=q;}}
    c.y=H; c.gr=true;c.air=0; c.nx=nx;c.ny=ny;c.nz=nz;
  } else { if(c.gr){c.gr=false;c.air=0;c.drift=0;} if(c.y<H)c.y=H; }
  // cosmetic suspension
  c.suspV+=(-c.susp*320-c.suspV*20)*dt;c.susp=cl(c.susp+c.suspV*dt,-.35,.25);
}
// circle obstacles / segments; two body circles
export function walls(c,w){
  let hit=0;
  for(let it=0;it<2;it++) for(const o of [C.off,-C.off]){
    const sx=Math.sin(c.yaw)*o,sz=Math.cos(c.yaw)*o;
    for(const s of w.segs){ if(c.y>s.top)continue; const px=c.x+sx,pz=c.z+sz,ex=s.bx-s.ax,ez=s.bz-s.az;
      const t=cl(((px-s.ax)*ex+(pz-s.az)*ez)/(ex*ex+ez*ez),0,1); let dx=px-s.ax-ex*t,dz=pz-s.az-ez*t; if(s.nx!==undefined&&dx*s.nx+dz*s.nz<0)continue; let d=Math.hypot(dx,dz); const R=C.r+s.r;
      if(d<R){ if(d<1e-6){dx=-c.vx;dz=-c.vz;d=Math.hypot(dx,dz)||1;} dx/=d;dz/=d; const pen=R-Math.min(d,R); c.x+=dx*pen;c.z+=dz*pen; hit=Math.max(hit,bounce(c,dx,dz,o)); } }
  } return hit; }
export function bounce(c,nx,nz,o){ const vn=c.vx*nx+c.vz*nz; if(vn>=0)return 0;
  const e=vn<-6?.30:0, sp=Math.hypot(c.vx,c.vz)||1, sev=-vn/sp;
  let tx=c.vx-nx*vn,tz=c.vz-nz*vn; const f=1-.25*sev; c.vx=tx*f-nx*vn*e;c.vz=tz*f-nz*vn*e;
  // yaw assist: turn nose toward the wall tangent when glancing
  if(sev<.7){const want=Math.atan2(tx,tz);let dy=want-c.yaw;dy-=Math.round(dy/6.283185307179586)*6.283185307179586;c.yaw+=cl(dy,-.06,.06);} c.drift=0; return -vn; }
export function pair(a,b){ let hit=0;
  if(Math.abs(a.y-b.y)>1.6)return 0;
  for(const oa of [C.off,-C.off])for(const ob of [C.off,-C.off]){
    let dx=a.x+Math.sin(a.yaw)*oa-b.x-Math.sin(b.yaw)*ob,dz=a.z+Math.cos(a.yaw)*oa-b.z-Math.cos(b.yaw)*ob;let d=Math.hypot(dx,dz);const R=2*C.r; if(d>=R)continue;
    if(d<1e-6){dx=1;dz=0;d=1;} dx/=d;dz/=d; const ia=1/(a.m||C.mass),ib=1/(b.m||C.mass),is=ia+ib; const p=Math.max(0,R-d-.02)*.5; a.x+=dx*p*ia/is;a.z+=dz*p*ia/is;b.x-=dx*p*ib/is;b.z-=dz*p*ib/is;
    const vn=(a.vx-b.vx)*dx+(a.vz-b.vz)*dz; if(vn<0){const j=Math.min(-vn*1.35,26)/is; a.vx+=dx*j*ia;a.vz+=dz*j*ia;b.vx-=dx*j*ib;b.vz-=dz*j*ib;hit=Math.max(hit,-vn);} }
  return hit;}
```

Ramps, with the `yHint` rule:

```js
export function rampH(r, x, z) {           // r: x, z, yaw, hw (half width), blend, len, m = tan(angle)
  const s = Math.sin(r.yaw), c = Math.cos(r.yaw), dx = x - r.x, dz = z - r.z;
  const a = dx * s + dz * c, b = dx * c - dz * s;
  if (a < 0 || a > r.len || Math.abs(b) > r.hw) return 0;
  return a < r.blend ? r.m * a * a / (2 * r.blend) : r.m * (a - r.blend / 2);
}
const STEP = 0.7;
export function groundAt(w, x, z, y) {
  const base = w.terrain(x, z); let h = base;
  for (const r of w.ramps) { const t = base + rampH(r, x, z); if (t > h && t <= y + STEP) h = t; }
  return h;
}
// Faces: back lip and both sides as segs {ax,az,bx,bz,r:0.1, top: rampTop-0.7, nx,nz: outward normal}.
// Split the sides into ~4 m pieces so `top` follows the slope. Drop pieces with top <= 0.
```

`top` is an absolute height: on real terrain add the terrain height.

## 11. Tests worth keeping

1. Top speed per surface within 1% of the table, and equal at 60 and 120 Hz.
2. Ramp air time within 0.02 s of the formula.
3. Full lock for 5 s on every surface: slip stays under 15 degrees.
4. Ten simulated minutes, 8 cars, random input: no NaN, no escape.
5. Ramp approached from front, side, back and edge: no upward jump over 0.5 m in a tick.
6. Same seed and inputs twice: identical final state.

## 12. Known gaps

- Nobody has driven it. Expect to tune gravity (24-34), drift slip (0.3-0.5) and `keep` first.
- One surface sample per car, not four.
- Cliffs: nothing stops a car climbing a steep face. A 40 degree slope was still climbed at 35 m/s **[MEAS]**. Surround cliffs with wall segments, or treat ground steeper than about 50 degrees as a wall.
- A car straddling the edge of a ramp entry can hit the start of the side face and stop dead **[MEAS]**. Flare the entry, or funnel cars with scrap barriers.
- Moving obstacles were not tested. Add their velocity to the bounce.
- Rapier and cannon-es were judged from source, not benchmarked.
- Mario Kart Wii per-vehicle top speeds and off-road factors live in game data files that Kinoko does not include, so none are quoted.

## 13. Sources and licences

Nothing was copied. Constants from others are quoted as reference facts.

1. Rapier vehicle controller, Apache-2.0: https://github.com/dimforge/rapier/blob/master/src/control/ray_cast_vehicle_controller.rs
2. cannon-es, MIT (partly read): https://github.com/pmndrs/cannon-es/blob/master/src/objects/RaycastVehicle.ts
3. rapier.js changelog on `-deterministic` packages: https://github.com/dimforge/rapier.js/blob/master/CHANGELOG.md
4. folio-2025, MIT: https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Physics/PhysicsVehicle.js
5. pmndrs racing-game, MIT: https://github.com/pmndrs/racing-game/blob/main/src/store.ts
6. SuperTuxKart tuning, GPL-3.0 code, **reference only, do not port**: https://github.com/supertuxkart/stk-code/blob/master/data/kart_characteristics.xml and `data/stk_config.xml`
7. SuperTuxKart code, same licence and rule: https://github.com/supertuxkart/stk-code (`src/karts/max_speed.cpp`, `src/karts/kart.cpp`, `src/physics/physics.cpp`, `src/physics/btKart.cpp`)
8. Kenney Starter-Kit-Racing (Godot), MIT: https://github.com/KenneyNL/Starter-Kit-Racing/blob/main/scripts/vehicle.gd
9. mrdoob three.js port, MIT, uses the crashcat engine (MIT, 0.0.6, very new): https://github.com/mrdoob/Starter-Kit-Racing
10. Kinoko, labelled MIT, but it re-creates Nintendo's game logic. **Read for ideas; do not port code or tables**: https://github.com/vabold/Kinoko (`source/game/kart/`)
11. Tyre values quoting Wong and Bosch: https://hpwizard.com/tire-friction-coefficient.html
12. Rapier determinism: https://rapier.rs/docs/user_guides/javascript/determinism
13. Fix Your Timestep: https://gafferongames.com/post/fix_your_timestep/

Looked at and not used: M / DRIVE (three.js + Rapier, no source linked in its post) https://discourse.threejs.org/t/96147
