import test from 'node:test';
import assert from 'node:assert/strict';
import { BINDINGS, KEYMAP, KEY_LABELS, PAD, STEER_IN, STEER_OUT, createHalf, neutral, press, rampSteer, readKeys, readPad, release, releaseAll, shapeAxis, stepHalf, tally } from '../public/js/input/mapping.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} is not near ${b}`);
const pad = (over = {}) => ({ axes: over.axes ?? [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ value: over.b?.[i] ?? 0, pressed: (over.b?.[i] ?? 0) > 0.5 })) });
const padMem = () => ({ item: 0, steer: 0, itemWas: false });

test('no modifier or browser key is ever bound, and no key is bound twice', () => {
  for (const code of BINDINGS.keys()) assert.doesNotMatch(code, /Control|Alt|Shift|Meta|Escape|Tab|^F\d/);
  assert.equal(BINDINGS.size, Object.keys(KEYMAP.kb1).length + Object.keys(KEYMAP.kb2).length);
  for (const half of ['kb1', 'kb2']) assert.deepEqual(Object.keys(KEY_LABELS[half]), Object.keys(KEYMAP[half]));
});

test('steering ramps to full lock in 0.14 s and back in 0.09 s at any frame rate', () => {
  for (const hz of [30, 60, 144]) {
    let s = 0, t = 0; while (s < 1) { s = rampSteer(s, 1, 1 / hz); t += 1 / hz; }
    assert.ok(t >= STEER_IN - 1e-9 && t <= STEER_IN + 1.01 / hz, `in ${t}`);
    t = 0; while (s > 0) { s = rampSteer(s, 0, 1 / hz); t += 1 / hz; }
    assert.ok(t >= STEER_OUT - 1e-9 && t <= STEER_OUT + 1.01 / hz, `out ${t}`);
  }
});

test('flicking to the other side starts from the centre', () => { near(rampSteer(1, -1, 0.014), -0.1); });

test('with both arrows held the last one pressed wins', () => {
  const h = createHalf(); press(h, 'left', 0); press(h, 'right', 0.1); stepHalf(h, 1); assert.equal(h.steer, 1);
  release(h, 'right', 0.2); stepHalf(h, 1); assert.equal(h.steer, -1);
});

test('right is positive, and key repeat does not fire the item twice', () => {
  const h = createHalf(), o = neutral(); press(h, 'right', 0); press(h, 'item', 0); press(h, 'item', 0.03); stepHalf(h, 1);
  readKeys(o, h, null, false); assert.equal(o.steer, 1); assert.equal(h.item, 1);
  release(h, 'item', 0.1); press(h, 'item', 0.2); assert.equal(h.item, 2);
});

test('blur releases the keys but keeps the item counter', () => {
  const h = createHalf(), o = neutral(); press(h, 'gas', 0); press(h, 'left', 0); press(h, 'item', 0); stepHalf(h, 1); releaseAll(h);
  readKeys(o, h, null, false); assert.equal(o.throttle, 0); assert.equal(o.steer, 0);
  releaseAll(h, true); assert.equal(h.item, 1);
});

test('the item counter never jumps when the second player joins or leaves the keyboard', () => {
  const a = createHalf(), b = createHalf(), sum = { n: 0, own: 0, other: 0 }, hit = (h, t) => { press(h, 'item', t); release(h, 'item', t + 0.05); };
  hit(a, 0); hit(b, 1); assert.equal(tally(sum, a, b, true), 2);
  assert.equal(tally(sum, a, b, false), 2); hit(b, 2); assert.equal(tally(sum, a, b, false), 2);
  assert.equal(tally(sum, a, b, true), 2); hit(a, 3); assert.equal(tally(sum, a, b, true), 3);
});

test('auto gas does not drive away after the window loses focus', () => {
  const h = createHalf(), o = neutral(); press(h, 'gas', 0); release(h, 'gas', 0.1); releaseAll(h);
  assert.equal(readKeys(o, h, null, true).throttle, 0); press(h, 'gas', 5); release(h, 'gas', 5.1); assert.equal(readKeys(o, h, null, true).throttle, 1);
});

test('a solo player may use either half, and opposite keys cancel', () => {
  const a = createHalf(), b = createHalf(), o = neutral(); press(b, 'gas', 0); press(b, 'boost', 0); press(a, 'left', 0); stepHalf(a, 1); stepHalf(b, 1);
  readKeys(o, a, b, false); assert.equal(o.throttle, 1); assert.equal(o.boost, true); assert.equal(o.steer, -1);
  press(b, 'right', 0); stepHalf(b, 1); assert.equal(readKeys(o, a, b, false).steer, 0);
  assert.equal(readKeys(o, a, null, false).throttle, 0);
});

test('auto gas waits for the first press, so the rocket start still has to be timed', () => {
  const h = createHalf(), o = neutral(); assert.equal(readKeys(o, h, null, true).throttle, 0);
  press(h, 'gas', 5); release(h, 'gas', 5.1); assert.equal(readKeys(o, h, null, true).throttle, 1);
});

test('auto gas: brake cuts the throttle, a tap coasts, another tap drives, a long press does not coast', () => {
  const h = createHalf(), o = neutral(), thr = () => readKeys(o, h, null, true).throttle, tap = (t, len) => { press(h, 'gas', t); release(h, 'gas', t + len); };
  tap(0, 0.1); assert.equal(thr(), 1);
  press(h, 'brake', 1); assert.equal(thr(), 0); assert.equal(o.brake, 1); release(h, 'brake', 2); assert.equal(thr(), 1);
  tap(3, 0.1); assert.equal(thr(), 0);
  tap(4, 0.1); assert.equal(thr(), 1);
  tap(5, 0.8); assert.equal(thr(), 1);
  tap(6, 0.1); releaseAll(h, true); assert.equal(thr(), 0); tap(7, 0.1); assert.equal(thr(), 1);
});

test('without auto gas the throttle follows the key', () => {
  const h = createHalf(), o = neutral(); press(h, 'gas', 0); release(h, 'gas', 0.1); assert.equal(readKeys(o, h, null, false).throttle, 0);
});

test('stick: dead zone, sign, full lock before the edge', () => {
  assert.equal(shapeAxis(0.1), 0); assert.equal(shapeAxis(undefined), 0); assert.equal(shapeAxis(1), 1); assert.equal(shapeAxis(-0.98), -1);
  assert.ok(shapeAxis(0.5) > 0.2 && shapeAxis(0.5) < 0.4); near(shapeAxis(-0.5), -shapeAxis(0.5));
});

test('gamepad: triggers, buttons, item counter, D-pad fallback', () => {
  const m = padMem(), o = neutral();
  readPad(o, pad({ axes: [0.6, 0.9], b: { [PAD.gas]: 0.7, [PAD.brake]: 0.02, [PAD.boost]: 1, [PAD.driftAlt]: 1, [PAD.item]: 1 } }), m, 0.016);
  near(o.throttle, 0.7); assert.equal(o.brake, 0); assert.equal(o.boost, true); assert.equal(o.drift, true); assert.equal(o.item, 1); assert.ok(o.steer > 0.3); assert.ok(o.pitch > 0.8);
  readPad(o, pad({ b: { [PAD.item]: 1 } }), m, 0.016); assert.equal(o.item, 1);
  readPad(o, pad(), m, 0.016); readPad(o, pad({ b: { [PAD.item]: 1 } }), m, 0.016); assert.equal(o.item, 2);
  for (let i = 0; i < 20; i++) readPad(o, pad({ b: { [PAD.left]: 1 } }), m, 0.016);
  assert.equal(o.steer, -1);
});
