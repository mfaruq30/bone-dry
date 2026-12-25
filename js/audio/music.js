// Plays the score. Notes are scheduled a little ahead on the audio clock, so a slow frame never makes a drum late.
import { SONGS } from './songs.js';
import { Glide } from './mix.js';
import { rng } from './synth.js';

const AHEAD = 0.2;                                   // seconds of music always queued up; four 3D views can stall the main thread
// drum row -> [buffers to alternate, gain, pan, room send, plays at rate]
const DRUMS = {
  war: [['war', 'warB'], 0.95, 0, 0.32, 1], mid: [['mid', 'midB'], 0.5, -0.22, 0.34, 1], high: [['high'], 0.48, 0.3, 0.22, 1], rim: [['rim'], 0.85, 0.25, 0.5, 1], boom: [['boomLow'], 0.7, 0, 0.3, 1],
  barrel: [['barrel', 'barrelB'], 0.72, 0.14, 0.3, 1], barrelB: [['barrelB'], 0.56, -0.3, 0.3, 1.18], pipe: [['pipe'], 0.55, -0.4, 0.45, 1], anvil: [['anvil'], 0.46, 0.42, 0.5, 1], plate: [['plate'], 0.5, -0.1, 0.45, 1], chain: [['chain'], 1.05, 0.36, 0.08, 1],
  braam: [['braam'], 0.72, 0, 0.4, 1], braamLow: [['braamLow'], 0.8, 0, 0.45, 1],
};
const TONES = { bass: ['bass', 0.46], chug: ['chug', 0.5], chord: ['chord', 0.36] };
const semi = (n) => 2 ** (n / 12);

/** One running song with its own faders, so two can overlap while the mode changes. */
class Deck {
  constructor(ctx, kit, out, room, name, t0, fadeIn) {
    this.ctx = ctx; this.kit = kit; this.name = name; this.song = SONGS[name]; this.t = t0; this.step = 0; this.bar = 0; this.at = 0; this.stopAt = Infinity; this.r = rng(name.length * 77 + 5);
    const g = (v) => new GainNode(ctx, { gain: v });
    const G = this.song.gain; this.master = g(fadeIn ? 0 : G); if (fadeIn) this.master.gain.setTargetAtTime(G, t0, fadeIn); this.master.connect(out);
    this.send = g(1); this.sendGate = g(fadeIn ? 0 : G); if (fadeIn) this.sendGate.gain.setTargetAtTime(G, t0, fadeIn); this.send.connect(this.sendGate).connect(room);
    this.duck = g(1); this.lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.9 }); this.lp.connect(this.duck).connect(this.master);
    this.pan = new Map();
    this.drone = new AudioBufferSourceNode(ctx, { buffer: kit.drone, loop: true }); const df = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 900, Q: 0.6 }), dg = g(0); this.drone.connect(df).connect(dg).connect(this.duck); this.drone.start(t0);
    this.droneR = new Glide(this.drone.playbackRate, 1); this.droneG = new Glide(dg.gain, 0); this.droneF = new Glide(df.frequency, 900);
    this.windSrc = new AudioBufferSourceNode(ctx, { buffer: kit.wind, loop: true, playbackRate: 0.6 }); const wf = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 420, Q: 1.1 }), wg = g(0); this.windSrc.connect(wf).connect(wg).connect(this.master); this.windSrc.start(t0); this.windG = new Glide(wg.gain, 0); this.windF = new Glide(wf.frequency, 420);
    this.bars = []; for (const k of this.song.order) { const s = this.song.sections[k]; for (let i = 0; i < s.bars; i++) this.bars.push([s, i]); }
    this.s16 = 15 / this.song.bpm;
  }
  panner(p) { let n = this.pan.get(p); if (!n) { n = new StereoPannerNode(this.ctx, { pan: p }); n.connect(this.master); this.pan.set(p, n); } return n; }
  hit(buffer, t, gain, rate, out, send) {
    const s = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate }), g = new GainNode(this.ctx, { gain }); s.connect(g).connect(out);
    if (send) { const w = new GainNode(this.ctx, { gain: send }); g.connect(w).connect(this.send); }
    s.start(Math.max(t, this.ctx.currentTime)); return [s, g];
  }
  pump(now) {
    if (this.t < now - 0.25) { const k = Math.ceil((now - this.t) / this.s16); this.t += k * this.s16; this.step += k; while (this.step > 15) { this.step -= 16; this.bar = (this.bar + 1) % this.bars.length; } }   // the tab slept: skip ahead, never burst
    while (this.t < now + AHEAD && this.t < this.stopAt - 1e-4) {
      this.play(this.t); this.t += this.s16;
      if (++this.step === 16) { this.step = 0; this.bar = (this.bar + 1) % this.bars.length; }
    }
  }
  /** Audio time of the next bar line that is not queued yet. */
  nextBar() { return this.t + (this.step ? 16 - this.step : 0) * this.s16; }
  play(t) {
    const [sec, bar] = this.bars[this.bar], st = this.step, last = bar === sec.bars - 1, r = this.r, root = sec.root[bar % sec.root.length], kit = this.kit;
    if (st === 0) {
      const barLen = this.s16 * 16, f = (bar + 1) / sec.bars;
      this.lp.frequency.setTargetAtTime(sec.tone[0] * (sec.tone[1] / sec.tone[0]) ** f, t, barLen * 0.5);
      const low = root > 6 ? root - 12 : root; this.droneR.to(semi(low), t, 0.05); this.droneG.to(0.62 * sec.drone * (bar % 2 ? 1 : 0.55), t, bar ? barLen * 0.45 : 0.2); this.droneF.to(500 + 700 * f, t, barLen); this.windG.to(0.5 * (sec.wind || 0), t, 1.2); this.windF.to(330 + 260 * Math.abs(r()), t, 2);
    }
    let heavy = 0;
    for (const k in DRUMS) {
      const rows = sec[k], line = last && sec.fill && sec.fill[k] !== undefined ? sec.fill[k] : rows && rows[bar % rows.length], v = line ? +line[st] || 0 : 0; if (!v) continue;
      const [bufs, gain, pan, send, rate] = DRUMS[k], vel = (v / 9) ** 1.5 * (1 + 0.07 * r()), late = 0.0035 * Math.abs(r());                 // people, not a machine
      this.hit(kit[bufs[(st + bar) % bufs.length]], t + late, gain * vel, rate * (1 + 0.012 * r()), this.panner(pan), send);
      if (k === 'war' && v > 5) heavy = v / 9;
    }
    if (heavy) { const g = this.duck.gain; g.setTargetAtTime(1 - 0.68 * heavy, t, 0.005); g.setTargetAtTime(1, t + 0.06, 0.07); }                // the big drum pushes the strings back
    for (const k in TONES) {
      const rows = sec[k], line = rows && !(last && sec.fill && rows.length > 1 && rows[bar % rows.length] === '') ? rows[bar % rows.length] : null, c = line ? line[st] : '.'; if (!c || c === '.') continue;
      const [name, gain] = TONES[k], n = root + parseInt(c, 12), acc = st % 4 === 0 ? 1 : st % 2 === 0 ? 0.82 : 0.68, rate = semi(k === 'chord' && n > 6 ? n - 12 : n);
      const [s, g] = this.hit(kit[name], t, gain * acc * (1 + 0.05 * r()), rate, this.lp, 0);
      if (k === 'chord') { let len = 16; for (let i = st + 1; i < 16; i++) if (line[i] !== '.') { len = i - st; break; } const end = t + len * this.s16; g.gain.setTargetAtTime(0, end - 0.05, 0.03); s.stop(end + 0.2); }
    }
    if (sec.lead) for (const [b, at, n, len, vel] of sec.lead) if (b === bar && at === st) this.note('bow', t, n, len * this.s16, vel * 0.56, 0.12, 0.42);
    if (sec.pluck) for (const [b, at, n, , vel] of sec.pluck) if (b === bar && at === st) this.hit(kit.pluck, t + 0.004 * Math.abs(r()), vel * 0.8, semi(n) * (1 + 0.001 * r()), this.panner(-0.12), 0.4);
  }
  note(name, t, n, len, vel, pan, send) {
    const [s, g] = this.hit(this.kit[name], t, vel, semi(n), this.panner(pan), send); g.gain.setTargetAtTime(0, t + len, 0.07); s.stop(t + len + 0.6);
  }
  stop(t, fade) { this.stopAt = t; this.master.gain.cancelScheduledValues(t); this.master.gain.setTargetAtTime(0, t, fade); this.sendGate.gain.cancelScheduledValues(t); this.sendGate.gain.setTargetAtTime(0, t, fade * 1.5); this.drone.stop(t + fade * 8 + 0.1); this.windSrc.stop(t + fade * 8 + 0.1); this.drone.onended = () => { this.master.disconnect(); this.sendGate.disconnect(); }; }
}

export class Music {
  constructor(ctx, kit, out, room) { this.ctx = ctx; this.kit = kit; this.out = out; this.room = room; this.deck = null; this.old = null; this.mode = null; this.held = false; }
  /** Change song. race -> final lands on the bar line; everything else cross-fades. */
  set(mode) {
    if (mode === this.mode) return; const was = this.mode, now = this.ctx.currentTime + 0.05; this.mode = mode;
    if (mode !== 'race') this.held = false;                                                            // left before GO: the countdown no longer holds the song back
    if (this.held && mode === 'race') return;                                                          // waiting for GO
    if (was === 'race' && mode === 'final' && this.deck) { const t = Math.max(now, this.deck.nextBar()); this.start(mode, t, 0, t, 0.04); }
    else this.start(mode, now, mode === 'menu' ? 0.8 : mode === 'race' ? 0 : 0.12, now, mode ? 0.25 : 0.5);
  }
  start(mode, t, fadeIn, stopAt, fadeOut) {
    if (this.deck) { this.deck.stop(stopAt, fadeOut); this.old = this.deck; this.deck = null; }
    if (mode && SONGS[mode]) this.deck = new Deck(this.ctx, this.kit, this.out, this.room, mode, t, fadeIn);
  }
  /** Countdown running: clear the air for the start drums. */
  hold() { if (this.held) return; this.held = true; if (this.deck) this.start(null, 0, 0, this.ctx.currentTime, 0.12); }
  /** GO: the race music hits bar one on the same instant. */
  go() { if (!this.held) return; this.held = false; if (!this.mode) return; this.mode = 'race'; this.start('race', this.ctx.currentTime + 0.03, 0, this.ctx.currentTime, 0.1); }
  pump() { const now = this.ctx.currentTime; if (this.old) { this.old.pump(now); if (this.old.t >= this.old.stopAt - 1e-4) this.old = null; } if (this.deck) this.deck.pump(now); }
}
