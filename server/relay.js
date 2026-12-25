// Seats, phones and the laptop page. The server decides who sits where; the laptop decides everything about the race.
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { CLOSE, PACKET, cleanName, tally } from '../public/js/net/protocol.js';
import { MAX_HUMANS } from '../public/js/config.js';
import { CAR_IDS } from '../public/js/sim/cars.js';

const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';                    // no 0/O/1/I/L: easy to read out loud
export const newCode = (n = 6) => Array.from({ length: n }, () => ABC[crypto.randomInt(ABC.length)]).join('');
export const isLoopback = (ip = '') => ip === '::1' || ip.replace(/^::ffff:/, '').startsWith('127.');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const PHASES = ['lobby', 'race', 'results'];
const RATE = 90, BURST = 300 /* a Wi-Fi hiccup delivers seconds of thumb movement at once */, WRONG_CODES = 5, LOCKOUT = 60_000, SPARE_SOCKETS = 4;

// lobbyHold is short because everybody waits for the lost phone. If it returns later it joins again with its saved name and car.
export function createRelay({ code = newCode(), log = () => {}, lobbyHold = 15_000, silentAfter = 6000, beat = 1000 } = {}) {
  const seats = Array(MAX_HUMANS).fill(null);                      // { slot, token, name, carId, ready, again, racing, gone, ws, dropAt, seen, clock, clockAt }
  const fails = new Map();                                         // ip -> { n, until }
  let local = new Set(), laptop = null, net = { urls: [], reach: 'waiting' }, phase = 'lobby', phaseData = null, lobby = null, paused = false;

  const pads = new WebSocketServer({ noServer: true, maxPayload: 512, perMessageDeflate: false });
  const hosts = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });

  const tell = (ws, m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const everyone = (m) => { for (const s of seats) if (s) tell(s.ws, m); };
  const list = () => seats.filter(Boolean).map((s) => ({ slot: s.slot, name: s.name, connected: !!s.ws, carId: s.carId, ready: s.ready, again: s.again, racing: s.racing }));
  function report(ev, slot) {
    tell(laptop, { t: 'phones', phones: list(), ev, slot });
    if (phase === 'results' && ev !== 'change') everyone({ t: 'votes', ...tally(list()) });      // somebody came or went: the count on the other phones changes too
  }
  const freeSlot = () => seats.findIndex((s, i) => !s && !local.has(i));
  const leave = (seat, why) => { seats[seat.slot] = null; report('leave', seat.slot); log(`P${seat.slot + 1} ${seat.name} ${why}`); };

  function setNet(next) {
    const reach = next.reach ?? net.reach;
    net = { urls: next.urls ?? net.urls, reach };
    tell(laptop, { t: 'net', ...net });
  }

  // ---- the laptop page ----
  function onHost(ws) {
    laptop?.close(CLOSE.REPLACED, 'replaced'); laptop = ws;
    ws.on('error', () => {});
    tell(ws, { t: 'hi', code, ...net, phones: list() });
    paused = false; everyone({ t: 'host', on: true });
    ws.on('message', (d, bin) => { if (!bin) { let m; try { m = JSON.parse(d); } catch { return; } fromHost(m); } });
    ws.on('close', () => { if (laptop === ws) { laptop = null; everyone({ t: 'host', on: false }); } });
  }

  function fromHost(m) {
    const seat = Number.isInteger(m?.slot) ? seats[m.slot] : null;
    if (m.t === 'hud') { if (seat?.ws && seat.ws.bufferedAmount < 2048) tell(seat.ws, { ...m.d, t: 'hud' }); }     // a slow phone skips frames, it never queues them
    else if (m.t === 'fx') { if (m.k === 'pause') paused = m.d?.on === true; if (seat) tell(seat.ws, { ...m.d, t: 'fx', k: String(m.k) }); }
    else if (m.t === 'lobby') { lobby = m.data ?? null; everyone({ t: 'lobby', data: lobby }); }
    else if (m.t === 'phase' && PHASES.includes(m.phase)) setPhase(m.phase, m.data ?? null);
    else if (m.t === 'local' && Array.isArray(m.slots)) setLocal(m.slots);
    else if (m.t === 'kick' && seat) { seat.ws?.close(CLOSE.KICKED, 'kicked'); seat.ws = null; leave(seat, 'was removed'); }
  }

  function setPhase(next, data) {
    const fresh = next !== phase; phase = next; phaseData = data; paused = false;
    for (const s of seats) {
      if (!s) continue;
      if (s.gone && next !== 'race') { leave(s, 'left'); continue; }
      if (fresh && next === 'lobby') { s.ready = false; s.again = false; s.racing = false; }
      if (fresh && next === 'results') s.again = false;
      if (next === 'race' && (fresh || data?.slots)) s.racing = data?.slots ? data.slots.includes(s.slot) : !!s.ws;
      tell(s.ws, { t: 'phase', phase, data, racing: s.racing });
    }
    if (fresh) report('change');
  }

  function setLocal(slots) {
    local = new Set(slots.filter((n) => Number.isInteger(n) && n >= 0 && n < MAX_HUMANS));
    let moved = false;
    for (const i of [...local].sort()) {                           // somebody sat down at the keyboard: the phone on that seat moves over
      const seat = seats[i], to = seat && phase !== 'race' ? freeSlot() : -1;
      if (to < 0) continue;
      seats[i] = null; seats[to] = seat; seat.slot = to; tell(seat.ws, { t: 'slot', slot: to }); moved = true;
    }
    if (moved) report('change');
  }

  // ---- phones ----
  function onPad(ws, ip) {
    let seat = null, tokens = BURST, last = Date.now();
    const late = setTimeout(() => ws.close(CLOSE.BAD, 'no hello'), 8000);
    ws.on('error', () => {});
    ws.on('pong', () => { if (seat) seat.seen = Date.now(); });
    ws.on('message', (d, bin) => {
      const now = Date.now(); tokens = Math.min(BURST, tokens + (now - last) * RATE / 1000); last = now;
      if ((tokens -= 1) < 0) return ws.close(CLOSE.FAST, 'too fast');
      if (!seat) { seat = hello(ws, ip, d, bin, now); if (seat) clearTimeout(late); return; }
      if (seat.ws !== ws) return;
      seat.seen = now;
      if (bin) {
        if (d.length !== PACKET || d[0] !== 1) return;
        seat.clock = d.readUInt16BE(6); seat.clockAt = now; d[0] = seat.slot;                                    // the slot comes from the socket, never from the message
        if (laptop?.readyState === 1) laptop.send(d);
        return;
      }
      let m; try { m = JSON.parse(d); } catch { return; }
      fromPad(seat, m ?? {});
    });
    ws.on('close', () => {
      clearTimeout(late);
      if (seat?.ws !== ws) return;
      seat.ws = null; seat.dropAt = Date.now(); report('drop', seat.slot); log(`P${seat.slot + 1} ${seat.name} lost connection`);
    });
  }

  function hello(ws, ip, d, bin, now) {
    const bad = (c, why) => { ws.close(c, why); return null; };
    let m = null; if (!bin) try { m = JSON.parse(d); } catch { /* handled below */ }
    if (m?.t !== 'hello' || typeof m.code !== 'string') return bad(CLOSE.BAD, 'hello first');
    let seat = typeof m.token === 'string' ? seats.find((s) => s && same(s.token, m.token)) : null;
    if (!seat && (fails.get(ip)?.until ?? 0) > now) return bad(CLOSE.LOCKED, 'too many wrong codes');
    if (!seat && !same(m.code.toUpperCase(), code)) {
      const f = fails.get(ip) ?? { n: 0, until: 0 };
      if (++f.n >= WRONG_CODES) { f.until = now + LOCKOUT; f.n = 0; }
      fails.set(ip, f);
      return bad(CLOSE.CODE, 'wrong code');
    }
    fails.delete(ip);
    const back = !!seat;
    if (!seat) {
      let slot = freeSlot();
      if (slot < 0 && phase !== 'race') {                          // full, but somebody walked away: give their seat to the newcomer
        const ghost = seats.filter((s) => s && !s.ws && now - s.dropAt > 5000).sort((a, b) => a.dropAt - b.dropAt)[0];
        if (ghost) { leave(ghost, 'gave up the seat'); slot = freeSlot(); }
      }
      if (slot < 0) {                                              // full, but one car is on autopilot because its driver left: take the wheel
        const empty = seats.find((s) => s?.gone);
        if (empty) { seats[empty.slot] = null; slot = freeSlot(); }
      }
      if (slot < 0) return bad(CLOSE.FULL, 'full');
      if (Number.isInteger(m.slot) && seats[m.slot] === null && !local.has(m.slot)) slot = m.slot;      // the seat and colour this phone had before, if nobody took it
      seat = { slot, token: crypto.randomBytes(16).toString('base64url'), name: cleanName(m.name) || `P${slot + 1}`, carId: CAR_IDS.includes(m.carId) ? m.carId : CAR_IDS[slot],
        ready: false, again: false, racing: phase === 'race' && !!phaseData?.slots?.includes(slot), gone: false, ws: null, dropAt: 0, seen: now, clock: 0, clockAt: 0 };
      seats[slot] = seat;
    }
    const old = seat.ws; seat.ws = ws; seat.gone = false; seat.seen = now; old?.close(CLOSE.REPLACED, 'replaced');
    tell(ws, { t: 'you', slot: seat.slot, token: seat.token, name: seat.name, carId: seat.carId, ready: seat.ready, again: seat.again, phase, data: phaseData, racing: seat.racing, paused, lobby, host: !!laptop });
    report(back ? 'back' : 'join', seat.slot);
    log(`P${seat.slot + 1} ${seat.name} ${back ? 'is back' : 'joined'}  (${ip.replace(/^::ffff:/, '')})`);
    if (!isLoopback(ip) && net.reach !== 'joined') setNet({ reach: 'joined' });
    return seat;
  }

  function fromPad(seat, m) {
    if (m.t === 'name') { seat.name = cleanName(m.name) || `P${seat.slot + 1}`; report('change', seat.slot); }
    else if (m.t === 'car' && CAR_IDS.includes(m.id)) { seat.carId = m.id; report('change', seat.slot); }
    else if (m.t === 'ready') { seat.ready = m.on === true; report('change', seat.slot); }
    else if (m.t === 'again' && phase === 'results') { seat.again = m.on === true; report('vote', seat.slot); }
    else if (m.t === 'pause' && m.on === paused) return;                                      // already so: two phones pressed at once
    else if (m.t === 'start' || m.t === 'pause') tell(laptop, { t: 'ask', slot: seat.slot, what: m.t });
    else if (m.t === 'leave') {
      const ws = seat.ws; seat.ws = null; ws?.close(1000);
      if (phase !== 'race' || !seat.racing) return leave(seat, 'left');
      seat.gone = true; seat.dropAt = Date.now(); report('drop', seat.slot); log(`P${seat.slot + 1} ${seat.name} left. The autopilot drives on`);      // the car stays in the race
    }
  }

  // ---- once a second: tell phones we are here, notice dead sockets, free seats nobody came back to ----
  const timer = setInterval(() => {
    const now = Date.now();
    for (const s of seats) {
      if (!s) continue;
      if (s.ws) {
        if (now - s.seen > silentAfter) { s.ws.terminate(); continue; }
        s.ws.ping(); tell(s.ws, { t: 'k', e: s.clockAt ? (s.clock + now - s.clockAt) & 0xffff : null });
      } else if (phase !== 'race' && now - s.dropAt > lobbyHold) leave(s, 'did not come back');
    }
    for (const [ip, f] of fails) if (f.until && f.until < now) fails.delete(ip);
  }, beat);
  timer.unref();

  return {
    code, setNet, list,
    get reach() { return net.reach; },
    hostUpgrade: (req, socket, head) => hosts.handleUpgrade(req, socket, head, onHost),
    padAllowed: () => pads.clients.size < MAX_HUMANS + SPARE_SOCKETS,
    padUpgrade: (req, socket, head, ip) => pads.handleUpgrade(req, socket, head, (ws) => onPad(ws, ip)),
    close() { clearInterval(timer); for (const c of [...pads.clients, ...hosts.clients]) c.terminate(); },
  };
}
