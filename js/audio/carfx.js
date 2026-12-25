// The continuous sounds around one human's car: tyres on each surface, sliding, wind, the boost burner, and fuel going in.
import { SURFACES } from '../sim/surfaces.js';
import { Glide } from './mix.js';

// Per surface id (sim/surfaces.js order): [roll loop, gain, rate, skid loop, gain, rate, how bright the slide is in Hz]
const GROUND = [
  /* tar   */ ['rollTar', 0.42, 1, 'skidTar', 1.05, 1, 5200],
  /* dirt  */ ['rollDirt', 0.55, 1, 'skidGravel', 0.75, 0.9, 4600],
  /* rock  */ ['rollRock', 0.6, 1, 'skidRock', 0.9, 1, 5200],
  /* salt  */ ['rollSalt', 0.5, 1, 'skidGravel', 0.75, 1.3, 9000],
  /* sand  */ ['rollSand', 0.55, 1, 'skidSand', 0.85, 1, 4800],
  /* loose */ ['rollSand', 0.85, 0.72, 'skidGravel', 0.95, 0.7, 3000],
  /* mud   */ ['rollMud', 1.05, 1, 'rollMud', 0.95, 1.35, 1800],
  /* water */ ['rollWater', 1, 1, 'rollWater', 0.95, 1.4, 9000],
  /* deep  */ ['rollWater', 1.2, 0.7, 'rollMud', 0.8, 0.8, 1200],
];
if (GROUND.length !== SURFACES.length) throw new Error('audio: a surface has no sound');

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 1.9) / Math.tanh(1.9));

/** One looping source at a time; changing the loop cross-fades. */
class Swap {
  constructor(ctx, kit, out) { this.ctx = ctx; this.kit = kit; this.out = out; this.name = ''; this.src = null; this.g = null; this.seed = 0; }
  to(name, rate, t) {
    if (name !== this.name) {
      this.drop(t); const buffer = this.kit[name];
      this.src = new AudioBufferSourceNode(this.ctx, { buffer, loop: true, playbackRate: rate }); this.g = new GainNode(this.ctx, { gain: 0 });
      this.g.gain.setTargetAtTime(1, t, 0.03); this.src.connect(this.g).connect(this.out); this.seed = (this.seed + 0.37) % 1; this.src.start(t, this.seed * buffer.duration);
      this.name = name; this.rate = new Glide(this.src.playbackRate, rate);
    }
    this.rate.to(rate, t, 0.08);
  }
  drop(t) { if (!this.src) return; const g = this.g; this.g.gain.setTargetAtTime(0, t, 0.05); this.src.stop(t + 0.4); this.src.onended = () => g.disconnect(); this.src = null; this.name = ''; }
}

export class CarFx {
  constructor(ctx, kit, view, wheelsBus, boostBus) {
    this.ctx = ctx; this.all = [];
    const gain = (g = 0) => new GainNode(ctx, { gain: g }), loop = (name, at) => { const s = new AudioBufferSourceNode(ctx, { buffer: kit[name], loop: true }); s.start(0, at * kit[name].duration); this.all.push(s); return s; };
    const phase = (view * 0.27 + 0.1) % 1;                                  // four players must not play the same noise in step

    this.panW = new StereoPannerNode(ctx); this.panW.connect(wheelsBus); this.panB = new StereoPannerNode(ctx); this.panB.connect(boostBus);
    // wheels
    const rollF = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1200, Q: 0.6 }), rollG = gain(), skidF = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 5000, Q: 0.6 }), skidG = gain();
    rollF.connect(rollG).connect(this.panW); skidF.connect(skidG).connect(this.panW);
    this.roll = new Swap(ctx, kit, rollF); this.skid = new Swap(ctx, kit, skidF); this.roll.seed = phase; this.skid.seed = phase + 0.2;
    this.rollF = new Glide(rollF.frequency, 1200); this.rollG = new Glide(rollG.gain, 0); this.skidF = new Glide(skidF.frequency, 5000); this.skidG = new Glide(skidG.gain, 0);
    // wind
    const windF = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 420, Q: 0.7 }), windG = gain();
    loop('wind', phase).connect(windF).connect(windG).connect(this.panW); this.windF = new Glide(windF.frequency, 420); this.windG = new Glide(windG.gain, 0);
    // burner: a low roar and a bright jet through one clipper, so they fuse
    const roar = loop('roar', phase), jet = loop('jet', phase), roarG = gain(), jetF = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 900, Q: 0.8 }), jetG = gain(), clip = new WaveShaperNode(ctx, { curve });
    roar.connect(roarG).connect(clip); jet.connect(jetF).connect(jetG).connect(clip); clip.connect(this.panB);
    this.roarR = new Glide(roar.playbackRate, 1); this.roarG = new Glide(roarG.gain, 0); this.jetF = new Glide(jetF.frequency, 900); this.jetQ = new Glide(jetF.Q, 0.8); this.jetG = new Glide(jetG.gain, 0);
    // fuel: the neck of the tank is a bottle, its note climbs as the air space shrinks
    const glug = loop('glug', phase), glugF = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 300, Q: 3, gain: 15 }), glugG = gain();
    glug.connect(glugF).connect(glugG).connect(this.panB); this.glugR = new Glide(glug.playbackRate, 0.8); this.glugF = new Glide(glugF.frequency, 300); this.glugG = new Glide(glugG.gain, 0);
  }

  setPan(p) { this.panW.pan.value = p; this.panB.pan.value = p; }

  /** g = this player's share of the mix (1 / sqrt(players)). */
  update(car, g) {
    const t = this.ctx.currentTime, top = car.top || 48, sp = car.speed || 0, s = Math.min(1.45, sp / top), air = !car.grounded, gone = car.respawn > 0, G = GROUND[car.surf] || GROUND[0];
    const on = air || gone ? 0 : 1, slip = Math.abs(car.slip || 0);
    let slide = clamp01((slip - 0.07) / 0.42); slide = slide * slide * (3 - 2 * slide); if (car.drift) slide = Math.max(slide, 0.62); if (car.braking) slide = Math.max(slide, 0.4); if (car.spin > 0) slide = 1;
    slide *= clamp01((sp - 3) / 10);
    if (on) { this.roll.to(G[0], G[2] * (0.62 + 0.5 * s), t); this.skid.to(G[3], G[5] * (0.86 + 0.16 * s + 0.07 * (car.driftTier || 0)), t); }
    this.rollF.to(500 + 6500 * Math.min(1, s) ** 1.3, t, 0.06); this.rollG.to(on * g * G[1] * Math.min(1, s * 1.15) ** 0.8, t, on ? 0.05 : 0.014);
    this.skidF.to(G[6], t, 0.06); this.skidG.to(on * g * G[4] * slide, t, on ? 0.035 : 0.014);

    const w = Math.min(1.2, s), lift = air ? 1.7 + 1.5 * Math.min(1.2, car.airTime || 0) : 1;
    this.windF.to(330 + 950 * w * w + (air ? 260 * Math.min(1.5, car.airTime || 0) : 0), t, 0.12); this.windG.to(gone ? 0 : g * 0.5 * w * w * lift, t, 0.12);

    // The burner gets angrier the longer it is held: that is the tank emptying faster and faster.
    const b = car.boosting && !gone, kind = car.boostKind, hot = Math.min(1, (car.hold || 0) / 3.5), clean = kind === 'ether', small = kind === 'mini' || kind === 'pad';
    this.roarR.to(b ? (clean ? 1.3 : small ? 1.18 : 0.92 + 0.3 * hot) : 0.7, t, b ? 0.12 : 0.2); this.roarG.to(b ? g * (small ? 0.42 : clean ? 0.5 : 0.8 + 0.12 * hot) : 0, t, b ? 0.025 : 0.09);
    this.jetF.to(b ? (clean ? 3600 : 1150 + 1750 * hot) : 480, t, b ? 0.28 : 0.13); this.jetQ.to(b && !clean ? 0.8 + 2.4 * hot : 0.7, t, 0.2); this.jetG.to(b ? g * (small ? 0.5 : clean ? 0.95 : 0.55 + 0.35 * hot) : 0, t, b ? 0.04 : 0.12);

    const fill = clamp01((car.fuel || 0) / (car.tank || 60));
    this.glugR.to(0.78 + 0.62 * fill, t, 0.1); this.glugF.to(240 * 4.2 ** fill, t, 0.1); this.glugG.to(car.pumping && fill < 0.999 ? g * (0.4 + 0.3 * fill) : 0, t, car.pumping ? 0.05 : 0.02);
  }

  hush() { const t = this.ctx.currentTime; for (const k of ['rollG', 'skidG', 'windG', 'roarG', 'jetG', 'glugG']) this[k].to(0, t, 0.06); }
  dispose() { const t = this.ctx.currentTime; this.hush(); this.roll.drop(t); this.skid.drop(t); for (const s of this.all) s.stop(t + 0.5); this.all[0].onended = () => { this.panW.disconnect(); this.panB.disconnect(); }; }
}
