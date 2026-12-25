// The BONE DRY logotype: letters cut from steel plate that hold fuel like a tank. The fuel drains out until a puddle is left,
// and the O is the gauge that shows it. Drawn for this game; no font is involved.

// Letter polygons on a 100-unit cap height, with stencil bridges between the parts.
const L = {
  B: [74, [[0, 0], [24, 0], [24, 100], [0, 100]], [[30, 0], [60, 0], [74, 14], [74, 40], [65, 50], [74, 60], [74, 86], [60, 100], [30, 100], [30, 79], [46, 79], [50, 75], [50, 65], [46, 61], [30, 61], [30, 39], [46, 39], [50, 35], [50, 25], [46, 21], [30, 21]]],
  N: [80, [[0, 0], [24, 0], [24, 100], [0, 100]], [[30, 2], [50, 54], [50, 98], [30, 46]], [[56, 0], [80, 0], [80, 100], [56, 100]]],
  E: [64, [[0, 0], [24, 0], [24, 100], [0, 100]], [[30, 0], [64, 0], [64, 21], [30, 21]], [[30, 39], [56, 39], [56, 61], [30, 61]], [[30, 79], [64, 79], [64, 100], [30, 100]]],
  D: [80, [[0, 0], [24, 0], [24, 100], [0, 100]], [[30, 0], [60, 0], [80, 20], [80, 80], [60, 100], [30, 100], [30, 79], [49, 79], [55, 73], [55, 27], [49, 21], [30, 21]]],
  R: [80, [[0, 0], [24, 0], [24, 100], [0, 100]], [[30, 0], [62, 0], [77, 15], [77, 45], [64, 58], [30, 58], [30, 38], [47, 38], [52, 34], [52, 25], [47, 21], [30, 21]], [[32, 64], [60, 64], [80, 100], [52, 100]]],
  Y: [84, [[0, 0], [27, 0], [39, 34], [39, 58], [26, 58]], [[84, 0], [57, 0], [45, 34], [45, 58], [58, 58]], [[30, 64], [54, 64], [54, 100], [30, 100]]],
};
const W = 356, TOP = 100, GAP = 12, BIG = W / (80 + 80 + 84 + 20), H = TOP + GAP + 100 * BIG;
const OX = 74 + 10 + 50;                                     // centre of the O
const pt = (n) => Math.round(n * 100) / 100;

function word(str, x, y, k, gap, skip) {
  let d = '';
  for (const ch of str) {
    if (ch === skip) { x += (100 + gap) * k; continue; }
    const [w, ...polys] = L[ch];
    for (const p of polys) d += `M${p.map(([a, b]) => `${pt(x + a * k)} ${pt(y + b * k)}`).join('L')}Z`;
    x += (w + gap) * k;
  }
  return d;
}
// The O: two half rings, bridged top and bottom.
function ringD() {
  const half = (s) => { const a = [], R = 50, r = 29; for (let i = 0; i <= 14; i++) { const t = (0.075 + 0.85 * i / 14) * Math.PI; a.push([OX + s * Math.sin(t) * R, 50 - Math.cos(t) * R]); } for (let i = 14; i >= 0; i--) { const t = (0.12 + 0.76 * i / 14) * Math.PI; a.push([OX + s * Math.sin(t) * r, 50 - Math.cos(t) * r]); } return `M${a.map(([x, y]) => `${pt(x)} ${pt(y)}`).join('L')}Z`; };
  return half(1) + half(-1);
}

let uid = 0;
/** @returns {{ el: HTMLElement, set(level: number): void, update(dt: number): void }} level 1 = full of fuel, 0 = the puddle that is left */
export function createLogo() {
  const id = `logo${uid++}`, letters = word('BONE', 0, 0, 1, 10, 'O') + ringD() + word('DRY', 0, TOP + GAP, BIG, 10);
  let ticks = ''; for (let i = 0; i <= 6; i++) { const a = (150 + 40 * i) * Math.PI / 180; ticks += `M${pt(OX + Math.cos(a) * 25)} ${pt(50 + Math.sin(a) * 25)}L${pt(OX + Math.cos(a) * (i % 3 ? 21 : 18))} ${pt(50 + Math.sin(a) * (i % 3 ? 21 : 18))}`; }
  const box = document.createElement('div'), view = `viewBox="-14 -12 ${W + 34} ${pt(H + 34)}"`; box.className = 'logo';
  // The steel behind the letters never changes, so it sits in its own layer and is painted once.
  box.innerHTML = `<svg ${view} aria-hidden="true"><g fill="#14100C" stroke="#14100C" stroke-width="15" stroke-miterlimit="3">${Array.from({ length: 28 }, (_, i) => `<path d="${letters}" transform="translate(${pt(9 - i / 3)} ${pt(11 - i * 11 / 27)})"/>`).join('')}</g>
  <path d="M${28 * BIG} ${TOP + GAP + 24}h${28 * BIG}v${58 * BIG}h${-28 * BIG}Z" fill="#14100C"/><circle cx="${OX}" cy="50" r="30" fill="#14100C"/></svg>
  <svg ${view} role="img" aria-label="Bone Dry">
  <defs><clipPath id="${id}c"><path d="${letters}"/></clipPath><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6ECD2"/><stop offset="1" stop-color="#CDBB93"/></linearGradient>
  <linearGradient id="${id}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFC24A"/><stop offset="1" stop-color="#E07A10"/></linearGradient></defs>
  <path d="${letters}" fill="url(#${id}g)"/>
  <g clip-path="url(#${id}c)"><path class="logo-back" fill="#B85A0C"/><path class="logo-fuel" fill="url(#${id}f)"/><path class="logo-line" fill="none" stroke="#FFF0BE" stroke-width="3.4"/>
  <path d="${CRACKS}" fill="none" stroke="#6E5A3C" stroke-width="1.3" opacity=".8"/></g>
  <path d="${ticks}" stroke="#EADFC4" stroke-width="2.6"/>
  <g class="logo-needle"><path d="M-7 -2.6L21 0L-7 2.6Z" fill="#E4472B"/></g><circle cx="${OX}" cy="50" r="5.4" fill="#EADFC4"/><circle cx="${OX}" cy="50" r="2.2" fill="#14100C"/></svg>`;
  const el = box, fuel = el.querySelector('.logo-fuel'), back = el.querySelector('.logo-back'), line = el.querySelector('.logo-line'), needle = el.querySelector('.logo-needle');
  let level = 1, shown = 1, vel = 0, t = 0;
  const wave = (y, amp, ph, close) => { let d = ''; for (let i = 0; i <= 24; i++) { const x = -14 + (W + 28) * i / 24; d += `${i ? 'L' : 'M'}${pt(x)} ${pt(y + Math.sin(x * 0.021 + ph) * amp + Math.sin(x * 0.05 - ph * 1.6) * amp * 0.4)}`; } return close ? `${d}V${H + 12}H-14Z` : d; };
  return {
    el,
    set(v) { level = v; },
    update(dt) {
      t += dt; const go = level - shown; vel += (go * 9 - vel * 5) * dt; shown += vel * dt;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { shown = level; vel = 0; }
      const y = H - 16 - (H - 4) * Math.max(0, shown), amp = 2.6 + Math.min(9, Math.abs(vel) * 26);
      fuel.setAttribute('d', wave(y, amp, t * 1.9, true)); back.setAttribute('d', wave(y - 3.5, amp, t * 1.5 + 2, true)); line.setAttribute('d', wave(y + 1, amp, t * 1.9, false));
      const a = 150 + 240 * Math.max(0, Math.min(1, shown)) + Math.sin(t * 23) * Math.min(3, Math.abs(vel) * 9);
      needle.setAttribute('transform', `translate(${OX} 50) rotate(${pt(a)})`);
    },
  };
}
// Hairline cracks in the dry letters.
const CRACKS = `M${pt(20 * BIG)} ${TOP + GAP}l6 22l-9 14l8 19l-5 12M${pt(118 * BIG)} ${TOP + GAP + 4}l-8 17l7 15l-10 13M${pt(212 * BIG)} ${TOP + GAP + 8}l9 18l-4 16l10 14l-3 12M${pt(150 * BIG)} ${TOP + GAP + 90}l10 -14l-3 -13l9 -10M12 0l5 16l-7 10l6 15M300 0l-6 13l8 12l-5 11M226 100l-4 -18l7 -11l-5 -14`;
