# World builders' guide

Read `docs/CONTRACT.md` first, then this. The lead owns `sim/track.js`, `sim/terrain.js`, `sim/noise.js`, `tools/mapview.mjs`, both `zones/index.js` files and `sim/zones/common.js`. Do not edit those.

## The loop

`createTrack()` in `sim/track.js`: 2915 m, sampled every 2 m. `track.at(s, lat, route)` gives a pose (`x, y, z, yaw, hw, curv, grade, zone`); `lat` is metres to the RIGHT of the centre line, the driver's left is negative. `track.locate(x, z, hint)` goes the other way.

| Zone | s from | s to | Width | Notes |
|---|---|---|---|---|
| scrapyard | 2692 | 364 (wraps) | 24-26 | start line at s = 160, grid behind it; station 0 at s 104 (left); rejoin of the `crusher` alley at about s 2815 |
| canyon | 364 | 777 | 16-20 | tight and climbing, shortcut `ledge` s 498-646 |
| refinery | 777 | 1130 | 18-30 | downhill esses, station 1 at s 1078 (left) |
| salt | 1130 | 1480 | 40-60 | flat out, hero ramp with its lip at s 1250 |
| dunes | 1480 | 1867 | 22-28 | long left bend, shortcut `ribcut` s 1540-1752 on the inside, station 2 at s 1818 (left) |
| swamp | 1867 | 2136 | 20 | mud road with a weaving dry line (`dryLine(s)` in `sim/zones/swamp.js`) |
| lagoon | 2136 | 2407 | 20-26 | ford at about s 2255-2300 (water plane y = -3), shortcut `pier` s 2103-2359 with a 14 m gap over deep water |
| overlook | 2407 | 2692 | 20 | climb with a view, station 3 at s 2450 (left), `crusher` alley starts at s 2545 |

`node tools/mapview.mjs shots/map-yourzone.png yourzone` bakes the terrain and draws your zone from above (red lines are cliffs that act as walls, yellow are ramp faces). It also prints checks: nothing may be on the road by accident.

## The two files per zone

**`public/js/sim/zones/<zone>.js`**: shape of the ground and everything that touches the simulation. Pure JS, no three. A starter version exists; improve it.

```js
export default {
  id, shoulder: 22,                 // metres over which the road blends into your ground (number or (q) => number)
  ground(x, z, q) => y,             // natural ground. Must be smooth. Add rim(x, z) from common.js, it closes the map
  surface(x, z, q, road) => id,     // SURF id, or -1 for the default. `road` is the road's own surface id here, or -1 off the road
  build(ctx) => { props, ramps, walls, segs, hazards, pickups }
}
// q: { d: metres beyond the road edge (0 on it), base: smooth local base height, s, lat, side: -1|1, hw, roadY, route }
//    d and base are smooth everywhere. s, lat, side and roadY jump far from the road, so only use them near it.
// ctx: { track, terrain, rng(), at(s, lat, shortcutId?), height(x, z), edge(x, z), noise2, fbm, ridge }
props:   [{ kind, x, z, y?, yaw, scale, r /* collision radius, 0 = none */, top /* height above ground */, ... your own fields }]
ramps:   [{ s /* where the LIP is */, lat, hw, len, angle /* degrees */, blend, kind, route? }]
walls:   [{ s0, s1, side: 'L'|'R', off, top, kind, route? }]      // barrier that follows the road edge
segs:    [{ ax, az, bx, bz, r, top /* absolute y */, nx?, nz? }]  // free wall pieces
pickups: [{ kind: 'jerrycan' | 'crate', s, lat, route? }]
hazards: [HazardDef]                                              // see below
```

Terrain rules: the drivable part must be smooth (a bump of wavelength 20 m may be at most 0.4 m high, 40 m at most 1.2 m). Ground steeper than 40 degrees automatically becomes a wall, so cliffs need no colliders. The off-road strip should be drivable for about 25-40 m except where the zone is meant to be walled in. Ramps and props never fill the road: a car must always be able to drive round. Nothing solid within 75 m after a blind corner or in a landing zone (a normal jump off a 20 degree ramp flies about 58 m, a boosted one about 93 m). Keep the station lane (left side, s +-50 m, 14 m wide) and the AI line clear: solid props stay at least 1.5 m outside the road edge unless they are a deliberate, visible obstacle on the road with at least 7 m free beside it.

**`public/js/world/zones/<zone>.js`**: what it looks like.

```js
export default {
  id,
  build(ctx) => { group: THREE.Group, update(dt, race) }
}
// ctx: { track, terrain, props /* your sim props with y filled in */, hazards /* your defs */, ramps, walls, at, height, edge, rng, kit /* cars/kit.js */, mat /* render/materials.js */ , particles /* may be null */, quality }
```

Draw every prop, wall, ramp and hazard your sim file defines, exactly where it is, plus scenery that has no collision. Instance everything that repeats and merge static geometry per material: a zone should cost at most about 25 draw calls and 250k triangles, with `castShadow` only on things that matter. Put small clutter (under 0.5 m) on `LAYER.NOREFLECT`. Use `ctx.mat` materials so fog, rim light and shadows match; share materials, do not make one per object. Hazards: read `race.hazards.find(h => h.id === def.id)` (cache the index), use its `x, y, z, yaw, on, warn`.

`update(dt, race)` runs every frame for all zones: keep it tiny.

## Hazards

Logic lives in `sim/hazards.js` (owner: RACE). Zone files only declare them. All timing comes from the race clock, so every view agrees and players can learn them.

| type | Fields | Behaviour | On touch |
|---|---|---|---|
| `drop` | x, z, r, height, period, phase | something falls, lies there, is lifted again. warn = 1 for 1.5 s before | spin, slow |
| `roll` | path: [[x, z], ...], r, period, phase, travel /* s */ | a boulder rolls along the path once per period; warn 2 s ahead | big hit |
| `jet` | x, z, yaw, len, r, period, phase, active | flame on for `active` s; warn 0.6 s ahead | burn: slow 30 % |
| `devil` | path, r, period | wanders along the path and back | sideways push |
| `geyser` | x, z, r, period, phase, active | erupts; warn 0.8 s | hop into the air |
| `sway` | path, r, period, top | solid thing moving back and forth | solid |
| `crusher` | x, z, yaw, len, wid, period, phase, shut | closes across the lane for `shut` s; warn 1 s | solid when shut |
| `tumble` | path, r, period, phase, count | tumbleweeds | light bump |

`y` is filled in by the race. Give each a clear visual warning that starts when `warn` rises.

## Look at it

`public/dev/zone.html?zone=canyon&s=520&cam=chase` (made by WORLD, may not exist yet: until then write your own small dev page `public/dev/zone-<yourzone>.html` that bakes the terrain, builds a mesh from `terrain.H`, adds your group and a low sun). Look from the chase camera (7 m behind, 2.6 m up, 75 degree fov) at several s, because that is what players see, and once from above. A zone is good when a screenshot at chase height would make someone want to play it: a clear road, one strong landmark on the skyline, layered depth, story in the details.
