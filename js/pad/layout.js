// Where everything sits on the race screen, in CSS pixels. Pure, so tests can check it for every phone size.
// Rects are [x, y, w, h]. One thumb steers anywhere in `steer`, the other owns the column of buttons on the opposite side.
// Worked out for a right-hander; `swap` mirrors the thumbs' parts for the others.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function raceLayout(W, H, safe = { l: 0, r: 0, t: 0, b: 0 }, { manual = false, swap = false } = {}) {
  if (swap) safe = { ...safe, l: safe.r, r: safe.l };
  const wide = W >= H, gap = 10;
  const x0 = Math.max(safe.l, 10) + 2, x1 = W - Math.max(safe.r, 10) - 2, y0 = Math.max(safe.t, 8) + 2, y1 = H - Math.max(safe.b * 0.7, 8) - 2;
  const U = x1 - x0, V = y1 - y0, o = { wide, W, H };
  let col;                                                          // the right-hand column under the small buttons
  if (wide) {
    const cx = (x0 + x1) / 2, foot = clamp(V * 0.16, 46, 62), R = Math.min((V - foot - gap) / 2, U * 0.16), side = U / 2 - R - 14, top = clamp(V * 0.31, 86, 132);
    o.gauge = [cx, y0 + R, R];
    const fy = y0 + 2 * R + gap, fh = Math.min(foot, y1 - fy), bw = Math.max(34, (2 * R - R * 0.98 - gap * 2) / 2), sw = 2 * (R - gap - bw);
    o.speed = [cx - R, fy, sw, fh]; o.look = [cx - R + sw + gap, fy, bw, fh]; o.reset = [cx + R - bw, fy, bw, fh];
    o.pause = [x0, y0, 46, 46]; o.place = [x0 + 56, y0, side - 56, V * 0.30];
    const wr = Math.min(side * 0.62, V * 0.44); o.wheel = [x0 + side / 2, Math.max(y0 + V * 0.31 + wr + 4, y1 - wr * 0.72), wr];
    const itemW = clamp(side * 0.36, Math.min(66, side * 0.42), 104), rx = x1 - side;
    o.item = [rx, y0, itemW, top]; o.brake = [rx + itemW + gap, y0, side - itemW - gap, top];
    col = [rx, y0 + top + gap, side, V - top - gap];
    o.steer = [0, y0 + 56, cx, H - y0 - 56]; o.arrows = [x0, y0 + V * 0.34, side, V * 0.66];
    o.strap = [cx - R - 10, y0 + 2, 2 * R + 20, clamp(R * 0.38, 34, 46)];                 // over the F: a low tank is read at the bottom
  } else {
    const top = clamp(V * 0.085, 44, 66), R = Math.min(U * 0.36, V * 0.168), cx = W / 2, cy = y0 + top + 6 + R, small = Math.min(62, (U - 2 * R) / 2 + R * 0.26);
    o.gauge = [cx, cy, R];
    o.place = [x0, y0, U / 2 - 28, top]; o.pause = [x1 - 46, y0, 46, 46]; o.lap = [cx - 20, y0, U / 2 - 34, top];
    o.speed = [x0, cy + R - small * 0.86, small + 12, small * 0.9]; o.look = [x1 - small, cy + R - small * 0.86, small, small * 0.9]; o.reset = [x1 - small, cy - R + 2, small, small * 0.8];
    const c0 = cy + R + 12, Vc = y1 - c0, half = W / 2 - 6, w = x1 - half - 12, ih = clamp(Vc * 0.17, 54, 84), bh = clamp(Vc * 0.25, 78, 124);
    o.item = [x1 - w, c0, w, ih]; o.brake = [x1 - w, c0 + ih + gap, w, bh];
    col = [x1 - w, c0 + ih + bh + gap * 2, w, y1 - c0 - ih - bh - gap * 2];
    const wr = Math.min(half * 0.62, Vc * 0.38); o.wheel = [half - wr - 2, c0 + Math.min(Vc * 0.60, Vc - wr), wr];
    o.steer = [0, c0 - 6, half, H - c0 + 6]; o.arrows = [x0, c0 + Vc * 0.22, half - x0 - 4, Vc * 0.62];
    o.strap = [cx - R + 2, cy - R + 2, 2 * R - 4, clamp(R * 0.38, 34, 48)];
  }
  if (manual) { const h = (col[3] - gap) * 0.46; o.boost = [col[0], col[1], col[2], h]; o.gas = [col[0], col[1] + h + gap, col[2], col[3] - gap - h]; }
  else o.boost = col;
  if (swap) {
    const shift = W - 2 * o.gauge[0]; o.gauge[0] += shift; o.wheel[0] = W - o.wheel[0];
    for (const k of ['speed', 'look', 'reset', 'strap']) o[k][0] += shift;
    for (const k of ['item', 'brake', 'boost', 'gas', 'steer', 'arrows', ...(wide ? ['pause', 'place'] : [])]) if (o[k]) o[k] = [W - o[k][0] - o[k][2], ...o[k].slice(1)];
  }
  const [ax, ay, aw, ah] = o.arrows; o.left = [ax, ay, (aw - gap) / 2, ah]; o.right = [ax + (aw + gap) / 2, ay, (aw - gap) / 2, ah];
  return o;
}
