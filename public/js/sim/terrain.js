// The baked world the cars drive on: height grid, surface grid, colliders, ramps, decks.
// Rendering builds its mesh from the same grid, so wheels and ground always agree.
import { SURF } from './surfaces.js';
import { ZONES, WATER_Y } from './track.js';
import { clamp, smooth, noise2, fbm, ridge, hash2 } from './noise.js';

export const MAP = { size: 1200, n: 801, cell: 1.5, min: -600 };
const { n: N, cell: C, min: M0 } = MAP;
const STEP = 0.7;                    // a car is lifted onto a ramp or deck only if its surface is less than this above the wheels
const STEEP = 0.85;                  // ground steeper than this (rise/run) acts as a wall when approached from below
const HASH = 16, HN = Math.ceil(MAP.size / HASH);

const gi = (v) => (v - M0) / C;

/** Nearest road sample for every grid cell, by two-way propagation. Good to a sample or two, refined later. */
function nearestField(route, box) {
  const [x0, z0, x1, z1] = box, W = x1 - x0 + 1, H = z1 - z0 + 1, F = new Int32Array(W * H).fill(-1);
  const D = (k, X, Z) => { const dx = M0 + (X + x0) * C - route.x[k], dz = M0 + (Z + z0) * C - route.z[k]; return dx * dx + dz * dz; };
  for (let k = 0; k < route.n; k++) {
    const X = Math.round(gi(route.x[k])) - x0, Z = Math.round(gi(route.z[k])) - z0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const p = X + a, q = Z + b; if (p < 0 || q < 0 || p >= W || q >= H) continue; const c = q * W + p; if (F[c] < 0 || D(k, p, q) < D(F[c], p, q)) F[c] = k; }
  }
  const relax = (X, Z, dX, dZ) => { const p = X + dX, q = Z + dZ; if (p < 0 || q < 0 || p >= W || q >= H) return; const k = F[q * W + p]; if (k < 0) return; const c = Z * W + X; if (F[c] < 0 || D(k, X, Z) < D(F[c], X, Z)) F[c] = k; };
  for (let r = 0; r < 2; r++) {
    for (let Z = 0; Z < H; Z++) { for (let X = 0; X < W; X++) { relax(X, Z, -1, 0); relax(X, Z, 0, -1); relax(X, Z, -1, -1); relax(X, Z, 1, -1); } for (let X = W - 1; X >= 0; X--) relax(X, Z, 1, 0); }
    for (let Z = H - 1; Z >= 0; Z--) { for (let X = W - 1; X >= 0; X--) { relax(X, Z, 1, 0); relax(X, Z, 0, 1); relax(X, Z, 1, 1); relax(X, Z, -1, 1); } for (let X = 0; X < W; X++) relax(X, Z, -1, 0); }
  }
  return { F, W, H, x0, z0 };
}

function projectCell(route, k, x, z, o) {
  const al = clamp((x - route.x[k]) * route.tx[k] + (z - route.z[k]) * route.tz[k], -route.ds, route.ds), f = al / route.ds, j = route.closed ? (k + (f < 0 ? -1 : 1) + route.n) % route.n : clamp(k + (f < 0 ? -1 : 1), 0, route.n - 1), a = Math.abs(f);
  const mix = (A) => A[k] + (A[j] - A[k]) * a;
  o.lat = -(x - route.x[k]) * route.tz[k] + (z - route.z[k]) * route.tx[k];
  o.y = mix(route.y); o.hw = mix(route.hw); o.bank = mix(route.bank); o.s = k * route.ds + al;
  o.d = Math.hypot(x - route.x[k] - route.tx[k] * al, z - route.z[k] - route.tz[k] * al);
}

/** Generator: yields progress 0..1 and returns the terrain. `zoneDefs` is sim/zones/index.js. */
export function* bakeTerrain(track, zoneDefs) {
  const main = track.main, zones = ZONES.map((id) => zoneDefs.find((z) => z.id === id));
  // --- coarse smooth fields: zone weights and a base height that has no creases
  const cn = 151, cc = 8, nz = zones.length, cw = new Float32Array(cn * cn * nz), cb = new Float32Array(cn * cn);
  for (let Z = 0; Z < cn; Z++) for (let X = 0; X < cn; X++) {
    const x = M0 + X * cc, z = M0 + Z * cc, d = new Float64Array(nz).fill(1e9); let sy = 0, sw = 0;
    for (let i = 0; i < main.n; i += 3) { const q = (x - main.x[i]) ** 2 + (z - main.z[i]) ** 2, g = main.zone[i]; if (q < d[g]) d[g] = q; const w = 1 / ((q + 500) * (q + 500)); sy += main.y[i] * w; sw += w; }
    let t = 0; for (let g = 0; g < nz; g++) { d[g] = 1 / (Math.sqrt(d[g]) + 14) ** 5; t += d[g]; }
    for (let g = 0; g < nz; g++) cw[(Z * cn + X) * nz + g] = d[g] / t;
    cb[Z * cn + X] = sy / sw;
  }
  yield 0.1;
  const fm = nearestField(main, [0, 0, N - 1, N - 1]);
  const subs = track.shortcuts.filter((r) => !r.deck).map((r) => {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < r.n; i++) { a = Math.min(a, r.x[i]); b = Math.min(b, r.z[i]); c = Math.max(c, r.x[i]); d = Math.max(d, r.z[i]); }
    const box = [a - 70, b - 70, c + 70, d + 70].map((v, i) => clamp(i < 2 ? Math.floor(gi(v)) : Math.ceil(gi(v)), 0, N - 1));
    return { r, f: nearestField(r, box) };
  });
  yield 0.2;
  // --- per-sample flat width to the left (stations need room for the pump lane and forecourt)
  const flatL = new Float32Array(main.n);
  for (const st of track.stations) for (let i = 0; i < main.n; i++) { const d = Math.abs(track.delta(st.s, i * main.ds)); flatL[i] = Math.max(flatL[i], 24 * (1 - smooth(44, 78, d))); }
  let H = new Float32Array(N * N); const S = new Uint8Array(N * N), E = new Float32Array(N * N);
  const o = {}, p = {}, w = new Float64Array(nz);
  // q: what a zone's ground()/surface() may use. d, base are smooth everywhere; s, lat, side, roadY jump where the nearest road changes (far from the road).
  const q = { d: 0, base: 0, s: 0, lat: 0, side: 1, hw: 0, roadY: 0, route: '', weight: 0 };
  for (let Z = 0; Z < N; Z++) {
    const z = M0 + Z * C, gz = Math.min(cn - 1.001, Z * C / cc), Z0 = Math.floor(gz), fz = gz - Z0;
    for (let X = 0; X < N; X++) {
      const c = Z * N + X, x = M0 + X * C, gx = Math.min(cn - 1.001, X * C / cc), X0 = Math.floor(gx), fx = gx - X0;
      const A = Z0 * cn + X0, w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
      q.base = cb[A] * w00 + cb[A + 1] * w10 + cb[A + cn] * w01 + cb[A + cn + 1] * w11;
      const k = fm.F[c]; projectCell(main, k, x, z, o);
      const left = o.lat < 0, flat = o.hw + (left ? flatL[k] : 0) + 1.5;
      let ed = Math.max(0, o.d - flat), wm = 0, sy = 0, sw = 0, best = o.d - o.hw;
      q.s = o.s; q.lat = o.lat; q.side = left ? -1 : 1; q.hw = o.hw; q.roadY = o.y; q.route = 'main';
      let surf = o.d < o.hw ? main.surf[k] : -1, sh = 0;
      let tot = 0; for (let g = 0; g < nz; g++) { const j = A * nz + g; w[g] = cw[j] * w00 + cw[j + nz] * w10 + cw[j + cn * nz] * w01 + cw[j + (cn + 1) * nz] * w11; if (w[g] < 0.015) w[g] = 0; tot += w[g]; }
      let top = 0; for (let g = 0; g < nz; g++) { w[g] /= tot; if (w[g] > w[top]) top = g; const sd = zones[g].shoulder; if (w[g]) sh += w[g] * (typeof sd === 'function' ? sd(q) : sd); }
      const add = (dist, y, share = 1) => { const v = share * (1 - smooth(0, sh, dist)); if (v > 0) { const v2 = v * v; sy += v2 * y; sw += v2; if (v > wm) wm = v; } };
      add(ed, o.y - clamp(o.lat, -flat, flat) * o.bank);
      for (const u of subs) {
        const X1 = X - u.f.x0, Z1 = Z - u.f.z0; if (X1 < 0 || Z1 < 0 || X1 >= u.f.W || Z1 >= u.f.H) continue;
        const j = u.f.F[Z1 * u.f.W + X1]; projectCell(u.r, j, x, z, p); const e2 = Math.max(0, p.d - p.hw - 1);
        add(e2, p.y - clamp(p.lat, -p.hw, p.hw) * p.bank, smooth(-1, 5, o.d - o.hw));      // the side road starts beside the main road: it must not lift it into a bump
        if (p.d - p.hw < best) { best = p.d - p.hw; ed = Math.min(ed, e2); q.route = u.r.id; q.side = p.lat < 0 ? -1 : 1; q.lat = p.lat; q.hw = p.hw; q.roadY = p.y; if (p.d < p.hw && surf < 0) surf = u.r.surf[j]; }
      }
      q.d = ed; E[c] = best;
      let g0 = 0; if (wm < 0.999) for (let g = 0; g < nz; g++) if (w[g]) { q.weight = w[g]; g0 += w[g] * zones[g].ground(x, z, q); }
      H[c] = wm > 0 ? g0 + (sy / sw - g0) * wm : g0;
      q.weight = w[top];
      { // ragged zone borders: which zone paints this cell wobbles with noise where two zones meet
        let b = -1; for (let g = 0; g < nz; g++) if (w[g]) { const j = w[g] + 0.28 * fbm(x / 34 + g * 31, z / 34 - g * 17, 3); if (j > b) { b = j; top = g; } }
      }
      const v = zones[top].surface ? zones[top].surface(x, z, q, surf) : -1;
      S[c] = v >= 0 ? v : surf >= 0 ? surf : SURF.loose;
    }
    if (Z % 80 === 79) yield 0.2 + 0.6 * Z / N;
  }
  { // one 1-4-1 pass: takes the grid noise out of the slope
    const G = new Float32Array(N * N);
    for (let Z = 0; Z < N; Z++) for (let X = 0; X < N; X++) { const c = Z * N + X; G[c] = (H[Z * N + Math.max(0, X - 1)] + 4 * H[c] + H[Z * N + Math.min(N - 1, X + 1)]) / 6; }
    for (let Z = 0; Z < N; Z++) for (let X = 0; X < N; X++) { const c = Z * N + X; H[c] = (G[Math.max(0, Z - 1) * N + X] + 4 * G[c] + G[Math.min(N - 1, Z + 1) * N + X]) / 6; }
  }
  for (let c = 0; c < N * N; c++) { const dep = WATER_Y - H[c]; if (dep > 0.03) S[c] = dep > 0.95 ? SURF.deep : SURF.water; }
  yield 0.86;

  const terrain = makeTerrain(track, zones, H, S, E);
  yield 0.92;
  terrain.addSteepWalls();
  yield 0.96;
  terrain.buildZones();
  return terrain;
}

function makeTerrain(track, zones, H, S, E) {
  const cells = Array.from({ length: HN * HN }, () => []);
  const cellOf = (x, z) => clamp(Math.floor((z - M0) / HASH), 0, HN - 1) * HN + clamp(Math.floor((x - M0) / HASH), 0, HN - 1);
  const T = { ...MAP, track, H, S, E, waterY: WATER_Y, ramps: [], decks: [], props: [], hazards: [], pickups: [], walls: [], colliders: [] };

  /** Smooth ground height without ramps or decks (Catmull-Rom over the grid: passes through every mesh vertex). */
  T.ground = (x, z) => {
    const fx = clamp(gi(x), 1, N - 2.001), fz = clamp(gi(z), 1, N - 2.001), X = Math.floor(fx), Z = Math.floor(fz), u = fx - X, v = fz - Z;
    const a0 = u * (-0.5 + u * (1 - 0.5 * u)), a1 = 1 + u * u * (-2.5 + 1.5 * u), a2 = u * (0.5 + u * (2 - 1.5 * u)), a3 = u * u * (-0.5 + 0.5 * u);
    const b0 = v * (-0.5 + v * (1 - 0.5 * v)), b1 = 1 + v * v * (-2.5 + 1.5 * v), b2 = v * (0.5 + v * (2 - 1.5 * v)), b3 = v * v * (-0.5 + 0.5 * v);
    let c = (Z - 1) * N + X; const r0 = H[c - 1] * a0 + H[c] * a1 + H[c + 1] * a2 + H[c + 2] * a3;
    c += N; const r1 = H[c - 1] * a0 + H[c] * a1 + H[c + 1] * a2 + H[c + 2] * a3;
    c += N; const r2 = H[c - 1] * a0 + H[c] * a1 + H[c + 1] * a2 + H[c + 2] * a3;
    c += N; const r3 = H[c - 1] * a0 + H[c] * a1 + H[c + 1] * a2 + H[c + 2] * a3;
    return r0 * b0 + r1 * b1 + r2 * b2 + r3 * b3;
  };
  const deckAt = (x, z) => {                          // height of a deck at x,z or -Infinity
    let h = -Infinity;
    for (const d of T.decks) {
      if (x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1) continue;
      const r = d.route; let b = 1e9, k = 0; for (let i = d.i0; i <= d.i1; i++) { const q = (x - r.x[i]) ** 2 + (z - r.z[i]) ** 2; if (q < b) { b = q; k = i; } }
      const al = (x - r.x[k]) * r.tx[k] + (z - r.z[k]) * r.tz[k], lat = -(x - r.x[k]) * r.tz[k] + (z - r.z[k]) * r.tx[k];
      if (Math.abs(lat) > r.hw[k] || (k === d.i0 && al < -0.05) || (k === d.i1 && al > 0.05)) continue;
      const j = clamp(k + (al < 0 ? -1 : 1), d.i0, d.i1), y = d.y[k - d.i0] + (d.y[j - d.i0] - d.y[k - d.i0]) * Math.min(1, Math.abs(al) / r.ds);
      if (y > h) h = y;
    }
    return h;
  };
  const rampRise = (r, x, z) => {
    const dx = x - r.x, dz = z - r.z, a = dx * r.sin + dz * r.cos; if (a < 0 || a > r.len) return 0;
    if (Math.abs(dx * r.cos - dz * r.sin) > r.hw) return 0;
    return a < r.blend ? r.m * a * a / (2 * r.blend) : r.m * (a - r.blend / 2);
  };
  const baseAt = (x, z) => Math.max(T.ground(x, z), T.decks.length ? deckAt(x, z) : -Infinity);
  T.rampRise = rampRise;
  /** Topmost surface under a ramp: ground or deck. */
  T.base = baseAt;
  /** Drivable height at x,z for something currently at height yHint (ramps and decks count only if reachable). Pass Infinity for the topmost surface. */
  T.height = (x, z, yHint = Infinity) => {
    let h = T.ground(x, z);
    if (T.decks.length) { const d = deckAt(x, z); if (d > h && d <= yHint + STEP) h = d; }
    const base = h; for (const r of T.ramps) { const u = rampRise(r, x, z); if (u > 0 && base + u > h && base + u <= yHint + STEP) h = base + u; }
    return h;
  };
  /** Surface id under x,z. With yHint, ramps and decks above mud or water count as firm road. */
  T.surface = (x, z, yHint) => {
    if (yHint !== undefined) {
      if (T.decks.length) { const d = deckAt(x, z); if (d > -Infinity && yHint > d - STEP) return SURF.dirt; }
      for (const r of T.ramps) if (rampRise(r, x, z) > 0.1) return SURF.tar;
    }
    return S[Math.round(clamp(gi(z), 0, N - 1)) * N + Math.round(clamp(gi(x), 0, N - 1))];
  };
  /** Metres to the nearest road edge (negative on the road). Decks excluded. */
  T.edge = (x, z) => E[Math.round(clamp(gi(z), 0, N - 1)) * N + Math.round(clamp(gi(x), 0, N - 1))];
  T.normal = (x, z, out) => { const e = 0.75, a = T.ground(x - e, z) - T.ground(x + e, z), b = T.ground(x, z - e) - T.ground(x, z + e), l = 1 / Math.hypot(a, 2 * e, b); out.x = a * l; out.y = 2 * e * l; out.z = b * l; return out; };
  T.query = (x, z) => cells[cellOf(x, z)];           // every collider that can touch a point within 3.6 m of this cell
  T.addCollider = (c) => {
    const r = (c.r || 0) + 3.6, x0 = (c.type === 'seg' ? Math.min(c.ax, c.bx) : c.x) - r, x1 = (c.type === 'seg' ? Math.max(c.ax, c.bx) : c.x) + r, z0 = (c.type === 'seg' ? Math.min(c.az, c.bz) : c.z) - r, z1 = (c.type === 'seg' ? Math.max(c.az, c.bz) : c.z) + r;
    const a = clamp(Math.floor((x0 - M0) / HASH), 0, HN - 1), b = clamp(Math.floor((x1 - M0) / HASH), 0, HN - 1), e = clamp(Math.floor((z0 - M0) / HASH), 0, HN - 1), f = clamp(Math.floor((z1 - M0) / HASH), 0, HN - 1);
    for (let Z = e; Z <= f; Z++) for (let X = a; X <= b; X++) cells[Z * HN + X].push(c);
    T.colliders.push(c); return c;
  };

  // Contour of "too steep to climb", one-sided: blocks from below, lets cars fall off from above.
  T.addSteepWalls = () => {
    const sl = new Float32Array(N * N);
    for (let Z = 1; Z < N - 1; Z++) for (let X = 1; X < N - 1; X++) { const c = Z * N + X; if (E[c] > 80) continue; sl[c] = Math.hypot(H[c + 1] - H[c - 1], H[c + N] - H[c - N]) / (2 * C); }
    let count = 0;
    for (let Z = 1; Z < N - 2; Z++) for (let X = 1; X < N - 2; X++) {
      const c = Z * N + X, v = [sl[c], sl[c + 1], sl[c + N + 1], sl[c + N]], on = v.map((q) => q > STEEP), k = on.reduce((a, b) => a + b, 0); if (k === 0 || k === 4) continue;
      const P = [[X, Z], [X + 1, Z], [X + 1, Z + 1], [X, Z + 1]], pts = [];
      for (let e = 0; e < 4; e++) { const f = (e + 1) % 4; if (on[e] !== on[f]) { const t = (STEEP - v[e]) / (v[f] - v[e]); pts.push([M0 + C * (P[e][0] + (P[f][0] - P[e][0]) * t), M0 + C * (P[e][1] + (P[f][1] - P[e][1]) * t)]); } }
      for (let i = 0; i + 1 < pts.length; i += 2) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1], mx = (ax + bx) / 2, mz = (az + bz) / 2, L = Math.hypot(bx - ax, bz - az); if (L < 0.05) continue;
        let gx = T.ground(mx - 1, mz) - T.ground(mx + 1, mz), gz = T.ground(mx, mz - 1) - T.ground(mx, mz + 1);        // downhill
        let nx = -(bz - az) / L, nzz = (bx - ax) / L; if (nx * gx + nzz * gz < 0) { nx = -nx; nzz = -nzz; }
        T.addCollider({ type: 'seg', ax, az, bx, bz, r: 0.05, top: T.ground(mx, mz) + 2.5, nx, nz: nzz, bounce: 0.2, kind: 'cliff' }); count++;
      }
    }
    T.steepCount = count;
  };

  T.buildZones = () => {
    // decks: the solid spans of deck routes, eased onto the ground at both ends
    for (const r of track.shortcuts) if (r.deck) {
      let a = 0, b = r.n - 1; const loc = {};
      const edge = (i) => { track.locate(r.x[i], r.z[i], null, loc); return loc.route === track.main ? loc.d - loc.hw : 1; };
      while (a < r.n && edge(a) < -2.5) a++; while (b > 0 && edge(b) < -2.5) b--;
      const mid = (a + b) >> 1, gap = Math.round(7 / r.ds);                                                             // a 14 m hole in the middle
      const span = (i0, i1) => { const d = { route: r, i0, i1, y: new Float32Array(i1 - i0 + 1), x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
        for (let i = i0; i <= i1; i++) { const e = Math.min(smooth(0, 14, (i - a) * r.ds), smooth(0, 14, (b - i) * r.ds)), g = T.ground(r.x[i], r.z[i]); d.y[i - i0] = g + 0.05 + (r.y[i] - g - 0.05) * e; const m = r.hw[i] + 1; d.x0 = Math.min(d.x0, r.x[i] - m); d.x1 = Math.max(d.x1, r.x[i] + m); d.z0 = Math.min(d.z0, r.z[i] - m); d.z1 = Math.max(d.z1, r.z[i] + m); }
        return d; };
      T.decks.push(span(a, mid - gap), span(mid + gap, b)); r.gap = [(mid - gap) * r.ds, (mid + gap) * r.ds];
    }
    for (let g = 0; g < zones.length; g++) {
      const zone = zones[g]; if (!zone.build) continue;
      let seed = (g + 1) * 7919;
      const rng = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const route = (id) => (id ? track.shortcuts.find((r) => r.id === id) : track.main);
      const ctx = { track, terrain: T, rng, at: (s, lat, id) => track.at(s, lat, route(id)), height: T.ground, edge: T.edge, noise2, fbm, ridge };
      const out = zone.build(ctx) || {};
      for (const p of out.props || []) { const q = { zone: zone.id, yaw: 0, scale: 1, r: 0, top: 2, ...p }; if (q.y === undefined) q.y = T.ground(q.x, q.z); T.props.push(q);
        if (q.r > 0) T.addCollider({ type: 'circle', x: q.x, z: q.z, r: q.r, top: q.y + q.top, bounce: q.bounce ?? 0.3, kind: q.kind }); }
      for (const d of out.ramps || []) addRamp(d, zone.id, route(d.route));
      for (const d of out.walls || []) addWall(d, zone.id, route(d.route));
      for (const d of out.segs || []) T.addCollider({ type: 'seg', r: 0.2, bounce: 0.3, ...d });
      for (const h of out.hazards || []) T.hazards.push({ zone: zone.id, ...h });
      for (const k of out.pickups || []) { const p = track.at(k.s, k.lat || 0, route(k.route)); T.pickups.push({ zone: zone.id, kind: k.kind, x: p.x, z: p.z, y: T.height(p.x, p.z), s: k.s, lat: k.lat || 0, route: k.route }); }
    }
    T.pickups.forEach((p, i) => { p.id = i; }); T.hazards.forEach((h, i) => { h.id = i; });
  };
  // s is where the LIP is. The ramp runs up to it over `len` metres.
  function addRamp(d, zone, route) {
    const lip = track.at(d.s, d.lat || 0, route), base = track.at(d.s - d.len, d.lat || 0, route), yaw = Math.atan2(lip.x - base.x, lip.z - base.z), ang = d.angle * Math.PI / 180, len = d.len;
    const r = { id: T.ramps.length, zone, kind: d.kind || 'scrap', x: lip.x - Math.sin(yaw) * len, z: lip.z - Math.cos(yaw) * len, yaw, sin: Math.sin(yaw), cos: Math.cos(yaw), hw: d.hw, len, blend: Math.min(d.blend ?? 8, len), m: Math.tan(ang), angle: ang, s: d.s, lat: d.lat || 0, lipX: lip.x, lipZ: lip.z };
    r.rise = r.m * (len - r.blend / 2); T.ramps.push(r);
    const pt = (a, b) => [r.x + r.sin * a + r.cos * b, r.z + r.cos * a - r.sin * b];                                   // b > 0 = left of travel
    const face = (A, B, nx, nz, rise) => { if (rise < 0.9) return; const mx = (A[0] + B[0]) / 2, mz = (A[1] + B[1]) / 2; T.addCollider({ type: 'seg', ax: A[0], az: A[1], bx: B[0], bz: B[1], r: 0.1, top: baseAt(mx, mz) + rise - 0.75, nx, nz, bounce: 0.25, kind: 'ramp' }); };
    face(pt(len, r.hw), pt(len, -r.hw), r.sin, r.cos, r.rise);
    const k = Math.max(3, Math.round(len / 3));
    for (let i = 0; i < k; i++) { const a = len * i / k, b = len * (i + 1) / k, mid = (a + b) / 2, h = mid < r.blend ? r.m * mid * mid / (2 * r.blend) : r.m * (mid - r.blend / 2); face(pt(a, r.hw), pt(b, r.hw), r.cos, -r.sin, h); face(pt(a, -r.hw), pt(b, -r.hw), -r.cos, r.sin, h); }
  }
  // A barrier that follows the road edge. off = metres beyond the edge.
  // Low ones stop cars from the road side only: whoever ended up behind one can always drive back.
  function addWall(d, zone, route) {
    const step = 4, pts = [], sg = d.side === 'L' ? -1 : 1, low = (d.top ?? 1.3) < 2, facing = (a, b) => { const l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return { nx: sg * (b.z - a.z) / l, nz: -sg * (b.x - a.x) / l }; }, n = Math.max(1, Math.round((d.s1 - d.s0) / step));
    for (let i = 0; i <= n; i++) { const s = d.s0 + (d.s1 - d.s0) * i / n, h = track.at(s, 0, route).hw, p = track.at(s, sg * (h + (d.off ?? 0.8)), route); pts.push({ x: p.x, z: p.z, y: T.height(p.x, p.z), yaw: p.yaw, s }); }
    for (let i = 0; i < n; i++) T.addCollider({ type: 'seg', ax: pts[i].x, az: pts[i].z, bx: pts[i + 1].x, bz: pts[i + 1].z, r: d.r ?? 0.3, top: Math.max(pts[i].y, pts[i + 1].y) + (d.top ?? 1.3), bounce: d.bounce ?? 0.2, kind: d.kind || 'barrier', ...(low && facing(pts[i], pts[i + 1])) });
    T.walls.push({ zone, kind: d.kind || 'barrier', side: d.side, pts, top: d.top ?? 1.3 });
  }
  return T;
}

/** Builds everything in one go (Node, tests). */
export function createTerrain(track, zoneDefs) { const g = bakeTerrain(track, zoneDefs); let r; do r = g.next(); while (!r.done); return r.value; }
/** Builds without freezing the page; reports progress 0..1. */
export async function createTerrainAsync(track, zoneDefs, onProgress) {
  const g = bakeTerrain(track, zoneDefs); let t = performance.now();
  for (;;) { const r = g.next(); if (r.done) { onProgress?.(1); return r.value; } onProgress?.(r.value); if (performance.now() - t > 30) { await new Promise((f) => setTimeout(f)); t = performance.now(); } }
}
