// Draws the BONE DRY lettering and writes it as two web fonts, so phones and laptop show the same letters offline.
//   public/pad/bonedry-stencil.woff2   heavy, with stencil bridges   (font-family 'Bone Stencil')
//   public/pad/bonedry-plate.woff2     lighter, closed letters        (font-family 'Bone Plate')
// Original drawings: octagonal strokes cut from sheet metal. Capitals, digits, signs and the four player shapes. Run: node tools/make-font.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT } from './static.mjs';

const H = 700;

// ---- polygon helpers (y up, contours are arrays of [x, y]) ----
const area = (p) => p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return a + x * v - u * y; }, 0) / 2;
const outer = (p) => (area(p) > 0 ? [...p].reverse() : p);           // TrueType fills clockwise contours
const inner = (p) => (area(p) < 0 ? [...p].reverse() : p);
function offset(pts, d, closed) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[i], c = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const dir = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return l ? [(q[0] - p[0]) / l, (q[1] - p[1]) / l] : null; };
    const e = dir(a, b) ?? dir(b, c), f = dir(b, c) ?? e, nx = -(e[1] + f[1]), ny = e[0] + f[0], k = d / (1 + e[0] * f[0] + e[1] * f[1]);
    out.push([b[0] + nx * k, b[1] + ny * k]);
  }
  return out;
}
const stroke = (pts, s) => [outer([...offset(pts, s / 2, false), ...offset(pts, -s / 2, false).reverse()])];
const ring = (pts, s) => { const a = offset(pts, s / 2, true), b = offset(pts, -s / 2, true), big = Math.abs(area(a)) > Math.abs(area(b)); return [outer(big ? a : b), inner(big ? b : a)]; };
function clip(p, axis, at, keepLess) {
  const out = [], ok = (q) => (keepLess ? q[axis] <= at : q[axis] >= at);
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], A = ok(a), B = ok(b);
    if (A) out.push(a);
    if (A !== B) { const t = (at - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
  }
  return out;
}
const keep = (cs, axis, at, less) => cs.map((c) => clip(c, axis, at, less)).filter((c) => c.length > 2 && Math.abs(area(c)) > 1);
const cut = (cs, [x0, y0, x1, y1]) => { const band = keep(keep(cs, 0, x0, false), 0, x1, true); return [...keep(cs, 0, x0, true), ...keep(cs, 0, x1, false), ...keep(band, 1, y0, true), ...keep(band, 1, y1, false)]; };

// ---- letters. S = stroke, W = width, C = corner, G = stencil bridge ----
function alphabet({ S, W, C, G, stencil }) {
  const l = S / 2, r = W - S / 2, b = S / 2, t = H - S / 2, m = H / 2, x = W / 2, D = S * 1.12, far = 2000;
  const oct = (x0, y0, x1, y1, c = C) => [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
  const O = (...a) => ring(oct(...a), S), P = (...p) => stroke(p, S), bar = (x0, x1, y) => P([x0, y], [x1, y]), stem = (px, y0 = 0, y1 = H) => P([px, y0], [px, y1]);
  const slant = (xb, xt, y0 = 0, y1 = H, w = D) => [outer([[xb, y0], [xb + w, y0], [xt + w, y1], [xt, y1]])];
  const v = (cx, y0 = -far, y1 = far) => [cx - G / 2, y0, cx + G / 2, y1], h = (cy, x0 = -far, x1 = far) => [x0, cy - G / 2, x1, cy + G / 2], beside = v(S + G / 2);
  const box = (x0, y0, x1, y1) => [outer([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])], poly = (...p) => [outer(p)];
  const dot = (cx, cy, rad, n = 28) => poly(...Array.from({ length: n }, (_, i) => [cx + rad * Math.cos(i / n * 2 * Math.PI), cy + rad * Math.sin(i / n * 2 * Math.PI)]));
  const p = S * 0.96, wide = W * 1.42, bend = (y0, y1) => P([0, y1], [r - C, y1], [r, y1 - C], [r, y0 + C], [r - C, y0], [0, y0]);      // right-hand bowl
  const g = {
    A: [W, [P([l, 0], [l, t - C], [l + C, t], [r - C, t], [r, t - C], [r, 0]), bar(l, r, m - 60)], [v(x)]],
    B: [W, [stem(l), P([l, t], [r - C - 14, t], [r - 14, t - C], [r - 14, m + 20 + C * .5], [r - 14 - C * .5, m + 20]), P([l, m + 5], [r - C, m + 5], [r, m + 5 - C], [r, b + C], [r - C, b], [l, b])], [beside]],
    C: [W, [P([r, t - C - 70], [r, t - C], [r - C, t], [l + C, t], [l, t - C], [l, b + C], [l + C, b], [r - C, b], [r, b + C], [r, b + C + 70])], [v(x)]],
    D: [W, [stem(l), bend(b, t)], [beside]],
    E: [W * .92, [stem(l), bar(l, W * .92, t), bar(l, W * .84, m), bar(l, W * .92, b)], [beside]],
    F: [W * .9, [stem(l), bar(l, W * .9, t), bar(l, W * .82, m - 10)], [beside]],
    G: [W, [P([r, t - C - 50], [r, t - C], [r - C, t], [l + C, t], [l, t - C], [l, b + C], [l + C, b], [r - C, b], [r, b + C], [r, m + S / 2 - 30]), bar(x + 10, r, m - 30)], [v(x - 4)]],
    H: [W, [stem(l), stem(r), bar(l, r, m)], [beside]],
    I: [S, [stem(l)], []],
    J: [W * .92, [P([l, m - 90], [l, b + C], [l + C, b], [r - C - W * .08, b], [r - W * .08, b + C], [r - W * .08, H])], [v(x - W * .04)]],
    K: [W * 1.02, [stem(l), slant(S * .62, W * 1.02 - D, m - 60, H), slant(W * 1.02 - D, S * .9, 0, m + 60)], [beside]],
    L: [W * .88, [stem(l), bar(l, W * .88, b)], [beside]],
    M: [wide, [stem(l), stem(wide - l), slant(wide / 2 - D / 2, S * .3, 130, H), slant(wide / 2 - D / 2, wide - S * .3 - D, 130, H)], [v(S + G / 2), v(wide - S - G / 2)]],
    N: [W * 1.08, [stem(l), stem(W * 1.08 - l), slant(W * 1.08 - S * .3 - D, S * .3)], [v(S + G / 2), v(W * 1.08 - S - G / 2)]],
    O: [W, [O(l, b, r, t)], [v(x)]],
    P: [W, [stem(l), P([l, t], [r - C, t], [r, t - C], [r, m - 40 + C], [r - C, m - 40], [l, m - 40])], [beside]],
    Q: [W, [O(l, b, r, t), slant(W - D * .62, x - 10, -70, 190)], [v(x - 14)]],
    R: [W, [stem(l), P([l, t], [r - C, t], [r, t - C], [r, m - 20 + C], [r - C, m - 20], [l, m - 20]), slant(W - D * .92, x - 10, 0, m - 20)], [beside]],
    S: [W, [P([r, t - C - 40], [r, t - C], [r - C, t], [l + C, t], [l, t - C], [l, m + C], [l + C, m], [r - C, m], [r, m - C], [r, b + C], [r - C, b], [l + C, b], [l, b + C], [l, b + C + 40])], [v(x, -far, S + 10), v(x, H - S - 10, far)]],
    T: [W, [bar(0, W, t), stem(x)], [h(H - S - G / 2)]],
    U: [W, [P([l, H], [l, b + C], [l + C, b], [r - C, b], [r, b + C], [r, H])], [v(x)]],
    V: [W * 1.06, [slant(W * .53 - D / 2, 0), slant(W * .53 - D / 2, W * 1.06 - D)], [v(W * .53, -far, 260)]],
    W: [wide, [slant(wide * .27 - D / 2, 0), slant(wide * .27 - D / 2, wide / 2 - D / 2), slant(wide * .73 - D / 2, wide / 2 - D / 2), slant(wide * .73 - D / 2, wide - D)], [v(wide / 2, 330, far)]],
    X: [W * 1.05, [slant(0, W * 1.05 - D), slant(W * 1.05 - D, 0)], [h(m)]],
    Y: [W * 1.04, [stem(W * .52, 0, m), slant(W * .52 - D / 2, 0, m - 70, H), slant(W * .52 - D / 2, W * 1.04 - D, m - 70, H)], [h(m - 70)]],
    Z: [W * .96, [bar(0, W * .96, t), bar(0, W * .96, b), slant(0, W * .96 - D, S * .6, H - S * .6)], [h(S + G / 2, W * .34, far), h(H - S - G / 2, -far, W * .62)]],
    0: [W, [O(l, b, r, t)], [v(x)]],
    1: [W * .72, [stem(W * .72 - l), slant(0, W * .72 - S - 30, H - S * 1.75, H, S * .95)], []],
    2: [W, [P([l, t - C - 50], [l, t - C], [l + C, t], [r - C, t], [r, t - C], [r, m + C * .9], [r - C * 1.6, m - 70], [l + 6, b + C + 10], [l + 6, b]), bar(0, W, b)], [v(x + 20, -far, S + 6), v(x, H - S - 6, far)]],
    3: [W, [P([l, t - C - 30], [l, t - C], [l + C, t], [r - C, t], [r, t - C], [r, m + C], [r - C * .7, m]), P([r - C * .7, m], [r, m - C], [r, b + C], [r - C, b], [l + C, b], [l, b + C], [l, b + C + 30]), bar(W * .36, r - C * .6, m)], [v(x, -far, S + 6), v(x, H - S - 6, far)]],
    4: [W * 1.04, [stem(W * .74), bar(0, W * 1.04, S * 1.35), slant(0, W * .74 - D * .72, S * 1.35 - S / 2, H, D)], [v(W * .74 - S / 2 - G / 2, -far, S * 1.95)]],
    5: [W, [bar(l, W * .96, t), P([l, H], [l, m + 40]), P([l, m + 40], [r - C, m + 40], [r, m + 40 - C], [r, b + C], [r - C, b], [l + C, b], [l, b + C], [l, b + C + 30])], [v(x, -far, S + 6), v(S + G / 2, m, far)]],
    6: [W, [O(l, b, r, m + 40), P([l, m], [l, t - C], [l + C, t], [r - C, t], [r, t - C], [r, t - C - 40])], [v(x)]],
    7: [W * .96, [bar(0, W * .96, t), slant(W * .2, W * .96 - D, 0, H - S * .5)], [h(H - S - G / 2, -far, far)]],
    8: [W, [O(l + 8, m, r - 8, t, C * .85), O(l, b, r, m, C * .95)], [v(x)]],
    9: [W, [O(l, m - 40, r, t), P([r, m], [r, b + C], [r - C, b], [l + C, b], [l, b + C], [l, b + C + 40])], [v(x)]],
    '.': [p, [box(0, 0, p, p)], []], ',': [p, [poly([0, 0], [p * .3, -110], [p * .85, -110], [p, 0], [p, p], [0, p])], []],
    ':': [p, [box(0, 70, p, 70 + p), box(0, 400, p, 400 + p)], []], ';': [p, [poly([0, 70], [p * .3, -40], [p * .85, -40], [p, 70], [p, 70 + p], [0, 70 + p]), box(0, 400, p, 400 + p)], []],
    '!': [p, [box(0, 0, p, p), poly([p * .12, p + 50], [p * .88, p + 50], [p, H], [0, H])], []],
    '?': [W * .94, [P([l, t - C - 60], [l, t - C], [l + C, t], [r - C - W * .06, t], [r - W * .06, t - C], [r - W * .06, m + C * .7], [x, m - 60], [x, S + 60]), box(x - p / 2, 0, x + p / 2, p)], [v(x, H - S - 6, far)]],
    "'": [S * .8, [poly([S * .1, H - 240], [S * .7, H - 240], [S * .8, H], [0, H])], []], '"': [S * 1.9, [poly([S * .1, H - 240], [S * .7, H - 240], [S * .8, H], [0, H]), poly([S * 1.2, H - 240], [S * 1.8, H - 240], [S * 1.9, H], [S * 1.1, H])], []],
    '-': [W * .58, [box(0, m - S * .42, W * .58, m + S * .42)], []], '–': [W * .85, [box(0, m - S * .42, W * .85, m + S * .42)], []], '—': [W * 1.4, [box(0, m - S * .42, W * 1.4, m + S * .42)], []], '_': [W, [box(0, -S * .8, W, 0)], []],
    '+': [W * .9, [box(0, m - S * .42, W * .9, m + S * .42), box(W * .45 - S * .42, m - W * .45, W * .45 + S * .42, m + W * .45)], []], '=': [W * .85, [box(0, m + 40, W * .85, m + 40 + S * .75), box(0, m - 40 - S * .75, W * .85, m - 40)], []],
    '/': [W * .82, [slant(0, W * .82 - S * .9, -40, H + 40, S * .9)], []], '\\': [W * .82, [slant(W * .82 - S * .9, 0, -40, H + 40, S * .9)], []],
    '(': [W * .5, [P([W * .5, H + 30], [l, H - 130], [l, 130], [W * .5, -30])], []], ')': [W * .5, [P([0, H + 30], [W * .5 - l, H - 130], [W * .5 - l, 130], [0, -30])], []],
    '%': [W * 1.35, [ring(oct(S * .38, m + S * .5, W * .52, t + S * .12, C * .5), S * .76), ring(oct(W * .83, b - S * .12, W * 1.35 - S * .38, m - S * .5, C * .5), S * .76), slant(W * .34, W * 1.01 - S * .8, 0, H, S * .8)], []],
    '#': [W * 1.1, [slant(W * .16, W * .3, 0, H, S * .72), slant(W * .62, W * .76, 0, H, S * .72), box(0, 170, W * 1.02, 170 + S * .72), box(W * .08, H - 170 - S * .72, W * 1.1, H - 170)], []],
    '&': [W * 1.12, [O(l + 30, m + 10, r - 50, t, C * .7), O(l, b, r - 10, m + 10, C * .9), slant(W * 1.12 - D, W * .42, 0, m)], [v(x - 20)]],
    '*': [W * .7, [box(W * .35 - S * .3, H - W * .7, W * .35 + S * .3, H), box(0, H - W * .35 - S * .3, W * .7, H - W * .35 + S * .3)], []],
    '<': [W * .8, [slant(0, W * .8 - D, m, m + 260), slant(W * .8 - D, 0, m - 260, m)], []], '>': [W * .8, [slant(W * .8 - D, 0, m, m + 260), slant(0, W * .8 - D, m - 260, m)], []],
    '×': [W * .8, [slant(0, W * .8 - D, m - W * .4, m + W * .4), slant(W * .8 - D, 0, m - W * .4, m + W * .4)], []], '·': [p, [box(0, m - p / 2, p, m + p / 2)], []], '°': [W * .52, [ring(oct(S * .3, H - W * .52 + S * .3, W * .52 - S * .3, H - S * .3, C * .4), S * .6)], []],
    '→': [W * 1.5, [box(0, m - S * .42, W * .9, m + S * .42), poly([W * .78, m - 250], [W * 1.5, m], [W * .78, m + 250])], []], '←': [W * 1.5, [box(W * .6, m - S * .42, W * 1.5, m + S * .42), poly([W * .72, m - 250], [0, m], [W * .72, m + 250])], []],
    '↑': [560, [box(280 - S * .42, 0, 280 + S * .42, m), poly([0, m - 40], [280, H], [560, m - 40])], []], '↓': [560, [box(280 - S * .42, m, 280 + S * .42, H), poly([0, m + 40], [280, 0], [560, m + 40])], []],
    '▲': [760, [poly([0, 0], [760, 0], [380, H])], []], '■': [640, [box(0, 20, 640, 660)], []], '●': [700, [dot(350, 350, 350)], []], '◆': [760, [poly([380, -30], [760, 350], [380, 730], [0, 350])], []],
  };
  const out = new Map([[' ', { w: W * .56, c: [] }]]), gap = stencil ? 46 : 62;
  for (const [ch, [w, parts, cuts]] of Object.entries(g)) {
    let c = parts.flat(); if (stencil) for (const k of cuts) c = cut(c, k);
    out.set(ch, { w: w + gap, c: c.map((q) => q.map(([px, py]) => [Math.round(px + gap / 2), Math.round(py)]).filter((a, i, all) => { const z = all[(i + 1) % all.length]; return a[0] !== z[0] || a[1] !== z[1]; })) });
  }
  return out;
}

// ---- TrueType tables, then WOFF2 (brotli, no glyph transform) ----
const u16 = (...n) => { const b = Buffer.alloc(n.length * 2); n.forEach((x, i) => b.writeUInt16BE(x & 0xffff, i * 2)); return b; };
const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const pad4 = (b) => Buffer.concat([b, Buffer.alloc((4 - b.length % 4) % 4)]);
const sum = (b) => { let s = 0; const p = pad4(b); for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0; return s; };

function build(family, glyphs) {
  const list = [{ ch: null, w: 500, c: [[[50, 0], [50, 700], [450, 700], [450, 0]]] }, ...[...glyphs].sort((a, b) => a[0].codePointAt(0) - b[0].codePointAt(0)).map(([ch, g]) => ({ ch, ...g }))];
  const map = new Map(); list.forEach((g, i) => { if (g.ch) { map.set(g.ch.codePointAt(0), i); if (/[A-Z]/.test(g.ch)) map.set(g.ch.toLowerCase().codePointAt(0), i); } });
  map.set(0xa0, map.get(32)); map.set(0x2019, map.get(39)); map.set(0x2212, map.get(45));
  const all = list.flatMap((g) => g.c.flat()), xs = all.map((q) => q[0]), ys = all.map((q) => q[1]), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const bodies = list.map((g) => {
    if (!g.c.length) return Buffer.alloc(0);
    const q = g.c.flat(), gx = q.map((a) => a[0]), gy = q.map((a) => a[1]); let end = -1, px = 0, py = 0;
    const dx = q.map(([a]) => { const d = a - px; px = a; return d; }), dy = q.map(([, a]) => { const d = a - py; py = a; return d; });
    return pad4(Buffer.concat([u16(g.c.length, Math.min(...gx), Math.min(...gy), Math.max(...gx), Math.max(...gy)), u16(...g.c.map((k) => (end += k.length))), u16(0), Buffer.from(q.map((_, i) => (i ? 1 : 0x41))), u16(...dx), u16(...dy)]));
  });
  const loca = [0]; for (const b of bodies) loca.push(loca.at(-1) + b.length);
  const codes = [...map.keys()].sort((a, b) => a - b), segs = [];
  for (const c of codes) { const s = segs.at(-1); if (s && c === s.end + 1 && map.get(c) - c === s.delta) s.end = c; else segs.push({ start: c, end: c, delta: map.get(c) - c }); }
  segs.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const n = segs.length, p2 = 2 ** Math.floor(Math.log2(n)), sub = Buffer.concat([u16(n * 2, p2 * 2, Math.log2(p2), (n - p2) * 2), u16(...segs.map((s) => s.end)), u16(0), u16(...segs.map((s) => s.start)), u16(...segs.map((s) => s.delta)), u16(...segs.map(() => 0))]);
  const cmap = Buffer.concat([u16(0, 1, 3, 1), u32(12), u16(4, sub.length + 6, 0), sub]);
  const names = [[1, family], [2, 'Regular'], [3, `${family} 1.0`], [4, family], [5, 'Version 1.0'], [6, family.replace(/ /g, '')]].map(([id, s]) => [id, Buffer.from(s, 'utf16le').swap16()]); let off = 0;
  const name = Buffer.concat([u16(0, names.length, 6 + names.length * 12), ...names.map(([id, b]) => { const r = u16(3, 1, 0x409, id, b.length, off); off += b.length; return r; }), ...names.map(([, b]) => b)]);
  const maxPts = Math.max(...list.map((g) => g.c.flat().length)), maxCon = Math.max(...list.map((g) => g.c.length)), avg = Math.round(list.reduce((a, g) => a + g.w, 0) / list.length), maxW = Math.max(...list.map((g) => Math.round(g.w)));
  const lsb = (g) => (g.c.length ? Math.min(...g.c.flat().map((q) => q[0])) : 0), UP = 780, DOWN = 130;
  const T = {
    cmap, head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, 1000), u32(0, 3e9, 0, 3e9), u16(...box), u16(0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(UP, -DOWN, 0, maxW, 0, 0, box[2], 1, 0, 0, 0, 0, 0, 0, 0, list.length)]), hmtx: Buffer.concat(list.map((g) => u16(Math.round(g.w), lsb(g)))),
    maxp: Buffer.concat([u32(0x10000), u16(list.length, maxPts, maxCon, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)]), name,
    'OS/2': Buffer.concat([u16(4, avg, 700, 3, 0, 650, 600, 0, 75, 650, 600, 0, 350, 60, 250, 0), Buffer.alloc(10), u32(1, 0, 0, 0), Buffer.from('BONE'), u16(0x40, codes[0], codes.at(-1), UP, -DOWN, 0, UP, DOWN), u32(1, 0), u16(H, H, 0, 32, 1)]),
    post: Buffer.concat([u32(0x30000, 0), u16(-100, 60), u32(0, 0, 0, 0, 0)]), glyf: Buffer.concat(bodies), loca: u32(...loca),
  };
  const known = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca'], order = Object.keys(T), base128 = (x) => { const o = [x & 127]; while ((x >>>= 7)) o.unshift((x & 127) | 128); return Buffer.from(o); };
  const sfntHead = 12 + 16 * order.length, total = sfntHead + order.reduce((a, k) => a + pad4(T[k]).length, 0);
  let at = sfntHead; const dir = order.map((k) => { const e = Buffer.concat([Buffer.from(k), u32(sum(T[k]), at, T[k].length)]); at += pad4(T[k]).length; return e; });
  const e2 = 2 ** Math.floor(Math.log2(order.length)), sfnt = Buffer.concat([u32(0x10000), u16(order.length, e2 * 16, Math.log2(e2), (order.length - e2) * 16), ...dir, ...order.map((k) => pad4(T[k]))]);
  T.head.writeUInt32BE((0xb1b0afba - sum(sfnt)) >>> 0, 8);
  const entries = Buffer.concat(order.map((k) => Buffer.concat([Buffer.from([known.indexOf(k) | (k === 'glyf' || k === 'loca' ? 0xc0 : 0)]), base128(T[k].length)])));
  const data = zlib.brotliCompressSync(Buffer.concat(order.map((k) => T[k])), { params: { [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_FONT, [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
  const length = 48 + entries.length + data.length, padded = Math.ceil(length / 4) * 4;
  return Buffer.concat([Buffer.from('wOF2'), u32(0x10000, padded), u16(order.length, 0), u32(total, data.length), u16(1, 0), u32(0, 0, 0, 0, 0), entries, data, Buffer.alloc(padded - length)]);
}

fs.mkdirSync(path.join(ROOT, 'public/pad'), { recursive: true });
for (const [file, family, o] of [['bonedry-stencil', 'Bone Stencil', { S: 138, W: 420, C: 78, G: 34, stencil: true }], ['bonedry-plate', 'Bone Plate', { S: 92, W: 372, C: 62, G: 0, stencil: false }]]) {
  const font = build(family, alphabet(o)), out = path.join(ROOT, `public/pad/${file}.woff2`);
  fs.writeFileSync(out, font); console.log(`${path.relative(ROOT, out)}  ${font.length} bytes`);
}
