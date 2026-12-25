// Photographed stone, sand, gravel and rust, poured into the procedural textures of noise.js. Same channels and the same spread
// of values, so no shader threshold or material setting changes; a file that does not load leaves the procedural texture in place.
// The files hold R,G = slope along u and v, B = height, rows from bottom to top (rust.jpg: R = rust, G = brightness). See assets/CREDITS.md.
import { tex } from './noise.js';
import { grungeTexture } from '../cars/material.js';

const DIR = new URL('../../assets/textures/', import.meta.url).href;

async function pixels(name, size) {
  const r = await fetch(`${DIR}${name}.jpg`); if (!r.ok) throw new Error(`${name}.jpg: ${r.status}`);
  const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), w = Math.min(size, b.width);
  const x = new OffscreenCanvas(w, w).getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, w, w); b.close();
  return { w, data: new Uint8Array(x.getImageData(0, 0, w, w).data.buffer) };
}
const histogram = (d, ch) => { const h = new Float64Array(256); for (let i = ch; i < d.length; i += 4) h[d[i]]++; for (let i = 1; i < 256; i++) h[i] += h[i - 1]; for (let i = 0; i < 256; i++) h[i] /= h[255]; return h; };
/** Lookup table that gives values with distribution `from` the distribution `to` (both cumulative). */
function match(from, to, flip = false) {
  const out = new Uint8Array(256);
  for (let i = 0, k = 0; i < 256; i++) { const v = flip ? 255 - i : i, p = flip ? 1 - (v ? from[v - 1] : 0) : from[v]; while (k < 255 && to[k] < p) k++; out[v] = k; }
  return out;
}
/** Channel `ch` of a square RGBA image at 0..1, bilinear and wrapping. */
function sample(d, w, ch, u, v) {
  const x = u * w - 0.5, y = v * w - 0.5, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, g = (p, q) => d[(((q + w) % w) * w + (p + w) % w) * 4 + ch];
  return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
}
function swap(t, data, w) { t.dispose(); t.image = { data, width: w, height: w }; t.needsUpdate = true; }

/** `like`: cumulative histograms [height, mask] the shaders were tuned for; null keeps the photo's own. The mask marks the dark cracks; `grain` keeps the old random one. */
async function stone(name, size, like, grain) {
  const t = tex(name), old = t.image, { data, w } = await pixels(name, size), own = histogram(data, 2);
  const h = like ? match(own, like[0]) : null, m = like ? match(own, like[1], true) : null;
  for (let i = 0; i < data.length; i += 4) {
    const b = data[i + 2], p = i >> 2; if (h) data[i + 2] = h[b];
    data[i + 3] = grain ? sample(old.data, old.width, 3, (p % w + 0.5) / w, ((p / w | 0) + 0.5) / w) : m ? m[b] : 255 - b;
  }
  swap(t, data, w);
}
/** Rust that runs down the plate, for the metal texture and the one every car and prop shares. */
async function rust(size) {
  const { data, w } = await pixels('rust', size), K = histogram(data, 0), L = histogram(data, 1);
  for (const [t, field, fine] of [[tex('metal'), 0, 3], [grungeTexture(), 0, 2]]) {
    const old = t.image, k = match(K, histogram(old.data, field)), l = match(L, histogram(old.data, fine)), out = new Uint8Array(w * w * 4);
    for (let y = 0, i = 0; y < w; y++) for (let x = 0; x < w; x++, i += 4) for (let c = 0; c < 4; c++) out[i + c] = c === field ? k[data[i]] : c === fine ? l[data[i + 1]] : sample(old.data, old.width, c, (x + 0.5) / w, (y + 0.5) / w);
    swap(t, out, w);
  }
}

/** Call once, before the first frame. Resolves when everything that could be loaded is in place. */
export async function pourPhotos(quality = 'high') {
  const big = quality === 'low' ? 512 : 1024, half = big / 2, rock = tex('rock').image.data, like = [histogram(rock, 2), histogram(rock, 3)], ripples = [histogram(tex('sand').image.data, 2), null];
  ripples[1] = ripples[0]; tex('cliff'); tex('gravel');
  const jobs = await Promise.allSettled([stone('cliff', big, like), stone('rock', big, like), stone('sand', 512, ripples, true), stone('gravel', 512, null), rust(half)]);
  for (const j of jobs) if (j.status === 'rejected') console.warn(`[photo] kept the procedural texture: ${j.reason.message}`);
}
