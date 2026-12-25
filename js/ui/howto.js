// How to play: one enamel sheet, painted like a workshop poster. The fuel gauge with its two marks, the four ways to steer, six rules.
import { KEY_LABELS } from '../input/mapping.js';
import { bakeGauge, drawGauge } from './gauge.js';
import { C, DISPLAY, LABEL, hazard, loadFonts, mountPlate, pumpIcon } from './paint.js';

const RULES = [
  ['Boost', 'flame', 'Fast and thirsty. The longer you hold it, the more it drinks: up to 2.5 times. Use short bursts.'],
  ['Pumps', 'pump', 'Four of them, always on your left. Hold brake beside one: 20 litres a second. Let go to leave.'],
  ['Empty', 'drop', 'A dry car crawls at half speed. After 8 seconds the tow truck brings a splash, once a lap.'],
  ['Free fuel', 'can', 'Drive over a red can for a tenth of your tank. Tuck in behind a car and burn a third less.'],
  ['Drift', 'chevrons', 'Hold drift and steer. When the arrows light up, let go: a turbo that costs no fuel.'],
  ['Jumps', 'jump', 'Press drift at the very edge. Land the trick and you get another free turbo.'],
];

const put = (g, s, x, y, font, color = C.ink, align = 'left') => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
const disp = (px) => `800 ${px}px ${DISPLAY}`, lab = (px, w = 700) => `${w} ${px}px ${LABEL}`;
function wrap(g, s, x, y, w, lh, font) {
  g.font = font; g.fillStyle = C.ink; g.textAlign = 'left'; let line = '';
  for (const word of s.split(' ')) { const next = line ? `${line} ${word}` : word; if (g.measureText(next).width > w) { g.fillText(line, x, y); y += lh; line = word; } else line = next; }
  g.fillText(line, x, y);
}

/** One key: what is printed on it, and underneath what it does. No word = a key the game does not use, drawn as an outline. */
function key(g, x, y, w, label, word, hot = false) {
  const h = 66;
  if (!word) { g.strokeStyle = 'rgba(20,16,12,.28)'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, w - 4, h - 4); return; }
  g.fillStyle = 'rgba(20,16,12,.35)'; g.fillRect(x + 2, y + 5, w, h); g.fillStyle = hot ? '#E8772E' : C.soot; g.fillRect(x, y, w, h);
  put(g, label, x + w / 2, y + 31, lab(27, 800), hot ? C.ink : C.bone, 'center'); put(g, word, x + w / 2, y + 55, lab(21), hot ? C.ink : '#D9CBA8', 'center');
}

function keyboardLeft(g, x, y) {
  const k = KEY_LABELS.kb1, W = 72, S = 77; put(g, 'LEFT KEYBOARD', x, y, disp(36));
  const r = y + 20; key(g, x, r, W, k.look, 'look'); key(g, x + S, r, W, k.gas, 'gas'); key(g, x + S * 2, r, W); key(g, x + S * 3, r, W, k.reset, 'reset'); key(g, x + S * 4, r, W);
  key(g, x + 18, r + 72, W, k.left, 'left'); key(g, x + 18 + S, r + 72, W, k.brake, 'brake'); key(g, x + 18 + S * 2, r + 72, W, k.right, 'right'); key(g, x + 18 + S * 3, r + 72, W, k.drift, 'drift'); key(g, x + 18 + S * 4, r + 72, W, k.item, 'item');
  key(g, x + 52, r + 144, 296, k.boost, 'boost', true);
}

function keyboardRight(g, x, y) {
  const k = KEY_LABELS.kb2, W = 66, S = 72; put(g, 'RIGHT KEYBOARD', x, y, disp(36));
  const r = y + 20, a = x + 238; key(g, x + 88, r, 122, k.reset, 'reset'); key(g, x + 52, r + 72, 158, k.boost, 'boost', true);
  key(g, x, r + 144, W, k.look, 'look'); key(g, x + S, r + 144, W, k.item, 'item'); key(g, x + S * 2, r + 144, W, k.drift, 'drift');
  key(g, a + S, r + 72, W, k.gas, 'gas'); key(g, a, r + 144, W, k.left, 'left'); key(g, a + S, r + 144, W, k.brake, 'brake'); key(g, a + S * 2, r + 144, W, k.right, 'right');
}

function gamepad(g, x, y) {
  put(g, 'GAMEPAD', x, y, disp(36)); const k = KEY_LABELS.pad, cx = x + 226, cy = y + 150, tag = (key1, word, tx, ty, px, py, right) => {
    for (const [c, w] of [[C.bone, 6], [C.ink, 2]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(tx + (right ? -8 : 8), ty - 8); g.lineTo(px, py); g.stroke(); }
    const s = `${key1} ${word}`; put(g, s, tx, ty, lab(24, 800), C.ink, right ? 'left' : 'right');
  };
  g.fillStyle = C.soot;                                            // shoulders first, then the body over them
  for (const s of [-1, 1]) { g.fillRect(cx + s * 72 - 32, cy - 92, 64, 24); g.fillRect(cx + s * 72 - 38, cy - 70, 76, 22); }
  g.beginPath(); g.moveTo(cx - 78, cy - 56); g.lineTo(cx + 78, cy - 56); g.bezierCurveTo(cx + 122, cy - 50, cx + 140, cy + 30, cx + 134, cy + 70); g.bezierCurveTo(cx + 130, cy + 96, cx + 100, cy + 92, cx + 84, cy + 66); g.lineTo(cx + 60, cy + 38); g.lineTo(cx - 60, cy + 38); g.lineTo(cx - 84, cy + 66); g.bezierCurveTo(cx - 100, cy + 92, cx - 130, cy + 96, cx - 134, cy + 70); g.bezierCurveTo(cx - 140, cy + 30, cx - 122, cy - 50, cx - 78, cy - 56); g.fill();
  g.strokeStyle = C.bone; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - 38, cy - 48); g.lineTo(cx + 38, cy - 48); g.stroke();
  const dot = (dx, dy, r, c, s) => { g.fillStyle = c; g.beginPath(); g.arc(cx + dx, cy + dy, r, 0, 7); g.fill(); if (s) put(g, s, cx + dx, cy + dy + 7, lab(20, 800), C.ink, 'center'); };
  dot(-76, -14, 24, '#4A433B'); dot(-76, -14, 15, C.boneDim); dot(36, 16, 17, '#4A433B'); dot(-36, 16, 17, '#4A433B');
  dot(80, -36, 13, C.boneDim, 'Y'); dot(56, -13, 13, C.boneDim, 'X'); dot(104, -13, 13, C.boneDim, 'B'); dot(80, 10, 13, '#E8772E', 'A');
  g.fillStyle = C.boneDim; g.fillRect(cx - 24, cy - 24, 16, 8); g.fillRect(cx + 8, cy - 24, 16, 8);
  tag(k.brake, 'brake', cx - 124, cy - 74, cx - 104, cy - 82); tag('Stick', 'steer', cx - 146, cy - 8, cx - 100, cy - 14); tag(k.reset, 'reset', cx - 146, cy + 44, cx - 24, cy - 18);
  tag(k.gas, 'gas', cx + 124, cy - 74, cx + 104, cy - 82, 1); tag(k.drift, 'drift', cx + 142, cy - 44, cx + 110, cy - 60, 1); tag(k.look, 'look', cx + 152, cy - 12, cx + 90, cy - 36, 1); tag(k.item, 'item', cx + 152, cy + 20, cx + 66, cy - 8, 1); tag(k.boost, 'boost', cx + 152, cy + 52, cx + 90, cy + 16, 1);
}

function phone(g, x, y) {
  put(g, 'PHONE', x, y, disp(36)); const px = x + 20, py = y + 22, w = 390, h = 178;
  g.fillStyle = C.soot; g.beginPath(); g.roundRect(px, py, w, h, 20); g.fill(); g.fillStyle = '#5B4632'; g.fillRect(px + 14, py + 10, w - 28, h - 20);
  const wx = px + 82, wy = py + 104, r = 48; g.strokeStyle = C.ink; g.lineWidth = 13; g.beginPath(); g.arc(wx, wy, r, 0, 7); g.stroke(); g.lineWidth = 9; g.beginPath(); g.moveTo(wx - r, wy); g.lineTo(wx + r, wy); g.moveTo(wx, wy); g.lineTo(wx, wy + r); g.stroke();
  put(g, 'STEER', wx, py + 38, lab(21, 800), C.bone, 'center');
  drawGauge(g, bakeGauge(52), px + 192, py + 76, 1, { fuel: 0.6, from: 0, next: 0, finish: null, heat: 0, warn: 0, boosting: false, speed: '', litres: '', shake: 0, point: null, beat: 0 });
  const bx = px + 258, plate = (yy, hh, c, s, ink, xx = bx, ww = 114, size = 25) => { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(xx + 2, yy + 4, ww, hh); g.fillStyle = c; g.fillRect(xx, yy, ww, hh); put(g, s, xx + ww / 2, yy + hh / 2 + size * 0.36, lab(size, 800), ink, 'center'); };
  plate(py + 18, 44, '#2B2824', 'BRAKE', C.bone); plate(py + 72, 88, '#E8772E', 'BOOST', C.ink, bx, 114, 32); plate(py + 136, 26, '#35544F', 'ITEM', C.bone, px + 158, 68, 21);
  put(g, 'The gas is automatic. BRAKE while you steer = drift.', px, py + h + 28, lab(21));
}

function ruleIcon(g, name, x, y) {
  g.save(); g.translate(x, y); g.fillStyle = C.ink;
  if (name === 'pump') pumpIcon(g, 48, C.ink);
  else if (name === 'can') { g.fillStyle = C.red; g.beginPath(); g.moveTo(-18, 24); g.lineTo(-18, -12); g.lineTo(-8, -24); g.lineTo(18, -24); g.lineTo(18, 24); g.closePath(); g.fill(); g.strokeStyle = C.bone; g.lineWidth = 4; g.beginPath(); g.moveTo(-11, -4); g.lineTo(11, 17); g.moveTo(11, -4); g.lineTo(-11, 17); g.stroke(); }
  else if (name === 'chevrons') for (const [dx, c] of [[-14, '#2B8C99'], [10, C.amber]]) { g.fillStyle = c; g.beginPath(); g.moveTo(dx - 12, -22); g.lineTo(dx, -22); g.lineTo(dx + 14, 0); g.lineTo(dx, 22); g.lineTo(dx - 12, 22); g.lineTo(dx + 2, 0); g.closePath(); g.fill(); }
  else if (name === 'jump') { g.beginPath(); g.moveTo(-28, 22); g.lineTo(6, 22); g.lineTo(6, 2); g.closePath(); g.fill(); g.strokeStyle = C.ink; g.lineWidth = 4; g.setLineDash([7, 6]); g.beginPath(); g.moveTo(4, -8); g.quadraticCurveTo(20, -26, 30, 14); g.stroke(); }
  else { g.fillStyle = name === 'flame' ? '#E8772E' : C.ink; g.beginPath(); g.moveTo(0, -27); g.bezierCurveTo(12, -10, 19, -1, 19, 9); g.arc(0, 9, 18, 0, Math.PI); g.bezierCurveTo(-19, -1, -12, -10, 0, -27); g.fill(); if (name === 'flame') { g.fillStyle = C.fuelHot; g.beginPath(); g.moveTo(0, -4); g.bezierCurveTo(6, 4, 9, 8, 9, 14); g.arc(0, 15, 9, 0, Math.PI); g.bezierCurveTo(-9, 8, -6, 4, 0, -4); g.fill(); } }
  g.restore();
}

function gauge(g, k) {
  const cx = 452, cy = 392, R = 178, at = (level, r) => { const a = Math.PI * 5 / 6 + Math.PI * 4 / 3 * level; return [cx + Math.cos(a) * R * r, cy + Math.sin(a) * R * r]; };
  const b = bakeGauge(R * k); g.save(); g.setTransform(1, 0, 0, 1, 0, 0);                           // baked in device pixels, so it stays sharp
  drawGauge(g, b, cx * k, cy * k, 1, { fuel: 0.46, from: 0.66, next: 0.22, finish: 0.84, heat: 0, warn: 0, boosting: true, speed: '164', litres: '30 L', shake: 0, point: null, beat: 0 }); g.restore();
  const call = (head, lines, x, y, from, to, right) => {
    g.strokeStyle = C.ink; g.lineWidth = 3; g.beginPath(); g.moveTo(...from); g.lineTo(...to); g.stroke(); g.fillStyle = C.ink; g.beginPath(); g.arc(...to, 5, 0, 7); g.fill();
    put(g, head, x, y, disp(38), C.ink, right ? 'right' : 'left'); lines.forEach((s, i) => put(g, s, x, y + 30 + i * 28, lab(25), C.ink, right ? 'right' : 'left'));
  };
  call('NEEDLE', ['the fuel you have', 'right now'], 48, 196, [252, 190], at(0.46, 0.62));
  call('BRIGHT PART', ['what this boost', 'has burned so far'], 700, 196, [690, 202], at(0.58, 0.9));
  call('FLAG MARK', ['fuel to the finish.', 'Needle past it?', 'Do not stop again.'], 720, 400, [712, 388], at(0.84, 1.33));
  call('PUMP MARK', ['fuel to the next', 'pump. Needle below', 'it? You will not', 'get there.'], 48, 400, [150, 366], at(0.22, 1.32));
}

function paintSheet(g, W, H, k) {
  g.save(); g.scale(k, k); g.textBaseline = 'alphabetic';
  put(g, 'HOW TO PLAY', 46, 96, disp(88)); put(g, 'First over the line on the last lap wins. Fuel decides who that is.', 520, 88, lab(31));
  g.restore(); g.save(); g.scale(k, k); hazard(g, 46, 116, W / k - 92, 10, 11, C.ink, '#C9BD9F');
  gauge(g, k);
  keyboardLeft(g, 962, 180); keyboardRight(g, 1386, 180); gamepad(g, 962, 470); phone(g, 1396, 470);
  hazard(g, 46, 716, W / k - 92, 6, 11, C.ink, '#C9BD9F');
  RULES.forEach(([head, icon, body], i) => { const x = 46 + i * 298; ruleIcon(g, icon, x + 26, 772); put(g, head.toUpperCase(), x + 66, 787, disp(42)); wrap(g, body, x, 840, 276, 32, lab(26)); });
  g.restore();
}

/** Fills the element with the sheet. close() is called by its button. */
export function createHowto(el, close) {
  el.innerHTML = `<section class="poster" aria-label="How to play. ${RULES.map(([h, , b]) => `${h}: ${b}`).join(' ')}"><button class="shut" data-nav>Back <kbd>ESC</kbd></button></section>`;
  const sheet = el.querySelector('.poster'), shut = el.querySelector('.shut');
  const plate = mountPlate(sheet, { paint: C.bone, key: 'bare', seed: 44, wear: 0.4, chips: 0.05, scratches: 0, cut: [8, 34, 8, 34], bolts: (w, h) => [[22, 22], [w - 48, 22], [w - 22, h - 22], [48, h - 22]], drips: false, art: paintSheet });
  loadFonts().then(() => plate.set({ key: 'lettered' }));
  shut.addEventListener('click', close);
  return { focus() { shut.focus({ preventScroll: true }); } };
}
