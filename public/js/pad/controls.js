// Thumbs to numbers. Steering is relative: wherever a thumb lands is its centre, RANGE is full lock, and the centre
// follows a thumb that goes further, so turning back always takes the same travel. Buttons on the other side can be
// slid between, and a thumb resting on the seam of two holds both. A palm on the steering side does no harm: the
// finger that is turned furthest steers.
import { BIT } from '../net/protocol.js';

const RANGE = 72, DEAD = 4, PITCH_RANGE = 80, PITCH_DEAD = 20, SEAM = 14, SNAP = 70, ARROW_TIME = 0.12;
const HOLD = { boost: BIT.BOOST, brake: BIT.BRAKE, gas: BIT.GAS, look: BIT.LOOK, reset: BIT.RESET };

/** [new centre, -1..1] for a thumb at x that started at `origin`. */
export function steerFrom(origin, x, range = RANGE) {
  let dx = x - origin;
  if (Math.abs(dx) > range) { origin = x - Math.sign(dx) * range; dx = x - origin; }
  const m = Math.max(0, Math.abs(dx) - DEAD) / (range - DEAD);
  return [origin, Math.sign(dx) * (0.6 * m + 0.4 * m ** 3)];
}
const gapTo = ([x, y, w, h], px, py) => Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - h));

/** Which held buttons a thumb at (x, y) presses: all within the seam, else the nearest one close by. */
export function heldAt(rects, x, y) {
  let best = null, dist = SNAP; const out = [];
  for (const id in rects) { const d = gapTo(rects[id], x, y); if (d <= SEAM) out.push(id); if (d < dist) { dist = d; best = id; } }
  return out.length ? out : best ? [best] : [];
}

/**
 * `on.tap(id)` fires for item and pause; `on.edge()` whenever a button changed and the packet should go out at once.
 * state: { bits, steer, pitch, item, range, thumb: { x, y, ox, oy } | null, down: Set of button ids }
 */
export function createControls(root, on) {
  const state = { bits: 0, steer: 0, pitch: 0, item: 0, range: RANGE, thumb: null, down: new Set() };
  const fingers = new Map();                                          // pointerId -> { kind: 'steer' | 'hold' | 'arrow' | 'fixed', ids, x, y, and for steer: ox, oy, value, pitch }
  let rects = null, holds = {}, arrows = false, manual = false, shape = '', enabled = false, grounded = true;

  /** New places for everything. Thumbs that are down stay down: an address bar that slides away must not let go of the wheel. */
  function layout(l, o) {
    rects = l; ({ arrows, manual } = o); state.range = Math.min(RANGE, Math.min(l.W, l.H) * 0.2);       // a phone set to big text has fewer, larger pixels
    holds = { boost: l.boost, brake: l.brake, ...(manual && { gas: l.gas }) };
    const next = [l.wide, arrows, manual, l.steer[0]].join(); if (next !== shape) { shape = next; return releaseAll(); }
    for (const f of fingers.values()) if (f.kind === 'hold') f.ids = heldAt(holds, f.x, f.y);
    press();
  }
  function press() {
    const down = new Set(); for (const f of fingers.values()) for (const id of f.ids) down.add(id);
    let bits = manual ? BIT.MANUAL : 0; for (const id of down) bits |= HOLD[id] ?? 0;
    if (manual && down.has('boost')) bits |= BIT.GAS;                 // boost sits on top of the gas pedal
    const changed = bits !== state.bits || down.size !== state.down.size; state.bits = bits; state.down = down;
    if (changed) on.edge(down);
  }
  function steer() {
    let best = state.thumb && [...fingers.values()].includes(state.thumb) ? state.thumb : null;
    for (const f of fingers.values()) if (f.kind === 'steer' && (!best || Math.abs(f.value) > Math.abs(best.value) + 0.05)) best = f;
    state.thumb = best; state.steer = best?.value ?? 0; state.pitch = best?.pitch ?? 0;
  }
  const side = (x, y) => (gapTo(rects.left, x, y) <= gapTo(rects.right, x, y) ? 'left' : 'right');
  /** A thumb that is not on a small button: it steers on one half of the screen and holds the big buttons on the other. */
  function rest(id, x, y) {
    const [sx, sy, sw] = rects.steer, ids = heldAt(holds, x, y), steers = x >= sx && x < sx + sw && (y >= sy || !ids.length);
    if (steers && arrows) fingers.set(id, { kind: 'arrow', ids: [side(x, y)], x, y });
    else if (steers) { fingers.set(id, { kind: 'steer', ids: [], x, y, ox: x, oy: y, value: 0, pitch: 0 }); return steer(); }
    else fingers.set(id, { kind: 'hold', ids, x, y });
    press();
  }
  function down(e) {
    if (!enabled || !rects) return;
    const x = e.clientX, y = e.clientY, near = (id, m) => gapTo(rects[id], x, y) <= m;
    for (const id of ['pause', 'item']) if (near(id, id === 'item' ? 8 : 4)) {
      fingers.set(e.pointerId, { kind: 'fixed', ids: [id], x, y }); if (id === 'item') state.item++;
      press(); on.tap(id); return on.edge(state.down);
    }
    for (const id of ['look', 'reset']) if (near(id, 4)) { fingers.set(e.pointerId, { kind: 'fixed', ids: [id], x, y }); return press(); }
    rest(e.pointerId, x, y);
  }
  function move(e) {
    const f = fingers.get(e.pointerId), x = e.clientX, y = e.clientY;
    if (!f) { if (enabled && rects && e.buttons & 1) rest(e.pointerId, x, y); return; }       // was down before the screen was ready for it, or survived a turn of the phone
    f.x = x; f.y = y;
    if (f.kind === 'steer') {
      [f.ox, f.value] = steerFrom(f.ox, x, state.range);
      const up = f.oy - y; f.pitch = Math.sign(up) * Math.min(1, Math.max(0, Math.abs(up) - PITCH_DEAD) / (PITCH_RANGE - PITCH_DEAD)); steer();
    } else if (f.kind === 'hold') { f.ids = heldAt(holds, x, y); press(); }
    else if (f.kind === 'arrow') { f.ids = [side(x, y)]; press(); }
    else if (f.ids[0] !== 'pause' && Object.values(holds).some((r) => !gapTo(r, x, y))) { f.kind = 'hold'; f.ids = heldAt(holds, x, y); press(); }      // slid from a small button onto a big one
  }
  function up(e) {
    const f = fingers.get(e.pointerId); if (!f) return;
    fingers.delete(e.pointerId);
    if (f.kind === 'steer') { steer(); on.edge(state.down); }
    press();
  }
  function releaseAll() { fingers.clear(); steer(); press(); }

  root.addEventListener('pointerdown', (e) => { if (!enabled) return; e.preventDefault(); try { root.setPointerCapture(e.pointerId); } catch { /* the touch already ended */ } down(e); });
  root.addEventListener('pointermove', move);
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(t, up);
  root.addEventListener('touchstart', (e) => { if (enabled && e.cancelable) e.preventDefault(); }, { passive: false });   // iOS: no double-tap zoom, no magnifier, no swipe back from the edge
  addEventListener('blur', releaseAll); addEventListener('pagehide', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

  return {
    state, layout,
    enable(v) { enabled = v; if (!v) releaseAll(); },
    ground(v) { grounded = v; },
    /** Per frame: arrow keys ramp to full lock, and the neutral height for tipping the car follows the thumb while on the ground. */
    tick(dt) {
      if (arrows) { const want = (state.down.has('right') ? 1 : 0) - (state.down.has('left') ? 1 : 0), d = want - state.steer; state.steer += Math.sign(d) * Math.min(Math.abs(d), dt / ARROW_TIME); }
      const t = state.thumb; if (t && grounded) { t.oy += (t.y - t.oy) * (1 - Math.exp(-dt / 0.35)); state.pitch = t.pitch *= Math.exp(-dt / 0.1); }
    },
  };
}
