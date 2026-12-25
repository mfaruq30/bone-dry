// The hero of the phone: a porthole into your own tank. The fuel sloshes with the car, bubbles when it burns, pours in
// at the pump, and carries two painted marks: how much you need to reach the next pump, and to finish the race.
import { plate, inkCanvas, MAT } from './metal.js';

const BONE = '#f3e7cb', DARK = '#120c07', STENCIL = "'Bone Stencil'", PLATE = "'Bone Plate'";
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export function createTank() {
  const el = document.createElement('div'); el.className = 'tank';
  const live = document.createElement('canvas'), face = document.createElement('canvas'); el.append(live, face);
  const g = live.getContext('2d'); let R = 0, r = 0, C = 0, dpr = 1, back = null, glare = null, t = 0;
  const s = { f: 1, shown: 1, ghost: 1, ghostHold: 0, tilt: 0, tiltV: 0, chop: 0, heat: 0, pour: 0, warn: 0, litres: 0, grow: 1 };
  const bubbles = Array.from({ length: 26 }, () => ({ x: 0, y: 2, r: 1, v: 0 }));

  function layout(radius, ratio) {
    R = radius; dpr = ratio; C = R + 10; const size = C * 2;
    for (const c of [live, face]) c.style.cssText = `left:${-10}px;top:${-10}px;width:${size}px;height:${size}px`;
    live.width = live.height = Math.round(size * dpr);
    const iron = Math.max(9, R * 0.10), enamel = Math.max(17, R * 0.175); r = R - iron - enamel;
    // enamel scale ring: a tick at the height of every eighth, on both sides, so the level can be read against it
    const ring = document.createElement('canvas');
    plate(ring, size, size, dpr, { ring: [C, C, r - 1, R - iron + 2], mat: MAT.enamel, color: '#efe4c8', bevel: 4, depth: 2, dent: 0.12, wear: 0.55, grime: 0.35, shadow: 0, seed: 8, inkWear: 0.12, ink: inkCanvas(size, size, dpr, (k) => {
      k.translate(C, C); k.fillStyle = k.strokeStyle = '#17110c';
      const y = (v) => r * (1 - 2 * v), edge = (v, d) => Math.sqrt(Math.max(0, d * d - y(v) ** 2));
      k.fillStyle = '#c4351b'; k.beginPath(); k.arc(0, 0, R - iron, Math.asin(y(0.2) / (R - iron)), Math.PI - Math.asin(y(0.2) / (R - iron))); k.arc(0, 0, r, Math.PI - Math.asin(y(0.2) / r), Math.asin(y(0.2) / r), true); k.fill(); k.fillStyle = '#17110c';
      for (let i = 1; i < 16; i++) { const v = i / 16, big = i % 4 === 0, x0 = edge(v, r), x1 = edge(v, r + enamel * (big ? 0.95 : i % 2 ? 0.34 : 0.55)); if (v < 0.13 || v > 0.9) continue; for (const q of [-1, 1]) k.fillRect(q > 0 ? x0 : -x1, y(v) - (big ? 2 : 1), x1 - x0, big ? 4 : 2); }
      k.textAlign = 'center'; k.textBaseline = 'middle'; k.font = `${enamel * 0.98}px ${STENCIL}`; k.fillText('F', 0, -r - enamel * 0.42); k.fillStyle = '#efe4c8'; k.fillText('E', 0, r + enamel * 0.52);
    }) });
    plate(face, size, size, dpr, { ring: [C, C, R - iron, R], mat: MAT.iron, color: '#6d655b', bevel: iron * 0.55, depth: 7, dent: 0.2, wear: 0.8, grime: 0.7, seed: 3, bolts: Array.from({ length: 8 }, (_, i) => { const a = (i + 0.5) / 8 * Math.PI * 2; return [C + Math.cos(a) * (R - iron / 2), C + Math.sin(a) * (R - iron / 2), Math.max(2.6, iron * 0.26)]; }) });
    const f = face.getContext('2d'); f.setTransform(1, 0, 0, 1, 0, 0); f.globalCompositeOperation = 'destination-over'; f.drawImage(ring, 0, 0); f.globalCompositeOperation = 'source-over';
    f.setTransform(dpr, 0, 0, dpr, C * dpr, C * dpr);
    f.lineWidth = 5; f.strokeStyle = 'rgba(12,7,3,.55)'; f.beginPath(); f.arc(0, 0, r + 1.5, 0, 7); f.stroke();
    // glass: one hard window reflection and a soft rim
    const w = f.createRadialGradient(0, 0, r * 0.62, 0, 0, r); w.addColorStop(0, 'rgba(0,0,0,0)'); w.addColorStop(1, 'rgba(0,0,0,.55)'); f.fillStyle = w; f.beginPath(); f.arc(0, 0, r, 0, 7); f.fill();
    f.save(); f.beginPath(); f.arc(0, 0, r * 0.93, 0, 7); f.clip(); f.fillStyle = 'rgba(255,244,220,.13)'; f.beginPath(); f.moveTo(-r, -r * 0.10); f.lineTo(-r * 0.10, -r); f.lineTo(r * 0.26, -r); f.lineTo(-r, r * 0.30); f.fill(); f.beginPath(); f.moveTo(-r, r * 0.42); f.lineTo(r * 0.40, -r); f.lineTo(r * 0.48, -r); f.lineTo(-r, r * 0.51); f.fill(); f.restore();
    back = g.createRadialGradient(C, C - r * 0.3, r * 0.1, C, C, r); back.addColorStop(0, '#3a2a1b'); back.addColorStop(1, '#0e0805');
    glare = g.createLinearGradient(0, C - r, 0, C + r); glare.addColorStop(0, '#ffc23a'); glare.addColorStop(0.45, '#f0861a'); glare.addColorStop(1, '#8a2c08');
  }

  /** hud fields f, lt, tk, n1, n2, np, s; `feel` is { steer, speed, boost } from the thumbs, so the fuel moves before the network answers. */
  function draw(dt, hud, feel) {
    if (!R) return;
    t += dt; const pumping = hud.s === 'pump' || hud.s === 'full', low = hud.f < 0.2, dry = hud.s === 'dry' || hud.f <= 0.001;
    s.f = damp(s.f, hud.f, 9, dt); s.heat = damp(s.heat, feel.boost ? 1 : 0, feel.boost ? 8 : 4, dt); s.pour = damp(s.pour, hud.s === 'pump' ? 1 : 0, 9, dt); s.litres = damp(s.litres, hud.lt, 12, dt);
    if (feel.boost) s.ghostHold = 0.5; else s.ghostHold -= dt; if (s.ghost < s.f) s.ghost = s.f; if (s.ghostHold < 0) s.ghost = damp(s.ghost, s.f, 3.5, dt);
    const push = -feel.steer * 0.34 * Math.min(1, feel.speed / 90); s.tiltV += ((push - s.tilt) * 62 - s.tiltV * 4.2) * dt; s.tilt += s.tiltV * dt; s.chop = damp(s.chop, 0.012 + 0.02 * Math.min(1, feel.speed / 160) + 0.02 * s.heat + 0.035 * s.pour, 5, dt);
    s.grow = damp(s.grow, pumping ? 1.07 : 1, 9, dt); el.style.transform = `scale(${s.grow.toFixed(4)})`;

    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, C * 2, C * 2); g.save(); g.beginPath(); g.arc(C, C, r + 2, 0, 7); g.clip(); g.fillStyle = back; g.fillRect(0, 0, C * 2, C * 2);
    g.fillStyle = 'rgba(255,220,170,.05)'; for (let i = -2; i <= 2; i++) g.fillRect(C + i * r * 0.36 - 1.5, 0, 3, C * 2);
    const at = (v) => C + r * (1 - 2 * v), top = (x, v, phase) => at(v) + s.tilt * x + s.chop * r * (Math.sin(x * 0.045 + t * 5.3 + phase) + 0.6 * Math.sin(x * 0.083 - t * 7.9 + phase * 2));
    const body = (v, phase) => { g.beginPath(); g.moveTo(C - r - 4, C + r + 4); for (let x = -r - 4; x <= r + 4; x += 6) g.lineTo(C + x, top(x, v, phase)); g.lineTo(C + r + 4, C + r + 4); g.closePath(); };
    const level = Math.max(0, s.f);
    if (s.ghost - s.f > 0.004) { body(s.ghost, 0); g.fillStyle = `rgba(255,74,16,${0.42 + 0.14 * Math.sin(t * 11)})`; g.fill(); }        // what this boost has cost so far
    if (level > 0.002) {
      g.save(); g.translate(0, -r * 0.035); body(level, 1.7); g.fillStyle = '#ffdc86'; g.fill(); g.restore();
      body(level, 0); g.fillStyle = glare; g.fill(); if (low) { g.fillStyle = `rgba(214,28,8,${0.40 + 0.22 * Math.sin(t * 9.4)})`; g.fill(); }
      g.save(); body(level, 0); g.clip(); g.strokeStyle = 'rgba(255,236,180,.75)'; g.lineWidth = 1.4;
      const rate = 0.12 + 1.1 * s.heat + 1.7 * s.pour;
      for (const b of bubbles) { if (b.y > 1 || b.y < -0.05) { if (Math.random() > rate * dt * 1.6) { b.y = 2; continue; } b.y = 0; b.x = (Math.random() * 2 - 1) * 0.8; b.r = 1.2 + Math.random() * 3.2; b.v = 0.35 + Math.random() * 0.5; } b.y += b.v * dt * (1 + s.heat) / Math.max(0.12, level); if (b.y <= 1) { g.beginPath(); g.arc(C + b.x * r * 0.9 + Math.sin(t * 6 + b.v * 20) * 2, C + r - b.y * level * 2 * r, b.r, 0, 7); g.stroke(); } }
      g.restore();
    }
    if (s.pour > 0.02) { const w = r * 0.13 * s.pour, y1 = top(0, level, 0); g.fillStyle = '#ffb42e'; g.beginPath(); g.moveTo(C - w, C - r - 4); for (let y = C - r; y < y1; y += 8) g.lineTo(C - w * (0.75 + 0.2 * Math.sin(y * 0.13 - t * 26)), y); for (let y = y1; y > C - r; y -= 8) g.lineTo(C + w * (0.75 + 0.2 * Math.sin(y * 0.11 - t * 23)), y); g.lineTo(C + w, C - r - 4); g.fill(); g.fillStyle = 'rgba(255,240,190,.7)'; g.beginPath(); g.ellipse(C, y1, r * 0.42 * s.pour * (1 + 0.12 * Math.sin(t * 19)), r * 0.05, 0, 0, 7); g.fill(); }

    // painted marks on the glass
    const mark = (v, label, right, bad) => {
      const y = at(v), x = Math.sqrt(Math.max(0, r * r - (y - C) ** 2)), h = r * 0.17; g.fillStyle = bad ? '#ff4a26' : BONE; g.strokeStyle = 'rgba(18,10,4,.8)'; g.lineWidth = 2; g.font = `${h * 0.92}px ${PLATE}`; const w = g.measureText(label).width + h * 0.7, a = right ? C + x - w - 3 : C - x + 3;
      g.setLineDash([]); g.beginPath(); if (right) { g.moveTo(a - h * 0.45, y); g.lineTo(a, y - h / 2 - 1); g.lineTo(a + w, y - h / 2 - 1); g.lineTo(a + w, y + h / 2 + 1); g.lineTo(a, y + h / 2 + 1); } else { g.moveTo(a + w + h * 0.45, y); g.lineTo(a + w, y - h / 2 - 1); g.lineTo(a, y - h / 2 - 1); g.lineTo(a, y + h / 2 + 1); g.lineTo(a + w, y + h / 2 + 1); } g.closePath(); g.stroke(); g.fill();
      g.fillRect(right ? a - r * 0.62 : a + w, y - 1.2, r * 0.62, 2.4); g.fillStyle = DARK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, a + w / 2, y + h * 0.05);
    };
    if (!pumping && hud.s !== 'fin' && hud.n1 != null && hud.n1 < 0.97) mark(Math.max(0.09, hud.n1), 'PUMP', true, hud.f < hud.n1);
    if (hud.s !== 'fin' && hud.n2 != null && hud.n2 <= 1) mark(Math.min(0.93, Math.max(0.09, hud.n2)), 'FINISH', false, false);

    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'; const n = dry ? 'DRY' : String(Math.round(s.litres)), big = r * (pumping ? 0.74 : dry ? 0.56 : 0.64);
    g.font = `${big}px ${STENCIL}`; g.lineWidth = r * 0.10; g.strokeStyle = 'rgba(18,10,4,.82)'; g.strokeText(n, C, C + r * 0.05); g.fillStyle = dry && t % 0.7 > 0.35 ? '#ff4a26' : BONE; g.fillText(n, C, C + r * 0.05);
    const sub = pumping ? `OF ${hud.tk} LITRES` : hud.np != null && hud.s !== 'fin' ? `PUMP ${hud.np >= 1000 ? (hud.np / 1000).toFixed(1) + ' KM' : Math.round(hud.np / 10) * 10 + ' M'}` : 'LITRES';
    g.font = `${r * 0.165}px ${PLATE}`; g.lineWidth = r * 0.07; g.strokeText(sub, C, C + r * 0.47); g.fillStyle = BONE; g.fillText(sub, C, C + r * 0.47); g.restore();
  }
  return { el, layout, draw, splash(v) { s.tiltV += (Math.random() < 0.5 ? -1 : 1) * v; s.chop += 0.05; }, reset(f, lt) { s.f = s.ghost = f; s.litres = lt; } };
}
