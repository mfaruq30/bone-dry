// One engine voice. Pure DSP: runs in the AudioWorklet, in Node, and on the main thread to bake the fallback loops.
//
// Every cylinder firing is a pressure pulse into one of two exhaust pipes of different length. The pipes ring, the uneven
// banks create the half orders that make a V8 lumpy or a boxer rumble, and three body resonances colour the result.
// On top: turbulence, diesel knock, and whines that follow boost pressure, crank speed or road speed.
const even = (banks, amps) => banks.map((b, i) => [i / banks.length, b, amps ? amps[i % amps.length] : 1]);

// fire: [position in the 720 degree cycle, bank, strength].  gears: speed (1 = top speed) at the bottom of each gear, last = red line in top gear.
export const ENGINES = {
  // Cross-plane V8 with side pipes: uneven per bank, loping idle, chest at 110-240 Hz.
  kingsnake: {
    idle: 760, red: 6300, low: 2550, gears: [0, 0.15, 0.31, 0.51, 0.76, 1.42], inertia: 1,
    fire: even([0, 1, 0, 0, 1, 0, 1, 1], [1, 0.94, 1.06, 0.9, 1.03, 0.97, 1.08, 0.92]), lope: 0.34,
    pipes: [1.55, 2.05], bankMix: [1, 0.62], fb: 0.66, pw: 0.0010, pr: 3.0, soft: 0.28, turb: 0.3, knock: 0,
    body: [[132, 1.1, 0.7], [410, 1.5, 0.9], [980, 1.8, 0.9]], lp: [1700, 6000], drive: [0.75, 1.25], crackle: 1, level: 1,
  },
  // Air-cooled flat four, unequal headers: pulses arrive in pairs. Raspy, open pipes, busy top end.
  thornback: {
    idle: 980, red: 7300, low: 3300, gears: [0, 0.16, 0.34, 0.56, 0.82, 1.4], inertia: 1.5,
    fire: [[0, 0, 1], [0.25, 0, 0.9], [0.54, 1, 1.05], [0.79, 1, 0.92]], lope: 0.16,
    pipes: [0.82, 1.12], bankMix: [1, 0.85], fb: 0.58, pw: 0.0006, pr: 2.2, soft: 0.42, turb: 0.62, knock: 0.05,
    body: [[330, 1.3, 0.6], [1250, 1.8, 0.95], [2700, 2.2, 0.6]], lp: [2400, 8800], drive: [0.9, 1.7], crackle: 0.8, level: 0.95,
  },
  // Straight-six truck diesel: knock on every firing, big turbo that spools late and sighs when lifted.
  motherlode: {
    idle: 560, red: 2700, low: 1350, gears: [0, 0.1, 0.21, 0.34, 0.5, 0.72, 1.42], inertia: 0.45,
    fire: even([0, 1, 0, 1, 0, 1], [1, 0.96, 1.04, 0.95, 1.05, 0.98]), lope: 0.08,
    pipes: [2.3, 2.9], bankMix: [1, 0.8], fb: 0.6, pw: 0.0012, pr: 1.8, soft: 0.3, turb: 0.24, knock: 0.85, knockHz: 1500,
    body: [[104, 1.2, 0.5], [262, 1.6, 1.3], [760, 1.6, 1.2]], lp: [1700, 3800], drive: [0.85, 1.4], crackle: 0, level: 1.1,
    turbo: { lo: 2100, hi: 7400, level: 0.085, sigh: 0.5 },
  },
  // Flat-plane V8, straight stacks, roots blower: even firing, very high red line, hard howl with a gear-driven scream.
  blacklung: {
    idle: 1150, red: 9000, low: 4100, gears: [0, 0.21, 0.44, 0.75, 1.44], inertia: 1.7,
    fire: even([0, 1, 0, 1, 0, 1, 0, 1], [1, 0.95, 1.03, 0.97]), lope: 0.2,
    pipes: [0.7, 0.92], bankMix: [1, 0.8], fb: 0.7, pw: 0.0005, pr: 2.4, soft: 0.36, turb: 0.34, knock: 0,
    body: [[560, 1.4, 0.8], [1750, 2.2, 0.7], [3300, 2.4, 0.5]], lp: [1500, 9000], drive: [0.85, 1.5], crackle: 1.3, level: 0.9,
    blower: { order: 8.6, level: 0.17 },
  },
  // Two-stroke twin: thin expansion chambers, nasal buzz, four-strokes unevenly when idling.
  wishbone: {
    idle: 1500, red: 8300, low: 4300, gears: [0, 0.2, 0.44, 0.76, 1.4], inertia: 2.2,
    fire: [[0, 0, 1], [0.25, 1, 0.78], [0.5, 0, 0.96], [0.75, 1, 0.8]], lope: 0.4, skip: 0.45,
    pipes: [0.46, 0.5], bankMix: [1, 0.9], fb: 0.74, pw: 0.0004, pr: 1.7, soft: 0.5, turb: 0.26, knock: 0,
    body: [[760, 2.6, 0.9], [2150, 2.4, 0.8], [3700, 3, 0.4]], lp: [2200, 7200], drive: [0.8, 1.35], crackle: 0.25, level: 0.92,
  },
  // Four-cylinder tractor diesel with a straight-cut transfer case: you can count the firings.
  oxcart: {
    idle: 400, red: 1950, low: 900, gears: [0, 0.12, 0.27, 0.46, 0.74, 1.42], inertia: 0.35,
    fire: even([0, 1, 0, 1], [1, 0.86, 1.1, 0.93]), lope: 0.14,
    pipes: [1.75, 2.35], bankMix: [1, 0.9], fb: 0.68, pw: 0.0022, pr: 1.9, soft: 0.26, turb: 0.4, knock: 0.6, knockHz: 820,
    body: [[96, 1.6, 0.5], [214, 2.2, 1.7], [610, 1.9, 1.5]], lp: [1500, 3200], drive: [0.9, 1.5], crackle: 0, level: 1.2,
    gear: { hz: 720, level: 0.075 },
  },
};

// Control block written by the main thread, one per voice.
export const P = { rpm: 0, load: 1, gain: 2, pan: 3, cut: 4, limp: 5, spd: 6, bright: 7, detail: 8 };
export const PARAMS = 9;

const TAU = Math.PI * 2, BLOCK = 32;

class Band {                                       // band-pass resonator, unity at its peak
  constructor(sr, hz, q, g) { this.g = g; const w = Math.tan(Math.PI * hz / sr), k = 1 / q; this.k = k; this.a1 = 1 / (1 + w * (w + k)); this.a2 = w * this.a1; this.a3 = w * this.a2; this.s1 = 0; this.s2 = 0; }
  run(x) { const v3 = x - this.s2, v1 = this.a1 * this.s1 + this.a2 * v3, v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3; this.s1 = 2 * v1 - this.s1; this.s2 = 2 * v2 - this.s2; return v1 * this.k * this.g; }
}

export class EngineVoice {
  constructor(sr, id, seed = 1) {
    const s = this.spec = ENGINES[id] || ENGINES.kingsnake;
    this.id = id; this.sr = sr; this.seed = (Math.imul(seed, 2654435761) | 0) || 1;
    this.target = new Float32Array(PARAMS); this.target[P.rpm] = s.idle; this.target[P.bright] = 1; this.target[P.detail] = 1;
    this.rpm = s.idle; this.load = 0; this.gain = 0; this.pan = 0; this.spd = 0; this.bright = 1;
    this.cyc = 0; this.n = 0; this.env = [0, 0]; this.edge = [0, 0]; this.lpFb = [0, 0]; this.pos = [0, 0];
    this.line = s.pipes.map((L) => new Float32Array(Math.max(8, Math.round(sr * 2 * L / 480))));     // hot gas, about 480 m/s
    this.body = s.body.map(([f, q, g]) => new Band(sr, f, q, g));
    this.knockBand = new Band(sr, s.knockHz || 1500, 1.4, 1); this.knock = 0; this.sigh = 0; this.sighBand = new Band(sr, 3400, 0.7, 1);
    this.lp = 0; this.dc = 0; this.far = 0; this.spool = 0; this.whine = 0; this.blow = 0; this.cog = 0;
    this.miss = 1; this.missT = 0; this.hunt = 0; this.lastLoad = 0; this.lvl = 0.35; this.out = 0; this.late = 0;
  }
  rnd() { let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x; return x / 2147483648; }

  /** Add n samples to L and R. */
  render(L, R, n) {
    const t = this.target, s = this.spec, sr = this.sr;
    if (t[P.gain] < 1e-4 && this.gain < 1e-4) { this.gain = 0; return; }
    const B = this.body, whines = !!(s.turbo || s.blower || s.gear);
    let { cyc, n: at, late, knock, lp, dc, out, far } = this, [e0, e1] = this.env, [g0a, g1a] = this.edge, [f0, f1] = this.lpFb, [w0, w1] = this.pos, { s1: b1, s2: b2 } = B[0], { s1: c1, s2: c2 } = B[1], { s1: d1, s2: d2 } = B[2];
    for (let i = 0; i < n;) {
      let seed = 0, lvl = this.lvl;
      const m = Math.min(BLOCK, n - i), end = i + m, detail = t[P.detail] > 0.5;
      // --- control rate: about 1500 Hz
      const k = m / sr, cut = t[P.cut] > 0.5, limp = t[P.limp];
      this.missT -= k;
      if (this.missT <= 0) {                                                                         // fuel starvation: coughs in bursts, not per firing
        this.missT = 0.05 + 0.13 * Math.abs(this.rnd()) + (this.miss ? 0.16 * (1 - limp) : 0);
        this.miss = limp > 0.02 && Math.abs(this.rnd()) < limp * 0.62 ? 0 : 1;
        this.hunt = this.rnd();
      }
      const rpmT = t[P.rpm] * (this.miss ? 1 : 0.8) * (1 + this.hunt * (0.006 + 0.05 * limp));
      this.rpm += (rpmT - this.rpm) * (1 - Math.exp(-k / 0.022));
      this.load += (t[P.load] - this.load) * (1 - Math.exp(-k / 0.03));
      this.spd += (t[P.spd] - this.spd) * (1 - Math.exp(-k / 0.05));
      this.bright += (t[P.bright] - this.bright) * (1 - Math.exp(-k / 0.08));
      this.pan += (t[P.pan] - this.pan) * (1 - Math.exp(-k / 0.08));
      const g0 = this.gain; this.gain += (t[P.gain] - this.gain) * (1 - Math.exp(-k / 0.035));
      const dg = (this.gain - g0) / m, load = this.load, rpm = this.rpm;
      if (s.turbo) {
        const want = Math.min(1, (rpm / s.red) ** 1.4 * (0.25 + 0.9 * load));
        if (this.lastLoad - t[P.load] > 0.35 && this.spool > 0.4) this.sigh = this.spool;             // lift off: the turbo sighs
        this.lastLoad = t[P.load];
        this.spool += (want - this.spool) * (1 - Math.exp(-k / (want > this.spool ? 0.42 : 0.6)));
      }
      const revs = Math.min(1.2, rpm / s.red), dph = rpm / 120 / sr;
      const decay = Math.exp(-1 / (sr * (s.pw + s.pr / rpm))), wall = 0.22 + 0.5 * load;              // louder throttle, brighter pipe
      const lpK = 1 - Math.exp(-TAU * (s.lp[0] + (s.lp[1] - s.lp[0]) * load * (0.45 + 0.55 * revs)) / sr);
      const farK = this.bright > 0.98 ? 1 : 1 - Math.exp(-TAU * (420 + 9000 * this.bright * this.bright) / sr);
      const turb = s.turb * (0.35 + 0.9 * load), spread = s.lope * (1 - 0.72 * load), jit = 0.05 * s.lope + 0.012;
      // The clipper sees a steady level at any speed, so its bite is set by load alone and never flattens into a square wave.
      const lvlK = this.miss && !cut ? 1 - Math.exp(-1 / (sr * 0.2)) : 0, hard = s.drive[0] + (s.drive[1] - s.drive[0]) * load, bias = 0.3, off = Math.tanh(bias);
      const drv = hard / (this.lvl * 1.6 + 0.015), makeup = s.level * (0.42 + 0.3 * load + 0.2 * Math.min(1, revs));
      const th = (this.pan + 1) * Math.PI / 4, gl = Math.cos(th), gr = Math.sin(th);
      const kDecay = Math.exp(-1 / (sr * 0.0016)), sDecay = Math.exp(-1 / (sr * 0.16));
      const overrun = load < 0.14 && rpm > s.low * 1.05, fire = s.fire, two = detail ? 2 : 1;
      const wT = s.turbo ? (s.turbo.lo + (s.turbo.hi - s.turbo.lo) * this.spool) / sr : 0, aT = s.turbo ? s.turbo.level * this.spool * this.spool * (0.35 + 0.65 * load) : 0;
      const wB = s.blower ? rpm / 60 * s.blower.order / sr : 0, aB = s.blower ? s.blower.level * (0.18 + 0.82 * load) * revs ** 0.7 : 0;
      const wG = s.gear ? s.gear.hz * this.spd / sr : 0, aG = s.gear ? s.gear.level * Math.min(1, this.spd * 2.5) * (0.45 + 0.55 * load) : 0;

      // --- audio rate. State lives in locals here: the compiler keeps them in registers, which makes this about twice as fast.
      const l0 = this.line[0], l1 = this.line[1], n0 = l0.length, n1 = l1.length, mix0 = s.bankMix[0], mix1 = s.bankMix[1], soft = s.soft, fb = s.fb, tb = detail ? turb : 0, burns = fire.length, crackle = overrun && !cut ? s.crackle : 0, skips = load < 0.3 ? s.skip || 0 : 0;
      const { a1: p1, a2: p2, a3: p3 } = B[0], q0 = B[0].k * B[0].g, { a1: r1, a2: r2, a3: r3 } = B[1], q1 = B[1].k * B[1].g, { a1: u1, a2: u2, a3: u3 } = B[2], q2 = B[2].k * B[2].g, kn = detail ? s.knock : 0;
      seed = this.seed;
      for (; i < end; i++) {
        cyc += dph;
        if (cyc >= 1) { cyc -= 1; at = 0; }
        if (at < burns && cyc >= fire[at][0] + late) {
          const f = fire[at++], frac = Math.min(1, Math.abs(cyc - f[0] - late) / dph);
          this.seed = seed; late = at < burns ? jit * Math.abs(this.rnd()) / burns : 0;          // no two burns are alike
          let a = cut ? 0.16 : !this.miss ? 0.03 : (0.30 + 0.70 * load) * f[2] * (1 + spread * this.rnd());
          if (skips && Math.abs(this.rnd()) < skips) a *= 0.2;                                         // light two-stroke four-strokes
          if (crackle) { const r = this.rnd(); a *= r > 0.82 ? 1 + 3.4 * crackle : r > 0 ? 0.35 : 0.8; }
          if (two === 2 && f[1]) e1 += a * (0.5 + 0.5 * frac); else e0 += a * (0.5 + 0.5 * frac);
          knock += a * (1.15 - 0.45 * load); seed = this.seed;
        }
        seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; const noise = seed / 2147483648;
        // each pipe: the valve opens (not a click), the wave runs down the pipe, loses its top on the wall, and comes back inverted
        e0 *= decay; g0a += (e0 - g0a) * soft; f0 += (l0[w0] - f0) * wall; let y = g0a * (1 + tb * noise) - fb * f0; l0[w0] = y; if (++w0 === n0) w0 = 0;
        let x = y * mix0;
        if (two === 2) { e1 *= decay; g1a += (e1 - g1a) * soft; f1 += (l1[w1] - f1) * wall; y = g1a * (1 - tb * noise) - fb * f1; l1[w1] = y; if (++w1 === n1) w1 = 0; x += y * mix1; }
        dc += (x - dc) * 0.0022; x -= dc;
        const dry = x;
        let v3 = dry - b2, v1 = p1 * b1 + p2 * v3, v2 = b2 + p2 * b1 + p3 * v3; b1 = 2 * v1 - b1; b2 = 2 * v2 - b2; x += v1 * q0;
        if (detail) {
          v3 = dry - c2; v1 = r1 * c1 + r2 * v3; v2 = c2 + r2 * c1 + r3 * v3; c1 = 2 * v1 - c1; c2 = 2 * v2 - c2; x += v1 * q1;
          v3 = dry - d2; v1 = u1 * d1 + u2 * v3; v2 = d2 + u2 * d1 + u3 * v3; d1 = 2 * v1 - d1; d2 = 2 * v2 - d2; x += v1 * q2;
        }
        lp += (x - lp) * lpK; lvl += ((lp < 0 ? -lp : lp) - lvl) * lvlK;
        let v = lp * drv + bias; v = v < -3 ? -1 : v > 3 ? 1 : v * (27 + v * v) / (27 + 9 * v * v); v -= off;        // cheap tanh, a little lopsided like a real pipe
        out += (v - out) * 0.0052; v -= out;
        if (kn) { knock *= kDecay; v += kn * this.knockBand.run(knock * noise); }
        if (detail && whines) {
          if (aT) { this.whine += wT * (1 + 0.004 * noise); if (this.whine >= 1) this.whine -= 1; v += aT * Math.sin(TAU * this.whine); }
          if (this.sigh > 0.01) { this.sigh *= sDecay; v += s.turbo.sigh * this.sighBand.run(this.sigh * noise) * (0.62 + 0.38 * Math.sin(this.sigh * 60)); }
          if (aB) { this.blow += wB; if (this.blow >= 1) this.blow -= 1; const q = TAU * this.blow; v += aB * (Math.sin(q) + 0.55 * Math.sin(2 * q + 0.6) + 0.3 * Math.sin(3 * q)) * (0.8 + 0.4 * g0a); }
          if (aG) { this.cog += wG; if (this.cog >= 1) this.cog -= 1; const q = TAU * this.cog; v += aG * (Math.sin(q) + 0.5 * Math.sin(2 * q) + 0.25 * Math.sin(3.02 * q)); }
        }
        far += (v - far) * farK;
        const o = far * makeup * (g0 + dg * (m - (end - i))); L[i] += o * gl; R[i] += o * gr;
      }
      this.seed = seed; this.lvl = lvl;
    }
    this.cyc = cyc; this.n = at; this.late = late; this.knock = knock; this.lp = lp; this.dc = dc; this.out = out; this.far = far; this.env[0] = e0; this.env[1] = e1; this.edge[0] = g0a; this.edge[1] = g1a; this.lpFb[0] = f0; this.lpFb[1] = f1; this.pos[0] = w0; this.pos[1] = w1;
    B[0].s1 = b1; B[0].s2 = b2; B[1].s1 = c1; B[1].s2 = c2; B[2].s1 = d1; B[2].s2 = d2;
  }
}
