// The mixing desk. Everything meets here, gets out of the way of what matters, and leaves through a limiter.
//   engines, wheels -> sfxDuck -\
//   music ----------> musicDuck --> sum -> high-pass -> limiter -> trim -> soft clip -> speakers
//   boost, hits, ui, room ------/

/** AudioParam with memory: skips changes nobody could hear, so 60 calls a second stay cheap. */
export class Glide {
  constructor(param, v) { this.p = param; this.v = v; param.value = v; }
  to(v, t, tc = 0.04) { const d = Math.abs(v - this.v); if (d < 1e-4 || d < Math.abs(this.v) * 0.004) return; this.v = v; this.p.setTargetAtTime(v, t, tc); }
}

const softClip = () => Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1, a = Math.abs(x); return a < 0.72 ? x : Math.sign(x) * (0.72 + 0.2 * Math.tanh((a - 0.72) / 0.2)); });

export function makeMix(ctx, room) {
  const bus = (g) => new GainNode(ctx, { gain: g });
  const m = { engines: bus(0.28), wheels: bus(0.8), boost: bus(0.56), hits: bus(1.1), ui: bus(0.62), music: bus(1), sfx: bus(1), roomIn: bus(1), roomOut: bus(0.9), musicRoom: bus(1), sfxDuck: bus(1), musicDuck: bus(1), musicTone: null, sum: bus(0.52) };
  // Laptop speakers cannot play under about 40 Hz; it would only push the limiter.
  const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 38, Q: 0.7 });
  m.limiter = new DynamicsCompressorNode(ctx, { threshold: -11, knee: 5, ratio: 16, attack: 0.002, release: 0.16 });
  const trim = bus(0.86);                                               // the node adds make-up gain by itself; take it back
  const clip = new WaveShaperNode(ctx, { curve: softClip(), oversample: '2x' });
  const conv = new ConvolverNode(ctx, { buffer: room, disableNormalization: true });
  m.musicTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.5 });

  m.engines.connect(m.sfxDuck); m.wheels.connect(m.sfxDuck); m.sfxDuck.connect(m.sfx); m.boost.connect(m.sfx); m.hits.connect(m.sfx);
  m.sfx.connect(m.sum); m.ui.connect(m.sum);
  const mhp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 52, Q: 0.6 }), air = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 2600, gain: 4 });
  const low = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 125, gain: -3 }), mid = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 650, Q: 0.45, gain: 3.5 });       // weight moved to where a laptop speaker lives
  m.music.connect(mhp).connect(low).connect(mid).connect(air).connect(m.musicTone).connect(m.musicDuck).connect(m.sum);
  m.roomIn.connect(conv).connect(m.roomOut).connect(m.sfx);
  m.musicRoom.connect(new ConvolverNode(ctx, { buffer: room, disableNormalization: true })).connect(m.music);      // its own room, so music volume means all of it
  m.sum.connect(hp).connect(m.limiter).connect(trim).connect(clip).connect(ctx.destination);

  m.out = clip;                                                             // tap for meters

  const dip = (g, to, hold, back) => { const t = ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(to, t, 0.012); g.setTargetAtTime(1, t + hold, back); };
  m.dipMusic = (to = 0.55, hold = 0.15, back = 0.25) => dip(m.musicDuck.gain, to, hold, back);
  m.dipEngines = (to = 0.6, hold = 0.1, back = 0.18) => dip(m.sfxDuck.gain, to, hold, back);
  return m;
}
