// Pure input mapping: keyboard halves, gamepads, the digital steering ramp. No DOM, so it runs in Node tests.

// Read by event.code (layout and Caps Lock safe). Never Ctrl, Alt, Shift or Win: they trigger browser and Windows shortcuts.
export const KEYMAP = {
  kb1: { gas: 'KeyW', brake: 'KeyS', left: 'KeyA', right: 'KeyD', boost: 'Space', drift: 'KeyF', item: 'KeyG', look: 'KeyQ', reset: 'KeyR' },
  kb2: { gas: 'ArrowUp', brake: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', boost: 'Enter', drift: 'Slash', item: 'Period', look: 'Comma', reset: 'Backspace' },
};
export const KEY_LABELS = {
  kb1: { gas: 'W', brake: 'S', left: 'A', right: 'D', boost: 'SPACE', drift: 'F', item: 'G', look: 'Q', reset: 'R' },
  kb2: { gas: '\u2191', brake: '\u2193', left: '\u2190', right: '\u2192', boost: 'ENTER', drift: '/ ?', item: '. >', look: ', <', reset: 'BKSP' },
  pad: { gas: 'RT', brake: 'LT', left: 'STICK', right: '', boost: 'A', drift: 'RB', item: 'X', look: 'Y', reset: 'BACK' },
  ps: { gas: 'R2', brake: 'L2', left: 'STICK', right: '', boost: 'CROSS', drift: 'R1', item: 'SQUARE', look: 'TRIANGLE', reset: 'SHARE' },
  phone: { gas: 'REV', brake: 'BRAKE', left: 'LEFT THUMB', right: '', boost: 'BOOST', drift: 'BRAKE', item: 'ITEM', look: 'BACK', reset: 'RESET' },   // the words on the phone's own plates
};
/** Which gamepads carry PlayStation symbols, by index. createInputs() keeps it up to date. */
export const playstation = [false, false, false, false];
export const isPlayStation = (id = '') => /054c|dualsense|dualshock|playstation/i.test(id);
/** What is printed on the controls of a source: 'kb1' | 'kb2' | 'pad0'..'pad3' | 'phone'. */
export const labelsFor = (source) => KEY_LABELS[source] ?? (playstation[Number(String(source).slice(3))] ? KEY_LABELS.ps : KEY_LABELS.pad);
/** code -> [half, action] */
export const BINDINGS = new Map(Object.entries(KEYMAP).flatMap(([half, m]) => Object.entries(m).map(([action, code]) => [code, [half, action]])));

// Standard gamepad mapping (W3C): button indices.
export const PAD = { boost: 0, driftAlt: 1, item: 2, look: 3, drift: 5, brake: 6, gas: 7, reset: 8, pause: 9, up: 12, down: 13, left: 14, right: 15 };

export const STEER_IN = 0.14, STEER_OUT = 0.09;   // seconds from centre to full lock, and back
export const TAP = 0.25;                          // a gas press shorter than this is a tap (auto gas: coast on or off)
export const DEAD_ZONE = 0.12;

export const neutral = () => ({ throttle: 0, brake: 0, steer: 0, boost: false, drift: false, item: 0, look: false, reset: false, pitch: 0 });

/** State of one keyboard half. `item` only ever counts up: the sim fires when it changes. */
export const createHalf = () => ({ down: { gas: false, brake: false, left: false, right: false, boost: false, drift: false, item: false, look: false, reset: false }, item: 0, steer: 0, last: 0, armed: false, coast: false, gasAt: -1, wasCoast: false, tapReady: false });

export function press(half, action, now) {
  if (half.down[action]) return;                  // key repeat
  half.down[action] = true;
  if (action === 'item') half.item++;
  if (action === 'left') half.last = -1; else if (action === 'right') half.last = 1;
  if (action === 'gas') { half.gasAt = now; half.wasCoast = half.coast; half.coast = false; half.armed = true; }
}

export function release(half, action, now) {
  if (!half.down[action]) return;
  half.down[action] = false;
  if (action === 'gas' && !half.wasCoast && half.tapReady && now - half.gasAt <= TAP) half.coast = true;
  if (action === 'gas') half.tapReady = true;     // the very first press only starts the engine
}

/** Lets go of everything (window blur, race restart). Item counters survive, or the sim would see a press. Auto gas coasts until the next tap. */
export function releaseAll(half, disarm = false) {
  for (const k in half.down) half.down[k] = false;
  half.steer = 0; half.last = 0; half.coast = half.armed;
  if (disarm) { half.armed = false; half.coast = false; half.tapReady = false; }
}

/** Moves digital steering towards its target: fast in, faster back to centre. */
export function rampSteer(cur, target, dt) {
  if (cur * target < 0) cur = 0;                  // opposite lock starts from the centre, not from the far side
  const rate = Math.abs(target) > Math.abs(cur) ? dt / STEER_IN : dt / STEER_OUT;
  return cur < target ? Math.min(target, cur + rate) : Math.max(target, cur - rate);
}

export function stepHalf(half, dt) {
  const l = half.down.left, r = half.down.right, target = l && r ? half.last : r ? 1 : l ? -1 : 0;
  half.steer = rampSteer(half.steer, target, dt);
}

/**
 * Fills `out` from one half, or from both when a solo player may use either side (b may be null).
 * autoGas: throttle holds itself once the player has pressed gas for the first time (so the rocket start still works);
 * braking cuts it and a tap on gas toggles coasting.
 */
export function readKeys(out, a, b, autoGas) {
  const on = (k) => a.down[k] || (b !== null && b.down[k]);
  const brake = on('brake'), gas = on('gas'), auto = autoGas && ((a.armed && !a.coast) || (b !== null && b.armed && !b.coast));
  out.throttle = gas || (auto && !brake) ? 1 : 0;
  out.brake = brake ? 1 : 0;
  out.steer = Math.max(-1, Math.min(1, a.steer + (b !== null ? b.steer : 0)));
  out.boost = on('boost'); out.drift = on('drift'); out.look = on('look'); out.reset = on('reset');
  out.pitch = brake ? 1 : out.drift ? -1 : 0;     // in the air: brake lifts the nose, drift drops it
  return out;
}

/**
 * Item counter of one keyboard player. Presses are added up as they happen, so the number does not jump
 * (and fire an item) when the other half stops or starts belonging to somebody else. sum: { n, own, other }.
 */
export function tally(sum, own, other, merged) {
  sum.n += own.item - sum.own + (merged ? other.item - sum.other : 0); sum.own = own.item; sum.other = other.item;
  return sum.n;
}

/** Stick response: dead zone, then a soft curve so small corrections stay small. */
export function shapeAxis(v) {
  const a = Math.abs(v || 0); if (a <= DEAD_ZONE) return 0;
  return Math.sign(v) * Math.min(1, (a - DEAD_ZONE) / (0.97 - DEAD_ZONE)) ** 1.5;
}

// A half-pulled trigger already reports pressed = true, so the analogue value comes first.
const btn = (pad, i) => { const b = pad.buttons[i]; return b ? b.value || (b.pressed ? 1 : 0) : 0; };
export const padDown = (pad, i) => btn(pad, i) > 0.5;

/** mem: { item, steer, itemWas } kept per pad between polls. */
export function readPad(out, pad, mem, dt) {
  const gas = btn(pad, PAD.gas), brake = btn(pad, PAD.brake);
  out.throttle = gas > 0.04 ? gas : 0; out.brake = brake > 0.04 ? brake : 0;
  const dl = padDown(pad, PAD.left), dr = padDown(pad, PAD.right);
  mem.steer = rampSteer(mem.steer, dl === dr ? 0 : dr ? 1 : -1, dt);
  const stick = shapeAxis(pad.axes[0]);
  out.steer = Math.abs(stick) > Math.abs(mem.steer) ? stick : mem.steer;
  out.boost = padDown(pad, PAD.boost); out.drift = padDown(pad, PAD.drift) || padDown(pad, PAD.driftAlt);
  out.look = padDown(pad, PAD.look); out.reset = padDown(pad, PAD.reset);
  const it = padDown(pad, PAD.item); if (it && !mem.itemWas) mem.item++; mem.itemWas = it; out.item = mem.item;
  const y = shapeAxis(pad.axes[1]);
  out.pitch = y !== 0 ? y : (padDown(pad, PAD.down) ? 1 : 0) - (padDown(pad, PAD.up) ? 1 : 0);   // pull back = nose up
  return out;
}
