// Things you feel: rumble (Android), sounds (everywhere), a screen that stays on, fullscreen where it exists.
// unlock() must run inside a tap. Every feature is tested for, nothing is assumed from the browser's name.

/** Storage can be switched off (private tabs, scanner apps with a built-in browser). Then the phone only forgets the name. */
export function recall(key) { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } }
export function keep(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* see above */ } }

export const prefs = Object.assign({ gas: 'auto', steer: 'slide', side: 'right', sound: true, buzz: true }, recall('bonedry.prefs'));
export const savePrefs = () => keep('bonedry.prefs', prefs);

let ctx = null, out = null, noise = null, video = null, lock = null, lastBuzz = 0, asked = -1e9, sideways = false;

async function keepAwake() {
  if (window.isSecureContext && navigator.wakeLock) try { if (!lock || lock.released) lock = await navigator.wakeLock.request('screen'); return; } catch { /* fall through to the video */ }
  if (!video) {
    video = document.createElement('video'); video.src = '/pad/awake.mp4'; video.setAttribute('playsinline', ''); video.disableRemotePlayback = true;   // no loop and not muted: iOS only stays awake that way
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none';
    video.addEventListener('timeupdate', () => { if (video.currentTime > 9) video.currentTime = 0.01; });
    document.body.append(video);
  }
  if (video.paused) await video.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) { keepAwake(); ctx.resume(); } });

/** Sound, a screen that stays on and fullscreen. Costs nothing when all three are running, so every tap may call it: a phone call or a swipe from the edge can end any of them. */
export function unlock() {
  if (!ctx) try {
    ctx = new (window.AudioContext || window.webkitAudioContext)(); out = ctx.createGain(); out.gain.value = 0.5; out.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { ctx = null; }
  if (ctx && ctx.state !== 'running') ctx.resume();
  keepAwake();
  const el = document.documentElement, now = performance.now(), ask = el.requestFullscreen ?? el.webkitRequestFullscreen;           // an iPhone has neither
  if (!ask || document.fullscreenElement || now - asked < 4000 || !matchMedia('(pointer: coarse)').matches) return;
  asked = now; try { ask.call(el, { navigationUI: 'hide' })?.then?.(turn, () => {}); } catch { /* not allowed here */ }
}
/** Android turns the page sideways once it is fullscreen. Everybody else can hold the phone either way. */
export function lockLandscape() { sideways = true; turn(); }
function turn() { try { if (sideways && document.fullscreenElement) screen.orientation.lock('landscape').catch(() => {}); } catch { /* not offered */ } }

export function buzz(pattern) {
  const now = performance.now();
  if (!prefs.buzz || !navigator.vibrate || now - lastBuzz < 100) return;      // each call replaces the last, so keep them apart
  lastBuzz = now; try { navigator.vibrate(pattern); } catch { /* ignored */ }
}

function tone(f0, f1, t, vol, type = 'square', at = 0) {
  const o = ctx.createOscillator(), g = ctx.createGain(), s = ctx.currentTime + at; o.type = type;
  o.frequency.setValueAtTime(f0, s); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), s + t); g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(vol, s + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, s + t);
  o.connect(g).connect(out); o.start(s); o.stop(s + t + 0.02);
}
function hiss(f0, f1, t, vol, q = 1, at = 0, type = 'bandpass') {
  const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain(), s = ctx.currentTime + at; n.buffer = noise; n.loop = true; b.type = type; b.Q.value = q;
  b.frequency.setValueAtTime(f0, s); b.frequency.exponentialRampToValueAtTime(f1, s + t); g.gain.setValueAtTime(vol, s); g.gain.exponentialRampToValueAtTime(0.0008, s + t);
  n.connect(b).connect(g).connect(out); n.start(s, Math.random() * 0.5); n.stop(s + t + 0.02);
}
const clang = (v = 0.3, at = 0) => { for (const f of [523, 797, 1291, 1873]) tone(f, f * 0.985, 0.32, v * 220 / f, 'triangle', at); hiss(3200, 900, 0.05, v, 1, at); };
const SOUNDS = {
  tap: () => { hiss(2600, 900, 0.035, 0.25); tone(210, 90, 0.05, 0.2, 'triangle'); },
  ok: () => clang(0.32), join: () => { clang(0.4); clang(0.3, 0.13); },
  hit: () => { tone(130, 34, 0.24, 0.8, 'sine'); hiss(900, 180, 0.16, 0.6, 0.6); }, land: () => tone(90, 36, 0.16, 0.5, 'sine'),
  boost: () => hiss(300, 2600, 0.34, 0.5, 0.9), tier: () => { tone(500, 1000, 0.09, 0.14, 'sawtooth'); }, glug: () => tone(150 + Math.random() * 60, 360, 0.09, 0.4, 'sine'),
  full: () => { tone(880, 880, 0.12, 0.2); tone(1320, 1320, 0.25, 0.2, 'square', 0.12); }, low: () => { tone(620, 600, 0.11, 0.2); tone(620, 600, 0.11, 0.2, 'square', 0.18); },
  empty: () => { for (const i of [0, 1, 2]) tone(150 - i * 25, 60, 0.13, 0.4, 'sawtooth', i * 0.17); }, item: () => { hiss(1500, 4000, 0.08, 0.3); tone(440, 880, 0.12, 0.2, 'triangle', 0.04); },
  count: () => tone(330, 330, 0.16, 0.3), go: () => { tone(660, 660, 0.5, 0.3); tone(990, 990, 0.5, 0.16); }, lap: () => { tone(740, 740, 0.1, 0.2); tone(988, 988, 0.22, 0.2, 'square', 0.1); },
  finish: () => [392, 523, 659, 784].forEach((f, i) => tone(f, f, i === 3 ? 0.6 : 0.14, 0.25, 'square', i * 0.13)), slick: () => hiss(1400, 300, 0.4, 0.4, 4),
};
export function sound(name) { if (prefs.sound && ctx?.state === 'running') SOUNDS[name]?.(); }
