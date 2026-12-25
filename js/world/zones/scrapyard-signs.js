// Hand-painted hoardings and ground markings of the scrapyard: one canvas, three materials.
import * as THREE from 'three';
import { dustify } from '../../render/materials.js';
import { createRng } from '../../sim/rng.js';
import { loadPaintFonts } from '../art.js';

const S = 2048, INK = '#17120f', BONE = '#e6d8b6', AMBER = '#f2a31b', RED = '#a62a17', TEAL = '#1f5a5c';
// [x, y, w, h] in pixels from the top left
const RECT = [[0, 0, 1024, 384], [1024, 0, 1024, 384], [0, 384, 1024, 384], [1024, 384, 1024, 384], [0, 768, 1024, 384], [1024, 768, 1024, 232], [1024, 1000, 1024, 232], [0, 1152, 1024, 296], [0, 1448, 512, 512], [1024, 1240, 896, 440], [512, 1448, 400, 520], [1024, 1688, 440, 352]];
export const SIGN = {
  BEND: 0, FUEL: 1, ALLEY: 2, CANYON: 3, GRIT: 4, HOME: 5, THRIFT: 6, CRUSHER: 7, RING: 8, STRIPES: 9, LOOK: 10, JAWS: 11,
  uv: (i) => { const [x, y, w, h] = RECT[i], e = 2; return [(x + e) / S, 1 - (y + h - e) / S, (x + w - e) / S, 1 - (y + e) / S]; },
};
const STENCIL = '"Stick No Bills", "Arial Narrow", Impact, sans-serif', BRUSH = '"Gemunu Libre", "Arial Narrow", Impact, sans-serif';

function draw(g) {
  const r = createRng('yard-signs'); g.clearRect(0, 0, S, S);
  const text = (t, x, y, w, h, fill, font = STENCIL) => { g.save(); g.font = `800 ${h}px ${font}`; g.textBaseline = 'alphabetic'; const m = g.measureText(t), k = Math.min(1.35, w / m.width), up = m.actualBoundingBoxAscent || h * .7; g.translate(x + w / 2, y + h / 2); g.rotate((r() - .5) * .012); g.scale(k, h / up); g.textAlign = 'center'; g.fillStyle = fill; g.fillText(t, 0, up / 2); g.restore(); };
  const panel = (i, bg, fn) => {
    const [x, y, w, h] = RECT[i]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = bg; g.fillRect(x, y, w, h); g.translate(x, y); fn(w, h);
    // weather: sheet joints, rivets, rust runs, sun-bleached patches, scratches
    for (let a = 1; a < 4; a++) { g.fillStyle = 'rgba(20,12,8,.55)'; g.fillRect(w * a / 4 - 1.5, 0, 3, h); g.fillStyle = 'rgba(255,240,210,.18)'; g.fillRect(w * a / 4 + 1.5, 0, 2, h); }
    for (let a = 0; a < 26; a++) { const X = r() * w, l = h * (.1 + r() * .6), k = g.createLinearGradient(0, 0, 0, l); k.addColorStop(0, 'rgba(96,38,14,.75)'); k.addColorStop(1, 'rgba(96,38,14,0)'); g.save(); g.translate(X, r() < .7 ? 0 : r() * h * .5); g.fillStyle = k; g.fillRect(0, 0, 2 + r() * 13, l); g.restore(); }
    for (let a = 0; a < 40; a++) { const X = r() * w, Y = r() * h, R = 4 + r() * r() * 46; g.fillStyle = r() < .6 ? `rgba(92,40,18,${.25 + r() * .5})` : `rgba(226,205,165,${.08 + r() * .16})`; g.beginPath(); for (let q = 0; q < 9; q++) { const A = q / 9 * 6.283, d = R * (.5 + r() * .7); g.lineTo(X + Math.cos(A) * d, Y + Math.sin(A) * d * .7); } g.fill(); }
    g.strokeStyle = 'rgba(235,220,190,.35)'; for (let a = 0; a < 22; a++) { g.lineWidth = .8 + r() * 1.8; g.beginPath(); const X = r() * w, Y = r() * h; g.moveTo(X, Y); g.lineTo(X + (r() - .5) * 160, Y + (r() - .5) * 60); g.stroke(); }
    g.fillStyle = 'rgba(40,24,14,.8)'; for (let X = 16; X < w; X += w / 16) for (const Y of [12, h - 12]) { g.beginPath(); g.arc(X, Y, 4.2, 0, 7); g.fill(); }
    g.restore();
  };
  const chevrons = (w, h, n, dir, ink) => { g.fillStyle = ink; const t = w / n; for (let i = 0; i < n; i++) { const x = i * t + t * .12, a = t * .42, b = t * .34; g.beginPath(); if (dir < 0) { g.moveTo(x + b, h * .08); g.lineTo(x + b + a, h * .08); g.lineTo(x + a, h / 2); g.lineTo(x + b + a, h * .92); g.lineTo(x + b, h * .92); g.lineTo(x, h / 2); } else { g.moveTo(x, h * .08); g.lineTo(x + a, h * .08); g.lineTo(x + a + b, h / 2); g.lineTo(x + a, h * .92); g.lineTo(x, h * .92); g.lineTo(x + b, h / 2); } g.fill(); } };
  const hazard = (x, y, w, h, t, a, b) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = a; g.fillRect(x, y, w, h); g.fillStyle = b; for (let q = -h; q < w + h; q += t * 2) { g.beginPath(); g.moveTo(x + q, y + h); g.lineTo(x + q + t, y + h); g.lineTo(x + q + t + h, y); g.lineTo(x + q + h, y); g.fill(); } g.restore(); };

  panel(0, AMBER, (w, h) => chevrons(w, h, 4, -1, INK));
  panel(1, BONE, (w, h) => { g.fillStyle = RED; g.fillRect(0, h * .66, w, h * .34); text('LAST CHANCE', w * .05, h * .12, w * .9, h * .42, INK); text('FUEL ON YOUR LEFT', w * .06, h * .74, w * .88, h * .17, BONE); });
  panel(2, INK, (w, h) => { hazard(0, 0, w, h * .13, 34, AMBER, INK); hazard(0, h * .87, w, h * .13, 34, AMBER, INK); text('CRUSHER ALLEY', w * .05, h * .22, w * .9, h * .32, AMBER); text('SHORTER IF IT LETS YOU', w * .1, h * .64, w * .8, h * .14, BONE, BRUSH); });
  panel(3, TEAL, (w, h) => { text('CANYON', w * .06, h * .12, w * .88, h * .46, BONE); text('BRAKES ARE FREE. TYRES ARE NOT.', w * .06, h * .72, w * .88, h * .14, AMBER, BRUSH); });
  panel(4, RED, (w, h) => { g.strokeStyle = BONE; g.lineWidth = 8; g.strokeRect(24, 24, w - 48, h - 48); text('GRIT & DAUGHTERS', w * .07, h * .17, w * .86, h * .34, BONE); text('WE BUY LOSERS BY THE KILO', w * .1, h * .64, w * .8, h * .15, AMBER, BRUSH); });
  panel(5, INK, (w, h) => { hazard(0, h * .88, w, h * .12, 22, AMBER, INK); text('HOME OR DUST', w * .04, h * .13, w * .92, h * .62, BONE); });
  panel(6, BONE, (w, h) => text('BURN LESS OR STOP MORE', w * .05, h * .22, w * .9, h * .56, INK));
  panel(7, AMBER, (w, h) => { hazard(0, 0, w, h * .16, 30, INK, AMBER); hazard(0, h * .84, w, h * .16, 30, INK, AMBER); text('MIND THE JAWS', w * .06, h * .27, w * .88, h * .46, INK); });

  // ground paint: alpha, eaten away by traffic
  const worn = (i, fn, holes) => { const [x, y, w, h] = RECT[i]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); fn(w, h); g.globalCompositeOperation = 'destination-out'; // traffic wears it off in streaks along the road, grit in small ragged chips
    for (let a = 0; a < holes; a++) { g.fillStyle = `rgba(0,0,0,${.2 + r() * .5})`; const X = r() * w, Y = r() * h; if (a % 4 === 0) g.fillRect(X, Y, 1 + r() * 7, 20 + r() * h * .35); else { const R = 1.5 + r() * r() * 9; g.beginPath(); for (let q = 0; q < 6; q++) { const A = q / 6 * 6.283, d = R * (.4 + r()); g.lineTo(X + Math.cos(A) * d * .8, Y + Math.sin(A) * d * 1.6); } g.fill(); } } g.restore(); };
  worn(8, (w) => {
    const c = w / 2; g.translate(c, c); g.lineWidth = 66; for (let a = 0; a < 24; a++) { g.strokeStyle = a & 1 ? 'rgba(22,16,13,.92)' : 'rgba(242,163,27,.95)'; g.beginPath(); g.arc(0, 0, c - 40, a / 24 * 6.2832, (a + 1.02) / 24 * 6.2832); g.stroke(); }
    g.strokeStyle = 'rgba(166,42,23,.85)'; g.lineWidth = 44; for (const q of [-1, 1]) { g.beginPath(); g.moveTo(-c * .5, -c * .5 * q); g.lineTo(c * .5, c * .5 * q); g.stroke(); }
    g.fillStyle = 'rgba(15,10,8,.5)'; for (let a = 0; a < 26; a++) { g.beginPath(); g.ellipse((r() - .5) * c, (r() - .5) * c, 8 + r() * 40, 5 + r() * 26, r() * 3, 0, 7); g.fill(); } g.translate(-c, -c);
  }, 700);
  worn(9, (w, h) => { hazard(0, 0, w, h * .10, 34, 'rgba(242,163,27,.95)', 'rgba(22,16,13,.92)'); hazard(0, h * .90, w, h * .10, 34, 'rgba(242,163,27,.95)', 'rgba(22,16,13,.92)'); g.fillStyle = 'rgba(12,8,6,.55)'; for (let a = 0; a < 40; a++) { g.beginPath(); g.ellipse(w * (.5 + (r() - .5) * .5), r() * h, 10 + r() * 60, 6 + r() * 30, r() * 3, 0, 7); g.fill(); } }, 1600);
  worn(10, (w, h) => { text('LOOK', w * .06, h * .62, w * .88, h * .30, 'rgba(238,224,190,.95)'); text('UP', w * .16, h * .10, w * .68, h * .42, 'rgba(226,150,32,.92)'); }, 1500);
  worn(11, (w, h) => { text('JAWS', w * .04, h * .30, w * .92, h * .62, 'rgba(226,150,32,.92)'); hazard(w * .04, h * .06, w * .92, h * .13, 26, 'rgba(226,150,32,.92)', 'rgba(22,16,13,.9)'); }, 1200);
}

let made = null;
/** @returns {{ board, paint, shade }} materials: opaque signs, road paint, and the growing shadow under the crane */
export function signAtlas() {
  if (made) return made;
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); draw(g);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  loadPaintFonts().then(() => { draw(g); t.needsUpdate = true; });
  const d = document.createElement('canvas'); d.width = d.height = 128; const q = d.getContext('2d'), k = q.createRadialGradient(64, 64, 6, 64, 64, 62); k.addColorStop(0, 'rgba(8,4,2,.95)'); k.addColorStop(.62, 'rgba(8,4,2,.8)'); k.addColorStop(1, 'rgba(8,4,2,0)'); q.fillStyle = k; q.fillRect(0, 0, 128, 128);
  const flat = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
  made = {
    board: dustify(new THREE.MeshStandardMaterial({ map: t, roughness: .82 })), paint: dustify(new THREE.MeshStandardMaterial({ map: t, roughness: .9, ...flat })),
    shade: dustify(new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(d), color: 0x140a06, opacity: 0, ...flat })),
  };
  return made;
}

/** Upright quad showing one sign, facing (sin yaw, cos yaw), pushed `lift` metres out of its frame. */
export function signQuad(i, w, h, { x, y, z, yaw }, lift = 0) {
  const g = new THREE.PlaneGeometry(w, h), [u0, v0, u1, v1] = SIGN.uv(i), U = g.attributes.uv; for (let a = 0; a < 4; a++) U.setXY(a, U.getX(a) ? u1 : u0, U.getY(a) ? v1 : v0);
  return g.rotateY(yaw).translate(x + Math.sin(yaw) * lift, y, z + Math.cos(yaw) * lift);
}
