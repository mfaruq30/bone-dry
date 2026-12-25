// The steering wheel under the left thumb: welded pipe rim, tape grips, player shape on the hub. It turns with the
// thumb, and a slotted rail appears where the thumb landed to show how much lock is left.
import { plate, inkCanvas, MAT } from './metal.js';
import { drawShape } from './art.js';

// these parts are lit from the front (the light layer adds the sun), so their paint starts darker than the wall's
const dim = (c) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.74).toString(16).padStart(2, '0')).join('');
const LOCK = 105;                                                   // degrees at full lock

export function createWheel() {
  const el = document.createElement('div'); el.className = 'wheel';
  const spin = document.createElement('canvas'), shade = document.createElement('canvas'), rail = document.createElement('div'); rail.className = 'rail'; rail.innerHTML = '<i></i><b></b>'; el.append(spin, shade);
  const knob = rail.querySelector('b'); let angle = 0, vel = 0;

  function layout(R, dpr, color, shape) {
    const C = R + 8, size = C * 2, rim = Math.max(20, R * 0.17), hub = R * 0.34; el.style.width = el.style.height = `${R * 2}px`;
    for (const c of [spin, shade]) c.style.cssText = `left:-8px;top:-8px;width:${size}px;height:${size}px`;
    spin.width = spin.height = Math.round(size * dpr); const g = spin.getContext('2d'), part = document.createElement('canvas'), light = [0, -0.12, 1];
    const put = (spec) => { plate(part, size, size, dpr, { light, shadow: 0, fade: 0, ...spec }); g.drawImage(part, 0, 0); };
    const arc = (k, a0, a1, c, w = rim) => { k.strokeStyle = c; k.lineWidth = w; k.beginPath(); k.arc(C, C, R - rim / 2, a0 - Math.PI / 2, a1 - Math.PI / 2); k.stroke(); };
    for (const [i, a] of [-1.72, 1.72, Math.PI].entries()) {        // spokes: flat bar with drilled holes, bolted to the hub
      const ux = Math.sin(a), uy = -Math.cos(a), vx = -uy, vy = ux, r0 = hub * 0.6, r1 = R - rim * 0.6, w0 = R * 0.135, w1 = R * 0.085, at = (r, w) => [C + ux * r + vx * w, C + uy * r + vy * w];
      put({ poly: [at(r0, -w0), at(r1, -w1), at(r1, w1), at(r0, w0)], mat: MAT.steel, color: '#cfc8ba', bevel: 3, depth: 3, wear: 0.75, seed: 11 + i * 4, ink: inkCanvas(size, size, dpr, (k) => { k.fillStyle = '#0d0906'; for (const m of [0.47, 0.62, 0.75]) { k.beginPath(); k.arc(C + ux * R * m, C + uy * R * m, R * (0.062 - m * 0.022), 0, 7); k.fill(); } }) });
    }
    put({ ring: [C, C, R - rim, R], mat: MAT.iron, color: '#5f574d', bevel: rim * 0.5, depth: rim * 0.62, dent: 0.3, wear: 0.6, grime: 0.5, seed: 21, ink: inkCanvas(size, size, dpr, (k) => {
      for (const side of [-1, 1]) for (let i = 0; i < 9; i++) { const a = side * (0.62 + i * 0.115); arc(k, a - 0.052, a + 0.052, i % 2 ? '#2a1d13' : '#3a281a'); }          // tape grips at ten and two
      arc(k, -0.20, 0.20, '#17110c'); arc(k, -0.155, 0.155, dim(color)); }), inkWear: 0.4 });
    put({ ring: [C, C, 0, hub], mat: MAT.iron, color: '#4a443c', bevel: 7, depth: 6, seed: 5, bolts: Array.from({ length: 6 }, (_, i) => { const a = i / 6 * Math.PI * 2 + 0.52; return [C + Math.cos(a) * hub * 0.84, C + Math.sin(a) * hub * 0.84, R * 0.026]; }) });
    put({ ring: [C, C, 0, hub * 0.70], mat: MAT.enamel, color: dim(color), bevel: 5, depth: 5, dent: 0.2, wear: 0.5, grime: 0.3, seed: 9, inkWear: 0.2, ink: inkCanvas(size, size, dpr, (k) => { k.fillStyle = '#17110c'; drawShape(k, shape, C, C, hub * 0.36); }) });
    // the sun does not turn with the wheel: a fixed layer adds light at the top left and shade at the bottom right
    shade.width = shade.height = Math.round(size * dpr); const h = shade.getContext('2d'); h.scale(dpr, dpr);
    const band = (r0, r1) => { h.beginPath(); h.arc(C, C, r1, 0, 7); h.arc(C, C, Math.max(0.01, r0), 7, 0, true); h.closePath(); };
    const lit = h.createLinearGradient(C - R * 0.7, C - R * 0.8, C + R * 0.7, C + R * 0.8); lit.addColorStop(0, 'rgba(255,226,178,.42)'); lit.addColorStop(0.42, 'rgba(255,226,178,0)'); lit.addColorStop(0.58, 'rgba(8,4,0,0)'); lit.addColorStop(1, 'rgba(8,4,0,.62)');
    h.fillStyle = lit; band(R - rim, R); h.fill('evenodd'); band(0, hub); h.fill();
    h.lineWidth = rim * 0.16; h.strokeStyle = 'rgba(255,240,210,.34)'; h.beginPath(); h.arc(C, C, R - rim * 0.36, Math.PI * 1.02, Math.PI * 1.62); h.stroke();
  }
  /** `hint` is { x, y, ox } of a pretend thumb that shows a new player what to do. */
  function draw(dt, state, hint) {
    const want = state.steer * LOCK;                                 // held: follow the thumb exactly. Let go: spring back with a little life
    if (state.thumb) { vel = (want - angle) / Math.max(dt, 0.008) * 0.25; angle += (want - angle) * (1 - Math.exp(-dt / 0.022)); }
    else { vel += ((want - angle) * 420 - vel * 24) * Math.min(dt, 0.03); angle += vel * Math.min(dt, 0.03); }
    spin.style.transform = `rotate(${angle.toFixed(2)}deg)`;
    const t = state.thumb ?? hint; rail.classList.toggle('on', !!t);
    if (t) { rail.style.width = `${state.range * 2}px`; rail.style.transform = `translate(${t.ox - state.range}px,${t.y}px)`; knob.style.transform = `translateX(${(t.x - t.ox).toFixed(1)}px)`; rail.classList.toggle('lock', Math.abs(state.steer) > 0.985); }
  }
  return { el, rail, layout, draw };
}
