// First-lap teaching: decides which short prompt a driver sees, and when. Pure, so it is unit-tested; the HUD draws what it returns.
// Every prompt waits for the moment it is useful, shows once per player and goes away early when the player does the thing.

/** Shared switch and memory. The settings row and the T key flip it; a new "on" teaches everybody again. */
export const tips = { on: true, drivers: new Map(), changed: null };
export function setTips(on) { tips.on = on; if (on) tips.drivers.clear(); tips.changed?.(on); }

const GAP = 2.2;                                             // s of peace between two prompts that can wait
const ITEM = {
  oil: ['OIL SLICK', 'Flies at a rival ahead. Look back to drop it behind.'],
  harpoon: ['SIPHON HARPOON', 'Aim at a car ahead. It pumps their fuel into you.'],
  ether: ['ETHER FLASK', 'One boost that burns no fuel.'],
};
const k = (key) => ({ key }), mark = (m) => ({ mark: m });

// Is a live pickup of this kind close ahead and near the car's line?
function ahead(c, kind) {
  const { car, race } = c, s = Math.sin(car.yaw), q = Math.cos(car.yaw);
  for (const p of race.pickups) {
    if (!p.live || p.kind !== kind) continue;
    const dx = p.x - car.x, dz = p.z - car.z, a = dx * s + dz * q;
    if (a > 30 && a < 100 && Math.abs(dx * q - dz * s) < 6 + a * 0.12 && Math.abs(p.y - car.y) < 8) return true;
  }
  return false;
}
const bend = (c) => { const m = c.race.track.main, i = Math.floor((((c.car.s + 50) % m.L) + m.L) % m.L / m.ds) % m.n; return Math.abs(m.curv[i]) > 1 / 95; };
const share = (c) => c.car.fuel / c.car.tank;

// First match wins. now: may interrupt another prompt. again: seconds until it may come back (default: never, once per player).
export const PROMPTS = [
  { id: 'back', now: true, again: 15, life: 3, when: (c) => c.lost > 1.5, done: (c) => c.lost === 0, text: () => [['HOLD ', k('reset')], ['Puts you back on the road.']] },
  { id: 'lane', now: true, again: 8, life: 4, when: (c) => c.car.station >= 0 && !c.car.pumping && (c.car.stats.stops === 0 ? share(c) < 0.7 : share(c) < 0.3) && share(c) < 0.95, done: (c) => c.car.pumping || c.car.station < 0,
    text: () => [['HOLD ', k('brake'), ' TO STOP AND FILL UP'], null] },
  { id: 'stop', now: true, again: 40, life: 5, when: (c) => near(c, 60, 300) && c.car.fuel < c.car.needNext + 0.16 * c.car.tank, done: (c) => c.car.station >= 0, text: () => [[{ icon: 'left' }, 'PUMP ON THE LEFT: STOP HERE'], ['Your tank will not last to the one after.']] },
  { id: 'pump', now: true, life: 6, when: (c) => near(c, 60, 330), done: (c) => c.car.stats.stops > 0, text: () => [[{ icon: 'left' }, 'PUMP ON THE LEFT'], ['Hold ', k('brake'), ' beside it to fill up. Enough fuel? Drive on.']] },
  { id: 'drive', life: 4.6, when: (c) => c.race.time < 9, done: () => false, text: (c) => [
    c.kind === 'phone' ? [k('left'), ' STEERS'] : c.kind === 'pad' ? [k('left'), ' STEER    ', k('gas'), ' GAS    ', k('brake'), ' BRAKE'] : [k('left'), k('right'), ' STEER    ', k('brake'), ' BRAKE'],
    [...(c.kind === 'phone' ? ['The gas is automatic. '] : c.kind === 'pad' ? [] : c.auto ? ['The gas holds itself. '] : ['Keep ', k('gas'), ' held. ']), { cap: 'T' }, ' hides these tips.']] },
  ...Object.entries(ITEM).map(([item, [name, how]]) => ({ id: item, now: true, life: 5, when: (c) => c.car.item === item, done: (c) => c.car.item !== item, text: () => [[k('item'), ` ${name}`], [how]] })),
  { id: 'boost', life: 5, when: (c) => c.race.time > 5 && c.car.speed > 14 && share(c) > 0.3, done: (c) => c.car.stats.boostTime > 1.2, text: () => [['HOLD ', k('boost'), ' TO BOOST'], ['It drinks fuel, and faster the longer you hold.']] },
  { id: 'gauge', life: 6, point: 'next', when: (c) => c.race.time > 11 && c.car.needNext > 0.04 * c.car.tank && c.car.nextPump.dist > 500, done: () => false, text: () => [[mark('next'), ' FUEL TO REACH THE NEXT PUMP'], ['Needle below that mark? You will not get there.']] },
  { id: 'drift', life: 5, when: (c) => c.race.time > 8 && c.car.speed > 24 && c.car.grounded && bend(c), done: (c) => c.did.has('mini'), text: (c) => [[k('drift'), ' + STEER TO DRIFT'], [c.kind === 'phone' ? 'Arrows lit? Straighten up for a free turbo.' : 'Arrows lit? Let go for a free turbo.']] },
  { id: 'can', life: 3.5, when: (c) => share(c) < 0.95 && ahead(c, 'jerrycan'), done: (c) => c.did.has('jerrycan'), text: () => [[{ icon: 'can' }, 'JERRYCAN: FREE FUEL'], ['Drive over it.']] },
  { id: 'crate', life: 3.5, when: (c) => !c.car.item && ahead(c, 'crate'), done: (c) => c.did.has('crate'), text: () => [[{ icon: 'crate' }, 'CRATE: SOMETHING TO USE'], ['Drive through it.']] },
  { id: 'jump', life: 5, when: (c) => c.did.has('air') && c.car.grounded, done: (c) => c.did.has('trick'), text: () => [[k('drift'), ' AT THE EDGE OF A JUMP'], ['That is a trick. Landing it gives a free turbo.']] },
  { id: 'flag', life: 6, point: 'finish', when: (c) => c.race.time > 30 && c.car.needFinish <= c.car.tank * 0.97 && c.car.needFinish > 0.1 * c.car.tank, done: () => false, text: () => [[mark('finish'), ' FUEL TO REACH THE FINISH'], ['Needle past that mark? No more stops.']] },
  { id: 'draft', life: 4, when: (c) => c.car.drafting, done: () => false, text: () => [['SLIPSTREAM'], ['Right behind a car you burn a third less.']] },
];
const near = (c, a, b) => c.car.station < 0 && c.car.nextPump.dist > a && c.car.nextPump.dist < b && c.car.speed > 8;

/**
 * @returns {{ step(view: object, race: object, dt: number, o: { auto: boolean, blocked: boolean }): object|null, event(e: object, race: object): void, reset(): void }}
 *   step returns { id, head, body, point, t, life } while a prompt is up. head and body are lists of strings, { key: action }, { cap: text }, { mark } and { icon }.
 */
export function createCoach() {
  const seats = [0, 1, 2, 3].map(() => ({ tip: null, wait: 0, lost: 0, back: {}, look: 0 }));
  const ctx = { car: null, race: null, kind: 'kb', auto: false, lost: 0, did: null };
  const driver = (car, source) => { const key = `${car.human}|${source}|${car.name}`; let d = tips.drivers.get(key); if (!d) tips.drivers.set(key, d = { seen: new Set(), did: new Set() }); return d; };
  const who = [null, null, null, null];
  return {
    reset() { for (const s of seats) Object.assign(s, { tip: null, wait: 0, lost: 0, back: {}, look: 0 }); },
    /** Notes what a driver has done already, so nobody is taught twice. */
    event(e, race) {
      const car = race.cars[e.car], d = car && car.human >= 0 ? who[car.human] : null; if (!d) return;
      if (e.t === 'boost' && e.kind === 'mini') d.did.add('mini'); else if (e.t === 'trick') d.did.add('trick'); else if (e.t === 'pickup') d.did.add(e.kind); else if (e.t === 'land' && e.air > 0.6) d.did.add('air');
    },
    step(v, race, dt, { auto = false, blocked = false } = {}) {
      const car = v.car, S = seats[car.human]; if (!S) return null;
      if (!tips.on || car.autopilot || !v.source || race.time < 0.2 || race.phase !== 'racing' || car.finished) { S.tip = null; return null; }
      const d = who[car.human] = driver(car, v.source), loc = car.loc;
      S.lost = loc && loc.d - loc.hw > 18 && car.respawn <= 0 ? S.lost + dt : 0; S.wait -= dt;
      Object.assign(ctx, { car, race, auto, did: d.did, lost: S.lost, kind: v.source === 'phone' ? 'phone' : v.source.startsWith('pad') ? 'pad' : 'kb' });
      if (blocked || car.respawn > 0) { if (S.tip) { if (S.tip.t < S.tip.life * 0.6) d.seen.delete(S.tip.id); S.tip = null; } S.wait = Math.max(S.wait, 0.5); return null; }      // something urgent is on screen: this one comes back later
      const cur = S.tip;
      if (cur) {
        cur.t += dt; if (cur.t > 1 && cur.t < cur.life - 0.3 && cur.def.done(ctx)) cur.life = cur.t + 0.3;
        if (cur.t >= cur.life) { S.tip = null; S.wait = GAP; }
      }
      if ((S.look -= dt) > 0) return S.tip; S.look = 0.1;
      for (const def of PROMPTS) {
        if (S.tip && (!def.now || S.tip.def.now)) continue; if (S.wait > 0 && !def.now) continue;
        if (def.again ? S.back[def.id] > race.time : d.seen.has(def.id)) continue;
        if (!def.when(ctx)) continue;
        if (def.done(ctx)) { d.seen.add(def.id); continue; }
        if (S.tip && S.tip.t < S.tip.life * 0.6) d.seen.delete(S.tip.id);
        const [head, body] = def.text(ctx); d.seen.add(def.id); S.back[def.id] = race.time + (def.again ?? 0);
        S.tip = { id: def.id, def, head, body, point: def.point ?? null, t: 0, life: def.life }; break;
      }
      return S.tip;
    },
  };
}
