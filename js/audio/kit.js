// The sound kit: every one-shot, loop and instrument note, drawn once at load. No files, no downloads.
// Each entry is levelled to the same felt loudness, so gains elsewhere read as "how loud is this event".
import { SR, make, rng, ring, strike, sweep, svf, filter, peak, hiss, grains, bubbles, drive, gain, shape, fade, lay, loopify, saw, string, level, TAU } from './synth.js';

// Mode tables: [ratio, amp, decay per second]
const SKIN = [[1, 1, 3.4], [1.594, 0.6, 5.2], [2.136, 0.4, 7], [2.296, 0.28, 8], [2.653, 0.2, 10], [2.918, 0.16, 12], [3.5, 0.1, 16]];       // round membrane
const BAR = [[1, 1, 3], [2.756, 0.7, 4.5], [5.404, 0.45, 7], [8.933, 0.25, 12], [13.34, 0.12, 18]];                                          // free steel bar or tube
const SHEET = [[1, 1, 8], [1.41, 0.7, 10], [1.93, 0.8, 9], [2.62, 0.55, 12], [3.37, 0.5, 13], [4.71, 0.35, 16], [6.08, 0.3, 19], [8.3, 0.2, 24], [11.7, 0.12, 30]];   // dented panel
const DRUMCAN = [[1, 1, 9], [1.64, 0.85, 11], [2.51, 0.7, 12], [3.84, 0.5, 15], [6.05, 0.35, 20], [9.66, 0.2, 28]];                          // empty oil drum

const taiko = (seed, hz, sec, slap, body, long = 1) => () => {
  const r = rng(seed), b = make(sec), ph = SKIN.map(() => 0), n = b.length;
  for (let i = 0; i < n; i++) {
    const t = i / SR, base = hz * (1 + 0.85 * Math.exp(-t * 30) + 0.05 * Math.exp(-t * 4)); let s = 0;
    for (let k = 0; k < SKIN.length; k++) { const [f, a, d] = SKIN[k]; ph[k] += TAU * base * f / SR; s += a * Math.sin(ph[k]) * Math.exp(-t * d * long * hz / 58); }
    b[i] = s * Math.min(1, t * 900);
  }
  hiss(b, r, { amp: slap, decay: 80, lo: 500, hi: 5200 }); hiss(b, r, { amp: slap * 0.5, decay: 34, lo: 120, hi: 900 });
  ring(b, 178 * body, 1.35, 14); ring(b, 263 * body, 0.95, 18); ring(b, 431 * body, 0.3, 30);                        // the wooden shell, which is what a laptop speaker can play
  drive(b, 2.4); return level(b, -12, 0.2);
};

const crash = (seed, f, sec) => () => {
  const r = rng(seed), b = make(sec);
  sweep(b, 190, 68, 30, 1.1, 15); hiss(b, r, { amp: 1.4, decay: 17, lo: 220, hi: 7500, hiEnd: 1800, slide: 7 });
  for (const at of [0, 0.028 + 0.01 * r(), 0.075 + 0.02 * r(), 0.14 + 0.03 * r()]) {   // the panel folds in steps
    const g = Math.exp(-at * 7); strike(b, f * (1 + 0.25 * r()), 0.6 * g, SHEET, at, 0.62); hiss(b, r, { amp: 0.7 * g, at, decay: 34, lo: 600, hi: 9000 });
  }
  drive(b, 2.2); grains(b, r, { rate: 70, amp: 0.34, f: [1100, 7000], decay: [16, 60], at: 0.1, density: (x) => (1 - x) ** 1.9 });     // bolts and glass on the road
  return level(b, -12, 0.08);
};

const clang = (seed, f) => () => {
  const r = rng(seed), b = make(1.1);
  strike(b, f, 0.8, SHEET, 0, 0.75); strike(b, f * 1.71, 0.5, BAR, 0.004, 1.6); strike(b, f * 0.93, 0.35, SHEET, 0.05, 1.3);
  sweep(b, 190, 70, 30, 1, 20); hiss(b, r, { amp: 0.9, decay: 85, lo: 700, hi: 9000 });
  drive(b, 1.5); return level(b, -12, 0.1);
};

const horn = (hz, sec, blasts) => () => {                                             // two-trumpet truck air horn
  const b = make(sec), o = [1, 1.004, 1.26, 1.2645, 1.498].map((k, i) => [k, saw(i * 0.19)]), l = svf('lp', 1000, 0.8), r = rng(71); let e = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, on = blasts.some(([a, z]) => t >= a && t < z); e += ((on ? 1 : 0) - e) * (on ? 0.0011 : 0.00045);
    if (e < 1e-4) continue;
    const f = hz * (0.955 + 0.045 * Math.min(1, e * 1.15)); let s = 0; for (const [k, w] of o) s += w(f * k);
    b[i] = Math.tanh(l(s * 0.55 + 0.06 * r(), 350 + 3400 * e * e) * 1.7) * e;
  }
  peak(b, 620, 1.6, 0.9); peak(b, 1450, 2, 0.7); filter(b, 'hp', 130); return level(b, -13, 0.15);
};

const siren = () => {                                                                 // hand-cranked: two rotors, slow to spin up, long to die
  const sec = 4.6, b = make(sec), a = saw(0), c = saw(0.4), l = svf('lp', 2600, 0.7), r = rng(81);
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, up = 1 - Math.exp(-t * 2.1), f = 640 * up * (t < 2.3 ? 1 : Math.exp(-(t - 2.3) * 0.62)) + 14 * Math.sin(TAU * 1.7 * t);
    const e = Math.min(1, t * 2.2) * (t < 2.5 ? 1 : Math.exp(-(t - 2.5) * 1.25));
    b[i] = Math.tanh(1.8 * l(Math.sign(a(f)) * 0.42 + Math.sign(c(f * 1.2)) * 0.36 + 0.1 * r(), 500 + 3.2 * f)) * e;
  }
  peak(b, 1100, 1.4, 0.7); filter(b, 'hp', 170); return level(b, -14, 0.3);
};

const braam = (hz, sec, open) => () => {                                              // the big low horn: detuned stack, filter yawns open
  const cents = [-11, -4, 5, 12, 0, -7], w = cents.map((_, i) => saw(i * 0.17)), k = [1, 1, 1, 1, 0.5, 1.4983].map((m, i) => m * 2 ** (cents[i] / 1200)), b = make(sec), l = svf('lp', 400, 1.1), r = rng(91);
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, e = Math.min(1, t * 14) * Math.exp(-Math.max(0, t - sec * 0.35) * 2.6 / sec * 2); let s = 0;
    for (let j = 0; j < 6; j++) s += w[j](hz * k[j]);
    b[i] = Math.tanh(l(s * 0.34 + 0.05 * r(), 160 + open * Math.min(1, t * 7) * Math.exp(-t * 2.6 / sec)) * 2.4) * e;
  }
  peak(b, 330, 1.2, 0.5); return level(b, -13, 0.3);
};

const engineCough = (seed, n) => () => {
  const r = rng(seed), b = make(0.95); let t = 0.01;
  for (let i = 0; i < n; i++) { const g = 1 - i / (n + 1); sweep(b, 170, 62, 40, 1.1 * g, 22, t); hiss(b, r, { amp: 0.7 * g, at: t, decay: 34, lo: 200, hi: 2600 }); ring(b, 240, 0.4 * g, 26, t); t += 0.07 + 0.045 * i + 0.03 * Math.abs(r()); }
  drive(b, 2); return level(b, -14, 0.05);
};

// Rolling and sliding textures. All seamless loops of a little over two seconds.
const LOOP = 2.3, OVER = 0.25;
const loop = (seed, fn, loud = -16) => () => { const b = make(LOOP + OVER); fn(b, rng(seed)); return level(loopify(b, OVER), loud, 0); };
const wash = (b, r, amp, lo, hi) => { const h = svf('hp', lo), l = svf('lp', hi); for (let i = 0; i < b.length; i++) b[i] += amp * l(h(r())); return b; };
const squeal = (b, r, amp, notes, rough) => {                                         // rubber: noise-fed narrow bands that wander, chattering
  const bands = notes.map((f) => [f, svf('bp', f, 28), svf('lp', 1.6), svf('lp', 5)]), am = svf('lp', 85), am2 = svf('lp', 9);
  for (let i = 0; i < b.length; i++) {
    const n = r(), a = 1 + rough * 14 * am(r()) + 10 * am2(r()); let s = 0;
    for (const [f, bp, w1, w2] of bands) s += bp(n * 9, f * (1 + 13 * w1(r()) + 3 * w2(r())));
    b[i] += amp * Math.tanh(s * Math.max(0, a));
  }
  return b;
};

const KIT = {
  // ---- percussion shared by the music and the countdown
  war: taiko(11, 63, 1.2, 1.5, 1, 1.9), warB: taiko(12, 60, 1.2, 1.2, 0.96, 1.8), mid: taiko(13, 102, 0.7, 1.4, 1.3, 1.3), midB: taiko(14, 118, 0.6, 1.5, 1.5, 1.3), high: taiko(15, 214, 0.32, 2, 2.4, 1.2),
  rim: () => { const r = rng(16), b = make(0.16); ring(b, 1180, 0.8, 70); ring(b, 1930, 0.6, 90); ring(b, 3240, 0.35, 120); hiss(b, r, { amp: 0.6, decay: 260, lo: 900, hi: 8000 }); return level(b, -20); },
  anvil: () => { const r = rng(17), b = make(1.5); strike(b, 610, 0.7, BAR, 0, 1.3); strike(b, 613.5, 0.4, BAR, 0, 1.5); strike(b, 1430, 0.3, [[1, 1, 7], [1.52, 0.6, 9]], 0); hiss(b, r, { amp: 0.5, decay: 160, lo: 1500, hi: 11000 }); return level(b, -14, 0.3); },
  barrel: () => { const r = rng(18), b = make(0.8); strike(b, 211, 0.9, DRUMCAN); strike(b, 204, 0.4, DRUMCAN, 0.006); sweep(b, 160, 84, 30, 0.9, 16); hiss(b, r, { amp: 0.8, decay: 120, lo: 300, hi: 5000 }); drive(b, 1.6); return level(b, -13, 0.1); },
  barrelB: () => { const r = rng(19), b = make(0.8); strike(b, 247, 0.9, DRUMCAN, 0, 1.2); strike(b, 383, 0.4, DRUMCAN, 0.003, 1.3); hiss(b, r, { amp: 0.9, decay: 110, lo: 500, hi: 6500 }); drive(b, 1.5); return level(b, -13, 0.1); },
  pipe: () => { const r = rng(20), b = make(1.1); strike(b, 392, 0.8, BAR, 0, 1.9); strike(b, 396.5, 0.4, BAR, 0, 2.1); hiss(b, r, { amp: 0.4, decay: 170, lo: 900, hi: 7000 }); return level(b, -14, 0.2); },
  plate: () => {                                                                       // a car bonnet dropped on concrete
    const r = rng(21), b = make(1.9); strike(b, 148, 0.7, SHEET, 0, 0.5); strike(b, 333, 0.6, SHEET, 0.006, 0.5); hiss(b, r, { amp: 1, decay: 13, lo: 700, hi: 9000, hiEnd: 2600, slide: 3 });
    const f = svf('lp', 14); for (let i = 0; i < b.length; i++) b[i] *= 1 + 5 * f(r()); drive(b, 1.6); return level(b, -13, 0.4); },
  chain: () => { const r = rng(22), b = make(0.22); grains(b, r, { rate: 210, amp: 0.5, f: [2400, 9000], decay: [60, 170], density: (x) => (1 - x) ** 1.5 }); hiss(b, r, { amp: 0.25, decay: 45, lo: 3500, hi: 12000 }); return level(b, -20, 0.04); },
  boomLow: () => { const r = rng(23), b = make(2.6); sweep(b, 128, 44, 9, 1.3, 3.2); hiss(b, r, { amp: 0.9, decay: 7, lo: 60, hi: 900, hiEnd: 160 }); ring(b, 131, 0.8, 5); ring(b, 197, 0.5, 6.5); drive(b, 3); return level(b, -12, 0.5); },

  // ---- pitched instruments, all tuned to E
  bass: () => { const b = make(0.26), a = saw(0), c = saw(0.3), d = saw(0.6), l = svf('lp', 600, 2); for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] = l(a(41.203) * 0.3 + c(82.6) * 0.8 + d(123.9) * 0.3, 260 + 3400 * Math.exp(-t * 24)) * Math.min(1, t * 900) * Math.exp(-t * 11); } drive(b, 3.2); peak(b, 250, 1.2, 0.8); peak(b, 900, 1.6, 0.5); filter(b, 'hp', 62); return level(b, -14, 0.05); },
  chug: () => { const r = rng(24), b = make(0.42); lay(b, string(0.42, 82.407, r, { bright: 0.75, sustain: 0.962, damp: 0.5 }), 0, 1); lay(b, string(0.42, 123.47, r, { bright: 0.7, sustain: 0.955, damp: 0.5 }), 0.004, 0.7); lay(b, string(0.42, 41.203, r, { bright: 0.5, sustain: 0.95, damp: 0.6 }), 0, 0.8); filter(b, 'hp', 60); drive(b, 5); filter(b, 'lp', 1900, 0.8); filter(b, 'lp', 3800); peak(b, 175, 1.1, 2.2); peak(b, 700, 1.2, 0.5); shape(b, (t) => Math.exp(-t * 11)); filter(b, 'hp', 85); return level(b, -14, 0.08); },
  chord: () => { const r = rng(25), b = make(2.4); for (const [f, g, at] of [[82.407, 1, 0], [123.47, 0.8, 0.006], [164.81, 0.7, 0.012], [41.203, 0.6, 0]]) lay(b, string(2.4, f, r, { bright: 0.8, sustain: 0.9965, damp: 0.42 }), at, g); filter(b, 'hp', 60); drive(b, 6); filter(b, 'lp', 2100, 0.8); filter(b, 'lp', 4200); peak(b, 190, 1, 2); peak(b, 760, 1.1, 0.5); filter(b, 'hp', 85); return level(b, -15, 0.4); },
  pluck: () => { const r = rng(26), b = string(2.8, 164.81, r, { bright: 0.55, sustain: 0.9972, damp: 0.38, pick: 0.13 }); peak(b, 330, 2, 0.8); peak(b, 780, 2.6, 1.1); peak(b, 1640, 3, 0.7); hiss(b, r, { amp: 0.05, decay: 60, lo: 1200, hi: 5000 }); return level(b, -15, 0.5); },
  bow: () => {                                                                         // a saw blade played with a bow, E4
    const r = rng(27), b = make(3.4), a = saw(0), c = saw(0.5), n = svf('bp', 2300, 1.2), slow = svf('lp', 3);
    for (let i = 0; i < b.length; i++) { const t = i / SR, v = Math.min(1, t * 1.6), f = 329.63 * (1 + 0.0075 * v * Math.sin(TAU * 5.1 * t) + 0.12 * slow(r()) - 0.022 * Math.exp(-t * 9)); b[i] = (a(f) * 0.6 + c(f * 1.0035) * 0.4 + n(r()) * (0.35 + 0.8 * Math.exp(-t * 14))) * Math.min(1, t * 11) * (0.82 + 0.18 * Math.sin(TAU * 5.1 * t + 1)); }
    filter(b, 'lp', 3300, 0.8); peak(b, 660, 2.2, 1.1); peak(b, 1350, 2.6, 1); peak(b, 2700, 3, 0.5); filter(b, 'hp', 220); drive(b, 1.6); return level(b, -15, 0.3); },
  drone: () => {                                                                       // 8 s of strings through a tired amplifier
    const r = rng(28), over = 1, b = make(8 + over), w = [41.203, 41.36, 41.06, 61.735, 61.9, 82.407, 82.72].map((f, i) => [f, saw(i * 0.13), [1, 0.8, 0.8, 0.6, 0.5, 0.4, 0.35][i]]), l = svf('lp', 700, 0.9), s1 = svf('lp', 0.7), s2 = svf('lp', 9), hum = svf('bp', 380, 1.4);
    for (let i = 0; i < b.length; i++) { let s = 0; for (const [f, o, g] of w) s += g * o(f); const m = s1(r()) * 60; s = Math.tanh(s * 0.9) + 1.3 * hum(r()) * (0.4 + 6 * Math.abs(s2(r()))); b[i] = l(s, 520 + 260 * Math.max(-1, Math.min(1, m))); }
    filter(b, 'hp', 70); peak(b, 165, 1.6, 0.8); peak(b, 420, 1.4, 0.6); drive(b, 1.6); return level(loopify(b, over), -16, 0); },

  // ---- impacts
  crash: crash(31, 290, 1.5), crashB: crash(32, 233, 1.7), clang: clang(33, 372), clangB: clang(34, 446),
  scrape: () => { const r = rng(35), b = make(0.5), am = svf('lp', 55), n = [1180, 1870, 2960, 4400].map((f) => svf('bp', f, 9)); for (let i = 0; i < b.length; i++) { const t = i / SR, x = r(); b[i] = n.reduce((s, f, k) => s + f(x, [1180, 1870, 2960, 4400][k] * (1 + 0.12 * Math.sin(t * 9 + k))), 0) * (0.5 + 9 * Math.abs(am(r()))) * Math.min(1, t * 60) * Math.exp(-t * 6); } drive(b, 2.4); return level(b, -17, 0.08); },
  knock: () => { const r = rng(36), b = make(0.35); sweep(b, 210, 92, 40, 1, 24); strike(b, 330, 0.35, SHEET, 0, 2.6); hiss(b, r, { amp: 0.8, decay: 60, lo: 200, hi: 2600 }); drive(b, 1.6); return level(b, -14); },
  thud: () => {                                                                        // suspension bottoms out, springs and body panels answer
    const r = rng(37), b = make(0.8); sweep(b, 170, 66, 24, 1.3, 13); hiss(b, r, { amp: 1.1, decay: 30, lo: 120, hi: 2200 }); ring(b, 168, 0.8, 15); ring(b, 251, 0.6, 19); strike(b, 262, 0.4, SHEET, 0.03, 1.4); strike(b, 351, 0.28, SHEET, 0.095, 1.7); hiss(b, r, { amp: 0.3, at: 0.02, attack: 0.03, decay: 11, lo: 700, hi: 5000 }); drive(b, 2); return level(b, -12, 0.08); },
  splash: () => { const r = rng(38), b = make(1.5); sweep(b, 170, 58, 20, 0.9, 13); hiss(b, r, { amp: 1.1, attack: 0.02, decay: 6.5, lo: 350, hi: 9000, hiEnd: 1500, slide: 4 }); hiss(b, r, { amp: 0.45, at: 0.12, attack: 0.12, decay: 5, lo: 1500, hi: 9000 }); bubbles(b, r, { rate: 60, amp: 0.3, f: [350, 1500], at: 0.1, density: (x) => (1 - x) ** 1.8 }); return level(b, -13, 0.2); },
  splat: () => { const r = rng(39), b = make(0.8); sweep(b, 230, 80, 30, 1, 20); hiss(b, r, { amp: 1, attack: 0.008, decay: 17, lo: 120, hi: 1700, hiEnd: 400 }); bubbles(b, r, { rate: 34, amp: 0.55, f: [140, 520], rise: 2.2, decay: [22, 45], at: 0.05, density: (x) => (1 - x) ** 1.5 }); return level(b, -13, 0.1); },

  // ---- boost
  crack: () => {                                                                       // raw fuel lights: bang, pipe ring, then a whoomp of flame
    const r = rng(41), b = make(1.1); hiss(b, r, { amp: 1.6, decay: 75, lo: 250, hi: 12000 }); sweep(b, 260, 58, 28, 1.5, 12); strike(b, 236, 0.4, BAR, 0.002, 5); drive(b, 2.4);
    hiss(b, r, { amp: 1.1, at: 0.05, attack: 0.09, decay: 5.5, lo: 70, hi: 700, hiEnd: 2400, slide: 7 }); return level(b, -11, 0.2); },
  tail: () => { const r = rng(42), b = make(0.95); hiss(b, r, { amp: 0.9, attack: 0.004, decay: 7, lo: 260, hi: 5200, hiEnd: 420, slide: 7 }); for (const at of [0.1, 0.19, 0.33]) { sweep(b, 240, 86, 40, 0.8 - at, 30, at); hiss(b, r, { amp: 0.8 - at, at, decay: 70, lo: 300, hi: 5000 }); } return level(b, -14, 0.1); },
  nitro: () => { const r = rng(43), b = make(1.7); hiss(b, r, { amp: 1, attack: 0.01, hold: 0.1, decay: 3.2, lo: 1400, hi: 12000, hiEnd: 3200, slide: 2.4 }); const w = saw(0); for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] += 0.16 * w(1900 * Math.exp(-t * 1.5) + 240) * Math.exp(-t * 3.4); } grains(b, r, { rate: 45, amp: 0.13, f: [2500, 9000], decay: [25, 70], density: (x) => 1 - x }); return level(b, -15, 0.3); },
  zing: () => { const r = rng(44), b = make(0.5); strike(b, 1160, 0.4, BAR, 0, 3); hiss(b, r, { amp: 0.7, decay: 15, lo: 2200, hi: 11000 }); grains(b, r, { rate: 130, amp: 0.25, f: [2600, 9500], decay: [40, 120], density: (x) => (1 - x) ** 2 }); return level(b, -17, 0.08); },
  roar: loop(45, (b, r) => {                                                           // combustion: turbulence chopped by its own pressure waves
    const l = svf('lp', 520, 1), f1 = svf('lp', 62), f2 = svf('lp', 17), w = saw(0), u = saw(0.4);
    for (let i = 0; i < b.length; i++) { const a = 0.55 + 7 * Math.abs(f1(r())) + 3 * Math.abs(f2(r())); b[i] = Math.tanh((l(r()) * 3.4 + 0.34 * w(57) + 0.24 * u(86.3)) * a); }
    peak(b, 240, 1.3, 0.7); filter(b, 'hp', 48);
  }, -14),
  jet: loop(46, (b, r) => { const h = svf('hp', 420), l = svf('lp', 7200), f = svf('lp', 44); for (let i = 0; i < b.length; i++) b[i] = Math.tanh(l(h(r())) * (0.6 + 6 * Math.abs(f(r()))) * 1.7); }, -15),

  // ---- wheels: rolling, then sliding
  wind: loop(50, (b, r) => { const f = svf('lp', 1.3), g = svf('lp', 5); for (let i = 0; i < b.length; i++) b[i] = r() * (0.7 + 14 * Math.abs(f(r())) + 3 * Math.abs(g(r()))); }),
  rollTar: loop(51, (b, r) => { wash(b, r, 1, 70, 420); wash(b, r, 0.12, 900, 2600); }),
  rollDirt: loop(52, (b, r) => { wash(b, r, 0.8, 80, 700); wash(b, r, 0.2, 1000, 4000); grains(b, r, { rate: 130, amp: 0.2, f: [500, 3800], decay: [70, 190] }); }),
  rollRock: loop(53, (b, r) => { wash(b, r, 0.6, 90, 500); grains(b, r, { rate: 46, amp: 0.55, f: [180, 900], decay: [45, 110] }); grains(b, r, { rate: 60, amp: 0.16, f: [1500, 5000], decay: [90, 200] }); }),
  rollSalt: loop(54, (b, r) => { wash(b, r, 0.35, 200, 1600); grains(b, r, { rate: 520, amp: 0.2, f: [1900, 7800], decay: [160, 420] }); grains(b, r, { rate: 15, amp: 0.4, f: [420, 1200], decay: [60, 120] }); }),
  rollSand: loop(55, (b, r) => { const m = svf('lp', 2.2), h = svf('hp', 380), l = svf('lp', 3300); for (let i = 0; i < b.length; i++) b[i] = l(h(r())) * (0.8 + 9 * Math.abs(m(r()))); wash(b, r, 0.4, 70, 260); }),
  rollMud: loop(56, (b, r) => { const m = svf('lp', 11), l = svf('lp', 620, 1.6); for (let i = 0; i < b.length; i++) b[i] = l(r(), 260 + 2600 * Math.min(0.4, Math.abs(m(r())) * 3)) * (0.35 + 9 * Math.abs(m(r()))); bubbles(b, r, { rate: 20, amp: 0.6, f: [110, 460], rise: 2.1, decay: [22, 55] }); }),
  rollWater: loop(57, (b, r) => { const m = svf('lp', 6), h = svf('hp', 700), l = svf('lp', 7000); for (let i = 0; i < b.length; i++) b[i] = l(h(r())) * (0.6 + 6 * Math.abs(m(r()))); wash(b, r, 0.35, 90, 420); bubbles(b, r, { rate: 42, amp: 0.3, f: [300, 1500], decay: [30, 80] }); }),
  skidTar: loop(58, (b, r) => { squeal(b, r, 0.9, [742, 1118, 1530, 2210], 0.5); wash(b, r, 0.32, 500, 2600); }),
  skidRock: loop(59, (b, r) => { squeal(b, r, 0.45, [590, 905, 1390], 1.1); wash(b, r, 0.5, 350, 3000); grains(b, r, { rate: 120, amp: 0.2, f: [900, 4200], decay: [80, 180] }); }),
  skidGravel: loop(60, (b, r) => { const m = svf('lp', 26), h = svf('hp', 900), l = svf('lp', 6500); for (let i = 0; i < b.length; i++) b[i] = l(h(r())) * (0.35 + 6 * Math.abs(m(r()))); wash(b, r, 0.35, 150, 700); grains(b, r, { rate: 260, amp: 0.3, f: [900, 5600], decay: [90, 260] }); }),
  skidSand: loop(61, (b, r) => { const m = svf('lp', 7), h = svf('hp', 300), l = svf('lp', 4200); for (let i = 0; i < b.length; i++) b[i] = l(h(r())) * (0.6 + 7 * Math.abs(m(r()))); wash(b, r, 0.5, 90, 340); }),

  // ---- pump, fuel, items
  latch: () => { const r = rng(71), b = make(0.55); strike(b, 420, 0.4, SHEET, 0, 2.4); sweep(b, 190, 110, 30, 0.9, 30); hiss(b, r, { amp: 0.5, decay: 130, lo: 600, hi: 6000 }); strike(b, 610, 0.5, SHEET, 0.11, 2.2); sweep(b, 160, 86, 30, 1.1, 26, 0.11); hiss(b, r, { amp: 0.7, at: 0.11, decay: 90, lo: 400, hi: 5000 }); hiss(b, r, { amp: 0.35, at: 0.17, attack: 0.03, decay: 12, lo: 900, hi: 5000 }); return level(b, -13, 0.08); },
  unlatch: () => { const r = rng(72), b = make(0.5); strike(b, 560, 0.5, SHEET, 0, 2.6); hiss(b, r, { amp: 0.7, decay: 90, lo: 500, hi: 6000 }); hiss(b, r, { amp: 0.5, at: 0.02, attack: 0.01, decay: 14, lo: 1500, hi: 8000 }); strike(b, 980, 0.3, BAR, 0.16, 5); sweep(b, 170, 100, 30, 0.6, 34, 0.16); return level(b, -15, 0.06); },
  glug: loop(73, (b, r) => { for (let t = 0.02; t < LOOP + OVER - 0.1; t += 0.118 + 0.014 * r()) sweep(b, 235 + 40 * r(), 500, 24, 0.8, 19, t, 0.012); bubbles(b, r, { rate: 26, amp: 0.2, f: [500, 1300] }); wash(b, r, 0.16, 500, 3200); }, -15),
  tick: () => { const b = make(0.06); ring(b, 1850, 0.7, 130); ring(b, 3710, 0.3, 190); ring(b, 520, 0.7, 95); return level(b, -24, 0.01); },
  full: () => { const r = rng(74), b = make(1.3); strike(b, 330, 0.5, SHEET, 0, 2.4); sweep(b, 200, 96, 34, 1, 26); hiss(b, r, { amp: 0.7, decay: 100, lo: 500, hi: 6000 }); strike(b, 1318.5, 0.5, [[1, 1, 4.5], [2.01, 0.5, 6], [2.76, 0.35, 8], [5.4, 0.18, 14]], 0.05); strike(b, 1975.5, 0.32, [[1, 1, 5.5], [2.76, 0.3, 10]], 0.13); return level(b, -13, 0.3); },
  buzzer: () => {                                                                      // a cheap relay buzzer wired to the fuel sender
    const b = make(0.74), w = saw(0), r = rng(75); for (let i = 0; i < b.length; i++) { const t = i / SR, k = t % 0.25; if (k < 0.15) b[i] = (Math.sign(w(440)) * 0.5 + 0.16 * Math.sin(TAU * 1320 * t) + 0.07 * r()) * Math.min(1, k * 260) * Math.min(1, (0.15 - k) * 160); }
    filter(b, 'lp', 2700, 1.1); peak(b, 1250, 3, 0.7); filter(b, 'hp', 260); return level(b, -16, 0.02); },
  cough: engineCough(76, 5),
  thunk: () => { const r = rng(78), b = make(0.9); hiss(b, r, { amp: 1.2, decay: 38, lo: 180, hi: 7000 }); sweep(b, 330, 88, 36, 1.2, 20); strike(b, 505, 0.3, BAR, 0, 4); const n = svf('bp', 1500, 3), w = svf('lp', 40); for (let i = 0; i < b.length; i++) { const t = i / SR; if (t > 0.04) b[i] += 2.2 * n(r(), 900 + 2100 * Math.min(1, t * 1.6)) * (0.5 + 6 * Math.abs(w(r()))) * Math.exp(-t * 4) * Math.min(1, (t - 0.04) * 20); } return level(b, -13, 0.2); },
  twang: () => {                                                                       // cable snaps tight: string with a dive, then steel ring
    const r = rng(79), s = string(1.9, 98, r, { bright: 0.95, sustain: 0.9955, damp: 0.25, pick: 0.07 }), b = make(1.7); let p = 0;
    for (let i = 0; i < b.length; i++) { const t = i / SR; p += 1 + 0.5 * Math.exp(-t * 13) + 0.012 * Math.sin(TAU * 7 * t) * Math.exp(-t * 2); const k = p | 0; if (k + 1 < s.length) b[i] = s[k] + (s[k + 1] - s[k]) * (p - k); }
    drive(b, 3); peak(b, 900, 2, 0.6); strike(b, 720, 0.25, BAR, 0, 2); hiss(b, r, { amp: 0.5, decay: 110, lo: 700, hi: 9000 }); return level(b, -13, 0.3); },
  slurp: () => { const r = rng(80), b = make(1.2); for (let k = 0; k < 9; k++) sweep(b, 170 + 34 * k, 330 + 60 * k, 20, 0.7, 20, 0.02 + k * 0.105, 0.015); bubbles(b, r, { rate: 40, amp: 0.2, f: [400, 1400] }); hiss(b, r, { amp: 0.25, attack: 0.3, decay: 4, lo: 700, hi: 3600 }); return level(b, -15, 0.15); },
  jerrycan: () => { const r = rng(81), b = make(1); strike(b, 294, 0.8, DRUMCAN, 0, 1.4); hiss(b, r, { amp: 0.6, decay: 110, lo: 400, hi: 5000 }); strike(b, 440, 0.7, DRUMCAN, 0.115, 1.3); hiss(b, r, { amp: 0.5, at: 0.115, decay: 110, lo: 500, hi: 6000 }); bubbles(b, r, { rate: 34, amp: 0.4, f: [260, 900], at: 0.16, dur: 0.6, density: (x) => 1 - x }); return level(b, -13, 0.1); },
  crate: () => { const r = rng(82), b = make(0.8); for (const at of [0, 0.03, 0.07]) { ring(b, 380 + 90 * r(), 0.6, 42, at); ring(b, 910 + 200 * r(), 0.5, 60, at); ring(b, 1700 + 300 * r(), 0.3, 80, at); hiss(b, r, { amp: 0.8 - at * 6, at, decay: 60, lo: 300, hi: 6000 }); } grains(b, r, { rate: 40, amp: 0.35, f: [500, 2600], decay: [40, 90], at: 0.08, density: (x) => (1 - x) ** 2 }); return level(b, -14, 0.1); },
  ratchet: () => { const r = rng(83), b = make(0.62); for (let k = 0; k < 7; k++) { const at = 0.045 * k; ring(b, 1500 + 60 * k, 0.4, 120, at); ring(b, 2900, 0.25, 160, at); hiss(b, r, { amp: 0.25, at, decay: 260, lo: 1200, hi: 8000 }); } strike(b, 560, 0.7, SHEET, 0.33, 2); sweep(b, 220, 120, 30, 0.8, 32, 0.33); hiss(b, r, { amp: 0.6, at: 0.33, decay: 100, lo: 600, hi: 7000 }); return level(b, -16, 0.05); },
  glop: () => { const r = rng(84), b = make(0.9); bubbles(b, r, { rate: 30, amp: 0.7, f: [90, 300], rise: 2.6, decay: [14, 30], density: (x) => (1 - x) }); hiss(b, r, { amp: 0.8, attack: 0.03, decay: 12, lo: 90, hi: 1100, hiEnd: 300 }); strike(b, 262, 0.3, DRUMCAN, 0, 2); return level(b, -14, 0.1); },
  slide: () => { const r = rng(85), b = make(1.1); const w = svf('bp', 900, 14), g = svf('lp', 30); for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] = Math.tanh(w(r() * 8, 1500 * Math.exp(-t * 1.7) * (1 + 0.1 * Math.sin(TAU * 8.5 * t))) * (0.6 + 5 * Math.abs(g(r())))) * Math.min(1, t * 30) * Math.exp(-t * 2.4); } hiss(b, r, { amp: 0.4, attack: 0.05, decay: 4, lo: 200, hi: 1800 }); return level(b, -15, 0.15); },

  // ---- air and flourish
  whoosh: () => { const r = rng(86), b = make(0.95), f = svf('bp', 800, 1.5); for (let i = 0; i < b.length; i++) { const t = i / SR, p = (x, w) => Math.exp(-(((t - x) / w) ** 2)); b[i] = f(r(), 380 + 2500 * p(0.2, 0.13) + 3400 * p(0.52, 0.12)) * (p(0.2, 0.1) + 1.2 * p(0.52, 0.11)); } return level(b, -15, 0.1); },
  gust: () => { const r = rng(87), b = make(0.8), f = svf('bp', 500, 1); for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] = f(r(), 300 + 1500 * Math.min(1, t * 3)) * Math.min(1, t * 7) * Math.exp(-Math.max(0, t - 0.14) * 6); } return level(b, -16, 0.1); },
  suck: () => { const r = rng(88), b = make(1), f = svf('bp', 500, 1.4); for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] = f(r(), 200 + 3000 * t * t) * t * t * (t < 0.86 ? 1 : 0); } sweep(b, 160, 56, 22, 0.8, 16, 0.86); strike(b, 300, 0.35, SHEET, 0.86, 2.4); return level(b, -14, 0.05); },
  honk: horn(233, 0.95, [[0.01, 0.17], [0.25, 0.62]]), honkBest: horn(277, 1.25, [[0.01, 0.13], [0.2, 0.32], [0.39, 0.95]]), honkLong: horn(185, 2.4, [[0.01, 1.7]]),
  siren, braam: braam(82.407, 3, 2600), braamLow: braam(61.735, 2.4, 1500),
  creak: () => { const r = rng(89), b = make(1.5), n = [310, 497, 803, 1290].map((f) => svf('bp', f, 16)), g = svf('lp', 22); let c = 0; for (let i = 0; i < b.length; i++) { const t = i / SR, s = 1 + 0.35 * Math.sin(t * 2.3) + 0.12 * Math.sin(t * 7.1); c += (34 + 60 * t) * s / SR; let p = 0; if (c >= 1) { c -= 1; p = 26; } const x = p * (0.7 + 8 * Math.abs(g(r()))); let y = 0; for (let k = 0; k < 4; k++) y += n[k](x, [310, 497, 803, 1290][k] * s); b[i] = y * Math.sin(Math.PI * Math.min(1, t / 1.5)); } drive(b, 1.5); return level(b, -17, 0.1); },
  flame: () => { const r = rng(90), b = make(1.5), f = svf('lp', 40); hiss(b, r, { amp: 1.2, attack: 0.05, hold: 0.55, decay: 5, lo: 90, hi: 3600, hiEnd: 1300, slide: 2 }); for (let i = 0; i < b.length; i++) b[i] *= 0.5 + 6 * Math.abs(f(r())); sweep(b, 150, 60, 14, 0.8, 7); drive(b, 1.6); return level(b, -14, 0.3); },
  steam: () => { const r = rng(91), b = make(1.5); hiss(b, r, { amp: 1, attack: 0.03, hold: 0.35, decay: 4, lo: 700, hi: 9000, hiEnd: 3000, slide: 2 }); hiss(b, r, { amp: 0.7, attack: 0.01, decay: 14, lo: 80, hi: 700 }); grains(b, r, { rate: 70, amp: 0.12, f: [1200, 5000], decay: [70, 160] }); return level(b, -15, 0.3); },
  rumble: () => { const r = rng(92), b = make(2.2); hiss(b, r, { amp: 0.8, attack: 0.5, hold: 0.7, decay: 3, lo: 45, hi: 380 }); grains(b, r, { rate: 26, amp: 0.7, f: [90, 480], decay: [20, 60], density: (x) => Math.sin(Math.PI * x) }); drive(b, 1.8); return level(b, -14, 0.3); },

  // ---- interface: stamped, bolted and slammed
  uiMove: () => { const r = rng(95), b = make(0.09); ring(b, 930, 0.6, 85); ring(b, 1490, 0.45, 110); ring(b, 2870, 0.3, 160); hiss(b, r, { amp: 0.35, decay: 380, lo: 1500, hi: 9000 }); return level(b, -24, 0.02); },
  uiOk: () => { const r = rng(96), b = make(0.5); sweep(b, 240, 74, 40, 1.3, 20); hiss(b, r, { amp: 1, decay: 85, lo: 250, hi: 5000 }); strike(b, 318, 0.4, SHEET, 0, 1.8); hiss(b, r, { amp: 0.22, at: 0.09, attack: 0.02, decay: 22, lo: 1800, hi: 8000 }); drive(b, 1.8); return level(b, -15, 0.06); },
  uiBack: () => { const r = rng(97), b = make(0.4); strike(b, 236, 0.6, SHEET, 0, 2.4); hiss(b, r, { amp: 0.6, decay: 90, lo: 300, hi: 3200 }); sweep(b, 170, 62, 26, 1, 22, 0.07); hiss(b, r, { amp: 0.4, at: 0.07, decay: 70, lo: 200, hi: 1800 }); return level(b, -17, 0.05); },
  uiJoin: () => {                                                                      // impact wrench, then the plate is slammed on
    const r = rng(98), b = make(1.25); for (let k = 0; k < 6; k++) { const at = 0.036 * k; strike(b, 690, 0.4, BAR, at, 9); hiss(b, r, { amp: 0.45, at, decay: 150, lo: 700, hi: 7000 }); } sweep(b, 220, 54, 30, 1.6, 12, 0.27); strike(b, 268, 0.6, SHEET, 0.27, 1); strike(b, 536, 0.3, BAR, 0.27, 2.5); hiss(b, r, { amp: 1.1, at: 0.27, decay: 45, lo: 200, hi: 6000 }); drive(b, 1.7); return level(b, -13, 0.2); },
};

/** The finish-line crowd: dozens of people beating scrap metal. It starts as chaos and falls into one rhythm. */
function crowd(done, seed) {
  const r = rng(seed), b = make(6.2), v = ['barrel', 'barrelB', 'pipe', 'anvil', 'mid', 'knock', 'chain'], g = [0.5, 0.5, 0.22, 0.14, 0.6, 0.55, 0.5];
  for (let p = 0; p < 15; p++) {
    const k = p % v.length, rate = 0.82 + 0.4 * Math.abs(r()), far = 0.35 + 0.65 * Math.abs(r()), own = 0.21 + 0.09 * Math.abs(r());
    for (let t = 0.12 * Math.abs(r()), n = 0; t < 4.9; n++) {
      const together = Math.min(1, t / 1.9), beat = Math.round(t / 0.428) * 0.428 + 0.03 * r();             // slides from its own tempo to the common one
      const at = t + (beat - t) * together * together; if (at >= 0) lay(b, done[v[k]], at, g[k] * far * (0.55 + 0.45 * Math.abs(r())) * (t < 3.8 ? 1 : 1 - (t - 3.8) * 0.7), rate * (1 + 0.02 * r()));
      t += together > 0.7 ? 0.428 * (n % 4 === 3 ? 0.5 : 1) : own * (0.85 + 0.3 * Math.abs(r()));
    }
  }
  return b;
}

// What the title screen and its music need, baked before the rest.
const FIRST = ['uiMove', 'uiOk', 'uiBack', 'uiJoin', 'war', 'warB', 'rim', 'boomLow', 'pluck', 'bow', 'drone', 'wind', 'barrel', 'barrelB', 'anvil', 'chain', 'braamLow'];

/** Bake everything. `rest` is awaited between sounds so a loading screen keeps moving; `early` gets the menu's sounds as soon as they exist.
 *  Returns { name: Float32Array | [L, R] }. */
export async function bakeKit(rest = null, early = null) {
  const done = {};
  for (const k of FIRST) { done[k] = KIT[k](); if (rest) await rest(); }
  if (early) early({ ...done });
  for (const k in KIT) if (!done[k]) { done[k] = KIT[k](); if (rest) await rest(); }
  const L = crowd(done, 101); if (rest) await rest(); const R = crowd(done, 202);
  done.crowd = [level(L, -13, 0.6), level(R, -13, 0.6)];
  return done;
}

/** Stereo impulse response: rock walls and scrap piles, early slaps then a dark tail. */
export function makeRoom(sec = 1.7) {
  return [7, 8].map((seed) => {
    const r = rng(seed), b = make(sec), l = svf('lp', 5000), early = [0.013, 0.021, 0.034, 0.047, 0.071, 0.098, 0.142];
    for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] = l(r(), 900 + 5200 * Math.exp(-t * 4)) * Math.exp(-t * 4.2) * Math.min(1, t * 26) * 0.6; }
    early.forEach((t, i) => { b[Math.round((t + 0.004 * r()) * SR)] += (i % 2 ? -1 : 1) * 1.6 * Math.exp(-t * 9); });
    filter(b, 'hp', 130); return gain(fade(b, 0.2), 0.05);
  });
}

export function toBuffer(data) {
  const ch = Array.isArray(data) ? data : [data], b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: SR });
  ch.forEach((d, i) => b.copyToChannel(d, i)); return b;
}
