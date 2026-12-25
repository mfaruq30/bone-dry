// Lines of text with things in them: key caps, gauge marks and small icons. Used by the HUD prompts and the How to play sheet.
import { labelsFor } from '../input/mapping.js';
import { C, LABEL, pumpIcon } from './paint.js';

const measure = document.createElement('canvas').getContext('2d'), widths = new Map();
/** Width of a string in the label face at size 1, remembered. */
export function wide(str) {
  let w = widths.get(str);
  if (w === undefined) { measure.font = `800 100px ${LABEL}`; w = measure.measureText(str).width / 100; if (widths.size > 600) widths.clear(); widths.set(str, w); }
  return w;
}
export const forgetWidths = () => widths.clear();             // after the fonts have loaded

const FACE = /^[ABXY]$/, WORDS = /^(LEFT THUMB|STICK)$/;
/** What a cap looks like: a keyboard key, a round gamepad button, or a plate from the phone screen. */
const capStyle = (label, source, action) => (source === 'phone' ? (action === 'boost' || action === 'gas' ? 'orange' : 'rubber') : WORDS.test(label) ? 'rubber' : String(source).startsWith('pad') && FACE.test(label) ? 'round' : 'key');
const capWidth = (label, s, style) => (style === 'round' ? s * 1.3 : Math.max(s * 1.24, wide(label) * s * 0.86 + s * 0.5));

/** Draws one cap with its left edge at x and the text baseline at y. s = text size. Returns its width. */
export function drawCap(g, label, x, y, s, style = 'key') {
  const w = capWidth(label, s, style), h = s * 1.18, top = y - s * 0.94, lip = s * 0.14;
  if (style === 'round') { const r = h * 0.56, cx = x + w / 2, cy = top + h / 2; g.fillStyle = '#8F8366'; g.beginPath(); g.arc(cx, cy + lip, r, 0, 7); g.fill(); g.fillStyle = C.bone; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); }
  else {
    const [face, edge] = style === 'orange' ? ['#E8772E', '#8A3A0E'] : style === 'rubber' ? ['#4A433B', '#1B1713'] : [C.bone, '#8F8366'];
    g.fillStyle = edge; g.fillRect(x, top + lip, w, h); g.fillStyle = face; g.fillRect(x, top, w, h);
  }
  g.fillStyle = style === 'rubber' ? C.bone : C.ink; g.font = `800 ${s * 0.86}px ${LABEL}`; g.textAlign = 'center'; g.fillText(label, x + w / 2, y - s * 0.06);
  return w;
}

function icon(g, name, x, y, s) {
  const w = name === 'left' ? s * 2.1 : s * 1.15, cy = y - s * 0.34; g.save(); g.translate(x + w / 2, cy);
  if (name === 'left') { g.fillStyle = C.fuel; g.beginPath(); g.moveTo(-s * 1.05, 0); g.lineTo(-s * 0.35, -s * 0.62); g.lineTo(-s * 0.35, -s * 0.24); g.lineTo(s * 0.02, -s * 0.24); g.lineTo(s * 0.02, s * 0.24); g.lineTo(-s * 0.35, s * 0.24); g.lineTo(-s * 0.35, s * 0.62); g.closePath(); g.fill(); g.translate(s * 0.55, 0); pumpIcon(g, s * 1.1, C.fuel); }
  else if (name === 'can') { g.fillStyle = '#D2341C'; g.beginPath(); g.moveTo(-s * 0.42, s * 0.56); g.lineTo(-s * 0.42, -s * 0.28); g.lineTo(-s * 0.2, -s * 0.5); g.lineTo(s * 0.42, -s * 0.5); g.lineTo(s * 0.42, s * 0.56); g.closePath(); g.fill(); g.strokeStyle = C.bone; g.lineWidth = s * 0.09; g.beginPath(); g.moveTo(-s * 0.25, -s * 0.12); g.lineTo(s * 0.25, s * 0.4); g.moveTo(s * 0.25, -s * 0.12); g.lineTo(-s * 0.25, s * 0.4); g.stroke(); }
  else { g.fillStyle = '#B98A4E'; g.fillRect(-s * 0.5, -s * 0.5, s, s); g.strokeStyle = C.ink; g.lineWidth = s * 0.09; g.strokeRect(-s * 0.44, -s * 0.44, s * 0.88, s * 0.88); g.beginPath(); g.moveTo(-s * 0.44, -s * 0.44); g.lineTo(s * 0.44, s * 0.44); g.moveTo(s * 0.44, -s * 0.44); g.lineTo(-s * 0.44, s * 0.44); g.stroke(); }
  g.restore();
}

const partWidth = (p, s, source, marks) => {
  if (typeof p === 'string') return wide(p) * s;
  if (p.mark) return marks[p.mark].width / marks.k * s;
  if (p.icon) return s * (p.icon === 'left' ? 2.35 : 1.45);
  const label = p.cap ?? labelsFor(source)[p.key]; return capWidth(label, s, p.cap ? 'key' : capStyle(label, source, p.key)) + s * 0.18;
};
/** Width of a line of parts at text size s. marks: { next: canvas, finish: canvas, k: the size they were baked for }. */
export function lineWidth(parts, s, source, marks) { let w = 0; for (const p of parts) w += partWidth(p, s, source, marks); return w; }

/** Draws parts from x (left edge) on baseline y. Strings, { key: action }, { cap: text }, { mark: 'next'|'finish' }, { icon: 'left'|'can'|'crate' }. */
export function drawLine(g, parts, x, y, s, color, source, marks) {
  for (const p of parts) {
    const w = partWidth(p, s, source, marks);
    if (typeof p === 'string') { g.font = `800 ${s}px ${LABEL}`; g.fillStyle = color; g.textAlign = 'left'; g.fillText(p, x, y); }
    else if (p.mark) g.drawImage(marks[p.mark], x, y - s * 0.34 - w / 2, w, w);
    else if (p.icon) icon(g, p.icon, x, y, s);
    else { const label = p.cap ?? labelsFor(source)[p.key]; drawCap(g, label, x + s * 0.09, y, s, p.cap ? 'key' : capStyle(label, source, p.key)); }
    x += w;
  }
}
