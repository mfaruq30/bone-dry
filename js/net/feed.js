// Turns the race into what a phone shows. Pure functions plus createPadFeed(), which does the sending.
// It reads the race exactly as docs/CONTRACT.md describes it, so the game only needs three calls (see createPadFeed).

const r3 = (x) => Math.round(x * 1000) / 1000;
const share = (l, tank) => (l == null || !Number.isFinite(l) ? null : r3(l / tank));

/** One phone screen. State `s`: cd (countdown) | go | bay (beside a pump) | pump | full | dry | spin | tow (respawning) | wrong | fin. */
export function padHud(car, race) {
  const full = car.fuel >= car.tank * 0.995;
  const s = race.time < 0 ? 'cd' : car.finished ? 'fin' : car.pumping ? (full ? 'full' : 'pump') : full && car.station >= 0 && car.speed < 3 ? 'full' : car.respawn > 0 ? 'tow' : car.station >= 0 && !full ? 'bay'
    : car.limping || car.fuel <= 0 ? 'dry' : car.spin > 0 ? 'spin' : car.wrongWay ? 'wrong' : 'go';
  return { s, f: r3(car.fuel / car.tank), lt: Math.round(car.fuel), tk: car.tank, n1: share(car.needNext, car.tank), n2: share(car.needFinish, car.tank),
    np: car.nextPump ? Math.round(car.nextPump.dist) : null, p: car.pos, n: race.cars.length, l: Math.min(Math.max(1, car.lap), race.laps), L: race.laps,
    v: Math.round(Math.max(0, car.speed) * 3.6), b: car.boosting ? 1 : 0, bk: car.boostKind ?? null, it: car.item ?? null, d: car.drift ? 1 + (car.driftTier | 0) : 0,
    air: car.grounded === false ? 1 : 0, cd: race.time < 0 ? r3(-race.time) : null, dr: car.drafting ? 1 : 0 };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
/** One sentence on why this driver finished where they did, from the race statistics. */
export function verdict(car, winner) {
  const me = car.stats, it = winner.stats, s = (x) => `${Math.abs(x).toFixed(0)} s`;
  if (car === winner) return me.stops === 0 ? `Never stopped once. ${s(me.boostTime)} of boost, all of it from the first tank.` : `${s(me.boostTime)} of boost for ${plural(me.stops, 'stop')} and ${s(me.pumpTime)} at the pump.`;
  if (!car.finished) return 'Did not reach the line. The desert keeps the car.';
  const boost = me.boostTime - it.boostTime, pump = me.pumpTime - it.pumpTime, stops = me.stops - it.stops;
  if (boost > 3 && (pump > 1 || stops > 0)) return `Boosted ${s(boost)} more than the winner, then gave it back: ${plural(me.stops, 'stop')}, ${s(me.pumpTime)} at the pump.`;
  if (stops > 0) return `${plural(stops, 'more stop')} than the winner. Lift off on the straights and one of them goes away.`;
  if (boost < -5) return `The winner boosted ${s(boost)} longer. There was fuel left to burn.`;
  if (pump < -1) return `Quicker at the pump by ${s(pump)}, slower on the road.`;
  return 'Same fuel plan as the winner. The corners decided it.';
}

/** What setPhase('results', data) needs. Rows are the human players. */
export function padResults(race) {
  const cars = race.order.map((i) => race.cars[i]), winner = cars[0];
  return { n: cars.length, winner: { name: winner.name, slot: winner.human, time: winner.finishTime ?? null },
    rows: cars.filter((c) => c.human >= 0).map((c) => ({ slot: c.human, pos: c.pos, name: c.name, carId: c.id, time: c.finished ? r3(c.finishTime) : null, best: c.bestLap ? r3(c.bestLap) : null,
      boost: r3(c.stats.boostTime), pump: r3(c.stats.pumpTime), stops: c.stats.stops, burned: Math.round(c.stats.burned), top: Math.round(c.stats.topSpeed * 3.6), why: verdict(c, winner) })) };
}

/** Race event ({ t: 'hit', car, ... }, as sim/race.js emits them) -> phone effect, or null. */
export function padFx(e) {
  switch (e.t) {
    case 'hit': return ['hit', { f: Math.round(e.force) }];
    case 'land': return e.impact > 9 ? ['land', { f: Math.round(e.impact) }] : null;
    case 'boost': return ['boost', { b: e.kind }];
    case 'driftTier': return ['tier', { n: e.tier }];
    case 'rocket': return ['rocket', { r: e.kind }];
    case 'pumpStart': return ['pump'];
    case 'pumpEnd': return ['paid', { lt: Math.round(e.litres) }];
    case 'full': return ['full'];
    case 'lowFuel': return ['low'];
    case 'empty': return ['empty'];
    case 'tow': return ['tow'];
    case 'pickup': return ['pickup', { i: e.kind }];
    case 'itemGet': return ['item', { i: e.item }];
    case 'slicked': return ['slick'];
    case 'rammed': return ['rammed', { h: e.hard ? 1 : 0 }];
    case 'harpoonHit': return ['harpoon'];
    case 'splash': return ['splash'];
    case 'respawn': return ['respawn'];
    case 'lap': return ['lap', { l: e.lap, ms: Math.round(e.time * 1000), best: e.best ? 1 : 0 }];
    case 'finalLap': return ['final'];
    case 'finish': return ['finish', { p: e.pos, ms: Math.round(e.time * 1000) }];
    default: return null;
  }
}

/**
 * The game's three calls: `start(race)` when the grid is built, `frame(race)` every frame, `event(e, race)` for every race event.
 * It moves every phone to the race screen, keeps the gauges alive, sends flashes and rumble, and shows the result cards at 'over'.
 * Optional: `paused(race, on)` puts PAUSED on the phones, `results(race)` shows the cards early.
 */
export function createPadFeed(link) {
  let sent = 0, over = false;
  const feed = {
    start(race) {
      over = false; link.raceTime = race.time;
      link.setPhase('race', { laps: race.laps, slots: race.cars.filter((c) => c.human >= 0).map((c) => c.human) });
    },
    frame(race) {
      link.raceTime = race.phase === 'over' ? null : race.time;
      const now = performance.now();
      if (now - sent < 90 || over) return;
      sent = now;
      for (const c of race.cars) if (c.human >= 0) link.sendHud(c.human, padHud(c, race));
    },
    event(e, race) {
      if (e.t === 'count') { for (const c of race.cars) if (c.human >= 0) link.fx(c.human, 'count', { n: e.n }); return; }
      if (e.t === 'over') { feed.results(race); return; }
      const c = race.cars[e.car], f = c && c.human >= 0 ? padFx(e) : null;
      if (f) link.fx(c.human, f[0], f[1]);
    },
    paused(race, on) { for (const c of race.cars) if (c.human >= 0) link.fx(c.human, 'pause', { on: !!on }); },
    results(race) { over = true; link.raceTime = null; link.setPhase('results', padResults(race)); },
  };
  return feed;
}
