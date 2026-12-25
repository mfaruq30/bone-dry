// Turns keyboards, gamepads and phones into one Input per player. See docs/CONTRACT.md "Input".
import { BINDINGS, PAD, createHalf, isPlayStation, neutral, padDown, playstation, press, readKeys, readPad, release, releaseAll, stepHalf, tally } from './mapping.js';

const EDITABLE = /^(INPUT|TEXTAREA|SELECT)$/;

/**
 * @param {{ link?: object }} deps link: the phone link, or null
 * onPause fires for Start on a gamepad. Escape belongs to the game loop.
 * @returns {{ read(slot: number, source: string): object, poll(dt?: number): void, sources(): string[], autoGas: { kb1: boolean|null, kb2: boolean|null },
 *   clear(): void, onPause(fn: (source: string) => void): void, rumble(source: string, strong: number, weak: number, ms: number): void, unsupportedPads(): number, dispose(): void }}
 */
export function createInputs({ link = null } = {}) {
  const halves = { kb1: createHalf(), kb2: createHalf() };
  const outs = [neutral(), neutral(), neutral(), neutral()];
  const pads = [null, null, null, null], mem = [0, 1, 2, 3].map(() => ({ item: 0, steer: 0, itemWas: false, pauseWas: false }));
  const sums = { kb1: { n: 0, own: 0, other: 0 }, kb2: { n: 0, own: 0, other: 0 } }, seen = { kb1: -9, kb2: -9 }, names = ['pad0', 'pad1', 'pad2', 'pad3'], list = [], pauseFns = [];
  // null = automatic: on while both halves are being driven. true or false overrides it.
  const autoGas = { kb1: null, kb2: null };
  let t = 0, last = null, dt = 0, lastRead = -9, odd = 0;

  const clock = () => performance.now() / 1000;
  const active = () => t - lastRead < 0.5;                        // someone is driving, so game keys belong to the game
  const both = () => t - seen.kb1 < 0.5 && t - seen.kb2 < 0.5;

  function onDown(e) {
    if (e.ctrlKey || e.altKey || e.metaKey || EDITABLE.test(e.target?.tagName ?? '')) return;
    const b = BINDINGS.get(e.code); if (!b) return;
    if (active()) e.preventDefault();                             // arrows and Space scroll, "/" opens quick find
    press(halves[b[0]], b[1], clock());
  }
  function onUp(e) { const b = BINDINGS.get(e.code); if (b) release(halves[b[0]], b[1], clock()); }
  const drop = () => { releaseAll(halves.kb1); releaseAll(halves.kb2); };
  const onHide = () => { if (document.hidden) drop(); };

  window.addEventListener('keydown', onDown); window.addEventListener('keyup', onUp);
  window.addEventListener('blur', drop); document.addEventListener('visibilitychange', onHide);

  return {
    autoGas,
    /** Call once per rendered frame, before the sim ticks. `step` is the frame time; left out, it is measured. */
    poll(step) {
      t = clock(); dt = Math.min(0.1, step ?? (last === null ? 0 : t - last)); last = t;
      stepHalf(halves.kb1, dt); stepHalf(halves.kb2, dt);
      const g = navigator.getGamepads ? navigator.getGamepads() : [];
      odd = 0;
      for (let i = 0; i < 4; i++) {
        const p = g[i] && g[i].connected ? g[i] : null; pads[i] = p && p.mapping === 'standard' ? p : null; if (p && !pads[i]) odd++;
        if (p) playstation[i] = isPlayStation(p.id);
        const down = pads[i] ? padDown(pads[i], PAD.pause) : false;
        if (down && !mem[i].pauseWas && active()) for (const fn of pauseFns) fn(names[i]);
        mem[i].pauseWas = down;
      }
    },
    /** Reuses one object per slot: copy it if you need to keep it. Adds `away`: true when the phone or gamepad is gone. */
    read(slot, source) {
      const out = outs[slot]; lastRead = t; out.away = false;
      if (source === 'kb1' || source === 'kb2') {
        seen[source] = t;
        const other = source === 'kb1' ? 'kb2' : 'kb1', shared = both();
        readKeys(out, halves[source], shared ? null : halves[other], autoGas[source] ?? (shared && !(link?.raceTime < 0)));
        out.item = tally(sums[source], halves[source], halves[other], !shared);
        return out;
      }
      if (source === 'phone') {
        const p = link ? link.input(slot) : null;
        if (p) return Object.assign(out, p);
      } else {
        const i = names.indexOf(source);
        if (i >= 0 && pads[i]) return readPad(out, pads[i], mem[i], dt);
      }
      // Nobody there: coast. The item counter keeps its value, or the sim would fire an item. `away` lets the game hand the car to the AI.
      out.away = true;
      out.throttle = out.brake = out.steer = out.pitch = 0; out.boost = out.drift = out.look = out.reset = false;
      return out;
    },
    /** Usable local sources right now. Gamepads appear after their first button press. */
    sources() {
      list.length = 0; list.push('kb1', 'kb2');
      for (let i = 0; i < 4; i++) if (pads[i]) list.push(names[i]);
      return list;
    },
    /** Lets go of every key and re-arms auto gas. Call at each race start and on resume. */
    clear() { releaseAll(halves.kb1, true); releaseAll(halves.kb2, true); for (const m of mem) m.steer = 0; },
    onPause(fn) { pauseFns.push(fn); },
    rumble(source, strong, weak, ms) {
      const p = pads[names.indexOf(source)];
      p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => {});
    },
    /** Gamepads the browser cannot map to the standard layout. */
    unsupportedPads: () => odd,
    dispose() {
      window.removeEventListener('keydown', onDown); window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', drop); document.removeEventListener('visibilitychange', onHide);
    },
  };
}
