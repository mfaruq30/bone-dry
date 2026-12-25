// The sound of the race, on any AudioContext (the lab page runs exactly this code offline to measure it).
import { ENGINES } from './engine-voice.js';
import { newBox, stepBox } from './gearbox.js';
import { makeEngines, VOICES } from './engines.js';
import { CarFx } from './carfx.js';
import { makeMix, Glide } from './mix.js';
import { Music } from './music.js';
import { SURF } from '../sim/surfaces.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const DETAILED = 4, HEAR = 130, MAX_SHOTS = 25;
const CUE_PITCH = [1, 1.189, 1.335, 1.498];                       // each player's warnings have their own note
const PERSONAL = new Set(['lowFuel', 'full', 'pickup', 'itemGet', 'driftTier', 'lap', 'overtake', 'trick', 'launch', 'pumpStart', 'pumpEnd', 'empty', 'tow']);   // rivals do these silently

export async function createCore(ctx, kit, room, opts) {
  const mix = makeMix(ctx, room), engines = await makeEngines(ctx, mix.engines, opts);
  return new Core(ctx, kit, mix, engines);
}

class Core {
  constructor(ctx, kit, mix, engines) {
    this.ctx = ctx; this.kit = kit; this.mix = mix; this.engines = engines; this.score = new Music(ctx, kit, mix.music, mix.musicRoom);
    this.fx = []; this.boxes = []; this.race = null; this.humans = []; this.paused = false; this.lastFrame = -1; this.live = 0; this.lastPlay = new Map();
    const arr = () => new Float32Array(VOICES);
    this.near = arr(); this.side = arr(); this.dist = arr(); this.closing = arr(); this.view = new Int8Array(VOICES); this.lastHit = arr().fill(-9); this.flood = arr(); this.rank = []; this.kinds = [];
    this.fuelMark = [0, 0, 0, 0]; this.at = { g: 0, pan: 0, view: -1 };
    this.musicV = new Glide(mix.music.gain, 0); this.sfxV = new Glide(mix.sfx.gain, 1); this.toneV = new Glide(mix.musicTone.frequency, 20000); this.roomV = new Glide(mix.roomOut.gain, 0.9); 
    this.setVolumes({ music: 0.6, sfx: 0.9 });
  }

  // ---- per frame ------------------------------------------------------------------------------------------------
  frame(race, humans, dt) {
    const t = this.ctx.currentTime; this.lastFrame = t;
    if (!race || !race.cars || this.paused || !this.kit.crowd) { this.quiet(); return; }        // crowd is baked last: before that the cars stay silent
    if (race !== this.race || race.cars.length !== this.count) this.newRace(race);
    if (humans.length !== this.fx.length) this.seat(humans.length);
    this.humans = humans;
    const n = humans.length, share = 1 / Math.sqrt(Math.max(1, n)), cars = race.cars, m = Math.min(VOICES, cars.length);
    let burning = 0, open = 0;

    for (let i = 0; i < m; i++) this.locate(cars[i], i, dt);
    this.rank.sort(this.byNear);                                                                     // humans first, then whoever is closest
    for (let r = 0; r < m; r++) {
      const i = this.rank[r], c = cars[i], v = this.view[i], mine = v >= 0 && humans[v].i === c.i, e = this.boxes[i].spec;
      if (!mine && this.near[i] < 0.004) { this.engines.set(i, e.idle, 0, 0, 0, 0, 0, 0, 0.2, 0); continue; }
      const box = stepBox(this.boxes[i], c, dt); this.flood[i] = Math.max(0, this.flood[i] - dt);
      const starving = c.limping ? 1 : this.flood[i] > 0 ? 0.85 : c.fuel < c.tank * 0.05 ? 0.28 : 0, spd = Math.abs(c.v) / (c.top || 48);
      const doppler = mine ? 1 : Math.min(1.16, Math.max(0.87, 343 / (343 - this.closing[i])));
      let g = mine ? share : 0.42 * share * this.near[i]; if (c.respawn > 0) g *= 0.25; if (c.finished) g *= 0.5; if (c.boosting) g *= mine ? 0.85 : 1.5;   // under boost the burner takes over
      this.engines.set(i, box.rpm * doppler, box.load, g, this.side[i], box.cut > 0 ? 1 : 0, starving, spd, mine ? 1 : 0.25 + 0.7 * this.near[i], r < DETAILED ? 1 : 0);
      if (mine && box.shifted && !c.limping) this.play('knock', (e.red < 3000 ? 0.16 : 0.09) * share, { rate: e.red < 3000 ? 0.8 : 1.35, pan: this.side[i] });
    }
    this.engines.flush();

    for (let k = 0; k < n; k++) {
      const c = humans[k]; this.fx[k].update(c, share); if (c.boosting) burning++; open += c.zone === 'canyon' || c.zone === 'refinery' ? 1 : 0;
      if (c.pumping) {                                                                                // one tick for every two litres on the counter
        const mark = Math.floor(c.fuel / 2); if (mark > this.fuelMark[k]) this.play('tick', 0.8 * share, { rate: 0.8 + 0.6 * clamp01(c.fuel / c.tank), pan: this.panOf(k), key: 'tick' + k }); this.fuelMark[k] = mark;
      } else this.fuelMark[k] = Math.floor(c.fuel / 2);
    }
    this.roomV.to(0.7 + 0.9 * open / Math.max(1, n), t, 0.6);                                       // canyon walls and the refinery answer back
    this.musicV.to(this.musicVol * (burning ? 0.8 : 1), t, burning ? 0.1 : 0.4);
  }

  newRace(race) {
    this.race = race; this.count = race.cars.length; const cars = race.cars.slice(0, VOICES);
    this.engines.setup(cars.map((c) => c.id)); this.boxes = cars.map((c) => newBox(ENGINES[c.id] ? c.id : 'kingsnake')); this.kinds = cars.map(() => null);
    this.rank = cars.map((_, i) => i); this.lastHit.fill(-9); this.flood.fill(0); this.dist.fill(0); this.byNear = (a, b) => this.near[b] - this.near[a];
  }
  /** One effect set per human; views on the left play left, views on the right play right. */
  seat(n) { for (const f of this.fx) f.dispose(); this.fx = Array.from({ length: n }, (_, k) => { const f = new CarFx(this.ctx, this.kit, k, this.mix.wheels, this.mix.boost); f.setPan(n === 1 ? 0 : k % 2 ? 0.45 : -0.45); return f; }); }
  panOf(k) { return this.fx.length <= 1 ? 0 : k % 2 ? 0.45 : -0.45; }

  /** Loudness and side of car i for whichever human is closest. A world sound is heard once, never once per view. */
  locate(c, i, dt) {
    let best = -1, d = 1e9; const H = this.humans;
    for (let k = 0; k < H.length; k++) { if (H[k].i === c.i) { this.near[i] = 10 - k; this.side[i] = this.panOf(k); this.view[i] = k; this.closing[i] = 0; return; } const q = Math.hypot(c.x - H[k].x, c.z - H[k].z); if (q < d) { d = q; best = k; } }
    this.view[i] = best; if (best < 0) { this.near[i] = 0; return; }
    this.near[i] = this.fall(d); this.side[i] = this.sideOf(best, c.x, c.z, d);
    if (dt > 0) { const v = this.dist[i] ? (this.dist[i] - d) / dt : 0; this.closing[i] += (Math.max(-70, Math.min(70, v)) - this.closing[i]) * Math.min(1, dt * 6); } this.dist[i] = d;
  }
  fall(d) { return d > HEAR ? 0 : (1 - d / HEAR) / (1 + (d / 14) ** 2); }
  sideOf(k, x, z, d) { const h = this.humans[k], right = d > 0.5 ? ((x - h.x) * -Math.cos(h.yaw) + (z - h.z) * Math.sin(h.yaw)) / d : 0, w = Math.min(1, d / 9); return this.humans.length <= 1 ? 0.7 * right * w : this.panOf(k) + 0.25 * right * w; }
  /** Fill this.at for an event: at a car, or at a point in the world. */
  place(c, x, z) {
    const o = this.at, n = this.humans.length; o.g = 0; o.pan = 0; o.view = -1; const share = 1 / Math.sqrt(Math.max(1, n));
    if (c) { for (let k = 0; k < n; k++) if (this.humans[k].i === c.i) { o.g = share; o.pan = this.panOf(k); o.view = k; return o; } x = c.x; z = c.z; }
    if (x === undefined) return o; let d = 1e9, b = -1; for (let k = 0; k < n; k++) { const q = Math.hypot(x - this.humans[k].x, z - this.humans[k].z); if (q < d) { d = q; b = k; } }
    if (b >= 0) { o.g = 0.75 * share * this.fall(d); o.pan = this.sideOf(b, x, z, d); } return o;
  }

  // ---- one-shots ------------------------------------------------------------------------------------------------
  /** Play a kit sound. gain 1 = as loud as a car crash. opts: rate, pan, at (seconds from now), room (send), bus, key (double-trigger guard), lp (Hz) */
  play(name, gain, { rate = 1, pan = 0, at = 0, room = 0.18, bus = this.mix.hits, key = name, lp = 0 } = {}) {
    const buffer = this.kit[name], now = this.ctx.currentTime, t = now + at; if (!buffer || gain < 0.012) return null;
    if (!at) { if (now - (this.lastPlay.get(key) ?? -9) < 0.04) return null; this.lastPlay.set(key, now); }
    if (this.live >= MAX_SHOTS && (gain < 0.45 || this.live >= MAX_SHOTS * 1.6)) return null;       // a pile-up: keep the loud ones
    const s = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: rate }), g = new GainNode(this.ctx, { gain }); let end = g;
    if (lp) { const f = new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: lp, Q: 0.5 }); s.connect(f).connect(g); } else s.connect(g);
    if (pan && buffer.numberOfChannels === 1) { end = new StereoPannerNode(this.ctx, { pan: Math.max(-1, Math.min(1, pan)) }); g.connect(end); }
    end.connect(bus); if (room) { const w = new GainNode(this.ctx, { gain: room }); end.connect(w).connect(this.mix.roomIn); }
    this.live++; s.onended = () => { this.live--; end.disconnect(); }; s.start(t); return s;
  }

  event(e, race = this.race) {
    if (!e || this.paused) return; const c = race?.cars && e.car !== undefined ? race.cars[e.car] : null, o = this.place(c, e.x, e.z), g = o.g, pan = o.pan, mine = o.view >= 0, r = 0.94 + 0.12 * Math.random();
    if (c && !mine && PERSONAL.has(e.type)) return;
    const cue = this.humans.length > 1 && mine ? Math.sign(pan) * 0.8 : pan, own = mine ? CUE_PITCH[o.view] : 1, key = e.type + (mine ? o.view : 'w' + (e.car ?? ''));
    const hit = (name, gain, opt) => this.play(name, gain * g, { pan, key: key + name, ...opt });
    const call = (name, gain, opt) => this.play(name, gain * (mine ? Math.sqrt(g) : g), { pan: cue, key: key + name, ...opt });       // a message for one driver must survive three others
    const all = (name, gain, opt) => this.play(name, gain, { key: 'all' + name, ...opt });          // heard by the whole room
    switch (e.type) {
      case 'count': this.count_(e.n, all); break;
      case 'rocket':
        if (e.kind === 'flooded') { hit('cough', 1); if (c) this.flood[e.car] = 1.3; }
        else if (e.kind === 'perfect') { hit('crack', 1.1); hit('whoosh', 0.9); hit('zing', 0.7, { rate: 0.8 }); }
        else { hit('crack', e.kind === 'good' ? 0.6 : 0.3, { rate: 1.15 }); hit('gust', 0.6); } break;
      case 'boost': if (c) this.kinds[e.car] = e.kind;
        if (e.kind === 'mini') { hit('zing', 0.9, { rate: 0.9 }); hit('gust', 0.8, { rate: 1.2 }); }
        else if (e.kind === 'pad') { hit('gust', 1, { rate: 1.3 }); hit('crack', 0.45, { rate: 1.3 }); }
        else if (e.kind === 'ether') { hit('crack', 1, { rate: 1.25 }); hit('nitro', 1); if (mine) this.mix.dipMusic(0.6, 0.25, 0.4); }
        else { hit('crack', 0.95, { rate: r }); if (mine) this.mix.dipMusic(0.7, 0.15, 0.3); } break;
      case 'boostEnd': { const k = c ? this.kinds[e.car] : 'fuel'; if (k === 'ether') hit('nitro', 0.7, { rate: 0.8 }); else if (k === 'fuel' || !k) hit('tail', 0.75, { rate: r }); break; }
      case 'driftTier': call('zing', 0.6 + 0.2 * e.tier, { rate: 0.8 + 0.25 * e.tier }); break;
      case 'hit': this.crash(e, c, o, r); break;
      case 'launch': hit('gust', 0.5, { rate: r }); break;
      case 'land': { const k = clamp01(((e.impact || 0) - 2) / 13); if (k <= 0) break; hit('thud', 0.35 + 0.75 * k, { rate: 1.15 - 0.3 * k }); if (k > 0.55) hit('clangB', 0.4 * k, { rate: 0.7, at: 0.02 }); if (k > 0.8 && mine) this.mix.dipEngines(0.55, 0.08); break; }
      case 'trick': hit('whoosh', 0.9, { rate: r }); hit('chain', 0.6, { rate: 0.8, at: 0.12 }); break;
      case 'splash': { const k = clamp01((e.force ?? 8) / 20), mud = c && c.surf === SURF.mud; hit(mud ? 'splat' : 'splash', 0.7 + 0.55 * k, { rate: (mud ? 1.15 : 1.25) - 0.45 * k }); break; }
      case 'pumpStart': hit('latch', 0.85, { rate: r }); break;
      case 'pumpEnd': hit('unlatch', 0.7, { rate: r }); break;
      case 'full': call('full', 0.8, { room: 0.3 }); break;
      case 'lowFuel': call('buzzer', 1.05, { rate: own, room: 0.05 }); break;
      case 'empty': hit('cough', 1); hit('barrel', 0.7, { rate: 0.6, at: 0.32 }); break;
      case 'tow': hit('latch', 0.6, { rate: 0.8 }); for (let k = 0; k < 4; k++) hit('chain', 0.7, { rate: 0.7, at: 0.1 + k * 0.09 }); hit('slurp', 0.7, { at: 0.3 }); break;
      case 'pickup': hit(e.kind === 'crate' ? 'crate' : 'jerrycan', 0.85, { rate: r }); break;
      case 'itemGet': call('ratchet', 0.75, { at: 0.06 }); break;
      case 'itemUse': if (e.item === 'oil') hit('glop', 0.9, { rate: r }); else if (e.item === 'harpoon') hit('thunk', 1, { rate: r }); break;                       // the flask speaks through its boost event
      case 'oilLand': hit('splat', 0.8, { rate: r }); break;
      case 'rammed': hit('clangB', e.hard ? 1 : 0.7, { rate: 0.8 * r }); hit('slide', 0.7, { rate: r, at: 0.08 }); if (e.hard) hit('crash', 0.8, { rate: r }); break;
      case 'slicked': hit('slide', 0.95, { rate: r }); break;
      case 'harpoonHit': { hit('twang', 1); if (mine) this.mix.dipEngines(0.5, 0.15, 0.3); hit('slurp', 0.8, { at: 0.22 }); const by = race?.cars?.[e.by]; if (by) { const q = this.place(by); if (q.view >= 0) { this.play('twang', 0.7 * q.g, { pan: q.pan, rate: 1.12, key: 'twang-by' }); this.play('slurp', 0.7 * q.g, { pan: q.pan, rate: 1.25, at: 0.22 }); } } break; }
      case 'respawn': hit('suck', 0.8, { rate: r }); break;
      case 'lap': call(e.best ? 'honkBest' : 'honk', 0.85, { rate: own ** 0.5, room: 0.45 }); if (mine) this.mix.dipMusic(0.6, 0.35); break;
      case 'finalLap': if (!mine) break; if (this.lastLapOf === race) { call('honkBest', 0.8, { rate: 0.8, room: 0.45 }); break; } this.lastLapOf = race;              // one siren a race, for the first of us to get there
        all('siren', 0.62 / Math.sqrt(Math.max(1, this.humans.length)) ** 0.5, { room: 0.4 }); all('boomLow', 0.8); this.mix.dipMusic(0.5, 0.8, 0.6); if (this.score.mode === 'race') this.music('final'); break;
      case 'finish': this.finish(e, mine, hit, all); break;
      case 'overtake': if (e.pos === 1) call('anvil', 0.4, { rate: 1.2, room: 0.4 }); else call('gust', 0.4, { rate: 1.35 }); break;
      case 'hazard': this.hazard(e, race, o); break;
      case 'over': all('boomLow', 0.9); all('plate', 0.6, { rate: 0.8, room: 0.5 }); break;
    }
  }

  /** The start: one drum, two drums, a roll that runs into GO. The music waits and lands with it. */
  count_(n, all) {
    if (n > 0) {
      this.score.hold(); all('war', 0.95, { room: 0.5 }); all('barrel', 0.45, { room: 0.5, rate: 0.8 }); all('braamLow', 0.26 + 0.08 * (3 - n), { room: 0.4, rate: [1, 1.189, 1.06, 1][n] });
      if (n < 3) this.play('warB', 0.7, { at: 0.75, room: 0.4 });
      if (n === 1) for (let k = 0; k < 10; k++) this.play(k % 2 ? 'midB' : 'mid', 0.16 + 0.07 * k, { at: 0.4 + k * 0.06, pan: k % 2 ? 0.3 : -0.3, room: 0.3, rate: 1 + 0.02 * k });
      return;
    }
    this.score.go(); all('boomLow', 1, { room: 0.5 }); all('war', 1); all('plate', 0.6, { room: 0.5 }); all('braam', 0.6, { room: 0.4 }); all('honkLong', 0.34, { room: 0.5, rate: 0.8 }); this.mix.dipMusic(0.7, 0.2, 0.4);
  }

  crash(e, c, o, r) {
    const now = this.ctx.currentTime, i = c ? Math.min(VOICES - 1, e.car) : 0, k = clamp01((e.force ?? 5) / 16), gap = now - this.lastHit[i]; if (gap < 0.12) return;
    const g = o.g, opt = { pan: o.pan, key: 'hit' + i, rate: r }; this.lastHit[i] = now;
    if (k < 0.14) { if (e.with === 'wall' && gap > 0.2) this.play('scrape', (0.35 + k * 2) * g, opt); else if (e.with !== 'wall') this.play('knock', (0.3 + 2 * k) * g, opt); return; }
    if (e.with === 'car') { this.play(r > 1 ? 'clang' : 'clangB', (0.62 + 0.55 * k) * g, { ...opt, rate: r * (1.12 - 0.25 * k) }); if (k > 0.6) this.play('crash', 0.6 * k * g, { ...opt, key: opt.key + 'b', at: 0.015 }); }
    else if (e.with === 'prop') { this.play('crate', (0.5 + 0.5 * k) * g, opt); this.play('knock', (0.5 + 0.5 * k) * g, { ...opt, key: opt.key + 'b' }); }
    else { this.play(r > 1 ? 'crash' : 'crashB', (0.35 + 0.75 * k) * g, { ...opt, rate: r * (1.2 - 0.32 * k) }); if (k > 0.75) this.play('plate', 0.5 * g, { ...opt, key: opt.key + 'b', at: 0.05 }); }
    if (o.view >= 0 && k > 0.35) { this.mix.dipEngines(1 - 0.6 * k, 0.09); this.mix.dipMusic(1 - 0.45 * k, 0.12); }
  }

  finish(e, mine, hit, all) {
    if (!mine) { hit('honk', 0.5); return; }
    const now = this.ctx.currentTime, place = e.pos || 8, joy = place === 1 ? 1 : place <= 3 ? 0.75 : 0.5, busy = now - (this.cheerAt ?? -9) < 4; if (!busy) this.cheerAt = now;
    if (busy) hit('honkLong', 0.7, { rate: 0.94, room: 0.4 }); else all('crowd', 0.85 * joy, { room: 0.35 }); if (!busy) all('honkLong', 0.55, { room: 0.5, rate: place === 1 ? 1 : 0.84 }); all('boomLow', 0.8 * joy); this.mix.dipMusic(0.45, 1.4, 1.2);
    if (place === 1) { all('braam', 0.6, { room: 0.4, rate: 1.1892 }); all('plate', 0.7, { room: 0.5 }); this.play('anvil', 0.5, { at: 0.43, room: 0.5 }); this.play('anvil', 0.5, { at: 0.86, room: 0.5, rate: 1.1892 }); this.play('anvil', 0.6, { at: 1.29, room: 0.5, rate: 1.4983 }); }
  }

  hazard(e, race, o) {
    const h = race?.hazards?.find?.((q) => q.id === e.id), k = `${h?.type || ''} ${e.id}`.toLowerCase(), opt = { pan: o.pan, room: 0.4, key: 'hz' + e.id }, is = (re) => re.test(k), g = Math.min(1, o.g * 1.6);
    const two = (a, ga, b, gb, at = 0.05) => { this.play(a, ga * g, opt); if (b) this.play(b, gb * g, { ...opt, at }); };
    if (e.kind === 'warn') { if (is(/flame|fire|jet|geyser|steam/)) two('steam', 0.5); else if (is(/boulder|rock|roll/)) two('rumble', 0.8); else if (is(/bubble|tar/)) two('glop', 0.5); else two('creak', 0.9); return; }
    if (is(/flame|fire|jet/)) two('flame', 1); else if (is(/geyser|steam|sand/)) two('steam', 1, 'thud', 0.5); else if (is(/boulder|rock|roll/)) two('thud', 1, 'rumble', 0.8); else if (is(/bubble|tar|barrel/)) two('splat', 0.9); else if (is(/devil|dust|weed/)) two('gust', 0.9); else two('crash', 1, 'plate', 0.8);
  }

  // ---- everything else ------------------------------------------------------------------------------------------
  music(mode) { this.score.set(mode); }
  ui(kind) {
    const bus = this.mix.ui, r = 0.97 + 0.06 * Math.random();
    if (kind === 'move') this.play('uiMove', 1, { bus, room: 0.1, rate: r }); else if (kind === 'ok') this.play('uiOk', 1, { bus, room: 0.25 }); else if (kind === 'back') this.play('uiBack', 1, { bus, room: 0.15 }); else if (kind === 'join') this.play('uiJoin', 1, { bus, room: 0.35, rate: r });
  }
  setVolumes({ music, sfx }) {
    const t = this.ctx.currentTime; if (music !== undefined) { this.musicVol = 1.25 * clamp01(music) ** 1.6; this.musicV.to(this.musicVol, t, 0.05); } if (sfx !== undefined) this.sfxV.to(1.18 * clamp01(sfx) ** 1.6, t, 0.05);
  }
  /** Pause menu: the race goes silent, the music sinks behind a wall, menu clicks still work. */
  pause(on) { if (on === this.paused) return; this.paused = on; const t = this.ctx.currentTime; this.toneV.to(on ? 380 : 20000, t, on ? 0.08 : 0.2); if (on) this.quiet(); }
  quiet() { if (this.humans.length || this.fx.length) { for (const f of this.fx) f.hush(); } this.engines.mute(); }
  /** Called by a timer: keeps the score fed, and mutes the cars if the game stopped calling frame(). */
  tick() { this.score.pump(); if (this.lastFrame >= 0 && this.ctx.currentTime - this.lastFrame > 0.4) { this.lastFrame = -1; this.quiet(); } }
}
