// The race screen: wheel, tank, buttons, and everything the laptop tells us about the car.
import { BIT, packInput, PACKET } from '../net/protocol.js';
import { cutRect, MAT } from './metal.js';
import { h, skin, view, dress, fit, put, looks, ratio, INK, BONE, ORANGE, AMBER, STENCIL, PLATE } from './ui.js';
import { drawIcon, drawHazard } from './art.js';
import { raceLayout } from './layout.js';
import { createControls } from './controls.js';
import { createWheel } from './wheel.js';
import { createTank } from './tank.js';
import { buzz, sound, prefs } from './feel.js';
import { FUEL } from '../sim/fuel.js';

const RAMP = FUEL.rampRate, RAMP_MAX = FUEL.rampMax;                // boost burn grows while held
export const ordinal = (n) => (n % 100 > 10 && n % 100 < 14 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH');
export const clock = (s) => { const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };
const ITEMS = { oil: 'OIL', harpoon: 'HARPOON', ether: 'ETHER' };

const boostPlate = (text, small, color = ORANGE, dead = false) => (w, hh) => ({ color, poly: cutRect(0, 0, w, hh, [Math.min(34, hh * 0.2), 12, 16, 12]), bevel: 8, depth: 7, wear: dead ? 0.85 : 0.68, seed: 6, inkWear: 0.5, rub: [w * 0.80, hh * 0.87, Math.min(w, hh) * 0.19, 0.9],
  bolts: [[w - 15, 15, 5], [15, hh - 15, 5], [w - 15, hh - 15, 5], [Math.min(34, hh * 0.2) + 8, 14, 5]],
  ink: (g) => { const sh = Math.max(9, hh * 0.08); if (!dead) { drawHazard(g, 28, hh - 9 - sh, w - 56, sh, 11); } const size = fit(g, text, STENCIL, w - 44, hh * 0.42); put(g, text, STENCIL, size, w / 2, hh * 0.42); if (hh > 110) put(g, small, PLATE, Math.min(17, w * 0.075), w / 2, hh * 0.42 + size * 0.36 + 18); } });
const brakePlate = (w, hh) => ({ mat: MAT.rubber, color: '#2b2824', poly: cutRect(0, 0, w, hh, 14), bevel: 9, depth: 7, rib: [Math.max(11, hh / 9), Math.PI / 2, 2.6], wear: 0.4, grime: 0.12, dent: 0.2, seed: 2, inkWear: 0.42, ink: (g) => { const size = fit(g, 'BRAKE', STENCIL, w - Math.min(34, w * 0.2), hh * 0.36); put(g, 'BRAKE', STENCIL, size, w / 2, hh * 0.42, BONE); put(g, 'DRIFT', STENCIL, size * 0.62, w / 2, hh * 0.42 + size * 0.72, AMBER); } });
const pumpPlate = (w, hh) => ({ color: AMBER, poly: cutRect(0, 0, w, hh, 14), bevel: 9, depth: 7, wear: 0.4, seed: 3, inkWear: 0.2, ink: (g) => { const b = Math.max(9, hh * 0.13); drawHazard(g, 0, 0, w, b, 10); drawHazard(g, 0, hh - b, w, b, 10); const size = fit(g, 'HOLD', STENCIL, w * 0.58, hh * 0.44); put(g, 'HOLD', STENCIL, size, w * 0.62, hh * 0.41); put(g, 'TO PUMP', PLATE, size * 0.44, w * 0.62, hh * 0.41 + size * 0.62); drawIcon(g, 'pump', w * 0.19, hh / 2, Math.min(w * 0.26, hh * 0.56), INK); } });
const itemPlate = (item) => (w, hh) => ({ color: item ? '#35544f' : '#57493c', poly: cutRect(0, 0, w, hh, [12, 12, 12, 12]), bevel: 6, depth: item ? 6 : 3, wear: 0.7, seed: 13, inkWear: 0.15, bolts: [[11, 11, 3.6], [w - 11, 11, 3.6], [11, hh - 11, 3.6], [w - 11, hh - 11, 3.6]],
  ink: (g) => { const flat = w > hh * 1.5, s = Math.min(hh * (flat ? 0.68 : 0.52), w * 0.62); if (!item) { drawIcon(g, 'empty', w / 2, hh / 2, Math.min(w, hh) * 0.62, 'rgba(23,17,12,.55)'); return; } drawIcon(g, item, flat ? w * 0.27 : w / 2, flat ? hh / 2 : hh * 0.42, s, BONE); put(g, ITEMS[item], STENCIL, Math.min(fit(g, ITEMS[item], STENCIL, flat ? w * 0.46 : w - 30, hh * 0.2), 24), flat ? w * 0.68 : w / 2, flat ? hh / 2 : hh * 0.82, BONE); } });
const smallPlate = (icon, label) => (w, hh) => ({ color: '#5a5046', poly: cutRect(0, 0, w, hh, 8), bevel: 4, depth: 4, wear: 0.6, grime: 0.3, seed: 17 + w % 7, inkWear: 0.1, ink: (g) => { const s = Math.min(w, hh) * (label ? 0.52 : 0.6); drawIcon(g, icon, w / 2, label ? hh * 0.40 : hh / 2, s, BONE); if (label) put(g, label, PLATE, Math.min(13, hh * 0.24, w * 0.23), w / 2, hh * 0.82, BONE); } });
const arrowPlate = (dir) => (w, hh) => ({ color: '#5a5046', poly: cutRect(0, 0, w, hh, dir === 'left' ? [30, 8, 8, 30] : [8, 30, 30, 8]), bevel: 8, depth: 7, wear: 0.65, seed: 23, rub: [w / 2, hh * 0.6, w * 0.4, 0.8], ink: (g) => drawIcon(g, dir, w / 2, hh / 2, Math.min(w, hh) * 0.62, BONE) });

export function createRace(app) {
  const wheel = createWheel(), tank = createTank(), $ = {};
  for (const [id, views, label] of [['boost', { base: boostPlate('BOOST', 'BURNS FASTER WHILE HELD'), rev: boostPlate('REV', 'PRESS ON 1 AND HOLD'), dead: boostPlate('BOOST', 'NO FUEL', '#6b5a4c', true), resume: boostPlate('CARRY ON', 'ENDS THE PAUSE', '#4f8a3c') }, 'Boost'], ['brake', { base: brakePlate, pump: pumpPlate }, 'Brake and drift'], ['gas', boostGas(), 'Gas'],
    ['item', { none: itemPlate(null), oil: itemPlate('oil'), harpoon: itemPlate('harpoon'), ether: itemPlate('ether') }, 'Use item'], ['look', smallPlate('look', 'BEHIND'), 'Look back'], ['reset', smallPlate('reset', 'RESET'), 'Hold to get back on the road'], ['pause', smallPlate('tools'), 'Pause and options'], ['left', arrowPlate('left'), 'Left'], ['right', arrowPlate('right'), 'Right']]) $[id] = skin(h('div.key', { role: 'button', ariaLabel: label }), views);
  function boostGas() { return (w, hh) => ({ mat: MAT.rubber, color: '#2b2824', poly: cutRect(0, 0, w, hh, 14), bevel: 9, depth: 7, rib: [Math.max(11, hh / 9), Math.PI / 2, 2.6], wear: 0.4, grime: 0.12, seed: 12, inkWear: 0.4, ink: (g) => put(g, 'GAS', STENCIL, fit(g, 'GAS', STENCIL, w - 60, hh * 0.4), w / 2, hh / 2, BONE) }); }
  const heat = h('canvas.heat'), burn = h('span.burn'); $.boost.append(heat, burn);
  const place = h('div.place.paint', null, h('b'), h('span', null, h('i'), h('em'))), lap = h('div.lap.paint'), speed = skin(h('div.speed', null, h('b'), h('span', null, 'KM/H')), looks.well());
  const strap = skin(h('div.strap', null, h('span')), looks.strap), big = h('div.big'), coach = skin(h('div.coach', null, h('span', null, 'SLIDE TO STEER')), looks.strap), flash = h('div.flash'), glow = h('div.glow');
  const el = h('section.race', { ariaLabel: 'Controller' }, glow, place, lap, wheel.el, $.left, $.right, tank.el, speed, $.look, $.reset, $.item, $.brake, $.gas, $.boost, $.pause, wheel.rail, coach, strap, big, flash);

  const fresh = () => ({ s: 'cd', f: 1, lt: 0, tk: 60, n1: null, n2: null, np: null, p: 0, n: 8, l: 1, L: 3, v: 0, b: 0, it: null, cd: null, air: 0 });
  let hud = fresh(), L = null, frame = 0, last = 0, sentAt = 0, seq = 0, sentSteer = 0, sentPitch = 0, hot = 0, note = null, away = false, text = {}, glugAt = 0, revving = false, paused = false, pausedAt = 0, steered = false, goAt = 0, teachAt = 0;
  const buffer = new ArrayBuffer(PACKET), bytes = new DataView(buffer);

  const ctl = createControls(el, {
    tap(id) {
      if (id === 'pause') return void app.tools(true);
      $[id].classList.add('hit'); setTimeout(() => $[id].classList.remove('hit'), 90); sound(id === 'item' && !hud.it ? 'tap' : 'item'); buzz(15);
    },
    edge(down) { for (const id of ['boost', 'brake', 'gas', 'look', 'reset', 'left', 'right']) $[id].classList.toggle('down', down.has(id));
      if (down.has('boost') && !$.boost.on) {
        if (paused) { if (performance.now() - pausedAt > 700) { app.socket.send({ t: 'pause', on: false }); sound('ok'); buzz(25); } }      // not the thumb that was already mashing BOOST when somebody paused
        else if (hud.s !== 'dry' && hud.s !== 'cd') { sound('boost'); buzz(20); }
      }
      $.boost.on = down.has('boost'); send(true); },
  });

  function send(force) {
    const now = performance.now(), s = ctl.state;
    if (!force && now - sentAt < 45 && (now - sentAt < 15 || (Math.abs(s.steer - sentSteer) < 0.004 && Math.abs(s.pitch - sentPitch) < 0.02))) return;
    packInput(bytes, { bits: away ? BIT.AWAY : s.bits, seq: ++seq, steer: away ? 0 : s.steer, item: s.item, clock: Math.round(now), pitch: away ? 0 : s.pitch });
    if (app.socket.sendBytes(buffer)) { sentAt = now; sentSteer = s.steer; sentPitch = s.pitch; }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden && app.screen === 'race') { away = true; send(true); } });      // locked or switched away: the last words are "take the wheel"
  setInterval(() => { const race = app.screen === 'race'; if (race ? performance.now() - sentAt >= 45 : performance.now() - sentAt >= 240) { away = !race || app.toolsOpen || document.hidden; send(true); } }, 25);     // the heartbeat, also in menus and in low-power mode

  function layout() {
    const W = app.W, manual = prefs.gas === 'manual', arrows = prefs.steer === 'arrows'; L = raceLayout(app.W, app.H, app.safe, { manual, swap: prefs.side === 'left' }); el.dataset.wide = L.wide;
    const box = (e, r) => { e.hidden = !r; if (r) e.style.cssText = `left:${r[0].toFixed(1)}px;top:${r[1].toFixed(1)}px;width:${Math.round(r[2])}px;height:${Math.round(r[3])}px`; };
    for (const id of ['boost', 'brake', 'item', 'look', 'reset', 'pause']) box($[id], L[id]);
    box($.gas, manual ? L.gas : null); box($.left, arrows ? L.left : null); box($.right, arrows ? L.right : null); box(speed, L.speed); box(strap, L.strap); box(place, L.place); box(lap, L.lap ?? null);
    speed.style.setProperty('--s', `${Math.min(L.speed[3], L.speed[2] * 0.8)}px`); strap.style.setProperty('--s', `${L.strap[3]}px`); strap.style.setProperty('--w', `${L.strap[2]}px`); place.style.setProperty('--s', `${Math.min(L.place[3], L.place[2] * (L.wide ? 0.50 : 0.36))}px`); if (L.lap) lap.style.setProperty('--s', `${L.lap[3]}px`);
    const dpr = ratio(), [wx, wy, wr] = L.wheel, [gx, gy, gr] = L.gauge;
    wheel.el.hidden = arrows; if (!arrows) { wheel.el.style.left = `${wx - wr}px`; wheel.el.style.top = `${wy - wr}px`; wheel.layout(wr, dpr, app.color, app.shape); }
    tank.el.style.left = `${gx - gr}px`; tank.el.style.top = `${gy - gr}px`; tank.el.style.width = tank.el.style.height = `${gr * 2}px`; tank.layout(gr, dpr);
    const cw = Math.min(L.steer[2] - 20, 210, L.wide ? Math.min(wx, W - wx) * 2 - 12 : 210); teachAt = L.wide ? wx : L.steer[0] + L.steer[2] / 2; box(coach, arrows ? null : [teachAt - cw / 2, wy - 42 - cw * 0.2, cw, cw * 0.2]); coach.style.fontSize = `${cw * 0.11}px`;
    big.style.left = `${gx}px`; big.style.top = `${gy}px`; big.style.fontSize = `${gr * 1.5}px`;
    const [, , bw, bh] = L.boost; heat.width = Math.round(bw); heat.height = Math.round(bh); const g = heat.getContext('2d'), c = g.createRadialGradient(bw * 0.55, bh * 0.6, 0, bw * 0.55, bh * 0.6, Math.max(bw, bh) * 0.62); c.addColorStop(0, '#ffe39a'); c.addColorStop(0.22, '#ffa52e'); c.addColorStop(0.6, '#f04a0c'); c.addColorStop(1, 'rgba(150,14,0,.55)');
    g.beginPath(); cutRect(0, 0, bw, bh, [Math.min(34, bh * 0.2), 12, 16, 12]).forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.fillStyle = c; g.fill();
    ctl.layout(L, { arrows, manual }); dress(el); text = {};
  }

  const set = (key, node, value) => { if (text[key] !== value) { text[key] = value; node.textContent = value; } };
  function say(words, tone = '', ms = 1300) { note = { words, tone, until: performance.now() + ms }; }
  function pause(on) { if (on && !paused) pausedAt = performance.now(); paused = app.paused = !!on; }
  function pulse(kind) { flash.className = 'flash'; void flash.offsetWidth; flash.className = `flash ${kind}`; }

  function message(now) {
    if (!app.link.on) return [app.givenUp ? 'SCAN THE CODE AGAIN' : 'LOST THE LAPTOP', 'bad'];
    if (!app.link.host) return ['GAME WINDOW IS GONE', 'bad'];
    if (paused) return ['PAUSED', ''];
    if (ctl.state.down.has('reset')) return ['KEEP HOLDING', 'go'];
    if (hud.s === 'bay') return ['HOLD BRAKE TO PUMP', 'go'];
    if (hud.s === 'pump') return ['RELEASE TO GO', 'go'];
    if (hud.s === 'full') return ['FULL. RELEASE TO GO', 'go'];
    if (note && note.until > now) return [note.words, note.tone];
    if (revving && hud.s === 'go') return ['LET GO, THEN BOOST', 'go'];
    if (hud.s === 'cd') return hud.cd == null || hud.cd > 3.2 ? ['GET READY', ''] : hud.cd > 1.02 ? ['WAIT FOR THE 1', ''] : [prefs.gas === 'manual' ? 'HOLD THE GAS NOW' : 'HOLD REV NOW', 'go'];
    if (hud.s === 'dry') return ['TANK IS DRY. LIMP ON', 'bad'];
    if (hud.s === 'wrong') return ['WRONG WAY', 'bad'];
    if (hud.s === 'tow') return ['HANG ON', ''];
    if (hud.s === 'fin') return [`FINISHED ${hud.p}${ordinal(hud.p)}`, 'go'];
    if (hud.f < 0.2 && hud.n1 != null && hud.f < hud.n1) return ['WILL NOT REACH THE PUMP', 'bad'];
    if (hud.f < 0.2) return ['LOW FUEL', 'bad'];
    if (hud.dr) return ['SLIPSTREAM. BURNING LESS', 'go'];
    return null;
  }

  function paint(now) {
    set('p', place.firstChild, hud.p || '-'); set('ord', place.querySelector('i'), hud.p ? ordinal(hud.p) : ''); set('of', place.querySelector('em'), L.wide ? `LAP ${hud.l}/${hud.L}` : `OF ${hud.n}`); if (L.lap) set('lap', lap, `LAP ${hud.l}/${hud.L}`);
    set('v', speed.querySelector('b'), hud.v);
    const m = message(now), key = m ? m.join('|') : ''; if (text.strap !== key) { text.strap = key; strap.classList.toggle('on', !!m); if (m) { strap.dataset.tone = m[1]; strap.lastChild.textContent = m[0]; strap.style.setProperty('--n', m[0].length); } }
    view($.brake, hud.s === 'bay' || hud.s === 'pump' ? 'pump' : 'base'); $.brake.classList.toggle('call', hud.s === 'bay'); if (text.tier !== hud.d) { text.tier = hud.d; $.brake.dataset.tier = Math.max(0, (hud.d ?? 0) - 1); } view($.boost, paused ? 'resume' : hud.s === 'cd' ? 'rev' : hud.s === 'dry' ? 'dead' : 'base'); view($.item, ITEMS[hud.it] ? hud.it : 'none');
  }

  function loop(now) {
    frame = requestAnimationFrame(loop); const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now;
    ctl.tick(dt); away = app.toolsOpen; send(false);
    const s = ctl.state, held = s.down.has('boost'); if (!held) revving = false; else if (hud.s === 'cd') revving = true;                  // the press that revved the engine does not boost: the laptop waits for a new one
    const boosting = held && !revving && !paused && !['dry', 'cd', 'fin'].includes(hud.s); hot = boosting ? Math.min((RAMP_MAX - 1) / RAMP, hot + dt) : Math.max(0, hot - 2 * dt);
    const ramp = 1 + RAMP * hot, k = boosting ? 0.34 + 0.66 * (ramp - 1) / (RAMP_MAX - 1) : 0.5 * (ramp - 1) / (RAMP_MAX - 1);
    heat.style.opacity = (k * (boosting ? 0.94 + 0.06 * Math.sin(now * 0.05) : 1)).toFixed(3); glow.style.opacity = boosting ? (0.35 + 0.5 * k).toFixed(3) : '0'; set('burn', burn, boosting ? `BURN X${ramp.toFixed(1)}` : '');
    if (Math.abs(s.steer) > 0.25) steered = true;
    const teach = !steered && !s.thumb && !paused && (hud.s === 'cd' || now - goAt < 5000), wy = L.wheel[1], sway = Math.sin(now * 0.0042) * s.range * 0.72; coach.classList.toggle('on', teach);
    wheel.draw(dt, s, teach && !coach.hidden ? { x: teachAt + sway, y: wy, ox: teachAt } : null); tank.draw(dt, hud, { steer: s.steer, speed: hud.v, boost: boosting });
    if (hud.s === 'pump' && now - glugAt > 240) { glugAt = now; buzz(12); sound('glug'); }
    paint(now);
  }

  return {
    el, layout, say,
    show() { cancelAnimationFrame(frame); note = null; hot = 0; last = performance.now(); ctl.enable(true); frame = requestAnimationFrame(loop); },
    hide() { cancelAnimationFrame(frame); ctl.enable(false); big.className = 'big'; },
    begin() { hud = fresh(); pause(false); steered = false; goAt = 0; tank.reset(1, 0); text = {}; },
    pause,
    pauseTouch(v) { ctl.enable(!v); },
    hud(m) { const first = !hud.lt && m.lt; hud = { ...hud, ...m }; if (first) tank.reset(hud.f, hud.lt); ctl.ground(!hud.air); },
    fx(m) {
      const strike = (words, tone, ms) => say(words, tone, ms);
      if (m.k === 'pause') pause(m.on);
      else if (m.k === 'count') { big.textContent = m.n || 'GO'; big.className = 'big'; void big.offsetWidth; big.className = m.n ? 'big on' : 'big on go'; sound(m.n ? 'count' : 'go'); buzz(m.n ? 30 : 90); hud.cd = m.n; if (!m.n) { hud.s = 'go'; goAt = performance.now(); } }
      else if (m.k === 'hit') { pulse('white'); buzz(70); sound('hit'); tank.splash(Math.min(6, 2 + (m.f ?? 6) * 0.2)); }
      else if (m.k === 'land') { buzz(35); sound('land'); tank.splash(3); }
      else if (m.k === 'boost' && m.b !== 'fuel') { pulse('orange'); buzz(20); sound('boost'); if (m.b === 'ether') strike('ETHER. FREE BURN', 'go'); }
      else if (m.k === 'tier') { sound('tier'); buzz(14); }
      else if (m.k === 'rocket') { if (m.r === 'perfect') { strike('PERFECT START', 'go'); pulse('orange'); } else if (m.r === 'good') strike('GOOD START', 'go'); else if (m.r === 'flooded') { strike('FLOODED THE ENGINE', 'bad'); sound('empty'); } }
      else if (m.k === 'pump') { pulse('amber'); buzz(30); }
      else if (m.k === 'paid') { if (m.lt) strike(`+${m.lt} LITRES`, 'go'); }
      else if (m.k === 'full') { sound('full'); buzz([40, 50, 40]); }
      else if (m.k === 'low') { sound('low'); buzz([60, 80, 60]); }
      else if (m.k === 'empty') { sound('empty'); buzz([90, 60, 90]); pulse('red'); }
      else if (m.k === 'tow') { strike('TOW TRUCK GAVE YOU A SPLASH', 'go', 1800); sound('glug'); }
      else if (m.k === 'pickup') { if (m.i === 'jerrycan') strike('JERRYCAN', 'go'); pulse('amber'); sound('item'); buzz(25); }
      else if (m.k === 'item') { strike(ITEMS[m.i] ?? 'ITEM', 'go', 900); sound('item'); buzz(25); }
      else if (m.k === 'slick') { strike('OIL', 'bad'); sound('slick'); buzz([30, 30, 30, 30, 60]); tank.splash(6); }
      else if (m.k === 'rammed') { strike(m.h ? 'WRECKED' : 'RAMMED', 'bad'); pulse('red'); sound('hit'); buzz(m.h ? [140, 40, 80] : [90]); }
      else if (m.k === 'harpoon') { strike('HARPOONED. SHAKE IT OFF', 'bad', 1800); pulse('red'); sound('hit'); buzz([120, 60, 60]); }
      else if (m.k === 'splash') { sound('slick'); buzz(30); }
      else if (m.k === 'lap') { strike(`${m.best ? 'BEST ' : ''}LAP ${clock(m.ms / 1000)}`, 'go', 2200); sound('lap'); buzz(40); }
      else if (m.k === 'final') { strike('FINAL LAP', 'go', 2400); sound('lap'); }
      else if (m.k === 'finish') { strike(`FINISHED ${m.p}${ordinal(m.p)}`, 'go', 4000); sound('finish'); buzz([120, 60, 120, 60, 240]); pulse('orange'); }
    },
  };
}
