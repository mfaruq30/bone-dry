// The fuel gauge: a steel bezel, a glass tube full of fuel around the rim and a cream enamel face with a needle.
// Static parts are baked once per size; draw() only adds the liquid, the marks, the needle and the numbers.
import { C, DISPLAY, LABEL, bolt, flagIcon, makeCanvas, pumpIcon, rng, textures } from './paint.js';

const A0 = Math.PI * 5 / 6, SWEEP = Math.PI * 4 / 3, TAU = Math.PI * 2;
const TUBE = 0.835, TUBE_W = 0.135, FACE = 0.745;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Angle of a fuel level 0..1. Empty is lower left, full is lower right. */
export const levelAngle = (f) => A0 + SWEEP * clamp01(f);

function glowSprite(R, color) {
  const s = Math.ceil(R * 3), c = makeCanvas(s, s), g = c.getContext('2d'), m = s / 2, gr = g.createRadialGradient(m, m, R * 0.9, m, m, R * 1.42);
  gr.addColorStop(0, color); gr.addColorStop(0.28, color.replace(/[\d.]+\)$/, '0.42)')); gr.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  g.fillStyle = gr; g.beginPath(); g.arc(m, m, R * 1.45, 0, TAU); g.arc(m, m, R * 0.9, 0, TAU, true); g.fill();
  return c;
}

function markSprite(R, icon, plate, ink) {
  const s = Math.ceil(R * 0.34), c = makeCanvas(s, s), g = c.getContext('2d'), e = s * 0.04;
  g.fillStyle = C.ink; g.beginPath(); g.moveTo(s * 0.12, 0); g.lineTo(s, 0); g.lineTo(s, s * 0.88); g.lineTo(s * 0.88, s); g.lineTo(0, s); g.lineTo(0, s * 0.12); g.closePath(); g.fill();
  g.fillStyle = plate; g.beginPath(); g.moveTo(s * 0.14 + e, e * 2); g.lineTo(s - e * 2, e * 2); g.lineTo(s - e * 2, s * 0.86 - e); g.lineTo(s * 0.86 - e, s - e * 2); g.lineTo(e * 2, s - e * 2); g.lineTo(e * 2, s * 0.14 + e); g.closePath(); g.fill();
  g.translate(s / 2, s / 2); icon(g, s * 0.66, ink);
  return c;
}

/** Bakes every static part for a gauge of radius R device pixels. */
export function bakeGauge(R, seed = 4) {
  const T = textures(), r = rng(seed), s = Math.ceil(R * 2.12), c = makeCanvas(s, s), g = c.getContext('2d'), m = s / 2, k = R / 86;
  const pat = (x, t, q = 1) => { const p = x.createPattern(t, 'repeat'); p.setTransform(new DOMMatrix([k * q, 0, 0, k * q, r() * 200, r() * 200])); return p; };
  g.translate(m, m);
  g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(R * 0.015, R * 0.05, R, 0, TAU); g.fill();
  // Bezel: a cut steel ring, lit from the upper left.
  g.save(); g.beginPath(); for (let i = 0; i < 72; i++) { const a = i / 72 * TAU, q = R * (0.993 + r() * 0.012); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.clip();
  g.fillStyle = pat(g, T.metal); g.fillRect(-R, -R, R * 2, R * 2);
  const li = g.createLinearGradient(-R * 0.7, -R * 0.8, R * 0.6, R * 0.8); li.addColorStop(0, 'rgba(255,238,205,.55)'); li.addColorStop(0.45, 'rgba(255,238,205,.05)'); li.addColorStop(1, 'rgba(0,0,0,.55)');
  g.fillStyle = li; g.fillRect(-R, -R, R * 2, R * 2); g.restore();
  g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 1.4 * k; g.beginPath(); g.arc(0, 0, R * 0.985, 0, TAU); g.stroke();
  // Glass tube channel.
  g.lineCap = 'round'; g.strokeStyle = '#0D0A08'; g.lineWidth = R * (TUBE_W + 0.045); g.beginPath(); g.arc(0, 0, R * TUBE, A0, A0 + SWEEP); g.stroke();
  g.strokeStyle = '#2B2119'; g.lineWidth = R * TUBE_W; g.beginPath(); g.arc(0, 0, R * TUBE, A0, A0 + SWEEP); g.stroke();
  // Enamel face, chipped at the rim.
  const f = makeCanvas(s, s), p = f.getContext('2d'); p.translate(m, m);
  p.fillStyle = C.bone; p.beginPath(); p.arc(0, 0, R * FACE, 0, TAU); p.fill();
  p.globalCompositeOperation = 'source-atop';
  const age = p.createRadialGradient(-R * 0.15, -R * 0.2, R * 0.1, 0, 0, R * FACE); age.addColorStop(0, 'rgba(255,250,232,.5)'); age.addColorStop(0.7, 'rgba(214,190,140,.12)'); age.addColorStop(1, 'rgba(120,78,38,.5)');
  p.fillStyle = age; p.fillRect(-R, -R, R * 2, R * 2); p.globalAlpha = 0.16; p.fillStyle = pat(p, T.mottle, 1.4); p.fillRect(-R, -R, R * 2, R * 2); p.globalAlpha = 1;
  p.strokeStyle = C.red; p.lineWidth = R * 0.05; p.beginPath(); p.arc(0, 0, R * 0.69, A0, levelAngle(0.2)); p.stroke();
  for (let i = 0; i <= 16; i++) {
    const a = levelAngle(i / 16), big = i % 4 === 0, q = big ? 0.555 : 0.625; p.strokeStyle = C.ink; p.lineWidth = R * (big ? 0.042 : 0.018);
    p.beginPath(); p.moveTo(Math.cos(a) * R * 0.715, Math.sin(a) * R * 0.715); p.lineTo(Math.cos(a) * R * q, Math.sin(a) * R * q); p.stroke();
  }
  p.fillStyle = C.ink; p.textAlign = 'center'; p.textBaseline = 'middle'; p.font = `800 ${R * 0.27}px ${DISPLAY}`;
  p.fillStyle = C.red; p.fillText('E', -R * 0.375, R * 0.265); p.fillStyle = C.ink; p.fillText('F', R * 0.39, R * 0.265);
  p.save(); p.translate(0, -R * 0.33); pumpIcon(p, R * 0.2, 'rgba(20,16,12,.8)'); p.restore();
  p.globalCompositeOperation = 'destination-out'; p.globalAlpha = 0.3; p.fillStyle = pat(p, T.chipsFew, 0.8); p.fillRect(-R, -R, R * 2, R * 2);
  p.globalAlpha = 1; p.strokeStyle = pat(p, T.chipsMany, 0.7); p.lineWidth = R * 0.07; p.beginPath(); p.arc(0, 0, R * FACE, 0, TAU); p.stroke();
  g.fillStyle = '#1B1510'; g.beginPath(); g.arc(0, 0, R * (FACE + 0.012), 0, TAU); g.fill();
  g.fillStyle = pat(g, T.metal, 0.8); g.beginPath(); g.arc(0, 0, R * FACE, 0, TAU); g.fill();
  g.drawImage(f, -m, -m);
  // Speed window.
  g.fillStyle = '#0D0A08'; g.fillRect(-R * 0.3, R * 0.36, R * 0.6, R * 0.27); g.strokeStyle = '#5C5142'; g.lineWidth = 1.6 * k; g.strokeRect(-R * 0.3, R * 0.36, R * 0.6, R * 0.27);
  for (const a of [-2.36, -0.78]) bolt(g, Math.cos(a) * R * 0.945, Math.sin(a) * R * 0.945, R * 0.042, r() * 3);
  // Litre plate at the foot.
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(-R * 0.325, R * 0.735, R * 0.65, R * 0.3);
  g.fillStyle = '#171210'; g.beginPath(); g.moveTo(-R * 0.31, R * 0.72); g.lineTo(R * 0.31, R * 0.72); g.lineTo(R * 0.34, R * 0.78); g.lineTo(R * 0.34, R * 1.01); g.lineTo(-R * 0.34, R * 1.01); g.lineTo(-R * 0.34, R * 0.78); g.closePath(); g.fill();
  g.strokeStyle = '#6B5E4C'; g.lineWidth = 1.5 * k; g.stroke();

  const hs = makeCanvas(12 * k, 12 * k), h = hs.getContext('2d'); h.strokeStyle = C.red; h.lineWidth = 3.1 * k; h.beginPath(); for (const o of [-12, 0, 12]) { h.moveTo(o * k, 12 * k); h.lineTo((o + 12) * k, 0); } h.stroke();
  return { R, m, face: c, hatch: hs, pat: null, pump: markSprite(R, pumpIcon, C.bone, C.ink), flag: markSprite(R, flagIcon, C.bone, C.ink), hot: glowSprite(R, 'rgba(255,150,30,0.95)'), warn: glowSprite(R, 'rgba(225,45,20,0.95)') };
}

const arc = (g, R, a, b, width, color) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.arc(0, 0, R, a, b); g.stroke(); };

// `shift` turns the flag away from a neighbour while its pointer stays on the true level.
function mark(g, b, sprite, level, shift, tint, beat) {
  const R = b.R, a = levelAngle(level), ca = Math.cos(a), sa = Math.sin(a), s = sprite.width, cb = Math.cos(a + shift) * R * 1.15, sb = Math.sin(a + shift) * R * 1.15;
  g.strokeStyle = C.ink; g.lineWidth = R * 0.075; g.beginPath(); g.moveTo(ca * R * 0.75, sa * R * 0.75); g.lineTo(ca * R * 0.95, sa * R * 0.95); g.lineTo(cb, sb); g.stroke();
  g.strokeStyle = tint; g.lineWidth = R * 0.036; g.beginPath(); g.moveTo(ca * R * 0.755, sa * R * 0.755); g.lineTo(ca * R * 0.95, sa * R * 0.95); g.lineTo(cb, sb); g.stroke();
  if (beat >= 0) { g.fillStyle = C.fuel; const q = s * (1.18 + 0.3 * beat); g.fillRect(cb - q / 2, sb - q / 2, q, q); }                 // a prompt is explaining this mark
  g.drawImage(sprite, cb - s / 2, sb - s / 2);
}

/**
 * Draws a baked gauge at x, y.
 * s: { fuel, from (level at boost start, >= fuel), next, finish (null = hidden), heat 0..1, warn 0..1 (pulse), boosting, speed: string, litres: string, shake, point: null|'next'|'finish' and beat 0..1 (that mark pulses) }
 */
export function drawGauge(g, b, x, y, scale, s) {
  const R = b.R, a = levelAngle(s.fuel);
  g.save(); g.translate(x, y); if (scale !== 1) g.scale(scale, scale);
  const gl = b.hot.width / 2;
  if (s.heat > 0.01) { g.globalAlpha = Math.min(1, s.heat); g.drawImage(b.hot, -gl, -gl); }
  if (s.warn > 0.01) { g.globalAlpha = Math.min(1, s.warn); g.drawImage(b.warn, -gl, -gl); }
  g.globalAlpha = 1; g.drawImage(b.face, -b.m, -b.m);
  g.lineCap = 'butt';
  // Red hatch: fuel levels that do not reach the next pump.
  if (s.next > 0.004) { b.pat ??= g.createPattern(b.hatch, 'repeat'); arc(g, R * 0.6, A0, levelAngle(s.next), R * 0.105, b.pat); arc(g, R * 0.655, A0, levelAngle(s.next), R * 0.016, C.red); }
  // Liquid, with a pale line of light along the glass.
  const low = s.fuel < 0.2, body = low ? '#E2401F' : C.fuel;
  if (s.fuel > 0.002) { arc(g, R * TUBE, A0 - 0.04, a, R * TUBE_W * 0.86, body); arc(g, R * (TUBE + 0.028), A0, a, R * 0.022, 'rgba(255,247,220,.55)'); arc(g, R * (TUBE - 0.036), A0, a, R * 0.03, 'rgba(90,30,0,.28)'); }
  if (s.from > s.fuel + 0.002) {                        // what this boost has cost so far
    const e = levelAngle(s.from); arc(g, R * TUBE, a, e, R * TUBE_W * 1.5, 'rgba(255,190,70,.35)'); arc(g, R * TUBE, a, e, R * TUBE_W * 0.8, s.boosting ? '#FFF3C4' : 'rgba(255,225,150,.6)');
  }
  const two = s.finish !== null && s.next > 0.004, gap = two ? (s.finish - s.next) * SWEEP : 9, part = Math.abs(gap) < 0.38 ? (0.38 - Math.abs(gap)) / 2 * (gap < 0 ? -1 : 1) : 0;
  if (s.finish !== null) mark(g, b, b.flag, s.finish, part, C.bone, s.point === 'finish' ? s.beat : -1);
  if (s.next > 0.004) mark(g, b, b.pump, s.next, -part, s.fuel < s.next ? '#FF5A36' : C.bone, s.point === 'next' ? s.beat : -1);
  // Needle.
  g.save(); g.rotate(a + (s.shake || 0)); g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.moveTo(-R * 0.13, R * 0.06); g.lineTo(R * 0.72, R * 0.035); g.lineTo(-R * 0.13, R * 0.0); g.closePath(); g.fill();
  g.fillStyle = '#A8210F'; g.beginPath(); g.moveTo(-R * 0.16, -R * 0.042); g.lineTo(R * 0.52, -R * 0.03); g.lineTo(R * 0.74, 0); g.lineTo(R * 0.52, R * 0.03); g.lineTo(-R * 0.16, R * 0.042); g.closePath(); g.fill();
  g.fillStyle = '#E4553B'; g.beginPath(); g.moveTo(-R * 0.16, -R * 0.042); g.lineTo(R * 0.74, 0); g.lineTo(-R * 0.16, 0); g.closePath(); g.fill(); g.restore();
  g.fillStyle = '#221B15'; g.beginPath(); g.arc(0, 0, R * 0.105, 0, TAU); g.fill(); g.fillStyle = '#8C7D68'; g.beginPath(); g.arc(-R * 0.012, -R * 0.016, R * 0.07, 0, TAU); g.fill(); g.fillStyle = '#3A3028'; g.beginPath(); g.arc(0, 0, R * 0.035, 0, TAU); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = C.bone; g.font = `800 ${(R * 0.265) | 0}px ${LABEL}`; g.fillText(s.speed, 0, R * 0.585);
  g.fillStyle = low ? '#FF6A45' : C.fuel; g.font = `800 ${(R * 0.25) | 0}px ${LABEL}`; g.fillText(s.litres, 0, R * 0.95);
  g.restore();
}
