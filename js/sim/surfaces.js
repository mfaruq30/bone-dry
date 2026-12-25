// Surface ids are baked into the terrain grid (Uint8) and read by the kart model. Owner: lead.
// Ids and names are a fixed contract. The physics numbers are starting values the physics owner may tune.
//   cap  = fraction of the car's top speed this surface allows
//   trac = fraction of engine acceleration
//   over = how fast speed above the cap bleeds off (1/s)
//   roll = coasting deceleration (m/s2)
//   k    = lateral grip rate (1/s),  aLat = lateral grip limit (m/s2)
export const SURF = { tar: 0, dirt: 1, rock: 2, salt: 3, sand: 4, loose: 5, mud: 6, water: 7, deep: 8 };
export const SURF_NAMES = ['tar', 'dirt', 'rock', 'salt', 'sand', 'loose', 'mud', 'water', 'deep'];
export const SURFACES = [
  /* tar   */ { cap: 1.00, trac: 1.00, over: 0.9, roll: 3.5, k: 9.0, aLat: 62 },
  /* dirt  */ { cap: 0.96, trac: 0.92, over: 1.0, roll: 4.0, k: 7.0, aLat: 54 },
  /* rock  */ { cap: 0.97, trac: 0.95, over: 1.0, roll: 3.8, k: 7.5, aLat: 56 },
  /* salt  */ { cap: 1.02, trac: 0.90, over: 0.8, roll: 3.0, k: 3.6, aLat: 48 },   // fastest, a little slidey
  /* sand  */ { cap: 0.90, trac: 0.80, over: 1.2, roll: 5.0, k: 5.5, aLat: 44 },   // firm road sand (dunes road)
  /* loose */ { cap: 0.60, trac: 0.65, over: 1.6, roll: 7.0, k: 4.5, aLat: 34 },   // open desert off the road
  /* mud   */ { cap: 0.52, trac: 0.55, over: 2.4, roll: 9.0, k: 5.0, aLat: 26 },   // per-car value replaces cap (cars.js `mud`)
  /* water */ { cap: 0.62, trac: 0.60, over: 2.0, roll: 7.0, k: 4.0, aLat: 28 },   // shallow ford
  /* deep  */ { cap: 0.30, trac: 0.40, over: 3.0, roll: 10., k: 3.0, aLat: 20 },   // deep water: respawn after 0.7 s
];
