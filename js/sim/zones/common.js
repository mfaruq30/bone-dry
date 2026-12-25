// Shared shapes for zone terrain.
import { smooth, ridge, fbm } from '../noise.js';
/** Mesas and cliffs that close the map on every side. Add it to every zone's ground. */
export const rim = (x, z) => {
  const r = Math.pow(x ** 4 + z ** 4, 0.25) + 58 * fbm(x / 210, z / 210, 3);
  return smooth(425, 540, r) * (34 + 52 * ridge(x / 150, z / 150, 4));
};
/** Soft terraces: turns a slope into rock steps. */
export const terrace = (h, step, sharp = 0.75) => { const k = Math.floor(h / step), f = h / step - k; return (k + (f < sharp ? f / sharp * 0.25 : 0.25 + (f - sharp) / (1 - sharp) * 0.75)) * step; };
