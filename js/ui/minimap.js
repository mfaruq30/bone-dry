// The live map: the road baked once per size, cars and pumps drawn on top. North is up and it never turns.
import { START_S } from '../sim/stations.js';
import { C, hazard, makeCanvas, paintPlate, pumpIcon, shapePath } from './paint.js';

const TINT = { swamp: '#8E8A45', lagoon: '#5FA3A6', salt: '#F6F0DF' };

/**
 * Bakes the map into a square of `size` device pixels. k = device px per layout px.
 * o: { plate: bool (steel backing), road: extra width in layout px }
 */
export function bakeMap(track, size, k, o = {}) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < track.x.length; i++) { x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]); z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]); }
  const pad = (o.pad ?? 20) * k, S = (size - pad * 2) / Math.max(x1 - x0, z1 - z0), ox = size / 2 - (x0 + x1) / 2 * S, oy = size / 2 - (z0 + z1) / 2 * S;
  const c = makeCanvas(size, size), g = c.getContext('2d'), n = track.x.length, X = (i) => ox + track.x[i % n] * S, Y = (i) => oy + track.z[i % n] * S;
  if (o.plate) { const q = size / k * 0.16; g.drawImage(paintPlate(size, size, k, { paint: '#2A2520', cut: [q, q, q, q], seed: 21, wear: 0.55, bolts: false }), 0, 0); }
  g.lineCap = 'butt'; g.lineJoin = 'round';
  // Shortcuts first, as broken lines, so the main road always reads on top.
  for (const sc of track.shortcuts ?? []) {
    g.beginPath(); for (let i = 0; i < sc.x.length; i++) g.lineTo(ox + sc.x[i] * S, oy + sc.z[i] * S);
    g.setLineDash([]); g.strokeStyle = 'rgba(20,16,12,.9)'; g.lineWidth = 5 * k; g.stroke(); g.setLineDash([4 * k, 3 * k]); g.strokeStyle = C.boneDim; g.lineWidth = 2 * k; g.stroke();
  }
  g.setLineDash([]);
  const minW = 5.4 * k, width = (i) => Math.max(minW, (track.hw ? track.hw[i % n] * 2 * S : minW) * 0.9), zone = (i) => (track.zone && track.zones ? track.zones[track.zone[i % n]] : '');
  const seg = (extra, color) => { for (let i = 0; i < n; i += 3) { g.beginPath(); g.moveTo(X(i), Y(i)); g.lineTo(X(i + 3), Y(i + 3)); g.lineTo(X(i + 4), Y(i + 4)); g.lineWidth = width(i) + extra; g.strokeStyle = color(i); g.stroke(); } };
  seg(5 * k, () => C.ink); seg(0, (i) => TINT[zone(i)] ?? C.bone);
  // Start line.
  const i0 = Math.round(START_S / (track.L / n)), a = Math.atan2(Y(i0 + 3) - Y(i0), X(i0 + 3) - X(i0)), w = width(i0) + 7 * k;
  g.save(); g.translate(X(i0), Y(i0)); g.rotate(a); g.fillStyle = C.ink; g.fillRect(-3.4 * k, -w / 2, 6.8 * k, w); hazard(g, -2.2 * k, -w / 2 + k, 4.4 * k, w - 2 * k, 2.6 * k, C.bone, C.ink); g.restore();
  const mx = (x) => ox + x * S, my = (z) => oy + z * S;
  const stations = (track.stations ?? []).map((st) => {   // icon sits on the pump side, clear of the road
    const i = Math.round(st.s / (track.L / n)) % n, dx = st.x - track.x[i], dz = st.z - track.z[i], l = Math.hypot(dx, dz) || 1, d = (width(i) / 2 + 9.5 * k);
    return { x: X(i) + dx / l * d, y: Y(i) + dz / l * d };
  });
  const q = 15 * k;
  for (const st of stations) { g.fillStyle = C.ink; g.fillRect(st.x - q / 2 - 1.4 * k, st.y - q / 2 - 1.4 * k, q + 2.8 * k, q + 2.8 * k); g.fillStyle = C.fuel; g.fillRect(st.x - q / 2, st.y - q / 2, q, q); g.save(); g.translate(st.x, st.y); pumpIcon(g, q * 0.8, C.ink); g.restore(); }
  return { canvas: c, size, mx, my, stations, k };
}

/** Baked dots: one per player shape and one per AI colour. r in device px. */
export function bakeDot(r, color, shape) {
  const s = Math.ceil(r * 3.4), c = makeCanvas(s, s), g = c.getContext('2d'); g.translate(s / 2, s / 2);
  g.lineJoin = 'miter'; shapePath(g, shape ?? 'circle', r); g.strokeStyle = C.ink; g.lineWidth = r * 0.62; g.stroke(); g.fillStyle = color; g.fill();
  return c;
}
