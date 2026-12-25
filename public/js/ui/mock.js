// A fake race with the exact shape of docs/CONTRACT.md, for the UI dev pages. It fakes driving along the real track; it is not the sim.
import { AI_COLORS, PLAYER_COLORS } from '../config.js';
import { CARS } from '../sim/cars.js';
import { START_S } from '../sim/stations.js';
import { createTrack } from '../sim/track.js';
import { C, rng } from './paint.js';

const AI = [['oxcart', 'Rust'], ['blacklung', 'Cinder'], ['motherlode', 'Tallow'], ['thornback', 'Nettle'], ['kingsnake', 'Gravel'], ['wishbone', 'Marrow'], ['oxcart', 'Ballast']];
const HUMAN_CARS = ['kingsnake', 'wishbone', 'blacklung', 'motherlode'];

function car(i, human, id, name) {
  const c = CARS[id];
  return { i, id, human, name, color: human >= 0 ? PLAYER_COLORS[human] : AI_COLORS[i % AI_COLORS.length], persona: null, x: 0, y: 0, z: 0, yaw: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0, v: 0, speed: 0, top: c.top,
    steer: 0, throttle: 1, braking: false, boosting: false, boostKind: null, hold: 0, drift: 0, driftTier: 0, slip: 0, grounded: true, airTime: 0, surf: 1, susp: 0, impact: 0, fuel: c.tank * (0.35 + 0.6 * ((i * 0.37) % 1)), tank: c.tank, limping: false,
    pumping: false, station: -1, drafting: false, item: null, lap: 2, s: 0, progress: 0, pos: i + 1, wrongWay: false, finished: false, finishTime: 0, lapTimes: [67.42], bestLap: 67.42, respawn: 0, immune: 0, spin: 0, zone: 'scrapyard',
    nextPump: { station: 0, dist: 0 }, needNext: 0, needFinish: 0, stats: { boostTime: 0, pumpTime: 0, stops: 0, burned: 0, airTime: 0, stolen: 0, topSpeed: 0, trace: [] }, prev: {} };
}

/** state: normal | low | empty | pump | boost | count | go | final | wrong | lap | finish. */
export function createMockRace({ players = 1, state = 'normal', laps = 3 } = {}) {
  const track = createTrack(), cars = [];
  for (let i = 0; i < 8; i++) cars.push(i < players ? car(i, i, HUMAN_CARS[i], `P${i + 1}`) : car(i, -1, ...AI[i - players]));
  const race = { time: state === 'count' ? -2.6 : state === 'go' ? 0.2 : 84.6, phase: state === 'count' ? 'countdown' : 'racing', laps, track, cars, order: [], hazards: [], pickups: [], slicks: [], harpoons: [], drainEvents: () => [] };
  const base = state === 'count' || state === 'go' ? track.L - 60 : 1450, lap = state === 'final' || state === 'finish' ? laps : 2, tmp = {};
  cars.forEach((c, i) => { c.lap = lap; c.progress = (lap - 1) * track.L + base + [70, 20, 160, -40, 110, -90, 210, -160][i]; });
  const h = cars.filter((c) => c.human >= 0);
  for (const c of h) {
    c.fuel = c.tank * 0.62;
    if (state === 'low') c.fuel = c.tank * (0.16 - c.human * 0.03);
    if (state === 'empty') { c.fuel = 0; c.limping = true; }
    if (state === 'pump') { c.fuel = c.tank * 0.22; c.station = 2; c.pumping = c.human !== 1; c.progress = track.L + 1818; }
    if (state === 'boost') { c.boosting = true; c.boostKind = 'fuel'; }
    if (state === 'wrong') c.wrongWay = true;
    if (state === 'finish') { c.finished = true; c.finishTime = 198.36 + c.human * 2.4; }
    c.item = ['harpoon', null, 'oil', 'ether'][c.human];
  }
  if (state === 'normal') { if (h[1]) h[1].drafting = true; if (h[2]) { h[2].drift = 1; h[2].driftTier = 1; } if (h[3]) { h[3].drift = -1; h[3].driftTier = 2; h[3].fuel = h[3].tank * 0.31; } }
  race.step = (dt) => {
    race.time += dt; if (race.time > 0 && race.phase === 'countdown') race.phase = 'racing';
    const k = (c) => CARS[c.id];
    for (const c of cars) {
      const go = race.time < 0 || c.pumping || c.finished ? 0 : c.limping ? 0.45 : c.wrongWay ? 0.3 : 0.82 + 0.1 * Math.sin(race.time * 0.3 + c.i);
      c.speed = c.v = c.top * go * (c.boosting ? k(c).boostMul : 1); c.throttle = go ? 1 : 0; c.progress += c.speed * dt * (c.wrongWay ? -1 : 1); c.s = track.wrap(c.progress);
      const burn = k(c).burn;
      if (c.boosting) { c.hold += dt; c.fuel -= dt * (burn + k(c).boostBurn * Math.min(2.5, 1 + 0.35 * c.hold)); if (c.hold > 3.2 || c.fuel < c.tank * 0.1) { c.hold = 0; c.boosting = false; c.boostKind = null; c.rest = 1.2; } }
      else if (c.pumping) c.fuel = Math.min(c.tank, c.fuel + 20 * dt); else if (!c.finished && race.time > 0) c.fuel = Math.max(0, c.fuel - burn * dt);
      if (c.rest > 0 && (c.rest -= dt) <= 0 && c.human >= 0 && state === 'boost') { c.boosting = true; c.boostKind = 'fuel'; if (c.fuel < c.tank * 0.3) c.fuel = c.tank * 0.8; }
      track.nextStation(c.s, c.nextPump); c.needNext = c.nextPump.dist / (c.top * 0.9) * burn; c.needFinish = Math.max(0, laps * track.L - c.progress) / (c.top * 0.9) * burn;
      const p = track.at(c.s, c.pumping ? track.stations[2].lane : (c.i % 3 - 1) * 4, undefined, tmp); c.x = p.x; c.y = p.y; c.z = p.z; c.yaw = p.yaw + (c.wrongWay ? Math.PI : 0); c.zone = p.zone;
    }
    race.order = cars.map((c) => c.i).sort((a, b) => cars[b].progress - cars[a].progress); race.order.forEach((i, p) => { cars[i].pos = p + 1; });
  };
  race.step(0);
  return race;
}

/** A finished race with believable fuel traces, for the results screen. */
export function createMockResults({ players = 2, laps = 3 } = {}) {
  const race = createMockRace({ players, laps, state: 'normal' }), L = race.track.L, total = laps * L, r = rng(12);
  const appetite = [0.36, 0.1, 0.5, 0.22, 0.05, 0.4, 0.16, 0.12];
  for (const c of race.cars) {
    const k = CARS[c.id], want = appetite[c.i], st = c.stats; let fuel = k.tank * 0.92, t = 0, stopAt = -1, boost = false, left = 0;
    for (let s = 0; s <= total; s += 20) {
      if ((left -= 20) <= 0) { boost = r() < want && fuel > k.tank * 0.14; left = 60 + r() * 220; }
      if (fuel < k.tank * 0.1) boost = false;
      const v = (k.top * (0.88 + 0.02 * r())) * (boost ? 1.24 : 1), dt = 20 / v, use = dt * (k.burn + (boost ? k.boostBurn * 1.35 : 0));
      t += dt; fuel = Math.max(0, fuel - use); st.burned += use; if (boost) st.boostTime += dt;
      const next = race.track.stations.find((q) => Math.abs(race.track.delta(q.s, START_S + s)) < 10), rest = (total - s) / 45 * k.burn * (1 + want * 2);
      if (next && s - stopAt > 300 && fuel < Math.min(k.tank * 0.45, rest)) { stopAt = s; const fill = Math.min(k.tank - fuel, Math.max(8, rest - fuel)); st.trace.push([s, fuel, false]); fuel += fill; const p = fill / 20 + 0.5; t += p + 3.4; st.pumpTime += p; st.stops++; }
      st.trace.push([s, fuel, boost]);
    }
    st.airTime = 3 + r() * 6; st.stolen = c.i === 1 ? 11.4 : 0; st.topSpeed = k.top * k.boostMul; c.fuel = fuel; c.finished = true; c.finishTime = t + 2; c.progress = total;
    const a = t * (0.335 + r() * 0.01), b = t * (0.328 + r() * 0.01); c.lapTimes = [a, b, t + 2 - a - b]; c.bestLap = Math.min(...c.lapTimes);
  }
  race.phase = 'over'; race.order = race.cars.map((c) => c.i).sort((a, b) => race.cars[a].finishTime - race.cars[b].finishTime); race.order.forEach((i, p) => { race.cars[i].pos = p + 1; });
  race.time = race.cars[race.order[7]].finishTime;
  return race;
}

/** Paints a stand-in for the 3D world: dusk sky, mesas, sand and a road with one car on it. */
export function paintBackdrop(g, x, y, w, h, seed = 1, cars = [0.5]) {
  const r = rng(seed * 97), hz = y + h * 0.46; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  const sky = g.createLinearGradient(0, y, 0, hz); sky.addColorStop(0, '#4E6F78'); sky.addColorStop(0.55, '#C79B6C'); sky.addColorStop(1, '#F3C98A'); g.fillStyle = sky; g.fillRect(x, y, w, h);
  const sx = x + w * (0.2 + r() * 0.6), sun = g.createRadialGradient(sx, hz - h * 0.1, 0, sx, hz - h * 0.1, h * 0.4); sun.addColorStop(0, 'rgba(255,244,206,1)'); sun.addColorStop(0.1, 'rgba(255,226,160,.8)'); sun.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = sun; g.fillRect(x, y, w, h);
  for (const [col, top] of [['#A97C5C', 0.16], ['#8B5A3C', 0.09]]) { g.fillStyle = col; g.beginPath(); g.moveTo(x, hz); let px = x; while (px < x + w) { const mw = w * (0.05 + r() * 0.16), mh = h * top * (0.3 + r()); g.lineTo(px, hz - mh * 0.7); g.lineTo(px + mw * 0.12, hz - mh); g.lineTo(px + mw * 0.85, hz - mh); g.lineTo(px + mw, hz - mh * 0.4); px += mw; } g.lineTo(x + w, hz); g.fill(); }
  const sand = g.createLinearGradient(0, hz, 0, y + h); sand.addColorStop(0, '#D79A5B'); sand.addColorStop(1, '#A8622F'); g.fillStyle = sand; g.fillRect(x, hz, w, h);
  g.fillStyle = 'rgba(66,46,38,.8)'; g.beginPath(); g.moveTo(x + w * 0.49, hz); g.lineTo(x + w * 0.51, hz); g.lineTo(x + w * 0.95, y + h); g.lineTo(x + w * 0.05, y + h); g.fill();
  for (let i = 0; i < 60; i++) { const q = r() ** 2, py = hz + (h * 0.54) * q; g.fillStyle = r() < 0.5 ? 'rgba(90,50,26,.35)' : 'rgba(240,190,120,.3)'; g.fillRect(x + r() * w, py, w * 0.03 * (0.2 + q), 1 + 5 * q); }
  cars.forEach((cx, i) => { const s = h * 0.17, bx = x + w * cx, by = y + h * 0.74; g.fillStyle = 'rgba(30,18,12,.5)'; g.beginPath(); g.ellipse(bx, by, s * 0.95, s * 0.16, 0, 0, 7); g.fill(); g.fillStyle = '#17120E'; g.fillRect(bx - s * 0.7, by - s * 0.42, s * 0.3, s * 0.45); g.fillRect(bx + s * 0.4, by - s * 0.42, s * 0.3, s * 0.45);
    g.fillStyle = ['#8f1d14', '#2f8f86', '#2b2b2e', '#c98a1e'][(seed + i) % 4]; g.beginPath(); g.moveTo(bx - s * 0.6, by - s * 0.12); g.lineTo(bx - s * 0.62, by - s * 0.55); g.lineTo(bx - s * 0.36, by - s * 0.92); g.lineTo(bx + s * 0.36, by - s * 0.92); g.lineTo(bx + s * 0.62, by - s * 0.55); g.lineTo(bx + s * 0.6, by - s * 0.12); g.fill(); g.fillStyle = C.fuelHot; g.fillRect(bx - s * 0.5, by - s * 0.45, s * 0.2, s * 0.07); g.fillRect(bx + s * 0.3, by - s * 0.45, s * 0.2, s * 0.07); });
  g.restore();
}
