// Where every fixed thing beside the road stands: gas stations, start gantry, warning boards, chevrons, zone signs.
// Pure layout shared by the simulation (colliders, bays) and by world/ (what it looks like), so both always agree.
import { LANE, ZONES } from './track.js';

/** Pump positions along the lane, metres from the middle of the station (minus = first one the driver reaches). */
export const BAYS = [-10.5, -3.5, 3.5, 10.5];
const PUMP = LANE.gap + LANE.width + 1.0;          // metres outside the road edge: just beyond the lane's far side
export const START_S = 160;

/** Ground pose `off` metres outside the road edge (side -1 = the driver's left). */
function beside(track, s, off, side = -1) {
  const p = track.at(s), lat = side * (p.hw + off), q = track.at(s, lat);
  return { s: track.wrap(s), lat, x: q.x, y: q.y, z: q.z, yaw: q.yaw };
}

/** Everything that stands at one station. All poses are ground points; yaw is the driving direction there. */
export function stationLayout(track, st) {
  const at = (a, off) => beside(track, st.s + a, off);
  return {
    id: st.id, name: st.name, zone: st.zone, s: st.s, origin: at(0, PUMP),
    pumps: BAYS.map((a) => at(a, PUMP)),
    posts: [-13.2, 0, 13.2].map((a) => at(a, PUMP + 1.7)),        // canopy posts, behind the pumps
    mast: at(-25, PUMP + 2.4),                                    // the tall sign, on the approach side
    tank: at(1.5, PUMP + 9.5), hut: at(-10.5, PUMP + 8.4),
    drums: [at(16.6, PUMP + 0.6), at(17.4, PUMP + 1.3), at(16.9, PUMP + 2.1), at(-16.4, PUMP + 1.2), at(6.9, PUMP + 3.3)],
  };
}

/** Index of the pump nearest to lap distance s at this station. */
export function bayAt(track, st, s) {
  const a = track.delta(st.s, s); let best = 0;
  for (let i = 1; i < BAYS.length; i++) if (Math.abs(BAYS[i] - a) < Math.abs(BAYS[best] - a)) best = i;
  return best;
}

/** Feet of the start gantry. The left tower stands beyond the exit of the pump lane, so nobody leaves the pumps into it. */
export function gantryLayout(track) {
  return { s: START_S, left: beside(track, START_S, LANE.gap + LANE.width + 4.2), right: beside(track, START_S, 3.6, 1), mid: track.at(START_S) };
}

// True if a point `off` metres outside the main road's edge is on or beside a shortcut.
function onShortcut(track, p, margin) {
  for (const r of track.shortcuts) for (let i = 0; i < r.n; i += 2) if (Math.hypot(r.x[i] - p.x, r.z[i] - p.z) < r.hw[i] + margin) return true;
  return false;
}

/** Fuel boards 200 m and 100 m before each station, on the left like the lane. A board that would stand in a side road moves towards the station. */
export function fuelBoards(track) {
  const out = [];
  for (const st of track.stations) for (const dist of [200, 100]) {
    let d = dist, p = beside(track, st.s - d, 2.6);
    while (onShortcut(track, p, 2.5) && d > dist - 60) { d -= 5; p = beside(track, st.s - d, 2.6); }
    out.push({ ...p, station: st.id, dist });
  }
  return out;
}

/**
 * Chevron boards on the outside of every corner tighter than `radius`, from the braking zone to the exit.
 * dir: +1 the road bends right, -1 left. They are soft: cars knock them flat.
 */
export function chevrons(track, radius = 62) {
  const out = [], m = track.main; let i = 0;
  const tight = (k) => Math.abs(m.curv[(k + m.n) % m.n]) > 1 / radius;
  while (i < m.n && tight(i)) i++;
  for (let k = i; k < i + m.n; k++) {
    if (!tight(k) || tight(k - 1)) continue;
    let e = k; while (tight(e)) e++;
    const dir = Math.sign(m.curv[(k + ((e - k) >> 1)) % m.n]), s0 = k * m.ds - 14, s1 = e * m.ds + 2, n = Math.max(3, Math.round((s1 - s0) / 9));
    for (let j = 0; j <= n; j++) { const p = beside(track, s0 + (s1 - s0) * j / n, 2.2, -dir); if (!onShortcut(track, p, 1.5)) out.push({ ...p, dir }); }
  }
  return out;
}

/** One painted board where each zone begins, on the driver's right, clear of side roads. */
export function zoneSigns(track) {
  const m = track.main;
  return ZONES.map((zone, z) => {
    let first = 0; for (let i = 0; i < m.n; i++) if (m.zone[i] === z && m.zone[(i + m.n - 1) % m.n] !== z) first = i;
    let s = first * m.ds + 10, p = beside(track, s, 4.6, 1); for (let k = 0; k < 12 && onShortcut(track, p, 4); k++) { s += 6; p = beside(track, s, 4.6, 1); }
    return { ...p, zone };
  });
}

/**
 * Colliders of the stations and the start gantry, in the format of sim/terrain.js. Register each with terrain.addCollider.
 * Only things a car could reach are listed; boards and chevrons are soft on purpose.
 */
export function stationColliders(track) {
  const out = [], circle = (p, r, h, kind) => out.push({ type: 'circle', x: p.x, z: p.z, r, top: p.y + h, bounce: 0.3, kind });
  for (const st of track.stations) {
    const L = stationLayout(track, st);
    for (const p of L.pumps) circle(p, 0.62, 2.9, 'pump');
    for (const p of L.posts) circle(p, 0.34, 6, 'post');
    circle(L.mast, 0.9, 16, 'post'); circle(L.tank, 2.9, 5, 'tank'); circle(L.hut, 3.0, 4, 'hut');
    for (const p of L.drums) circle(p, 0.42, 1, 'drum');
    // the bumper rail between the pumps: keeps a sliding car in the lane instead of among the hoses
    for (let i = 0; i < L.pumps.length - 1; i++) { const a = L.pumps[i], b = L.pumps[i + 1]; out.push({ type: 'seg', ax: a.x, az: a.z, bx: b.x, bz: b.z, r: 0.12, top: Math.max(a.y, b.y) + 0.8, bounce: 0.15, kind: 'rail' }); }
  }
  const g = gantryLayout(track);
  circle(g.left, 1.7, 12, 'gantry'); circle(g.right, 1.7, 12, 'gantry');
  return out;
}
