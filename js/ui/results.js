// The results board: why the winner won, every tank over the whole race on one shared distance axis, and the numbers beside it.
import { PLAYER_COLORS, PLAYER_SHAPES } from '../config.js';
import { CARS } from '../sim/cars.js';
import { START_S } from '../sim/stations.js';
import { C, SHAPE_SVG, clock, mountPlate } from './paint.js';
import { account, awards, fuelAt, ribbon, verdict } from './story.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tie = (s) => s.replace(/(\d) s\b/g, '$1\u00a0s');                // never break a line between a number and its unit
const n1 = (x) => x.toFixed(1), pct = (x) => `${(x * 100).toFixed(2)}%`;

function ribbonHTML(car, total, track) {
  const atPump = (p) => !track || track.stations.some((st) => Math.abs(track.delta(st.s, START_S + p)) < 70);
  const r = ribbon(car, total, atPump), X = (v) => (v * 1000).toFixed(1), Y = (v) => (100 - v * 92).toFixed(1), line = (p) => p.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L');
  if (!r.area.length) return '';
  const fill = (p) => `M${X(p[0][0])} 100L${line(p)}L${X(p[p.length - 1][0])} 100Z`;
  return `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true"><path class="cruise" d="${fill(r.area)}"/><path class="hot" d="${r.hot.map(fill).join('')}"/><path class="edge" d="M${line(r.area)}"/></svg>${r.stops.map((s) => `<i class="stop" style="--x:${pct(s.x)};--y0:${pct(s.from * 0.92)};--y1:${pct(s.to * 0.92)}"></i>`).join('')}`;
}

export function createResults(el) {
  el.innerHTML = '<div class="verdict"><h2></h2><p></p></div><section class="sheet"><div class="grid"></div><footer><p class="legend"><i class="k cruise"></i>fuel at cruise<i class="k hot"></i>boosting<i class="k stop"></i>pump stop</p><p class="votes" role="status"></p><button class="act ghost" data-act="quit" data-nav>Garage</button><button class="act" data-act="again" data-nav>Race again</button></footer></section>';
  const $ = (q) => el.querySelector(q), sheet = $('.sheet'), grid = $('.grid');
  mountPlate(sheet, { paint: '#211B16', seed: 91, wear: 0.4, chips: 0.12, cut: [0, 34, 0, 0], bolts: (w) => [[16, 16], [w - 40, 16]] });
  const again = $('[data-act="again"]'), ghost = $('[data-act="quit"]');
  mountPlate(again, { paint: C.fuel, seed: 92, wear: 0.4, chips: 0.2, poly: (w, h) => [[0, 0], [w - h * 0.42, 0], [w, h / 2], [w - h * 0.42, h], [0, h]], bolts: (w, h) => [[13, h / 2]], drips: false });
  mountPlate(ghost, { paint: C.teal, seed: 93, wear: 0.4, chips: 0.2, bolts: false });
  let race = null, total = 1, rows = [];

  function open(r) {
    race = r; const v = verdict(r), aw = awards(r), L = r.track?.L ?? 2915; total = r.laps * L;
    $('.verdict h2').textContent = tie(v.head); $('.verdict p').textContent = tie(v.why); $('.votes').textContent = '';
    const cars = r.order.map((i) => r.cars[i]), lead = cars[0], humans = cars.filter((c) => c.human >= 0).length;
    const laps = Array.from({ length: r.laps }, (_, i) => `<u style="--x:${pct(i / r.laps)}">${r.laps > 6 ? i + 1 : `Lap ${i + 1}`}</u>`).join('');
    const bestLap = Math.min(...cars.map((c) => c.bestLap || 1e9));
    grid.innerHTML = `<table><thead><tr><th class="who" colspan="2">Finish</th><th class="plot"><div class="axis">${laps}</div></th><th>Time</th><th>Best lap</th><th>Boost<br>saved</th><th>Pumps<br>cost</th></tr></thead><tbody>${cars.map((c, i) => {
      const a = account(c), me = c.human >= 0, w = aw.get(c.i);
      const time = c.dnf ? 'no finish' : i === 0 ? clock(c.finishTime) : lead.finished ? `+${(c.finishTime - lead.finishTime).toFixed(2)}` : clock(c.finishTime);
      return `<tr class="${me ? 'me' : 'ai'}"${me ? ` style="--pc:${PLAYER_COLORS[c.human]}"` : ''} data-car="${c.i}"><th class="pos" scope="row">${i + 1}</th>
        <td class="who">${me ? `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SHAPE_SVG[PLAYER_SHAPES[c.human]]}"/></svg>` : ''}<b>${esc(c.name)}</b><span>${CARS[c.id].name}</span>${w ? `<em><b>${w.name}</b> ${w.note}</em>` : ''}</td>
        <td class="plot"><div class="ribbon">${ribbonHTML(c, total, r.track)}<output></output></div></td>
        <td class="time">${time}</td><td${c.bestLap === bestLap ? ' class="best"' : ''}>${clock(c.bestLap)}</td><td class="won">${n1(a.won)} s</td><td class="lost">${n1(a.lost)} s</td></tr>`;
    }).join('')}</tbody></table><i class="cross" hidden></i>`;
    grid.dataset.humans = humans; rows = [...grid.querySelectorAll('tbody tr')].map((tr) => ({ car: r.cars[Number(tr.dataset.car)], box: tr.querySelector('.ribbon'), out: tr.querySelector('output') }));
  }

  // One crosshair through all ribbons: the same place on the road, everybody's fuel.
  function hover(e) {
    if (!rows.length) return; const cross = grid.querySelector('.cross'), box = rows[0].box.getBoundingClientRect(), x = (e.clientX - box.left) / box.width, on = x >= 0 && x <= 1 && e.type !== 'pointerleave';
    cross.hidden = !on; grid.classList.toggle('probing', on); if (!on) return;
    const g = grid.getBoundingClientRect(), last = rows[rows.length - 1].box.getBoundingClientRect(); cross.style.cssText = `left:${e.clientX - g.left}px;top:${box.top - g.top}px;height:${last.bottom - box.top}px`;
    for (const r of rows) { const f = fuelAt(r.car, total, x); r.out.textContent = f === null ? '' : `${Math.round(f)} L`; r.out.style.setProperty('--x', pct(x)); r.out.classList.toggle('flip', x > 0.85); }
  }
  grid.addEventListener('pointermove', hover); grid.addEventListener('pointerleave', hover);
  return { open, again, votes(n, of) { $('.votes').textContent = n ? `${n} of ${of} phones want another race` : ''; } };
}
