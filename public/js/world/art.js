// Everything hand-painted in the world, drawn once on two canvases: sign faces (opaque) and road paint (with alpha).
// One texture each, so all signs of the map share one material and all road markings are one draw call.
import * as THREE from 'three';
import { GAME_TITLE } from '../config.js';
import { createRng } from '../sim/rng.js';

export const INK = '#1b1512', BONE = '#eadfc4', AMBER = '#ffae1c', TEAL = '#1f5a5c', RED = '#b8301a', RUST = '#7a3a1a';
const STENCIL = '"Stick No Bills", "Arial Narrow", Impact, sans-serif', BRUSH = '"Gemunu Libre", "Arial Narrow", Impact, sans-serif';

/** The two paint faces, loaded from public/fonts even on pages without the game's style sheet. */
export async function loadPaintFonts() {
  await Promise.all([['Stick No Bills', '800', 'stick-no-bills-latin-800-normal'], ['Gemunu Libre', '800', 'gemunu-libre-latin-800-normal']].map(async ([family, weight, file]) => {
    if (![...document.fonts].some((f) => f.family.replace(/["']/g, '') === family && f.weight === weight)) { const f = new FontFace(family, `url(${new URL(`../../fonts/${file}.woff2`, import.meta.url)})`, { weight }); document.fonts.add(f); await f.load(); }
    else await document.fonts.load(`${weight} 40px "${family}"`);
  })).catch(() => {});                                   // the fallback faces still give readable signs
}

/** Sign regions in a 2048 x 2048 atlas: [x, y, w, h] in pixels from the top left. */
export const SIGN = {
  st0: [0, 0, 1024, 256], st1: [0, 256, 1024, 256], st2: [0, 512, 1024, 256], st3: [0, 768, 1024, 256],
  scrapyard: [1024, 0, 512, 256], canyon: [1536, 0, 512, 256], refinery: [1024, 256, 512, 256], salt: [1536, 256, 512, 256],
  dunes: [1024, 512, 512, 256], swamp: [1536, 512, 512, 256], lagoon: [1024, 768, 512, 256], overlook: [1536, 768, 512, 256],
  title: [0, 1024, 1536, 256], start: [1536, 1024, 512, 256],
  d200: [0, 1280, 384, 512], d100: [384, 1280, 384, 512], fuel: [768, 1280, 512, 192], price: [768, 1472, 256, 320],
  chevron: [1280, 1280, 256, 256], hazard: [1536, 1280, 512, 128], plain: [1536, 1408, 256, 128], crate: [1024, 1472, 256, 256],
  n1: [1280, 1536, 128, 128], n2: [1408, 1536, 128, 128], n3: [1536, 1536, 128, 128], n4: [1664, 1536, 128, 128],
  drop: [1792, 1408, 256, 320], kerbA: [1280, 1664, 256, 64], kerbB: [1536, 1664, 256, 64], finish: [0, 1792, 1536, 256],
};
/** Road paint in a 1024 x 1024 atlas. */
export const PAINT = {
  fuel: [0, 0, 512, 320], arrow: [512, 0, 192, 384], bend: [704, 0, 256, 384], chequer: [0, 320, 512, 128],
  dash: [960, 0, 64, 512], bay: [0, 448, 384, 320], skid: [960, 512, 64, 512], oil: [384, 448, 256, 256], stripes: [512, 384, 192, 64],
  drop: [640, 448, 192, 256], slot: [0, 768, 256, 256], line: [832, 384, 64, 320],
  d1: [256, 768, 88, 128], d2: [344, 768, 88, 128], d3: [432, 768, 88, 128], d4: [520, 768, 88, 128], d5: [256, 896, 88, 128], d6: [344, 896, 88, 128], d7: [432, 896, 88, 128], d8: [520, 896, 88, 128],
  tar: [640, 704, 192, 320], pool: [832, 704, 128, 128],
};

export function uvOf(rect, size) { const [x, y, w, h] = rect, e = 1.5; return [(x + e) / size, 1 - (y + h - e) / size, (x + w - e) / size, 1 - (y + e) / size]; }   // u0, v0 (bottom), u1, v1 (top)

/** Fuel drop outline around (0,0), one unit tall, as a path on a 2D context or as points. */
export function dropPoints(n = 40) {
  const out = [];
  for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, y = -Math.cos(t), k = Math.sin(t / 2); out.push([0.36 * Math.sin(t) * Math.pow(k, 1.15) * 1.06, -y * 0.5]); }   // starts at the tip (top), runs clockwise
  return out;
}
function drop(g, x, y, h) { g.beginPath(); dropPoints(60).forEach(([a, b], i) => (i ? g.lineTo : g.moveTo).call(g, x + a * h, y - b * h)); g.closePath(); }

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Tiling wear: rust blooms, chips and scratches with alpha, laid over every sign; `hard` keeps only what is eaten away (for road paint).
function wearTile(size, seed, hard) {
  const c = canvas(size, size), g = c.getContext('2d'), im = g.createImageData(size, size), r = createRng(seed), f = [8, 16, 32, 64, 128], grids = f.map((n) => Float32Array.from({ length: n * n }, () => r()));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let s = 0, a = 0.5, tot = 0;
    f.forEach((n, o) => { const u = x / size * n, v = y / size * n, i = u | 0, j = v | 0, p = u - i, q = v - j, G = grids[o], e = p * p * (3 - 2 * p), h = q * q * (3 - 2 * q), at = (A, B) => G[(B % n) * n + (A % n)]; s += a * ((at(i, j) * (1 - e) + at(i + 1, j) * e) * (1 - h) + (at(i, j + 1) * (1 - e) + at(i + 1, j + 1) * e) * h); tot += a; a *= 0.62; });
    s /= tot; const k = (y * size + x) * 4, fine = grids[4][((y >> 1) % 128) * 128 + ((x >> 1) % 128)];
    if (hard) { im.data[k + 3] = 255 * Math.min(1, Math.max(0, (s - 0.555 + (fine - 0.5) * 0.12) * 9)); continue; }
    const rust = Math.min(1, Math.max(0, (s - 0.625) * 18)), halo = Math.min(1, Math.max(0, (s - 0.53) * 7)) * 0.26, m = 0.5 + 0.6 * fine;
    im.data[k] = 86 * m; im.data[k + 1] = 38 * m; im.data[k + 2] = 17 * m; im.data[k + 3] = 255 * Math.max(rust * 0.95, halo);
  }
  g.putImageData(im, 0, 0); return c;
}

function makeTexture(c, { anisotropy = 8 } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
}

/** Text squeezed into a box, slightly crooked, one letter at a time, like a tired sign painter. */
function letters(g, text, x, y, w, h, { font = STENCIL, fill = BONE, r, wobble = 0.018, shadow = null } = {}) {
  g.save(); g.font = `800 ${h}px ${font}`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const m = g.measureText(text), asc = m.actualBoundingBoxAscent || h * 0.7, sx = Math.min(1.25, w / m.width), sy = h / asc; let cx = x + (w - m.width * sx) / 2;
  for (const ch of text) {
    const cw = g.measureText(ch).width * sx; g.save(); g.translate(cx + cw / 2, y + h + (r() - 0.5) * h * wobble * 2); g.rotate((r() - 0.5) * wobble * 2); g.scale(sx, sy);
    if (shadow) { g.fillStyle = shadow; g.fillText(ch, -cw / sx / 2 + h * 0.045, h * 0.045); }
    g.fillStyle = fill; g.fillText(ch, -cw / sx / 2, 0); g.restore(); cx += cw;
  }
  g.restore();
}

/** @returns {THREE.CanvasTexture} the sign atlas. Call loadPaintFonts() first. */
export function makeSignAtlas() {
  const c = canvas(2048, 2048), g = c.getContext('2d'), r = createRng('signs'), box = (n, fn) => { const [x, y, w, h] = SIGN[n]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore(); };
  g.fillStyle = '#5a4636'; g.fillRect(0, 0, 2048, 2048);
  // Panels are riveted together from sheets of slightly different paint.
  const sheets = (w, h, colour, n, line = 'rgba(20,14,10,.55)') => {
    g.fillStyle = colour; g.fillRect(0, 0, w, h); let x = 0;
    for (let i = 0; i < n; i++) { const e = i === n - 1 ? w : w * (i + 0.7 + r() * 0.6) / n; g.fillStyle = r() < 0.5 ? `rgba(255,240,210,${r() * 0.13})` : `rgba(20,10,4,${r() * 0.20})`; g.fillRect(x, 0, e - x, h); if (i) { g.fillStyle = line; g.fillRect(x - 2, 0, 4, h); g.fillStyle = 'rgba(255,240,210,.16)'; g.fillRect(x + 2, 0, 2, h); for (let y = 12; y < h; y += 30) { g.fillStyle = 'rgba(15,10,8,.8)'; g.beginPath(); g.arc(x - 9, y, 3.2, 0, 7); g.arc(x + 10, y, 3.2, 0, 7); g.fill(); } } x = e; }
  };
  const planks = (w, h, colour, n) => { for (let i = 0; i < n; i++) { const y = h * i / n; g.fillStyle = colour; g.fillRect(0, y, w, h / n + 1); g.fillStyle = `rgba(20,12,6,${0.05 + r() * 0.22})`; g.fillRect(0, y, w, h / n); for (let k = 0; k < 9; k++) { g.strokeStyle = `rgba(25,14,6,${0.10 + r() * 0.2})`; g.lineWidth = 1 + r() * 1.5; const v = y + r() * h / n; g.beginPath(); g.moveTo(0, v); g.bezierCurveTo(w * 0.3, v + (r() - 0.5) * 8, w * 0.6, v + (r() - 0.5) * 8, w, v + (r() - 0.5) * 6); g.stroke(); } g.fillStyle = 'rgba(8,4,2,.8)'; g.fillRect(0, y - 2, w, 4); } };
  const drips = (w, y, n, colour) => { for (let i = 0; i < n; i++) { const x = r() * w, l = 14 + r() * 60, q = 1.5 + r() * 3; const f = g.createLinearGradient(0, y, 0, y + l); f.addColorStop(0, colour); f.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(x, y, q, l); } };
  const frame = (w, h, colour, t) => { g.strokeStyle = colour; g.lineWidth = t; g.strokeRect(t, t, w - 2 * t, h - 2 * t); };

  // ---- the four stations: same painter, four paint pots
  const pots = [['#9c2c17', BONE], ['#d08a12', INK], ['#2c6a66', '#f2dfb0'], ['#26313c', '#ff9a2a']];
  ['LAST CHANCE', 'FLARE GATE', 'DUNE GATE', 'HIGH OCTANE'].forEach((name, i) => box('st' + i, (w, h) => {
    sheets(w, h, pots[i][0], 6); frame(w, h, pots[i][1], 9);
    letters(g, name, 190, 46, w - 240, h - 92, { r, fill: pots[i][1], shadow: 'rgba(0,0,0,.4)' });
    drop(g, 108, h / 2, h * 0.70); g.fillStyle = pots[i][1]; g.fill(); drop(g, 108, h / 2 + 14, h * 0.36); g.fillStyle = pots[i][0]; g.fill(); drips(w, h - 60, 14, 'rgba(30,14,6,.45)');
  }));
  // ---- zone names, each painted on what the zone is made of
  const zone = (n, text, sub, base, fill, extra) => box(n, (w, h) => { base(w, h); letters(g, text, 34, 44, w - 68, 112, { r, fill, shadow: 'rgba(0,0,0,.35)', wobble: 0.03 }); letters(g, sub, 60, 186, w - 120, 34, { r, fill, font: BRUSH, wobble: 0.01 }); extra?.(w, h); });
  zone('scrapyard', 'BONEYARD', 'EVERYTHING ENDS HERE', (w, h) => { sheets(w, h, '#8d8576', 3); g.fillStyle = 'rgba(150,50,20,.8)'; g.fillRect(0, h - 26, w, 26); }, '#7d1c0c');
  zone('canyon', 'THE SQUEEZE', 'NO ROOM. NO BRAKES.', (w, h) => planks(w, h, '#7d5836', 5), '#f0dcae');
  zone('refinery', 'FLARE TOWN', 'NO SMOKING', (w, h) => { sheets(w, h, '#d9a21b', 4); g.save(); g.beginPath(); g.rect(0, h - 40, w, 40); g.clip(); g.fillStyle = INK; for (let x = -60; x < w + 60; x += 60) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 30, h); g.lineTo(x + 70, h - 40); g.lineTo(x + 40, h - 40); g.fill(); } g.restore(); }, INK);
  zone('salt', 'WHITE NOTHING', 'FLAT OUT', (w, h) => { sheets(w, h, '#3b5a63', 3); g.fillStyle = '#d8d0bf'; g.fillRect(0, h - 44, w, 10); }, '#efe8d8');
  zone('dunes', 'RIB DUNES', 'SOMETHING BIG DIED HERE', (w, h) => planks(w, h, '#c9b083', 4), '#3b1c0d');
  zone('swamp', 'BLACK BOG', 'KEEP TO THE DRY LINE', (w, h) => planks(w, h, '#3f4427', 5), '#cfe06a', (w) => drips(w, 160, 22, 'rgba(180,210,70,.6)'));
  zone('lagoon', 'LAST WATER', 'DO NOT DRINK', (w, h) => { planks(w, h, '#d9d2c0', 6); g.fillStyle = 'rgba(36,96,108,.92)'; g.fillRect(0, 34, w, 134); }, '#f3ead2');
  zone('overlook', 'HIGH WIND', 'HOLD ON TO YOUR HAT', (w, h) => { sheets(w, h, '#d6d1c6', 2); g.fillStyle = '#b8301a'; g.fillRect(0, 0, w, 20); g.fillRect(0, h - 20, w, 20); }, '#20303a');
  // ---- start gantry
  box('title', (w, h) => { sheets(w, h, '#241a14', 7, 'rgba(0,0,0,.8)'); letters(g, GAME_TITLE, 90, 34, w - 180, h - 70, { r, fill: '#e9d9b4', shadow: '#8f2411' }); frame(w, h, '#b8301a', 8); });
  box('start', (w, h) => { sheets(w, h, '#b8301a', 2); letters(g, 'START', 40, 56, w - 80, h - 112, { r, fill: BONE }); });
  box('finish', (w, h) => { sheets(w, h, '#241a14', 7, 'rgba(0,0,0,.8)'); for (let x = 0; x < w; x += 32) for (let k = 0; k < 2; k++) if ((x / 32 + k) & 1) { g.fillStyle = '#d9cba8'; g.fillRect(x, k * 26, 32, 26); g.fillRect(x, h - 52 + k * 26, 32, 26); } letters(g, 'FILL UP OR WALK', 110, 78, w - 220, h - 156, { r, fill: AMBER }); });
  // ---- fuel warning boards
  for (const [n, d] of [['d200', '200'], ['d100', '100']]) box(n, (w, h) => {
    sheets(w, h, '#17110d', 2); frame(w, h, AMBER, 12); drop(g, w * 0.36, 158, 236); g.fillStyle = AMBER; g.fill(); drop(g, w * 0.36, 184, 116); g.fillStyle = '#17110d'; g.fill();
    g.fillStyle = AMBER; g.beginPath(); g.moveTo(w - 40, 96); g.lineTo(w - 40, 142); g.lineTo(w - 74, 142); g.lineTo(w - 74, 180); g.lineTo(w - 132, 119); g.lineTo(w - 74, 58); g.lineTo(w - 74, 96); g.fill();
    letters(g, d, 40, 312, w - 80, 128, { r, fill: BONE });
  });
  box('fuel', (w, h) => { sheets(w, h, '#17110d', 3); letters(g, 'FUEL', 40, 34, w - 80, h - 66, { r, fill: AMBER }); frame(w, h, AMBER, 7); });
  box('price', (w, h) => { sheets(w, h, '#e0d3b3', 1); letters(g, 'NO CREDIT', 18, 24, w - 36, 48, { r, fill: RED }); letters(g, 'NO WATER', 18, 98, w - 36, 48, { r, fill: INK }); letters(g, 'NO TALKING', 18, 172, w - 36, 48, { r, fill: INK }); letters(g, 'ONE BULLET = 20 L', 18, 256, w - 36, 30, { r, fill: INK, font: BRUSH }); });
  box('chevron', (w, h) => { sheets(w, h, '#1b1512', 1); g.fillStyle = '#ffc021'; for (const x of [12, 124]) { g.beginPath(); g.moveTo(x, 18); g.lineTo(x + 58, 18); g.lineTo(x + 118, h / 2); g.lineTo(x + 58, h - 18); g.lineTo(x, h - 18); g.lineTo(x + 60, h / 2); g.fill(); } });
  box('hazard', (w, h) => { sheets(w, h, '#d9a21b', 3); g.fillStyle = INK; for (let x = -140; x < w; x += 104) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 52, h); g.lineTo(x + 180, 0); g.lineTo(x + 128, 0); g.fill(); } });
  box('plain', (w, h) => sheets(w, h, '#6d5b48', 1));
  box('crate', (w, h) => { planks(w, h, '#a5743f', 4); g.strokeStyle = '#ffd23a'; g.lineWidth = 12; g.beginPath(); g.arc(w / 2, h / 2, 74, 0, 7); g.stroke(); letters(g, '?', 70, 72, 116, 116, { r, fill: '#ffd23a', wobble: 0 }); });
  for (let i = 1; i <= 4; i++) box('n' + i, (w, h) => { g.fillStyle = BONE; g.fillRect(0, 0, w, h); letters(g, String(i), 22, 18, w - 44, h - 36, { r, fill: INK, wobble: 0 }); });
  box('drop', (w, h) => { g.fillStyle = '#17110d'; g.fillRect(0, 0, w, h); drop(g, w / 2, h / 2, h * 0.86); g.fillStyle = AMBER; g.fill(); });

  box('kerbA', (w, h) => { g.fillStyle = '#e0d4b6'; g.fillRect(0, 0, w, h); }); box('kerbB', (w, h) => { g.fillStyle = '#b5341c'; g.fillRect(0, 0, w, h); });

  // ---- thirty dry years: rust, scratches, a few bullet holes
  g.save(); g.fillStyle = g.createPattern(wearTile(512, 'sign-wear', false), 'repeat'); for (const [a, x, y, w, h] of [[0.5, 0, 0, 1024, 1024], [0.85, 1024, 0, 1024, 1024], [0.45, 0, 1024, 2048, 256], [0.7, 0, 1280, 2048, 768]]) { g.globalAlpha = a; g.fillRect(x, y, w, h); } g.restore();
  for (let i = 0; i < 260; i++) { const x = r() * 2048, y = r() * 2048, a = r() * 7, l = 10 + r() * 70; g.strokeStyle = r() < 0.5 ? 'rgba(30,16,8,.35)' : 'rgba(255,240,215,.22)'; g.lineWidth = 0.6 + r() * 1.4; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.4); g.stroke(); }
  for (let i = 0; i < 46; i++) { const x = r() * 2048, y = r() * 2048, q = 4 + r() * 4; g.fillStyle = 'rgba(200,190,170,.6)'; g.beginPath(); g.arc(x, y, q * 1.8, 0, 7); g.fill(); g.fillStyle = '#080504'; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); }
  const t = makeTexture(c); t.name = 'signs'; return t;
}

/** @returns {THREE.CanvasTexture} the road paint atlas (alpha = where paint is left). */
export function makePaintAtlas() {
  const c = canvas(1024, 1024), g = c.getContext('2d'), r = createRng('road-paint'), box = (n, fn) => { const [x, y, w, h] = PAINT[n]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.restore(); };
  const white = '#e9dfc8';
  box('fuel', (w, h) => letters(g, 'FUEL', 16, 14, w - 32, h - 30, { r, fill: AMBER, wobble: 0.004 }));
  box('arrow', (w, h) => { g.fillStyle = white; g.beginPath(); g.moveTo(w / 2, 8); g.lineTo(w - 12, 150); g.lineTo(w / 2 + 26, 150); g.lineTo(w / 2 + 26, h - 10); g.lineTo(w / 2 - 26, h - 10); g.lineTo(w / 2 - 26, 150); g.lineTo(12, 150); g.fill(); });
  box('bend', (w, h) => { g.strokeStyle = AMBER; g.lineWidth = 46; g.beginPath(); g.moveTo(w - 50, h - 6); g.bezierCurveTo(w - 50, h * 0.6, 96, h * 0.66, 88, 150); g.stroke(); g.fillStyle = AMBER; g.beginPath(); g.moveTo(88, 8); g.lineTo(168, 156); g.lineTo(6, 156); g.fill(); });
  box('chequer', (w, h) => { const q = 32; for (let y = 0; y < h; y += q) for (let x = 0; x < w; x += q) { g.fillStyle = ((x + y) / q) & 1 ? '#15100d' : white; g.fillRect(x, y, q, q); } });
  box('dash', (w, h) => { g.fillStyle = white; g.fillRect(8, 6, w - 16, h - 12); });
  box('line', (w, h) => { g.fillStyle = white; g.fillRect(10, 0, w - 20, h); });
  box('bay', (w, h) => { g.strokeStyle = AMBER; g.lineWidth = 16; const a = 14, l = 92; for (const [x, y, u, v] of [[a, a, 1, 1], [w - a, a, -1, 1], [a, h - a, 1, -1], [w - a, h - a, -1, -1]]) { g.beginPath(); g.moveTo(x + u * l, y); g.lineTo(x, y); g.lineTo(x, y + v * l); g.stroke(); } });
  box('slot', (w, h) => { g.strokeStyle = white; g.lineWidth = 20; g.beginPath(); g.moveTo(14, h - 20); g.lineTo(14, 14); g.lineTo(w - 14, 14); g.lineTo(w - 14, h - 20); g.stroke(); });
  box('skid', (w, h) => { for (const x of [14, 40]) { const f = g.createLinearGradient(0, 0, 0, h); f.addColorStop(0, 'rgba(12,9,8,0)'); f.addColorStop(0.15, 'rgba(12,9,8,.75)'); f.addColorStop(0.7, 'rgba(12,9,8,.6)'); f.addColorStop(1, 'rgba(12,9,8,0)'); g.fillStyle = f; g.fillRect(x, 0, 11, h); } });
  box('oil', (w, h) => { for (let i = 0; i < 26; i++) { const a = r() * 7, d = r() * r() * 80, q = 14 + r() * 38, x = w / 2 + Math.cos(a) * d, y = h / 2 + Math.sin(a) * d, f = g.createRadialGradient(x, y, 0, x, y, q); f.addColorStop(0, 'rgba(14,10,8,.42)'); f.addColorStop(0.7, 'rgba(14,10,8,.26)'); f.addColorStop(1, 'rgba(14,10,8,0)'); g.fillStyle = f; g.fillRect(0, 0, w, h); } });
  box('tar', (w, h) => { g.strokeStyle = 'rgba(12,10,9,.9)'; g.lineWidth = 7; g.lineJoin = 'round'; for (let k = 0; k < 3; k++) { let x = 30 + k * 60, y = 0; g.beginPath(); g.moveTo(x, y); while (y < h) { y += 14 + r() * 22; x += (r() - 0.5) * 34; g.lineTo(x, y); } g.stroke(); } });
  box('stripes', (w, h) => { g.fillStyle = AMBER; for (let x = -64; x < w; x += 64) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 92, 0); g.lineTo(x + 60, 0); g.fill(); } });
  box('drop', (w, h) => { drop(g, w / 2, h / 2, h * 0.9); g.fillStyle = AMBER; g.fill(); g.globalCompositeOperation = 'destination-out'; drop(g, w / 2, h * 0.6, h * 0.4); g.fill(); });
  box('pool', (w, h) => { const f = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2 - 3); f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.35, 'rgba(255,255,255,.55)'); f.addColorStop(0.7, 'rgba(255,255,255,.14)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(0, 0, w, h); });
  for (let i = 1; i <= 8; i++) box('d' + i, (w, h) => letters(g, String(i), 8, 10, w - 16, h - 20, { r, fill: white, wobble: 0 }));
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = g.createPattern(wearTile(512, 'paint-wear', true), 'repeat'); g.fillRect(0, 0, 960, 704); g.fillRect(0, 704, 640, 320); g.fillRect(640, 704, 192, 320); g.globalCompositeOperation = 'source-over';
  const t = makeTexture(c, { anisotropy: 16 }); t.name = 'road paint'; return t;
}
