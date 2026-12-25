// Name plates over the other players' cars, so four friends can find each other in a crowd of eight. A rival close behind shows at the foot of the view.
import { PLAYER_COLORS, PLAYER_SHAPES } from '../config.js';
import { C, LABEL, makeCanvas, shapePath } from './paint.js';
import { wide } from './words.js';

const RANGE = 120, BEHIND = 35;                              // metres
const placed = [];                                            // boxes used so far in this view: [x, y, w, h], reused every frame
const ROOF = { motherlode: 4.6, oxcart: 3.7, wishbone: 3.3, thornback: 3.2 };

/** Baked plate for one driver. k = device px per layout px. */
export function bakeTag(k, name, slot) {
  const text = name.toUpperCase().slice(0, 12), s = 21, w = wide(text) * s + 42, h = 28, c = makeCanvas((w + 4) * k, (h + 15) * k), g = c.getContext('2d'); g.scale(k, k); g.translate(2, 2);
  const path = () => { g.beginPath(); g.moveTo(0, 0); g.lineTo(w - 6, 0); g.lineTo(w, 6); g.lineTo(w, h); g.lineTo(w / 2 + 8, h); g.lineTo(w / 2, h + 9); g.lineTo(w / 2 - 8, h); g.lineTo(6, h); g.lineTo(0, h - 6); g.closePath(); };
  path(); g.strokeStyle = C.ink; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(); g.fillStyle = PLAYER_COLORS[slot]; g.fill();
  g.fillStyle = C.ink; g.save(); g.translate(17, h / 2); shapePath(g, PLAYER_SHAPES[slot], 7.5); g.fill(); g.restore();
  g.font = `800 ${s}px ${LABEL}`; g.textAlign = 'left'; g.fillText(text, 32, 21);
  return c;
}

// Finds room next to the tags already drawn: upwards over the cars, sideways along the foot of the view.
function clear(n, x, y, w, h, up) {
  for (let tries = 0; tries < 4; tries++) {
    let hit = null; for (let i = 0; i < n && !hit; i++) { const b = placed[i]; if (x < b[0] + b[2] && b[0] < x + w && y < b[1] + b[3] && b[1] < y + h) hit = b; }
    if (!hit) break; if (up) y = hit[1] - h; else x = hit[0] + hit[2];
  }
  const b = placed[n] ??= [0, 0, 0, 0]; b[0] = x; b[1] = y; b[2] = w; b[3] = h; return b;
}

/**
 * Draws the tags of every other human into the view L (origin at its top left). tags[slot] = bakeTag(). a = how far the frame is between the last two ticks.
 * free = [x0, x1] in device px: the part of the bottom edge without gauges.
 */
export function drawTags(g, L, camera, me, race, tags, a, free) {
  const V = camera.matrixWorldInverse.elements, P = camera.projectionMatrix.elements, edge = 4 * L.k; let n = 0;
  for (const c of race.cars) {
    if (c.human < 0 || c === me || c.respawn > 0 || !tags[c.human]) continue;
    const q = c.prev, x = q.x + (c.x - q.x) * a, y = q.y + (c.y - q.y) * a + (ROOF[c.id] ?? 2.7), z = q.z + (c.z - q.z) * a, d = Math.hypot(x - me.x, z - me.z); if (d > RANGE) continue;
    const ex = V[0] * x + V[4] * y + V[8] * z + V[12], ey = V[1] * x + V[5] * y + V[9] * z + V[13], ez = V[2] * x + V[6] * y + V[10] * z + V[14], tag = tags[c.human], w = tag.width, h = tag.height;
    let b = null;
    if (ez < -2) {
      const sx = (P[0] * ex / -ez * 0.5 + 0.5) * L.w, sy = (0.5 - P[5] * ey / -ez * 0.5) * L.h; if (sx < 0 || sx > L.w || sy < -L.h * 0.2) continue;
      b = clear(n++, Math.max(edge, Math.min(L.w - w - edge, sx - w / 2)), Math.max(edge, sy - h), w, h, true); g.globalAlpha = Math.min(1, (RANGE - d) / 20);
    } else if (d < BEHIND && free[1] - free[0] > w) {         // behind the lens: slides along the foot of the view, left stays left
      b = clear(n++, free[0] + (free[1] - free[0] - w) * (0.5 + 0.5 * Math.max(-1, Math.min(1, ex / 7))), L.h - h - edge, w, h, false); if (b[0] + w > free[1] + edge) continue; g.globalAlpha = 0.92;
    }
    if (b) g.drawImage(tag, b[0], b[1]);
  }
  g.globalAlpha = 1;
}
