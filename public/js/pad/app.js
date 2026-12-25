// The phone app: join, name, garage, race, results, and what to say when something is wrong.
import { PLAYER_COLORS, PLAYER_SHAPES } from '../config.js';
import { CARS } from '../sim/cars.js';
import { CLOSE, cleanName } from '../net/protocol.js';
import { plate, cutRect, inkCanvas, MAT } from './metal.js';
import { h, skin, view, dress, fit, put, wrap, looks, ratio, wornMask, safeArea, INK, BONE, ORANGE, AMBER, STENCIL, PLATE } from './ui.js';
import { drawCar, drawShape } from './art.js';
import { createSocket } from './socket.js';
import { createGarage, randomName } from './garage.js';
import { createRace, ordinal, clock } from './race.js';
import { unlock, lockLandscape, buzz, sound, prefs, savePrefs, recall, keep } from './feel.js';

const readCode = () => (location.hash.slice(1) || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const ASK_AGAIN = 4000, GIVE_UP = 12_000;                          // ms: how often to ask for a free seat, when to suggest scanning again

const ENDINGS = {
  [CLOSE.CODE]: ['WRONG CODE', 'The laptop shows another one. Scan it there, or type it here.', 'TYPE THE CODE'],
  [CLOSE.LOCKED]: ['HOLD ON', 'Too many wrong codes. Wait a minute, then type the one on the laptop screen.', 'TYPE THE CODE'],
  [CLOSE.FULL]: ['GRID IS FULL', 'Four players are in. Keep this page open: the next free seat is yours.', 'TRY NOW'],
  [CLOSE.KICKED]: ['TOWED AWAY', 'The laptop took you off the grid.', 'JOIN AGAIN'],
  [CLOSE.REPLACED]: ['MOVED OUT', 'This seat is now used by another tab or phone.', 'TAKE IT BACK'],
  1000: ['PARKED', 'You left the game. The seat is free.', 'JOIN AGAIN'],
};

/** Builds the pad inside `root`. `net` and `safe` are for the dev page: a fake connection and a pretend notch. */
export function startPad(root, { net = createSocket, safe = null } = {}) {
  const saved = recall('bonedry.me'), code = readCode();
  const app = {
    me: { slot: -1, name: saved.name || randomName(), carId: CARS[saved.carId] ? saved.carId : 'kingsnake', ready: false, again: false }, code,
    lobby: null, phase: 'lobby', racing: false, data: null, screen: 'join', toolsOpen: false, W: 0, H: 0, safe: { l: 0, r: 0, t: 0, b: 0 }, link: { on: false, rtt: null, host: true, lostAt: 0 }, show, tools, vote,
    get givenUp() { return !this.link.on && performance.now() - this.link.lostAt > GIVE_UP; },
    get color() { return PLAYER_COLORS[Math.max(0, this.me.slot)]; }, get shape() { return PLAYER_SHAPES[Math.max(0, this.me.slot)]; },
    remember() { keep('bonedry.me', { name: this.me.name, carId: this.me.carId, named: this.named, token: this.token, code: this.code, seat: this.seat, parked: this.parked }); },
    named: !!saved.named, picked: !!CARS[saved.carId], token: saved.token, seat: saved.code === code ? saved.seat : undefined, parked: !!saved.parked, votes: null,
  };
  root.style.setProperty('--worn', `url(${wornMask()})`);
  const wall = h('canvas.wall'), strap = skin(h('div.strap.link', null, h('span')), looks.strap); let wallKey = '';

  // ---- join ----
  const codeBox = h('input.code', { maxLength: 6, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, ariaLabel: 'Join code', placeholder: 'CODE', on: { input: () => { codeBox.value = codeBox.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); app.code = codeBox.value; codeHint(); if (app.code.length === 6) { codeBox.blur(); join(true); } } } });
  const codeWell = skin(h('label.codewell', null, codeBox), looks.well('#efe4c8')), hint = h('p.hint');
  const joinBtn = skin(h('button.join', { ariaLabel: 'Join the race', on: { click: () => join(true) } }), (w, hh) => ({ color: ORANGE, poly: cutRect(0, 0, w, hh, 18), bevel: 8, depth: 8, wear: 0.66, seed: 6, inkWear: 0.45, rub: [w * 0.62, hh * 0.74, hh * 0.42, 0.9], bolts: [[17, 17, 5], [w - 17, 17, 5], [17, hh - 17, 5], [w - 17, hh - 17, 5]], ink: (g) => put(g, 'JOIN', STENCIL, fit(g, 'JOIN', STENCIL, w - 80, hh * 0.56), w / 2, hh / 2) }));
  const joinEl = h('section.joinpage', { ariaLabel: 'Join' }, h('div.logo', { role: 'img', ariaLabel: 'BONE DRY' }), codeWell, joinBtn, hint);
  codeBox.addEventListener('focus', () => joinEl.classList.add('typing')); codeBox.addEventListener('blur', () => setTimeout(() => joinEl.classList.remove('typing'), 300));      // later, or JOIN would move away under the finger that taps it
  function codeHint() { const ok = app.code.length === 6; joinBtn.classList.toggle('off', !ok); hint.textContent = ok ? `Game ${app.code}. Tap to climb in.` : 'Type the six characters from the laptop screen.'; }
  function join(tapped) { if (app.code.length !== 6) { codeBox.focus(); return; } if (tapped) { unlock(); sound('join'); buzz([30, 50, 60]); } joinBtn.classList.add('off'); hint.textContent = 'Calling the laptop...'; app.parked = false; if (app.named) lockLandscape(); history.replaceState(history.state, '', `#${app.code}`); if (tapped) guardBack(); app.socket.open(); }
  // Android: a thumb that steers in from the edge is a "back" gesture. The first one lands on this extra entry instead of leaving the race.
  function guardBack() { if (document.documentElement.requestFullscreen && history.state !== 'in') history.pushState('in', ''); }
  addEventListener('popstate', () => { if (app.me.slot >= 0) guardBack(); });
  addEventListener('hashchange', () => { const c = readCode(); if (c.length === 6 && c !== app.code) location.reload(); });

  // ---- name ----
  const nameBox = h('input.nameinput', { maxLength: 12, autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, enterKeyHint: 'done', ariaLabel: 'Your name', on: { keydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); nameDone(); } } } });
  const nameEl = h('section.namepage', { ariaLabel: 'Your name' }, h('div.youare.paint', null, h('span', null, 'YOU ARE'), h('b'), h('i')), skin(h('label.nameplate', null, nameBox), (w, hh) => ({ mat: MAT.enamel, color: '#efe4c8', poly: cutRect(0, 0, w, hh, 14), bevel: 6, depth: 5, wear: 0.6, dent: 0.2, seed: 8, bolts: [[15, hh / 2, 5], [w - 15, hh / 2, 5]] })),
    h('div.pair', null, skin(h('button.other', { on: { click: () => { nameBox.value = randomName(nameBox.value); sound('tap'); buzz(12); } } }), looks.button('ANOTHER', { color: '#6f6558', ink: BONE, rub: 0, s: 12 })), skin(h('button.done', { on: { click: nameDone } }), looks.button("THAT'S ME", { s: 14 }))));
  function nameDone() { app.me.name = cleanName(nameBox.value) || app.me.name; app.named = true; app.remember(); app.socket.send({ t: 'name', name: app.me.name }); nameBox.blur(); sound('ok'); buzz(25); lockLandscape(); show('garage'); }

  // ---- results ----
  const place = h('div.finish', null, h('div.paint', null, h('b'), h('span')), h('p')), card = h('div.sheet'), again = h('button.again', { on: { click: vote } }), swap = skin(h('button.swap', { on: { click: () => { sound('tap'); buzz(15); show('garage'); } } }), looks.button('NEW CAR', { color: '#6f6558', ink: BONE, rub: 0, s: 31 }));
  const resultsEl = h('section.results', { ariaLabel: 'Results' }, place, card, h('footer', null, swap, again));
  function vote() { app.me.again = !app.me.again; app.socket.send({ t: 'again', on: app.me.again }); sound(app.me.again ? 'ok' : 'tap'); buzz(25); ballot(); }
  function ballot() {
    const mine = app.me.again, label = mine ? `YOU ARE IN${app.votes ? `  ${app.votes[0]}/${app.votes[1]}` : ''}` : 'AGAIN';
    for (const b of [again, garage.again]) { b.dataset.key = label; b.setAttribute('aria-label', mine ? 'You voted for another race' : 'Vote for another race'); skin(b, looks.button(label, { color: mine ? '#4f8a3c' : ORANGE, s: 3 })); }
    dress(root);
  }
  function results() {
    const d = app.data ?? {}, row = d.rows?.find((r) => r.slot === app.me.slot) ?? {}, won = row.pos === 1;
    place.querySelector('b').textContent = row.pos ?? '-'; place.querySelector('span').textContent = row.pos ? ordinal(row.pos) : '';
    const by = d.winner, gap = row.time && by?.time ? row.time - by.time : 0; place.lastChild.textContent = won || !by ? '' : `Won by ${by.name}${gap > 0 ? `, ${gap < 60 ? gap.toFixed(1) + ' s' : clock(gap)} ahead of you` : ''}`; card.dataset.key = JSON.stringify([row, d.winner]);
    skin(card, (w, hh) => ({ mat: MAT.enamel, color: '#efe4c8', poly: cutRect(0, 0, w, hh, 14), bevel: 6, depth: 5, wear: 0.6, dent: 0.15, grime: 0.3, seed: 27, inkWear: 0.08, bolts: [[13, 13, 4.2], [w - 13, 13, 4.2], [13, hh - 13, 4.2], [w - 13, hh - 13, 4.2]], ink: (g) => {
      const head = Math.min(36, hh * 0.16), x = 26, tw = w - 52; g.fillStyle = INK; const title = won ? 'WINNER' : row.time ? 'FINISHED' : 'STRANDED'; put(g, title, STENCIL, head, x, 14 + head * 0.5, won ? '#b23a12' : INK, 'left'); put(g, row.time ? clock(row.time) : 'NO TIME', STENCIL, head, w - x, 14 + head * 0.5, INK, 'right'); g.fillRect(x, 20 + head, tw, 3);
      const cells = [['BOOST', row.boost != null ? `${Math.round(row.boost)} S` : '-'], ['AT THE PUMP', row.pump != null ? `${Math.round(row.pump)} S` : '-'], ['STOPS', row.stops ?? '-'], ['BEST LAP', row.best ? clock(row.best) : '-'], ['TOP KM/H', row.top ?? '-'], ['BURNED', row.burned != null ? `${row.burned} L` : '-']], y0 = 28 + head, sm = Math.min(13.5, hh * 0.055), said = String(row.why ?? '').toUpperCase(); g.font = `${sm * 1.12}px ${PLATE}`; const lines = said ? wrap(g, said, tw) : [], foot = lines.length * sm * 1.42 + (lines.length ? 16 : 6), ch = (hh - y0 - foot - 8) / 2, cw = tw / 3;
      cells.forEach(([label, v], i) => { const cx = x + (i % 3 + 0.5) * cw, cy = y0 + (Math.floor(i / 3) + 0.5) * ch, size = Math.min(ch * 0.5, 40, fit(g, String(v), STENCIL, cw - 14, 99)); put(g, String(v), STENCIL, size, cx, cy - sm * 0.6); put(g, label, PLATE, sm, cx, cy + size * 0.36 + sm * 0.35, '#6b4a2c'); if (i % 3) { g.fillStyle = 'rgba(23,17,12,.25)'; g.fillRect(x + (i % 3) * cw - 1, cy - ch * 0.36, 2, ch * 0.72); } });
      if (lines.length) { g.fillStyle = INK; g.fillRect(x, hh - foot - 2, tw, 2); lines.forEach((t, i) => put(g, t, PLATE, sm * 1.12, x, hh - foot + 10 + i * sm * 1.42 + sm * 0.2, INK, 'left')); } } }));
    place.style.setProperty('--room', `${place.clientHeight}px`); ballot();
  }

  // ---- end of the line, options ----
  const shutBtn = h('button.retry'), shutEl = h('section.shut', { ariaLabel: 'Message' }, h('div.shuttitle.paint'), h('p.shuttext'), shutBtn);
  let queue = 0;
  function shut(code) {
    clearTimeout(queue); if (code === CLOSE.FULL) { queue = setTimeout(() => app.socket.open(), ASK_AGAIN); if (app.screen === 'shut') return; }
    const [title, text, action] = ENDINGS[code] ?? ['NO SIGNAL', 'The laptop did not answer.', 'TRY AGAIN']; shutEl.children[0].textContent = title; shutEl.children[1].textContent = text; shutBtn.dataset.key = action; skin(shutBtn, looks.button(action, { s: 9 }));
    shutBtn.onclick = () => { unlock(); if (code === CLOSE.CODE || code === CLOSE.LOCKED) { app.code = ''; codeBox.value = ''; app.token = app.seat = undefined; show('join'); codeHint(); codeBox.focus(); } else { app.parked = false; app.socket.open(); show('join'); hint.textContent = 'Calling the laptop...'; } }; show('shut');
  }
  let bolt = 90; const option = (label, get, flip) => { const seed = bolt += 3; const b = skin(h('button.opt', { on: { click: () => { flip(); savePrefs(); sound('tap'); buzz(15); paintTools(); } } }, h('span', null, label), h('b')), (w, hh) => ({ color: '#3b332b', poly: cutRect(0, 0, w, hh, 8), bevel: 4, depth: 4, wear: 0.5, grime: 0.2, seed })); b.paint = () => { b.lastChild.textContent = get(); }; return b; };
  const options = [option('GAS', () => (prefs.gas === 'auto' ? 'AUTOMATIC' : 'PEDAL'), () => { prefs.gas = prefs.gas === 'auto' ? 'manual' : 'auto'; }), option('STEER', () => (prefs.steer === 'slide' ? 'SLIDE THUMB' : 'ARROWS'), () => { prefs.steer = prefs.steer === 'slide' ? 'arrows' : 'slide'; }), option('BUTTONS', () => (prefs.side === 'right' ? 'ON THE RIGHT' : 'ON THE LEFT'), () => { prefs.side = prefs.side === 'right' ? 'left' : 'right'; }), option('SOUND', () => (prefs.sound ? 'ON' : 'OFF'), () => { prefs.sound = !prefs.sound; }), ...(navigator.vibrate ? [option('RUMBLE', () => (prefs.buzz ? 'ON' : 'OFF'), () => { prefs.buzz = !prefs.buzz; })] : [])];
  const pauseBtn = skin(h('button.pausegame', { on: { click: () => { app.socket.send({ t: 'pause', on: !app.paused }); sound('tap'); buzz(20); } } }), { stop: looks.button('PAUSE FOR ALL', { color: AMBER, s: 21, rub: 0 }), go: looks.button('CARRY ON', { color: '#4f8a3c', s: 21, rub: 0 }) }), leaveBtn = skin(h('button.leavegame', { on: { click: () => { tools(false); app.parked = true; app.remember(); app.socket.send({ t: 'leave' }); } } }), looks.button('LEAVE', { color: '#7d2416', ink: BONE, s: 22, rub: 0 })), closeBtn = skin(h('button.closetools', { on: { click: () => { sound('ok'); tools(false); } } }), looks.button('BACK TO IT', { s: 23 })), latency = h('p.latency');
  const toolsEl = h('section.tools', { ariaLabel: 'Options', hidden: true }, h('div.toolbox', null, h('div.opts', null, options, latency), h('div.pair', null, leaveBtn, pauseBtn), closeBtn));
  function paintTools() { for (const o of options) o.paint(); pauseBtn.hidden = app.screen !== 'race'; view(pauseBtn, app.paused ? 'go' : 'stop'); pauseBtn.setAttribute('aria-label', app.paused ? 'Carry on' : 'Pause for all'); latency.textContent = app.link.rtt != null ? `Laptop answers in ${Math.round(app.link.rtt)} ms` : ''; latency.classList.toggle('row', options.length % 2 === 0); dress(toolsEl); }
  function tools(open) { app.toolsOpen = open; toolsEl.hidden = !open; race.pauseTouch(open || app.screen !== 'race'); if (open) { sound('tap'); paintTools(); } else layout(); }

  // ---- wiring ----
  app.socket = net(() => ({ v: 1, code: app.code, name: app.me.name, carId: app.picked ? app.me.carId : undefined, token: app.token, slot: app.seat }), { message: hear, state });
  const garage = createGarage(app), race = createRace(app), pages = { join: joinEl, name: nameEl, garage: garage.el, race: race.el, results: resultsEl, shut: shutEl };
  root.replaceChildren(wall, ...Object.values(pages), strap, toolsEl); codeHint();

  function state(s, code) {
    app.link.on = s === 'open';
    if (s === 'open') app.link.lostAt = 0; else app.link.lostAt ||= performance.now();
    if (s === 'closed') { app.me.slot = -1; return shut(code); }
    if (s === 'lost' && app.me.slot < 0) hint.textContent = 'No answer yet. Is the phone on the same Wi-Fi as the laptop?';
    signal();
  }
  /** One line about the connection. The garage shows it in place of the READY button, the race over the tank, the other pages on a strap at the bottom. */
  function trouble() {
    if (app.me.slot < 0) return '';
    if (!app.link.on) return app.givenUp ? 'NO ANSWER. SCAN THE CODE AGAIN' : 'LOST THE LAPTOP. TRYING AGAIN';
    if (!app.link.host) return 'WAITING FOR THE GAME WINDOW';
    return app.phase === 'race' && !app.racing ? 'RACE IS ON. YOU ARE IN THE NEXT ONE' : '';
  }
  let told = null;
  function signal() {
    const words = trouble(), key = `${words}:${app.screen}`; if (key === told) return; told = key;
    garage.notice(words); const on = !!words && !['garage', 'race'].includes(app.screen);
    strap.classList.toggle('on', on); if (on) { strap.lastChild.textContent = words; strap.style.setProperty('--n', words.length); } dress(root);
  }
  setInterval(signal, 1000);
  function route() {
    if (app.phase === 'race' && app.racing) { if (app.screen !== 'race') { race.begin(); show('race'); } }
    else if (app.phase === 'results' && app.racing) show('results');
    else if (!app.named) show('name');
    else if (app.screen !== 'name') show('garage');
    signal();
  }
  function hear(m) {
    if (m.t === 'hud') { race.hud(m); return; }
    if (m.t === 'fx') { race.fx(m); if (m.k === 'pause' && app.toolsOpen) paintTools(); return; }
    if (m.t === 'k') { if (m.e != null) { const r = (Math.round(performance.now()) - m.e) & 0xffff; app.link.rtt = app.link.rtt == null ? r : app.link.rtt + (Math.min(r, 2000) - app.link.rtt) * 0.25; if (app.toolsOpen) paintTools(); } return; }
    if (m.t === 'you') {
      if (app.me.slot < 0) { clearTimeout(queue); if (app.screen === 'shut') { sound('join'); buzz([30, 50, 60]); } }
      Object.assign(app.me, { slot: m.slot, name: m.name, carId: m.carId, ready: m.ready, again: m.again }); Object.assign(app, { token: m.token, seat: m.slot, picked: true, lobby: m.lobby, phase: m.phase, data: m.data, racing: m.racing });
      app.link.host = m.host; app.link.on = true; app.remember(); paintWall(); route(); race.pause(m.paused); if (app.screen === 'garage') garage.refresh();
    } else if (m.t === 'slot') { app.me.slot = app.seat = m.slot; app.remember(); paintWall(); layout(); if (app.screen === 'garage') garage.refresh(); if (app.screen === 'name') show('name'); }
    else if (m.t === 'lobby') { app.lobby = m.data; if (app.screen === 'garage') garage.refresh(); }
    else if (m.t === 'phase') phase(m);
    else if (m.t === 'votes') { app.votes = [m.votes, m.of]; if (app.phase === 'results') ballot(); }
    else if (m.t === 'host') { app.link.host = m.on; signal(); }
  }
  function phase(m) {
    const fresh = m.phase !== app.phase; Object.assign(app, { phase: m.phase, data: m.data, racing: m.racing });
    if (fresh) { app.me.again = false; app.votes = null; if (m.phase === 'lobby') app.me.ready = false; }
    if (m.phase === 'race' && app.toolsOpen) tools(false);
    if (m.phase === 'race' && app.racing) { race.begin(); if (app.screen === 'race') race.show(); }          // also a restart, which stays in the same phase
    if (m.phase === 'results' && app.screen === 'results') results(); else route();
    if (app.phase === 'results') ballot(); if (app.screen === 'garage') garage.refresh();
  }

  /** The whole phone is one sheet of metal: bare and rusty until you have a seat, then sprayed in your colour with your shape on it. */
  function paintWall() {
    const { W, H, me } = app, wide = W >= H, dpr = Math.min(ratio(), 1.6), key = `${W}x${H}:${me.slot}:${app.screen === 'join' ? 1 : 0}`; if (key === wallKey || !W) return; wallKey = key;
    wall.style.width = `${W}px`; wall.style.height = `${H}px`; const s = app.safe, corner = [[12 + s.l * 0.3, 12, 4.5], [W - 12 - s.r * 0.3, 12, 4.5], [12 + s.l * 0.3, H - 12, 4.5], [W - 12 - s.r * 0.3, H - 12, 4.5]];
    root.style.setProperty('--player', app.color); root.dataset.slot = me.slot;
    if (me.slot < 0) plate(wall, W, H, dpr, { mat: MAT.steel, color: '#b7a58e', poly: cutRect(0, 0, W, H, 6), seed: 14, bevel: 3, depth: 2, wear: 1, grime: 1, shadow: 0, bolts: corner, inkWear: 0.62, ink: app.screen === 'join' ? inkCanvas(W, H, dpr, (g) => logo(g, W, H, wide, s)) : null });
    else plate(wall, W, H, dpr, { color: app.color, poly: cutRect(0, 0, W, H, 6), seed: 3 + me.slot * 5, bevel: 3, depth: 2, wear: 0.55, grime: 0.62, shadow: 0, bolts: corner, welds: wide ? [[W * 0.5, 0, W * 0.5, H]] : [[0, H * 0.47, W, H * 0.47]], inkWear: 0.55, ink: inkCanvas(W, H, dpr, (g) => { const x = wide ? s.l + (W * 0.5 - s.l) * 0.42 : W * 0.30, y = wide ? H * 0.52 : H * 0.76, r = wide ? H * 0.46 : W * 0.42; g.fillStyle = 'rgba(23,17,12,.30)'; drawShape(g, app.shape, x, y, r); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; drawShape(g, app.shape, x, y + (app.shape === 'triangle' ? r * 0.07 : 0), r * 0.74); }) });
    dress(root);
  }
  function logo(g, W, H, wide, s) {
    const w = wide ? W * 0.5 - s.l - 34 : W - 48, x = wide ? s.l + 22 : 24, size = Math.min(fit(g, 'BONE', STENCIL, w, 999), wide ? H * 0.37 : H * 0.23), top = wide ? H * 0.07 : Math.max(s.t, 14) + H * 0.035, cx = x + w / 2;
    put(g, 'BONE', STENCIL, size, cx, top + size * 0.37, '#efe2c2'); put(g, 'DRY', STENCIL, fit(g, 'DRY', STENCIL, g.measureText('BONE').width, 999) > size * 1.22 ? size * 1.22 : size, cx, top + size * 1.24, ORANGE);
    const cy = top + size * 1.78, room = (wide ? H - s.b : H * 0.60) - cy - 8; if (room > 46) { drawCar(g, app.me.carId, cx - w / 2, cy, w, room, { same: false }); g.fillStyle = INK; g.fillRect(cx - w * 0.46, cy + room * 0.965, w * 0.92, 3); }
  }

  function show(name) {
    const was = app.screen; app.screen = name; root.dataset.screen = name;
    for (const k in pages) pages[k].hidden = k !== name;
    if (was === 'race' && name !== 'race') race.hide();
    if (name === 'name') { nameBox.value = app.me.name; nameEl.querySelector('b').textContent = `P${app.me.slot + 1}`; nameEl.querySelector('i').textContent = '▲■●◆'[app.me.slot]; }
    if (name === 'results') results();
    layout();
    if (name === 'garage') garage.show(); if (name === 'race') race.show(); if (name === 'join') { codeWell.hidden = app.code.length === 6; codeHint(); dress(joinEl); }
    if (app.toolsOpen) paintTools(); signal();
  }
  function layout() {
    app.W = root.clientWidth; app.H = root.clientHeight; app.safe = safe ?? safeArea(); if (!app.W) return;
    for (const k of 'lrtb') root.style.setProperty(`--${k}`, `${app.safe[k]}px`); root.dataset.wide = app.W >= app.H;
    paintWall(); if (app.screen === 'race') race.layout(); else if (app.screen === 'garage') garage.layout(); else if (app.screen === 'results') results(); dress(root);
  }
  let pending = 0; const relayout = () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(layout); };
  addEventListener('resize', () => { if (document.activeElement !== nameBox && document.activeElement !== codeBox) relayout(); }); nameBox.addEventListener('blur', () => setTimeout(relayout, 250)); codeBox.addEventListener('blur', () => setTimeout(relayout, 250));
  const vv = window.visualViewport; for (const t of ['resize', 'scroll']) vv?.addEventListener(t, () => { root.style.setProperty('--seen', `${Math.round(vv.height)}px`); root.style.setProperty('--pan', `${Math.round(vv.offsetTop)}px`); });   // keeps the name plate above the keyboard
  document.addEventListener('contextmenu', (e) => e.preventDefault()); for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });

  // Every lifted thumb wakes what may have gone to sleep: after a reload, a phone call, the lock button or a swipe out of fullscreen.
  document.addEventListener('pointerup', () => { if (app.me.slot >= 0) unlock(); });
  document.addEventListener('touchstart', () => {}, { passive: true });                        // without a listener iPhones never show a button as pressed

  show('join');
  if (app.token && !app.parked && app.code.length === 6 && saved.code === app.code) join(false);
  return app;
}
