// Turns race statistics into the words and numbers of the results screen. Pure, so it is unit-tested.
import { CARS } from '../sim/cars.js';

export const PIT_LOSS = 3.5;          // s lost by one stop besides the pumping: slowing down, the lane, getting going again

const one = (x) => Math.abs(x).toFixed(1), whole = (x) => String(Math.round(Math.abs(x)));

/** Seconds won by boosting and lost at pumps for one car. */
export function account(car) {
  const st = car.stats, won = st.boostTime * ((CARS[car.id]?.boostMul ?? 1.3) - 1), lost = st.pumpTime + st.stops * PIT_LOSS;
  return { boost: st.boostTime, won, lost, net: won - lost, stops: st.stops, burned: st.burned };
}

/** What separated two drivers, as one sentence. `a` finished ahead of `b`. */
export function compare(a, b) {
  const x = account(a), y = account(b), boost = y.boost - x.boost, pump = y.lost - x.lost, B = b.name, A = a.name;
  if (b.dnf) return `${B} never reached the line.`;
  if (boost > 3 && pump > 1) return `${B} boosted ${whole(boost)} s longer but lost ${whole(pump)} s more at the pumps.`;
  if (boost > 3) return `${B} boosted ${whole(boost)} s longer and still came in behind. The corners decided it.`;
  if (boost < -3 && pump < -1) return `${B} lost ${whole(pump)} s less at the pumps but boosted ${whole(boost)} s less.`;
  if (boost < -3) return `${A} boosted ${whole(boost)} s longer without paying for it at the pumps.`;
  if (pump > 1) return `They boosted about the same. ${B} lost ${whole(pump)} s more at the pumps.`;
  if (pump < -1) return `${B} was ${whole(pump)} s quicker at the pumps and slower on the road.`;
  return 'Same boost, same stops. The driving decided it.';
}

/** Headline and explanation: the loser should understand why. */
export function verdict(race) {
  const cars = race.order.map((i) => race.cars[i]), win = cars[0], humans = cars.filter((c) => c.human >= 0), second = cars[1];
  if (!second) return { head: `${win.name} won.`, why: '' };
  const gap = (a, b) => (!a.dnf && !b.dnf ? ` by ${one(b.finishTime - a.finishTime)} s` : '');
  if (win.human >= 0) { const rival = humans[1] ?? second; return { head: `${win.name} won${gap(win, second)}.`, why: compare(win, rival) }; }
  if (!humans.length) return { head: `${win.name} won${gap(win, second)}.`, why: compare(win, second) };
  if (humans.length === 1) return { head: `${win.name} won. ${humans[0].name} came in ${gap(win, humans[0]).slice(4) || 'too late'}${humans[0].finished ? ' later' : ''}.`, why: compare(win, humans[0]) };
  return { head: `${win.name} won. ${humans[0].name} beat ${humans[1].name}${gap(humans[0], humans[1])}.`, why: compare(humans[0], humans[1]) };
}

// value: higher is better. Rare feats come first, so they win a tie. A thief needs a victim, an albatross needs some air.
const AWARDS = [
  { id: 'thief', name: 'Thief', value: (c) => c.stats.stolen, ok: (c) => c.stats.stolen > 1, note: (c) => `siphoned ${whole(c.stats.stolen)} L` },
  { id: 'furnace', name: 'Furnace', value: (c) => c.stats.boostTime, ok: (c) => c.stats.boostTime > 1, note: (c) => `${whole(c.stats.boostTime)} s of boost` },
  { id: 'camel', name: 'Camel', value: (c) => -c.stats.burned, ok: () => true, note: (c) => `burned only ${whole(c.stats.burned)} L` },
  { id: 'albatross', name: 'Albatross', value: (c) => c.stats.airTime, ok: (c) => c.stats.airTime > 0.5, note: (c) => `${one(c.stats.airTime)} s in the air` },
  { id: 'fumes', name: 'Fumes', value: (c) => -c.fuel, ok: () => true, note: (c) => (c.fuel < 1 ? 'crossed the line empty' : `${whole(c.fuel)} L left at the line`) },
];

/** One different award per human player: always the one where they rank best against the whole field. -> Map(car index -> { id, name, note }) */
export function awards(race) {
  const out = new Map(), used = new Set(), pairs = [];
  for (const c of race.cars) if (c.human >= 0) for (const a of AWARDS) if (a.ok(c)) pairs.push({ c, a, rank: race.cars.filter((o) => a.value(o) > a.value(c)).length });
  pairs.sort((p, q) => p.rank - q.rank || AWARDS.indexOf(p.a) - AWARDS.indexOf(q.a));
  for (const { c, a } of pairs) if (!out.has(c.i) && !used.has(a.id)) { used.add(a.id); out.set(c.i, { id: a.id, name: a.name, note: a.note(c) }); }
  return out;
}

/** How a car treats fuel: laps per tank at cruise and with the boost held, for the garage. lap = metres. */
export function range(car, lap = 2915) {
  const cruise = car.top * 0.9, hot = car.burn + car.boostBurn * 1.7;                          // 1.7 = average ramp of a boost held for 3 to 4 seconds
  return { tank: car.tank, cruise: (car.tank / car.burn) * cruise / lap, boost: (car.tank / hot) * cruise * car.boostMul / lap, seconds: car.tank / hot };
}

/**
 * Splits a fuel trace into ribbon data in 0..1: { area: [[x, y]], hot: [[[x, y]...]], stops: [{ x, from, to, litres }] }.
 * Jerrycans and stolen fuel make the level jump too, so atPump(progress) filters by place and car.stats.stops by number (the biggest fills win).
 */
export function ribbon(car, total, atPump = () => true) {
  const area = [], hot = [], stops = []; let run = null, px = 0, py = 0;
  for (const [p, fuel, boosting] of car.stats.trace) {
    const x = Math.min(1, Math.max(0, p / total)), y = Math.max(0, fuel / car.tank);
    if (area.length && y - py > 0.03 && atPump(p)) { const last = stops[stops.length - 1]; if (last && x - last.x < 0.012) { last.to = y; last.litres += (y - py) * car.tank; } else stops.push({ x, from: py, to: y, litres: (y - py) * car.tank }); }
    if (boosting) { if (!run) hot.push(run = area.length ? [[px, py]] : []); run.push([x, y]); } else run = null;
    area.push([x, y]); px = x; py = y;
  }
  const real = stops.sort((a, b) => b.litres - a.litres).slice(0, car.stats.stops).sort((a, b) => a.x - b.x);
  return { area, hot: hot.filter((r) => r.length > 1), stops: real };
}
/** Fuel in litres at a share of the race distance, or null after the car's last sample. */
export function fuelAt(car, total, x) {
  const tr = car.stats.trace, d = x * total; let lo = 0, hi = tr.length - 1; if (hi < 0 || d > tr[hi][0] + 40) return null;
  while (lo < hi) { const m = (lo + hi) >> 1; if (tr[m][0] < d) lo = m + 1; else hi = m; }
  return tr[lo][1];
}
