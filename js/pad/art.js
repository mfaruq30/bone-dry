// Spray-stencil side views of the six cars, item icons and the player shapes. Drawn as ink for metal.js, so they get
// chipped and lit with the plate they are sprayed on. Car coordinates are metres: x forward from the middle, y up from
// the ground, taken from the part lists in docs/research/cars.md.
import { CARS } from '../sim/cars.js';

const D = '#17110c', B = '#eadfc2', S = '#9a958a', R = '#8a4320', Y = '#c79a35', G = '#2a221a';
const mix = (c, k) => { const n = parseInt(c.slice(1), 16); return '#' + [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => Math.round(Math.min(255, k > 0 ? v + (255 - v) * k : v * (1 + k))).toString(16).padStart(2, '0')).join(''); };

// Every car is a list of strokes: p = polygon, l = line, c = circle, w = wheel, s = spike. `A` is the car's own paint.
const ART = {
  kingsnake: (A, k) => {
    k.l([[-2.02, 1.0], [-2.08, 1.3]], 0.09, S); k.p([[-2.42, 1.42], [-1.80, 1.35], [-1.80, 1.27], [-2.36, 1.30]], A); k.c(-1.70, 1.14, 0.23, S); k.c(-1.70, 1.14, 0.09, G);
    k.p([[-1.50, 0.97], [-1.02, 1.41], [-0.05, 1.41], [0.56, 0.97]], G); k.p([[-1.62, 0.98], [-1.10, 1.44], [-0.80, 1.44], [-1.06, 0.98]], A); k.p([[-1.08, 1.39], [-0.98, 1.48], [-0.06, 1.48], [0.10, 1.38]], A); k.p([[-0.30, 1.02], [-0.10, 1.35], [0.02, 1.35], [0.40, 1.02]], mix(A, 0.55));
    for (let i = 0; i < 4; i++) k.p([[0.92 + i * 0.14, 1.0], [0.92 + i * 0.14, 1.27], [1.02 + i * 0.14, 1.27], [1.02 + i * 0.14, 1.0]], S); k.p([[0.94, 1.31], [0.94, 1.44], [1.56, 1.54], [1.50, 1.31]], S);
    k.p([[-2.18, 0.46], [-2.16, 0.94], [-1.40, 1.01], [0.45, 0.98], [2.02, 0.91], [2.18, 0.76], [2.18, 0.46]], A); k.p([[-2.15, 0.80], [-2.15, 0.87], [-0.55, 0.90], [-0.55, 0.83]], B); k.p([[-0.40, 0.83], [-0.40, 0.90], [2.05, 0.85], [2.13, 0.78]], B); k.l([[-0.52, 0.50], [-0.46, 0.96]], 0.035, D); k.l([[0.62, 0.50], [0.58, 0.95]], 0.035, D);
    k.l([[0.80, 0.36], [-0.86, 0.36]], 0.13, S); for (let i = 0; i < 4; i++) k.l([[1.02 - i * 0.16, 0.74], [0.80 - i * 0.12, 0.40]], 0.055, S);
    k.l([[2.20, 0.50], [2.40, 0.46], [2.36, 0.82], [2.18, 0.78]], 0.07, S); k.c(2.16, 0.70, 0.085, B); k.p([[-2.22, 0.76], [-2.22, 0.90], [-2.14, 0.90], [-2.14, 0.76]], '#d0341a'); k.w(1.36, 0.36, 0.40, 0.22); k.w(-1.40, 0.42, 0.46, 0.24);
  },
  thornback: (A, k) => {
    for (let i = 0; i < 13; i++) { const a = (62 + i * 9.6) * Math.PI / 180, r = i % 2 ? 1.42 : 1.60; k.s(-0.55 + Math.cos(a) * 0.72, 0.60 + Math.sin(a) * 0.72, -0.55 + Math.cos(a) * r, 0.60 + Math.sin(a) * r, 0.12, i % 2 ? S : B); }
    k.p([[-1.30, 0.42], [-1.30, 0.62], [1.40, 0.62], [1.40, 0.42]], S); k.dome(-0.55, 0.58, 0.82, A); for (const a of [38, 74, 110, 146]) { const t = a * Math.PI / 180; k.l([[-0.55 + Math.cos(t) * 0.34, 0.60 + Math.sin(t) * 0.34], [-0.55 + Math.cos(t) * 0.80, 0.60 + Math.sin(t) * 0.80]], 0.035, D); }
    k.man(0.36, 0.46, Y); k.p([[0.60, 0.60], [0.68, 0.96], [1.24, 0.98], [1.60, 0.64]], A); k.l([[0.80, 0.92], [0.62, 1.22]], 0.06, S);
    k.p([[-1.92, 0.50], [-1.86, 0.84], [-1.26, 0.86], [-1.26, 0.50]], S); for (let i = 0; i < 4; i++) k.l([[-1.80 + i * 0.13, 0.56], [-1.80 + i * 0.13, 0.80]], 0.035, D); k.l([[-1.78, 0.62], [-2.02, 0.62], [-2.16, 1.16]], 0.11, S); k.l([[-1.70, 0.50], [-2.10, 0.50], [-2.32, 0.98]], 0.10, S);
    k.p([[0.80, 0.94], [0.92, 1.06], [1.44, 1.06], [1.58, 0.92]], R); k.p([[-1.56, 1.06], [-1.44, 1.20], [-0.66, 1.20], [-0.54, 1.08]], R); k.c(1.36, 1.20, 0.15, B); k.c(1.36, 1.20, 0.07, Y); k.l([[1.44, 0.58], [1.78, 0.42]], 0.07, S); k.s(1.70, 0.42, 2.14, 0.42, 0.12, B); k.w(1.18, 0.42, 0.46, 0.21); k.w(-1.05, 0.52, 0.56, 0.25);
  },
  motherlode: (A, k) => {
    k.p([[-3.06, 0.54], [-3.06, 0.80], [2.65, 0.80], [2.65, 0.54]], S); k.p([[-3.04, 1.30], [-3.04, 2.14], [-2.82, 2.48], [-2.60, 2.60], [-0.42, 2.60], [-0.18, 2.48], [0.04, 2.14], [0.04, 1.30], [-0.18, 0.96], [-0.42, 0.84], [-2.60, 0.84], [-2.82, 0.96]], S);
    k.p([[-2.95, 1.86], [-2.95, 2.12], [-2.76, 2.40], [-2.56, 2.50], [-0.44, 2.50], [-0.24, 2.40], [-0.06, 2.12], [-0.06, 1.86]], mix(S, 0.30)); for (const z of [-2.55, -1.52, -0.50]) k.l([[z, 0.88], [z, 2.58]], 0.11, R); k.p([[-2.36, 1.42], [-2.36, 1.98], [-0.70, 1.98], [-0.70, 1.42]], A); k.p([[-2.26, 1.50], [-2.26, 1.90], [-2.02, 1.90], [-1.78, 1.50]], D); k.p([[-1.72, 1.50], [-1.96, 1.90], [-1.62, 1.90], [-1.38, 1.50]], D); k.p([[-1.32, 1.50], [-1.56, 1.90], [-1.22, 1.90], [-0.98, 1.50]], D); k.p([[-0.92, 1.50], [-1.16, 1.90], [-0.80, 1.90], [-0.80, 1.50]], D);
    k.l([[-2.72, 2.70], [-0.34, 2.70]], 0.08, S); for (const z of [-2.6, -2.0, -1.0, -0.44]) k.l([[z, 2.60], [z, 2.94]], 0.05, S); k.l([[-2.62, 2.94], [-0.42, 2.94]], 0.05, S); k.p([[-1.76, 2.62], [-1.76, 2.82], [-1.28, 2.82], [-1.28, 2.62]], Y);
    k.l([[0.03, 0.95], [0.03, 3.10]], 0.18, S); k.l([[0.03, 1.40], [0.03, 2.28]], 0.26, G); k.p([[0.18, 0.86], [0.18, 1.88], [1.32, 1.88], [1.32, 0.86]], A); k.p([[0.18, 1.86], [0.26, 2.42], [1.12, 2.42], [1.32, 1.86]], G); k.p([[0.48, 1.94], [0.52, 2.34], [1.00, 2.34], [1.16, 1.94]], mix(A, 0.55)); k.p([[0.14, 2.38], [0.14, 2.52], [1.26, 2.50], [1.22, 2.38]], A); k.l([[0.26, 0.96], [0.26, 1.80], [1.02, 1.80], [1.02, 0.96]], 0.035, D);
    k.p([[1.34, 0.86], [1.34, 1.60], [2.62, 1.56], [2.66, 0.86]], A); for (let i = 0; i < 5; i++) k.l([[1.56 + i * 0.16, 1.18], [1.56 + i * 0.16, 1.44]], 0.05, D); k.p([[2.64, 0.82], [2.64, 1.52], [2.76, 1.52], [2.76, 0.82]], B); k.p([[-0.84, 0.54], [-0.84, 1.18], [0.16, 1.18], [0.16, 0.54]], Y); k.l([[-0.50, 0.56], [-0.50, 1.16]], 0.05, D); k.l([[-0.16, 0.56], [-0.16, 1.16]], 0.05, D);
    k.p([[2.78, 0.34], [2.86, 1.02], [3.02, 1.02], [3.26, 0.34]], R); k.s(3.04, 0.66, 3.56, 0.62, 0.13, B); k.s(3.12, 0.42, 3.60, 0.36, 0.11, B); k.p([[1.34, 1.10], [1.52, 1.30], [2.46, 1.30], [2.70, 1.06]], mix(A, -0.25)); k.w(2.02, 0.52, 0.55, 0.28); k.w(-1.35, 0.56, 0.59, 0.28); k.w(-2.48, 0.56, 0.59, 0.28);
  },
  blacklung: (A, k) => {
    k.p([[-1.98, 0.44], [-1.98, 0.60], [2.34, 0.60], [2.34, 0.44]], R); k.c(-1.98, 0.92, 0.27, '#b4431f'); k.c(-1.98, 0.92, 0.10, D); k.l([[-1.66, 1.10], [-1.62, 1.66]], 0.075, S); k.man(-1.16, 0.70, S);
    k.p([[-1.80, 0.58], [-1.80, 1.48], [-1.62, 1.48], [-1.52, 1.18], [-0.34, 1.18], [-0.36, 0.58]], mix(A, 0.18)); k.p([[-1.44, 0.72], [-1.40, 1.02], [-0.60, 1.02], [-0.60, 0.72]], D); k.p([[-1.34, 0.78], [-1.31, 0.96], [-0.70, 0.96], [-0.70, 0.78]], '#b4431f'); k.l([[-0.42, 1.16], [-0.52, 1.40]], 0.06, S);
    k.p([[0.46, 0.60], [0.50, 1.10], [1.48, 1.10], [1.52, 0.60]], S); for (let i = 0; i < 4; i++) { const z = 0.62 + i * 0.235; k.l([[z, 0.92], [z + 0.02, 1.16], [z - 0.15, 2.42 + (i % 2) * 0.06]], 0.13, mix(S, 0.35)); k.l([[z - 0.145, 2.30], [z - 0.155, 2.46 + (i % 2) * 0.06]], 0.15, S); } k.p([[0.64, 1.20], [0.64, 1.50], [1.34, 1.50], [1.34, 1.20]], S); k.p([[0.66, 1.54], [0.66, 1.72], [1.44, 1.84], [1.36, 1.54]], B); k.l([[0.56, 0.86], [1.44, 0.86]], 0.05, D);
    k.p([[1.90, 0.52], [1.88, 1.36], [2.12, 1.36], [2.14, 0.52]], Y); for (let i = 0; i < 5; i++) k.l([[1.92, 0.66 + i * 0.14], [2.11, 0.66 + i * 0.14]], 0.035, D); k.p([[1.86, 1.40], [1.84, 1.62], [1.96, 1.72], [2.12, 1.68], [2.22, 1.52], [2.10, 1.40]], B); k.c(2.07, 1.56, 0.05, D); k.s(1.96, 1.66, 1.72, 1.98, 0.09, B); k.c(1.74, 1.02, 0.11, B); k.l([[1.98, 0.42], [1.30, 0.52]], 0.06, S); k.w(1.98, 0.42, 0.45, 0.34, true); k.w(-1.56, 0.60, 0.64, 0.28);
  },
  wishbone: (A, k) => {
    k.l([[-0.12, 1.20], [-0.22, 2.62]], 0.045, S); k.p([[-0.22, 2.62], [-0.20, 2.24], [-1.06, 2.34], [-0.84, 2.46], [-1.10, 2.62]], B); k.p([[-2.24, 1.10], [-2.02, 1.30], [-1.20, 1.34], [-1.06, 1.24], [-1.98, 1.20], [-2.16, 1.04]], A); k.l([[-1.42, 0.60], [-1.50, 1.24]], 0.045, S);
    k.l([[-0.55, 0.62], [-0.82, 0.60], [-1.25, 0.80], [-1.86, 1.02]], 0.12, S); k.man(-0.10, 0.44, B); k.p([[-0.90, 0.56], [-0.86, 1.00], [-0.50, 1.04], [-0.44, 0.60]], S); for (let i = 0; i < 4; i++) k.l([[-0.92, 0.66 + i * 0.09], [-0.42, 0.69 + i * 0.09]], 0.035, D);
    for (const l of [[[1.45, 0.42], [0.30, 0.42], [-0.62, 0.50], [-1.62, 0.62]], [[0.30, 0.42], [-0.10, 1.22], [-0.62, 0.50]], [[1.45, 0.42], [0.42, 0.86], [-0.10, 1.22], [-1.42, 0.56]]]) k.l(l, 0.085, B);
    k.p([[-0.36, 0.34], [-0.36, 0.46], [1.46, 0.46], [1.52, 0.34]], A); k.p([[0.62, 0.50], [0.86, 0.80], [1.34, 0.76], [1.78, 0.48]], A); k.p([[-0.48, 0.55], [-0.52, 0.66], [-0.48, 0.78], [0.12, 0.78], [0.16, 0.66], [0.12, 0.55]], A); k.l([[-0.18, 0.55], [-0.18, 0.78]], 0.05, D); k.c(1.46, 0.82, 0.10, B); k.l([[0.45, 0.88], [1.02, 0.46]], 0.09, Y); k.w(1.05, 0.36, 0.39, 0.23); k.w(-1.62, 0.62, 0.66, 0.27);
  },
  oxcart: (A, k) => {
    k.l([[1.72, 0.78], [1.52, 1.36]], 0.11, Y); k.l([[-1.52, 0.78], [-1.34, 1.36]], 0.11, Y); k.p([[-2.02, 1.10], [-2.02, 1.32], [2.02, 1.32], [2.02, 1.10]], S); k.p([[-1.00, 1.40], [-1.00, 2.26], [-0.34, 2.26], [-0.34, 1.40]], '#a83a18'); k.l([[-1.00, 1.98], [-0.34, 1.98]], 0.045, D); k.p([[-1.60, 1.40], [-1.60, 2.36], [-1.04, 2.36], [-1.04, 1.40]], '#2f6b72'); k.l([[-1.60, 2.06], [-1.04, 2.06]], 0.045, D); k.p([[-2.06, 1.44], [-2.10, 1.98], [-1.94, 2.12], [-1.70, 2.08], [-1.64, 1.44]], '#a08c5e');
    k.p([[-2.12, 1.30], [-2.12, 1.92], [-1.62, 1.92], [-1.62, 1.30]], A); k.p([[-1.56, 1.30], [-1.56, 1.82], [-1.00, 1.86], [-1.00, 1.30]], R); k.p([[-0.94, 1.30], [-0.94, 1.94], [-0.34, 1.90], [-0.34, 1.30]], A); k.p([[-0.28, 1.34], [-0.10, 2.42], [0.66, 2.42], [0.96, 1.34]], A); k.p([[0.02, 2.02], [0.05, 2.20], [0.62, 2.20], [0.68, 2.02]], B); k.l([[-0.10, 1.44], [0.04, 1.92], [0.72, 1.92], [0.82, 1.44]], 0.035, D); k.l([[-0.02, 2.44], [0.56, 2.44]], 0.06, S); k.c(0.42, 2.56, 0.12, B); k.c(0.14, 2.56, 0.12, B);
    k.p([[0.98, 1.34], [0.92, 1.96], [1.82, 1.92], [2.06, 1.62], [2.06, 1.34]], A); for (let i = 0; i < 4; i++) k.l([[1.52 + i * 0.12, 1.48], [1.50 + i * 0.12, 1.76]], 0.045, D); k.l([[1.10, 1.56], [0.96, 1.66], [0.88, 2.04], [0.72, 2.72]], 0.14, S); k.p([[2.04, 0.92], [2.06, 1.48], [2.22, 1.44], [2.34, 0.96]], R); k.s(2.22, 1.20, 2.66, 1.20, 0.13, B); k.w(1.72, 0.78, 0.82, 0.36); k.w(-1.52, 0.78, 0.82, 0.36);
  },
};
const SPAN = { kingsnake: [-2.5, 2.5, 2.05], thornback: [-2.5, 2.2, 2.25], motherlode: [-3.15, 3.65, 3.15], blacklung: [-2.3, 2.45, 2.55], wishbone: [-2.35, 1.85, 2.68], oxcart: [-2.35, 2.7, 2.8] };

/** Sprays a car into the box (x, y, w, h), standing on its bottom edge. `ghost` gives a plain one-colour stencil. */
export function drawCar(g, id, x, y, w, h, { ghost = null, same = true } = {}) {
  const [a, b, top] = SPAN[id], s = same ? Math.min(w / 6.4, h / 3.0) * (id === 'motherlode' ? 0.94 : 1.12) : Math.min(w / (b - a), h / top), cx = (a + b) / 2;
  const X = (m) => x + w / 2 + (m - cx) * s, Yy = (m) => y + h - 0.04 * h - m * s;
  for (const pass of ghost ? [1] : [0, 1]) {
    // pass 0 sprays the whole outline fat and dark, pass 1 lays the coloured panels inside it
    const grow = ghost ? 0 : pass ? 0 : 0.15 * s, tint = (c) => ghost ?? (pass ? c : D);
    g.lineJoin = 'round'; g.lineCap = 'butt';
    const path = (pts) => { g.beginPath(); pts.forEach(([u, v], i) => g[i ? 'lineTo' : 'moveTo'](X(u), Yy(v))); };
    const fill = (c, close = true) => { if (close) g.closePath(); g.fillStyle = g.strokeStyle = tint(c); g.fill(); if (grow) { g.lineWidth = grow; g.stroke(); } else if (!ghost && close) { g.lineWidth = 0.035 * s; g.strokeStyle = D; g.stroke(); } };
    const k = {
      p: (pts, c) => { path(pts); fill(c); }, l: (pts, t, c) => { if (ghost && c === D) return; path(pts); g.strokeStyle = tint(c); g.lineWidth = t * s + grow; g.stroke(); },
      c: (u, v, r, c) => { g.beginPath(); g.arc(X(u), Yy(v), r * s, 0, 7); fill(c); }, s: (u, v, u1, v1, t, c) => { const l = Math.hypot(u1 - u, v1 - v), nx = -(v1 - v) / l * t / 2, ny = (u1 - u) / l * t / 2; path([[u + nx, v + ny], [u1, v1], [u - nx, v - ny]]); fill(c); },
      dome: (u, v, r, c) => { g.beginPath(); g.arc(X(u), Yy(v), r * s, Math.PI, 0); fill(c); },
      man: (u, v, helm) => { path([[u - 0.17, v], [u - 0.24, v + 0.50], [u + 0.14, v + 0.52], [u + 0.18, v]]); fill('#5b3a22'); k.l([[u + 0.02, v + 0.42], [u + 0.26, v + 0.24], [u + 0.46, v + 0.34]], 0.10, '#5b3a22'); k.c(u + 0.02, v + 0.70, 0.17, helm); k.p([[u + 0.05, v + 0.66], [u + 0.05, v + 0.76], [u + 0.21, v + 0.75], [u + 0.20, v + 0.66]], D); },
      w: (u, v, r, rim, thin) => {
        g.beginPath(); g.arc(X(u), Yy(v), r * s, 0, 7); g.fillStyle = ghost ?? D; g.fill(); if (grow) { g.lineWidth = grow * 0.5; g.strokeStyle = D; g.stroke(); }
        if (!pass) return; const n = Math.round(r * 30); g.fillStyle = ghost ?? D; for (let i = 0; i < n; i++) { const t = i / n * 6.2832; g.save(); g.translate(X(u) + Math.cos(t) * r * s, Yy(v) + Math.sin(t) * r * s); g.rotate(t); g.fillRect(-0.02 * s, -0.035 * s, 0.07 * s, 0.07 * s); g.restore(); }
        if (ghost) { g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(X(u), Yy(v), rim * s, 0, 7); g.fill(); g.restore(); g.fillStyle = ghost; g.beginPath(); g.arc(X(u), Yy(v), rim * 0.62 * s, 0, 7); g.fill(); return; }
        g.beginPath(); g.arc(X(u), Yy(v), (r - 0.06) * s, 0, 7); g.strokeStyle = '#3a332b'; g.lineWidth = 0.03 * s; g.stroke();
        g.beginPath(); g.arc(X(u), Yy(v), rim * s, 0, 7); g.fillStyle = thin ? Y : S; g.fill(); g.fillStyle = D; for (let i = 0; i < 5; i++) { const t = i / 5 * 6.2832 + u; g.beginPath(); g.arc(X(u) + Math.cos(t) * rim * 0.62 * s, Yy(v) + Math.sin(t) * rim * 0.62 * s, rim * 0.21 * s, 0, 7); g.fill(); } g.beginPath(); g.arc(X(u), Yy(v), rim * 0.17 * s, 0, 7); g.fill();
      },
    };
    ART[id](mix(CARS[id].paint, 0.12), k);
  }
}

/** Player shape centred on (x, y), r = half its height. */
export function drawShape(g, shape, x, y, r) {
  g.beginPath();
  if (shape === 'triangle') { g.moveTo(x, y - r); g.lineTo(x + r * 1.1, y + r * 0.9); g.lineTo(x - r * 1.1, y + r * 0.9); }
  else if (shape === 'square') g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
  else if (shape === 'circle') g.arc(x, y, r, 0, 7);
  else { g.moveTo(x, y - r * 1.12); g.lineTo(x + r * 1.12, y); g.lineTo(x, y + r * 1.12); g.lineTo(x - r * 1.12, y); }
  g.closePath(); g.fill();
}

/** Icons in a 100 x 100 box, scaled to `size` and centred on (x, y): items, buttons and signs. */
export function drawIcon(g, name, x, y, size, c = B) {
  g.save(); g.translate(x - size / 2, y - size / 2); g.scale(size / 100, size / 100); g.fillStyle = g.strokeStyle = c; g.lineJoin = 'miter'; g.lineCap = 'butt';
  const poly = (...p) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); g.closePath(); g.fill(); }, line = (w, ...p) => { g.lineWidth = w; g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); g.stroke(); };
  const ring = (px, py, r, w, a = 0, b = 6.2832) => { g.lineWidth = w; g.beginPath(); g.arc(px, py, r, a, b); g.stroke(); }, disc = (px, py, r) => { g.beginPath(); g.arc(px, py, r, 0, 7); g.fill(); };
  if (name === 'oil') { g.beginPath(); g.moveTo(50, 6); g.bezierCurveTo(60, 26, 72, 36, 72, 50); g.arc(50, 50, 22, 0, Math.PI); g.bezierCurveTo(28, 36, 40, 26, 50, 6); g.fill(); g.beginPath(); g.ellipse(50, 84, 44, 11, 0, 0, 7); g.fill(); poly(8, 74, 24, 78, 14, 90); }
  else if (name === 'harpoon') { line(9, 10, 90, 66, 34); poly(96, 4, 86, 44, 74, 30, 56, 14); line(6, 48, 30, 70, 52); g.lineWidth = 5; g.beginPath(); g.moveTo(12, 88); g.bezierCurveTo(-4, 60, 34, 58, 26, 40); g.bezierCurveTo(20, 24, 4, 34, 6, 18); g.stroke(); }
  else if (name === 'ether') { poly(40, 8, 60, 8, 60, 18, 40, 18); poly(43, 22, 57, 22, 57, 38, 80, 80, 74, 92, 26, 92, 20, 80, 43, 38); g.globalCompositeOperation = 'destination-out'; poly(50, 42, 60, 60, 52, 60, 62, 84, 38, 64, 47, 64, 40, 48); }
  else if (name === 'jerrycan') { poly(18, 22, 30, 10, 74, 10, 84, 20, 84, 92, 18, 92); g.globalCompositeOperation = 'destination-out'; poly(38, 17, 68, 17, 68, 25, 38, 25); line(6, 30, 38, 72, 82); line(6, 72, 38, 30, 82); }
  else if (name === 'pump') { poly(16, 8, 60, 8, 60, 86, 66, 86, 66, 94, 10, 94, 10, 86, 16, 86); line(7, 64, 40, 74, 40, 74, 72, 86, 72, 86, 30, 72, 16); g.globalCompositeOperation = 'destination-out'; g.fillRect(25, 18, 26, 20); }
  else if (name === 'look') { poly(45, 6, 55, 6, 55, 26, 45, 26); poly(10, 24, 90, 24, 98, 42, 86, 80, 14, 80, 2, 42); g.globalCompositeOperation = 'destination-out'; poly(17, 33, 83, 33, 88, 44, 79, 71, 21, 71, 12, 44); g.globalCompositeOperation = 'source-over'; poly(30, 71, 33, 56, 40, 55, 44, 43, 56, 43, 60, 55, 67, 56, 70, 71); }      // a mirror with somebody in it
  else if (name === 'reset') { ring(50, 52, 30, 12, -0.9, 4.3); poly(66, 4, 72, 42, 38, 26); }
  else if (name === 'left') poly(6, 50, 56, 10, 56, 34, 94, 34, 94, 66, 56, 66, 56, 90);
  else if (name === 'right') poly(94, 50, 44, 10, 44, 34, 6, 34, 6, 66, 44, 66, 44, 90);
  else if (name === 'tools') { g.save(); g.translate(50, 50); g.rotate(0.785); g.fillRect(-8, -26, 16, 72); ring(0, -34, 15, 12, -0.9, 4.04); g.restore(); }
  else if (name === 'tick') poly(8, 54, 24, 38, 42, 56, 78, 14, 94, 28, 44, 88);
  else if (name === 'flag') { g.fillRect(14, 8, 8, 86); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.fillRect(26 + i * 16, 12 + j * 15, 16, 15); }
  else if (name === 'empty') { g.setLineDash([14, 9]); g.lineWidth = 6; g.strokeRect(14, 14, 72, 72); }
  g.restore();
}

/** Diagonal warning stripes over a box. */
export function drawHazard(g, x, y, w, h, band = 14, a = '#17110c', b = '#e8b21c') {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = b; g.fillRect(x, y, w, h); g.fillStyle = a;
  for (let u = -h - band * 2; u < w + h; u += band * 2) { g.beginPath(); g.moveTo(x + u, y + h); g.lineTo(x + u + h, y); g.lineTo(x + u + h + band, y); g.lineTo(x + u + band, y + h); g.closePath(); g.fill(); }
  g.restore();
}
