// The racing line the AI drives: one closed path round the lap, a side path for every shortcut and pump lane, and how fast
// each car can take them. Built once from the baked terrain, so it adapts to whatever the zone files put on the road.
import { CARS } from './cars.js';
import { SURF, SURFACES } from './surfaces.js';
import { clamp, smooth } from './noise.js';
import { TUNE, turnRadius } from './kart.js';
import { BAYS } from './stations.js';

const EDGE = 2.7;                    // metres the line keeps from the road edge
const CLEAR = 2.7;                   // and from anything solid
const BLOCKED = 100;

/**
 * Paths for one track: the main line, and side paths for shortcuts, pump lanes and ramps. A path is { id, closed, n, x, z, s, k, lo, hi, surf, dist, len }:
 *   s = lap distance per point, lat = metres right of the road's centre, k = curvature (+ right), lo/hi = how far a car may move left (-) or right (+) of the line,
 *   dist = metres from the start of the path, surf = ground under the car, edge = the slipperiest ground under its wheels,
 *   rise = how sharply the road falls away over a crest (1/m).
 */
export function createLine(track, terrain) {
  const main = mainPath(track, terrain);
  const shortcuts = {}, pits = track.stations.map((st) => pitPath(track, terrain, main, st));
  for (const r of track.shortcuts) shortcuts[r.id] = shortcutPath(track, terrain, main, r);
  const ramps = terrain.ramps.filter((r) => onMainRoad(track, r)).map((r) => rampPath(track, terrain, main, r));
  return { main, shortcuts, pits, ramps };
}

// ---- the main line ----

function mainPath(track, terrain) {
  const n = track.n, { rows, half } = lateralCost(track, terrain), rough = cheapestLats(rows, half, n);
  const lat = Float32Array.from(rough), left = new Float32Array(n), right = new Float32Array(n);      // room on either side of the rough path
  for (let i = 0; i < n; i++) {
    const row = rows[i], from = clamp(Math.round(rough[i]) + half, 0, 2 * half), most = Math.min(BLOCKED, row[from] + 3); let a = from, b = from;
    while (a > 0 && row[a - 1] < most) a--;
    while (b < row.length - 1 && row[b + 1] < most) b++;
    left[i] = Math.max(0, rough[i] - (a - half)); right[i] = Math.max(0, b - half - rough[i]);
  }
  // Room opens and closes gently: at full speed a car moves sideways about one metre in eight.
  const slope = 0.12 * track.ds;
  for (const w of [left, right]) {
    for (let i = 1; i < 2 * n; i++) w[i % n] = Math.min(w[i % n], w[(i - 1) % n] + slope);
    for (let i = 2 * n - 2; i >= 0; i--) w[i % n] = Math.min(w[i % n], w[(i + 1) % n] + slope);
  }
  const lo = left.map((w, i) => rough[i] - w), hi = right.map((w, i) => rough[i] + w);
  straighten(track, lat, lo, hi);
  const p = blankPath('main', n, true);
  for (let i = 0; i < n; i++) {
    p.x[i] = track.x[i] - track.tz[i] * lat[i]; p.z[i] = track.z[i] + track.tx[i] * lat[i]; p.s[i] = i * track.ds;
    p.lo[i] = lo[i] - lat[i]; p.hi[i] = hi[i] - lat[i];
  }
  p.lat.set(lat);
  return finish(p, terrain);
}

// What it costs to drive at each metre across the road: solid things, slow ground, ramps, places where hazards strike.
function lateralCost(track, terrain) {
  let widest = 0; for (let i = 0; i < track.n; i++) widest = Math.max(widest, track.hw[i]);
  const half = Math.ceil(widest), rows = [], at = {};
  const risky = terrain.hazards.filter((h) => h.x !== undefined && h.type !== 'tumble' && h.type !== 'jet'), swings = terrain.hazards.filter((h) => h.type === 'sway');
  for (let i = 0; i < track.n; i++) {
    const row = new Float32Array(2 * half + 1), hw = track.hw[i]; let best = 1e9;
    for (let q = 0; q < row.length; q++) {
      const lat = q - half;
      if (Math.abs(lat) > hw - EDGE) { row[q] = 1e4; continue; }
      track.at(i * track.ds, lat, undefined, at);
      row[q] = 0.003 * lat * lat + 14 * (1 / SURFACES[terrain.surface(at.x, at.z)].cap - 1) + solidCost(terrain, at.x, at.z);
      for (const h of risky) if (Math.hypot(h.x - at.x, h.z - at.z) - (h.r || h.wid || 2) < 3) row[q] += 5;
      for (const h of swings) for (let e = 1; e < h.path.length; e++) { const a = h.path[e - 1], b = h.path[e]; if (segDistance({ ax: a[0], az: a[1], bx: b[0], bz: b[1] }, at.x, at.z) < (h.r || 2) + 2.2) row[q] += 40; }
      best = Math.min(best, row[q]);
    }
    if (best >= BLOCKED) row.forEach((v, q) => { if (v < 1e4) row[q] = v / 50; });      // no clear way through: pick the least bad one
    rows.push(row);
  }
  return { rows, half };
}

function solidCost(terrain, x, z, ramps = true) {
  const y = terrain.ground(x, z);
  let c = 0;
  for (const s of terrain.query(x, z)) {
    if (s.kind === 'ramp' || y > s.top) continue;
    const d = (s.type === 'circle' ? Math.hypot(s.x - x, s.z - z) : segDistance(s, x, z)) - (s.r || 0);
    if (d < CLEAR) return 1000;
    if (d < CLEAR + 1) c = Math.max(c, 3);
  }
  if (ramps) for (const r of terrain.ramps) {
    const dx = x - r.x, dz = z - r.z, a = dx * r.sin + dz * r.cos, b = Math.abs(dx * r.cos - dz * r.sin);
    if (a > -6 && a < r.len + 3 && b < r.hw + 2.5) return 200;
  }
  return c;
}

export function segDistance(s, x, z) {
  const ex = s.bx - s.ax, ez = s.bz - s.az, t = clamp(((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
  return Math.hypot(x - s.ax - ex * t, z - s.az - ez * t);
}

// Cheapest way round that a car can steer: the state is where it is and which way it points, so changing direction has a price.
// Works in rows of three samples; the lap starts and ends in the middle of the road.
function cheapestLats(rows, half, n) {
  const step = 3, m = Math.floor(n / step), w = 2 * half + 1, turns = [-2, -1, 0, 1, 2], from = [], big = 1e12;
  let sum = new Float64Array(w * 5).fill(big); sum[half * 5 + 2] = 0;
  for (let j = 0; j < m; j++) {
    const next = new Float64Array(w * 5).fill(big), back = new Int16Array(w * 5);
    for (let q = 0; q < w; q++) {
      let here = 0; for (let k = 0; k < step; k++) here = Math.max(here, rows[j * step + k][q]);
      for (let t = 0; t < 5; t++) {
        const p = q - turns[t]; if (p < 0 || p >= w) continue;
        for (let u = Math.max(0, t - 1); u <= Math.min(4, t + 1); u++) {
          const c = sum[p * 5 + u] + here + 0.35 * turns[t] * turns[t] + (t === u ? 0 : 2.2); if (c < next[q * 5 + t]) { next[q * 5 + t] = c; back[q * 5 + t] = p * 5 + u; }
        }
      }
    }
    from.push(back); sum = next;
  }
  const lats = new Float32Array(m), out = new Float32Array(n); let state = half * 5 + 2;
  for (let j = m - 1; j >= 0; j--) { lats[j] = Math.floor(state / 5) - half; state = from[j][state]; }
  for (let i = 0; i < n; i++) { const f = clamp((i - 1) / step, 0, m - 1), j = Math.floor(f); out[i] = lats[j] + (lats[Math.min(m - 1, j + 1)] - lats[j]) * (f - j); }
  return out;
}

/**
 * Evens out the curvature inside the corridor: every point moves until its bend is the average of the bends either side,
 * first between points far apart, then closer and closer. (The idea of Remi Coulom's K1999 path optimiser, written new.)
 */
function straighten(track, lat, lo, hi) {
  const n = track.n, X = (i, l) => track.x[i] - track.tz[i] * l, Z = (i, l) => track.z[i] + track.tx[i] * l;
  const bend = (ax, az, bx, bz, cx, cz) => {
    const x1 = cx - bx, z1 = cz - bz, x2 = ax - bx, z2 = az - bz, x3 = cx - ax, z3 = cz - az;
    return 2 * (x1 * z2 - x2 * z1) / Math.sqrt((x1 * x1 + z1 * z1) * (x2 * x2 + z2 * z2) * (x3 * x3 + z3 * z3) + 1e-9);
  };
  for (let step = 64; step >= 2; step >>= 1) {
    const m = Math.floor(n / step), at = (j) => ((j + m) % m) * step;
    const rounds = Math.round(14 * Math.sqrt(step)) + 10;
    for (let r = 0; r < rounds; r++) for (let j = 0; j < m; j++) {
      const pp = at(j - 2), p = at(j - 1), i = at(j), q = at(j + 1), qq = at(j + 2);
      const px = X(p, lat[p]), pz = Z(p, lat[p]), qx = X(q, lat[q]), qz = Z(q, lat[q]), ix = X(i, lat[i]), iz = Z(i, lat[i]);
      const before = bend(X(pp, lat[pp]), Z(pp, lat[pp]), px, pz, ix, iz), after = bend(ix, iz, qx, qz, X(qq, lat[qq]), Z(qq, lat[qq]));
      const lp = Math.hypot(ix - px, iz - pz), lq = Math.hypot(qx - ix, qz - iz), want = (lq * before + lp * after) / (lp + lq);
      // The lane where prev, here and next are in line, then a shift that gives the wanted bend.
      const ex = qx - px, ez = qz - pz, nx = -track.tz[i], nz = track.tx[i], den = nx * ez - nz * ex;
      if (Math.abs(den) < 1e-6) continue;
      const flat = -((track.x[i] - px) * ez - (track.z[i] - pz) * ex) / den;
      const gain = bend(px, pz, X(i, flat + 0.1), Z(i, flat + 0.1), qx, qz) / 0.1;
      if (Math.abs(gain) < 1e-9) continue;
      lat[i] = clamp(flat + want / gain, lo[i], hi[i]);
    }
    for (let j = 0; j < m; j++) {
      const a = at(j), b = at(j + 1), gap = j === m - 1 ? n - a : step;
      for (let k = 1; k < gap; k++) { const i = a + k, t = k / gap; lat[i] = clamp(lat[a] + (lat[b] - lat[a]) * t, lo[i], hi[i]); }
    }
  }
}

// ---- side paths ----

// Off the line, into the pump lane, along the bays and back. Uses the main road's samples, so lat is all that changes. The way in and
// the way out are picked from a few, gentle ones first, so that a lamp post or a palm beside the road is never on them.
const WAYS_IN = [[-104, -31], [-92, -31], [-84, -33], [-78, -36], [-72, -40]], WAYS_OUT = [[27, 96], [30, 84], [34, 74], [40, 96], [40, 74]];
function pitPath(track, terrain, main, st) {
  const ramp = terrain.ramps.find((r) => { const d = track.delta(st.s, r.s); return d > 40 && d < 110 && onMainRoad(track, r) && r.lat < main.lat[Math.round(r.s / track.ds)]; }), rampAt = ramp ? track.delta(st.s, ramp.s) : 0;
  const i0 = Math.round((st.s - 150) / track.ds), i1 = Math.round((st.s + (ramp ? rampAt + 90 : 120)) / track.ds), n = i1 - i0 + 1, p = blankPath(`pit${st.id}`, n, false), spot = {};
  const latAt = (i, d, way) => {
    // Where a ramp stands in the way out, the shortest way back is over it.
    const home = ramp ? ramp.lat + (main.lat[i] - ramp.lat) * smooth(rampAt + 10, rampAt + 75, d) : main.lat[i];
    const away = d < 0 ? 1 - smooth(way[0], way[1], d) : ramp ? smooth(27, rampAt - ramp.len - 6, d) : smooth(way[0], way[1], d);
    return st.lane + (home - st.lane) * away;
  };
  const clearance = (way) => {
    let least = 9;
    for (let d = way[0] < 0 ? way[0] : 20; d <= (way[0] < 0 ? -20 : way[1]); d += 1) {
      const i = Math.round(track.wrap(st.s + d) / track.ds) % track.n; track.at(st.s + d, latAt(i, d, way), undefined, spot);
      for (const c of terrain.query(spot.x, spot.z)) if (c.kind !== 'ramp') least = Math.min(least, (c.type === 'circle' ? Math.hypot(c.x - spot.x, c.z - spot.z) : segDistance(c, spot.x, spot.z)) - (c.r || 0));
    }
    return least;
  };
  const pick = (ways) => ways.find((w) => clearance(w) > 2.1) || ways.reduce((a, b) => (clearance(b) > clearance(a) ? b : a));
  const wayIn = pick(WAYS_IN), wayOut = pick(WAYS_OUT);
  for (let j = 0; j < n; j++) {
    const i = (i0 + j + 2 * track.n) % track.n, s = track.wrap(i * track.ds), d = track.delta(st.s, s), lat = latAt(i, d, d < 0 ? wayIn : wayOut), room = clamp(1 - Math.abs(lat - main.lat[i]) / 6, 0, 1);
    p.x[j] = track.x[i] - track.tz[i] * lat; p.z[j] = track.z[i] + track.tx[i] * lat; p.s[j] = s; p.lat[j] = lat;
    p.lo[j] = main.lo[i] * room; p.hi[j] = main.hi[i] * room;
  }
  p.station = st.id;
  finish(p, terrain);
  p.bays = BAYS.map((b) => p.dist[Math.round((150 + b) / track.ds)]);      // where to stop, in path metres
  return p;
}

const onMainRoad = (track, r) => { const p = track.at(r.s, r.lat); return Math.hypot(p.x - r.lipX, p.z - r.lipZ) < 2; };

// Leaves the line, runs straight up a ramp and comes back after the landing. No room to either side.
function rampPath(track, terrain, main, r) {
  const i0 = Math.round((r.s - 165) / track.ds), i1 = Math.round((r.s + 190) / track.ds), n = i1 - i0 + 1, p = blankPath(`ramp${r.id}`, n, false);
  for (let j = 0; j < n; j++) {
    const i = (i0 + j + 2 * track.n) % track.n, s = track.wrap(i * track.ds), d = track.delta(r.s, s);
    const on = smooth(-160, -r.len - 28, d) * (1 - smooth(70, 185, d)), lat = main.lat[i] + (r.lat - main.lat[i]) * on;
    p.x[j] = track.x[i] - track.tz[i] * lat; p.z[j] = track.z[i] + track.tx[i] * lat; p.s[j] = s; p.lo[j] = main.lo[i] * (1 - on); p.hi[j] = main.hi[i] * (1 - on); p.lat[j] = lat;
  }
  p.ramp = r;
  return finish(p, terrain);
}

// The main line up to the fork, the shortcut, and the main line again, bent as gently as the space allows.
function shortcutPath(track, terrain, main, r) {
  const lead = 70, pts = [], add = (x, z, s, room, tx, tz, own) => pts.push({ x, z, s: track.wrap(s), room, lat: 0, nx: -tz, nz: tx, own });
  const onMain = (s) => { const i = Math.round(track.wrap(s) / track.ds) % track.n, lat = main.lat[i]; add(track.x[i] - track.tz[i] * lat, track.z[i] + track.tx[i] * lat, s, 2 * track.hw[i], track.tx[i], track.tz[i], i); };
  for (let d = -lead; d < -1; d += 2) onMain(r.s0 + d);
  for (let i = 0; i < r.n; i++) add(r.x[i], r.z[i], r.s0 + (r.s1 - r.s0) * i / (r.n - 1), Math.max(0.4, r.hw[i] - 2.7), r.tx[i], r.tz[i], -1);
  for (let d = 2; d < lead; d += 2) onMain(r.s1 + d);
  const n = pts.length; let ramps = true;
  const clear = (x, z) => solidCost(terrain, x, z, ramps) < BLOCKED;
  pts.forEach((p) => {
    p.lo = p.hi = 0; ramps = p.own >= 0;                                          // on the shortcut itself a ramp is part of the way
    if (p.own >= 0) { p.lo = main.lo[p.own]; p.hi = main.hi[p.own]; return; }
    for (let w = 0.5; w <= p.room; w += 0.5) { if (p.hi === w - 0.5 && clear(p.x + p.nx * w, p.z + p.nz * w)) p.hi = w; if (p.lo === 0.5 - w && clear(p.x - p.nx * w, p.z - p.nz * w)) p.lo = -w; }
  });
  const X = pts.map((p) => p.x), Z = pts.map((p) => p.z);
  for (let round = 0; round < 2500; round++) for (let i = 2; i < n - 2; i++) {
    const p = pts[i], x = (4 * (X[i - 1] + X[i + 1]) - X[i - 2] - X[i + 2]) / 6, z = (4 * (Z[i - 1] + Z[i + 1]) - Z[i - 2] - Z[i + 2]) / 6;
    p.lat = clamp((x - p.x) * p.nx + (z - p.z) * p.nz, p.lo, p.hi); X[i] = p.x + p.nx * p.lat; Z[i] = p.z + p.nz * p.lat;
  }
  const p = blankPath(r.id, n, false);
  pts.forEach((q, i) => { p.x[i] = X[i]; p.z[i] = Z[i]; p.s[i] = q.s; p.lo[i] = q.lo - q.lat; p.hi[i] = q.hi - q.lat; p.lat[i] = q.own >= 0 ? q.lat + main.lat[q.own] : q.lat; });
  p.deck = r.deck; p.route = r;
  return finish(p, terrain);
}

// ---- shared ----

function blankPath(id, n, closed) {
  const f = () => new Float32Array(n);
  return { id, n, closed, x: f(), z: f(), s: f(), k: f(), lo: f(), hi: f(), dist: f(), rise: f(), lat: f(), surf: new Uint8Array(n), edge: new Uint8Array(n), len: 0 };
}

function finish(p, terrain) {
  const { n, closed } = p, at = (i) => (closed ? (i + n) % n : clamp(i, 0, n - 1));
  for (let i = 1; i < n; i++) p.dist[i] = p.dist[i - 1] + Math.hypot(p.x[i] - p.x[i - 1], p.z[i] - p.z[i - 1]);
  p.len = p.dist[n - 1] + (closed ? Math.hypot(p.x[0] - p.x[n - 1], p.z[0] - p.z[n - 1]) : 0);
  const raw = new Float32Array(n), w = [1, 3, 6, 7, 6, 3, 1];
  for (let i = 0; i < n; i++) {
    const a = at(i - 3), b = at(i + 3), h0x = p.x[i] - p.x[a], h0z = p.z[i] - p.z[a], h1x = p.x[b] - p.x[i], h1z = p.z[b] - p.z[i];
    const l = Math.hypot(h0x, h0z) + Math.hypot(h1x, h1z);
    raw[i] = a === i || b === i ? 0 : Math.atan2(h0x * h1z - h0z * h1x, h0x * h1x + h0z * h1z) / (l / 2);
    const deck = p.deck && terrain.height(p.x[i], p.z[i]) > terrain.ground(p.x[i], p.z[i]) + 0.3, tx = h1x / (Math.hypot(h1x, h1z) || 1), tz = h1z / (Math.hypot(h1x, h1z) || 1);
    p.surf[i] = p.edge[i] = deck ? SURF.dirt : terrain.surface(p.x[i], p.z[i]);
    if (!deck) for (const w of [-1.4, 1.4]) { const id = terrain.surface(p.x[i] - tz * w, p.z[i] + tx * w); if (SURFACES[id].aLat < SURFACES[p.edge[i]].aLat) p.edge[i] = id; }
  }
  for (let i = 0; i < n; i++) {
    const a = at(i - 4), b = at(i + 4), g = (k) => terrain.height(p.x[k], p.z[k], p.deck ? Infinity : terrain.ground(p.x[k], p.z[k])), d = 8;
    p.rise[i] = Math.max(0, (2 * g(i) - g(a) - g(b)) / (d * d));
  }
  for (let i = 0; i < n; i++) { let s = 0; for (let k = -3; k <= 3; k++) s += raw[at(i + k)] * w[k + 3]; p.k[i] = s / 27; }
  return p;
}

/**
 * Which hazards strike this path, and where: [{ h: index in terrain.hazards, i: path point }]. Tumbleweeds and dust devils are left out,
 * nobody steers for those.
 */
export function hazardsOn(p, hazards) {
  p.dangers ??= hazards.flatMap((h, k) => {
    if (h.type === 'tumble' || h.type === 'devil') return [];
    const c = Math.cos(h.yaw || 0), s = Math.sin(h.yaw || 0), reach = [], len = h.type === 'jet' ? h.len ?? 10 : 0;
    if (h.path) for (let e = 1; e < h.path.length; e++) for (let t = 0; t <= 1; t += 0.125) reach.push([h.path[e - 1][0] + (h.path[e][0] - h.path[e - 1][0]) * t, h.path[e - 1][1] + (h.path[e][1] - h.path[e - 1][1]) * t]);
    else for (let a = 0; a <= len; a += 2) reach.push([h.x + s * a, h.z + c * a]);
    let best = 1e9, bi = 0;
    for (let i = 0; i < p.n; i++) for (const [x, z] of reach) { const d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2; if (d < best) { best = d; bi = i; } }
    return Math.sqrt(best) < (h.r ?? 2) + 7 ? [{ h: k, i: bi }] : [];
  });
  return p.dangers;
}

/** Index of the path point nearest to (x, z), searching from `from` (a few points back, more ahead). */
export function nearest(p, x, z, from, back = 6, ahead = 20) {
  let best = 1e18, bi = from;
  for (let j = -back; j <= ahead; j++) {
    const i = p.closed ? (from + j + p.n) % p.n : clamp(from + j, 0, p.n - 1), d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  return bi;
}

const capOf = (car, surf) => (surf === SURF.mud ? car.mud : SURFACES[surf].cap);

/** Highest turn rate (rad/s) of any car at a speed when grip is not the limit: what full lock means. */
export const fullLock = (() => {
  const t = []; for (let v = 0; v <= 76; v++) t.push(v < 1 ? 0.3 : v / turnRadius('kingsnake', SURF.tar, v, false, 1e6));
  return (v) => { const a = clamp(Math.abs(v), 0, 74.9), i = Math.floor(a); return t[i] + (t[i + 1] - t[i]) * (a - i); };
})();

/**
 * Speeds for one car on one path: `limit` = fastest speed that still makes every corner (and the braking for it),
 * `cap` / `boostCap` = what the engine reaches on that ground, `trac` = share of the engine's pull.
 */
export function speedProfile(path, carId, { grip = 1, brake = 25 } = {}) {
  const car = CARS[carId], n = path.n, limit = new Float32Array(n), cap = new Float32Array(n), boostCap = new Float32Array(n), trac = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = path.surf[i], e = path.edge[i], c = (capOf(car, s) * 2 + capOf(car, e)) / 3, k = Math.abs(path.k[i]);
    cap[i] = car.top * c; boostCap[i] = car.top * (TUNE.boostSoft + (1 - TUNE.boostSoft) * c) * car.boostMul; trac[i] = SURFACES[s].trac;
    let v = TUNE.maxSpeed;
    if (k > 0.004) { let a = 6, b = TUNE.maxSpeed; if (turnRadius(carId, e, b, false, grip) * k > 1) { for (let r = 0; r < 12; r++) { v = (a + b) / 2; if (turnRadius(carId, e, v, false, grip) * k > 1) b = v; else a = v; } v = a; } }
    if (k > 0.007 && path.rise[i] > 0.004) v = Math.min(v, Math.sqrt(0.9 * (TUNE.gravity + TUNE.downforce) / path.rise[i]));      // no flying in the middle of a corner
    limit[i] = v;
  }
  for (let r = path.closed ? 2 * n - 1 : n - 2; r >= 0; r--) {
    const i = r % n, j = (i + 1) % n, ds = path.closed && j === 0 ? path.len - path.dist[i] : path.dist[j] - path.dist[i];
    limit[i] = Math.min(limit[i], Math.sqrt(limit[j] ** 2 + 2 * brake * ds));
  }
  return { limit, cap, boostCap, trac };
}

/**
 * Where boosting pays. The lap is cut into blocks; for each: `value` = seconds saved per litre of a fresh boost spent there,
 * `litres` = what boosting the whole block burns, `time` = seconds the lap takes without boost.
 */
export function boostMap(path, prof, carId, size = 40) {
  const car = CARS[carId], n = path.n, ds = path.len / n, m = Math.floor(path.len / size), per = n / m;
  const v = new Float32Array(n), run = (from, count, v0, boostTo, out) => {
    let t = 0, u = v0, burnt = 0;
    for (let q = 0; q < count; q++) {
      const i = (from + q) % n, on = q < boostTo, top = Math.min(on ? prof.boostCap[i] : prof.cap[i], 72);
      const a = u < top ? car.accel * prof.trac[i] * (1 - (u / top) ** 2) + 1.2 + (on ? car.boostAccel : 0) * (1 - (u / top) ** 2) : -(u - top) - 2;
      let w = Math.sqrt(Math.max(16, u * u + 2 * a * ds)); if (a > 0) w = Math.min(w, Math.max(u, top)); w = Math.min(w, prof.limit[(i + 1) % n]);
      const dt = 2 * ds / (u + w); t += dt; if (on) burnt += car.boostBurn * dt; u = w; if (out) out[i] = u;
    }
    return { t, burnt };
  };
  run(0, n, 20, 0, v); const lap = run(0, n, v[n - 1], 0, v);
  const value = new Float32Array(m), litres = new Float32Array(m);
  for (let b = 0; b < m; b++) {
    const from = Math.round(b * per), len = Math.round(per), tail = Math.round(700 / ds), v0 = v[(from + n - 1) % n];
    const plain = run(from, tail, v0, 0), hot = run(from, tail, v0, len);
    litres[b] = hot.burnt; value[b] = Math.max(0, (plain.t - hot.t) / hot.burnt);
  }
  return { size: path.len / m, m, value, litres, time: lap.t, speed: v };
}
