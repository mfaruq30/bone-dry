// Deterministic value/gradient noise for terrain. Pure JS, same result in Node and the browser.
const P = new Uint8Array(512);
{ // fixed permutation from a small LCG so every run builds the same world
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 20261224;
  for (let i = 255; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
}
const GX = [1, -1, 1, -1, 1, -1, 0, 0], GZ = [1, 1, -1, -1, 0, 0, 1, -1];
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

/** Gradient noise, about -1..1. */
export function noise2(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, X = xi & 255, Z = zi & 255;
  const g = (h, a, b) => GX[h & 7] * a + GZ[h & 7] * b;
  const u = fade(xf), v = fade(zf);
  const a = P[X] + Z, b = P[X + 1] + Z;
  const n00 = g(P[a], xf, zf), n10 = g(P[b], xf - 1, zf), n01 = g(P[a + 1], xf, zf - 1), n11 = g(P[b + 1], xf - 1, zf - 1);
  const p = n00 + (n10 - n00) * u, q = n01 + (n11 - n01) * u;
  return (p + (q - p) * v) * 1.4;
}
/** Fractal noise, about -1..1. */
export function fbm(x, z, octaves = 4, gain = 0.5, lac = 2.03) {
  let a = 1, f = 1, s = 0, n = 0;
  for (let i = 0; i < octaves; i++) { s += a * noise2(x * f + i * 17.3, z * f - i * 9.1); n += a; a *= gain; f *= lac; }
  return s / n;
}
/** Sharp ridges, 0..1. */
export function ridge(x, z, octaves = 4, gain = 0.5) {
  let a = 1, f = 1, s = 0, n = 0;
  for (let i = 0; i < octaves; i++) { const r = 1 - Math.abs(noise2(x * f + i * 31.7, z * f + i * 11.9)); s += a * r * r; n += a; a *= gain; f *= 2.07; }
  return s / n;
}
/** Hash of an integer pair, 0..1. */
export function hash2(i, j) { const n = Math.imul(i * 374761393 + j * 668265263, 1274126177) >>> 0; return ((n ^ (n >>> 13)) >>> 0) / 4294967296; }
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
