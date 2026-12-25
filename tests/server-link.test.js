// The laptop's phone link and the race feed, against the real server and a real phone socket.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WS from 'ws';
import { startServer } from '../server/server.js';
import { createPhoneLink } from '../public/js/net/host.js';
import { createPadFeed, padHud, padResults, verdict } from '../public/js/net/feed.js';
import { packInput, BIT } from '../public/js/net/protocol.js';
import { raceLayout } from '../public/js/pad/layout.js';
import { steerFrom, heldAt } from '../public/js/pad/controls.js';
import { terminalQr } from '../server/console.js';
import qrcode from 'qrcode-generator';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 2000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out: ' + f); await wait(5); } };

async function bench(t) {
  const g = await startServer({ port: 0, bind: '127.0.0.1', code: 'K7QX2M', lan: async () => [{ name: 'Wi-Fi', address: '192.168.1.50' }] });
  globalThis.location = { host: `localhost:${g.port}` };
  globalThis.fetch = async () => ({ headers: new Map([['x-bone-dry', '1']]) });
  globalThis.WebSocket = class extends WS { constructor(u) { super(u, { origin: `http://localhost:${g.port}` }); this.on('error', () => {}); } };
  const link = createPhoneLink(); t.after(async () => { link.close(); await g.close(); });
  await until(() => link.code);
  const phone = async (hello = {}) => {
    const ws = new WS(`ws://localhost:${g.port}/ws/pad`, { origin: `http://localhost:${g.port}` }); ws.log = []; ws.seq = 0; ws.on('message', (d) => ws.log.push(JSON.parse(d))); await once(ws, 'open');
    ws.send(JSON.stringify({ t: 'hello', code: 'K7QX2M', name: 'DUSTY', ...hello })); await until(() => ws.log.some((m) => m.t === 'you'));
    ws.press = (o) => { const b = Buffer.alloc(9); packInput(new DataView(b.buffer, b.byteOffset, 9), { bits: 0, seq: ++ws.seq, steer: 0, item: 0, clock: 0, pitch: 0, ...o }); ws.send(b); };
    ws.hold = (o) => { clearInterval(ws.timer); if (o) { ws.press(o); ws.timer = setInterval(() => ws.press(o), 30); } }; t.after(() => { clearInterval(ws.timer); ws.terminate(); }); return ws;
  };
  return { g, link, phone };
}

test('phones appear on the link with their events, and input comes back in the contract shape', async (t) => {
  const { link, phone } = await bench(t), seen = [];
  for (const e of ['join', 'leave', 'start', 'pause']) link.on(e, (d) => seen.push([e, d.slot, d.name]));
  assert.equal(link.code, 'K7QX2M'); assert.match(link.urls[0].url, /^http:\/\/192\.168\.1\.50:\d+\/j#K7QX2M$/); assert.equal(link.input(0), null);
  const p = await phone(); await until(() => link.phones.length); assert.deepEqual(link.phones[0], { slot: 0, name: 'DUSTY', connected: true, carId: 'kingsnake', ready: false, again: false, racing: false });
  p.hold({ steer: 0.5, bits: BIT.BOOST }); await wait(60); let i; for (let k = 0; k < 40; k++) { i = link.input(0); await wait(5); }
  assert.deepEqual(Object.keys(i).sort(), ['away', 'boost', 'brake', 'drift', 'item', 'look', 'pitch', 'reset', 'steer', 'throttle']);
  assert.ok(Math.abs(i.steer - 0.5) < 0.02); assert.equal(i.boost, true); assert.equal(i.throttle, 1); assert.equal(i.away, false); assert.equal(link.input(1), null);
  p.send('{"t":"start"}'); p.send('{"t":"pause"}'); p.send('{"t":"leave"}'); await until(() => seen.length === 4);
  assert.deepEqual(seen, [['join', 0, 'DUSTY'], ['start', 0, undefined], ['pause', 0, undefined], ['leave', 0, 'DUSTY']]); assert.equal(link.input(0), null);
});

test('one pedal: brake on the straight, drift in a corner, always brake when slow or beside a pump', async (t) => {
  const { link, phone } = await bench(t), p = await phone(); await until(() => link.phones.length);
  const read = async (o) => { p.hold({ bits: BIT.BRAKE, ...o }); await wait(50); link.input(0); await wait(10); return { ...link.input(0) }; };
  link.sendHud(0, { s: 'go', v: 160 });
  let i = await read({ steer: 0 }); assert.equal(i.brake, 1); assert.equal(i.drift, false); assert.equal(i.throttle, 0);
  i = await read({ steer: 0.6 }); assert.equal(i.drift, true); assert.equal(i.brake, 0); assert.equal(i.throttle, 1);
  i = await read({ steer: -0.05 }); assert.equal(i.drift, true, 'counter-steering through the middle keeps the drift');
  for (let k = 0; k < 40; k++) { i = link.input(0); await wait(10); } assert.equal(i.drift, false); assert.equal(i.brake, 1);
  link.sendHud(0, { s: 'bay', v: 70 }); i = await read({ steer: 0.8 }); assert.equal(i.drift, false); assert.equal(i.brake, 1);
  link.sendHud(0, { s: 'go', v: 20 }); i = await read({ steer: 0.8 }); assert.equal(i.drift, false); assert.equal(i.brake, 1);
  p.hold({ bits: BIT.MANUAL }); await wait(50); assert.equal(link.input(0).throttle, 0); p.hold({ bits: BIT.MANUAL | BIT.GAS }); await wait(50); assert.equal(link.input(0).throttle, 1);
});

test('countdown: the big button revs, and that same press does not become a boost', async (t) => {
  const { link, phone } = await bench(t), p = await phone(); await until(() => link.phones.length);
  p.hold({}); await wait(40); link.raceTime = -2; assert.equal(link.input(0).throttle, 0);
  p.hold({ bits: BIT.BOOST }); await wait(40); let i = link.input(0); assert.equal(i.throttle, 1); assert.equal(i.boost, false);
  link.raceTime = 0.1; i = link.input(0); assert.equal(i.throttle, 1); assert.equal(i.boost, false);
  p.hold({}); await wait(40); link.input(0); p.hold({ bits: BIT.BOOST }); await wait(40); assert.equal(link.input(0).boost, true);
});

test('taps are counted, old packets are ignored, silence hands the car over', async (t) => {
  const { link, phone } = await bench(t), p = await phone(); await until(() => link.phones.length);
  p.press({ item: 254 }); await wait(30); assert.equal(link.input(0).item, 0);
  p.press({ item: 255 }); p.press({ item: 0 }); p.press({ item: 1, bits: BIT.RESET }); await wait(30); let i = link.input(0); assert.equal(i.item, 3); assert.equal(i.reset, true);
  p.press({ item: 1 }); await wait(30); assert.equal(link.input(0).reset, false);
  p.press({ steer: 1, item: 1, bits: BIT.BOOST }); p.seq -= 3; p.press({ steer: -1, item: 1 }); await wait(30); link.input(0); await wait(60); assert.ok(link.input(0).steer > 0.7);
  await wait(100); assert.equal(link.input(0).boost, true, 'one lost packet does not cut the boost'); await wait(250); assert.equal(link.input(0).boost, false); await wait(400); link.input(0); await wait(100); i = link.input(0); assert.ok(Math.abs(i.steer) < 0.2); assert.equal(i.away, false);
  await wait(1400); i = link.input(0); assert.equal(i.away, true); assert.ok(i.throttle < 1);
  const items = i.item; p.seq = 0; p.press({ item: 0 }); await wait(30); assert.equal(link.input(0).item, items, 'a page that reloaded counts from zero again, and that is not a press');
});

const car = (o = {}) => ({ i: 0, id: 'kingsnake', human: 0, name: 'DUSTY', fuel: 30, tank: 60, speed: 40, pos: 2, lap: 1, item: null, drift: 0, driftTier: 0, grounded: true, limping: false, pumping: false, station: -1, respawn: 0, spin: 0, wrongWay: false, finished: false, finishTime: 0, bestLap: 0, boosting: false, needNext: 12, needFinish: 90, nextPump: { station: 1, dist: 412.4 },
  stats: { boostTime: 20, pumpTime: 4, stops: 1, burned: 80, topSpeed: 60 }, ...o });

test('the race feed drives the phone: race screen, gauge, effects, result card, votes', async (t) => {
  const { link, phone } = await bench(t), a = await phone(), b = await phone({ name: 'LATE' }); await until(() => link.phones.length === 2);
  const race = { time: -3, laps: 3, phase: 'countdown', order: [1, 0], cars: [car(), car({ i: 1, human: -1, pos: 1, name: 'CAMEL', finished: true, finishTime: 200 })] }, feed = createPadFeed(link);
  feed.start(race); await until(() => b.log.some((m) => m.t === 'phase')); assert.equal(a.log.find((m) => m.t === 'phase').racing, true); assert.equal(b.log.find((m) => m.t === 'phase').racing, false);
  feed.frame(race); await until(() => a.log.some((m) => m.t === 'hud')); const h = a.log.find((m) => m.t === 'hud'); assert.equal(h.s, 'cd'); assert.equal(h.f, 0.5); assert.equal(h.n1, 0.2); assert.equal(h.v, 144); assert.equal(h.np, 412); assert.equal(b.log.some((m) => m.t === 'hud'), false);
  feed.event({ t: 'count', n: 2 }, race); feed.event({ t: 'hit', car: 0, force: 12.4, with: 'wall' }, race); feed.event({ t: 'hit', car: 1, force: 9 }, race); await until(() => a.log.filter((m) => m.t === 'fx').length === 2);
  assert.deepEqual(a.log.filter((m) => m.t === 'fx'), [{ t: 'fx', k: 'count', n: 2 }, { t: 'fx', k: 'hit', f: 12 }]);
  let vote = null; link.on('again', (v) => { vote = v; }); Object.assign(race.cars[0], { finished: true, finishTime: 203.4 }); feed.event({ t: 'over' }, race);
  await until(() => a.log.some((m) => m.phase === 'results')); const r = a.log.find((m) => m.phase === 'results').data; assert.equal(r.rows[0].time, 203.4); assert.equal(r.winner.name, 'CAMEL'); assert.ok(r.rows[0].why.length > 10);
  a.send('{"t":"again","on":true}'); await until(() => vote); assert.deepEqual(vote, { slot: 0, votes: 1, of: 1 }); await until(() => b.log.some((m) => m.votes)); assert.deepEqual(b.log.find((m) => m.votes), { t: 'votes', votes: 1, of: 1 });
});

test('phone screen states follow the car', () => {
  const race = { time: 5, laps: 3, cars: [1, 2] }, s = (o) => padHud(car(o), race).s;
  assert.equal(s({}), 'go'); assert.equal(s({ station: 2 }), 'bay'); assert.equal(s({ station: 2, pumping: true }), 'pump'); assert.equal(s({ station: 2, pumping: true, fuel: 60 }), 'full'); assert.equal(s({ station: 2, fuel: 60 }), 'go');
  assert.equal(s({ fuel: 0, limping: true }), 'dry'); assert.equal(s({ respawn: 1 }), 'tow'); assert.equal(s({ wrongWay: true }), 'wrong'); assert.equal(s({ finished: true }), 'fin');
  assert.equal(padHud(car({ needNext: Infinity, needFinish: undefined }), race).n1, null);
  const win = car({ stats: { boostTime: 10, pumpTime: 2, stops: 1 }, finished: true }); assert.match(verdict(car({ finished: true, stats: { boostTime: 31, pumpTime: 9, stops: 3 } }), win), /gave it back: 3 stops, 9 s/); assert.match(verdict(win, win), /1 stop /); assert.equal(padResults({ order: [0], cars: [win], }).rows.length, 1);
});

test('every phone size: buttons are big, on screen, clear of the notch and never overlap', () => {
  const notch = { l: 47, r: 47, t: 0, b: 21 }, tall = { l: 0, r: 0, t: 47, b: 34 }, none = { l: 0, r: 0, t: 0, b: 0 };
  for (const [W, H, safe] of [[844, 390, notch], [932, 430, { ...notch, l: 59, r: 59 }], [667, 375, none], [640, 360, none], [740, 360, none], [915, 412, none], [390, 844, tall], [430, 932, tall], [360, 640, none], [375, 667, none], [412, 915, none], [320, 568, none]]) for (const manual of [false, true]) for (const swap of [false, true]) {
    const o = raceLayout(W, H, safe, { manual, swap }), keys = ['boost', 'brake', 'item', 'look', 'reset', 'pause', ...(manual ? ['gas'] : [])], at = `${W}x${H}${manual ? ' manual' : ''}${swap ? ' left-handed' : ''}`; assert.equal(o.boost[0] < W / 2, swap); assert.equal(o.wheel[0] > W / 2, swap); assert.ok(o.left[0] < o.right[0]);
    for (const k of keys) { const [x, y, w, h] = o[k]; assert.ok(x >= safe.l && y >= safe.t && x + w <= W - safe.r + 0.5 && y + h <= H + 0.5, `${k} is on screen at ${at}: ${o[k]}`); assert.ok(w >= 40 && h >= 40, `${k} is big enough at ${at}: ${w} x ${h}`); }
    for (const a of keys) for (const b of keys) if (a < b) { const [x, y, w, h] = o[a], [u, v, p, q] = o[b]; assert.ok(x + w <= u + 0.5 || u + p <= x + 0.5 || y + h <= v + 0.5 || v + q <= y + 0.5, `${a} and ${b} overlap at ${at}`); }
    const [gx, gy, r] = o.gauge; assert.ok(r >= 74, `gauge radius ${r} at ${at}`); assert.ok(gx - r >= 0 && gy - r >= 0 && gx + r <= W); if (!manual) assert.ok(o.boost[2] * o.boost[3] > W * H * 0.09, `boost is huge at ${at}`);
  }
});

test('thumbs: relative steering, following centre, seam and nearest button', () => {
  assert.deepEqual(steerFrom(100, 102), [100, 0]); assert.equal(steerFrom(100, 172)[1], 1); assert.ok(Math.abs(steerFrom(100, 138)[1] - 0.35) < 0.05);
  const [origin, full] = steerFrom(100, 300); assert.equal(origin, 228); assert.equal(full, 1); assert.equal(steerFrom(origin, 228)[1], 0); assert.equal(steerFrom(origin, 156)[1], -1);
  const r = { boost: [100, 110, 200, 200], brake: [100, 0, 200, 100] }; assert.deepEqual(heldAt(r, 200, 200), ['boost']); assert.deepEqual(heldAt(r, 200, 105), ['boost', 'brake']); assert.deepEqual(heldAt(r, 60, 250), ['boost']); assert.deepEqual(heldAt(r, 10, 600), []);
});

test('the QR code in the terminal is the QR code of the phone address', () => {
  const url = 'http://192.168.1.50:8377/j#K7QX2M', q = qrcode(0, 'M'); q.addData(url); q.make(); const n = q.getModuleCount(), rows = terminalQr(url, '').split('\n');
  assert.equal(n, 29); for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const ch = rows[(r + 2) >> 1][c + 2], light = (r & 1 ? '█▄' : '█▀').includes(ch); assert.equal(!light, q.isDark(r, c), `${r},${c}`); }
});
