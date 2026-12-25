// Tiling procedural textures, generated once on the CPU (about 0.25 s in total, each made on first use).
// Shaders read these instead of evaluating noise per pixel: one filtered, mip-mapped tap replaces 20+ hash calls,
// which is what makes the sand affordable on an integrated GPU and keeps it from shimmering at distance.
import * as THREE from 'three';

function rng(seed) {                                             // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Periodic gradient noise, `f` cells across a w*w field, added into `out` with amplitude `amp`. */
function addPerlin(out, w, f, seed, amp, fold) {
  const r = rng(seed), gx = new Float32Array(f * f), gy = new Float32Array(f * f);
  for (let i = 0; i < f * f; i++) { const a = r() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const step = f / w;
  for (let y = 0; y < w; y++) {
    const fy = y * step, iy = Math.floor(fy), ty = fy - iy, y0 = (iy % f) * f, y1 = ((iy + 1) % f) * f, sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
    for (let x = 0; x < w; x++) {
      const fx = x * step, ix = Math.floor(fx), tx = fx - ix, x0 = ix % f, x1 = (ix + 1) % f, sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
      const a = gx[y0 + x0] * tx + gy[y0 + x0] * ty, b = gx[y0 + x1] * (tx - 1) + gy[y0 + x1] * ty;
      const c = gx[y1 + x0] * tx + gy[y1 + x0] * (ty - 1), d = gx[y1 + x1] * (tx - 1) + gy[y1 + x1] * (ty - 1);
      const n = (a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy) * 1.5;
      out[y * w + x] += amp * (fold ? Math.abs(n) * 2 - 0.5 : n);
    }
  }
}

/** Periodic fractal noise in about -1..1. `fold` gives billows (rounded lumps with creases). */
export function fbm(w, f, octaves, seed, { gain = 0.5, fold = false } = {}) {
  const out = new Float32Array(w * w);
  for (let o = 0, a = 1; o < octaves && f * 2 ** o <= w; o++, a *= gain) addPerlin(out, w, f * 2 ** o, seed + o * 101, a, fold);
  return out;
}

/** Periodic Voronoi, f by fy cells. Returns edge distance (0 on a cell border), a random value per cell, and the offset to the cell centre. */
export function cells(w, f, seed, { jitter = 0.9, warp = null, warpAmp = 0, fy: rows = f } = {}) {
  const r = rng(seed), px = new Float32Array(f * rows), py = new Float32Array(f * rows), id = new Float32Array(f * rows);
  for (let i = 0; i < f * rows; i++) { px[i] = 0.5 + (r() - 0.5) * jitter; py[i] = 0.5 + (r() - 0.5) * jitter; id[i] = r(); }
  const edge = new Float32Array(w * w), rand = new Float32Array(w * w), ox = new Float32Array(w * w), oy = new Float32Array(w * w), step = f / w, stepY = rows / w;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x;
    let fx = x * step, fy = y * stepY;
    if (warp) { fx += warp[k] * warpAmp; fy += warp[((y + (w >> 1)) % w) * w + ((x + (w >> 2)) % w)] * warpAmp; }
    const ix = Math.floor(fx), iy = Math.floor(fy);
    let d1 = 9, bx = 0, by = 0, bid = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const c = (((iy + j) % rows + rows) % rows) * f + ((ix + i) % f + f) % f, dx = ix + i + px[c] - fx, dy = iy + j + py[c] - fy, d = dx * dx + dy * dy;
      if (d < d1) { d1 = d; bx = dx; by = dy; bid = c; }
    }
    let e = 9;                                                    // second pass: true distance to the nearest border line
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const c = (((iy + j) % rows + rows) % rows) * f + ((ix + i) % f + f) % f, dx = ix + i + px[c] - fx, dy = iy + j + py[c] - fy, vx = dx - bx, vy = dy - by, l = vx * vx + vy * vy;
      if (l > 1e-5) { const d = ((bx + dx) * 0.5 * vx + (by + dy) * 0.5 * vy) / Math.sqrt(l); if (d < e) e = d; }
    }
    edge[k] = e; rand[k] = id[bid]; ox[k] = bx; oy[k] = by;
  }
  return { edge, rand, ox, oy };
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Packs a height field into a texture: RG = slope (n.xy), B = height 0..1, A = `mask` 0..1. */
function packNormal(h, w, strength, mask, name) {
  const d = new Uint8Array(w * w * 4);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const k = y * w + x, xl = y * w + ((x + w - 1) % w), xr = y * w + ((x + 1) % w), yu = ((y + w - 1) % w) * w + x, yd = ((y + 1) % w) * w + x;
    let nx = (h[xl] - h[xr]) * strength, ny = (h[yu] - h[yd]) * strength;
    const l = Math.sqrt(nx * nx + ny * ny + 1); nx /= l; ny /= l;
    d[k * 4] = (nx * 0.5 + 0.5) * 255; d[k * 4 + 1] = (ny * 0.5 + 0.5) * 255; d[k * 4 + 2] = clamp01(h[k]) * 255; d[k * 4 + 3] = clamp01(mask[k]) * 255;
  }
  return wrap(d, w, name);
}

function wrap(data, w, name) {
  const t = new THREE.DataTexture(data, w, w, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.name = name; t.needsUpdate = true;
  return t;
}

const make = {
  // R broad fbm, G medium fbm, B per-texel random, A billows. All 0..1.
  noise() {
    const w = 256, a = fbm(w, 4, 5, 11), b = fbm(w, 16, 4, 23), c = fbm(w, 6, 5, 37, { fold: true }), r = rng(5), d = new Uint8Array(w * w * 4);
    for (let i = 0; i < w * w; i++) {
      d[i * 4] = clamp01(a[i] * 0.62 + 0.5) * 255; d[i * 4 + 1] = clamp01(b[i] * 0.62 + 0.5) * 255;
      d[i * 4 + 2] = r() * 255; d[i * 4 + 3] = clamp01(c[i] * 0.55 + 0.42) * 255;
    }
    return wrap(d, w, 'noise');
  },
  // Wind ripples (18 per tile): long parallel crests, a gentle windward side and a short slip face, forking where neighbours merge. A = grain.
  sand() {
    const w = 512, big = fbm(w, 2, 3, 71), side = fbm(w, 5, 3, 73), fine = fbm(w, 32, 3, 77), h = new Float32Array(w * w), g = new Float32Array(w * w), r = rng(9);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x, ph = (y / w) * 18 + big[k] * 0.95 + side[k] * 0.42, t = ph - Math.floor(ph), q = 0.55 + 0.45 * smooth(-0.55, 0.25, side[((y + 90) % w) * w + x]);
      const crest = t < 0.60 ? smooth(0, 0.60, t) : 1 - smooth(0.60, 1, t);
      h[k] = 0.2 + crest * 0.62 * q + fine[k] * 0.05;
      g[k] = clamp01(0.5 + fine[k] * 0.35 + (r() - 0.5) * 0.8);
    }
    return packNormal(h, w, 2.1, g, 'sand');
  },
  // Weathered stone: blocks that sit at different heights and tilt, so most borders are lit steps; open cracks show only in places.
  rock() {
    const w = 512, warp = fbm(w, 4, 5, 131), pit = fbm(w, 14, 5, 139, { gain: 0.62 }), bil = fbm(w, 4, 6, 149, { fold: true, gain: 0.55 }), where = fbm(w, 3, 3, 163);
    const big = cells(w, 3, 151, { warp, warpAmp: 0.38, fy: 5 }), small = cells(w, 7, 157, { warp, warpAmp: 0.34, fy: 10 }), h = new Float32Array(w * w), m = new Float32Array(w * w);
    const tilt = (c, i) => { const a = c.rand[i] * 40; return c.ox[i] * Math.cos(a) + c.oy[i] * Math.sin(a); };
    for (let i = 0; i < w * w; i++) {
      const open = smooth(-0.05, 0.4, where[i]), wide = 0.02 + 0.05 * open, c1 = (1 - smooth(0.0, wide, big.edge[i])) * smooth(-0.35, 0.15, where[i]), c2 = (1 - smooth(0.0, 0.05, small.edge[i])) * smooth(0.60, 0.80, small.rand[i]) * open;
      h[i] = 0.46 + (big.rand[i] - 0.5) * 0.30 + tilt(big, i) * 0.17 + (small.rand[i] - 0.5) * 0.13 + tilt(small, i) * 0.10 - bil[i] * 0.13 + pit[i] * 0.075 - c1 * 0.26 - c2 * 0.13;
      m[i] = Math.max(c1, c2 * 0.8);
    }
    return packNormal(h, w, 7, m, 'rock');
  },
  // Bedded cliff face: photo.js fills it; until then it shares the weathered stone.
  cliff() { const r = tex('rock').image; return wrap(r.data, r.width, 'cliff'); },
  // Small stones pressed into a hard road: photo.js fills it; until then it is flat and changes nothing.
  gravel() { return wrap(new Uint8Array([128, 128, 128, 0]), 1, 'gravel'); },
  // Dried polygons for salt crust and mud. B = distance to the border (0 on the crack), A = random per plate.
  plates() {
    const w = 512, warp = fbm(w, 8, 4, 211), bump = fbm(w, 12, 5, 223), c = cells(w, 7, 227, { warp, warpAmp: 0.2, jitter: 0.8 }), h = new Float32Array(w * w);
    for (let i = 0; i < w * w; i++) h[i] = smooth(0.0, 0.16, c.edge[i]) * 0.72 + smooth(0.1, 0.5, c.edge[i]) * -0.12 + 0.12 + bump[i] * 0.07;
    return packNormal(h, w, 7, c.rand, 'plates');
  },
  // Metal wear. R rust field, G scratches, B dents, A fine pitting.
  metal() {
    const w = 512, rust = fbm(w, 4, 6, 307, { gain: 0.62 }), dent = fbm(w, 5, 3, 311), pit = fbm(w, 48, 3, 313), d = new Uint8Array(w * w * 4), s = new Float32Array(w * w), r = rng(17);
    for (let n = 0; n < 420; n++) {                               // scratches: thin, mostly along one direction, faint ends
      let x = r() * w, y = r() * w; const a = (r() < 0.75 ? 0.15 : 1.3) + (r() - 0.5) * 0.7, len = 20 + r() * r() * 260, v = 0.25 + r() * 0.75, dx = Math.cos(a), dy = Math.sin(a);
      for (let t = 0; t < len; t++, x += dx, y += dy) { const k = ((y | 0) & (w - 1)) * w + ((x | 0) & (w - 1)); s[k] = Math.max(s[k], v * Math.sin((t / len) * Math.PI)); }
    }
    for (let i = 0; i < w * w; i++) {
      d[i * 4] = clamp01(rust[i] * 0.6 + 0.5) * 255; d[i * 4 + 1] = clamp01(s[i]) * 255;
      d[i * 4 + 2] = clamp01(dent[i] * 0.6 + 0.5) * 255; d[i * 4 + 3] = clamp01(pit[i] * 0.6 + 0.5) * 255;
    }
    return wrap(d, w, 'metal');
  },
  // Flaking rust and pitted steel as slopes. A = where flakes have lifted.
  rust() {
    const w = 256, a = fbm(w, 12, 5, 331, { gain: 0.65 }), b = cells(w, 14, 337, { warp: a, warpAmp: 0.9 }), h = new Float32Array(w * w), m = new Float32Array(w * w);
    for (let i = 0; i < w * w; i++) { h[i] = 0.5 + a[i] * 0.26 + (b.rand[i] - 0.5) * 0.16; m[i] = b.rand[i]; }
    return packNormal(h, w, 4, m, 'rust');
  },
  // Light thrown by moving water. R = a net of thin bright threads, G = soft patches where it is in focus. The shader takes the min of two
  // drifting taps, so the net brightens and dies as the patches slide over it. B = warp.
  caustic() {
    const w = 512, warp = fbm(w, 5, 4, 401), a = cells(w, 8, 409, { warp, warpAmp: 0.55 }), b = cells(w, 13, 419, { warp, warpAmp: 0.6 }), focus = fbm(w, 6, 3, 433), d = new Uint8Array(w * w * 4), net = (e, r) => Math.pow(1 - smooth(0, r, e), 1.7);
    for (let i = 0; i < w * w; i++) {
      d[i * 4] = Math.max(net(a.edge[i], 0.24), 0.62 * net(b.edge[i], 0.20), 0.18 * net(a.edge[i], 0.5)) * 255; d[i * 4 + 1] = clamp01(0.66 + focus[i] * 0.75) * 255;
      d[i * 4 + 2] = clamp01(warp[i] * 0.6 + 0.5) * 255; d[i * 4 + 3] = 255;
    }
    return wrap(d, w, 'caustic');
  },
  // Water surface slopes from summed periodic noise. RG = slope, B = height, A = foam lace.
  waves() {
    const w = 256, a = fbm(w, 5, 4, 503, { gain: 0.42 }), f = cells(w, 9, 509, { warp: a, warpAmp: 0.5 }), h = new Float32Array(w * w), m = new Float32Array(w * w);
    for (let i = 0; i < w * w; i++) { h[i] = a[i] * 0.5 + 0.5; m[i] = 1 - smooth(0.02, 0.24, f.edge[i]); }
    return packNormal(h, w, 6, m, 'waves');
  },
};

const cache = {};
/** Shared tiling texture by name: 'noise' | 'sand' | 'rock' | 'cliff' | 'gravel' | 'plates' | 'metal' | 'rust' | 'caustic' | 'waves'. */
export function tex(name) { return (cache[name] ??= make[name]()); }
