// Between races: your name, your car, who else is in, and the ready plate.
import { CARS, CAR_IDS } from '../sim/cars.js';
import { PLAYER_COLORS, PLAYER_SHAPES } from '../config.js';
import { cutRect, MAT } from './metal.js';
import { h, skin, view, dress, fit, put, wrap, looks, INK, BONE, ORANGE, AMBER, STENCIL, PLATE } from './ui.js';
import { drawCar, drawIcon, drawShape } from './art.js';
import { buzz, sound } from './feel.js';
import { range } from '../ui/story.js';

const NAMES = ['DUSTY', 'RIVET', 'GASKET', 'SPROCKET', 'BUZZARD', 'TIN LIZARD', 'CINDER', 'MAGPIE', 'PISTON', 'OLD NAIL', 'SCORCH', 'GRAVEL', 'TUMBLE', 'COPPER', 'BRISKET', 'DIESEL DOG', 'SANDY', 'WRENCH', 'JACKAL', 'MIRAGE', 'KNUCKLES', 'PEPPER'];
export const randomName = (not) => { let n; do n = NAMES[Math.floor(Math.random() * NAMES.length)]; while (n === not); return n; };

const FUEL = {                                                      // how each car spends its tank, in a driver's words
  kingsnake: ['HONEST DRINKER', 'One stop does it if you boost out of corners and lift on the straights.'],
  thornback: ['SHORT SIPS', 'Small tank, small stops. Boost in bursts and cut through the mud.'],
  motherlode: ['ROLLING RESERVE', 'Can finish without stopping. If you do stop, bring a book.'],
  blacklung: ['BURNS IT ALL', 'Nothing is faster and nothing runs dry sooner. Plan your pumps.'],
  wishbone: ['LIVES ON FUMES', 'Tiny tank, tiny thirst. A splash at the pump and you are gone.'],
  oxcart: ['LONG HAUL', 'Big tank, steady thirst. Go through the mess the others drive around.'],
};
const RANGE = Object.fromEntries(CAR_IDS.map((id) => [id, range(CARS[id])])), MOST = Math.max(...CAR_IDS.map((id) => CARS[id].tank));      // the same sums as the laptop's lobby
const lasts = (id) => `${CARS[id].tank} L: ${RANGE[id].cruise.toFixed(1)} LAPS OR ${Math.round(RANGE[id].seconds)} S OF BOOST`;

const carSign = (id, app) => (w, hh) => ({ color: '#dccfae', poly: cutRect(0, 0, w, hh, 16), bevel: 4, depth: 4, wear: 0.6, grime: 0.45, seed: 30 + CAR_IDS.indexOf(id) * 3, inkWear: 0.22, bolts: [[13, 13, 4.4], [w - 13, 13, 4.4], [13, hh - 13, 4.4], [w - 13, hh - 13, 4.4]],
  ink: (g) => { const c = CARS[id], tall = hh > w * 0.57, named = app.H > app.W, head = !named ? 0 : tall ? Math.min(46, w * 0.13) : Math.min(30, hh * 0.19);      // upright, the name goes on the sign; sideways there is room for it below
    if (named) put(g, c.name, STENCIL, Math.min(head, fit(g, c.name, STENCIL, w - 60, 99)), w / 2, (tall ? 20 : 10) + head * 0.5); if (named && tall) { put(g, c.tag, PLATE, Math.min(17, fit(g, c.tag, PLATE, w - 60, 99)), w / 2, 20 + head * 1.08 + 8, '#8a3414'); }
    const top = !named ? hh * 0.04 : tall ? 20 + head * 1.08 + 20 : 10 + head; g.fillStyle = 'rgba(23,17,12,.85)'; g.fillRect(16, hh * 0.905, w - 32, Math.max(2, hh * 0.012)); drawCar(g, id, 14, top, w - 28, hh * 0.93 - top); } });
const statSign = (id) => (w, hh) => ({ color: '#3b332b', poly: cutRect(0, 0, w, hh, 10), bevel: 4, depth: 3, wear: 0.55, grime: 0.3, dent: 0.3, seed: 41, inkWear: 0.1, ink: (g) => {
  const c = CARS[id].bars, rows = [['SPEED', c.speed], ['PULL', c.accel], ['GRIP', c.grip], ['SHOVE', c.weight], ['BOOST', c.boost], ['MUD', c.mud]], cols = w > hh * 2.1 ? 2 : 1, n = rows.length / cols, cw = (w - 24) / cols, rh = (hh - 18) / n, size = Math.min(19, rh * 0.62, cw * 0.115);
  rows.forEach(([name, v], i) => { const x = 14 + Math.floor(i / n) * cw, y = 9 + (i % n + 0.5) * rh, lw = size * 3.5, bw = (cw - lw - 14) / 5, bh = Math.min(rh * 0.56, 17); put(g, name, PLATE, size, x, y, BONE, 'left'); for (let k = 0; k < 5; k++) { g.fillStyle = k < v ? (v === 5 ? ORANGE : AMBER) : '#17110c'; g.beginPath(); const u = x + lw + k * bw; g.moveTo(u + 4, y - bh / 2); g.lineTo(u + bw - 1, y - bh / 2); g.lineTo(u + bw - 5, y + bh / 2); g.lineTo(u, y + bh / 2); g.fill(); } }); } });
const fuelSign = (id) => (w, hh) => ({ mat: MAT.enamel, color: '#efe4c8', poly: cutRect(0, 0, w, hh, 10), bevel: 5, depth: 4, wear: 0.62, dent: 0.15, grime: 0.3, seed: 52, inkWear: 0.1, bolts: [[w - 11, 11, 3.6], [w - 11, hh - 11, 3.6]], ink: (g) => {
  const c = CARS[id], dh = hh - 24, dw = Math.min(w * 0.15, dh * 0.66), x = 18, full = 0.34 + 0.66 * c.tank / MOST, th = dh * full, y = hh - 12 - th;               // a drum as tall as the tank is big
  g.fillStyle = INK; g.fillRect(x, y, dw, th); for (const k of [0, 0.33, 0.66, 1]) g.fillRect(x - 2.5, y + (th - 5) * k, dw + 5, 5); g.fillStyle = ORANGE; g.fillRect(x + 5, y + 9, dw - 10, th - 18); g.save(); g.fillStyle = INK; const ds = Math.min(fit(g, String(c.tank), STENCIL, dw - 14, th * 0.5), 34); put(g, String(c.tank), STENCIL, ds, x + dw / 2, y + th / 2); g.restore();
  const tx = x + dw + 16, tw = w - tx - 22, [title, line] = FUEL[id], a = Math.min(26, hh * 0.24, fit(g, title, STENCIL, tw * 0.62, 99)), sm = Math.min(14.5, Math.max(11.5, hh * 0.125)); put(g, title, STENCIL, a, tx, 12 + a * 0.4, INK, 'left'); g.font = `${sm}px ${PLATE}`; const side = lasts(id); const inline = g.measureText(side).width < tw - 8 - (g.font = `${a}px ${STENCIL}`, g.measureText(title).width);
  put(g, side, PLATE, sm, inline ? tx + tw : tx, inline ? 12 + a * 0.4 : 12 + a * 0.9 + sm * 0.7, '#b23a12', inline ? 'right' : 'left'); g.font = `${sm}px ${PLATE}`; wrap(g, line.toUpperCase(), tw).forEach((t, i) => put(g, t, PLATE, sm, tx, 12 + a * (inline ? 1.0 : 1.02) + sm * (inline ? 0.9 : 2.0) + i * sm * 1.24, INK, 'left')); } });

export function createGarage(app) {
  const who = h('div.who'), name = skin(h('button.namebtn', { ariaLabel: 'Change name', on: { click: () => app.show('name') } }, h('span')), (w, hh) => ({ mat: MAT.enamel, color: '#efe4c8', poly: cutRect(0, 0, w, hh, 8), bevel: 4, depth: 4, wear: 0.55, seed: 61 }));
  const gear = skin(h('button.gear', { ariaLabel: 'Options', on: { click: () => app.tools(true) } }), (w, hh) => ({ color: '#5a5046', poly: cutRect(0, 0, w, hh, 8), bevel: 4, depth: 4, wear: 0.6, seed: 19, ink: (g) => drawIcon(g, 'tools', w / 2, hh / 2, hh * 0.6, BONE) }));
  const cards = CAR_IDS.map((id) => h('div.card', null, skin(h('div.sign', { role: 'img', ariaLabel: CARS[id].name }), carSign(id, app)))), reel = h('div.reel', { ariaLabel: 'Cars' }, cards);
  const step = (d) => h(`button.step.${d < 0 ? 'prev' : 'next'}`, { ariaLabel: d < 0 ? 'Previous car' : 'Next car', on: { click: () => go((index + d + CAR_IDS.length) % CAR_IDS.length) } });
  const prev = skin(step(-1), arrow('left')), next = skin(step(1), arrow('right')), stamp = h('div.stamp', null, 'READY'), title = h('div.title', null, h('b.paint'), h('span'));
  const stats = h('div.stats'), fuel = h('div.fuel'), crew = h('div.crew'), ready = skin(h('button.ready', { on: { click: toggle } }), { base: looks.button('READY', { s: 3 }), set: looks.button('READY', { color: '#4f8a3c', s: 3, icon: (g, x, y, s) => drawIcon(g, 'tick', x, y, s, INK) }) }), start = skin(h('button.start', { on: { click: () => { app.socket.send({ t: 'start' }); sound('ok'); buzz(40); } } }), looks.button('START RACE', { color: AMBER, s: 5 })), again = h('button.again', { on: { click: () => app.vote() } }), notice = skin(h('div.strap.notice', null, h('span')), looks.strap);
  const el = h('section.garage', { ariaLabel: 'Garage' }, h('header', null, who, name, gear), h('div.stage', null, reel, prev, next, stamp), title, h('div.facts', null, stats, fuel), crew, h('footer', null, ready, start, again, notice));
  let index = 0, settle = 0, own = false;
  function arrow(dir) { return (w, hh) => ({ color: '#5a5046', poly: cutRect(0, 0, w, hh, dir === 'left' ? [14, 5, 5, 14] : [5, 14, 14, 5]), bevel: 4, depth: 5, wear: 0.6, seed: 71, ink: (g) => drawIcon(g, dir, w / 2, hh / 2, w * 0.66, BONE) }); }

  function go(i, smooth = true) { own = true; reel.scrollTo({ left: cards[i].offsetLeft, behavior: smooth ? 'smooth' : 'instant' }); pick(i); }
  function pick(i) {
    if (i === index && title.dataset.id) return;
    index = i; const id = CAR_IDS[i]; if (title.dataset.id && title.dataset.id !== id) { sound('tap'); buzz(12); }
    facts(); if (app.me.carId !== id) { app.me.carId = id; app.remember(); app.socket.send({ t: 'car', id }); }
  }
  function facts() { const c = CARS[CAR_IDS[index]]; title.dataset.id = c.id; title.firstChild.textContent = c.name; title.lastChild.textContent = c.tag; for (const [e, f] of [[stats, statSign], [fuel, fuelSign]]) { e.dataset.key = c.id; e.setAttribute('aria-label', `${c.name}: ${c.role}. ${lasts(c.id)}.`); skin(e, f(c.id)); } dress(el); }
  reel.addEventListener('scroll', () => { clearTimeout(settle); settle = setTimeout(() => { own = false; }, 140); if (!own && reel.clientWidth) pick(Math.min(CAR_IDS.length - 1, Math.max(0, Math.round(reel.scrollLeft / reel.clientWidth)))); }, { passive: true });
  function toggle() { app.me.ready = !app.me.ready; app.socket.send({ t: 'ready', on: app.me.ready }); sound(app.me.ready ? 'ok' : 'tap'); buzz(app.me.ready ? [30, 40, 60] : 15); refresh(); }

  function refresh() {
    const { me, lobby } = app; if (me.slot < 0) return;
    name.querySelector('span').textContent = me.name; who.innerHTML = ''; who.append(h('b.paint', null, `P${me.slot + 1}`), h('i.paint', null, '▲■●◆'[me.slot]));
    const lobbying = app.phase === 'lobby', mine = lobbying && me.ready, quiet = !notice.hidden;
    el.classList.toggle('set', mine); view(ready, mine ? 'set' : 'base'); ready.hidden = quiet || !lobbying; again.hidden = quiet || app.phase !== 'results'; ready.setAttribute('aria-label', me.ready ? 'Ready. Tap to change' : 'Ready');
    const roster = lobby?.players ?? [], list = roster.length ? roster : [{ slot: me.slot, name: me.name, ready: me.ready }];
    const all = list.length > 0 && list.every((p) => (p.slot === me.slot ? me.ready : p.ready)); start.hidden = quiet || !(all && mine);
    const shown = list.slice(0, 4), ticked = (p) => lobbying && (p.slot === me.slot ? me.ready : p.ready);
    const key = JSON.stringify([list.map((p) => [p.slot, p.name, ticked(p)]), app.phase]);
    if (crew.dataset.key !== key) { crew.dataset.key = key; crew.replaceChildren(...shown.map((p) => { const on = ticked(p); const chip = h('div.chip', { ariaLabel: `${p.name} ${on ? 'ready' : 'choosing'}` });
      return skin(chip, (w, hh) => ({ color: PLAYER_COLORS[p.slot], poly: cutRect(0, 0, w, hh, 6), bevel: 3, depth: 3, wear: 0.5, seed: 80 + p.slot, inkWear: 0.1, ink: (g) => { g.fillStyle = INK; drawShape(g, PLAYER_SHAPES[p.slot], hh * 0.56, hh * (p.slot ? 0.5 : 0.54), hh * 0.34); if (on) drawIcon(g, 'tick', hh * 0.56, hh * (p.slot ? 0.5 : 0.6), hh * 0.40, '#fff6dc'); const s = Math.min(17, hh * 0.46, ...shown.map((q) => fit(g, String(q.name).toUpperCase(), PLATE, w - hh * 1.22, 99))); put(g, String(p.name).toUpperCase(), PLATE, s, hh * 1.04, hh / 2, INK, 'left'); } })); })); }
    dress(el);
  }
  /** A line in place of the buttons: nothing they do would help right now. */
  function tell(words) { notice.hidden = !words; notice.classList.toggle('on', !!words); if (words) { notice.lastChild.textContent = words; notice.style.setProperty('--n', words.length); } refresh(); }
  return { el, again, refresh, notice: tell, show() { index = Math.max(0, CAR_IDS.indexOf(app.me.carId)); facts(); refresh(); }, layout() { requestAnimationFrame(() => go(index, false)); dress(el); } };
}
