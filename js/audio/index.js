// createAudio(): the one object the game talks to. Safe to call from the first line of the page; it stays silent until a key or click.
import { createCore } from './core.js';
import { bakeKit, makeRoom, toBuffer } from './kit.js';

/** Bake the kit in a worker, or in small slices on this thread if workers are not available.
 *  One kit object that fills up: `menu` resolves when the title screen can play, `whole` when everything is there. */
export function loadKit() {
  const kit = {}, add = (raw) => { for (const k in raw) if (!kit[k]) kit[k] = toBuffer(raw[k]); return kit; };
  let first, last; const menu = new Promise((r) => { first = r; }), whole = new Promise((r) => { last = r; });
  const early = (raw) => first(add(raw)), all = (raw) => { early(raw); last(kit); }, here = () => bakeKit(() => new Promise((r) => setTimeout(r, 0)), early).then(all);
  try {
    const w = new Worker(new URL('./kit-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { if (data.whole) { w.terminate(); all(data.kit); } else early(data.kit); }; w.onerror = (e) => { e.preventDefault(); w.terminate(); here(); };
  } catch { here(); }
  return { menu, whole };
}

const GESTURES = ['keydown', 'mousedown', 'pointerup', 'touchend'];

/**
 * @returns {{ unlock(): Promise<void>, frame(race, humans, dt), event(e, race), music(mode), ui(kind), setVolumes({music, sfx}), pause(on), ready: boolean, state: string }}
 * unlock() must be called from a key, click or touch at least once; the object also listens for the first gesture by itself.
 */
export function createAudio() {
  const kit = loadKit(), volumes = {}; let ctx = null, core = null, starting = null, mode = null, paused = false, timer = 0;

  // Outside a gesture resume() never settles, so nobody may wait on it for long.
  const wake = () => Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
  async function build() {
    const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return;
    ctx = new C({ latencyHint: 'balanced' });     // a little more buffer than 'interactive': four 3D views must not make it crackle
    wake(); const made = await createCore(ctx, await kit.menu, toBuffer(makeRoom()));
    made.setVolumes(volumes); made.pause(paused); made.music(mode); core = made; timer = setInterval(() => core.tick(), 25);
  }
  async function unlock() {
    if (!starting) starting = build().catch((err) => { console.warn('audio is off:', err.message); });
    if (ctx && ctx.state !== 'running') await wake();
    await starting; if (ctx?.state === 'running') for (const g of GESTURES) removeEventListener(g, unlock, true);
  }
  for (const g of GESTURES) addEventListener(g, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) { ctx.suspend(); clearInterval(timer); timer = 0; } else { ctx.resume(); if (!timer && core) timer = setInterval(() => core.tick(), 25); } });
  const live = () => core && ctx.state === 'running';

  return {
    unlock,
    frame(race, humans, dt) { if (live()) core.frame(race, humans, dt); },
    event(e, race) { if (live()) core.event(e, race); },
    music(m) { mode = m; if (core) core.music(m); },
    ui(kind) { if (live()) core.ui(kind); },
    setVolumes(v) { Object.assign(volumes, v); if (core) core.setVolumes(v); },
    pause(on) { paused = on; if (core) core.pause(on); },
    /** True once sound can be heard; show "click for sound" while a race runs and this is false. */
    get ready() { return !!live(); },
    get state() { return ctx ? ctx.state : 'waiting'; },
    /** For the dev pages. */
    get core() { return core; }, get context() { return ctx; },
  };
}
