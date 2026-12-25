# BONE DRY: track, map and fuel-strategy design

Date: 2026-12-24. Units: metres, seconds, m/s. Axes: **+x east, +z south, +y up** (three.js). Map 1200 x 1200, origin at the centre.

Legend: **[S]** read in a source listed in section 11. **[S-snippet]** seen only in a search-result excerpt because the page would not load. **[SIM]** output of the script in section 10, which I ran. **[D]** my design decision, not playtested. Nothing here has been driven by a human yet: the sim is a point mass on the centreline, with no drift, traffic, jumps or human error.

## 1. Decisions in one table

| Item | Value |
|---|---|
| Lap | 2915 m closed Catmull-Rom loop, 31 control points, 8 zones, driven anticlockwise on the minimap |
| Lap time [SIM] | 67.0 s frugal, 64.2 s for a budgeted booster (flying laps without a stop) |
| Race | 3 laps, about 3 min 25 s |
| Speeds | drive 50, boost 59, limp 25, pit lane 20 |
| Tank | 100 units, everyone starts full |
| Burn per second | idle 0.15, throttle +0.62, boost +1.0 rising to +2.0 as heat fills |
| Boost heat | fills in 4 s, empties in 8 s, cuts out at 100 % until back to 25 % |
| Pump | 30 units/s, 0.6 s hose latch |
| Stop overhead [SIM] | 4.2 to 5.0 s before any fuel flows, plus the 0.6 s latch |
| Stations | 4, at s = 104, 1078, 1818, 2450; largest gap 974 m |
| Low-fuel lamp | 20 units |
| Result [SIM] | smart 202.6, moderate 205.1, always-boost 206.6, never-boost 209.1 s |

## 2. What the reference games teach

**Mario Kart.** Among the first 30 tracks on the mkleaderboards 150cc record list, times run from about 72 s (SNES Donut Plains 3) to 121 s (Toad Harbor) for a full time trial [S]. Those are normally three laps (my knowledge; the page does not say so), so 24 to 40 s per lap for experts. Our 65 s lap is long by that standard, so each lap needs about eight distinct events: hence eight zones averaging 8 s each.
- The mariowiki MK8 Deluxe stats page lists off-road top speed at 0.70 / 0.50 / 0.30 of normal for light / medium / heavy off-road, mini-turbo at about 1.055 to 1.15x and jump boost at 1.305 to 1.40x [S]. Our mud 0.60, water 0.70 and boost 1.18x sit in those ranges.
- A case study of one MK8 track (Bone-Dry Dunes) counts four path choices per lap without items, and an upper route only some kart weights can reach [S].

**SuperTuxKart track guide** (the most concrete public rule set I found) [S]:
- Lap of 40 to 70 s, sweet spot about 60 s.
- Alternative paths should differ by under 1 s, never more than 2 s; the slower path should be easier.
- A mandatory jump must be clearable by a slow novice; leave landing room after every jump.
- Road and off-road need contrasting colours; keep the inside of curves clear; obstacles must be visible before you reach them.
- Checkpoints must be nearly impossible to miss by accident.

**Track width** (Game Developer articles): each lane 1.6 car widths, so three cars fit across two lanes; shoulder 50 to 75 % of a car width; scale third-person tracks up by about 33 %; keep speed variation within about +/-30 %; put easier corners before a tight one; on-camber arcade corners [S].
- Applied to a 2.4 m wide car: lane 3.84 m, x1.33 = 5.1 m. So 14 m is about 3 lanes (canyon), 20 m is 4, 26 m is 5 (grid).

**F-Zero X.** One energy meter is both health and boost; boost normally unlocks on lap 2; recharge strips on the track refill it; GP races are 3 laps [S]. F-Zero 99 guides advise slowing on the strip when low [S]. *Take:* one meter with two uses is readable at a glance. *Do not take:* death at zero.

**Wipeout 3.** Shields recharge in a pit lane separate from the main course, and less time there means less recharge [S-snippet]. *Take:* the partial fill is the interesting decision, so fuel must flow continuously and the player must be free to leave early.

**Rocket Racing.** Turbo refills over time and faster while drifting; holding a drift too long puts you in the wall [S]. *Take:* our heat bar punishes long holds. Do not add free boost regeneration, it would delete the fuel game.

**Formula E Pit Boost.** A mandatory 34 s stop, 30 s of it charging, for 10 % (3.85 kWh), allowed only in a state-of-charge window of roughly 40 to 60 % [S]. *Take:* a forced stop with free timing still makes strategy. We force it through tank size, not a rule.

**IndyCar fuel saving.** A RACER worked example: flat out 0.74 gal and 60.0 s per lap; saving 0.54 gal and 60.2 s; stop costs 35 s; tank 18.5 gal [S-snippet]. Saving 27 % of fuel for 0.3 % of lap time wins when it removes a stop. Scott Dixon won St Louis on three stops against five for most rivals [S]. *Take:* **the stop count is the strategy.** Tune the tank so good driving removes one stop.

**Mad Max geography.** Fury Road's plot moves fortress, storm, canyon held by bikers, night swamp, salt flat, canyon again, fortress [S]. The 2015 game uses a dried seabed with oil rigs and dunes, a smoggy working refinery hub in the north, and one landmark per region [S-snippet]. *Take:* the order of moods (tight, industrial, wide open, soft, wet, high) and one skyline landmark per zone. Use only original names; do not copy place names, vehicles or logos.

## 3. The loop

`[x, y, z, width, surface, zone]`; build with `new THREE.CatmullRomCurve3(points, true, 'centripetal')`. Checked against three 0.188.0 (the version installed in the project) [SIM].

```js
export const CP = [
 [-177,6,307,26,'dirt','scrapyard'],
 [-74,6,312,26,'dirt','scrapyard'],
 [37,6,312,26,'dirt','scrapyard'],
 [140,6,299,24,'dirt','scrapyard'],
 [219,8,253,20,'dirt','canyon'],
 [265,12,186,16,'rock','canyon'],
 [232,17,116,14,'rock','canyon'],
 [265,22,46,14,'rock','canyon'],
 [326,25,-9,16,'rock','canyon'],
 [324,23,-93,18,'tar','refinery'],
 [251,19,-140,18,'tar','refinery'],
 [244,14,-219,18,'tar','refinery'],
 [186,8,-284,22,'tar','refinery'],
 [84,4,-302,40,'salt','salt'],
 [-37,3,-302,60,'salt','salt'],
 [-158,4,-296,50,'salt','salt'],
 [-265,8,-270,28,'sand','dunes'],
 [-316,14,-191,24,'sand','dunes'],
 [-279,12,-107,24,'sand','dunes'],
 [-200,7,-65,22,'sand','dunes'],
 [-107,1,-84,20,'mud','swamp'],
 [-19,-1,-107,20,'mud','swamp'],
 [65,0,-70,20,'dirt','swamp'],
 [79,-2,5,22,'dirt','lagoon'],
 [23,-3.5,79,26,'water','lagoon'],
 [-65,-1,98,22,'dirt','lagoon'],
 [-149,6,79,20,'dirt','overlook'],
 [-237,11,88,20,'dirt','overlook'],
 [-312,12,153,20,'dirt','overlook'],
 [-327,9,251,22,'dirt','scrapyard'],
 [-272,7,302,24,'dirt','scrapyard'],
];
```

Checks [SIM]: length 2915 m; centreline extent x -331..333, z -304..313, so there are about 250 m of scenery, cliffs and dust wall on every side; no two separate parts of the track come within 120 m edge to edge, so no zone can be cut into by accident; steepest grade 8.9 %.

If it feels cramped, scale x and z by 1.05 to 1.08 and re-run section 10. Do not add points.

### Zones

s is distance from control point 0. "Corner speed" is `sqrt(30 * minRadius)` on dirt, capped at 50.

| Zone | s range | Width | y | Min R / corner speed | Character | Landmark (visible from 400 m) |
|---|---|---|---|---|---|---|
| Scrapyard | 2700 to 370 (wraps) | 21-26 | 6-11 | 53 / 40 | grid, main straight, last corner | 60 m crane with swinging magnet |
| Canyon | 370-775 | 14-22 | 7-25 | 27 / 28 | tightest, climbing, blind walls | natural rock arch at s 610 |
| Refinery | 775-1130 | 17-31 | 24-6 | 29 / 29 | downhill, pipes, flame jets | three flare stacks, 70 m, emissive |
| Salt flat | 1130-1480 | 31-60 | 3-6 | 291 / flat out | widest and fastest | wrecked tanker ship half buried |
| Dunes | 1480-1865 | 21-39 | 4-14 | 55 / 41 | long sweeper with whoops | giant ribcage at s 1632 |
| Toxic swamp | 1865-2140 | 20-21 | -1-4 | 53 / 40 | mud, green fog | leaning radio mast |
| Lagoon | 2140-2410 | 21-26 | -3.5-2 | 72 / 47 | ford, planar reflection | half-sunk ferris wheel |
| Overlook | 2410-2700 | 20-21 | 2-12 | 96 / flat out | climb, vista over the grid | wind-turbine row |

Corner speed ignores surface grip. In the sim, mud is grip 0.70 / top speed 0.60, water 0.75 / 0.70, sand 0.88 / 0.92, salt 0.95 / 1.05, tar 1.05 / 1.03. Lose the canyon and refinery and the lap is flat out; they are the only places where braking beats boosting.

Water: put the plane at y = -3.0, so the ford is 0.5 m deep at control point 24. Mud should cover about 60 % of the width in the swamp with a dry 6 m line that weaves across it; the sim assumes full-width mud, so a clean driver will be a little faster than the figures here.

Readability rules: road at least 25 % darker or lighter than the ground beside it; tyre-stack chevrons 60 m before each corner under 35 m radius; pump signs 200 m before each station on the **left**, always; no fog denser than 150 m visibility on the racing line.

## 4. Ramps and air

Use game gravity **20 m/sÂ²**. Real 9.81 gives 2 to 3 s floats that overshoot the landing zones. Formula, launch angle a, lip height h: `vy = v*sin(a); t = (vy + sqrt(vy*vy + 2*g*h))/g; range = v*cos(a)*t`. Flat landing, no drag:

| Ramp (height / length) | Angle | 25 m/s limp | 40 m/s | 48 m/s | 59 m/s boost |
|---|---|---|---|---|---|
| Kicker 1.6 / 9 m | 10.1Â° | 0.67 s, 17 m | 0.88 s, 35 m | 1.00 s, 47 m | 1.17 s, 68 m |
| Ramp 3.2 / 14 m | 12.9Â° | 0.91 s, 22 m | 1.17 s, 45 m | 1.31 s, 61 m | 1.52 s, 88 m |
| Big 5 / 20 m | 14.0Â° | 1.07 s, 26 m | 1.34 s, 52 m | 1.50 s, 70 m | 1.72 s, 99 m |

| Ramp | Lip at s | Type | Why there |
|---|---|---|---|
| J1 Scrap kicker | 215 | kicker, right half of the road | teaches jumping on lap 1; lands by s 283 on the straight |
| J2 Salt launch | 1250 | big, 14 m wide in a 45 m road | the hero jump; boost lands at s 1349, next corner starts about s 1424 |
| J3 Dune whoops | 1590, 1625, 1660 | three 0.8 m rolls | rhythm; on a bend, so keep them small |
| J4 Overlook drop | 2500 | kicker | after station G4; boost lands at s 2568, before the bend at 2641 |
| J5 Broken pier | on shortcut C | kicker, **14 m gap** | limp speed still clears 17 m |

Rules [D]: ramps never fill the road, so a frugal or limping car can drive round. Any unavoidable gap is 14 m at most. Leave landing length = boost range + 60 m (about 1 s). In the air: throttle burn halves, boost thrust drops to 40 % but still burns full fuel, so boost **before** the lip, not after it. Clean landing (pitch and roll within 15Â°) gives +4 m/s for 0.8 s, free of fuel: this rewards air skill for frugal drivers too.

## 5. Shortcuts

Measured by swapping the control points and re-running a flying lap [SIM]. Base lap 67.04 s.

| Route | Swap in the CP list | No boost | Boosting through it | Risk |
|---|---|---|---|---|
| A Canyon ledge | CP 6 -> `[262,20,116]` w 9 | **-0.92 s** | -1.09 s | 9 m wide, no wall on the outside, 6 m fall back to the road (about 2 s lost) |
| C Broken pier | CP 23-24 -> `[58,-1,0]`, `[8,-1,66]` w 12 | **-0.95 s** | -1.50 s | planks, 14 m gap; a miss drops you in deep water |
| D Rib cut | CP 17-18 -> `[-292,12,-190]`, `[-262,10,-118]` w 14 | **-0.44 s** | -0.87 s | sand geysers, 3.5 s cycle |
| E Crusher alley | CP 28-29 -> `[-296,11,150]`, `[-303,8,235]` w 10 | **-0.26 s** | -0.59 s | car crusher, shut 1.6 s of every 5 s |

Boosting the matching main-road stretch instead gives: A -0.25, C -0.99, D -0.55, E -0.40 s. All four stay under the 1 s guideline without boost.

I tested soft-sand versions of D and E (top speed 0.58 to 0.80). Most were slower than the main road even with boost, so make these cuts **firm but dangerous**, not soft. A wrong turn onto open desert should use top speed 0.55: that is enough to stop corner cutting.

Lap validity: 12 ordered checkpoint gates about 240 m apart, each wide enough to span both main road and shortcut. Respawn at the last gate after 3 s stuck, upside down or in deep water.

## 6. Hazards

| Zone | Hazard | Motion | Hit cost | Fairness cue |
|---|---|---|---|---|
| Scrapyard | magnet crane drops a wreck | 9 s cycle, 1.5 s fall | spin, 1.2 s | growing shadow 1.5 s ahead |
| Canyon | boulder rolls across at s 690 | every 12 s | -60 % speed | dust and rumble 2 s ahead |
| Refinery | flame jets, alternating sides | 4 s cycle, 1.2 s on | -30 % speed | pilot light goes white 0.6 s ahead |
| Salt | two dust devils crossing | 10 m/s | pushes 4 m sideways | visible for the whole straight |
| Dunes | sand geysers | 3.5 s | small hop | bubbling sand |
| Swamp | tar bubbles, barrels | static, plus 2.5 s pops | -40 % speed | green glow |
| Lagoon | drifting wreck | 6 m sine, 8 s | solid | silhouette on bright water |
| Overlook | tumbleweed, falling turbine blade (lap 3 only) | once | blocks half the road | announced at the start of lap 3 |

Never place a hazard within 1.5 s (75 m) after a blind corner or in a ramp landing zone. Drive all cycles from the race clock, not `Math.random()`, so all four split-screen views agree and players can learn them.

## 7. Gas stations

| Station | s | Track centre (x, z) | Pump (x, y, z) | Job |
|---|---|---|---|---|
| G1 Scrapyard | 104 | -73, 312 | -73, 6.0, 290 | on the main straight: visible theatre for everyone |
| G2 Refinery gate | 1078 | 185, -284 | 176, 8.0, -266 | fill, then spend it on the salt flat |
| G3 Dune gate | 1818 | -199, -64 | -197, 7.0, -85 | cheapest stop (4.18 s); last fuel before the bog, the best boost zone |
| G4 Overlook | 2450 | -149, 78 | -150, 6.0, 98 | bail-out for people who overspent in the bog |

- Lane: 72 m long, 8 m wide, always on the driver's **left**, split from the road by a 1 m kerb. Three bays. Auto-limit to 20 m/s inside.
- Flow: enter bay, brake below 2 m/s, hose latches after 0.6 s, fuel flows at 30 units/s while the brake is held or no throttle is given. **Touch the throttle to leave at any moment.** This needs no extra button, so it works the same on keyboard, gamepad and phone.
- Bay taken: ghost overlap for the first 1.0 s, then the car behind is nudged to a free bay. Never let one player block another.
- Stop overhead from the sim: G1 4.95, G2 4.82, G3 4.18, G4 4.76 s.

Gaps [SIM]:

| From | Distance | Frugal burn, measured on lap 2 | Time lost if limping the whole gap (estimate: d/25 - d/43.4) |
|---|---|---|---|
| G1 to G2 | 974 m | 15.5 | 16.5 s |
| G2 to G3 | 740 m | 11.5 | 12.6 s |
| G3 to G4 | 632 m | 12.8 | 10.7 s |
| G4 to G1 | 568 m | 9.0 | 9.6 s |

The worst gap burns 15.5, so the lamp at 20 units makes an honest promise: **lamp on means you can reach the next pump from anywhere, if you stop boosting.**

## 8. Fuel maths

Per frame:

```js
// heat 0..1, lock = overheated
if (heat >= 1) lock = true; else if (lock && heat <= 0.25) lock = false;
const boosting = wantBoost && !lock && fuel > 0;
heat = clamp01(heat + (boosting ? dt / 4 : -dt / 8));
fuel -= dt * (0.15 + 0.62 * throttle + (boosting ? 1.0 * (1 + heat) : 0));
```

The `(1 + heat)` term is the requested "goes down faster and faster". Total burn while boosting climbs from 1.77 to 2.77 units/s, against 0.77 on plain throttle: 2.3x to 3.6x. The lockout caps an always-booster at about 34 % boost time (70 s of 206 s).

### When is boost worth it?

Boost saves `ds` seconds for `du` extra units. Fuel costs time to buy:

- inside a stop you are making anyway: `1/30 = 0.033 s per unit`
- if it forces one more stop: `(4.2 to 5.0 + 0.6)/100 + 0.033 = 0.08 to 0.09 s per unit`, and only if you use the whole extra tank

Marginal value of boosting one 100 m block, everything else unboosted [SIM]:

| Where | s saved per unit |
|---|---|
| Swamp 1900-2100 | 0.36, 0.23 |
| Lagoon 2200-2400 | 0.26, 0.19 |
| Dune exit 1800 | 0.18 |
| Grid straight 0 | 0.14 |
| Salt, overlook, rest of the main straight | 0.09 to 0.11 |
| Last corner 2700-2900 | 0.05 to 0.09 |
| Canyon and upper refinery 400-1000 | 0.03 to 0.09 |

So: boost **out of slow surfaces and slow corners**, then on straights; never in the canyon. Every block clears 0.033 except the canyon entry, but only the top ones clear 0.09. That is the technical game: spend one tank in the right 35 seconds.

### Result, 3 laps

Best legal stop plan found by exhaustive search over up to 3 stops [SIM]:

| Driver | Boost | Burn | Stops | Pumped | Time | Gap |
|---|---|---|---|---|---|---|
| Smart: 7 chosen 100 m blocks (0, 1, 18, 19, 22, 23, 29) | 34 s | 195 | 1 (L2 G3) | 98 | **202.6** | 0 |
| Moderate: 6 blocks (0, 18, 19, 20, 28, 29) | 26 s | 184 | 1 (L2 G3) | 87 | **205.1** | +2.5 |
| Always boost, ideal stops | 70 s | 253 | 2 (L2 G1, L2 G4) | 156 | **206.6** | +4.0 |
| Always boost, pits when the lamp is on | 69 s | 253 | 2 | 171 | 207.3 | +4.7 |
| Never boost | 0 | 150 | 1 (L2 G3) | 53 | **209.1** | +6.5 |
| Always boost, ignores the lamp, limps 22 s | - | - | 2 | 200 | 215.1 | +12.5 |
| Never boost, ignores the lamp, limps 41 s | 0 | - | 1 | 100 | 226.9 | +24.3 |

"Smart" is a hand-picked pattern. A hill-climb over all blocks ended at 202.8, so 202.6 is near the ceiling but not proven optimal. Everyone needs at least one stop, because even never-boost burns 150 of a 100 tank.

Bad discipline costs more than bad style: the same moderate driver pitting at a lazy "below 35" threshold stops twice and takes 212.2 s. That is the lesson the HUD should teach.

### Win rates

40,000 simulated races with invented noise: 1.5 % per-lap time noise, and a 10 to 20 % chance per lap of a 2.5 s crash, higher for heavy boosters. **The noise values are my assumption**, so read these as shape, not prediction.

| Field | Frugal | Moderate | Always | Smart |
|---|---|---|---|---|
| Three plain styles | 7 % | 67 % | 26 % | - |
| With a perfect planner | 1 % | 20 % | 6 % | 73 % |
| Always vs smart | - | - | 10 % | 90 % |
| Frugal vs always | 29 % | - | 71 % | - |

Frugal is viable but the weakest. Slipstream (section 9) is the intended help. If playtests show it still never wins, drop boost speed from 59 to 58 or raise boost burn to 1.3 (always-boost falls to 207.9).

### Sensitivity (never / moderate / always, time and stops)

| Change | Never | Moderate | Always |
|---|---|---|---|
| Baseline | 209.1 / 1 | 205.1 / 1 | 206.6 / 2 |
| Pump 20 | 210.0 / 1 | 206.6 / 1 | 209.2 / 2 |
| Pump 40 | 208.7 / 1 | 204.4 / 1 | 205.3 / 2 |
| Boost burn 0.8 | 209.1 / 1 | 204.5 / 1 | 205.9 / 2 |
| Boost burn 1.3 | 209.1 / 1 | 205.5 / 1 | 207.9 / 2 |
| Tank 85 | 209.6 / 1 | 210.1 / 2 | 212.4 / 3 |
| Tank 115 | 208.6 / 1 | 204.2 / 1 | 206.1 / 2 |
| Boost speed 64 | 209.1 / 1 | 202.8 / 1 | 205.6 / 2 |

**Tank size is the dangerous knob.** At 85, moderate needs a second stop and never-boost wins. Tune pump rate first, boost burn second, tank last.

Other race lengths: over 2 laps a frugal car burns 99, which removes the stop, so use a 66 tank. Over 5 laps burns are 246 / 317 / 406 (never / smart / always): keep the 100 tank, for at least 2 / 3 / 4 stops.

### Cars

Best time across six boost patterns [SIM]. Names are placeholders.

| Car | Drive / boost | Accel drive / boost | Grip | Tank | Burn change | Best | Suits |
|---|---|---|---|---|---|---|---|
| Mongrel | 50 / 59 | 16 / 22 | 30 | 100 | - | 202.6 | all-round |
| Roach | 49 / 57.5 | 19 / 26 | 33 | 90 | throttle 0.56 | 203.0 | canyon, frugal |
| Vulture | 50.5 / 62.5 | 15 / 22 | 29 | 105 | boost 1.15 | 202.0 | burst boosting |
| Hauler | 51.5 / 58 | 13 / 18 | 27.5 | 135 | throttle 0.74 | 204.9 | long fills, heavy rams |

Spread is 2.9 s (1.4 %). Hauler is slowest alone; its mass should pay that back in contact.

### Empty tank: limp mode

- Top speed 25 m/s, acceleration 8, no boost, no burn. Steering stays normal. The car never stops and is never eliminated.
- Sputter sound, black smoke, a "FUMES" banner, and an arrow with metres to the next pump.
- Relief: a jerry can (+12 units) spawns within 250 m ahead of a limping car, at most once per lap each. Anyone may take it. [D, not in the sim]
- A driver who never pits still finishes: 252.1 s without boost, 287.8 s with it.
- Race timeout: 60 s after the first **human** finishes, so nobody waits long.

### HUD

- Fuel bar with **a tick at the next pump** and **a tick at the finish**, both computed at frugal burn: `need = 50 * metres / 2915`. This turns the maths into a picture.
- At the pump show "FINISH" on the bar at the amount that is enough to reach the flag, so players leave early on purpose.
- Lamp and voice at 20 units. Heat as a ring round the boost icon. Phones show the same bar, plus a buzz at the lamp and on hose latch where the browser supports vibration.

## 9. Catch-up that feels fair

What sources say: Black Rock's *Pure* dropped rigid skill bands and simple rubber banding. Each AI has 0..1 skills and aims for a point ahead of or behind the player; the offset scales with distance and is capped (150 m in their figure). Target points move during the race, only over its first 80 %, and the modifier shrinks to 0 over the last 20 %. AI groups follow a script: close 0 m, advanced +500 to 0 m, middle +250 to -250 m, back 0 to -500 m [S]. Visible, sudden catch-up is what players call cheating [S].

For BONE DRY [D]:

```js
// AI only. progress 0..1 over the race; gap = aiDistance - targetDistance, metres
const target = bestHumanDistance + lerp(ai.startOffset, ai.endOffset, Math.min(1, progress / 0.8));
const fade = progress < 0.8 ? 1 : 1 - (progress - 0.8) / 0.2;
const push = clamp((target - ai.distance) / 150, -1, 1) * fade;
ai.skill = clamp01(ai.baseSkill + 0.15 * push);
```

1. Change **skill, not physics**. Skill drives corner speed (92 to 100 % of the limit), boost-block choice, reaction to hazards and stop timing. AI cars use the same top speed, tank, burn and pumps as humans.
2. Aim at the best human, not each one: with split screen, four targets fight each other.
3. Offsets for a grid of 8: rival +20 to 0 m; two leaders +150 to 0; two middle +60 to -80; the rest 0 to -200. (Smaller than Pure's, for a shorter race.)
4. **Humans get no hidden help.** Visible, earned help only:
   - Slipstream: within 18 m and 12Â° behind a car for 0.7 s gives +4 % top speed and **-25 % throttle burn**. It helps whoever is behind and suits frugal drivers. [not in the sim]
   - Jerry cans on alternative lines; bottom half of the field sees two more per lap.
   - Optional "party mode", on the menu and labelled: last place pumps 25 % faster.
5. AI stops: book G1 to G4 before the start from the plan search, spread so that no more than two AI cars use one station on the same lap.

AI planner: `need = burnPerMetre * metresToFlag + 3`. If the fuel left reaches the flag, never stop. Otherwise, at each station ask whether the next one is reachable with 5 units spare; if not, stop and add `min(tank - fuel, need - fuel)`. Then choose boost blocks from the value table until the budget is spent.

## 10. Reproduce it

Two files in one folder where `three` resolves. `track.mjs`:

```js
import { CatmullRomCurve3, Vector3 } from 'three';
// x east, z south, y up. [x, y, z, width, surface, zone]
// paste the CP array from section 3 here, with `export`
export function build(cp, step=2){
  const c=new CatmullRomCurve3(cp.map(p=>new Vector3(p[0],p[1],p[2])),true,'centripetal');
  c.arcLengthDivisions=3000; c.updateArcLengths();
  const L=c.getLength(), n=Math.round(L/step), P=[];
  for(let i=0;i<n;i++){ const u=i/n, p=c.getPointAt(u), t=c.getUtoTmapping(u)*cp.length, k=Math.floor(t)%cp.length, f=t-Math.floor(t), a=cp[k], b=cp[(k+1)%cp.length];
    P.push({s:u*L,x:p.x,y:p.y,z:p.z,w:a[3]+(b[3]-a[3])*f,surf:(f<.5?a:b)[4],zone:(f<.5?a:b)[5],k:t}); }
  const ds=L/n;
  for(let i=0;i<n;i++){ const h=4,a=P[(i-h+n)%n],b=P[i],d=P[(i+h)%n];
    const x1=b.x-a.x,z1=b.z-a.z,x2=d.x-b.x,z2=d.z-b.z; const cr=x1*z2-z1*x2, l1=Math.hypot(x1,z1),l2=Math.hypot(x2,z2),l3=Math.hypot(d.x-a.x,d.z-a.z);
    b.curv=2*cr/(l1*l2*l3); b.grade=(d.y-a.y)/(l1+l2); }
  return {P,L,ds,n,curve:c};
}
export function cpS(tr,cp){ return cp.map((_,i)=>tr.P.reduce((m,p)=>{const d=Math.abs(p.k-i);return d<m.d?{d,s:p.s}:m},{d:9e9}).s); }
```

`fuel-sim.mjs`:

```js
// BONE DRY fuel model. node fuel-sim.mjs   (needs ./track.mjs which exports build(CP))
import { CP, build, cpS } from './track.mjs';
export const T = build(CP), N = T.n, DS = T.ds, S = cpS(T, CP);
export const K = { vDrive:50, vBoost:59, aDrive:16, aBoost:22, drag:9, brake:28, grip:30, boostGrip:.95,
  tank:100, idle:.15, throttle:.62, boost:1.0, heatMax:1, heatUp:4, heatDown:8, unlock:.25,
  pump:30, latch:.6, pitV:20, pitHalf:36, limpV:25, limpA:8, mudRelief:.35 };
export const GRIP = { dirt:1, rock:1, tar:1.05, salt:.95, sand:.88, mud:.70, water:.75 };
export const TOP  = { dirt:1, rock:1, tar:1.03, salt:1.05, sand:.92, mud:.60, water:.70 };
export const STN = [S[1], S[12], S[19], S[26]];           // G1 scrapyard, G2 refinery, G3 dune gate, G4 overlook
const memo = new Map();
function limits(c, stops, g) {                             // corner + pit speed limits with backward braking pass
  const key = [stops, g, c.grip, c.brake, c.pitV, c.pitHalf].join('|'); if (memo.has(key)) return memo.get(key);
  const v = new Float64Array(N);
  for (let i = 0; i < N; i++) v[i] = Math.sqrt(g * c.grip * GRIP[T.P[i].surf] / Math.max(Math.abs(T.P[i].curv), 1e-4));
  for (const s of stops) { const k = Math.round(s / DS) % N, h = Math.round(c.pitHalf / DS);
    for (let j = -h; j <= h; j++) { const q = (k + j + N) % N; v[q] = Math.min(v[q], c.pitV); } v[k] = Math.min(v[k], 2); }
  for (let r = 0; r < 2; r++) for (let i = N - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % N] ** 2 + 2 * c.brake * DS));
  memo.set(key, v); return v;
}
// wantBoost(i, lap, fuel) ; pit(lap, stationIdx, fuel) -> litres to add, or 0 to drive past
export function race(wantBoost, pit, o = {}) {
  const c = { ...K, ...o.car }, laps = o.laps ?? 3, idx = STN.map(s => Math.round(s / DS) % N);
  let v = .1, t = 0, fuel = c.tank, burn = 0, heat = 0, lock = false, boostT = 0, limpT = 0, pumped = 0, stops = [], lapT = [], here = [], add = 0, at = -1;
  for (let l = 0; l < laps; l++) { const t0 = t;
    for (let i = 0; i < N; i++) {
      for (let q = 0; q < idx.length; q++) if (i === (idx[q] - 60 + N) % N) {   // decide ~120 m before
        const lap = l + (i > idx[q] ? 1 : 0); if (lap >= laps) continue; add = pit(lap, q, fuel); if (add > 0) { here = [STN[q]]; at = idx[q]; } }
      const p = T.P[i], dry = fuel <= 0; if (heat >= 1) lock = true; if (lock && heat <= c.unlock) lock = false;
      const b = !dry && !lock && wantBoost(i, l, fuel), k = TOP[p.surf], kk = b && k < 1 ? 1 - (1 - k) * (1 - c.mudRelief) : k;
      const top = dry ? c.limpV : (b ? c.vBoost : c.vDrive) * kk, A = dry ? c.limpA : b ? c.aBoost : c.aDrive;
      let a = v < top ? A * (1 - (v / top) ** 2) : -c.drag * (k < .8 ? 2.2 : 1); a -= 9.8 * .6 * p.grade;
      const cap = limits(c, here, b ? c.boostGrip : 1)[(i + 1) % N];
      let nv = Math.sqrt(Math.max(.25, v * v + 2 * a * DS)); if (nv > cap) nv = cap;
      const braking = cap < v - .05, on = b && !braking, dt = 2 * DS / (v + nv); t += dt; v = nv;
      if (on) { heat = Math.min(1, heat + dt / c.heatUp); boostT += dt; } else heat = Math.max(0, heat - dt / c.heatDown);
      if (dry) limpT += dt;
      const f = dt * (c.idle + (braking ? 0 : c.throttle) + (on ? c.boost * (1 + c.heatMax * heat) : 0));
      if (!dry) { fuel -= f; burn += f; }
      if (add > 0 && (i + 1) % N === at) { const got = Math.min(add, c.tank - Math.max(0, fuel)); fuel = Math.max(0, fuel) + got; pumped += got;
        t += c.latch + got / c.pump; stops.push([l + 1, 'G' + (STN.findIndex(s => s === here[0]) + 1), Math.round(got)]); add = 0; }
      if (at >= 0 && i === (at + Math.round(c.pitHalf / DS) + 2) % N) { here = []; at = -1; }
    } lapT.push(t - t0); }
  return { t, burn, boostT, limpT, pumped, stops, lapT, fuel };
}
export const BLK = 100, NB = Math.ceil(T.L / BLK);
export const mask = a => { const m = new Uint8Array(NB); a.forEach(k => m[k] = 1); return i => m[Math.floor(i * DS / BLK)] === 1; };
// Optimal plan for a boost pattern: list of [lap, station] ; last stop tops up only to what is needed
export function best(w, o = {}) { let bst = null; const slots = []; for (let l = 0; l < 3; l++) for (let q = 0; q < 4; q++) slots.push([l, q]);
  const run = pl => { let need = null, r;                    // two passes: full fills, then trim the last fill
      for (let pass = 0; pass < 2; pass++) { let k = 0; r = race(w, (l, q) => { const j = pl.findIndex(x => x[0] === l && x[1] === q); if (j < 0) return 0;
          return j === pl.length - 1 && need !== null ? Math.max(1, need) : 999; }, o);
        if (r.limpT > 0 || r.stops.length !== pl.length) return null; need = r.stops.at(-1)[2] - r.fuel + 3; }
      return r; };
  const rec = (from, pl) => { if (pl.length) { const r = run(pl); if (r) { if (!bst || r.t < bst.t) bst = { ...r, plan: pl }; return; } }
    if (pl.length < (o.max ?? 3)) for (let i = from; i < slots.length; i++) rec(i + 1, [...pl, slots[i]]); };
  rec(0, []); return bst; }
```

Usage:

```js
import { best, mask } from './fuel-sim.mjs';
const show = (n, r) => console.log(n, r.t.toFixed(1), JSON.stringify(r.stops), 'burn', r.burn.toFixed(0));
show('never', best(() => false));
show('moderate', best(mask([0, 18, 19, 20, 28, 29])));
show('smart', best(mask([0, 1, 18, 19, 22, 23, 29])));
show('always', best(() => true));
```

### Pitfalls

- `getPoint(t)` is not even in distance; use `getPointAt(u)`. Set `curve.arcLengthDivisions = 3000` and call `updateArcLengths()`: the default 200 means one sample per 15 m here.
- Bake the centreline to an array (2 m steps, 1457 samples) once. Do not call the curve per frame per car.
- For "where am I on the track", search only about +/-20 samples around the last index. A global nearest search can jump at the shortcuts.
- Width and surface belong to control points. Interpolate width with `getUtoTmapping(u) * points.length`, not with u.
- Test the wrap at s = 0. My first version silently never stopped at G1, because the pit decision happens 120 m earlier, on the previous lap.
- Burn fuel in the fixed physics step, not in the render loop, or split screen at a low frame rate changes the race.
- Re-run the sim after any change to grip, speed, tank or track. If real laps differ from 67 s by more than 5 %, scale the burn rates by `67 / measured` first.

## 11. Sources

Text and code here are my own. Sources were used for facts and ideas only; no code or assets were reused, so no licence obligations arise from them.

- three.js Curve and CatmullRomCurve3, via Context7: https://github.com/mrdoob/three.js/blob/dev/src/extras/core/Curve.js (MIT)
- SuperTuxKart track guide: https://supertuxkart.net/Making_Tracks:_Gameplay_Fundamentals
- Arcade track design, lane width: https://gamedeveloper.com/design/feature-the-fundamentals-of-arcade-style-racing-track-design
- Track design, pacing, scale, camber: https://gamedeveloper.com/design/a-rational-approach-to-racing-game-track-design
- Pure's AI balancing: https://gamedeveloper.com/design/the-pure-advantage-advanced-racing-game-ai
- Rubber banding: https://gamedeveloper.com/design/rubber-banding-as-a-design-requirement
- MK8 Deluxe statistics: https://mariowiki.com/Mario_Kart_8_Deluxe_in-game_statistics
- MK8 Deluxe records: http://www.mkleaderboards.com/mk8dx/world_records/standard
- MK8 Bone-Dry Dunes case study: https://zoe-pilgrim.itch.io/kokiri-forest-mario-kart-8-level-design/devlog/339569/mario-kart-8-case-study
- F-Zero X: https://en.wikipedia.org/wiki/F-Zero_X
- F-Zero 99 tips: https://www.nintendolife.com/guides/f-zero-99-tips-and-tricks-how-to-win-races-everything-you-need-to-know
- Wipeout 3 pit lane (snippet only): https://en.wikipedia.org/wiki/Wip3out
- Rocket Racing: https://www.ggrecon.com/guides/rocket-racing-mechanics-drift-turbo-and-more/
- Formula E Pit Boost: https://www.fiaformulae.com/en/news/872603/everything-you-need-to-grasp-about-pit-boost-in-formula-e
- IndyCar fuel numbers (snippet only, page returned HTTP 429): https://racer.com/2022/12/08/tech-download-indycar-fuel-saving-strategies/
- Dixon's stop counts: https://www.motorsport.com/indycar/news/indycar-fuel-saving-secrets-explained-science-dixon-magic/10513666/
- Fury Road plot: https://en.wikipedia.org/wiki/Mad_Max:_Fury_Road
- Mad Max 2015 regions (snippet only): https://gameinformer.com/b/features/archive/2015/03/27/mad-max-wasteland-lore-101

**Could not verify:** Mario Kart track widths or lengths in metres; exact boost cost or pit refill rates in any F-Zero game (the mutecity.org wiki would not load); Wipeout pit-lane lengths; real-world refuelling flow rates. I left those out rather than guess.
