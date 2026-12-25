// Dev pages only: a pretend race shaped like docs/CONTRACT.md, and an offline renderer that runs the real audio code against it.
import { CARS } from '../sim/cars.js';
import { createCore } from './core.js';
import { SR, kWeight } from './synth.js';

export function makeCar(i, id, human = -1) {
  const s = CARS[id];
  return { i, id, human, name: s.name, x: i * 4, y: 0, z: 0, yaw: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0, v: 0, speed: 0, top: s.top, steer: 0, throttle: 0, braking: false, boosting: false, boostKind: null, hold: 0,
    drift: 0, driftTier: 0, slip: 0, grounded: true, airTime: 0, surf: 0, susp: 0, impact: 0, fuel: s.tank * 0.8, tank: s.tank, limping: false, pumping: false, station: -1, item: null, lap: 1, pos: i + 1, finished: false, respawn: 0, immune: 0, spin: 0, zone: 'scrapyard' };
}
export function makeRace(ids, humans) {
  const cars = ids.map((id, i) => makeCar(i, id, i < humans ? i : -1));
  return { time: 0, phase: 'racing', laps: 3, cars, order: cars.map((c) => c.i), hazards: [], pickups: [], slicks: [], harpoons: [] };
}
/** Simple longitudinal motion so gears and load behave as they will in the game. */
export function drive(car, throttle, dt, { boost = false, brake = false } = {}) {
  const s = CARS[car.id], cap = s.top * (boost ? s.boostMul : car.limping ? 0.45 : 1); car.throttle = throttle; car.braking = brake;
  car.hold = boost ? car.hold + dt : Math.max(0, car.hold - 2 * dt); car.boosting = boost; car.boostKind = boost ? car.boostKind || 'fuel' : null;
  if (brake) car.v = Math.max(0, car.v - 38 * dt); else car.v += (s.accel + (boost ? s.boostAccel : 0)) * throttle * (1 - car.v / cap) * 1.25 * dt - (throttle ? 0 : 4 * dt);
  car.v = Math.max(0, car.v); car.speed = Math.abs(car.v); car.z += car.v * dt; car.airTime = car.grounded ? 0 : car.airTime + dt; return car;
}

/** Render `sec` seconds; fn(core, t, dt, frame) is called 60 times a second exactly as the game would call it. */
export async function renderScene(kit, room, sec, fn, opts = {}) {
  const ctx = new OfflineAudioContext(2, Math.round(sec * SR), SR), core = await createCore(ctx, kit, room, opts), dt = 1 / 60; let failed = null;
  for (let k = 0; k < sec * 60; k++) ctx.suspend(k * dt).then(async () => {
    try { fn(core, k * dt, dt, k); core.tick(); await core.engines.sync(); } catch (e) { failed = failed || e; }
    ctx.resume();
  });
  const t0 = performance.now(), out = await ctx.startRendering(); if (failed) throw failed;
  return { L: out.getChannelData(0), R: out.getChannelData(1), ms: performance.now() - t0, core };
}

const db = (x) => 10 * Math.log10(x + 1e-12);
/** Loudness (BS.1770 with gating), loudest 0.4 s and 3 s, sample peak, crest, share of near-silence, NaN count, and octave balance. */
export function measure(L, R = L) {
  const kl = kWeight(), kr = kWeight(), h = SR / 10, blocks = []; let acc = 0, peak = 0, bad = 0, over = 0, corr = 0, ll = 0, rr = 0;
  for (let i = 0; i < L.length; i++) {
    const a = L[i], b = R[i]; if (!Number.isFinite(a + b)) bad++; const m = Math.max(Math.abs(a), Math.abs(b)); if (m > peak) peak = m; if (m > 0.9) over++;
    corr += a * b; ll += a * a; rr += b * b; const x = kl(a), y = kr(b); acc += x * x + y * y; if ((i + 1) % h === 0) { blocks.push(acc / h); acc = 0; }
  }
  const win = (n) => { const o = []; for (let i = 0; i + n <= blocks.length; i++) { let s = 0; for (let k = 0; k < n; k++) s += blocks[i + k]; o.push(s / n); } return o.length ? o : [blocks.reduce((s, x) => s + x, acc / h) / Math.max(1, blocks.length)]; };
  const lufs = (p) => db(p) - 0.691, m4 = win(4), abs = m4.filter((p) => lufs(p) > -70), mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), gate = lufs(mean(abs)) - 10, kept = abs.filter((p) => lufs(p) > gate), s3 = win(30).map(lufs).sort((a, b) => a - b);
  const r1 = (x) => Math.round(x * 10) / 10;
  return { lufs: r1(lufs(mean(kept))), maxM: r1(lufs(Math.max(...m4))), maxS: r1(s3.at(-1)), range: r1((s3[Math.floor(s3.length * 0.95)] ?? 0) - (s3[Math.floor(s3.length * 0.1)] ?? 0)), peak: Math.round(peak * 1000) / 1000, punch: r1(20 * Math.log10(peak + 1e-9) - lufs(mean(kept))), over, silent: Math.round(100 * blocks.filter((p) => lufs(p) < -60).length / Math.max(1, blocks.length)), width: Math.round(100 * corr / (Math.sqrt(ll * rr) + 1e-12)) / 100, bad };
}

// ---- spectra ------------------------------------------------------------------------------------------------------
export function fft(re, im) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, half = len >> 1; for (let k = 0; k < half; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < n; i += len) { const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } } }
}
/** Average power spectrum. Returns { hz(bin), p } with p in linear power. */
export function spectrum(x, from = 0, sec = x.length / SR, N = 8192) {
  const p = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N); let n = 0; const end = Math.min(x.length, (from + sec) * SR);
  for (let s = Math.floor(from * SR); s + N <= end || n === 0; s += N / 2) { for (let i = 0; i < N; i++) { re[i] = (x[s + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; } fft(re, im); for (let i = 0; i < N / 2; i++) p[i] += re[i] * re[i] + im[i] * im[i]; n++; if (s + N > end) break; }
  for (let i = 0; i < N / 2; i++) p[i] /= n; return { p, bin: SR / N };
}
export const BANDS = [[20, 60], [60, 150], [150, 500], [500, 1500], [1500, 4000], [4000, 9000], [9000, 20000]];
/** Percent of the energy in each band, and the spectral centroid (Hz). */
export function balance(x, from, sec) {
  const { p, bin } = spectrum(x, from, sec); let tot = 0, c = 0; const b = BANDS.map(() => 0);
  for (let i = 1; i < p.length; i++) { const f = i * bin; tot += p[i]; c += p[i] * f; const k = BANDS.findIndex(([lo, hi]) => f >= lo && f < hi); if (k >= 0) b[k] += p[i]; }
  return { bands: b.map((v) => Math.round(1000 * v / tot) / 10), centroid: Math.round(c / tot) };
}

/** How clearly something at time t cuts through: the biggest jump of any band over the second before, in dB. */
export function prominence(x, t) {
  const N = 4096, band = (at) => { const { p, bin } = spectrum(x, at, N / SR, N); return BANDS.slice(1).map(([lo, hi]) => { let s = 0; for (let i = Math.ceil(lo / bin); i < hi / bin; i++) s += p[i] || 0; return s; }); };
  const base = BANDS.slice(1).map(() => 0), top = base.slice(); for (let k = 0; k < 10; k++) band(t - 0.95 + k * 0.085).forEach((v, i) => { base[i] += v / 10; }); for (let k = 0; k < 10; k++) band(t + k * 0.055).forEach((v, i) => { top[i] = Math.max(top[i], v); });
  return Math.max(...top.map((v, i) => db(v / base[i])));
}

const RAMP = [[0, 8, 8, 14], [0.25, 60, 16, 74], [0.5, 158, 40, 70], [0.72, 232, 104, 38], [0.9, 250, 196, 72], [1, 255, 250, 220]];
const ink = (v) => { let k = 1; while (k < RAMP.length - 1 && v > RAMP[k][0]) k++; const a = RAMP[k - 1], b = RAMP[k], t = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))); return [1, 2, 3].map((i) => a[i] + (b[i] - a[i]) * t); };
/** Log-frequency spectrogram (30 Hz - 16 kHz, 75 dB range) with the waveform on top. */
export function drawSpectrogram(g, x, X, Y, W, H, label) {
  const N = 4096, wave = Math.round(H * 0.2), sh = H - wave, img = g.createImageData(W, sh), re = new Float64Array(N), im = new Float64Array(N), rows = new Float32Array(W * sh); let top = -200;
  for (let cx = 0; cx < W; cx++) {
    const mid = Math.floor((cx + 0.5) / W * x.length) - N / 2; for (let i = 0; i < N; i++) { re[i] = (x[mid + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); im[i] = 0; } fft(re, im);
    for (let y = 0; y < sh; y++) { const f0 = 30 * (16000 / 30) ** ((sh - y - 1) / sh), f1 = 30 * (16000 / 30) ** ((sh - y) / sh), a = Math.floor(f0 / SR * N), b = Math.max(a + 1, Math.ceil(f1 / SR * N)); let m = 0; for (let i = a; i < b; i++) m = Math.max(m, re[i] * re[i] + im[i] * im[i]); const v = db(m) + 3 * Math.log2(f0 / 200) * 0.6; rows[y * W + cx] = v; if (v > top) top = v; }
  }
  for (let i = 0; i < rows.length; i++) { const [r, gg, b] = ink(Math.max(0, 1 + (rows[i] - top) / 75)); img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, X, Y + wave); g.fillStyle = '#17130f'; g.fillRect(X, Y, W, wave); g.fillStyle = '#d9a35a';
  for (let cx = 0; cx < W; cx++) { let lo = 0, hi = 0; for (let i = Math.floor(cx / W * x.length); i < (cx + 1) / W * x.length; i++) { if (x[i] < lo) lo = x[i]; if (x[i] > hi) hi = x[i]; } g.fillRect(X + cx, Y + wave / 2 - hi * wave / 2, 1, Math.max(1, (hi - lo) * wave / 2)); }
  g.font = '10px Consolas, monospace'; g.fillStyle = 'rgba(240,230,210,.55)'; for (const f of [100, 1000, 10000]) { const y = Y + H - Math.log(f / 30) / Math.log(16000 / 30) * sh; g.fillRect(X, y, 5, 1); g.fillText(f >= 1000 ? f / 1000 + 'k' : f, X + 7, y + 3); }
  g.font = 'bold 12px Consolas, monospace'; g.fillStyle = '#fff3d8'; g.fillText(label, X + 6, Y + 13);
}
