// Small helpers for the pad's pages: elements, plates behind elements, worn lettering, safe areas.
import { plate, cutRect, inkCanvas, MAT } from './metal.js';

export const INK = '#17110c', BONE = '#f0e5c9', ORANGE = '#e2571a', AMBER = '#e8b21c';
export const STENCIL = "'Bone Stencil'", PLATE = "'Bone Plate'";
const M = 14;                                                       // room around a plate for its shadow
export const ratio = () => Math.min(2, window.devicePixelRatio || 1);

/** h('button.big', { on: { click } }, child, 'text') */
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), el = document.createElement(name || 'div'); if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) if (k === 'on') for (const e in v) el.addEventListener(e, v[e]); else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  el.append(...kids.flat().filter((x) => x != null)); return el;
}

const skins = new Map();                                            // element -> { views: { name: spec }, shown, key }
/** Puts metal behind an element. `views` is one function (w, h) => plate spec, or several by name. Coordinates are the element's own; `ink` is (g, w, h) => void. */
export function skin(el, views) {
  if (typeof views === 'function') views = { base: views };
  el.classList.add('sk'); const first = Object.keys(views)[0], old = skins.get(el);
  for (const c of [...el.children]) if (c.classList.contains('skin')) c.remove();
  const canvases = Object.fromEntries(Object.keys(views).map((k) => { const c = document.createElement('canvas'); c.className = 'skin'; c.hidden = true; return [k, c]; }));
  el.prepend(...Object.values(canvases)); skins.set(el, { views, canvases, shown: old && views[old.shown] ? old.shown : first, key: '' });
  return el;
}
export function view(el, name) {
  const s = skins.get(el); if (!s || s.shown === name || !s.canvases[name]) return;
  s.canvases[s.shown].hidden = true; s.shown = name; s.canvases[name].hidden = false;
}
/** Draws every plate under `root` whose size or content changed. Call after layout. */
export function dress(root, force = false) {
  const dpr = ratio();
  for (const [el, s] of skins) {
    if (!el.isConnected) { skins.delete(el); continue; }
    if (!root.contains(el) || !el.offsetWidth) continue;
    const w = el.offsetWidth, hh = el.offsetHeight, key = `${w}x${hh}@${dpr}:${el.dataset.key ?? ''}`;
    if (s.key === key && !force) continue;
    s.key = key;
    for (const [name, spec] of Object.entries(s.views)) {
      const c = s.canvases[name], o = { ...spec(w, hh) }, W = w + M * 2, H = hh + M * 2, move = (p) => [p[0] + M, p[1] + M, ...p.slice(2)];
      c.style.cssText = `left:${-M}px;top:${-M}px;width:${W}px;height:${H}px`; c.hidden = name !== s.shown;
      if (o.poly) o.poly = o.poly.map(move); if (o.bolts) o.bolts = o.bolts.map(move); if (o.ring) o.ring = move(o.ring); if (o.rub) o.rub = move(o.rub); if (o.welds) o.welds = o.welds.map(([a, b, d, e]) => [a + M, b + M, d + M, e + M]);
      if (o.ink) { const draw = o.ink; o.ink = inkCanvas(W, H, dpr, (g) => { g.translate(M, M); draw(g, w, hh); }); }
      plate(c, W, H, dpr, o);
    }
  }
}

/** Largest font size at which `text` fits the box. */
export function fit(g, text, font, w, hgt) { g.font = `100px ${font}`; return Math.min(hgt / 0.74, (w / g.measureText(text).width) * 100); }
/** Capitals centred on (x, y): the fonts have no descenders, so centre on the cap height. */
export function put(g, text, font, size, x, y, color = INK, align = 'center') { g.font = `${size}px ${font}`; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = color; g.fillText(text, x, y + size * 0.35); }
export function wrap(g, text, w) { const out = ['']; for (const word of text.split(' ')) { const next = out.at(-1) ? `${out.at(-1)} ${word}` : word; if (g.measureText(next).width > w && out.at(-1)) out.push(word); else out[out.length - 1] = next; } return out; }

let seed = 1;
/** Common plate looks. */
export const looks = {
  /** Painted steel with corner bolts and one line of stencilled text. */
  button: (text, { color = ORANGE, ink = INK, cut = 12, icon = null, scale = 1, rub = 0.8, s = seed++ } = {}) => (w, hh) => ({ color, poly: cutRect(0, 0, w, hh, cut), bevel: 5, depth: 5, wear: 0.62, seed: s, inkWear: 0.4, rub: rub ? [w * 0.66, hh * 0.78, Math.min(w * 0.22, hh * 0.5), rub] : null,
    bolts: w > 120 && hh > 44 ? [[12, hh / 2, 4.2], [w - 12, hh / 2, 4.2]] : [],
    ink: (g) => { const pad = w > 120 ? 26 : 9, side = icon ? hh * 0.62 : 0, size = Math.min(fit(g, text, STENCIL, w - pad * 2 - side, hh * 0.56), 64) * scale; g.font = `${size}px ${STENCIL}`; const tw = g.measureText(text).width, x = w / 2 + side / 2; put(g, text, STENCIL, size, x, hh / 2, ink); if (icon) icon(g, x - tw / 2 - side * 0.52, hh / 2, side * 0.78); } }),
  /** Dark window sunk into the sheet, for numbers that change. */
  well: (color = '#1c1611') => (w, hh) => ({ mat: MAT.enamel, color, poly: cutRect(0, 0, w, hh, 7), bevel: 4, depth: -4, wear: 0.42, dent: 0.1, grime: 0.25, fade: 0, seed: 4 }),
  strap: (w, hh) => ({ color: '#1d1712', poly: cutRect(0, 0, w, hh, 6), bevel: 3, depth: 3, wear: 0.5, dent: 0.15, grime: 0.3, seed: 6, inkWear: 0.2 }),
};

/** A tile of missing paint, used as a CSS mask so text that changes still looks sprayed on. */
export function wornMask() {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), img = g.createImageData(n, n);
  const grid = (k) => { const v = Float32Array.from({ length: k * k }, Math.random); return (x, y) => { const u = x / n * k, w = y / n * k, i = Math.floor(u), j = Math.floor(w), f = (u - i) ** 2 * (3 - 2 * (u - i)), e = (w - j) ** 2 * (3 - 2 * (w - j)), at = (a, b) => v[(b % k) * k + (a % k)]; return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - e) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * e; }; };
  const a = grid(11), b = grid(37), d = grid(96);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = a(x, y) * 0.5 + b(x, y) * 0.32 + d(x, y) * 0.18; img.data[(y * n + x) * 4 + 3] = v > 0.70 ? 40 : v > 0.67 ? 150 : 255; }
  g.putImageData(img, 0, 0); return c.toDataURL();
}

/** The notch and home bar, in CSS px. */
export function safeArea() {
  const p = document.createElement('div'); p.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.append(p);
  const s = getComputedStyle(p), v = (k) => parseFloat(s[k]) || 0, o = { t: v('paddingTop'), r: v('paddingRight'), b: v('paddingBottom'), l: v('paddingLeft') }; p.remove(); return o;
}
