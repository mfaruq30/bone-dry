// One kind of control for every setting: a painted row with a value and two arrows.
// Works with mouse, Tab and arrow keys, and the menus drive it from any player's keys or gamepad.
import { DEFAULT_SETTINGS } from '../config.js';
import { setTips, tips } from './coach.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const cycle = (list, v, d) => list[Math.max(0, Math.min(list.length - 1, list.indexOf(v) + d))];
const level = (v, d) => Math.max(0, Math.min(1, Math.round((v + d * 0.1) * 10) / 10));
const notches = (v) => `<i class="notches" style="--v:${Math.round(v * 10)}"></i>`;
const LAP_SECONDS = 68;
const DEFAULTS = { ...DEFAULT_SETTINGS, split: 'side' /* two players: 'side' by side or 'stack'ed */, tips: true };

/** Row definitions bound to the shared settings object. tell(event, data) reports a change to the game. */
export function settingRows(s, tell, humans) {
  for (const k in DEFAULTS) s[k] ??= DEFAULTS[k];
  tips.on = s.tips; tips.changed = (on) => { s.tips = on; };      // the T key in a race changes the same setting
  const pick = (key, label, list, show = cap) => ({ label, text: () => show(s[key]), step(d) { s[key] = cycle(list, s[key], d); } });
  const volume = (key, label) => ({ label, text: () => (s[key] ? `${Math.round(s[key] * 100)} percent` : 'off'), html: () => (s[key] ? notches(s[key]) : 'Off'), step(d) { s[key] = level(s[key], d); tell('volume', { music: s.music, sfx: s.sfx }); } });
  const minutes = () => { const t = s.laps * LAP_SECONDS; return `${s.laps}<small>about ${t < 100 ? `${Math.round(t / 10) * 10} s` : `${Math.round(t / 30) / 2} min`}</small>`; };
  return {
    laps: { label: 'Laps', text: () => String(s.laps), html: minutes, step(d) { s.laps = Math.max(1, Math.min(9, s.laps + d)); } },
    rivals: { label: 'Rivals', text: () => (s.aiCount < 0 ? `Full grid` : s.aiCount ? `Up to ${s.aiCount}` : 'None'), html: () => (s.aiCount < 0 ? `Full grid<small>${8 - humans()} cars</small>` : s.aiCount ? String(Math.min(s.aiCount, 8 - humans())) : 'None'),
      step(d) { const now = s.aiCount < 0 ? 8 : s.aiCount, n = Math.max(0, Math.min(8, now + d)); s.aiCount = n === 8 ? -1 : n; } },
    difficulty: pick('difficulty', 'Rival skill', ['easy', 'normal', 'hard']),
    quality: { ...pick('quality', 'Picture', ['low', 'medium', 'high', 'ultra']), step(d) { const q = cycle(['low', 'medium', 'high', 'ultra'], s.quality, d); if (q !== s.quality) { s.quality = q; tell('quality', { q }); } } },
    shake: { label: 'Camera shake', text: () => (s.shake ? `${Math.round(s.shake * 100)} percent` : 'off'), html: () => (s.shake ? notches(s.shake) : 'Off'), step(d) { s.shake = level(s.shake, d); } },
    split: { label: 'Split', text: () => (s.split === 'stack' ? 'Top and bottom' : 'Side by side'), step(d) { const v = d > 0 ? 'stack' : 'side'; if (v !== s.split) { s.split = v; tell('split', { split: v }); } }, only: () => humans() === 2 },
    tips: { label: 'Driving tips', text: () => (s.tips ? 'On' : 'Off'), step(d) { if (s.tips !== d > 0) setTips(d > 0); } },
    music: volume('music', 'Music'), sfx: volume('sfx', 'Effects'),
  };
}

/** Builds the DOM for a list of rows. changed() runs after every step. Each element gets .step(dir) and .refresh(). A row with only() hides while that is false. */
export function mountRows(box, defs, changed) {
  return defs.map((def) => {
    const el = document.createElement('div'); el.className = 'row'; el.tabIndex = 0; el.dataset.nav = ''; el.setAttribute('role', 'spinbutton'); el.setAttribute('aria-label', def.label);
    el.innerHTML = `<span>${def.label}</span><button tabindex="-1" aria-label="${def.label}: less">${ARROW}</button><output></output><button tabindex="-1" aria-label="${def.label}: more">${ARROW}</button>`;
    const out = el.querySelector('output'), [less, more] = el.querySelectorAll('button');
    el.refresh = () => { el.hidden = !!def.only && !def.only(); out.innerHTML = def.html ? def.html() : def.text(); el.setAttribute('aria-valuetext', def.text()); };
    el.step = (d) => { def.step(d); el.refresh(); changed(); };
    less.addEventListener('click', () => el.step(-1)); more.addEventListener('click', () => el.step(1));
    el.refresh(); box.append(el);
    return el;
  });
}
export const ARROW = '<svg viewBox="0 0 10 12" aria-hidden="true"><path d="M8.6 0 9.4 1.6 5 6 9.4 10.4 8.6 12H5.2L.4 6 5.2 0Z" fill="currentColor"/></svg>';
