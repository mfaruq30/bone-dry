// The game server with real sockets: seats, codes, resume, relay, host-only control, path safety.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import WebSocket from 'ws';
import { startServer } from '../server/server.js';
import { sessionCode, sessionFile } from '../server/session.js';
import { CAR_IDS } from '../public/js/sim/cars.js';
import { packInput, readInput, newer, cleanName, tally, BIT, CLOSE } from '../public/js/net/protocol.js';

const CODE = 'K7QX2M';
const boot = (relay = {}, extra = {}) => startServer({ port: 0, bind: '127.0.0.1', code: CODE, lan: async () => [{ name: 'Wi-Fi', address: '192.168.1.50' }], relay: { beat: 40, ...relay }, ...extra });

// A socket that remembers everything it hears, so a test can wait for a message that already arrived.
function sock(g, path, { origin = `http://localhost:${g.port}`, host = `localhost:${g.port}` } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${g.port}${path}`, { origin, headers: { host } });
  ws.log = []; ws.bin = []; ws.waiting = [];
  ws.on('message', (d, bin) => { if (bin) ws.bin.push(Buffer.from(d)); else ws.log.push(JSON.parse(d)); for (const w of [...ws.waiting]) w(); });
  ws.on('error', () => {});
  ws.gone = new Promise((r) => ws.on('close', (c) => r(c)));
  ws.say = (m) => ws.send(typeof m === 'string' || Buffer.isBuffer(m) ? m : JSON.stringify(m));
  ws.until = (find, from = () => ws.log) => new Promise((resolve, reject) => {
    const t = setTimeout(() => { reject(new Error('timed out, heard: ' + JSON.stringify(ws.log.slice(-6)))); }, 2000);
    const look = () => { const hit = from().find(find); if (hit !== undefined) { clearTimeout(t); ws.waiting = ws.waiting.filter((w) => w !== look); resolve(hit); } };
    ws.waiting.push(look); look();
  });
  return ws;
}
const laptop = async (g) => { const ws = sock(g, '/ws/host'); await ws.until((m) => m.t === 'hi'); return ws; };
async function phone(g, hello = {}) {
  const ws = sock(g, '/ws/pad'); await once(ws, 'open');
  ws.say({ t: 'hello', code: CODE, name: 'DUSTY', ...hello });
  ws.you = await Promise.race([ws.until((m) => m.t === 'you'), ws.gone.then((c) => ({ closed: c }))]);
  return ws;
}
function packet(o = {}) {
  const b = Buffer.alloc(9);
  packInput(new DataView(b.buffer, b.byteOffset, 9), { bits: 0, seq: 1, steer: 0, item: 0, clock: 0, pitch: 0, ...o });
  return b;
}

test('a phone joins, gets the lowest free seat and the laptop hears about it', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g);
  assert.equal(h.log[0].code, CODE);
  assert.equal(h.log[0].urls[0].url, `http://192.168.1.50:${g.port}/j#${CODE}`);
  h.say({ t: 'local', slots: [0] });
  await new Promise((r) => setTimeout(r, 30));
  const p = await phone(g, { name: ' <b>Du$ty  Dan</b>!! long long ', carId: 'oxcart' });
  assert.equal(p.you.slot, 1);
  assert.equal(p.you.name, 'bDuty Danb l');
  assert.equal(p.you.host, true);
  const m = await h.until((x) => x.t === 'phones' && x.ev === 'join');
  assert.deepEqual(m.phones, [{ slot: 1, name: 'bDuty Danb l', connected: true, carId: 'oxcart', ready: false, again: false, racing: false }]);
  const q = await phone(g, { code: CODE.toLowerCase(), name: '' });
  assert.equal(q.you.slot, 2); assert.equal(q.you.name, 'P3');
});

test('the car, name and ready button reach the laptop; nonsense does not', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g), p = await phone(g);
  p.say({ t: 'car', id: 'blacklung' }); p.say({ t: 'car', id: 'constructor' }); p.say({ t: 'name', name: 'Rivet' }); p.say('{broken'); p.say('null'); p.say({ t: 'ready', on: true });
  const m = await h.until((x) => x.t === 'phones' && x.phones[0]?.ready);
  assert.deepEqual(m.phones[0], { slot: 0, name: 'Rivet', connected: true, carId: 'blacklung', ready: true, again: false, racing: false });
  p.say({ t: 'start' }); assert.deepEqual(await h.until((x) => x.t === 'ask'), { t: 'ask', slot: 0, what: 'start' });
});

test('a car name that is not a car becomes the default one, also names every object has', async (t) => {
  const g = await boot(); t.after(() => g.close());
  for (const carId of ['constructor', '__proto__', 'toString', 42, null, { id: 'oxcart' }]) { const p = await phone(g, { carId, name: 'ODD' }); assert.equal(p.you.carId, CAR_IDS[p.you.slot]); p.say({ t: 'car', id: carId }); p.say({ t: 'leave' }); p.close(); await p.gone; }
});

test('a wrong code is refused, and guessing locks the door', async (t) => {
  const g = await boot(); t.after(g.close);
  for (let i = 0; i < 5; i++) assert.equal((await phone(g, { code: 'AAAAAA' })).you.closed, CLOSE.CODE);
  assert.equal((await phone(g)).you.closed, CLOSE.LOCKED, 'the right code does not help a guesser either');
});

test('hello must come first and be a hello', async (t) => {
  const g = await boot(); t.after(g.close);
  for (const first of ['{"t":"ready","on":true}', 'x', 'null', packet()]) {
    const ws = sock(g, '/ws/pad'); await once(ws, 'open'); ws.say(first);
    assert.equal(await ws.gone, CLOSE.BAD);
  }
});

test('input is relayed as bytes, stamped with the real seat', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g); await phone(g); const p = await phone(g, { name: 'TWO' });
  p.say(packet({ bits: BIT.BOOST | BIT.LOOK, seq: 65535, steer: -0.5, item: 200, clock: 40000, pitch: 1 }));
  const b = await h.until(() => true, () => h.bin);
  const m = readInput(new DataView(b.buffer, b.byteOffset, b.length), {});
  assert.equal(m.slot, 1); assert.equal(m.bits, BIT.BOOST | BIT.LOOK); assert.equal(m.seq, 65535); assert.ok(Math.abs(m.steer + 0.5) < 0.01);
  assert.equal(m.item, 200); assert.equal(m.clock, 40000); assert.equal(m.pitch, 1);
  p.say(Buffer.from([1, 2, 3])); p.say(Buffer.from([7, 0, 0, 0, 0, 0, 0, 0, 0])); p.say(packet({ seq: 9 }));
  await h.until(() => h.bin.length >= 2, () => h.bin);
  assert.equal(h.bin.length, 2);
});

test('the fifth phone is told the grid is full, and a seat opens when somebody leaves', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g), all = [];
  for (let i = 0; i < 4; i++) all.push(await phone(g, { name: `N${i}` }));
  assert.deepEqual(all.map((p) => p.you.slot), [0, 1, 2, 3]);
  assert.equal((await phone(g)).you.closed, CLOSE.FULL);
  all[2].say({ t: 'leave' }); await h.until((m) => m.ev === 'leave' && m.slot === 2);
  assert.equal((await phone(g)).you.slot, 2);
});

test('drop and return: same seat, name and car, and the old tab is retired', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g), p = await phone(g, { name: 'GASKET' });
  p.say({ t: 'car', id: 'wishbone' }); p.say({ t: 'ready', on: true }); await h.until((m) => m.phones?.[0]?.ready);
  p.terminate();
  const drop = await h.until((m) => m.ev === 'drop'); assert.equal(drop.phones[0].connected, false);
  const q = await phone(g, { code: 'OLDONE', token: p.you.token, name: 'ignored' });
  assert.equal(q.you.slot, 0); assert.equal(q.you.name, 'GASKET'); assert.equal(q.you.carId, 'wishbone'); assert.equal(q.you.ready, true);
  await h.until((m) => m.ev === 'back' && m.phones[0].connected);
  const r = await phone(g, { token: p.you.token });
  assert.equal(r.you.slot, 0); assert.equal(await q.gone, CLOSE.REPLACED);
  await new Promise((s) => setTimeout(s, 40));
  assert.equal(h.log.filter((m) => m.ev === 'drop').length, 1);
});

test('a lobby seat is freed after a while, a race seat is kept', async (t) => {
  const g = await boot({ lobbyHold: 100 }); t.after(g.close);
  const h = await laptop(g), p = await phone(g);
  h.say({ t: 'phase', phase: 'race', data: { laps: 3 } });
  const ph = await p.until((m) => m.t === 'phase'); assert.equal(ph.racing, true); assert.equal(ph.data.laps, 3);
  p.terminate(); await h.until((m) => m.ev === 'drop');
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(h.log.some((m) => m.ev === 'leave'), false);
  const q = await phone(g, { name: 'LATE' }); assert.equal(q.you.slot, 1); assert.equal(q.you.phase, 'race'); assert.equal(q.you.racing, false);
  h.say({ t: 'phase', phase: 'lobby' });
  assert.equal((await h.until((m) => m.ev === 'leave')).slot, 0);
});

test('leaving in the middle of a race keeps the car: the same phone gets it back, and with a full grid the next friend takes over', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g), all = []; for (let i = 0; i < 4; i++) all.push(await phone(g, { name: `N${i}` }));
  h.say({ t: 'phase', phase: 'race', data: { laps: 3, slots: [0, 1, 2, 3] } }); await all[3].until((m) => m.t === 'phase');
  all[1].say({ t: 'leave' }); assert.equal(await all[1].gone, 1000);
  const d = await h.until((m) => m.ev === 'drop' && m.slot === 1); assert.equal(d.phones.length, 4); assert.equal(d.phones[1].connected, false);
  const back = await phone(g, { token: all[1].you.token }); assert.equal(back.you.slot, 1); assert.equal(back.you.racing, true);
  back.say({ t: 'leave' }); await back.gone; const friend = await phone(g, { name: 'FRIEND' }); assert.equal(friend.you.slot, 1); assert.equal(friend.you.racing, true);
  assert.equal((await phone(g)).you.closed, CLOSE.FULL);
  friend.say({ t: 'leave' }); await friend.gone; h.say({ t: 'phase', phase: 'results', data: {} }); assert.equal((await h.until((m) => m.ev === 'leave')).slot, 1);
});

test('after a server restart phones return to their own seats and cars, whoever is first', async (t) => {
  const g = await boot(); t.after(g.close); const h = await laptop(g);
  h.say({ t: 'phase', phase: 'race', data: { laps: 3, slots: [0, 1] } }); await new Promise((r) => setTimeout(r, 30));
  const b = await phone(g, { name: 'B', token: 'from-the-old-server', slot: 1 }), a = await phone(g, { name: 'A', slot: 0 }), c = await phone(g, { name: 'C', slot: 1 });
  assert.deepEqual([a, b, c].map((p) => [p.you.slot, p.you.racing]), [[0, true], [1, true], [2, false]]);
});

test('votes: only the drivers count, a phone that waits for the next race does not hold it up', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g), a = await phone(g), b = await phone(g); h.say({ t: 'phase', phase: 'race', data: { slots: [0, 1] } }); await b.until((m) => m.t === 'phase');
  const late = await phone(g, { name: 'LATE' }); assert.equal(late.you.racing, false);
  h.say({ t: 'phase', phase: 'results', data: {} }); await a.until((m) => m.phase === 'results'); a.say({ t: 'again', on: true });
  assert.deepEqual(await late.until((m) => m.t === 'votes'), { t: 'votes', votes: 1, of: 2 });
  b.say({ t: 'leave' }); assert.deepEqual(await a.until((m) => m.t === 'votes' && m.of === 1), { t: 'votes', votes: 1, of: 1 });
  const waiting = [{ connected: true, racing: false, again: false }, { connected: false, racing: true, again: false }]; assert.deepEqual(tally(waiting), { votes: 0, of: 1 }, 'when every driver is gone the waiting phones decide');
});

test('a phone that comes back learns whether the race is paused, and two phones pressing CARRY ON do not pause it again', async (t) => {
  const g = await boot(); t.after(g.close); const h = await laptop(g), p = await phone(g);
  h.say({ t: 'phase', phase: 'race', data: { slots: [0] } }); h.say({ t: 'fx', slot: 0, k: 'pause', d: { on: true } }); await p.until((m) => m.k === 'pause');
  const q = await phone(g, { token: p.you.token }); assert.equal(q.you.paused, true);
  q.say({ t: 'pause', on: true }); q.say({ t: 'pause', on: false }); await h.until((m) => m.t === 'ask'); await new Promise((r) => setTimeout(r, 30)); assert.equal(h.log.filter((m) => m.t === 'ask').length, 1);
  h.say({ t: 'phase', phase: 'race', data: { slots: [0] } }); await q.until((m) => m.t === 'phase'); assert.equal((await phone(g, { token: p.you.token })).you.paused, false, 'a restart ends the pause');
});

test('a silent phone is dropped', async (t) => {
  const g = await boot({ silentAfter: 120 }); t.after(g.close);
  const h = await laptop(g), p = await phone(g);
  p.pong = () => {}; p._receiver.removeAllListeners('ping');         // stop answering, like a phone in a pocket
  assert.equal((await h.until((m) => m.ev === 'drop')).slot, 0);
});

test('only the laptop page may steer the game', async (t) => {
  const g = await boot(); t.after(g.close);
  const a = await phone(g), b = await phone(g);
  for (const m of [{ t: 'kick', slot: 1 }, { t: 'hud', slot: 1, d: { v: 1 } }, { t: 'phase', phase: 'race' }, { t: 'fx', slot: 1, k: 'hit' }]) a.say(m);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(b.readyState, WebSocket.OPEN); assert.equal(b.log.some((m) => ['hud', 'phase', 'fx'].includes(m.t)), false);
  const bad = [{ origin: 'http://evil.example' }, { origin: `http://192.168.1.50:${g.port}`, host: `192.168.1.50:${g.port}` }, { host: 'evil.example' }];
  for (const o of bad) { const ws = sock(g, '/ws/host', o); await ws.gone; assert.equal(ws.log.length, 0); }
  const h = await laptop(g);
  h.say({ t: 'hud', slot: 1, d: { v: 88, t: 'kick' } }); assert.equal((await b.until((m) => m.t === 'hud')).v, 88);
  h.say({ t: 'fx', slot: 1, k: 'hit', d: { f: 9 } }); assert.deepEqual(await b.until((m) => m.t === 'fx'), { t: 'fx', k: 'hit', f: 9 });
  h.say({ t: 'kick', slot: 1 }); assert.equal(await b.gone, CLOSE.KICKED);
  assert.equal(a.log.some((m) => m.t === 'hud' || m.t === 'fx'), false);
});

test('sitting down at the keyboard moves the phone on that seat', async (t) => {
  const g = await boot(); t.after(g.close);
  const h = await laptop(g), p = await phone(g, { name: 'MOVER' });
  h.say({ t: 'local', slots: [0, 1] });
  assert.equal((await p.until((m) => m.t === 'slot')).slot, 2);
  assert.equal((await h.until((m) => m.ev === 'change' && m.phones[0]?.slot === 2)).phones[0].name, 'MOVER');
});

test('phones hear the server once a second, with their own clock back', async (t) => {
  const g = await boot(); t.after(g.close);
  const p = await phone(g); p.say(packet({ clock: 65530 }));
  const k = await p.until((m) => m.t === 'k' && m.e !== null);
  assert.ok(((k.e - 65530) & 0xffff) < 300);
});

test('flooding and oversized messages close the socket, two seconds of stalled Wi-Fi do not', async (t) => {
  const g = await boot(); t.after(g.close);
  const s = await phone(g); for (let i = 0; i < 180; i++) s.say(packet({ seq: i })); s.say({ t: 'ready', on: true }); await new Promise((r) => setTimeout(r, 60)); assert.equal(s.readyState, WebSocket.OPEN);
  const p = await phone(g); for (let i = 0; i < 500; i++) p.say(packet({ seq: i }));
  assert.equal(await p.gone, CLOSE.FAST);
  const q = await phone(g); q.say('x'.repeat(5000)); assert.equal(await q.gone, 1009);
});

// ---- files ----
const get = (g, path, { host = `localhost:${g.port}`, method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
  http.request({ port: g.port, host: '127.0.0.1', path, method, headers: { host, ...headers } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject).end();
});

test('files: right pages, right types, nothing outside the public folders', async (t) => {
  const g = await boot(); t.after(g.close);
  const pad = await get(g, '/j'); assert.equal(pad.status, 200); assert.match(pad.headers['content-type'], /text\/html/); assert.match(String(pad.body), /<title>BONE DRY/);
  assert.equal((await get(g, '/pad.html')).status, 200);
  const js = await get(g, '/js/config.js?v=1'); assert.equal(js.status, 200); assert.equal(js.headers['x-bone-dry'], '1');
  assert.equal((await get(g, '/js/config.js', { headers: { 'if-none-match': js.headers.etag } })).status, 304);
  assert.equal((await get(g, '/vendor/three/build/three.module.js', { method: 'HEAD' })).status, 200);
  assert.equal((await get(g, '/vendor/qrcode.mjs')).status, 200);
  const bad = ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/js/..%5c..%5cpackage.json', '/js/../../package.json', '/.git/config', '/%2egit/config', '/js/config.js%00.html',
    '/vendor/three/../../package.json', '/vendor/three/..%2f..%2fpackage.json', '/vendor/qrcode.mjs/../x.js', '/C:/Windows/win.ini', '/js', '/js/', '/%', '//etc/passwd', '/pad.html:stream', '/server/index.js', '/nope.js'];
  for (const p of bad) assert.equal((await get(g, p)).status, 404, p);
  assert.equal((await get(g, '/j', { method: 'POST' })).status, 405);
  assert.equal((await get(g, '/j', { host: 'evil.example' })).status, 421);
});

test('files: byte ranges, because iPhones insist on them for video', async (t) => {
  const g = await boot(); t.after(g.close);
  const all = await get(g, '/pad/awake.mp4'); assert.equal(all.status, 200); assert.equal(all.headers['content-type'], 'video/mp4');
  const n = all.body.length, some = await get(g, '/pad/awake.mp4', { headers: { range: 'bytes=0-1' } });
  assert.equal(some.status, 206); assert.equal(some.headers['content-range'], `bytes 0-1/${n}`); assert.deepEqual(some.body, all.body.subarray(0, 2));
  const tail = await get(g, '/pad/awake.mp4', { headers: { range: 'bytes=-5' } }); assert.deepEqual(tail.body, all.body.subarray(n - 5));
  assert.equal((await get(g, '/pad/awake.mp4', { headers: { range: `bytes=${n}-` } })).status, 416);
});

test('a typed address without a code, or with a slip, still opens the phone page', async (t) => {
  const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address; if (!lan) return t.skip('no network');
  const g = await startServer({ port: 0, code: CODE, lan: async () => [{ name: 'Wi-Fi', address: lan }] }); t.after(g.close);
  const from = (path) => new Promise((resolve, reject) => { http.get({ port: g.port, host: lan, path }, (res) => { res.resume(); resolve([res.statusCode, res.headers.location]); }).on('error', reject); });
  for (const path of ['/', '/J', '/join', '/?x=1']) assert.deepEqual(await from(path), [302, '/j'], path);
  assert.equal((await from('/j'))[0], 200); assert.equal((await from('/js/pad/app.js'))[0], 200); assert.equal((await from('/info.json'))[0], 404);
});

test('the join code survives a restart, for half a day', () => {
  const file = path.join(os.tmpdir(), `bone-dry-test-${process.pid}.json`), first = sessionCode(1, 1000, file), day = 24 * 3600_000;
  try { assert.match(first, /^[2-9A-HJKMNP-Z]{6}$/); assert.equal(sessionCode(1, 5000, file), first); assert.notEqual(sessionCode(1, day, file), first); fs.writeFileSync(file, '{broken'); assert.match(sessionCode(1, day, file), /^\w{6}$/); } finally { fs.unlinkSync(file); }
});

test('a busy port is reported, not hidden', async (t) => {
  const block = net.createServer().listen(0, '127.0.0.1'); await once(block, 'listening'); t.after(() => block.close());
  await assert.rejects(startServer({ port: block.address().port, bind: '127.0.0.1' }), { code: 'EADDRINUSE' });
});

test('helpers: sequence wrap and names', () => {
  assert.equal(newer(0, 65535), true); assert.equal(newer(65535, 0), false); assert.equal(newer(5, 5), false);
  assert.equal(cleanName('  Zoë  '), 'Zoë'); assert.equal(cleanName('<script>'), 'script'); assert.equal(cleanName(null), ''); assert.equal(cleanName({ toString: 1 }), ''); assert.equal(cleanName('مرزا 7'), 'مرزا 7');
});

test('the join code is kept in a folder only this user can write, not in the shared temp folder', () => {
  assert.equal(sessionFile(8377), path.join(os.homedir(), '.bone-dry', 'session-8377.json'));
});
