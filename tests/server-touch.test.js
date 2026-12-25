// Thumbs on the phone's race screen: every order of fingers, palms, slides and turns of the phone, on a pretend touch screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createControls } from '../public/js/pad/controls.js';
import { raceLayout } from '../public/js/pad/layout.js';
import { BIT } from '../public/js/net/protocol.js';

let page = null;
globalThis.addEventListener = (...a) => page.addEventListener(...a);

function screen(W = 844, H = 390, o = {}) {
  page = new EventTarget(); globalThis.document = Object.assign(new EventTarget(), { hidden: false }); const root = Object.assign(new EventTarget(), { setPointerCapture() {} }), taps = [];
  const ctl = createControls(root, { tap: (id) => taps.push(id), edge() {} }), place = (w, h) => { const l = raceLayout(w, h, undefined, o); ctl.layout(l, { arrows: !!o.arrows, manual: !!o.manual }); return l; };
  const L = place(W, H); ctl.enable(true);
  const fire = (type, id, x, y) => root.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: id, clientX: x, clientY: y, buttons: type === 'pointerup' ? 0 : 1 }));
  return { ctl, L, taps, place, s: ctl.state, down: (...a) => fire('pointerdown', ...a), move: (...a) => fire('pointermove', ...a), up: (id) => fire('pointerup', id, 0, 0), mid: (id) => { const [x, y, w, h] = L[id]; return [x + w / 2, y + h / 2]; } };
}

test('both thumbs, in either order, and lifting one never lets go of the other', () => {
  for (const first of ['steer', 'boost']) {
    const p = screen(), press = { steer: () => { p.down(1, 150, 260); p.move(1, 200, 262); }, boost: () => p.down(2, ...p.mid('boost')) };
    press[first](); press[first === 'steer' ? 'boost' : 'steer'](); assert.ok(p.s.steer > 0.4); assert.equal(p.s.bits, BIT.BOOST);
    p.up(1); assert.equal(p.s.steer, 0); assert.equal(p.s.bits, BIT.BOOST);
    p.down(3, 150, 260); p.move(3, 100, 260); p.up(2); assert.ok(p.s.steer < -0.4); assert.equal(p.s.bits, 0);
  }
});

test('the steering thumb may cross the middle and the buttons; the boost thumb may slide off the edge of BOOST', () => {
  const p = screen(), [bx, by, bw, bh] = p.L.boost; p.down(1, 330, 300); for (let x = 340; x <= bx + 60; x += 20) p.move(1, x, 300);
  assert.equal(p.s.steer, 1); assert.equal(p.s.bits, 0); p.move(1, bx + 60, 300); p.move(1, bx + 60 - 72, 300); assert.equal(p.s.steer, 0, 'turning back always takes one thumb-width');
  p.down(2, ...p.mid('boost')); p.move(2, bx - 40, by + bh / 2); assert.equal(p.s.bits, BIT.BOOST); p.move(2, bx + bw / 2, by + bh + 60); assert.equal(p.s.bits, BIT.BOOST);
  p.move(2, ...p.mid('brake')); assert.equal(p.s.bits, BIT.BRAKE); p.move(2, p.mid('brake')[0], by - 5); assert.equal(p.s.bits, BIT.BRAKE | BIT.BOOST, 'on the seam both are held');
});

test('a palm that rests on the steering side does not steer and does not block the thumb', () => {
  const p = screen(); p.down(1, 20, 380); p.down(2, 180, 250); p.move(2, 230, 250); assert.ok(p.s.steer > 0.4); p.move(1, 22, 380); assert.ok(p.s.steer > 0.4); p.up(1); assert.ok(p.s.steer > 0.4);
  const q = screen(); q.down(1, 180, 250); q.move(1, 130, 250); q.down(2, 20, 380); assert.ok(q.s.steer < -0.4); q.up(1); assert.equal(q.s.steer, 0); q.move(2, 60, 380); assert.ok(q.s.steer > 0.2, 'whoever is left takes over');
});

test('everything on the steering half steers, also above the wheel', () => {
  for (const [W, H] of [[844, 390], [390, 844], [640, 300], [360, 560]]) { const p = screen(W, H), x = W * 0.25, y = p.L.steer[1] - 12; p.down(1, x, y); p.move(1, x + 45, y); assert.ok(p.s.steer > 0.3, `${W}x${H}`); }
});

test('an address bar that slides away keeps both thumbs; turning the phone starts afresh and picks up a thumb that moves', () => {
  const p = screen(); p.down(1, 150, 260); p.move(1, 200, 260); p.down(2, ...p.mid('boost')); const was = p.s.steer; p.place(844, 340); assert.equal(p.s.steer, was); assert.equal(p.s.bits, BIT.BOOST); p.move(1, 210, 260); assert.ok(p.s.steer > was);
  p.place(390, 844); assert.equal(p.s.steer, 0); assert.equal(p.s.bits, 0); p.move(1, 90, 700); p.move(1, 140, 700); assert.ok(p.s.steer > 0.4);
  page.dispatchEvent(new Event('blur')); assert.equal(p.s.steer, 0);
});

test('small buttons: item counts presses, reset and look are held, sliding from ITEM onto BRAKE brakes', () => {
  const p = screen(); p.down(1, ...p.mid('item')); p.up(1); p.down(1, ...p.mid('item')); assert.equal(p.s.item, 2); assert.deepEqual(p.taps, ['item', 'item']); p.move(1, ...p.mid('brake')); assert.equal(p.s.bits, BIT.BRAKE); p.up(1);
  p.down(1, ...p.mid('reset')); assert.equal(p.s.bits, BIT.RESET); p.up(1); assert.equal(p.s.bits, 0); p.down(1, ...p.mid('look')); assert.equal(p.s.bits, BIT.LOOK);
  p.down(5, ...p.mid('pause')); assert.equal(p.taps.at(-1), 'pause'); p.move(5, ...p.mid('boost')); assert.equal(p.s.bits, BIT.LOOK);
});

test('left-handed: steering on the right, buttons on the left, same directions', () => {
  for (const [W, H] of [[844, 390], [390, 844]]) { const p = screen(W, H, { swap: true }); p.down(1, W * 0.75, H * 0.75); p.move(1, W * 0.75 + 50, H * 0.75); assert.ok(p.s.steer > 0.4); p.down(2, ...p.mid('boost')); assert.ok(p.mid('boost')[0] < W / 2); assert.equal(p.s.bits, BIT.BOOST); }
});

test('arrows ramp to full lock and the pedal option works together with boost', () => {
  const p = screen(844, 390, { arrows: true, manual: true }); p.down(1, ...p.mid('left')); p.ctl.tick(0.06); assert.ok(Math.abs(p.s.steer + 0.5) < 0.01); p.ctl.tick(0.1); assert.equal(p.s.steer, -1); p.move(1, ...p.mid('right')); for (let i = 0; i < 20; i++) p.ctl.tick(0.016); assert.equal(p.s.steer, 1);
  assert.equal(p.s.bits, BIT.MANUAL); p.down(2, ...p.mid('gas')); assert.equal(p.s.bits, BIT.MANUAL | BIT.GAS); p.move(2, ...p.mid('boost')); assert.equal(p.s.bits, BIT.MANUAL | BIT.GAS | BIT.BOOST);
});
