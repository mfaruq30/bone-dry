// The menu shell: which screen is up, and one set of actions fed by keys, gamepads, phones and the mouse.
import { BINDINGS, PAD, isPlayStation, padDown, playstation, shapeAxis } from '../input/mapping.js';
import { SHAPE_SVG, C, loadFonts, mountPlate, warmUp } from './paint.js';
import { createHowto } from './howto.js';
import { controlsHint, createLobby } from './lobby.js';
import { createLogo } from './logo.js';
import { createResults } from './results.js';
import { mountRows, settingRows } from './rows.js';

const KEY_ACTION = { left: 'left', right: 'right', gas: 'up', brake: 'down', boost: 'ok', look: 'back' };
const PAD_ACTION = [[PAD.left, 'left'], [PAD.right, 'right'], [PAD.up, 'up'], [PAD.down, 'down'], [PAD.boost, 'ok'], [PAD.driftAlt, 'back'], [PAD.pause, 'start']];
const REPEAT_FIRST = 0.38, REPEAT = 0.13;
const CALM = 1.2;                                             // s: thumbs still hammering boost at the flag must not skip the results
const arrowPoly = (w, h) => [[0, 0], [w - h * 0.5, 0], [w, h / 2], [w - h * 0.5, h], [0, h]];

/**
 * @param {HTMLElement} root covers the window; only the signs catch the pointer
 * @param {{ link?: object, settings: object, roster: object[], gamepads?: () => (Gamepad|null)[] }} deps
 *   roster is shared and changed in place. gamepads defaults to navigator.getGamepads().
 * @returns {{ show(screen: string, data?: object): void, hide(): void, on(event: string, fn: Function): void, update(dt: number): void, screen: string|null }}
 *
 * show('results', race) or show('results', { race }). Events beyond the contract: 'lobby' and 'title' (the player walked there; the menus follow
 * by themselves if nobody calls show), 'volume' { music, sfx }, 'split' { split: 'side'|'stack' }, 'sound' { kind: 'move'|'ok'|'back'|'join' }.
 */
export function createMenus(root, { link = null, settings, roster, gamepads = () => navigator.getGamepads?.() ?? [] }) {
  const handlers = {}, emit = (name, data = {}) => { for (const fn of handlers[name] ?? []) fn(data); }, sound = (kind) => emit('sound', { kind });
  warmUp(); root.classList.add('ui'); root.hidden = true;
  root.innerHTML = '<div class="shade"></div>' + ['title', 'lobby', 'pause', 'results', 'how'].map((s) => `<div class="screen ${s}" data-screen="${s}" hidden></div>`).join('');
  const el = Object.fromEntries([...root.querySelectorAll('.screen')].map((s) => [s.dataset.screen, s]));
  const rows = settingRows(settings, emit, () => roster.length), mem = [0, 1, 2, 3].map(() => ({ bits: 0, held: -1, t: 0 }));
  let screen = null, pendingJoin = null, leaving = 0, age = 0, under = null, back = null;      // under: the screen the How to play sheet covers, back: what had the focus there

  function fit() {                                             // one layout pixel, as a share of a 1920x1080 window
    const px = Math.max(0.55, Math.min(innerWidth / 1920, innerHeight / 1080)); document.documentElement.style.setProperty('--px', px); document.documentElement.style.fontSize = `${px * 10}px`;
  }
  fit(); addEventListener('resize', fit); loadFonts();

  // ---------- title ----------
  const logo = createLogo();
  el.title.innerHTML = '<div class="mark"></div><p class="pitch">A wasteland race for one to four players.<br>Boost is fast, and it drinks your tank.</p><div class="post"></div><button class="begin" data-act="begin" data-nav><b>Start</b></button><button class="learn" data-act="how" data-nav><b>How to play</b><kbd>H</kbd></button><p class="hint"><kbd>SPACE</kbd> <kbd>ENTER</kbd> or gamepad <kbd>A</kbd></p>';
  el.title.querySelector('.mark').append(logo.el);
  mountPlate(el.title.querySelector('.begin'), { paint: C.fuel, seed: 7, wear: 0.55, chips: 0.4, poly: arrowPoly, bolts: (w, h) => [[22, 22], [22, h - 22]], art(g, W, H, k) { g.strokeStyle = 'rgba(20,16,12,.9)'; g.lineWidth = 4 * k; const p = arrowPoly(W, H), i = 12 * k; g.beginPath(); p.forEach(([x, y], n) => g.lineTo(x + (n === 0 || n === 4 ? i : n === 2 ? -i * 1.35 : -i * 0.45), y + (n < 2 ? i : n > 2 ? -i : 0))); g.closePath(); g.stroke(); } });
  mountPlate(el.title.querySelector('.learn'), { paint: C.teal, seed: 17, wear: 0.5, chips: 0.35, cut: [6, 16, 6, 16], bolts: (w, h) => [[16, h / 2], [w - 16, h / 2]], drips: false });
  mountPlate(el.title.querySelector('.post'), { paint: null, seed: 8, cut: [0, 0, 0, 0], bolts: false });

  // ---------- pause ----------
  el.pause.innerHTML = '<div class="post"></div><nav><h2>Engine idling</h2><button data-act="resume" data-nav><b>Resume</b></button><button data-act="restart" data-nav><b>Restart</b></button><button data-act="quit" data-nav><b>Garage</b></button><button data-act="how" data-nav><b>How to play</b><kbd>H</kbd></button></nav><section class="tune" aria-label="Settings"><div class="rows"></div></section><section class="cards" aria-label="Controls"></section>';
  mountPlate(el.pause.querySelector('.post'), { paint: null, seed: 9, cut: [0, 0, 0, 0], bolts: false });
  [...el.pause.querySelectorAll('nav button')].forEach((b, i) => mountPlate(b, { paint: [C.fuel, C.bone, C.teal, '#3A322A'][i], seed: 70 + i, wear: 0.5, chips: 0.35, poly: i === 3 ? undefined : i === 2 ? (w, h) => arrowPoly(w, h).map(([x, y]) => [w - x, y]).reverse() : arrowPoly, bolts: (w, h) => (i === 3 ? [[18, h / 2], [w - 18, h / 2]] : [[i === 2 ? w - 20 : 20, h / 2]]) }));
  mountPlate(el.pause.querySelector('.tune'), { paint: C.teal, seed: 77, wear: 0.45, chips: 0.25, cut: [6, 22, 6, 6] });
  const tune = mountRows(el.pause.querySelector('.rows'), [rows.split, rows.tips, rows.quality, rows.shake, rows.music, rows.sfx], () => sound('move'));

  const lobby = createLobby(el.lobby, { link, settings, roster, emit, sound, rows, openHow, visible: () => screen === 'lobby' });
  const results = createResults(el.results), howto = createHowto(el.how, closeHow);

  // ---------- moving between screens ----------

  function show(name, data = {}) {
    screen = name; root.hidden = false; root.dataset.screen = name; leaving = 0; age = 0; under = back = null;
    for (const k in el) el[k].hidden = k !== name;
    if (name === 'title') { logo.set(0.02); el.title.querySelector('.begin').focus({ preventScroll: true }); }
    if (name === 'lobby') { document.activeElement?.blur?.(); lobby.open(); if (pendingJoin && !roster.length) lobby.join(pendingJoin); pendingJoin = null; }
    if (name === 'pause') { for (const t of tune) t.refresh(); drawCards(); focusFirst(el.pause); }
    if (name === 'results') { results.open(data.race ?? data); results.again.focus({ preventScroll: true }); }
  }
  function drawCards() {
    el.pause.querySelector('.cards').innerHTML = roster.map((p) => `<article style="--pc:${p.color}"><h3><svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SHAPE_SVG[p.shape]}"/></svg>${p.name.replace(/[<&]/g, '')}</h3>${controlsHint(p.source, roster.some((q) => q.source === 'kb1') && roster.some((q) => q.source === 'kb2'))}</article>`).join('');
  }
  // The How to play sheet lies over the menu it was opened from, and gives it back as it was.
  function openHow() {
    if (screen === 'how' || leaving) return; under = screen; back = document.activeElement; screen = 'how'; root.dataset.screen = 'how';
    for (const k in el) el[k].hidden = k !== 'how'; sound('ok'); howto.focus();
  }
  function closeHow() {
    const to = under; screen = to; root.dataset.screen = to; under = null; for (const k in el) el[k].hidden = k !== to;
    sound('back'); if (back && back !== document.body) back.focus({ preventScroll: true }); else document.activeElement?.blur?.(); back = null;
  }
  const focusFirst = (box) => box.querySelector('[data-nav]')?.focus({ preventScroll: true });
  function go(name) { emit(name); if (screen !== name) show(name); }           // the game may already have called show()

  function doAct(act) {
    if (act === 'begin') { if (leaving) return; sound('ok'); logo.set(1); leaving = 0.55; return; }
    if (act === 'how') return openHow();
    if (screen === 'results' && age < CALM) return;
    if (act === 'resume') sound('back'); else sound('ok');
    emit(act);
  }
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && !el.lobby.contains(b)) { if (b.dataset.act === 'begin') pendingJoin ??= 'kb1'; doAct(b.dataset.act); } });
  root.addEventListener('pointerup', () => { const a = document.activeElement; if (a && root.contains(a) && screen === 'lobby') a.blur(); });    // or Space would press the clicked button again
  root.addEventListener('pointerover', (e) => { const b = e.target.closest('.title button, .pause nav button, .results .act'); if (b && b !== document.activeElement) b.focus({ preventScroll: true }); });

  /** Every device ends up here. */
  function act(action, source) {
    if (screen === 'how') { if (action === 'ok' || action === 'back' || action === 'start') closeHow(); return true; }
    if (screen === 'lobby') return lobby.act(action, source);
    const list = [...el[screen].querySelectorAll('[data-nav]')].filter((n) => n.offsetParent), i = list.indexOf(document.activeElement), cur = list[i];
    if (screen === 'title' && (action === 'start' || (action === 'ok' && cur?.dataset.act !== 'how'))) { pendingJoin = source; doAct('begin'); return true; }
    if (screen === 'pause' && (action === 'start' || action === 'back')) { doAct('resume'); return true; }
    if (action === 'ok' || action === 'start') { if (cur?.click && !cur.step) cur.click(); else if (!cur) focusFirst(el[screen]); return true; }
    const side = action === 'left' ? -1 : action === 'right' ? 1 : 0, d = side || (action === 'up' ? -1 : action === 'down' ? 1 : 0);
    if (!d) return false;
    if (side && cur?.step) cur.step(side); else if (!side || screen === 'results' || screen === 'title') { list[Math.max(0, Math.min(list.length - 1, i + d))].focus({ preventScroll: true }); sound('move'); }
    return true;
  }

  function onKey(e) {
    if (root.hidden || e.ctrlKey || e.altKey || e.metaKey) return;
    if (screen === 'lobby') lobby.keyLight(e.code, true);
    if (e.code === 'Escape') {
      if (screen === 'title' || e.repeat) return;
      e.preventDefault(); e.stopImmediatePropagation();                         // the game loop also listens for Escape
      if (screen === 'how') closeHow(); else if (screen === 'pause') doAct('resume'); else if (screen === 'results') doAct('quit'); else if (!lobby.escape()) { sound('back'); go('title'); }
      return;
    }
    if (e.code === 'KeyH' && !e.repeat) { e.preventDefault(); if (screen === 'how') closeHow(); else openHow(); return; }
    // Tab and the native keys of a focused lobby button keep working for keyboard-only players.
    const focused = document.activeElement; if (screen === 'lobby' && focused?.matches?.('.lobby button') && (e.code === 'Enter' || e.code === 'Space')) return;
    const b = BINDINGS.get(e.code), action = b ? KEY_ACTION[b[1]] : null; if (!action) return;
    e.preventDefault(); if (e.repeat && (action === 'ok' || action === 'back')) return;
    act(action, b[0]);
  }
  addEventListener('keydown', onKey, true); addEventListener('keyup', (e) => { if (screen === 'lobby') lobby.keyLight(e.code, false); }, true);

  function pollPads(dt) {
    const pads = gamepads();
    for (let i = 0; i < 4; i++) {
      const p = pads[i], m = mem[i], ok = p && p.connected !== false && p.mapping === 'standard';
      if (ok) playstation[i] = isPlayStation(p.id);
      if (!ok) { if (m.bits !== 0 || m.seen) { m.bits = 0; m.seen = false; if (screen === 'lobby') lobby.dropPad(`pad${i}`); } continue; }
      m.seen = true; let bits = 0; const x = shapeAxis(p.axes[0]), y = shapeAxis(p.axes[1]);
      PAD_ACTION.forEach(([btn], k) => { if (padDown(p, btn)) bits |= 1 << k; });
      if (x < -0.4) bits |= 1; if (x > 0.4) bits |= 2; if (y < -0.4) bits |= 4; if (y > 0.4) bits |= 8;
      const news = bits & ~m.bits; m.bits = bits;
      PAD_ACTION.forEach(([, action], k) => { if (news & (1 << k)) { act(action, `pad${i}`); m.held = k < 4 ? k : -1; m.t = REPEAT_FIRST; } });
      if (m.held >= 0) { if (!(bits & (1 << m.held))) m.held = -1; else if ((m.t -= dt) <= 0) { m.t = REPEAT; act(PAD_ACTION[m.held][1], `pad${i}`); } }
    }
  }
  link?.on('again', (d) => { if (screen !== 'results') return; results.votes(d.votes, d.of); if (d.of && d.votes >= d.of && roster.every((p) => p.source === 'phone')) emit('again'); });

  return {
    show, get screen() { return screen; },
    hide() { screen = null; root.hidden = true; document.activeElement?.blur?.(); },
    on(name, fn) { (handlers[name] ??= []).push(fn); },
    update(step) {
      const dt = Math.max(0, Math.min(0.1, step));
      if (root.hidden) { for (const m of mem) m.bits = -1; return; }            // buttons held when a menu opens do not count as presses
      age += dt; pollPads(dt);
      if (screen === 'title') { logo.update(dt); if (leaving > 0 && (leaving -= dt) <= 0) go('lobby'); }
      if (screen === 'lobby') lobby.update(dt);
    },
  };
}
