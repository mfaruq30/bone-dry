// What phones, server and laptop say to each other. Shared by all three, so it has no DOM and no Node code.
//
// phone -> server   JSON   hello {code, name, carId, token, slot} | name {name} | car {id} | ready {on} | start | pause | again {on} | leave
//                   9 bytes of input, see packInput. The server overwrites byte 0 with the slot and passes it on.
// server -> phone   JSON   you {slot, token, name, carId, ready, again, phase, data, racing, paused, lobby, host} | slot {slot} | lobby {data}
//                          phase {phase, data, racing} | hud {...} | fx {k, ...} | host {on} | votes {votes, of} | k {e} (once a second)
// laptop -> server  JSON   local {slots} | lobby {data} | phase {phase, data} | hud {slot, d} | fx {slot, k, d} | kick {slot}
// server -> laptop  JSON   hi {code, urls, reach, phones} | net {urls, reach} | phones {phones, ev, slot} | ask {slot, what}

export const PACKET = 9;
export const BIT = { BOOST: 1, BRAKE: 2, GAS: 4, AWAY: 8, LOOK: 16, MANUAL: 32, RESET: 64 };
export const CLOSE = { BAD: 4000, REPLACED: 4001, KICKED: 4003, CODE: 4004, FULL: 4005, LOCKED: 4006, FAST: 4008 };

/** Phone input: type, held bits, sequence (2), steer, item tap counter, clock (2), pitch. */
export function packInput(view, { bits, seq, steer, item, clock, pitch }) {
  view.setUint8(0, 1); view.setUint8(1, bits); view.setUint16(2, seq & 0xffff);
  view.setInt8(4, Math.round(Math.max(-1, Math.min(1, steer)) * 127));
  view.setUint8(5, item & 255);
  view.setUint16(6, clock & 0xffff); view.setInt8(8, Math.round(Math.max(-1, Math.min(1, pitch)) * 127));
}

export function readInput(view, out) {
  out.slot = view.getUint8(0); out.bits = view.getUint8(1); out.seq = view.getUint16(2); out.steer = view.getInt8(4) / 127;
  out.item = view.getUint8(5); out.clock = view.getUint16(6); out.pitch = view.getInt8(8) / 127;
  return out;
}

/** True when sequence a comes after b, across the 16-bit wrap. */
export const newer = (a, b) => { const d = (a - b) & 0xffff; return d !== 0 && d < 0x8000; };

/** Letters, digits, space, _ and - only. Anything but a string is no name: String() throws on {"toString":1} sent by a phone. */
export const cleanName = (s) => (typeof s === 'string' ? s : '').normalize('NFKC').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12).trim();

/** Votes for another race. Phones that wait for the next race come along without voting, unless only they are left. */
export function tally(phones) {
  const here = phones.filter((p) => p.connected), drove = here.filter((p) => p.racing), voters = drove.length ? drove : here;
  return { votes: voters.filter((p) => p.again).length, of: voters.length };
}
