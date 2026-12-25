// Runs headless all-AI races and prints what happened. Used to balance cars, fuel and personalities.
//   node tools/race-sim.mjs                 12 full races, 8 cars
//   node tools/race-sim.mjs --races 40 --laps 3 --difficulty hard
//   node tools/race-sim.mjs --solo          every car alone against the clock, once per driving style
//   node tools/race-sim.mjs --pit           what a stop costs before any fuel flows
//   --tune '{"thornback":{"top":47.5}}'     tries other numbers for sim/cars.js without editing it
//   --workers 4                             threads (each bakes its own terrain)
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createTrack, ZONES } from '../public/js/sim/track.js';
import { createTerrain } from '../public/js/sim/terrain.js';
import zoneDefs from '../public/js/sim/zones/index.js';
import { stationColliders } from '../public/js/sim/stations.js';
import { CARS, CAR_IDS } from '../public/js/sim/cars.js';
import { createRng } from '../public/js/sim/rng.js';
import { createRace } from '../public/js/sim/race.js';
import { PERSONAS } from '../public/js/sim/ai.js';

// Driving styles for the solo runs: same road for everybody, no cans, no crates.
const PLAIN = { detour: 0, stunt: 0, greed: 0 };
const STYLES = {
  never: { ...PERSONAS.trader, ...PLAIN, policy: 'never' }, always: { ...PERSONAS.trader, ...PLAIN, policy: 'always' },
  ...Object.fromEntries(Object.entries(PERSONAS).map(([k, p]) => [k, { ...p, ...PLAIN }])),
};

/** The baked world, once per process. */
export function world() {
  const track = createTrack(), terrain = createTerrain(track, zoneDefs);
  for (const c of stationColliders(track, terrain)) terrain.addCollider(c);
  return { track, terrain };
}

/** Eight AI cars: every model once, two of them twice. */
export function field(seed, count = 8) {
  const rng = createRng(seed * 7919 + 13), ids = rng.shuffle([...CAR_IDS]); while (ids.length < count) ids.push(rng.pick(CAR_IDS));
  return ids.slice(0, count).map((carId, i) => ({ carId, human: -1, name: `ai${i}`, color: '#888' }));
}

/** Runs one race to its end and returns plain numbers per car. */
export function runRace({ track, terrain }, { entrants, laps, seed, difficulty, limit = 900 }) {
  const race = createRace({ track, terrain, entrants, laps, difficulty, seed, help: false });
  const zoneTime = race.cars.map(() => new Float64Array(ZONES.length)), hits = race.cars.map(() => 0), offRoad = race.cars.map(() => 0), count = {};
  let bad = 0, ticks = 0; const t0 = performance.now();
  while (race.phase !== 'over' && race.time < limit) {
    race.tick([]); ticks++;
    for (const c of race.cars) {
      if (race.time > 0 && !c.finished) { zoneTime[c.i][ZONES.indexOf(c.zone)] += 1 / 120; if (c.loc.d > c.loc.hw + 1 && c.station < 0) offRoad[c.i] += 1 / 120; }
      if (!Number.isFinite(c.x + c.y + c.z + c.fuel + c.progress)) bad++;
    }
    for (const e of race.drainEvents()) { count[e.t] = (count[e.t] || 0) + 1; if (e.t === 'hit' && e.force > 5) hits[e.car]++; }
  }
  return { ms: performance.now() - t0, ticks, bad, count, seed,
    cars: race.order.map((i) => { const c = race.cars[i], s = c.stats; return { id: c.id, persona: c.persona.tag ? 'custom' : c.persona, pos: c.pos, time: c.finishTime, finished: c.finished, laps: c.lapTimes, best: c.bestLap, stops: s.stops, boost: s.boostTime, burned: s.burned, pump: s.pumpTime, lane: s.laneTime, limp: s.limpTime, respawns: s.respawns, stolen: s.stolen, air: s.airTime, fuel: c.fuel, hits: hits[i], off: offRoad[i], zones: [...zoneTime[i]] }; }) };
}

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; }, has = (name) => process.argv.includes(`--${name}`);
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), pad = (v, n) => String(v).padStart(n), F = (v, k = 1) => v.toFixed(k);

async function main() {
  const tune = JSON.parse(arg('tune', '{}')), laps = +arg('laps', 3), difficulty = arg('difficulty', 'hard'), jobs = [];
  if (has('solo') || has('pit')) {
    const styles = has('pit') ? ['never'] : Object.keys(STYLES), seeds = +arg('races', 2);
    for (const carId of (arg('car') ? [arg('car')] : CAR_IDS)) for (const style of styles) for (let k = 0; k < seeds; k++) jobs.push({ carId, style, laps, difficulty, seed: k + 1, entrants: [{ carId, human: -1, name: style, color: '#888', persona: STYLES[style] }] });
  } else for (let k = 0; k < +arg('races', 12); k++) jobs.push({ laps, difficulty, seed: +arg('seed', 1) + k, entrants: field(+arg('seed', 1) + k) });
  const t0 = performance.now(), results = await runAll(jobs, tune, Math.min(jobs.length, +arg('workers', 4)));
  if (has('solo')) printSolo(jobs, results); else if (has('pit')) printPit(jobs, results); else printField(results, laps);
  const ticks = results.reduce((a, r) => a + r.ticks, 0), ms = results.reduce((a, r) => a + r.ms, 0);
  console.log(`\n${jobs.length} races, ${F(ms / ticks, 4)} ms per tick, wall ${F((performance.now() - t0) / 1000)} s`);
}

function runAll(jobs, tune, threads) {
  return new Promise((resolve, reject) => {
    const out = new Array(jobs.length); let next = 0, done = 0;
    for (let k = 0; k < threads; k++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { tune } }); let mine = -1;
      w.on('error', reject);
      w.on('message', (m) => { if (m !== 'ready') { out[mine] = m; if (++done === jobs.length) resolve(out); } if (next < jobs.length) { mine = next++; w.postMessage(jobs[mine]); } else w.postMessage(null); });
    }
  });
}

const row = (name, list) => `${name.padEnd(12)}${pad(list.length, 4)}${pad(F(mean(list.map((c) => c.time))), 8)}${pad(F(mean(list.map((c) => c.pos)), 2), 6)}${pad(list.filter((c) => c.pos === 1).length, 5)}${pad(F(mean(list.map((c) => c.stops)), 2), 7)}${pad(F(mean(list.map((c) => c.boost))), 7)}${pad(F(mean(list.map((c) => c.burned)), 0), 6)}${pad(F(mean(list.map((c) => c.pump))), 6)}${pad(F(mean(list.map((c) => c.lane))), 6)}${pad(F(mean(list.map((c) => c.limp))), 6)}${pad(F(mean(list.map((c) => c.respawns)), 2), 7)}${pad(F(mean(list.map((c) => c.hits))), 6)}${pad(F(mean(list.map((c) => c.off))), 6)}${pad(F(mean(list.map((c) => c.air))), 6)}`;
const HEAD = `${''.padEnd(12)}   n    time   pos  won  stops  boost  burn  pump  lane  limp  respn  hits   off   air`;
const group = (cars, key) => { const g = {}; for (const c of cars) (g[c[key]] ||= []).push(c); return Object.entries(g).sort((a, b) => mean(a[1].map((c) => c.time)) - mean(b[1].map((c) => c.time))); };

function printField(results, laps) {
  const cars = results.flatMap((r) => r.cars), lapTimes = cars.flatMap((c) => c.laps.slice(1)).sort((a, b) => a - b), q = (p) => F(lapTimes[Math.floor(p * (lapTimes.length - 1))]);
  console.log(HEAD); for (const [k, l] of group(cars, 'persona')) console.log(row(k, l)); console.log(''); for (const [k, l] of group(cars, 'id')) console.log(row(k, l)); console.log(''); console.log(row('all', cars));
  console.log(`\nflying laps: fastest ${q(0)}, median ${q(0.5)}, slowest ${q(1)}   first laps: ${F(mean(cars.map((c) => c.laps[0] || 0)))}   winner to last: ${F(mean(results.map((r) => r.cars.at(-1).time - r.cars[0].time)))} s`);
  console.log(`time per zone and lap: ${ZONES.map((z, i) => `${z} ${F(mean(cars.map((c) => c.zones[i])) / laps)}`).join('  ')}`);
  const total = {}; for (const r of results) for (const k in r.count) total[k] = (total[k] || 0) + r.count[k];
  console.log(`events per race: ${Object.entries(total).map(([k, v]) => `${k} ${F(v / results.length)}`).join('  ')}`);
  console.log(`unfinished ${cars.filter((c) => !c.finished).length}   no stop ${cars.filter((c) => !c.stops).map((c) => c.id).join(' ') || '-'}   bad numbers ${results.reduce((a, r) => a + r.bad, 0)}`);
}

function printSolo(jobs, results) {
  const styles = Object.keys(STYLES), cell = (id, s) => results.filter((_, i) => jobs[i].carId === id && jobs[i].style === s).map((r) => r.cars[0]);
  console.log(`race time (stops / seconds of boost / seconds limping)\n${''.padEnd(12)}${styles.map((s) => s.padStart(20)).join('')}   best`);
  const bests = [];
  for (const id of CAR_IDS) { const cells = styles.map((s) => cell(id, s)); if (!cells[0].length) continue; const t = cells.map((c) => mean(c.map((x) => x.time))), b = Math.min(...t); bests.push(b);
    console.log(id.padEnd(12) + cells.map((c, i) => `${F(t[i])} (${F(mean(c.map((x) => x.stops)))}/${F(mean(c.map((x) => x.boost)), 0)}/${F(mean(c.map((x) => x.limp)), 0)})`.padStart(20)).join('') + `   ${F(b)}  best lap ${F(Math.min(...cells.flat().map((x) => x.best)))}`); }
  console.log(`spread of the best times: ${F(100 * (Math.max(...bests) / Math.min(...bests) - 1), 2)} %`);
}

function printPit(jobs, results) {
  for (let i = 0; i < jobs.length; i++) { const c = results[i].cars[0]; console.log(jobs[i].carId.padEnd(12), 'laps', c.laps.map((x) => F(x)).join(' '), 'stops', c.stops, 'lane', F(c.lane), 'pump', F(c.pump)); }
}

if (!isMainThread && workerData?.tune) {
  for (const [id, patch] of Object.entries(workerData.tune)) Object.assign(CARS[id], patch);
  const w = world();
  parentPort.on('message', (job) => { if (!job) process.exit(0); parentPort.postMessage(runRace(w, job)); });
  parentPort.postMessage('ready');
} else if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
