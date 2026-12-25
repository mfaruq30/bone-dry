// Bakes the sound kit off the main thread so the title screen never stutters. Two messages: the menu's sounds, then everything.
import { bakeKit } from './kit.js';
bakeKit(null, (early) => postMessage({ kit: early })).then((kit) => {
  const move = []; for (const k in kit) for (const b of Array.isArray(kit[k]) ? kit[k] : [kit[k]]) move.push(b.buffer);
  postMessage({ kit, whole: true }, move);
});
