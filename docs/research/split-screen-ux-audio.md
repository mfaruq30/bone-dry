# BONE DRY: split-screen UX, game feel, AI drivers and audio

Research and tested prototypes, 2026-12-24. Target: Chrome/Edge on a Windows 11 laptop (RTX 4060), three.js, 1-4 local players.

**How to read the claims.** `[S#]` = source in section 14. `[T]` = I ran it: Node 24 tests plus renders in headless Edge 159 and Chrome 159 on this laptop. `[D]` = design value I chose; tune it by playing. `[U]` = could not verify. All code here was written for this project; none is copied. **Nobody has listened to the audio yet:** I measured level, spectrum and CPU, not taste.

---

## 1. Decisions in one table

| Topic | Decision |
|---|---|
| Layout | 1P full. 2P left/right by default, top/bottom as a toggle. 3P quadrants with a live "war room" map in the fourth. 4P quadrants with a small shared map at the centre |
| FOV | Fix the *horizontal* angle per layout and derive the vertical one (section 2) |
| HUD hero | Fuel gauge carrying two marks: **NEXT PUMP** and **FINISH** |
| Camera | Smooth yaw and height in the car's frame; never damp world position |
| Shake | Rotation only, trauma squared, max about 1.2 deg, one comfort slider scales shake, FOV kick and landing dip |
| Rocket start | Press throttle at "1" (1.0 s before GO), +/-0.15 s perfect, more than 1.75 s early floods the engine |
| Items | Build jerrycan, oil slick, siphon harpoon; ether flask fourth. Skip spikes |
| Catch-up | No speed help for humans. Slipstream saves fuel. AI pace +/-4%, help fades to 0 over the last 20% of the race |
| AI | Pure pursuit on one racing line + lateral offset + 4 fuel personalities |
| Keyboard | P1 WASD + Space F G Q. P2 arrows + Enter / . ,  **Never Ctrl, Alt, Shift or Win** |
| Audio | One AudioWorklet runs all engines; everything else is native nodes and one-shots baked at load |
| Player colours | `#F0E442` yellow, `#FF4FA3` magenta, `#35D6E8` cyan, `#2B6BFF` blue, each with its own shape and number |

---

## 2. Split layouts

| Mode | Views at 1920x1080 | Aspect | Horizontal FOV target | Resulting vertical FOV `[T]` |
|---|---|---|---|---|
| 1P | 1920x1080 | 16:9 | 90 | 58.7 |
| 2P left/right | 960x1080 | 8:9 | 66 | 72.3 |
| 2P top/bottom | 1920x540 | 32:9 | 108 | 42.3 |
| 3P and 4P | 960x540 | 16:9 | 88 | 57.0 |

- `PerspectiveCamera.fov` in three.js is **vertical**. Reusing 58 deg everywhere gives 52 deg horizontal in 2P left/right (tunnel vision) and 126 deg in top/bottom (fisheye) `[T]`.
- **Why left/right for 2P `[D]`:** it matches where two people sit at one keyboard, and tall views keep jumps, dunes and landings on screen. Top/bottom shows more of the corner, so offer it in the pause menu.
- **3P fourth quadrant.** iRacing Arcade puts a large track map there [S1] (seen in a search extract; the page itself returned 403). I could not confirm what the Mario Kart games show `[U]`. MK8 Deluxe draws one shared map in the centre in split screen [S2].
- **War room content, top to bottom:** live map 60% of the height (all cars, pumps, mud, water); standings with a mini fuel bar per car; one line of event text ("P2 is pumping", "RUST is running dry"). It costs no 3D render. Fuel bars for everyone are the point: rivals can see who must stop.
- Give 3P players equal quadrants. Do not hand one player a double-width view.
- Gutters: 4 px near-black between views, plus a 3 px inner frame in the player's colour.
- Rendering: `setViewport` + `setScissor` + `setScissorTest(true)` per view, then `camera.aspect` and `updateProjectionMatrix()`, as in the official example [S3]. **Its y starts at the bottom**; the layout table below starts at the top, so flip it.
- Compute shared work once per frame (shadow map, animation, particle simulation), not once per view. Set `renderer.shadowMap.autoUpdate = false` and `needsUpdate = true` once per frame.
- A player who drops out keeps their view, driven by AI, with "PRESS TO REJOIN". Never re-flow the layout mid-race.

```js
for (const [i, [x, y, w, h]] of LAYOUTS[mode].entries()) {
  const px = Math.floor(x * W), pw = Math.floor(w * W), ph = Math.floor(h * H), py = H - Math.floor(y * H) - ph;
  renderer.setViewport(px, py, pw, ph); renderer.setScissor(px, py, pw, ph); renderer.setScissorTest(true);
  const c = cams[i]; c.aspect = pw / ph; c.fov = chase[i].fov; c.updateProjectionMatrix();
  renderer.render(scene, c);
}
```

---

## 3. HUD per view

Use one full-window 2D canvas over the WebGL canvas. Draw static art (gauge face, map base) once to offscreen canvases. Redraw dynamic parts at 30 Hz.

**Fuel gauge (hero).** Bottom corner on the screen's outer edge, mirrored for right-hand views, so centre and road stay clear. Diameter 24% of view height, minimum 130 px.

- A 240 deg sight-glass arc: bone above 40%, amber 40-20%, red below 20%. Fuel level is also a needle and a number, so colour is never the only signal.
- **NEXT PUMP mark:** `metresToNextPump * burn / avgSpeed`. Needle under this mark = you will not make it without a tow.
- **FINISH mark:** the same with `metresToFinish`, shown once it is 100 or less. Needle above it = "you never need to stop again; the rest is boost money".
- While boosting, the arc between the needle and its level at boost start glows and drains. This makes the cost of boost visible in one glance.
- Both marks assume **cruise** burn. Say so in the tutorial line: "Marks assume no boost".

| Element | Spec `[D]` |
|---|---|
| Position | Top outer corner, "2nd", 64 px at 1P, 44 px in quadrants |
| Lap | Next to position, "LAP 2/3", 26 px |
| Speed | Inside the gauge, number only; secondary |
| Next pump | Chip under the gauge: arrow + pump icon + "410 m". Arrow points along the **track**, not straight through a cliff. Within 250 m it becomes a world-space pillar of light over the lane |
| Low fuel | Under 20%, or under the NEXT PUMP mark: gauge pulses at 1.5 Hz, "LOW FUEL" beside it, engine coughs every 2-4 s |
| Empty | "RUNNING DRY", 45% speed limp, never a full stop |
| Wrong way | After 1.0 s with `dot(velocity, trackTangent) < -0.3` and speed over 5 m/s. Clear after 0.3 s. Big centre arrow + text |
| Item | One slot beside the gauge |
| Pumping | Gauge grows to 1.5x at centre, litres tick up, "RELEASE TO GO" |

- **Text size:** Xbox guidance sets a default minimum of 18 px on PC and 26 px on console at 1080p [S4]. Players sit back from a shared laptop, so use 26 px for anything read while driving and 20 px as the floor. Contrast 4.5:1 for normal text, 3:1 for large [S5]: put text on `#14100C` at 75% opacity, never straight on sand.
- **Flashing:** stay at or under 3 flashes per second [S6]. Our 1.5 Hz pulse passes. Lightning and explosions must respect it too, because four views can flash together.

**Minimap**

- North-up, fixed, track centred. Rotating maps are harder to share between players `[D]`.
- Bake the track ribbon once: 512x512 offscreen, 9 px dark stroke under a 5 px bone stroke. Pumps are square icons; mud brown, water blue hatch.
- Sizes: 1P 220 px, 2P 200 px centred on the seam at the bottom, 3P war room, 4P 170 px centred on the cross at 80% opacity.
- Dots: the player's shape in their colour, 14 px with a 2 px black outline. AI: 8 px grey.

---

## 4. Chase camera

**Main trap.** Exponential damping of a *world* position trails by `speed / k`. At 45 m/s with k = 8 that is 5.6 m of extra distance that changes with speed. Damp the yaw and the offsets instead, then rebuild the position from the car.

Use `1 - exp(-k*dt)`, not a constant lerp factor; it gives the same result at any frame rate [S7]. Measured: distance and FOV identical at 30, 60 and 144 fps; landing dip about 0.4 m at all three `[T]`.

| Parameter | Value `[D]` |
|---|---|
| Distance / height | 6.4 m / 2.5 m, plus up to 0.7 m with speed and 1.3 m with boost |
| Yaw rate k | 6.5 on the ground, 2.2 in the air |
| Vertical spring | 3.2 Hz critically damped, 1.6 Hz in the air |
| FOV kick | +7 deg at top speed (squared curve), +8 deg while boosting: 60 to 75 `[T]` |
| Boost FOV in / out | k = 9 / k = 3.5: hits fast, relaxes slowly |
| Landing | 12 m/s impact gives a 0.4 m dip and about 0.13 effective shake |
| Look-back | Instant cut, 180 deg. Never swing |

- **FOV works, strong blur does not.** A controlled study of 3D racing cameras found that wider geometric FOV significantly increases perceived speed, and that *strong* motion blur decreases it [S8] (abstract only; effect sizes not seen). Spend the budget on FOV, ground streaks and wind, and skip motion blur. That also saves four blur passes.
- **Shake:** keep `trauma` in 0..1, use its square, decay it linearly. Bevy's published example uses exponent 2 and is based on the GDC 2016 camera talk [S9, S10]. In 3D use rotational shake only, since translation can push the camera into walls [S11, a recap of that talk].
- **Trauma:** wall hit 0.35-0.6, car hit 0.25, landing `0.03 * vDown` capped at 0.55, explosion 0.6. Not for rolling, mud or boost: constant shake is the tiring kind.
- **Occlusion:** three height samples along the boom, lift only. A 6 m dune right behind the car lifts the camera to 9.6 m, clear of the crest `[T]`. For cliffs and arches add one ray against collision boxes and shorten the boom.
- **Comfort slider 0-100%** scales shake, FOV kick and landing dip together (`comfort` below). Xbox guidance: avoid shake, bob and blur or allow turning them off, and offer adjustable FOV [S12]. Store it per player; one person's setting must not affect another's view.

```js
// Chase camera. Smooth in the car's frame: damping a world position lags by v/k (45 m/s, k=8 -> 5.6 m).
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export function spring(s, target, f, z, dt) {            // semi-implicit, s = {x, v}; f in Hz, z = damping ratio
  const w = 2 * Math.PI * f, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * z * w * s.v) * h; s.x += s.v * h; }
  return s.x;
}
export class ChaseCam {
  constructor(o = {}) { this.o = { dist: 6.4, height: 2.5, look: 5, fov: 60, comfort: 1, ...o }; this.yaw = 0; this.back = 0; this.y = { x: 0, v: 0 }; this.kick = { x: 0, v: 0 }; this.fov = this.o.fov; this.trauma = 0; this.t = 0; this.pos = [0, 0, 0]; }
  hit(a) { this.trauma = Math.min(1, this.trauma + a); }
  land(vDown) { this.kick.v -= Math.min(22, vDown * 1.6) * this.o.comfort; this.hit(Math.min(0.55, vDown * 0.03)); }
  // car: {x,y,z,yaw (travel heading), speed01, boost, air, back}; groundAt(x,z) -> height
  update(car, groundAt, dt) {
    const { o } = this; this.t += dt;
    this.yaw += wrap(car.yaw - this.yaw) * (1 - Math.exp(-(car.air ? 2.2 : 6.5) * dt));   // swing out in corners, hold still in the air
    const yaw = this.yaw + (car.back ? Math.PI : 0);                                       // look-back is a cut, not a swing
    this.back = damp(this.back, (car.boost ? 1.3 : 0) + 0.7 * car.speed01, car.boost ? 7 : 3, dt);
    const d = o.dist + this.back, cx = car.x - Math.sin(yaw) * d, cz = car.z - Math.cos(yaw) * d;
    const base = spring(this.y, car.y, car.air ? 1.6 : 3.2, 1, dt);                        // vertical only: hides washboard bumps
    let cy = Math.min(car.y + 5, Math.max(car.y - 2, base)) + o.height + spring(this.kick, 0, 3.5, 0.55, dt);
    for (const k of [1, 0.66, 0.33]) {                                                     // three samples along the boom
      const g = groundAt(car.x + (cx - car.x) * k, car.z + (cz - car.z) * k) + 0.7, line = car.y + 1 + (cy - car.y - 1) * k;
      if (line < g) cy += (g - line) / k;
    }
    this.fov = damp(this.fov, o.fov + o.comfort * (7 * car.speed01 ** 2 + (car.boost ? 8 : 0)), car.boost ? 9 : 3.5, dt);
    this.trauma = Math.max(0, this.trauma - 1.5 * dt);
    const s = this.trauma ** 2 * o.comfort, n = f => Math.sin(this.t * f) * 0.6 + Math.sin(this.t * f * 1.73 + 1.3) * 0.4;
    this.pos = [cx, cy, cz];
    return { pos: this.pos, look: [car.x + Math.sin(yaw) * o.look, car.y + 1.2, car.z + Math.cos(yaw) * o.look], fov: this.fov, roll: s * 0.035 * n(61), pitch: s * 0.03 * n(53) };
  }
}
```

Apply it: `camera.position.fromArray(r.pos); camera.lookAt(...r.look); camera.rotateZ(r.roll); camera.rotateX(r.pitch); camera.fov = r.fov * layoutScale`. In this code yaw 0 faces +z and forward is `(sin yaw, cos yaw)`.

---

## 5. Countdown and rocket start

- Order: 4 s flyover, then 3 (t = -3), 2 (-2), 1 (-1), GO (0). Drum hit on each number, all drums on GO.
- Mario Kart 8 rewards accelerating around "2", and stalls the kart if you start too early [S13]. That page gives **no frame counts**, so the windows here are ours. We use "1" to be different and to leave time for people who read slowly.
- Fuel theme: early revving floods the engine. It costs 4 fuel and 1.1 s.
- Window is +/-150 ms because phones add Wi-Fi and touch delay. **Judge the phone's own press time**, converted with the clock offset, not its arrival time.
- Show a rev needle with a painted band per view, so the trick can be learned by looking.
- AI: draw its press time from a normal distribution, mean -1.0 s, sd 0.18 s for good drivers and 0.35 s for poor ones.

`rocketStart()` is in section 8.

---

## 6. Items

One slot. Fixed glowing crates on the track; no random roulette, so choices stay strategic.

| Item | Effect `[D]` | Why |
|---|---|---|
| **Jerrycan** (build 1st) | Instant +18 fuel on touch, uses no slot. 2-3 per lap, off the racing line. Returns after 12 s | A line choice: 0.4 s detour against 0.64 s of pumping |
| **Oil slick** (2nd) | Dropped behind. 3 m wide, lasts 20 s, grip x0.35 for 0.9 s, once per car | Good for the leader; cheap to build (decal + surface type) |
| **Siphon harpoon** (3rd) | Fires forward, 35 m, 12 deg assist. A cable steals 5 fuel/s for 3 s; both cars pull together. Victim escapes by braking or passing an obstacle | Attacks fuel, the real currency. Best against a full car just out of the pump |
| **Ether flask** (4th, optional) | 1.6 s boost that burns no fuel | Simple catch-up item. AI: use on a straight |

- **Skip:** spike drop (same decision as oil slick, with worse punishment), homing missile, anything that stops a car for more than 1 s.
- Crate content by **distance behind the leader**, not rank. MK8's own tables switch by distance from the front-runner [S14]. Within 60 m: oil 70%, harpoon 30%. 60-250 m: harpoon 50, oil 20, ether 30. Over 250 m: ether 70, harpoon 30.
- After any hit give 2 s of immunity, shown by a flicker of the outline (not of the whole car).

---

## 7. Catch-up rules

1. **Humans never get hidden speed.** The user's idea is that a careful driver can win. Invisible help would destroy that lesson.
2. **Slipstream is the honest catch-up.** Within 14 m and 2.2 m sideways for 0.6 s: +5% top speed and **-35% burn**. This rewards the saver, who tends to be behind.
3. Distance-weighted crates (above).
4. Dry cars limp at 45% speed, and a tow truck gives 15 fuel after 8 s at limp speed. Nobody sits out a race.
5. **AI only:** pace factor +/-4%, driven by distance to a *target point*, not to the player. Black Rock's *Pure* used this: AI groups aim at points +500 to -500 m around the player, adjustment is proportional up to 150 m, and help shrinks to zero over the last 20% of the race [S15]. The same article explains why classic speed rubber banding feels unfair.
6. Never give AI free fuel, faster pumps or teleports. Players will watch the war room.
7. With several humans, aim AI at the **median** human.

---

## 8. Fuel economy and rules module

### The balance formula

Let `U` = usable tank, `Bc` = cruise burn/s, `Bb` = boost burn/s, `k` = boost speed multiplier, `P` = pump rate, `Tpit` = fixed time lost by stopping (slow in, get going; pumping excluded).

- Extra fuel per boost second: `X = Bb - Bc*k`
- Race time gained by one tank spent on boost: `G = U/X * ((k-1) - X/P)`
- **`G > Tpit`: hotheads win. `G < Tpit`: savers win. `G = Tpit`: every plan ties and driving decides.**

With tank 100 (8 kept back), Bc 0.75, Bb 5.0, k 1.28, P 28: **X = 4.04, G = 3.09 s**. Boost burns 6.7x cruise. Race of 3 x 2400 m at 38 m/s, perfect play `[T]`:

| Tpit | 1 stop (10 s boost) | 2 (33 s) | 3 (56 s) | 4 (79 s) | Winner |
|---|---|---|---|---|---|
| 2.2 s | 192.1 | 191.2 | 190.3 | **189.4** | hothead |
| 3.2 s | **193.1** | 193.2 | 193.3 | 193.4 | tie |
| 4.2 s | **194.1** | 195.2 | 196.3 | 197.4 | saver by 3.3 s |

**Lining up with `physics.md`:** that document sets top speed 48 m/s and boost x1.30. With k = 1.30 and the same fuel numbers, X = 4.03 and **G = 3.57 s**. Use `boostMul: 1.30` in `FUEL` and aim for Tpit of about 4.0 s. The tables here were run at k = 1.28 and a 38 m/s race average. That document also ignores landings under 12 m/s, so call `cam.land(Math.max(0, vDown - 8))` to keep small hops calm.

**Target: Tpit about 0.4 s above G** (3.5 s at k = 1.28, 4.0 s at k = 1.30). Savers get a small edge on paper, boosters get overtakes and clear air. When the physics are final, measure real `Tpit` (drive a lap with a zero-litre stop, subtract a normal lap) and set `P` from the formula. If the physics document picks other numbers, keep the formula and change the numbers.

- `Tpit` is set by **station layout**: lane length, entry angle, exit angle. Changing one station moves the balance of the whole game.
- Player holds to fill and leaves any time. Two bays per station, plus slow open ground if both are taken.
- Two stations per lap, unevenly spaced (about 30% and 78%), so "this one or the next" is a real question.

### Module

```js
export const FUEL = { tank: 100, burn: 0.75, boostBurn: 5.0, boostMul: 1.28, pump: 28, pitLoss: 3.2, reserve: 8 };
export const LAYOUTS = {                       // [x, y, w, h] as window fractions, y from the top
  1: [[0, 0, 1, 1]],
  '2v': [[0, 0, .5, 1], [.5, 0, .5, 1]],
  '2h': [[0, 0, 1, .5], [0, .5, 1, .5]],
  3: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5]],      // [.5,.5] is the war room
  4: [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, .5, .5], [.5, .5, .5, .5]],
};
export const vFov = (hDeg, aspect, lo = 42, hi = 74) => Math.min(hi, Math.max(lo, 2 * Math.atan(Math.tan(hDeg * Math.PI / 360) / aspect) * 180 / Math.PI));
// pressedAt: seconds relative to GO (negative = before). null = not held at GO.
export function rocketStart(pressedAt) {
  if (pressedAt === null) return { kind: 'none', boost: 0, stall: 0, fuel: 0 };
  if (pressedAt < -1.75) return { kind: 'flooded', boost: 0, stall: 1.1, fuel: -4 };
  const e = Math.abs(pressedAt + 1);
  if (e <= 0.15) return { kind: 'perfect', boost: 1.4, stall: 0, fuel: 0 };
  if (e <= 0.45) return { kind: 'good', boost: 0.7, stall: 0, fuel: 0 };
  return { kind: 'ok', boost: 0, stall: 0, fuel: 0 };
}
// gap = metres the AI is behind (+) or ahead (-) of its target point; race = 0..1 progress of the best human
export function aiPace(gap, race, max = 0.04) {
  const taper = race < 0.8 ? 1 : Math.max(0, (1 - race) / 0.2);
  const x = Math.max(-1, Math.min(1, gap / 150));
  return 1 + max * x * (x > 0 ? taper : 1);                     // help fades out at the end, easing off does not
}
// AI fuel brain. All distances in metres. Cruise need is certain; boost is optional spending on top.
const cruise = (m, car, f) => m * f.burn / car.avgSpeed;
export const mayBoost = (car, toNext, toFinish, p, f = FUEL) =>          // governor: never boost away the fuel that reaches the next pump
  car.fuel > cruise(Math.min(toNext, toFinish), car, f) * (1 + p.margin) + p.margin * 20;
export const wantsPump = (car, toAfterNext, toFinish, p, f = FUEL) =>    // asked once, about 150 m before each station
  car.fuel < cruise(Math.min(toAfterNext, toFinish), car, f) * (1 + p.margin) + (toFinish > toAfterNext ? p.hunger * f.tank : 0);
export const fillTarget = (car, toFinish, p, f = FUEL) =>
  Math.max(car.fuel, Math.min(f.tank * p.fill, cruise(toFinish, car, f) * (1 + p.margin) + toFinish / car.avgSpeed * p.boost * f.boostBurn + 2));
export const PERSONA = {                        // boost = target share of race time; hunger = spare tank share it insists on
  camel:   { boost: 0.04, margin: 0.12, hunger: 0.00, fill: 1.0, skill: 0.985, draft: 0.9, aggro: 0.2 },
  trader:  { boost: 0.16, margin: 0.08, hunger: 0.10, fill: 1.0, skill: 0.980, draft: 0.6, aggro: 0.5 },
  furnace: { boost: 0.36, margin: 0.05, hunger: 0.40, fill: 1.0, skill: 0.972, draft: 0.2, aggro: 0.9 },
  gambler: { boost: 0.22, margin: 0.01, hunger: 0.00, fill: 0.7, skill: 0.982, draft: 0.5, aggro: 0.7 },
};
```

`t3` results: a car running these personas over the same 3 laps `[T]`. All finish within 1.9% and none runs dry.

| Persona | Time | Stops | Boost | Pumping |
|---|---|---|---|---|
| trader | 198.3 s | 3 | 46 s | 8.4 s |
| camel | 198.8 s | 2 | 12 s | 3.4 s |
| furnace | 200.9 s | 5 | 86 s | 14.1 s |
| gambler | 202.1 s | 5 | 62 s | 10.6 s |

**Pitfall found in testing:** without `mayBoost`, the gambler boosted past the point of return and limped for 74 s. Always run the governor. For drama let the gambler ignore it with 10% chance once per race.

---

## 9. AI drivers

Game AI Pro's racing chapter [S16] recommends layers (persona, strategy, tactics, control) with avoidance as a separate system; the same control interface for AI and human; skill mapped to a **narrow** band such as 98-99% of grip, because 1% adds up over laps; a slow "biorhythm" on skill (its example has a 100 s period) so drivers become briefly beatable; and hysteresis on state changes.

What to build:

1. **Line:** centre-line spline sampled every 4 m, then smoothed inside the usable width. Store `x, z, w`. Each station has a branch line that leaves and rejoins.
2. **Speed profile:** curvature limit, then a backward braking pass (`speedProfile`).
3. **Steering:** pure pursuit, look-ahead `6 + 0.45*v` m.
4. **Avoidance:** push the lateral offset away from cars 0-6 m ahead (further with closing speed), limited to the usable width. Fixed obstacles go in as fake cars with `dv = car.v`.
5. **Boost** only if `straight` is true, `mayBoost()` agrees and the persona's boost share is under target.
6. **States:** race, pit-in, pumping, pit-out, recover. Recover when progress is under 2 m in 2.5 s: reverse 1.2 s with opposite steer; second failure respawns on the line.
7. Think at 10 Hz, steer at 60 Hz, stagger cars across frames.

Test: 3 laps on a 3-lobed 130 m circuit at skill 0.9, 0.97 and 1.0 gave 94.9, 88.7 and 86.3 s, with at most 3.4 m from the centre line (pure pursuit cuts corners) `[T]`. Keep walls at least 5 m from the line, or shorten the look-ahead. The test used a simple bicycle model, not the final physics.

```js
// line: [{x,z,v,w}] every ~4 m; v = target speed from the backward pass, w = usable half width
export function speedProfile(p, { grip = 14, brake = 16, vmax = 45 } = {}) {
  const n = p.length, v = p.map((b, i) => { const a = p[(i - 2 + n) % n], c = p[(i + 2) % n];
    const A = Math.hypot(b.x - a.x, b.z - a.z), B = Math.hypot(c.x - b.x, c.z - b.z), C = Math.hypot(c.x - a.x, c.z - a.z);
    const k = 2 * Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / (A * B * C + 1e-6);      // Menger curvature
    return Math.min(vmax, Math.sqrt(grip / Math.max(k, 1e-4))); });
  for (let r = 0; r < 2; r++) for (let i = n - 1; i >= 0; i--) { const j = (i + 1) % n, ds = Math.hypot(p[j].x - p[i].x, p[j].z - p[i].z); v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * brake * ds)); }
  return v;
}
export function drive(car, line, prof, near, skill) {      // near: [{ds (m ahead), lat (m, + = right), dv}]
  const n = line.length; let best = 1e9, i = car.i;
  for (let k = -3; k < 10; k++) { const j = (car.i + k + n) % n, d = (line[j].x - car.x) ** 2 + (line[j].z - car.z) ** 2; if (d < best) { best = d; i = j; } }
  car.i = i;
  let push = 0; for (const o of near) if (o.ds > -4 && o.ds < 6 + 0.6 * Math.max(0, o.dv) && Math.abs(o.lat) < 2.6) push += (o.lat >= 0 ? -1 : 1) * (2.6 - Math.abs(o.lat)) * (1 - Math.max(0, o.ds) / 40);
  car.off += (Math.max(-line[i].w, Math.min(line[i].w, push * 1.6 + car.bias)) - car.off) * 0.08;
  const La = 6 + 0.45 * car.v, a = line[(i + Math.round(La / 4)) % n], b = line[(i + Math.round(La / 4) + 1) % n], h = Math.atan2(b.x - a.x, b.z - a.z);
  const tx = a.x + Math.cos(h) * car.off, tz = a.z - Math.sin(h) * car.off;             // right of the line = +off
  const al = Math.atan2(tx - car.x, tz - car.z) - car.yaw, e = Math.atan2(Math.sin(al), Math.cos(al));
  const steer = Math.max(-1, Math.min(1, Math.atan(2 * car.wheelbase * Math.sin(e) / La) / car.maxSteer));   // pure pursuit
  const want = prof[(i + Math.round(car.v * 0.12 / 4)) % n] * skill, dv = want - car.v;
  return { steer, throttle: dv > 0 ? Math.min(1, dv / 2) : 0, brake: dv < -1.5 ? Math.min(1, -dv / 6) : 0, straight: prof[(i + 12) % n] > 40 };
}
```

- **Skill 0.97 to 1.0 only**, multiplied by `aiPace()` and by `1 - 0.02*max(0, sin(2*pi*t/100 + seed))`. Difficulty: Easy 0.90, Normal 0.97, Hard 1.0.
- **Show the personality:** name, car and a two-word tag in the lobby and war room ("CAMEL, never thirsty"). The chapter makes the same point: traits matter only if players can see them [S16].
- Grid: 8 cars total. Fill humans + AI to 8, always with at least one camel and one furnace, so both strategies are visible in every race.

---

## 10. Results screen

Goal: the loser understands *why*. Three rows of content, in this order:

1. **Verdict sentence**, generated: "P2 won by 1.8 s. P1 boosted 41 s longer but spent 14 s more at the pump."
2. **Fuel ribbon per car:** x = race distance, height = fuel, bright where boosting, notch at each stop. All ribbons share one x axis, so stops line up. Sample fuel every 20 m: 360 points per car.
3. **Table:** time, best lap, fuel burned, boost seconds, **time won by boost**, stops, **time lost at pumps**, **net**, air time, fuel stolen.

```js
const wonByBoost = boostSec * (FUEL.boostMul - 1);     // seconds
const lostAtPumps = pumpingSec + stops * FUEL.pitLoss;
const net = wonByBoost - lostAtPumps;
```

Awards, one per player: Camel (least fuel), Furnace (most boost), Fumes (finished with the least left), Thief (most siphoned), Albatross (most air time). "Again" is the default button, and any player can press it.

---

## 11. Input

### Two players on one keyboard

| Action | P1 | P2 | `event.code` |
|---|---|---|---|
| Gas / brake | W / S | Up / Down | `KeyW KeyS ArrowUp ArrowDown` |
| Steer | A / D | Left / Right | `KeyA KeyD ArrowLeft ArrowRight` |
| Boost | Space | Enter | `Space Enter` |
| Drift / handbrake | F | / | `KeyF Slash` |
| Item | G | . | `KeyG Period` |
| Look back | Q | , | `KeyQ Comma` |
| Pause | Esc | Esc | `Escape` |

A solo keyboard player may use either set.

**Limits.** Many keyboards guarantee only two keys at once; three keys sharing a row and a column cannot be told apart, so the controller drops new presses [S17, S18]. "Anti-ghosting" may cover only some keys [S18]. Full-rollover boards on basic USB report six keys plus modifiers [S17]. Two players holding gas + steer + boost is **already six**. Which chords fail on this laptop is unknown `[U]`.

- **Auto-gas is on by default when two people share the keyboard.** Gas is held for you, S/Down brakes, and *tapping gas toggles coasting* so fuel saving still works. The worst case falls from six or eight keys to four.
- **Key test in the lobby:** "Both players: hold turn + boost". Light each key as it arrives. If one is missing, suggest a phone or gamepad for P2.
- Phones are the better P2 controller. Say so on the join screen.

**Never bind modifiers**

- `Ctrl`: P1 holds W. If P2's key is Ctrl, the browser sees Ctrl+W and closes the tab. Pages do not normally receive that shortcut [S19].
- `Shift`: five taps open the Sticky Keys prompt; holding right Shift for 8 s triggers Filter Keys [S20].
- `Alt`: Alt+Left goes back a page. `Win` opens Start.
- During a race add a `beforeunload` guard. `navigator.keyboard.lock()` can capture Esc and similar keys, but needs script-started fullscreen and, since Chrome 130, a permission prompt [S19]. Optional; do not depend on it.

**Code rules**

- Read `event.code`, not `event.key` (layout and Caps Lock safe). `preventDefault()` on every bound key, or arrows and Space scroll and `/` opens Firefox's quick find.
- Clear all keys on `blur` and `visibilitychange`. Otherwise a car drives itself after Alt+Tab.
- Ramp digital steering: 0 to 1 in 0.14 s, back in 0.09 s; reduce max steer with speed.

### Gamepad

Standard mapping indices from the W3C draft [S21]:

| Action | Input |
|---|---|
| Gas / brake | `buttons[7].value` / `buttons[6].value` |
| Steer | `axes[0]`; dead zone 0.12, then `sign(x)*abs(x)**1.5`; D-pad 14/15 as fallback |
| Boost / item / look back | 0 (bottom) / 2 (left) / 3 (top) |
| Drift | 5 (right shoulder) or 1 |
| Pause | 9 |

- Poll `navigator.getGamepads()` every frame; do not cache the objects. The list is empty until a button is pressed [S21], so show "press any button".
- Accept only `mapping === 'standard'`; otherwise offer a "press your gas button" remap.
- Rumble: `pad.vibrationActuator?.playEffect('dual-rumble', { duration, strongMagnitude, weakMagnitude })`. Landing 120 ms 0.7/0.3; hit 180 ms 1/0.6; boost 0.15 weak, refreshed every 200 ms. Scale by the comfort slider.

---

## 12. Accessibility

- **Colours.** I scored 495 four-colour sets under normal, protan, deutan and tritan vision (Machado matrices, Lab distance, includes distance to sand `#C8843C`) `[T]`. The chosen set scored best: closest pair 27, closest to sand 34. A common Okabe-Ito pick (yellow, sky, vermillion, purple) [S22] scored 21 and only **11** against sand, because vermillion melts into this desert.
- Magenta has the same luminance as sand (contrast 1.0), so **every coloured marker needs a dark outline**. Blue text on dark is only 4.2:1, so write text in bone white and use player colour for shapes and frames.
- **Second code:** P1 circle, P2 triangle, P3 square, P4 diamond, plus the number, on roof, map, HUD and phone.
- Settings per player: comfort 0-100%, FOV +/-10 deg, auto-gas, steering assist (blend 0-40% of the AI steer), HUD scale 100-200% (the guideline asks for 200% [S4]), hold/toggle boost.
- Global: flash reduction, music / effects / engine volume, mono audio.
- Every sound cue has a visual twin (low fuel, wrong way, harpoon lock).

---

## 13. Audio

### 13.1 Structure

`engines -> duck -> sum`, `music -> duck`, `fx, hits, ui -> sum`, then `sum -> high-pass 38 Hz -> limiter -> trim -> soft clip -> speakers`.

| Fact | Evidence |
|---|---|
| 8 engines + 4 full effect sets + music: 0.42 s to render 8 s, about **5% of one core**, on a quiet machine | `[T]` |
| The same scene while other jobs loaded the laptop: 1.8-2.9 s per 8 s; one unrelated scene once took 18.7 s | `[T]`: a starved CPU will glitch, so keep a quality switch |
| One engine voice: about 3 ms per second of sound in Node | `[T]` |
| Baking the kit and a drone string: 49 ms, 2.1 MB | `[T]` |
| AudioWorklet needs a secure context: HTTPS or localhost [S23] | The laptop must open `http://localhost:PORT`, **not** its LAN address |
| So phones on `http://192.168.x.x` get no AudioWorklet | Keep all game sound on the laptop |
| `DynamicsCompressorNode` adds make-up gain by itself and has a fixed 6 ms look-ahead [S24] | Measured +3.9 dB with our settings `[T]`; `trim` 0.64 cancels it |

Google's *Racer* dropped live synthesis for samples because of 2013-era phones [S25]. That does not apply here, given the numbers above. Its warning about narrow speakers does: keep the engine's body at 120-500 Hz with harmonics above, since laptop speakers play little under about 150 Hz `[U]`.

### 13.2 V8 engine

- Four-stroke V8: 4 firings per crank turn, so firing frequency = **rpm / 15** Hz. 900 rpm = 60 Hz, 4500 = 300 Hz, 7000 = 467 Hz.
- A cross-plane V8 fires evenly every 90 deg, but each *bank* fires at uneven 180-90-180-270 deg gaps, in an L/R order such as LRLLRLRR. Merging each bank in its own exhaust produces the burble [S26].
- So model **two pipes**, one per bank, with different lengths and levels. Half orders appear by themselves. At 2400 rpm the 1.5 and 2.5 orders sit at -15 and -19 dB beside the firing order at -14 dB `[T]`. A plain sawtooth cannot do that.
- Signal path: firing pulse, soft edge, noise scaled by load, delay line with inverted lossy feedback (the pipe), DC block, load-controlled low-pass, `tanh`.
- Overrun crackle: with load under 0.12 and rpm over 2600, firings randomly drop or jump.
- Prior art if you want a fuller physical model: Baldan et al. 2015 [S27], and two MIT-licensed programs, `Antonio-R1/engine-sound-generator` (JavaScript AudioWorklet) and `DasEtwas/enginesound` (Rust) [S28]. **Nothing here is taken from them.** Reusing their code means keeping the MIT notice.

`engine-core.js`

```js
// One cross-plane V8 voice. Pure DSP: runs in an AudioWorklet and in Node tests.
const BANK = [0, 1, 0, 0, 1, 0, 1, 1];           // L R L L R L R R -> 180-90-180-270 deg per bank
export class V8Voice {
  constructor(sr, { pipeA = 1.55, pipeB = 1.95, feedback = 0.62, burble = 0.35, seed = 1 } = {}) {
    this.sr = sr; this.fb = feedback; this.burble = burble; this.seed = seed;
    this.ph = 0; this.n = 0; this.rpm = 900; this.load = 0;
    this.tRpm = 900; this.tLoad = 0; this.gain = 0; this.tGain = 0; this.pan = 0; this.cut = 0;
    this.env = [0, 0]; this.smooth = [0, 0]; this.lpFb = [0, 0]; this.lp = 0; this.dc = 0; this.pdc = 0;
    this.line = [pipeA, pipeB].map(L => new Float32Array(Math.round(sr * 2 * L / 480))); // hot gas ~480 m/s
    this.pos = [0, 0];
  }
  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; }
  sample() {
    const sr = this.sr;
    this.rpm += (this.tRpm - this.rpm) * 0.0012;   // ~17 ms at 48 kHz: hides 60 Hz control steps
    this.load += (this.tLoad - this.load) * 0.0008;
    this.gain += (this.tGain - this.gain) * 0.0008;
    this.ph += this.rpm / 15 / sr;                 // 4 firings per rev => rpm/15 Hz
    if (this.ph >= 1) {
      this.ph -= 1; this.n = (this.n + 1) & 7;
      const miss = this.load < 0.12 && this.rpm > 2600 ? (this.rnd() > 0.55 ? 2.2 : 0.35) : 1; // overrun crackle
      const a = this.cut ? 0 : (0.30 + 0.70 * this.load) * miss * (1 + 0.10 * this.rnd());
      this.env[BANK[this.n]] += a;
    }
    const decay = Math.exp(-1 / (sr * (0.0012 + 3.2 / this.rpm))); // pulse shortens as revs rise
    const damp = 0.25 + 0.45 * this.load;          // brighter pipe under load
    let out = 0;
    for (let b = 0; b < 2; b++) {
      this.env[b] *= decay;
      this.smooth[b] += (this.env[b] - this.smooth[b]) * 0.18;             // soft valve edge
      const x = this.smooth[b] * (1 + (0.10 + 0.25 * this.load) * this.rnd());
      const line = this.line[b], p = this.pos[b];
      this.lpFb[b] += (line[p] - this.lpFb[b]) * damp;                     // wall loss
      const y = x - this.fb * this.lpFb[b];                                // open end inverts
      line[p] = y; this.pos[b] = p + 1 === line.length ? 0 : p + 1;
      out += y * (b ? 1 - this.burble : 1);        // unequal banks bring out the half orders
    }
    this.dc += (out - this.dc) * 0.002; out -= this.dc;                    // DC block ~15 Hz
    this.lp += (out - this.lp) * (0.10 + 0.40 * this.load);
    const v = Math.tanh(this.lp * (1.6 + 2.6 * this.load));
    return v * this.gain;
  }
}
```

`engine-worklet.js`

```js
import { V8Voice } from './engine-core.js';
class EngineBank extends AudioWorkletProcessor {
  constructor(o) {
    super();
    this.v = o.processorOptions.voices.map((c, i) => new V8Voice(sampleRate, { ...c, seed: 7919 * (i + 1) }));
    this.port.onmessage = e => {                   // Float32Array [rpm, load, gain, pan, cut] * voices
      const d = e.data;
      this.v.forEach((v, i) => { const k = i * 5;
        v.tRpm = Math.min(9000, Math.max(500, d[k])); v.tLoad = d[k + 1]; v.tGain = d[k + 2]; v.pan = d[k + 3]; v.cut = d[k + 4]; });
    };
  }
  process(_, [out]) {
    const L = out[0], R = out[1] || out[0];
    for (const v of this.v) {
      if (v.tGain < 1e-4 && v.gain < 1e-4) continue;
      const th = (v.pan + 1) * Math.PI / 4, gl = Math.cos(th), gr = Math.sin(th);
      for (let i = 0; i < L.length; i++) { const s = v.sample(); L[i] += s * gl; R[i] += s * gr; }
    }
    return true;
  }
}
registerProcessor('engine-bank', EngineBank);
```

Feed it once per frame. RPM is theatre, not physics:

```js
const G = [0, .16, .32, .52, .74, 1.06];                      // speed01 at each shift
function fakeRpm(s, st, { throttle, boost, air }, dt) {
  let g = st.gear;
  if (s > G[g + 1] && g < 4) { st.gear = ++g; st.cut = 0.09; }          // 90 ms ignition cut
  else if (g > 0 && s < G[g] - 0.04) st.gear = --g;                     // hysteresis stops gear hunting
  st.cut = Math.max(0, st.cut - dt);
  const f = Math.max(0, (s - G[g]) / (G[g + 1] - G[g])), low = g ? 3300 : 900;
  let rpm = low + (6700 - low) * f ** 0.9;
  if (air) rpm += 1400 * throttle; if (boost) rpm += 500;
  return { rpm: Math.min(7600, rpm), load: st.cut ? 0 : Math.max(0.05, throttle), cut: st.cut > 0 ? 1 : 0 };
}
```

Tested over a full speed-up and slow-down: 8 clean shifts, 900 to 6694 rpm, no hunting `[T]`. Per-car character:

| Car type | pipeA / pipeB (m) | burble | feedback | Sound |
|---|---|---|---|---|
| Heavy rig | 2.3 / 2.9 | 0.45 | 0.70 | Low, lumpy; cap rpm at 4800 |
| Muscle | 1.55 / 1.95 | 0.35 | 0.62 | Classic burble |
| Buggy | 0.9 / 1.05 | 0.15 | 0.50 | Raspy; rpm +15% |
| Interceptor | 1.2 / 1.7 | 0.30 | 0.66 | Hard mid-range; add blower whine (saw at 9x crank frequency, band-pass, -24 dB) |

### 13.3 Boost, tyres, wind, mud, water

One shared 2.5 s noise loop through filters. Levels at the output with slip 0.9: tarmac -26.4, sand -24.6, gravel -24.2, mud -24.8, water -22.5 dB RMS `[T]`.

```js
// Native-node layers for one car: boost, tyres, wind, mud/water. All share one noise buffer.
export const SURF = {          // [filter type, hz, Q, gain, grain Hz (0 = steady)]
  tarmac: ['bandpass', 1150, 5.0, 2.2, 0],
  sand:   ['bandpass',  620, 0.7, 1.4, 0],
  gravel: ['bandpass', 1900, 0.8, 0.9, 31],
  mud:    ['lowpass',   380, 1.2, 1.9, 9],
  water:  ['highpass', 1500, 0.5, 0.45, 14],
};
export class CarFx {
  constructor(ctx, noise, out) {
    this.ctx = ctx; this.surf = '';
    const src = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true, loopEnd: noise.duration });
    const mk = (type, frequency, Q) => { const f = new BiquadFilterNode(ctx, { type, frequency, Q }), g = new GainNode(ctx, { gain: 0 }); src.connect(f).connect(g); return { f, g }; };
    this.wind = mk('bandpass', 500, 0.6); this.wind.g.connect(out);
    this.tyre = mk('bandpass', 1000, 2); this.am = new GainNode(ctx, { gain: 1 }); this.tyre.g.connect(this.am).connect(out);
    this.lfo = new OscillatorNode(ctx, { type: 'square', frequency: 20 }); this.lfoG = new GainNode(ctx, { gain: 0 }); this.lfo.connect(this.lfoG).connect(this.am.gain); this.lfo.start();
    this.jet = mk('bandpass', 700, 0.9); this.jetDrive = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 4)) }); this.jet.g.connect(this.jetDrive).connect(out);
    this.sub = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 52 }); this.subG = new GainNode(ctx, { gain: 0 }); this.sub.connect(this.subG).connect(this.jetDrive); this.sub.start();
    src.start(0, Math.random() * noise.duration); this.src = src;
  }
  // speed 0..1, slip 0..1, surface key, boost bool, air bool
  set({ speed, slip, surface, boost, air }) {
    const t = this.ctx.currentTime, to = (p, v, k = 0.04) => p.setTargetAtTime(v, t, k), s = SURF[surface];
    if (surface !== this.surf) { this.surf = surface; this.tyre.f.type = s[0]; this.tyre.f.Q.value = s[2]; to(this.lfo.frequency, s[4] || 20); to(this.lfoG.gain, s[4] ? 0.45 : 0); }
    to(this.tyre.f.frequency, s[1] * (0.8 + 0.5 * speed));
    const roll = surface === 'tarmac' ? 0 : speed * 0.5;           // loose ground hisses even without slip
    to(this.tyre.g.gain, air ? 0 : s[3] * Math.max(roll, slip * slip) * Math.min(1, speed * 3), air ? 0.015 : 0.04);
    to(this.wind.f.frequency, 350 + 1100 * speed); to(this.wind.g.gain, 0.16 * speed * speed * (air ? 1.8 : 1));
    to(this.jet.f.frequency, boost ? 1500 : 500, boost ? 0.25 : 0.12);
    to(this.jet.g.gain, boost ? 0.55 : 0, boost ? 0.03 : 0.12); to(this.subG.gain, boost ? 0.35 : 0, boost ? 0.03 : 0.12);
  }
}
```

Use `setTargetAtTime`, not `.value =`, for gains and frequencies that change while sounding. (Filter type and Q switch at once on a surface change; the tyre gain is moving then, so it should pass unnoticed.) On boost start also play `kit.war` at 1.6x rate, on boost end a 60 ms noise puff.

### 13.4 One-shots

`war`, `tom`, `barrel`, `chain`, `crash`, `splash`, `tick`, `noise`, and `string(hz, sec)`. All peak at 0.9 with no NaN `[T]` (`noise` is a loop and peaks at 1.4).

- **Crash:** gain `min(1, impulse/12)`, rate 0.85-1.15 at random, at most one per car every 120 ms.
- **Splash:** gain from entry speed, rate 1.2 for small and 0.7 for big.
- **Pump:** `tick` for each unit of fuel (28 per second is a rattle, so play every second one), rate rising from 0.8 to 1.4 as the tank fills. You can *hear* when it is nearly full. Add a low-passed noise "glug" at 4 Hz.
- **Empty:** `barrel` at rate 0.6 and engine `cut` pulses.

```js
// Every one-shot is baked once at load into a mono Float32Array. No samples, no downloads.
export const rng = s => () => ((s = Math.imul(s ^ (s >>> 15), 1 | s) + 0x6D2B79F5 | 0), ((s ^ (s >>> 14)) >>> 0) / 2147483648 - 1);
export function bake(sr, sec, fn) {
  const a = new Float32Array(Math.ceil(sr * sec)); let pk = 1e-6;
  for (let i = 0; i < a.length; i++) { a[i] = fn(i / sr, i); pk = Math.max(pk, Math.abs(a[i])); }
  const f = Math.min(a.length, sr * 0.01 | 0);
  for (let i = 0; i < a.length; i++) a[i] *= 0.9 / pk;
  for (let i = 0; i < f; i++) a[a.length - 1 - i] *= i / f;               // never end on a step
  return a;
}
const lp = c => { let y = 0; return x => (y += (x - y) * c); };
export function makeKit(sr) {
  const TAU = Math.PI * 2, kit = {};
  { // WAR DRUM: pitch-dropping membrane + (0,1)(1,1)(2,1)(0,2) modes of a circular skin + stick
    const r = rng(11), f = lp(0.12), m = [[1, 1, 3.2], [1.594, .55, 5], [2.136, .35, 7], [2.296, .25, 8]], ph = [0, 0, 0, 0];
    kit.war = bake(sr, 1.4, t => { const base = 58 * (1 + 0.9 * Math.exp(-t * 28)); let s = 0;
      m.forEach(([k, a, d], i) => { ph[i] += TAU * base * k / sr; s += a * Math.sin(ph[i]) * Math.exp(-t * d); });
      return Math.tanh(1.8 * (s + 1.4 * f(r()) * Math.exp(-t * 60))); }); }
  { // TOM: same skin, higher and shorter
    const r = rng(12), f = lp(0.3), ph = [0, 0];
    kit.tom = bake(sr, 0.6, t => { const b = 104 * (1 + 0.5 * Math.exp(-t * 35));
      ph[0] += TAU * b / sr; ph[1] += TAU * b * 1.594 / sr;
      return Math.tanh(1.6 * ((Math.sin(ph[0]) + .5 * Math.sin(ph[1])) * Math.exp(-t * 9) + f(r()) * Math.exp(-t * 90))); }); }
  { // OIL DRUM: struck sheet metal, inharmonic partials
    const r = rng(13), p = [[211, 1, 9], [347, .8, 11], [529, .7, 12], [811, .5, 15], [1277, .35, 20], [2039, .2, 28]];
    kit.barrel = bake(sr, 0.7, t => { let s = 0; for (const [f, a, d] of p) s += a * Math.sin(TAU * f * t) * Math.exp(-t * d);
      return Math.tanh(1.5 * (s + r() * Math.exp(-t * 180))); }); }
  { // CHAIN: a burst of tiny bright ticks
    const r = rng(14); let e = 0, prev = 0;
    kit.chain = bake(sr, 0.16, t => { if (r() > 1 - 90 / sr * 2) e = 1; e *= 0.985; const n = r(), h = n - prev; prev = n; return h * (e + Math.exp(-t * 120)) * Math.exp(-t * 22); }); }
  { // CRASH: thump + crumple + ringing panel
    const r = rng(15), f = lp(0.22);
    kit.crash = bake(sr, 0.9, t => { const c = Math.exp(-t * 7) * (0.6 + 0.4 * Math.sign(Math.sin(TAU * (31 + 40 * t) * t)));
      return Math.tanh(2.2 * (1.2 * Math.sin(TAU * (70 - 30 * Math.min(1, t * 6)) * t) * Math.exp(-t * 12) + f(r()) * 1.6 * c
        + .25 * Math.sin(TAU * 743 * t) * Math.exp(-t * 10) + .2 * Math.sin(TAU * 1187 * t) * Math.exp(-t * 13))); }); }
  { // SPLASH: noise whose low-pass opens then closes
    const r = rng(16); let a = 0, b = 0;
    kit.splash = bake(sr, 0.9, t => { const c = 0.04 + 0.5 * Math.min(1, t * 25) * Math.exp(-t * 5), n = r();
      a += (n - a) * c; b += (a - b) * 0.02; return (a - b) * Math.min(1, t * 200) * Math.exp(-t * 4.5); }); }
  { // PUMP TICK: one litre on the counter
    kit.tick = bake(sr, 0.05, t => Math.sin(TAU * 1850 * t) * Math.exp(-t * 140) + .5 * Math.sin(TAU * 420 * t) * Math.exp(-t * 90)); }
  { // NOISE: 2.5 s loop shared by boost, skid, wind, mud and spray; ends cross-faded so the loop is seamless
    const r = rng(17), n = Math.round(sr * 2.5), x = Math.round(sr * 0.05), raw = Float32Array.from({ length: n + x }, () => r());
    for (let i = 0; i < x; i++) { const k = i / x; raw[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
    kit.noise = raw.slice(0, n); }
  { // DRONE: Karplus-Strong low E + fifth through a clipper, 2 bars, looped
    kit.string = (hz, sec) => { const r = rng(18), N = Math.round(sr / hz), d = Float32Array.from({ length: N }, () => r()); let p = 0;
      return bake(sr, sec, () => { const q = (p + 1) % N, y = d[p]; d[p] = 0.4985 * (d[p] + d[q]); p = q; return Math.tanh(3 * y); }); }; }
  return kit;
}
```

### 13.5 War-drum loop

Original pattern, 126 BPM, 4 bars of sixteenths. The big drum lands on steps 0, 4, 7, 8 and 11, which gives the lurch; bar 4 is the fill. The class below plays the four drum layers. **The drone and the octave doubling are not written yet.** Schedule against the audio clock with a 25 ms timer and look-ahead; the usual advice is 100 ms [S29]. I use 150 ms because four 3D views can stall the main thread.

| Level | When | Layers |
|---|---|---|
| 0 | Menu, countdown | War drum |
| 1 | Racing | + toms, oil drum |
| 2 | Last lap, or two humans within 30 m | + chain, drone (`string(41.2)` + `string(61.7)`, low-pass 900 Hz) |
| 3 | Final 400 m | + war drum doubled an octave up |

Change level only at a bar line (`step % 16 === 0`). When a player runs dry, low-pass the music at 400 Hz if there is one human; ignore it in split screen.

```js
// 16 steps per bar, 4 bars. Digits are velocity 0-9. Level = how hot the race is.
export const BPM = 126, STEPS = 64;
export const PATTERN = {
  war:    ['9...6..69..6....', '9...6..69..6..7.', '9...6..69..6....', '9..69..69.6.9.99'],
  tom:    ['..5...5...5.55..', '..5...5...5.5.56', '..5...5...5.55..', '5.55.55.5.556789'],
  barrel: ['....8.......8...', '....8.......8..4', '....8.......8...', '....8...8...8.8.'],
  chain:  ['5.3.5.3.5.3.5.3.', '5.3.5.3.5.3.5.35', '5.3.5.3.5.3.5.3.', '5.3.5.3.5.355555'],
};
export const LAYER = { war: 0, tom: 1, barrel: 1, chain: 2 };              // drone joins at level 2, doubled drums at 3
export class DrumLoop {
  constructor(ctx, bufs, out) { Object.assign(this, { ctx, bufs, out, step: 0, t: 0, level: 0, id: 0 }); }
  start() { this.t = this.ctx.currentTime + 0.1; this.step = 0; this.id = setInterval(() => this.pump(), 25); }
  stop() { clearInterval(this.id); }
  pump(horizon = 0.15) {
    const s16 = 60 / BPM / 4, now = this.ctx.currentTime;
    if (this.t < now - 0.2) { const k = Math.ceil((now - this.t) / s16); this.t += k * s16; this.step = (this.step + k) % STEPS; } // tab was asleep: skip, never burst
    while (this.t < now + horizon) { this.fire(this.step, this.t); this.step = (this.step + 1) % STEPS; this.t += s16; }
  }
  fire(step, t) {
    for (const k in PATTERN) {
      const v = +PATTERN[k][step >> 4][step & 15] || 0;
      if (!v || LAYER[k] > this.level) continue;
      const s = new AudioBufferSourceNode(this.ctx, { buffer: this.bufs[k], playbackRate: 1 + ((step * 7) % 5 - 2) * 0.006 });
      const g = new GainNode(this.ctx, { gain: (v / 9) ** 1.6 * (k === 'chain' ? 0.35 : 1) });
      s.connect(g).connect(this.out); s.start(Math.max(t, this.ctx.currentTime));
    }
  }
}
```

### 13.6 Mix for four players on one speaker

```js
export function makeMix(ctx) {
  const bus = g => { const n = new GainNode(ctx, { gain: g }); return n; };
  const engines = bus(0.30), fx = bus(0.42), hits = bus(0.70), music = bus(0.20), ui = bus(0.45), duck = bus(1), sum = bus(0.8);
  const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 38, Q: 0.7 });      // laptop speakers cannot play it, it only eats headroom
  const lim = new DynamicsCompressorNode(ctx, { threshold: -9, knee: 6, ratio: 14, attack: 0.002, release: 0.14 });
  const trim = bus(0.64);                                                                  // undoes the node's automatic make-up gain
  const clip = new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 1025 }, (_, i) => { const x = i / 512 - 1; return Math.abs(x) < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((Math.abs(x) - 0.8) / 0.18)); }), oversample: '2x' });
  engines.connect(duck); music.connect(duck); duck.connect(sum); fx.connect(sum); hits.connect(sum); ui.connect(sum);
  sum.connect(hp).connect(lim).connect(trim).connect(clip).connect(ctx.destination);
  const dip = (to = 0.5, hold = 0.12) => { const t = ctx.currentTime, g = duck.gain; g.cancelScheduledValues(t); g.setTargetAtTime(to, t, 0.01); g.setTargetAtTime(1, t + hold, 0.18); };
  return { engines, fx, hits, music, ui, dip, lim };
}
```

Measured at the output, 1 player `[T]`: engine -20.5 cruise and -17.5 at full load, -29.2 idle; tyres and wind -29.5; boost layer -14.8; music -19.6 dB RMS. Whole mix: idle -19.2, cruise -17.0, boost -14.5. Worst case (4 boosting, 4 AI, 4 crashes) -14.1 dB with a peak of 0.68, so nothing clips. **Boost is meant to be the loudest thing in the game.**

- Each human's engine and effects get gain `1/sqrt(N)`. Four players then measure within 0.2 dB of one.
- **Pan by screen column:** left views -0.45, right views +0.45, 1P centre. Players find their car by side and by engine type.
- World sounds: volume is the **maximum** over local cameras, never the sum. Falloff `1/(1 + (d/12)^2)`, silent past 120 m.
- AI engines: only the nearest 4 to any human, gain 0.25 x falloff. Fake Doppler by multiplying rpm by `clamp(343/(343 - closingSpeed), 0.85, 1.18)`.
- Voice cap: 12 one-shots. Drop the quietest first. Same sound within 40 ms: play once, 2 dB louder.
- `mix.dip()` on crashes and GO ducks engines and music.
- Personal cues (low fuel, wrong way, item ready) are short, panned hard to that view (+/-0.8), at a different pitch per player: 440, 523, 587, 659 Hz.

### 13.7 Autoplay unlock

- A context made before a user gesture starts `suspended`; call `resume()` in the gesture [S30]. Confirmed: `suspended` on load in Edge `[T]`.
- Gestures that count: `keydown` (not Esc or browser shortcuts), `mousedown`, mouse `pointerdown`, touch `pointerup`, `touchend` [S31]. **Gamepad buttons are not on the list, and a tap on a phone happens in another browser.** If everyone joins by phone, the laptop stays silent.
- So the first laptop screen is a gate, "PRESS ANY KEY TO START THE ENGINES", *before* the QR code. That same press can request fullscreen.
- If the state is still not `running` when a race starts, show a "click for sound" badge.

```js
const ctx = new AudioContext({ latencyHint: 'interactive' });
const unlock = () => ctx.resume().then(() => { if (ctx.state === 'running') for (const e of EV) removeEventListener(e, unlock); });
const EV = ['keydown', 'pointerup', 'mousedown']; for (const e of EV) addEventListener(e, unlock);
document.addEventListener('visibilitychange', () => document.hidden ? ctx.suspend() : ctx.resume());
```

### 13.8 Audio pitfalls

- Load the worklet as a real file with a JavaScript MIME type. `import` inside it works in Edge and Chrome `[T]`.
- One worklet for all engines, not one per car. Return `true` from `process()`.
- `outputChannelCount: [2]` is needed for stereo.
- Send control data in one `Float32Array` per frame. SharedArrayBuffer needs cross-origin isolation headers and is not worth it.
- Use `ctx.sampleRate` when baking; do not assume 48000.
- Timers slow down in hidden tabs. `DrumLoop.pump` skips missed steps instead of playing them in a burst.

---

## 14. Sources

- S1 Traxion, iRacing Arcade split-screen test: https://traxion.gg/iracing-arcade-local-splitscreen-tested-ahead-of-summer-launch/ (search extract only)
- S2 Super Mario Wiki, MK8 Deluxe revision: https://mariowiki.com/Special:MobileDiff/4204448 (search extract only)
- S3 three.js multiple views example (MIT): https://github.com/mrdoob/three.js/blob/dev/examples/webgl_multiple_views.html
- S4 Xbox guideline 101, text: https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/101
- S5 Xbox guideline 102, contrast: https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/102 (search extract only)
- S6 WCAG three flashes: https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html
- S7 Rory Driscoll, frame-rate independent damping: https://www.rorydriscoll.com/2016/03/07/frame-rate-independent-damping-using-lerp/
- S8 Holm, Skovhus, Kraus 2017: https://doi.org/10.1007/978-3-319-55834-9_14 (abstract via search)
- S9 Bevy screen shake example (constants cited only): https://github.com/bevyengine/bevy/blob/main/examples/camera/2d_screen_shake.rs
- S10 Eiserloh, GDC 2016: https://gdcvault.com/play/1023146/Math-for-Game-Programmers-Juicing (not watched)
- S11 Recap of that talk: https://blogs.jccc.edu/dpatter/2016/03/15 (search extract only)
- S12 Xbox guideline 117, motion: https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/117
- S13 Super Mario Wiki, Rocket Start: https://www.mariowiki.com/Rocket_Start
- S14 MK8 item distributions: https://www.mariowiki.com/Mario_Kart_8_item_probability_distributions
- S15 The Pure Advantage: https://gamedeveloper.com/design/the-pure-advantage-advanced-racing-game-ai
- S16 Game AI Pro ch. 38: https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf
- S17 Rollover, blocking, ghosting: https://deskthority.net/wiki/Rollover,_blocking_and_ghosting
- S18 Microsoft Applied Sciences: https://www.microsoft.com/applied-sciences/projects/anti-ghosting
- S19 Keyboard Lock: https://developer.chrome.com/docs/capabilities/web-apis/keyboard-lock and https://groups.google.com/a/chromium.org/g/blink-dev/c/wlRDnLbyVlk (second: search extract only)
- S20 Sticky and Filter Keys: https://www.howtogeek.com/739764/how-to-turn-off-sticky-keys-on-windows-10/ and https://www.groovypost.com/howto/turn-off-filter-keys-on-windows/ (search extracts only)
- S21 W3C Gamepad: https://w3c.github.io/gamepad/
- S22 Okabe-Ito / Wong 2011: https://doi.org/10.1038/nmeth.1618 (hex values via search)
- S23 MDN AudioWorklet: https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet
- S24 Web Audio spec: https://webaudio.github.io/web-audio-api/
- S25 The Sounds of Racer: https://web.dev/case-studies/racer-sound
- S26 Crossplane V8: https://en.wikipedia.org/wiki/Crossplane
- S27 Baldan et al. 2015: https://core.ac.uk/download/53578982.pdf (abstract via search; PDF download failed)
- S28 https://github.com/Antonio-R1/engine-sound-generator and https://github.com/DasEtwas/enginesound (both MIT per the GitHub API)
- S29 A tale of two clocks: https://web.dev/articles/audio-scheduling
- S30 Chrome autoplay and Web Audio: https://developer.chrome.com/blog/web-audio-autoplay
- S31 HTML spec, user activation: https://html.spec.whatwg.org/multipage/interaction.html
- Related design precedent: F-Zero X spends one energy meter on both health and boost, refilled on track strips: https://en.wikipedia.org/wiki/F-Zero_X

## 15. Not verified: check before relying on it

1. How the audio **sounds**. Listen on the laptop's own speakers first, then tune `burble`, `feedback`, `SURF`.
2. Which key chords this laptop drops. Run the lobby key test.
3. Real `Tpit`, station spacing and AI times with the final physics and track.
4. Comfort values with real people, especially four views at once.
5. Audio glitches while the GPU and CPU are busy with four views. If they occur, use `latencyHint: 'balanced'` and drop AI voices to 2.
6. Item values, slipstream values and HUD sizes are design guesses.
