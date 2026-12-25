// Small offline synthesis toolkit: every one-shot, loop and instrument in the game is drawn into a Float32Array with these.
// Always 48 kHz; the browser resamples when the sound card runs at another rate.
export const SR = 48000;
export const TAU = Math.PI * 2;

/** Seeded noise source, values in -1..1 (xorshift32). */
export function rng(seed) {
  let s = (Math.imul(seed, 2654435761) | 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s / 2147483648; };
}
export const make = (sec) => new Float32Array(Math.ceil(sec * SR));
const lerp = (a, b, t) => a + (b - a) * t;
const pick = (r, [a, b]) => lerp(a, b, (r() + 1) / 2);
const pickLog = (r, [a, b]) => a * (b / a) ** ((r() + 1) / 2);

/** Add a decaying sine (one mode of a struck object). Two multiplies a sample, so hundreds are cheap. */
export function ring(b, f, amp, decay, at = 0, phase = 0) {
  if (f > SR * 0.45) return b;
  const w = TAU * f / SR, r = Math.exp(-decay / SR), c = 2 * r * Math.cos(w), r2 = r * r;
  let y1 = amp * Math.sin(phase - w) / r, y2 = amp * Math.sin(phase - 2 * w) / r2;
  const i0 = Math.floor(at * SR), n = Math.min(b.length, i0 + Math.ceil(Math.log(Math.max(2, Math.abs(amp) * 1e5)) / decay * SR));
  for (let i = i0; i < n; i++) { const y = c * y1 - r2 * y2; y2 = y1; y1 = y; b[i] += y; }
  return b;
}

/** A struck solid: `modes` are [ratio, amp, decay]. */
export function strike(b, f, amp, modes, at = 0, damp = 1) {
  for (const [k, a, d] of modes) ring(b, f * k, amp * a, d * damp, at);
  return b;
}

/** Sine whose pitch slides from f0 to f1 (rate k per second) under an exponential envelope. */
export function sweep(b, f0, f1, k, amp, decay, at = 0, attack = 0.001) {
  let ph = 0; const i0 = Math.floor(at * SR);
  for (let i = i0; i < b.length; i++) {
    const t = (i - i0) / SR, e = Math.exp(-decay * t); if (e < 1e-4) break;
    ph += TAU * (f1 + (f0 - f1) * Math.exp(-k * t)) / SR;
    b[i] += amp * Math.sin(ph) * e * Math.min(1, t / attack);
  }
  return b;
}

/** Second-order filter as a closure (topology-preserving SVF). type: 'lp' | 'hp' | 'bp'. The returned function takes (x, hz?) */
export function svf(type, hz, q = 0.707) {
  let s1 = 0, s2 = 0, g = 0, a1 = 0, a2 = 0, a3 = 0, f0 = -1; const k = 1 / q;
  return (x, f = hz) => {
    if (f !== f0) { f0 = f; g = Math.tan(Math.PI * Math.min(f, SR * 0.45) / SR); a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; }
    const v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    return type === 'lp' ? v2 : type === 'bp' ? v1 * k : x - k * v1 - v2;
  };
}
export function filter(b, type, hz, q) { const f = svf(type, hz, q); for (let i = 0; i < b.length; i++) b[i] = f(b[i]); return b; }

/** Add a resonance on top of what is there. */
export function peak(b, hz, q, gain) { const f = svf('bp', hz, q); for (let i = 0; i < b.length; i++) b[i] += gain * f(b[i]); return b; }

/** Noise burst between two corner frequencies. hiEnd lets the top corner slide during the sound. */
export function hiss(b, r, { amp = 1, at = 0, attack = 0.001, hold = 0, decay = 10, lo = 40, hi = 8000, hiEnd = hi, slide = 6 }) {
  const h = svf('hp', lo), l = svf('lp', hi), i0 = Math.floor(at * SR), w = 1 / Math.sqrt(Math.max(0.02, (Math.min(hi, 20000) - lo) / 24000));
  for (let i = i0; i < b.length; i++) {
    const t = (i - i0) / SR, e = t < attack ? t / attack : Math.exp(-decay * Math.max(0, t - attack - hold)); if (e < 1e-4 && t > attack) break;
    b[i] += amp * 0.6 * w * e * l(h(r()), hiEnd === hi ? hi : hiEnd + (hi - hiEnd) * Math.exp(-slide * t));
  }
  return b;
}

/** Poisson shower of tiny struck bits: gravel, glass, bolts, sparks. density(t01) shapes it over the span. */
export function grains(b, r, { rate, amp = 0.3, f, decay, at = 0, dur = b.length / SR - at, density = null, spread = 0.7 }) {
  for (let t = 0; t < dur;) {
    t += -Math.log(Math.max(1e-6, (r() + 1) / 2)) / rate; if (t >= dur) break;
    if (density && (r() + 1) / 2 > density(t / dur)) continue;
    ring(b, pickLog(r, f), amp * (1 - spread * (r() + 1) / 2), pick(r, decay), at + t);
  }
  return b;
}

/** Liquid bubbles: short sines that chirp upward as the cavity closes. */
export function bubbles(b, r, { rate, amp = 0.4, f, rise = 1.6, decay = [25, 60], at = 0, dur = b.length / SR - at, density = null }) {
  for (let t = 0; t < dur;) {
    t += -Math.log(Math.max(1e-6, (r() + 1) / 2)) / rate; if (t >= dur) break;
    if (density && (r() + 1) / 2 > density(t / dur)) continue;
    const f0 = pickLog(r, f), d = pick(r, decay);
    sweep(b, f0, f0 * rise, d * 0.7, amp * (0.5 + 0.5 * Math.abs(r())), d, at + t, 0.004);
  }
  return b;
}

export function drive(b, k) { const n = 1 / Math.tanh(k); for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * k) * n; return b; }
export function gain(b, g) { for (let i = 0; i < b.length; i++) b[i] *= g; return b; }
export function shape(b, fn) { for (let i = 0; i < b.length; i++) b[i] *= fn(i / SR); return b; }
export function fade(b, sec) { const n = Math.min(b.length, Math.round(sec * SR)); for (let i = 0; i < n; i++) b[b.length - 1 - i] *= i / n; return b; }
export function peakOf(b) { let p = 0; for (let i = 0; i < b.length; i++) { const a = Math.abs(b[i]); if (a > p) p = a; } return p; }

/** Mix src into dst at a time, gain and playback rate. */
export function lay(dst, src, at = 0, g = 1, rate = 1) {
  const i0 = Math.floor(at * SR), n = Math.min(dst.length - i0, Math.floor((src.length - 1) / rate));
  for (let i = 0; i < n; i++) { const p = i * rate, k = p | 0, f = p - k; dst[i0 + i] += g * (src[k] * (1 - f) + src[k + 1] * f); }
  return dst;
}

/** Turn a longer strip into a seamless loop: the overhang is cross-faded into the start (equal power). */
export function loopify(b, over) {
  const x = Math.round(over * SR), n = b.length - x, o = b.slice(0, n);
  for (let i = 0; i < x; i++) { const k = i / x; o[i] = b[i] * Math.sqrt(k) + b[n + i] * Math.sqrt(1 - k); }
  return o;
}

/** Band-limited sawtooth oscillator closure (polyBLEP). Call with the frequency each sample. */
export function saw(phase = 0) {
  let p = phase;
  return (hz) => {
    const d = hz / SR; p += d; if (p >= 1) p -= 1;
    let y = 2 * p - 1;
    if (p < d) { const t = p / d; y -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; y -= t * t + t + t + 1; }
    return y;
  };
}

/** Karplus-Strong string with fractional tuning. damp 0..1 = darker and shorter, sustain close to 1 rings longer. */
export function string(sec, hz, r, { bright = 0.6, sustain = 0.996, damp = 0.5, pick: at = 0.18 } = {}) {
  const b = make(sec), len = SR / hz - damp, n = Math.ceil(len) + 2, d = new Float32Array(n);
  let lp = 0; for (let i = 0; i < n; i++) { lp += (r() - lp) * bright; d[i] = lp; }
  const src = d.slice(), off = Math.max(1, Math.round(len * at)); for (let i = 0; i < n; i++) d[i] = src[i] - src[(i + off) % n]; // plucking point notches harmonics
  let w = 0, y1 = 0;
  for (let i = 0; i < b.length; i++) {
    let p = w - len; if (p < 0) p += n; const k = p | 0, f = p - k, y = d[k] * (1 - f) + d[(k + 1) % n] * f;
    const v = sustain * (y * (1 - damp) + y1 * damp); y1 = y;
    b[i] = y; d[w] = v; w = w + 1 === n ? 0 : w + 1;
  }
  return b;
}

// ITU-R BS.1770 K-weighting at 48 kHz, as a closure.
export function kWeight() {
  let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
  return (x) => {
    const v = x + 1.69065929318241 * a1 - 0.73248077421585 * a2, s = 1.53512485958697 * v - 2.69169618940638 * a1 + 1.19839281085285 * a2; a2 = a1; a1 = v;
    const u = s + 1.99004745483398 * b1 - 0.99007225036621 * b2, y = u - 2 * b1 + b2; b2 = b1; b1 = u;
    return y;
  };
}

/** Loudest 100 ms window, K-weighted, in dB. This is how loud a short sound feels. */
export function loudest(b, win = 0.1) {
  const k = kWeight(), h = Math.round(SR * win / 4), e = []; let acc = 0;
  for (let i = 0; i < b.length; i++) { const y = k(b[i]); acc += y * y; if ((i + 1) % h === 0) { e.push(acc); acc = 0; } }
  e.push(acc); let m = 0;
  for (let i = 0; i < Math.max(1, e.length - 3); i++) m = Math.max(m, (e[i] || 0) + (e[i + 1] || 0) + (e[i + 2] || 0) + (e[i + 3] || 0));
  return 10 * Math.log10(m / (4 * h) + 1e-12);
}

/** Level a finished sound: same felt loudness for every sound (default -14 dB), soft-limited peaks, no click at the end, no DC. */
export function level(b, loud = -14, tail = 0.02) {
  filter(b, 'hp', 24); fade(b, tail);
  const g = 10 ** ((loud - loudest(b)) / 20); let clipped = false;
  for (let i = 0; i < b.length; i++) { const x = b[i] * g, a = Math.abs(x); if (a > 0.7) { clipped = true; b[i] = Math.sign(x) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)); } else b[i] = x; }
  if (clipped) fade(b, tail);
  return b;
}
