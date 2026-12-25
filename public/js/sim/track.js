// The race loop, shortcuts and gas stations as sampled centrelines. Pure data and geometry.
import { SURF } from './surfaces.js';
import { clamp, smooth } from './noise.js';

export const ZONES = ['scrapyard', 'canyon', 'refinery', 'salt', 'dunes', 'swamp', 'lagoon', 'overlook'];
export const WATER_Y = -3.0;

// [x, y, z, width, surface, zone], driven in this order. Source: docs/research/track-and-fuel.md section 3.
export const CP = [
  [-177, 6, 307, 26, 'dirt', 'scrapyard'], [-74, 6, 312, 26, 'dirt', 'scrapyard'], [37, 6, 312, 26, 'dirt', 'scrapyard'], [140, 6, 299, 24, 'dirt', 'scrapyard'],
  [219, 8, 253, 20, 'dirt', 'canyon'], [265, 12, 186, 18, 'rock', 'canyon'], [232, 17, 116, 16, 'rock', 'canyon'], [265, 22, 46, 16, 'rock', 'canyon'], [326, 25, -9, 18, 'rock', 'canyon'],
  [324, 23, -93, 18, 'tar', 'refinery'], [251, 19, -140, 18, 'tar', 'refinery'], [244, 14, -219, 18, 'tar', 'refinery'], [186, 8, -284, 22, 'tar', 'refinery'],
  [84, 4, -302, 40, 'salt', 'salt'], [-37, 3, -302, 60, 'salt', 'salt'], [-158, 4, -296, 50, 'salt', 'salt'],
  [-265, 8, -270, 28, 'sand', 'dunes'], [-316, 14, -191, 24, 'sand', 'dunes'], [-279, 12, -107, 24, 'sand', 'dunes'], [-200, 7, -65, 22, 'sand', 'dunes'],
  [-107, 1, -84, 20, 'dirt', 'swamp'], [-19, -1, -107, 20, 'dirt', 'swamp'], [65, 0, -70, 20, 'dirt', 'swamp'],
  [79, -2, 5, 22, 'dirt', 'lagoon'], [23, -3.5, 79, 26, 'dirt', 'lagoon'], [-65, -1, 98, 22, 'dirt', 'lagoon'],
  [-149, 6, 79, 20, 'dirt', 'overlook'], [-237, 11, 88, 20, 'dirt', 'overlook'], [-312, 12, 153, 20, 'dirt', 'overlook'],
  [-327, 9, 251, 22, 'dirt', 'scrapyard'], [-272, 7, 302, 24, 'dirt', 'scrapyard'],
];

// Alternative routes. They leave the main road at control point `from` and rejoin at `to` (or at distance `endS`).
export const SHORTCUTS = [
  { id: 'ledge',   zone: 'canyon',    from: 5,  to: 7,  via: [[266, 20.5, 116]],                          w: 10, surf: 'rock', deck: false },
  { id: 'ribcut',  zone: 'dunes',     from: 16, to: 19, endS: 1752, via: [[-288, 14, -196], [-266, 12, -140]], w: 13, surf: 'sand', deck: false },
  { id: 'pier',    zone: 'lagoon',    from: 22, to: 25, via: [[46, 0.2, 2], [-4, 0.4, 58]],               w: 12, surf: 'dirt', deck: true },
  { id: 'crusher', zone: 'scrapyard', from: 27, to: 30, via: [[-283, 11.5, 158], [-289, 9, 238]],         w: 12, surf: 'tar',  deck: false },
];

// Gas stations: the lane lies on the driver's left, from s-36 to s+36.
export const STATION_DEFS = [
  { id: 0, name: 'Last Chance', zone: 'scrapyard', s: 104 },
  { id: 1, name: 'Flare Gate',  zone: 'refinery',  s: 1078 },
  { id: 2, name: 'Dune Gate',   zone: 'dunes',     s: 1818 },
  { id: 3, name: 'High Octane', zone: 'overlook',  s: 2450 },
];
export const LANE = { half: 36, gap: 1.2, width: 9 };          // metres: half length, kerb gap, lane width

const DS = 2;

// Centripetal Catmull-Rom through p1..p2 (Barry-Goldman), t in 0..1. dims: arrays [x, y, z].
function crPoint(p0, p1, p2, p3, t, out) {
  const k = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])));
  const t0 = 0, t1 = t0 + k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3), u = t1 + (t2 - t1) * t;
  for (let d = 0; d < 3; d++) {
    const a1 = (t1 - u) / (t1 - t0) * p0[d] + (u - t0) / (t1 - t0) * p1[d];
    const a2 = (t2 - u) / (t2 - t1) * p1[d] + (u - t1) / (t2 - t1) * p2[d];
    const a3 = (t3 - u) / (t3 - t2) * p2[d] + (u - t2) / (t3 - t2) * p3[d];
    const b1 = (t2 - u) / (t2 - t0) * a1 + (u - t0) / (t2 - t0) * a2;
    const b2 = (t3 - u) / (t3 - t1) * a2 + (u - t1) / (t3 - t1) * a3;
    out[d] = (t2 - u) / (t2 - t1) * b1 + (u - t1) / (t2 - t1) * b2;
  }
  return out;
}

// Dense polyline -> evenly spaced samples. pts: [{p:[x,y,z], w, surf, zone}], closed or open.
function resample(dense, closed) {
  const cum = [0];
  const m = dense.length, lim = closed ? m : m - 1;
  for (let i = 0; i < lim; i++) { const a = dense[i], b = dense[(i + 1) % m]; cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)); }
  const L = cum[lim], n = closed ? Math.round(L / DS) : Math.round(L / DS) + 1, ds = closed ? L / n : L / (n - 1);
  const f = () => new Float32Array(n);
  const r = { n, ds, L, closed, x: f(), y: f(), z: f(), hw: f(), tx: f(), tz: f(), curv: f(), grade: f(), bank: f(), surf: new Uint8Array(n), zone: new Uint8Array(n) };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.min(i * ds, L - 1e-6);
    while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j]), a = dense[j], b = dense[(j + 1) % m];
    r.x[i] = a.x + (b.x - a.x) * t; r.y[i] = a.y + (b.y - a.y) * t; r.z[i] = a.z + (b.z - a.z) * t;
    r.hw[i] = (a.w + (b.w - a.w) * t) / 2; r.surf[i] = a.surf; r.zone[i] = a.zone;
  }
  return r;
}

const idx = (r, i) => (r.closed ? (i + r.n * 4) % r.n : clamp(i, 0, r.n - 1));

function gaussian(r, arr, sigma) {
  const h = Math.ceil(sigma * 2.5 / r.ds), src = Float32Array.from(arr), w = [];
  let sum = 0; for (let k = -h; k <= h; k++) { const g = Math.exp(-0.5 * (k * r.ds / sigma) ** 2); w.push(g); sum += g; }
  for (let i = 0; i < r.n; i++) { let s = 0; for (let k = -h; k <= h; k++) s += src[idx(r, i + k)] * w[k + h]; arr[i] = s / sum; }
}

function derive(r) {
  for (let i = 0; i < r.n; i++) {
    const a = idx(r, i - 1), b = idx(r, i + 1), dx = r.x[b] - r.x[a], dz = r.z[b] - r.z[a], l = Math.hypot(dx, dz) || 1;
    r.tx[i] = dx / l; r.tz[i] = dz / l; r.grade[i] = (r.y[b] - r.y[a]) / l;
  }
  for (let i = 0; i < r.n; i++) {                    // + = bends right
    const a = idx(r, i - 3), b = idx(r, i + 3), cross = r.tx[a] * r.tz[b] - r.tz[a] * r.tx[b], dot = r.tx[a] * r.tx[b] + r.tz[a] * r.tz[b];
    const span = (r.closed ? 6 : Math.max(1, b - a)) * r.ds; r.curv[i] = Math.atan2(cross, dot) / span;
  }
  gaussian(r, r.curv, 5);
  for (let i = 0; i < r.n; i++) r.bank[i] = clamp(r.curv[i] * 3.2, -0.085, 0.085);   // slope down towards the inside, max 4.9 degrees
  gaussian(r, r.bank, 9);
}

function buildMain() {
  const m = CP.length, dense = [], o = [0, 0, 0];
  for (let k = 0; k < m; k++) {
    const q = [CP[(k + m - 1) % m], CP[k], CP[(k + 1) % m], CP[(k + 2) % m]];
    for (let j = 0; j < 80; j++) {
      const t = j / 80; crPoint(q[0], q[1], q[2], q[3], t, o);
      const near = t < 0.5 ? q[1] : q[2];
      dense.push({ x: o[0], y: o[1], z: o[2], w: q[1][3] + (q[2][3] - q[1][3]) * smooth(0, 1, t), surf: SURF[near[4]], zone: ZONES.indexOf(near[5]) });
    }
  }
  const r = resample(dense, true);
  gaussian(r, r.y, 14);                              // vertical radius stays above what a boosting car can follow
  derive(r);
  r.cpS = CP.map((c) => { let b = 0, bd = 1e9; for (let i = 0; i < r.n; i++) { const d = (r.x[i] - c[0]) ** 2 + (r.z[i] - c[2]) ** 2; if (d < bd) { bd = d; b = i; } } return b * r.ds; });
  return r;
}

function buildShortcut(def, main) {
  // Leave and rejoin along the main road's own direction, so the fork feels natural.
  const at = (s) => { const i = idx(main, Math.round(s / main.ds)); return i; };
  const i0 = at(main.cpS[def.from] + 4), i1 = at(def.endS ?? main.cpS[def.to] - 4);
  const P = (i) => [main.x[i], main.y[i], main.z[i]];
  const pts = [P(idx(main, i0 - 22)), P(i0), ...def.via, P(i1), P(idx(main, i1 + 22))], dense = [], o = [0, 0, 0];
  for (let k = 1; k < pts.length - 2; k++) for (let j = 0; j < 60; j++) { crPoint(pts[k - 1], pts[k], pts[k + 1], pts[k + 2], j / 60, o); dense.push({ x: o[0], y: o[1], z: o[2], w: def.w, surf: SURF[def.surf], zone: ZONES.indexOf(def.zone) }); }
  const e = P(i1); dense.push({ x: e[0], y: e[1], z: e[2], w: def.w, surf: SURF[def.surf], zone: ZONES.indexOf(def.zone) });
  const r = resample(dense, false);
  gaussian(r, r.y, 8); derive(r);
  r.id = def.id; r.deck = def.deck; r.s0 = i0 * main.ds; r.s1 = i1 * main.ds; if (r.s1 < r.s0) r.s1 += main.L;
  return r;
}

/** Builds the whole layout once. Cheap (a few ms). */
export function createTrack() {
  const main = buildMain();
  const T = { ...main, L: main.L, main, zones: ZONES };
  T.shortcuts = SHORTCUTS.map((d) => buildShortcut(d, main));
  T.wrap = (s) => ((s % main.L) + main.L) % main.L;
  /** Signed shortest distance from s0 to s1 along the lap. */
  T.delta = (s0, s1) => { let d = s1 - s0; d -= Math.round(d / main.L) * main.L; return d; };
  /** Pose on the road at distance s, `lat` metres to the right of the centre. y is the road surface. route: shortcut object or undefined. */
  T.at = (s, lat = 0, route = main, out = {}) => {
    const q = route.closed ? T.wrap(s) / route.ds : clamp(s / route.ds, 0, route.n - 1), i = Math.floor(q), f = q - i, a = idx(route, i), b = idx(route, i + 1);
    let tx = route.tx[a] + (route.tx[b] - route.tx[a]) * f, tz = route.tz[a] + (route.tz[b] - route.tz[a]) * f; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const m = (arr) => arr[a] + (arr[b] - arr[a]) * f;
    out.x = m(route.x) - tz * lat; out.z = m(route.z) + tx * lat; out.y = m(route.y) - lat * m(route.bank); out.yaw = Math.atan2(tx, tz);
    out.tx = tx; out.tz = tz; out.hw = m(route.hw); out.curv = m(route.curv); out.grade = m(route.grade); out.zone = ZONES[route.zone[a]]; out.surf = route.surf[a]; out.i = a;
    return out;
  };
  const project = (route, i, x, z, o) => {            // refine sample i to a point on the polyline
    const dx = x - route.x[i], dz = z - route.z[i], al = dx * route.tx[i] + dz * route.tz[i];
    o.along = i * route.ds + clamp(al, -route.ds, route.ds); o.lat = -dx * route.tz[i] + dz * route.tx[i]; o.d = Math.hypot(dx - route.tx[i] * clamp(al, -route.ds, route.ds), dz - route.tz[i] * clamp(al, -route.ds, route.ds)); o.i = i;
  };
  const search = (route, x, z, from, half) => {
    let best = 1e18, bi = from;
    for (let k = -half; k <= half; k++) { const i = idx(route, from + k), d = (x - route.x[i]) ** 2 + (z - route.z[i]) ** 2; if (d < best) { best = d; bi = i; } }
    return bi;
  };
  const tmp = {};
  /**
   * Where is (x, z) on the lap? `hint` = the last result (or null for a global search). Returns/reuses `out`:
   * { s, lat (+ right), d, hw, route (main or shortcut object), i, along }. On a shortcut, s is mapped onto the main lap.
   */
  T.locate = (x, z, hint, out = {}) => {
    const mi = hint && hint.mi !== undefined ? search(main, x, z, hint.mi, 24) : search(main, x, z, 0, main.n >> 1);
    project(main, mi, x, z, tmp);
    out.mi = mi; out.s = T.wrap(tmp.along); out.lat = tmp.lat; out.d = tmp.d; out.hw = main.hw[mi]; out.i = mi; out.route = main; out.along = tmp.along;
    let score = tmp.d - main.hw[mi];
    if (score > 0) for (const r of T.shortcuts) {
      const ds = T.delta(r.s0 - 20, out.s); if (ds < 0 || ds > r.s1 - r.s0 + 40) continue;
      const i = search(r, x, z, r.n >> 1, r.n >> 1); project(r, i, x, z, tmp);
      if (tmp.d - r.hw[i] < score) { score = tmp.d - r.hw[i]; out.s = T.wrap(r.s0 + tmp.along / r.L * (r.s1 - r.s0)); out.lat = tmp.lat; out.d = tmp.d; out.hw = r.hw[i]; out.i = i; out.route = r; out.along = tmp.along;
        out.mi = idx(main, Math.round(out.s / main.ds)); }
    }
    return out;
  };
  T.zoneAt = (s) => ZONES[main.zone[idx(main, Math.floor(T.wrap(s) / main.ds))]];
  T.stations = STATION_DEFS.map((d) => {
    const p = T.at(d.s), lat = -(p.hw + LANE.gap + LANE.width / 2), c = T.at(d.s, lat);
    return { ...d, s0: d.s - LANE.half, s1: d.s + LANE.half, latIn: -(p.hw + LANE.gap), latOut: -(p.hw + LANE.gap + LANE.width), lane: lat, x: c.x, y: c.y, z: c.z, yaw: c.yaw };
  });
  /** Station index if this located point is inside a pump lane, else -1. */
  T.stationAt = (loc) => {
    if (loc.route !== main) return -1;
    for (const st of T.stations) { const d = T.delta(st.s, loc.s); if (Math.abs(d) <= LANE.half && loc.lat < -(loc.hw + LANE.gap * 0.5) && loc.lat > -(loc.hw + LANE.gap + LANE.width + 1)) return st.id; }
    return -1;
  };
  /** Next station ahead of s: { station, dist }. */
  T.nextStation = (s, out = {}) => { let best = 1e9; for (const st of T.stations) { let d = T.wrap(st.s - s); if (d < 8) d += T.L; if (d < best) { best = d; out.station = st.id; } } out.dist = best; return out; };
  return T;
}
