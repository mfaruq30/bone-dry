// Draws the baked map to a PNG: node tools/mapview.mjs [out.png] [zone]   (hillshade, surfaces, walls, ramps, props, stations)
import { deflateSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { createTrack, WATER_Y } from '../public/js/sim/track.js';
import { createTerrain } from '../public/js/sim/terrain.js';
import zones from '../public/js/sim/zones/index.js';
const out = process.argv[2] || 'shots/map.png', only = process.argv[3];
let t0 = performance.now(); const track = createTrack(), T = createTerrain(track, zones); const ms = performance.now() - t0;
let x0 = -600, z0 = -600, x1 = 600, z1 = 600;
if (only) { x0 = z0 = 1e9; x1 = z1 = -1e9; const k = track.zones.indexOf(only); for (let i = 0; i < track.n; i++) if (track.zone[i] === k) { x0 = Math.min(x0, track.x[i]); x1 = Math.max(x1, track.x[i]); z0 = Math.min(z0, track.z[i]); z1 = Math.max(z1, track.z[i]); } x0 -= 80; z0 -= 80; x1 += 80; z1 += 80; }
const px = 1200, sc = Math.max(x1 - x0, z1 - z0) / px, W = Math.round((x1 - x0) / sc), H = Math.round((z1 - z0) / sc), img = Buffer.alloc(W * H * 3);
const COL = [[70, 66, 64], [176, 122, 74], [150, 104, 76], [226, 216, 198], [214, 160, 92], [198, 142, 86], [84, 74, 40], [70, 130, 140], [30, 70, 92]];
const n = {}; let minH = 1e9, maxH = -1e9;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = x0 + (i + .5) * sc, z = z0 + (j + .5) * sc, h = T.ground(x, z); minH = Math.min(minH, h); maxH = Math.max(maxH, h); T.normal(x, z, n); const l = Math.max(.25, n.x * -.5 + n.y * .72 + n.z * -.48) * 1.05, c = COL[T.surface(x, z)], onRoad = T.edge(x, z) < 0 ? .8 : 1; const o = (j * W + i) * 3; for (let k = 0; k < 3; k++) img[o + k] = Math.min(255, c[k] * l * onRoad); }
const dot = (x, z, r, c) => { const a = Math.round((x - x0) / sc), b = Math.round((z - z0) / sc); for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const u = a + i, v = b + j; if (u >= 0 && v >= 0 && u < W && v < H) c.forEach((q, k) => { img[(v * W + u) * 3 + k] = q; }); } };
const line = (ax, az, bx, bz, c) => { const m = Math.ceil(Math.hypot(bx - ax, bz - az) / sc) + 1; for (let i = 0; i <= m; i++) dot(ax + (bx - ax) * i / m, az + (bz - az) * i / m, 0, c); };
for (const c of T.colliders) c.type === 'seg' ? line(c.ax, c.az, c.bx, c.bz, c.kind === 'cliff' ? [120, 20, 20] : c.kind === 'ramp' ? [255, 255, 0] : [255, 90, 30]) : dot(c.x, c.z, Math.max(1, Math.round(c.r / sc)), [40, 30, 60]);
for (const d of T.decks) for (let i = d.i0; i < d.i1; i++) line(d.route.x[i], d.route.z[i], d.route.x[i + 1], d.route.z[i + 1], [120, 80, 40]);
for (const s of T.track.stations) dot(s.x, s.z, 3, [0, 230, 90]);
for (const p of T.pickups) dot(p.x, p.z, 1, [255, 0, 200]);
for (const h of T.hazards) if (h.x !== undefined) dot(h.x, h.z, 2, [255, 0, 0]);
for (let s = 0; s < track.L; s += 100) { const p = track.at(s); dot(p.x, p.z, 1, [255, 255, 255]); }
const crcT = Array.from({ length: 256 }, (_, i) => { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); let c = ~0; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); const l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(~c >>> 0); return Buffer.concat([l, b, e]); };
const ih = Buffer.alloc(13); ih.writeUInt32BE(W); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2; const raw = Buffer.alloc(H * (W * 3 + 1)); for (let j = 0; j < H; j++) img.copy(raw, j * (W * 3 + 1) + 1, j * W * 3, (j + 1) * W * 3);
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
console.log(`bake ${ms.toFixed(0)} ms | height ${minH.toFixed(1)}..${maxH.toFixed(1)} | colliders ${T.colliders.length} (cliff ${T.steepCount}) | ramps ${T.ramps.length} decks ${T.decks.length} props ${T.props.length} hazards ${T.hazards.length} pickups ${T.pickups.length} | ${out}`);
// road checks: steepest slope across the road, height error against the centreline, cliffs on the road
let worst = 0, ws = 0, err = 0, es = 0, cl = 0; const p = {};
for (let s = 0; s < track.L; s += 2) { track.at(s, 0, undefined, p); const e = Math.abs(T.ground(p.x, p.z) - p.y); if (e > err) { err = e; es = s; } for (const f of [-.95, -.5, .5, .95]) { const q = track.at(s, f * p.hw); T.normal(q.x, q.z, n); const sl = Math.hypot(n.x, n.z) / n.y; if (sl > worst) { worst = sl; ws = s; } for (const c of T.query(q.x, q.z)) if (c.type === 'seg' && c.kind === 'cliff' && Math.hypot((c.ax + c.bx) / 2 - q.x, (c.az + c.bz) / 2 - q.z) < 1.2) cl++; } }
console.log(`road: worst slope ${worst.toFixed(2)} at s ${ws} | centre height error ${err.toFixed(2)} m at s ${es} | cliff pieces touching the road ${cl} | water y ${WATER_Y}`);
