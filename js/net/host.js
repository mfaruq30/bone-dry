// The laptop's side of the phones: who is connected, what they press, what their screens show.
import { MAX_HUMANS } from '../config.js';
import { BIT, CLOSE, newer, readInput, tally } from './protocol.js';

const STEER_LAG = 0.025;                      // s, hides the 60 Hz steps of a phone. Every ms more costs time in corners
const DROP_BOOST = 350, DROP_STEER = 700, AWAY = 2000;       // ms without a packet: let go of boost, coast, hand the car to the autopilot. A lost packet is repeated after 200 to 300 ms
const DRIFT_ON = 0.3, DRIFT_OFF = 0.12, DRIFT_OFF_AFTER = 0.25, SLOW = 45;   // steer, steer, s, km/h
const HUD_GAP = 85;                           // ms, so at most about 11 screens a second however often the game calls

const blank = () => ({ got: false, at: -1e9, seq: 0, bits: 0, steer: 0, pitch: 0, itemTap: 0, readAt: 0, drift: false, straight: 0, rev: false,
  hudAt: 0, hudState: '', kmh: 999, bay: false, countdown: false,
  out: { throttle: 0, brake: 0, steer: 0, boost: false, drift: false, item: 0, look: false, reset: false, pitch: 0, away: false } });

/**
 * Connects to the game server. On a page from the plain dev server it stays quiet: status 'noserver', no code, no phones.
 *
 * Beyond the contract: `status` ('connecting' | 'online' | 'offline' | 'noserver'), `reach` ('waiting' until any phone has reached
 * the laptop, then 'seen', then 'joined'), `raceTime` (createPadFeed sets it; makes BOOST the throttle during the countdown),
 * events 'again' {slot, votes, of} and 'net', and `away` on an Input when the phone has been silent for 2 s (drive that car with the AI).
 */
export function createPhoneLink() {
  const pads = Array.from({ length: MAX_HUMANS }, blank), handlers = {}, packet = {};
  let ws = null, retry = 0, closed = false, lobbyJson = '', local = [], phase = null;

  const link = {
    code: null, urls: [], phones: [], status: 'connecting', reach: 'waiting', raceTime: null,
    on(name, fn) { (handlers[name] ??= []).push(fn); return () => { handlers[name] = handlers[name].filter((f) => f !== fn); }; },
    input, sendHud,
    setLocal(slots) { local = [...slots]; send({ t: 'local', slots: local }); },
    sendLobby(data) { const s = JSON.stringify(data); if (s !== lobbyJson) { lobbyJson = s; send({ t: 'lobby', data }); } },
    fx(slot, k, d) { send({ t: 'fx', slot, k, d }); },
    setPhase(name, data = null) { phase = { t: 'phase', phase: name, data }; send(phase); if (name !== 'race') for (const p of pads) { p.countdown = p.rev = false; p.kmh = 999; p.bay = false; } },
    kick(slot) { send({ t: 'kick', slot }); },
    close() { closed = true; ws?.close(); },
  };
  const emit = (name, data) => { for (const fn of handlers[name] ?? []) fn(data); };
  const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const status = (s) => { if (link.status !== s) { link.status = s; emit('net', link); } };

  // The dev server sends no x-bone-dry header. Asking first avoids a red WebSocket error on every dev page.
  async function probe() {
    try { return (await fetch(import.meta.url, { method: 'HEAD' })).headers.get('x-bone-dry') === '1'; } catch { return false; }
  }

  async function connect() {
    if (closed) return;
    if (!retry && !await probe()) return status('noserver');
    ws = new WebSocket(`ws://${location.host}/ws/host`); ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      retry = 0; status('online');
      send({ t: 'local', slots: local });
      if (phase) send(phase);
      if (lobbyJson) send({ t: 'lobby', data: JSON.parse(lobbyJson) });
    };
    ws.onmessage = (e) => (typeof e.data === 'string' ? hear(JSON.parse(e.data)) : take(e.data));
    ws.onclose = (e) => {
      ws = null;
      if (e.code === CLOSE.REPLACED) closed = true;              // a second game window took over: do not fight it
      setPhones(link.phones.map((p) => ({ ...p, connected: false })), 'change'); status('offline');      // the players stay on the grid: after a restart the server hands them back
      if (!closed) setTimeout(connect, Math.min(4000, 300 * 2 ** retry++));
    };
  }

  function hear(m) {
    if (m.t === 'hi') { link.code = m.code; link.urls = m.urls; link.reach = m.reach; setPhones(m.phones, 'change'); emit('net', link); }
    else if (m.t === 'net') { link.urls = m.urls; link.reach = m.reach; emit('net', link); }
    else if (m.t === 'phones') setPhones(m.phones, m.ev, m.slot);
    else if (m.t === 'ask') emit(m.what, { slot: m.slot });
  }

  function setPhones(next, ev, slot) {
    const old = link.phones, was = tally(old), is = tally(next);
    link.phones = next;
    for (let i = 0; i < MAX_HUMANS; i++) if (!next.some((p) => p.slot === i)) pads[i] = blank();
    if (ev === 'join' || ev === 'leave') emit(ev, { slot, name: (next.find((p) => p.slot === slot) ?? old.find((p) => p.slot === slot))?.name });
    emit('change', next);
    if (is.votes !== was.votes || (is.votes && is.of !== was.of)) emit('again', { slot, ...is });      // also when the last one who had not voted walks away
  }

  function take(buffer) {
    const m = readInput(new DataView(buffer), packet), p = pads[m.slot], now = performance.now(), quiet = p ? now - p.at > 1000 : true;
    if (!p || (!quiet && !newer(m.seq, p.seq))) return;
    if (p.got && !quiet) p.out.item += (m.item - p.itemTap) & 255;       // a counter: a tap between two game frames is never lost. After a silence the page may have reloaded and counts from 0
    p.got = true; p.at = now; p.seq = m.seq; p.bits = m.bits; p.steer = m.steer; p.pitch = m.pitch; p.itemTap = m.item;
  }

  function input(slot) {
    const phone = link.phones.find((q) => q.slot === slot), p = pads[slot];
    if (!phone) return null;
    const now = performance.now(), age = now - p.at, dt = Math.min(0.1, (now - p.readAt) / 1000), out = p.out, held = (b) => (p.bits & b) !== 0;
    p.readAt = now;
    const k = 1 - Math.exp(-dt / STEER_LAG), live = age < DROP_STEER;
    out.steer += ((live ? p.steer : 0) - out.steer) * k; out.pitch += ((live ? p.pitch : 0) - out.pitch) * k;
    out.away = !p.got || age > (phone.connected ? AWAY : DROP_STEER) || held(BIT.AWAY);
    out.look = live && held(BIT.LOOK); out.reset = live && held(BIT.RESET);

    const boost = age < DROP_BOOST && held(BIT.BOOST), pedal = live && held(BIT.BRAKE), gas = held(BIT.MANUAL) ? live && held(BIT.GAS) : true;
    const waiting = link.raceTime !== null ? link.raceTime < 0 : p.countdown;
    if (waiting) {                                                // before GO the big button revs the engine
      p.rev = boost; out.throttle = boost || (held(BIT.MANUAL) && gas) ? 1 : 0; out.boost = out.drift = false; out.brake = pedal ? 1 : 0;
      return out;
    }
    if (!boost) p.rev = false;                                    // still held from the countdown: that press was a rev, not a boost
    out.boost = boost && !p.rev;

    // One pedal, two jobs. It starts a drift in a corner and stops the car on a straight, at low speed and beside a pump.
    const s = Math.abs(p.steer);
    if (!pedal || p.bay || p.kmh < SLOW) p.drift = false;
    else if (s > DRIFT_ON) { p.drift = true; p.straight = 0; }
    else if (p.drift && s < DRIFT_OFF && (p.straight += dt) > DRIFT_OFF_AFTER) p.drift = false;
    else if (s >= DRIFT_OFF) p.straight = 0;
    out.drift = p.drift; out.brake = pedal && !p.drift ? 1 : 0;
    out.throttle = out.brake || !gas ? 0 : live && !out.away ? 1 : 0.4;            // nobody there: roll on gently until the game's autopilot takes the wheel
    return out;
  }

  function sendHud(slot, d) {
    const p = pads[slot]; if (!p || !d) return;
    p.countdown = d.s === 'cd'; p.bay = d.s === 'bay' || d.s === 'pump' || d.s === 'full'; p.kmh = d.v ?? 999;
    const now = performance.now();
    if (now - p.hudAt < HUD_GAP && d.s === p.hudState) return;
    p.hudAt = now; p.hudState = d.s; send({ t: 'hud', slot, d });
  }

  connect();
  return link;
}
