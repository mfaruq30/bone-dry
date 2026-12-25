// Painted-metal kit for the 2D canvas: enamel plates with chips, rust and bolts, brush strokes, player shapes.
// Shared by the HUD (cached offscreen) and the menus (plates mounted behind DOM boxes).

export const C = {
  ink: '#14100C', soot: '#221D18', steel: '#3A3631', steelLight: '#6F685E',
  bone: '#EADFC4', boneDim: '#B7AB8F', teal: '#1E4B4C', tealDeep: '#143435',
  fuel: '#FFB020', fuelHot: '#FFE9A8', amber: '#F09A1A', red: '#D2341C', redDeep: '#7E1D10', rust: '#8A4420',
};
export const DISPLAY = '"Stick No Bills", "Arial Narrow", sans-serif';
export const LABEL = '"Gemunu Libre", "Arial Narrow", sans-serif';

/** Resolves when both UI faces are usable in a canvas. */
export function loadFonts() {
  return Promise.all(['800 40px "Stick No Bills"', '600 40px "Stick No Bills"', '500 20px "Gemunu Libre"', '700 20px "Gemunu Libre"', '800 20px "Gemunu Libre"']
    .map((f) => document.fonts.load(f, 'BONE dry 0123')));
}

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}

// ---------- tileable textures, built once ----------

function noiseField(size, cells, octaves, seed) {
  const out = new Float32Array(size * size), r = rng(seed);
  let amp = 1, total = 0, n = cells;
  for (let o = 0; o < octaves; o++) {
    const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = r();
    const step = n / size;
    for (let y = 0; y < size; y++) {
      const fy = y * step, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), ya = (y0 % n) * n, yb = ((y0 + 1) % n) * n;
      for (let x = 0; x < size; x++) {
        const fx = x * step, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), xa = x0 % n, xb = (x0 + 1) % n;
        const a = g[ya + xa] + (g[ya + xb] - g[ya + xa]) * sx, b = g[yb + xa] + (g[yb + xb] - g[yb + xa]) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp; amp *= 0.55; n *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const step01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function tile(size, shade) {
  const c = makeCanvas(size, size), g = c.getContext('2d'), im = g.createImageData(size, size), px = [0, 0, 0, 0];
  for (let i = 0; i < size * size; i++) { shade(i, px); im.data[i * 4] = px[0]; im.data[i * 4 + 1] = px[1]; im.data[i * 4 + 2] = px[2]; im.data[i * 4 + 3] = px[3]; }
  g.putImageData(im, 0, 0);
  return c;
}

let TEX = null;
export function textures() {
  if (TEX) return TEX;
  const S = 384, big = noiseField(S, 6, 5, 11), fine = noiseField(S, 32, 4, 23), chips = noiseField(S, 22, 4, 37), streak = noiseField(S, 9, 4, 51);
  const grit = rng(77), mask = (lo, hi, f) => tile(S, (i, p) => { p[0] = p[1] = p[2] = 0; p[3] = 255 * step01(lo, hi, f(i)); });
  TEX = {
    // bare steel with rust blooms
    metal: tile(S, (i, p) => {
      const n = big[i], f = fine[i], ru = step01(0.5, 0.62, n * 0.7 + f * 0.3), v = 52 + (f - 0.5) * 70 + (n - 0.5) * 30 + (grit() - 0.5) * 10;
      p[0] = v * (1 - ru) + (118 + (f - 0.5) * 120) * ru; p[1] = v * 0.97 * (1 - ru) + (62 + (f - 0.5) * 70) * ru; p[2] = v * 0.92 * (1 - ru) + (32 + (f - 0.5) * 40) * ru; p[3] = 255;
    }),
    // small chips scattered over a panel
    chipsFew: mask(0.655, 0.675, (i) => chips[i] * 0.75 + big[i] * 0.25),
    // broken paint for the edges
    chipsMany: mask(0.47, 0.51, (i) => chips[i] * 0.7 + fine[i] * 0.3),
    // faint blotches: alpha of black
    mottle: mask(0.35, 0.95, (i) => big[i] * 0.7 + streak[i] * 0.3),
    // dry-brush gaps
    bristle: tile(S, (i, p) => { const y = (i / S) | 0, x = i % S; p[0] = p[1] = p[2] = 0; p[3] = 255 * step01(0.50, 0.66, fine[((y * 3) % S) * S + ((x >> 3) % S)] * 0.75 + big[i] * 0.25); }),
  };
  return TEX;
}

// ---------- shapes ----------

/** Player symbol centred on 0,0. Never rely on colour alone. */
export function shapePath(g, shape, r) {
  g.beginPath();
  if (shape === 'circle') g.arc(0, 0, r * 0.95, 0, 7);
  else if (shape === 'triangle') { g.moveTo(0, -r * 1.08); g.lineTo(r * 1.05, r * 0.82); g.lineTo(-r * 1.05, r * 0.82); g.closePath(); }
  else if (shape === 'diamond') { g.moveTo(0, -r * 1.2); g.lineTo(r * 1.0, 0); g.lineTo(0, r * 1.2); g.lineTo(-r * 1.0, 0); g.closePath(); }
  else g.rect(-r * 0.86, -r * 0.86, r * 1.72, r * 1.72);
}

export const SHAPE_SVG = {
  triangle: 'M50 8 97 90H3Z', square: 'M12 12H88V88H12Z', circle: 'M50 6a44 44 0 1 0 .01 0Z', diamond: 'M50 2 94 50 50 98 6 50Z',
};

/** Petrol pump icon in a box of size s, centred on 0,0. */
export function pumpIcon(g, s, color) {
  g.save(); g.scale(s / 20, s / 20); g.fillStyle = color; g.strokeStyle = color;
  g.beginPath(); g.moveTo(-8, 10); g.lineTo(-8, -8); g.lineTo(-6, -10); g.lineTo(2, -10); g.lineTo(4, -8); g.lineTo(4, 10); g.closePath();
  g.moveTo(-5.4, -7); g.lineTo(-5.4, -2); g.lineTo(1.4, -2); g.lineTo(1.4, -7); g.closePath(); g.fill('evenodd');
  g.lineWidth = 1.9; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(4, 1); g.lineTo(6.6, 1); g.lineTo(6.6, 6); g.lineTo(9, 6); g.lineTo(9, -4.5); g.lineTo(5.6, -8); g.stroke();
  g.restore();
}

/** Chequered flag icon centred on 0,0. */
export function flagIcon(g, s, color) {
  g.save(); g.scale(s / 20, s / 20); g.fillStyle = color; g.fillRect(-8, -10, 2, 20);
  for (let y = 0; y < 3; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2 === 0) g.fillRect(-5 + x * 3.5, -9 + y * 3.8, 3.5, 3.8);
  g.fillRect(-6, -9.6, 15, 1); g.fillRect(-6, 2, 15, 1); g.restore();
}

/** Item icons, centred on 0,0, for a box of size s. */
export function itemIcon(g, item, s, ink = C.ink, hot = C.amber) {
  g.save(); g.scale(s / 40, s / 40); g.lineJoin = 'round'; g.lineCap = 'butt';
  if (item === 'oil') {                                   // tipped drum over a puddle
    g.fillStyle = ink; g.beginPath(); g.ellipse(4, 12, 15, 5, 0, 0, 7); g.ellipse(-8, 15, 9, 3, 0, 0, 7); g.fill();
    g.save(); g.translate(-3, -3); g.rotate(-0.62); g.fillRect(-8, -13, 16, 24); g.fillStyle = hot; g.fillRect(-8, -7, 16, 3); g.fillRect(-8, 3, 16, 3); g.restore();
  } else if (item === 'harpoon') {                        // barbed head and cable
    g.strokeStyle = ink; g.lineWidth = 3.4; g.beginPath(); g.moveTo(-15, 15); g.lineTo(9, -9); g.stroke();
    g.fillStyle = ink; g.beginPath(); g.moveTo(17, -17); g.lineTo(13, 1); g.lineTo(7, -5); g.lineTo(-1, -13); g.closePath(); g.fill();
    g.strokeStyle = hot; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-15, 15); g.bezierCurveTo(-18, 4, -4, 14, -4, 6); g.bezierCurveTo(-4, 0, -14, 3, -12, -6); g.stroke();
  } else if (item === 'ether') {                          // pressure flask
    g.fillStyle = ink; g.fillRect(-4, -17, 8, 5); g.fillRect(-7, -13, 14, 3);
    g.beginPath(); g.moveTo(-5, -10); g.lineTo(5, -10); g.lineTo(5, -5); g.lineTo(13, 11); g.lineTo(9, 16); g.lineTo(-9, 16); g.lineTo(-13, 11); g.lineTo(-5, -5); g.closePath(); g.fill();
    g.fillStyle = hot; g.beginPath(); g.moveTo(-6, 2); g.lineTo(6, 2); g.lineTo(9.6, 10); g.lineTo(7.4, 13); g.lineTo(-7.4, 13); g.lineTo(-9.6, 10); g.closePath(); g.fill();
  }
  g.restore();
}

/** Slotted bolt head with its own shadow. */
export function bolt(g, x, y, r, turn = 0.6) {
  g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.arc(x + r * 0.18, y + r * 0.35, r * 1.14, 0, 7); g.fill();
  const m = g.createRadialGradient(x - r * 0.4, y - r * 0.5, r * 0.1, x, y, r * 1.05);
  m.addColorStop(0, '#B9AE9C'); m.addColorStop(0.55, '#75695A'); m.addColorStop(1, '#3B322A');
  g.fillStyle = m; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.strokeStyle = 'rgba(16,11,8,.85)'; g.lineWidth = Math.max(1, r * 0.3); g.beginPath();
  g.moveTo(x - Math.cos(turn) * r * 0.72, y - Math.sin(turn) * r * 0.72); g.lineTo(x + Math.cos(turn) * r * 0.72, y + Math.sin(turn) * r * 0.72); g.stroke();
}

/** Diagonal hazard stripes inside the current clip. */
export function hazard(g, x, y, w, h, pitch, a = C.fuel, b = C.ink) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = b; g.fillRect(x, y, w, h); g.fillStyle = a;
  for (let k = -h - pitch; k < w + pitch; k += pitch * 2) { g.beginPath(); g.moveTo(x + k, y + h); g.lineTo(x + k + h, y); g.lineTo(x + k + h + pitch, y); g.lineTo(x + k + pitch, y + h); g.closePath(); g.fill(); }
  g.restore();
}

// Straight-cut outline with a hand-cut wobble. poly: points in pixels.
function cutPath(poly, k, r) {
  const p = new Path2D(), n = poly.length;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % n], len = Math.hypot(bx - ax, by - ay), m = Math.max(1, Math.round(len / (90 * k))), nx = -(by - ay) / (len || 1), ny = (bx - ax) / (len || 1);
    for (let j = 0; j < m; j++) {
      const t = j / m, w = j === 0 ? 0 : (r() - 0.5) * 1.5 * k, x = ax + (bx - ax) * t + nx * w, y = ay + (by - ay) * t + ny * w;
      if (i === 0 && j === 0) p.moveTo(x, y); else p.lineTo(x, y);
    }
  }
  p.closePath();
  return p;
}

/**
 * Paints a worn metal sign. w/h in device pixels, k = device pixels per layout pixel.
 * o: { paint: css colour | null for bare steel, cut: corner cuts [tl,tr,br,bl] or poly [[x,y]...] in layout px, seed, wear 0..1,
 *      bolts: false | true | [[x,y]...] layout px, keyline: colour, art(g, w, h, k): drawn into the paint so it wears with it, chips and scratches: 0..1 (keep low behind small text), shadow: bool, drips }
 */
export function paintPlate(w, h, k, o = {}) {
  const T = textures(), r = rng(o.seed ?? 5), c = makeCanvas(w, h), g = c.getContext('2d'), wear = o.wear ?? 0.5;
  const sh = o.shadow === false ? 0 : 4 * k, W = w - sh, H = h - sh, ct = o.cut ?? [7, 7, 7, 7];
  const poly = o.poly ? o.poly.map(([x, y]) => [x * k, y * k]) : [];
  if (!o.poly) for (const [cx, cy, sx, sy, d, flip] of [[0, 0, 1, 1, ct[0], 0], [W, 0, -1, 1, ct[1], 1], [W, H, -1, -1, ct[2], 0], [0, H, 1, -1, ct[3], 1]]) {
    const a = [cx, cy + sy * d * k], b = [cx + sx * d * k, cy];
    if (d <= 0) poly.push([cx, cy]); else poly.push(...(flip ? [b, a] : [a, b]));
  }
  const path = cutPath(poly, k, r), ox = r() * 300, oy = r() * 300, pat = (g2, t, s = 1) => { const p = g2.createPattern(t, 'repeat'); p.setTransform(new DOMMatrix([k * s, 0, 0, k * s, ox * k, oy * k])); return p; };

  if (sh) { g.save(); g.translate(sh * 0.5, sh); g.fillStyle = 'rgba(8,5,3,.5)'; g.fill(path); g.restore(); }
  g.save(); g.clip(path);
  g.fillStyle = pat(g, T.metal); g.fillRect(0, 0, w, h);
  if (!o.paint) { g.fillStyle = 'rgba(18,14,11,.42)'; g.fillRect(0, 0, w, h); }

  if (o.paint) {
    const pc = makeCanvas(w, h), p = pc.getContext('2d');
    p.fillStyle = o.paint; p.fill(path);
    p.globalCompositeOperation = 'source-atop';
    const sun = p.createLinearGradient(0, 0, W * 0.5, H); sun.addColorStop(0, 'rgba(255,240,205,.16)'); sun.addColorStop(0.5, 'rgba(255,240,205,.03)'); sun.addColorStop(1, 'rgba(20,10,4,.2)');
    p.fillStyle = sun; p.fillRect(0, 0, w, h);
    p.globalAlpha = 0.24; p.fillStyle = pat(p, T.mottle, 1.6); p.fillRect(0, 0, w, h); p.globalAlpha = 1;
    if (o.keyline) { p.save(); const q = 8 * k; p.translate(q, q); p.scale((W - q * 2) / W, (H - q * 2) / H); p.strokeStyle = o.keyline; p.lineWidth = 2 * k; p.stroke(path); p.restore(); }
    p.globalCompositeOperation = 'source-over';
    if (o.art) { p.save(); p.clip(path); o.art(p, W, H, k); p.restore(); }
    p.globalCompositeOperation = 'destination-out';
    p.globalAlpha = Math.min(1, 0.55 + wear * 0.5) * (o.chips ?? 1); p.fillStyle = pat(p, T.chipsFew, 1.1); p.fillRect(0, 0, w, h);
    p.globalAlpha = 1; p.strokeStyle = pat(p, T.chipsMany, 0.9); p.lineWidth = (3 + 13 * wear) * k; p.stroke(path);
    p.strokeStyle = '#000'; p.lineWidth = 1.6 * k; p.stroke(path);
    p.strokeStyle = 'rgba(0,0,0,.55)';                                       // scratches down to the steel
    for (let i = 0, n = Math.round((W * H) / (k * k * 26000) * (0.6 + wear) * (o.scratches ?? 1)); i < n; i++) { const x = r() * W, y = r() * H, a = r() * 0.7 - 0.35, l = (20 + r() * 80) * k; p.lineWidth = (0.5 + r() * 0.9) * k; p.beginPath(); p.moveTo(x, y); p.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); p.stroke(); }
    const dark = makeCanvas(w, h), d = dark.getContext('2d'); d.drawImage(pc, 0, 0); d.globalCompositeOperation = 'source-in'; d.fillStyle = '#0B0705'; d.fillRect(0, 0, w, h);
    g.globalAlpha = 0.55; g.drawImage(dark, 0.7 * k, 1.3 * k); g.globalAlpha = 1; g.drawImage(pc, 0, 0);
  } else if (o.art) o.art(g, W, H, k);

  const list = o.bolts === false ? [] : Array.isArray(o.bolts) ? o.bolts.map(([x, y]) => [x * k, y * k]) : [[14, 14], [W / k - 14, 14], [W / k - 14, H / k - 14], [14, H / k - 14]].map(([x, y]) => [x * k, y * k]);
  if (o.drips !== false) for (const [x, y] of list) {
    const l = (22 + r() * 60) * k, dw = (3 + r() * 4) * k, gr = g.createLinearGradient(0, y, 0, y + l); gr.addColorStop(0, 'rgba(110,48,16,.6)'); gr.addColorStop(1, 'rgba(110,48,16,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(x - dw, y); g.lineTo(x + dw, y); g.lineTo(x + dw * 0.3, y + l); g.lineTo(x - dw * 0.2, y + l * 0.8); g.closePath(); g.fill();
  }
  g.strokeStyle = 'rgba(255,236,200,.28)'; g.lineWidth = 2 * k; g.save(); g.translate(0.8 * k, 0.8 * k); g.stroke(path); g.restore();
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 2.4 * k; g.save(); g.translate(-0.9 * k, -1.1 * k); g.stroke(path); g.restore();
  g.restore();
  for (const [x, y] of list) bolt(g, x, y, 4.6 * k, r() * 3);
  return c;
}

let warmed = false;
/** Makes the graphics driver compile everything the painter needs (up to 0.7 s, once). Runs while the game boots, so no menu or race start stutters. */
export function warmUp() {
  if (warmed) return; warmed = true;
  const c = paintPlate(96, 96, 1, { paint: C.teal, keyline: C.bone, art(g) { hazard(g, 0, 0, 90, 20, 9); pumpIcon(g, 20, C.ink); g.setLineDash([4, 3]); g.strokeRect(9, 9, 60, 60); } }), g = c.getContext('2d');
  g.drawImage(paintStroke(96, 40, 1), 0, 0); g.globalAlpha = 0.5; g.drawImage(c, 0, 0, 40, 40); g.getImageData(0, 0, 1, 1);
}

/** One stroke of black paint with dry, ragged ends: the backing for any text that floats over the world. */
export function paintStroke(w, h, k, seed = 3, color = 'rgba(20,16,12,.86)') {
  const T = textures(), r = rng(seed), c = makeCanvas(w, h), g = c.getContext('2d'), rows = 9;
  g.fillStyle = color; g.beginPath(); g.moveTo(0, h * 0.14);
  g.lineTo(w * 0.3, h * (0.04 + r() * 0.04)); g.lineTo(w * 0.7, h * (0.02 + r() * 0.05)); g.lineTo(w - h * 0.15, h * 0.1);
  for (let i = 0; i <= rows; i++) g.lineTo(w - r() * h * 0.55, h * (0.1 + 0.8 * i / rows));
  g.lineTo(w * 0.6, h * (0.94 + r() * 0.05)); g.lineTo(w * 0.25, h * (0.93 + r() * 0.06));
  for (let i = rows; i >= 0; i--) g.lineTo(r() * h * 0.42, h * (0.12 + 0.8 * i / rows));
  g.closePath(); g.fill();
  // The brush runs dry towards both ends: bristle gaps, faded in by a gradient so there is no hard step.
  const m = makeCanvas(w, h), q = m.getContext('2d'), p = q.createPattern(T.bristle, 'repeat'), e = Math.min(0.2, h * 1.5 / w), fade = q.createLinearGradient(0, 0, w, 0);
  p.setTransform(new DOMMatrix([k * 2.2, 0, 0, k * 0.55, r() * 99, r() * 99])); q.fillStyle = p; q.fillRect(0, 0, w, h);
  fade.addColorStop(0, '#000'); fade.addColorStop(e, 'rgba(0,0,0,0)'); fade.addColorStop(1 - e, 'rgba(0,0,0,0)'); fade.addColorStop(1, '#000');
  q.globalCompositeOperation = 'destination-in'; q.fillStyle = fade; q.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-out'; g.drawImage(m, 0, 0);
  return c;
}

/** Puts a painted plate behind a DOM element and repaints it when the element changes size. Returns { set(opts), remove() }. */
export function mountPlate(el, opts) {
  let o = opts, key = '', raf = 0;
  const holder = document.createElement('div'); holder.className = 'plate'; holder.setAttribute('aria-hidden', 'true'); el.prepend(holder);
  const paint = () => {
    raf = 0;
    const w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1), u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 1;
    const nk = `${w}x${h}@${dpr}|${u.toFixed(3)}|${o.key ?? o.paint}`; if (nk === key) return; key = nk;
    const at = (v) => (typeof v === 'function' ? v(w / u, h / u) : v);           // shapes may depend on the size, in layout px
    const c = paintPlate((w + 4 * u) * dpr, (h + 4 * u) * dpr, dpr * u, { ...o, poly: at(o.poly), bolts: at(o.bolts) });
    c.style.width = `${w + 4 * u}px`; c.style.height = `${h + 4 * u}px`; holder.replaceChildren(c);
  };
  const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(paint); }); ro.observe(el);
  return { set(next) { o = { ...o, ...next }; if (!raf) raf = requestAnimationFrame(paint); }, remove() { ro.disconnect(); cancelAnimationFrame(raf); holder.remove(); } };
}

/** 1 -> "1st". */
export const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
/** 67.42 -> "1:07.42". */
export function clock(t) {
  if (t == null || !Number.isFinite(t)) return '-:--.--';
  const cs = Math.round(Math.max(0, t) * 100), m = Math.floor(cs / 6000), s = Math.floor(cs / 100) % 60, c = cs % 100;
  return `${m}:${s < 10 ? '0' : ''}${s}.${c < 10 ? '0' : ''}${c}`;
}
