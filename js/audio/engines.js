// Main-thread side of the engine sounds. Both banks take the same control block (see PARAMS in engine-voice.js).
import { EngineVoice, ENGINES, P, PARAMS } from './engine-voice.js';
import { Glide } from './mix.js';

export const VOICES = 8;

/** Try the AudioWorklet; without one (plain http on a LAN address, old browser) fall back to pitched loops, quietly. */
export async function makeEngines(ctx, out, { forceLoops = false } = {}) {
  if (!forceLoops && ctx.audioWorklet) {
    try {
      await ctx.audioWorklet.addModule(new URL('./engine-worklet.js', import.meta.url).href);
      return new WorkletBank(ctx, out);
    } catch { /* fall through to the loops */ }
  }
  return new LoopBank(ctx, out);
}

class Bank {
  constructor() { this.block = new Float32Array(VOICES * PARAMS); this.ids = []; }
  /** Set one voice for this frame. Nothing is sent until flush(). */
  set(i, rpm, load, gain, pan, cut, limp, spd, bright, detail) {
    const b = this.block, k = i * PARAMS;
    b[k + P.rpm] = rpm; b[k + P.load] = load; b[k + P.gain] = gain; b[k + P.pan] = pan; b[k + P.cut] = cut; b[k + P.limp] = limp; b[k + P.spd] = spd; b[k + P.bright] = bright; b[k + P.detail] = detail;
  }
  mute() { for (let i = 0; i < VOICES; i++) this.block[i * PARAMS + P.gain] = 0; this.flush(); }
}

class WorkletBank extends Bank {
  constructor(ctx, out) { super(); this.kind = 'worklet'; this.node = new AudioWorkletNode(ctx, 'bone-dry-engines', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }); this.node.connect(out); }
  setup(ids) { this.ids = ids.slice(0, VOICES); this.block.fill(0); this.node.port.postMessage({ ids: this.ids }); }
  flush() { this.node.port.postMessage(this.block); }
  /** Resolves once the audio thread has read everything sent so far (offline renders need this). */
  sync() { return new Promise((ok) => { this.node.port.onmessage = () => ok(); this.node.port.postMessage({ sync: 1 }); }); }
}

const loops = new Map();                                                     // id -> [coasting, pulling] AudioBuffers, shared by all banks
function bakeLoops(id) {
  if (loops.has(id)) return loops.get(id);
  const sr = 48000, e = ENGINES[id] || ENGINES.kingsnake, cycles = 24, len = Math.round(sr * 120 / ((e.low + e.red) / 2)) * cycles, rpm = sr * 120 * cycles / len;
  const made = [0.12, 1].map((load) => {
    const v = new EngineVoice(sr, id, 5), L = new Float32Array(len * 3), R = new Float32Array(len * 3);
    v.target[P.rpm] = v.rpm = rpm; v.target[P.load] = v.load = load; v.target[P.gain] = v.gain = 1; v.target[P.pan] = v.pan = -1; v.target[P.spd] = v.spd = 0.6;
    v.render(L, R, L.length);
    const buf = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: sr }), d = buf.getChannelData(0), x = 960;
    for (let i = 0; i < len; i++) d[i] = L[len + i];
    for (let i = 0; i < x; i++) { const k = i / x; d[i] = L[len + i] * Math.sqrt(k) + L[len * 2 + i] * Math.sqrt(1 - k); }
    return buf;
  });
  const entry = { rpm, bufs: made }; loops.set(id, entry); return entry;
}

class LoopBank extends Bank {
  constructor(ctx, out) { super(); this.kind = 'loops'; this.ctx = ctx; this.out = out; this.v = []; }
  setup(ids) {
    for (const v of this.v) { for (const s of v.src) s.stop(); v.pan.disconnect(); }
    this.ids = ids.slice(0, VOICES); this.block.fill(0);
    this.v = this.ids.map((id) => {
      const { rpm, bufs } = bakeLoops(id), pan = new StereoPannerNode(this.ctx), lp = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 9000, Q: 0.5 });
      const src = bufs.map((buffer) => new AudioBufferSourceNode(this.ctx, { buffer, loop: true })), g = src.map(() => new GainNode(this.ctx, { gain: 0 }));
      src.forEach((s, i) => { s.connect(g[i]).connect(lp); s.start(); }); lp.connect(pan).connect(this.out);
      return { rpm, src, pan, rate: src.map((s) => new Glide(s.playbackRate, 0.3)), gain: g.map((n) => new Glide(n.gain, 0)), p: new Glide(pan.pan, 0), f: new Glide(lp.frequency, 9000) };
    });
  }
  flush() {
    const t = this.ctx.currentTime, b = this.block;
    this.v.forEach((v, i) => {
      const k = i * PARAMS, load = b[k + P.load], sick = b[k + P.limp] > 0.02 && Math.random() < b[k + P.limp] * 0.12, g = b[k + P.gain] * (b[k + P.cut] || sick ? 0.1 : 1), r = b[k + P.rpm] / v.rpm;
      v.rate[0].to(r, t, 0.03); v.rate[1].to(r, t, 0.03);
      v.gain[0].to(g * Math.sqrt(1 - load), t, 0.02); v.gain[1].to(g * Math.sqrt(load), t, 0.02);
      v.p.to(b[k + P.pan], t, 0.08); v.f.to(420 + 9000 * b[k + P.bright] ** 2, t, 0.08);
    });
  }
  sync() { return Promise.resolve(); }
}
