// Everything the players read while driving, on one 2D canvas above the 3D view.
// Signs, plates and digits are baked to offscreen canvases when the layout changes; a frame only blits them and writes numbers.
import { AI_COLORS, PLAYER_COLORS, PLAYER_SHAPES } from '../config.js';
import { labelsFor } from '../input/mapping.js';
import { createCoach, setTips, tips } from './coach.js';
import { bakeGauge, drawGauge } from './gauge.js';
import { bakeDot, bakeMap } from './minimap.js';
import { C, DISPLAY, LABEL, clock, hazard, itemIcon, loadFonts, makeCanvas, ordinal, paintPlate, paintStroke, pumpIcon, shapePath, textures, warmUp } from './paint.js';
import { bakeTag, drawTags } from './tags.js';
import { drawCap, drawLine, forgetWidths, lineWidth, wide } from './words.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), clamp01 = (x) => clamp(x, 0, 1);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const easeOut = (t) => 1 - (1 - clamp01(t)) ** 3, back = (t) => { const x = clamp01(t) - 1; return 1 + 2.4 * x ** 3 + 1.4 * x * x; };
const INTS = Array.from({ length: 1000 }, (_, i) => String(i)), num = (v) => INTS[clamp(Math.round(v), 0, 999)];
const LITRES = Array.from({ length: 200 }, (_, i) => `${i} L`), METRES = Array.from({ length: 320 }, (_, i) => `${i * 10} m`);
const TONE = { info: C.bone, good: '#BFD66A', warn: C.fuel, bad: '#FF7350' };
const ITEM_NAME = { oil: 'OIL SLICK', harpoon: 'SIPHON HARPOON', ether: 'ETHER FLASK' };
const ROCKET = { perfect: ['PERFECT LAUNCH', 'good'], good: ['GOOD LAUNCH', 'good'], ok: ['LATE LAUNCH', 'info'], flooded: ['ENGINE FLOODED', 'bad'] };
const NOTE_LIFE = 2.1, SPLASH_LIFE = 3.2, BANNER_LIFE = 2.8, GO_LIFE = 0.9;
const REV_W = 440, REV_S = 140;                               // rev meter: width and layout px per second
const LANE_H = 86;                                            // height of the message lane at the top of a view, layout px

const slotState = () => ({ fuel: -1, from: 0, heat: 0, pos: 0, posT: 9, pump: 0, pumpBase: 0, tier: 0, tierT: 9, item: null, itemT: 9, wrong: 0, jolt: 0, banner: 9, finish: -1, tip: null, laneFull: false, hands: false,
  splash: { t: 9, title: '', time: '', extra: '', tone: 'info' }, notes: [0, 1].map(() => ({ t: 9, text: '', tone: 'info', topic: '' })) });

/**
 * @param {HTMLCanvasElement} canvas covers the window, above the WebGL canvas
 * @returns {{ draw(race: object, views: object[], dt: number): void, resize(): void, reset(): void, clear(): void, note(slot: number, text: string, tone?: string): void, handle(event: object, race: object): void }}
 * views: [{ rect: [x, y, w, h], car, source?, camera?, focus? }]; `source` ('kb1', 'pad0', 'phone'...) names the right keys and switches the first-lap
 * prompts on, `camera` (after the view was rendered) and `focus` put name tags over the other players' cars.
 */
export function createHud(canvas) {
  const g = canvas.getContext('2d');
  const states = [slotState(), slotState(), slotState(), slotState()];
  let dpr = 1, W = 0, H = 0, lay = null, layKey = '', now = 0, warAt = -1, warText = '', warTone = 'info';
  const gs = { fuel: 0, from: 0, next: 0, finish: null, heat: 0, warn: 0, boosting: false, speed: '0', litres: '0 L', shake: 0, point: null, beat: 0 };
  const coach = createCoach(), coachView = { auto: false, blocked: false }, PUMP_HEAD = [''], LET_GO = ['Let go of ', { key: 'brake' }, ' to leave.'], GAS_OUT = [{ key: 'gas' }, ' to leave.'], HIT_GAS = ['HOLD ', { key: 'gas' }, ' FOR GAS'], REV = ['HOLD ', { key: 'gas' }];
  let shared2 = false, lastDraw = -9;                         // shared2: two players on one keyboard, so their gas holds itself

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = canvas.width = Math.round((canvas.clientWidth || window.innerWidth) * dpr); H = canvas.height = Math.round((canvas.clientHeight || window.innerHeight) * dpr);
    layKey = '';
  }

  // ---------- baking ----------

  const text = (c, s, x, y, font, color, align = 'left') => { c.font = font; c.fillStyle = color; c.textAlign = align; c.fillText(s, x, y); };
  const disp = (px) => `800 ${Math.round(px)}px ${DISPLAY}`, lab = (px, w = 800) => `${w} ${Math.round(px)}px ${LABEL}`;

  function bakePlace(k, right, slot) {
    const w = 236, h = 88, band = 40, color = PLAYER_COLORS[slot], bx = right ? w - band : 0;
    const poly = right ? [[16, 0], [w, 0], [w, h], [0, h]] : [[0, 0], [w - 16, 0], [w, h], [0, h]];
    return paintPlate((w + 4) * k, (h + 4) * k, k, { paint: '#241E19', poly, seed: 31 + slot, wear: 0.42, chips: 0.25, bolts: [[right ? 26 : w - 26, 13]], drips: false, art(p) {
      p.scale(k, k); p.fillStyle = color; p.fillRect(bx, 0, band, h); p.fillStyle = C.ink; p.fillRect(right ? bx - 3 : band, 0, 3, h);
      p.save(); p.translate(bx + band / 2, 28); shapePath(p, PLAYER_SHAPES[slot], 11); p.fill(); p.restore();
      text(p, `P${slot + 1}`, bx + band / 2, 71, disp(27), C.ink, 'center');
    } });
  }

  function bakeItem(k, item) {
    const s = 66;
    return paintPlate((s + 4) * k, (s + 4) * k, k, { paint: item ? C.bone : '#2A241E', cut: [10, 10, 10, 10], seed: 9, wear: item ? 0.35 : 0.6, bolts: false, art(p) {
      p.scale(k, k);
      if (item) { p.translate(s / 2, s / 2); itemIcon(p, item, 50); } else { p.strokeStyle = 'rgba(234,223,196,.3)'; p.lineWidth = 2; p.setLineDash([9, 6]); p.strokeRect(14, 14, s - 28, s - 28); }
    } });
  }

  function bakeWord(k, word, size, color) {
    const t = makeCanvas(4, 4).getContext('2d'); t.font = disp(size * k); const tw = t.measureText(word).width, w = tw + size * 0.5 * k, h = size * 1.12 * k, c = makeCanvas(w, h), p = c.getContext('2d'), y = size * 0.9 * k, x = w / 2;
    p.font = disp(size * k); p.textAlign = 'center'; p.lineJoin = 'round';
    p.strokeStyle = C.ink; p.fillStyle = C.ink; p.lineWidth = size * 0.11 * k; for (let i = 0; i <= 5; i++) { p.strokeText(word, x + i * k * size * 0.006, y + i * k * size * 0.01); }
    const m = makeCanvas(w, h), q = m.getContext('2d'); q.font = p.font; q.textAlign = 'center'; q.fillStyle = color; q.fillText(word, x, y);
    q.globalCompositeOperation = 'destination-out'; const pt = q.createPattern(textures().chipsFew, 'repeat'); pt.setTransform(new DOMMatrix([k * 1.2, 0, 0, k * 1.2, 40, 9])); q.globalAlpha = 0.45; q.fillStyle = pt; q.fillRect(0, 0, w, h);
    p.drawImage(m, 0, 0);
    return c;
  }

  function bakeWrong(k) {
    const w = 300, h = 132;
    return paintPlate((w + 4) * k, (h + 4) * k, k, { paint: C.red, cut: [18, 18, 18, 18], keyline: C.bone, seed: 61, wear: 0.55, chips: 0.45, art(p) {
      p.scale(k, k); p.strokeStyle = C.bone; p.lineWidth = 13; p.beginPath(); p.moveTo(88, 104); p.lineTo(88, 60); p.arc(65, 60, 23, 0, Math.PI, true); p.lineTo(42, 78); p.stroke();
      p.fillStyle = C.bone; p.beginPath(); p.moveTo(18, 76); p.lineTo(66, 76); p.lineTo(42, 106); p.closePath(); p.fill();
      text(p, 'WRONG', 116, 64, disp(56), C.bone); text(p, 'WAY', 116, 112, disp(56), C.bone);
    } });
  }

  function bakeBanner(k, word) {
    const w = 460, h = 92, c = makeCanvas(w * k, h * k), p = c.getContext('2d'); p.scale(k, k);
    p.fillStyle = C.ink; p.beginPath(); p.moveTo(14, 0); p.lineTo(w, 0); p.lineTo(w - 14, h); p.lineTo(0, h); p.closePath(); p.fill(); p.save(); p.clip();
    hazard(p, 0, 0, w, 13, 13); hazard(p, 0, h - 13, w, 13, 13); p.restore();
    text(p, word, w / 2, 70, disp(66), C.bone, 'center');
    return c;
  }

  function bakeRev(k) {
    const w = REV_W, h = 78;                               // 3 seconds, left to right; the bright band is one second before GO
    return paintPlate((w + 4) * k, (h + 4) * k, k, { paint: '#241E19', cut: [8, 8, 8, 8], seed: 71, wear: 0.4, bolts: false, art(p) {
      p.scale(k, k); const X = (t) => 10 + (t + 3) * REV_S, y = 44, b = 22;
      hazard(p, X(-3), y, X(-1.75) - X(-3), b, 6, '#8E2414', '#3A120B'); p.fillStyle = '#4A4036'; p.fillRect(X(-1.75), y, X(0) - X(-1.75), b);
      p.fillStyle = '#8D7B3F'; p.fillRect(X(-1.45), y, 0.9 * REV_S, b); p.fillStyle = C.fuel; p.fillRect(X(-1.15), y - 4, 0.3 * REV_S, b + 8);
      text(p, 'TOO EARLY', X(-3) + 2, 30, lab(21, 700), '#FF9C82'); text(p, 'GO', X(0) - 2, 30, lab(22), C.bone, 'right');
    } });
  }

  function bakeChevron(k, color, edge) {
    const c = makeCanvas(38 * k, 44 * k), p = c.getContext('2d'); p.scale(k, k); p.beginPath(); p.moveTo(5, 4); p.lineTo(19, 4); p.lineTo(34, 22); p.lineTo(19, 40); p.lineTo(5, 40); p.lineTo(19, 22); p.closePath();
    p.lineJoin = 'round'; p.strokeStyle = C.ink; p.lineWidth = 6; p.stroke(); p.fillStyle = color; p.fill(); if (edge) { p.strokeStyle = edge; p.lineWidth = 1.6; p.stroke(); }
    return c;
  }

  function bakeEdgeGlow(w, h) {                            // red heat at the borders of an empty car's view, baked small and stretched
    const c = makeCanvas(w / 6, h / 6), p = c.getContext('2d'), cw = c.width, ch = c.height, d = Math.min(cw, ch) * 0.2;
    for (const [x0, y0, x1, y1, x, y, ww, hh] of [[0, 0, d, 0, 0, 0, d, ch], [cw, 0, cw - d, 0, cw - d, 0, d, ch], [0, 0, 0, d, 0, 0, cw, d], [0, ch, 0, ch - d, 0, ch - d, cw, d]]) { const gr = p.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(190,30,10,.42)'); gr.addColorStop(1, 'rgba(190,30,10,0)'); p.fillStyle = gr; p.fillRect(x, y, ww, hh); }
    return c;
  }

  function build(race, views) {
    const byScale = new Map();                             // views of equal size share their sprites
    const shared = (k, R) => {
      const key = `${k.toFixed(3)}`; let s = byScale.get(key); if (s) return s;
      s = { gauge: bakeGauge(R * k), chip: paintPlate(162 * k, 50 * k, k, { paint: '#241E19', cut: [4, 12, 4, 12], seed: 41, wear: 0.4, bolts: false }), chipLow: paintPlate(162 * k, 50 * k, k, { paint: '#A92A15', cut: [4, 12, 4, 12], seed: 42, wear: 0.5, bolts: false }),
        items: { none: bakeItem(k, null), oil: bakeItem(k, 'oil'), harpoon: bakeItem(k, 'harpoon'), ether: bakeItem(k, 'ether') },
        strip: paintStroke(268 * k, 38 * k, k, 3), time: paintStroke(170 * k, 38 * k, k, 5), note: paintStroke(430 * k, 48 * k, k, 8), lane: paintStroke(640 * k, LANE_H * k, k, 21, 'rgba(20,16,12,.84)'), splash: paintStroke(400 * k, 104 * k, k, 12, 'rgba(20,16,12,.9)'), big: paintStroke(520 * k, 170 * k, k, 15, 'rgba(20,16,12,.9)'),
        count: ['GO', '1', '2', '3'].map((n, i) => bakeWord(k, n, i ? 190 : 170, i ? C.bone : C.fuel)), rev: bakeRev(k), wrong: bakeWrong(k), banner: bakeBanner(k, 'FINAL LAP'),
        drum: paintPlate(214 * k, 66 * k, k, { paint: '#1A1511', cut: [6, 6, 6, 6], seed: 47, wear: 0.3, bolts: false }), chevOff: bakeChevron(k, '#4D443A'), chev1: bakeChevron(k, '#7FE3EE', '#fff'), chev2: bakeChevron(k, C.fuel, '#fff'), arrow: bakeArrow(k), pump: bakePump(k, C.fuel), pumpBone: bakePump(k, C.bone), widths: [], tags: [] };
      s.marks = { next: s.gauge.pump, finish: s.gauge.flag, k: 30 * k };
      for (const c of race.cars) if (c.human >= 0) s.tags[c.human] = bakeTag(k, c.name, c.human);
      g.font = disp(86 * k); for (let i = 0; i <= 9; i++) s.widths.push(g.measureText(String(i)).width / k);
      byScale.set(key, s); return s;
    };
    const n = views.length, list = views.map((v) => {
      const [rx, ry, rw, rh] = v.rect, x = Math.round(rx * W), y = Math.round(ry * H), w = Math.round((rx + rw) * W) - x, h = Math.round((ry + rh) * H) - y;
      const u = clamp(Math.min(0.55 + 0.45 * (h / dpr) / 540, w / dpr / 620), 0.68, 2.6) * dpr, big = n === 1;
      const L = { x, y, w, h, k: u, right: rw < 1 && rx + rw / 2 > 0.5, war: !!v.war, slot: v.war ? -1 : slotOf(v, views) };
      if (v.war) return Object.assign(L, bakeWar(race, L));
      const R = big ? 96 : 86; L.R = R; L.s = shared(u, R); L.place = bakePlace(u, L.right, L.slot); L.edge = bakeEdgeGlow(w, h); L.lane = laneOf(w / u, n);
      return L;
    });
    // The shared map: bottom right alone, on the seam for two, on the cross for four; three players read the war room.
    let map = null;
    const war = views.some((v) => v.war), wide = n === 2 && views[0].rect[2] === 1, mk = clamp(H / dpr / 1080, 0.66, 1.6) * dpr;
    if (!war) {
      const s = Math.round((n === 1 ? 250 : n === 4 ? 196 : 216) * mk), m = bakeMap(race.track, s, mk, { plate: true, pad: 27 });
      map = { m, x: Math.round(n === 1 ? W - s - 14 * mk : wide ? W - s - 10 * mk : (W - s) / 2), y: Math.round(n === 4 || wide ? (H - s) / 2 : H - s - (n === 1 ? 14 : 8) * mk), alpha: n === 4 ? 0.88 : 1, ...dots(mk) };
    }
    lay = { list, map, n, mk, humans: race.cars.filter((c) => c.human >= 0).length };
    // The free part of each view's bottom edge, between the item slot and the map.
    for (const L of list) if (!L.war) { const k = L.k, own = 12 + L.R * 2.62 + 158 + 10 + 66 + 12, far = map && map.y + map.m.size > L.y + L.h - 40 * k ? Math.max(0, L.right ? map.x + map.m.size - L.x : L.x + L.w - map.x) + 10 * k : 14 * k; L.free = L.right ? [far, L.w - own * k] : [own * k, L.w - far]; }
  }

  // Where the message lane goes: in the sky beside the place plate, as near the middle as the plate allows, or under it when the view is a narrow column.
  function laneOf(w, n) { const free = w - 278; return free >= 480 ? { w, y: n > 2 ? 10 : 12, max: Math.min(free, 700), beside: true } : { w, y: n <= 2 ? 146 : 106, max: w - 24, beside: false }; }

  const dots = (k) => ({ human: PLAYER_COLORS.map((c, i) => bakeDot(7.6 * k, c, PLAYER_SHAPES[i])), ai: AI_COLORS.map((c) => bakeDot(4.2 * k, c, 'circle')) });
  const slotOf = (v, views) => (v.car.human >= 0 ? v.car.human : views.indexOf(v));

  function bakeArrow(k) { const c = makeCanvas(30 * k, 30 * k), p = c.getContext('2d'); p.scale(k, k); p.fillStyle = C.bone; p.beginPath(); p.moveTo(15, 2); p.lineTo(27, 17); p.lineTo(19, 17); p.lineTo(19, 28); p.lineTo(11, 28); p.lineTo(11, 17); p.lineTo(3, 17); p.closePath(); p.fill(); return c; }
  function bakePump(k, color) { const c = makeCanvas(28 * k, 28 * k), p = c.getContext('2d'); p.translate(14 * k, 14 * k); pumpIcon(p, 24 * k, color); return c; }

  function bakeWar(race, L) {
    const k = L.k, w = L.w / k, h = L.h / k, ev = 46, ms = Math.min(h - ev - 22, w * 0.52), board = makeCanvas(L.w, L.h), p = board.getContext('2d');
    p.drawImage(paintPlate(L.w + 4 * k, L.h + 4 * k, k, { paint: '#2B2621', cut: [0, 0, 0, 0], seed: 88, wear: 0.5, chips: 0.3, bolts: [[13, 13], [w - 13, 13], [w - 13, h - 13], [13, h - 13]] }), 0, 0);
    p.save(); p.globalAlpha = 0.07; p.translate(ms * 0.52 * k, ms * 0.6 * k); p.rotate(-0.24); text(p, 'WAR ROOM', 0, 0, disp(118 * k), C.bone, 'center'); p.restore();
    const m = bakeMap(race.track, Math.round(ms * k), k, { pad: 24 }); p.drawImage(m.canvas, 6 * k, 8 * k);
    p.fillStyle = 'rgba(10,7,5,.75)'; p.fillRect(0, (h - ev) * k, L.w, ev * k); hazard(p, 0, (h - ev - 6) * k, L.w, 6 * k, 9 * k);
    return { board, m, ms, ev, live: makeCanvas(L.w, L.h), ...dots(k) };
  }

  // ---------- per frame ----------

  const wide100 = (str) => wide(str) * 100;

  const blit = (s, x, y) => g.drawImage(s, Math.round(x), Math.round(y));
  function pop(s, cx, cy, scale, rot = 0) { g.save(); g.translate(cx, cy); if (rot) g.rotate(rot); g.scale(scale, scale); g.drawImage(s, -s.width / 2, -s.height / 2); g.restore(); }

  function drawView(L, v, race, dt) {
    const car = v.car, S = states[L.slot], k = L.k, s = L.s, right = L.right, tank = car.tank, frac = car.fuel / tank;
    // Pumps are easy to drive past: say which side, early enough to move over.
    if (!car.finished && !car.pumping && car.station < 0 && car.fuel < car.needFinish && car.nextPump.dist > 40 && car.nextPump.dist < 170 && !S.notes.some((n) => n.topic === 'side' && n.t < NOTE_LIFE)) note(L.slot, 'PUMP ON YOUR LEFT. BRAKE TO FILL', 'warn', 'side');
    // smoothed state
    if (S.fuel < 0) S.fuel = frac;
    S.fuel = damp(S.fuel, frac, car.pumping ? 30 : 14, dt);
    const burning = car.boosting && car.boostKind === 'fuel';
    if (burning) { if (S.from < S.fuel) S.from = S.fuel; } else S.from = S.from > S.fuel + 0.003 ? damp(S.from, S.fuel, 5, dt) : 0;
    S.heat = damp(S.heat, burning ? 0.4 + 0.6 * clamp01(car.hold / 4) : 0, burning ? 10 : 5, dt);
    if (car.pos !== S.pos) { S.pos = car.pos; S.posT = S.posT > 8 ? 1 : 0; } S.posT += dt;
    if (car.driftTier !== S.tier) { if (car.driftTier > S.tier) S.tierT = 0; S.tier = car.driftTier; } S.tierT += dt;
    if (car.item !== S.item) { S.item = car.item; S.itemT = 0; } S.itemT += dt;
    if (car.pumping && S.pump < 0.02) S.pumpBase = car.fuel;
    S.pump = damp(S.pump, car.pumping ? 1 : 0, car.pumping ? 9 : 12, dt); if (!car.pumping && S.pump < 0.01) S.pump = 0;
    S.wrong = damp(S.wrong, car.wrongWay && !car.finished ? 1 : 0, 12, dt); S.jolt *= Math.exp(-7 * dt); S.banner += dt;

    const empty = car.limping || car.fuel <= 0, low = !car.pumping && (empty || frac < 0.2 || car.fuel < car.needNext), racing = race.time >= 0 && !car.finished;
    const pulse = 0.5 + 0.5 * Math.sin(now * Math.PI * 3);           // 1.5 Hz
    g.save(); g.beginPath(); g.rect(L.x, L.y, L.w, L.h); g.clip(); g.translate(L.x, L.y); g.textBaseline = 'alphabetic';
    if (empty && racing) { g.globalAlpha = 0.45 + 0.55 * pulse; g.drawImage(L.edge, 0, 0, L.w, L.h); g.globalAlpha = 1; }

    const R = L.R * k, gx = right ? L.w - (12 + L.R * 1.3) * k : (12 + L.R * 1.3) * k, gy = L.h - (10 + L.R * 1.03) * k;
    if (v.camera && v.focus && lay.humans > 1) drawTags(g, L, v.camera, car, race, s.tags, between(car, v.focus), L.free);
    drawPlace(L, S, car, race);
    if (car.station >= 0) for (const n of S.notes) if (n.topic === 'fuel' && n.tone !== 'good') n.t = NOTE_LIFE;            // beside a pump the lane says what to do about it
    const filled = racing && car.station >= 0 && !car.pumping && car.speed < 3 && car.fuel > car.tank * 0.97;
    const urgent = S.wrong > 0.1 || S.banner < BANNER_LIFE || S.splash.t < SPLASH_LIFE || S.pump > 0.3 || S.notes.some((n) => n.t < NOTE_LIFE && (n.tone === 'warn' || n.tone === 'bad'));
    coachView.auto = shared2 && (v.source === 'kb1' || v.source === 'kb2'); coachView.blocked = urgent;
    S.tip = coach.step(v, race, dt, coachView); S.laneFull = false; S.hands ||= racing && !car.autopilot;

    // The gauge never leaves its corner: at a pump it grows there, and the counter takes the place of the distance chip beside it.
    const e = S.pump * S.pump * (3 - 2 * S.pump), zoom = 1 + 0.24 * e, zx = gx + (right ? -1 : 1) * L.R * 0.2 * e * k, zy = gy - L.R * 0.2 * e * k;
    if (S.pump < 0.99 && !car.finished) { g.globalAlpha = 1 - clamp01(S.pump * 2); drawCluster(L, S, car, race, gx, low, empty, pulse, v.source); g.globalAlpha = 1; }
    if (e > 0.02 && !car.finished) drawPump(L, S, car, zx + (right ? -1 : 1) * L.R * 1.32 * zoom * k, e, v.source);
    gs.fuel = S.fuel; gs.from = S.from; gs.next = clamp01(car.needNext / tank); gs.finish = car.needFinish <= tank && car.needFinish > 0.05 ? clamp01(car.needFinish / tank) : null; gs.heat = S.heat * (0.8 + 0.2 * Math.sin(now * 31)); gs.boosting = burning;
    gs.warn = low && racing ? 0.25 + 0.75 * pulse : 0; gs.speed = num(Math.max(0, car.speed) * 3.6); gs.litres = LITRES[clamp(Math.ceil(car.fuel - 0.05), 0, 199)];
    gs.shake = (burning ? Math.sin(now * 47) * 0.012 : 0) + S.jolt * Math.sin(now * 60) * 0.12; gs.point = S.tip?.point ?? null; gs.beat = pulse;
    drawGauge(g, s.gauge, zx + S.jolt * Math.sin(now * 71) * 5 * k, zy + (burning ? Math.sin(now * 53) * 0.9 * k : 0), zoom, gs);

    if (car.drift && racing) drawDrift(L, S, car);
    if (race.time < 0) drawCount(L, race, v.source); else if (race.time < GO_LIFE) { const t = race.time / GO_LIFE; g.globalAlpha = 1 - t ** 4; pop(s.count[0], L.w / 2, L.h * 0.3, 0.8 + 0.5 * easeOut(t * 2)); g.globalAlpha = 1; }
    if (car.finished) drawFinish(L, S, car, race, dt);
    else {
      if (S.wrong > 0.02) { g.globalAlpha = clamp01(S.wrong * 1.4); pop(s.wrong, L.w / 2, L.h * 0.36, 0.7 + 0.3 * S.wrong, Math.sin(now * 5) * 0.035); g.globalAlpha = 1; }
      if (S.banner < BANNER_LIFE) { const a = easeOut(S.banner * 3), z = clamp01((S.banner - BANNER_LIFE + 0.35) / 0.35); blit(s.banner, (L.w - s.banner.width) / 2 + (1 - a) * -L.w + z * z * L.w, L.h * 0.27); }
      drawSplash(L, S, dt);
      if (race.time > 1.4 && race.phase === 'racing' && car.speed < 1 && !car.pumping && car.station < 0 && !car.respawn && car.throttle < 0.05 && !urgent) lane(L, S, HIT_GAS, null, 1, v.source, C.fuel);
      else if (filled) { PUMP_HEAD[0] = 'TANK FULL'; lane(L, S, PUMP_HEAD, car.braking ? LET_GO : GAS_OUT, 1, v.source, TONE.good); }
      else if (S.hands && car.autopilot && racing && !urgent) lane(L, S, AUTOPILOT, v.source === 'phone' ? WAKE_PHONE : WAKE_PAD, 1, v.source, TONE.warn);
      else if (S.tip) { const q = S.tip; lane(L, S, q.head, q.body, Math.min(1, q.t * 6, (q.life - q.t) * 6), v.source, C.bone); }
    }
    drawNotes(L, S, race, dt);
    if (lay.n > 1) { const f = 3 * dpr; g.fillStyle = PLAYER_COLORS[L.slot]; g.fillRect(0, 0, L.w, f); g.fillRect(0, L.h - f, L.w, f); g.fillRect(0, 0, f, L.h); g.fillRect(L.w - f, 0, f, L.h); }
    g.restore();
  }

  function drawPlace(L, S, car, race) {
    const k = L.k, m = 14 * k, x0 = L.right ? L.w - 236 * k - m : m, y0 = m, tx = x0 + (L.right ? 20 : 52) * k, p = clamp(car.pos, 1, 8);
    blit(L.place, x0, y0);
    const dw = L.s.widths[p] * k, bump = S.posT < 0.4 ? 1 + 0.45 * (1 - easeOut(S.posT / 0.4)) : 1;
    g.save(); g.translate(tx + dw / 2, y0 + 74 * k); g.scale(bump, bump); text(g, INTS[p], 0, 0, disp(86 * k), S.posT < 0.7 ? C.fuel : C.bone, 'center'); g.restore();
    text(g, SUFFIX[p], tx + dw + 5 * k, y0 + 38 * k, disp(31 * k), C.bone); text(g, OF[race.cars.length] ?? '', tx + dw + 6 * k, y0 + 73 * k, lab(25 * k, 700), C.boneDim);
    const lx = tx + 100 * k, lap = clamp(car.lap, 1, race.laps);
    text(g, 'LAP', lx, y0 + 30 * k, lab(20 * k, 700), C.boneDim); text(g, INTS[lap], lx, y0 + 74 * k, lab(46 * k), lap === race.laps ? C.fuel : C.bone);
    text(g, SLASH[race.laps] ?? '', lx + (lap > 9 ? 48 : 25) * k, y0 + 74 * k, lab(28 * k, 700), C.boneDim);
    if (lay.n <= 2 && race.time >= 0) { const w = L.s.time.width, sx = L.right ? L.w - m - w : m; blit(L.s.time, sx, y0 + 98 * k); text(g, clock(car.finished ? car.finishTime : race.time), sx + w / 2, y0 + 125 * k, lab(28 * k, 700), C.bone, 'center'); }
    if (race.endsAt != null && !car.finished && race.phase === 'racing') {                    // somebody is home: the rest have a minute
      const w = L.s.time.width, sx = L.right ? L.w - m - w : m, y = y0 + (lay.n <= 2 ? 140 : 98) * k; blit(L.s.time, sx, y); text(g, LEFT[clamp(Math.ceil(race.endsAt - race.time), 0, 60)], sx + w / 2, y + 27 * k, lab(26 * k), TONE.bad, 'center');
    }
  }

  function drawCluster(L, S, car, race, gx, low, empty, pulse, source) {
    const k = L.k, s = L.s, dir = L.right ? -1 : 1, edge = gx + dir * L.R * 1.32 * k, cw = 158 * k, ch = 46 * k, by = L.h - 16 * k, cx = L.right ? edge - cw : edge, cy = by - ch;
    blit(low ? s.chipLow : s.chip, cx, cy);
    const np = car.nextPump, d = np ? np.dist : 0;
    g.save(); g.translate(cx + 25 * k, cy + ch / 2); g.rotate(roadAngle(race.track, car)); g.drawImage(s.arrow, -s.arrow.width / 2, -s.arrow.height / 2); g.restore();
    blit(low ? s.pumpBone : s.pump, cx + 43 * k, cy + 9 * k);
    text(g, METRES[clamp(Math.round(d / 10), 0, 319)], cx + cw - 12 * k, cy + 33 * k, lab(28 * k), C.bone, 'right');
    // item hatch
    const is = 66 * k, ix = L.right ? cx - is - 10 * k : cx + cw + 10 * k, iy = by - is, sp = s.items[car.item ?? 'none'];
    if (S.itemT < 0.35 && car.item) pop(sp, ix + is / 2, iy + is / 2, 0.6 + 0.4 * back(S.itemT / 0.35)); else blit(sp, ix, iy);
    if (car.item && source && source !== 'phone') { const key = labelsFor(source).item; drawCap(g, key, ix + is - (L.right ? is + 8 * k : 12 * k), iy + 9 * k, 22 * k, source.startsWith('pad') && key.length === 1 ? 'round' : 'key'); }
    // one status line, most urgent first; silent while a message in the lane says the same
    let msg = '', tone = TONE.info;
    if (race.time < 0 || car.finished || S.notes.some((n) => n.t < NOTE_LIFE && n.topic === 'fuel')) msg = '';
    else if (empty) { msg = 'RUNNING DRY'; tone = TONE.bad; } else if (S.heat > 0.3) { msg = BURN[clamp(Math.round((Math.min(2.5, 1 + 0.35 * car.hold)) * 10), 10, 25)]; tone = C.fuel; }
    else if (low && car.station < 0) { msg = car.fuel < car.needNext ? 'WON\u2019T REACH PUMP' : 'LOW FUEL'; tone = pulse > 0.5 ? TONE.bad : C.bone; } else if (car.drafting) { msg = 'SLIPSTREAM \u221235%'; tone = '#8FE3EA'; }
    if (msg) { const w = (wide100(msg) * 0.22 + 58) * k, sx = L.right ? cx + cw - w : cx, sy = by - 118 * k; g.drawImage(s.strip, sx, sy, w, s.strip.height); text(g, msg, sx + w / 2, sy + 27 * k, lab(22 * k), tone, 'center'); }
  }

  // Direction of the road ahead relative to the car: 0 = straight on, positive = right.
  function roadAngle(track, car) {
    const n = track.x.length, i = Math.floor((((car.s + 60) % track.L) + track.L) % track.L / track.L * n) % n, j = (i + 4) % n;
    const dx = track.x[j] - track.x[i], dz = track.z[j] - track.z[i], sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
    return Math.atan2(-dx * cy + dz * sy, dx * sy + dz * cy);
  }

  function drawPump(L, S, car, edge, e, source) {
    const k = L.k, s = L.s, dw = 210 * k, dx = L.right ? edge - dw : edge, dy = L.h - 82 * k;
    g.globalAlpha = clamp01(e * 1.6 - 0.4); blit(s.drum, dx, dy);
    // Mechanical counter: tenths of a litre on rolling drums.
    const tenths = Math.max(0, (car.fuel - S.pumpBase) * 10), dgw = 34 * k, h = 46 * k, x0 = dx + 24 * k, y0 = dy + 8 * k;
    let roll = tenths % 1, base = Math.floor(tenths);
    for (let i = 3; i >= 0; i--) {
      const px = x0 + i * (dgw + 5 * k) + (i === 3 ? 9 * k : 0), d = base % 10; g.fillStyle = i === 3 ? C.red : C.bone; g.fillRect(px, y0, dgw, h);
      g.save(); g.beginPath(); g.rect(px, y0, dgw, h); g.clip(); const f = lab(42 * k), c = i === 3 ? C.bone : C.ink, off = roll * h;
      text(g, INTS[d], px + dgw / 2, y0 + 38 * k - off, f, c, 'center'); if (off > 0.5) text(g, INTS[(d + 1) % 10], px + dgw / 2, y0 + 38 * k - off + h, f, c, 'center');
      g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(px, y0, dgw, 5 * k); g.fillRect(px, y0 + h - 6 * k, dgw, 6 * k); g.restore();
      roll = d === 9 ? roll : 0; base = Math.floor(base / 10);                       // the next drum turns only while this one passes 9
    }
    text(g, 'L', dx + dw - 15 * k, y0 + 38 * k, lab(30 * k), C.boneDim, 'center'); g.globalAlpha = 1;
    // How much is enough goes to the lane in the sky, so the car and the pump beside it stay in sight.
    const need = car.needFinish <= car.tank ? car.needFinish : car.needNext, home = car.needFinish <= car.tank, miss = Math.ceil(need - car.fuel), full = car.fuel >= car.tank * 0.995;
    PUMP_HEAD[0] = full ? 'TANK FULL' : miss > 0 ? (home ? MISS_HOME : MISS_PUMP)[clamp(miss, 0, 199)] : home ? 'ENOUGH TO FINISH' : 'ENOUGH FOR THE NEXT PUMP';
    lane(L, S, PUMP_HEAD, car.braking ? LET_GO : GAS_OUT, clamp01(e * 2 - 0.6), source, full || miss <= 0 ? TONE.good : TONE.warn);
  }

  function drawDrift(L, S, car) {                          // beside the car, on the side it is turning to
    const k = L.k, s = L.s, d = car.drift, cx = L.w / 2, y = L.h * 0.73, t = S.tier;
    for (let i = 0; i < 2; i++) {
      const lit = t > i, sp = lit ? (t === 2 ? s.chev2 : s.chev1) : s.chevOff, z = lit && S.tierT < 0.25 ? 1.5 - 0.5 * easeOut(S.tierT * 4) : 1;
      g.save(); g.translate(cx + d * (i * 32 + 104) * k, y); g.scale(d * z, z); g.globalAlpha = lit ? 1 : 0.75; g.drawImage(sp, -sp.width / 2, -sp.height / 2); g.restore();
    }
    if (t) { const w = 140 * k, x = cx + d * 232 * k; g.globalAlpha = 1; g.drawImage(s.strip, x - w / 2, y - 16 * k, w, 32 * k); text(g, t === 2 ? 'BIG TURBO' : 'TURBO', x, y + 7 * k, lab(21 * k), t === 2 ? C.fuel : '#8FE3EA', 'center'); }
  }

  function drawCount(L, race, source) {
    const n = Math.ceil(-race.time), k = L.k, s = L.s;
    if (n < 1 || n > 3) return;
    const t = n + race.time, w = s.rev.width, x = (L.w - w) / 2, cy = Math.max(104 * k, L.h * 0.25), y = cy + 98 * k;        // t: 0..1 through this number
    pop(s.count[n], L.w / 2, cy, 1.35 - 0.35 * back(t * 4));
    blit(s.rev, x, y); const rw = lineWidth(REV, 25 * k, source, s.marks); drawLine(g, REV, x + (10 + 2 * REV_S) * k - rw / 2, y + 31 * k, 25 * k, C.fuel, source, s.marks);
    const px = x + (10 + (race.time + 3) * REV_S) * k; g.fillStyle = C.ink; g.fillRect(px - 3.5 * k, y + 37 * k, 7 * k, 36 * k); g.fillStyle = C.bone; g.fillRect(px - 1.7 * k, y + 38 * k, 3.4 * k, 34 * k);
  }

  // The one place for sentences: a head line and a quieter one under it, on black paint in the sky. in01 opens and closes it.
  function lane(L, S, head, body, in01, source, color) {
    if (in01 <= 0) return; S.laneFull = true;
    const k = L.k, s = L.s, P = L.lane, w0 = lineWidth(head, 31, source, s.marks), w1 = body ? lineWidth(body, 24, source, s.marks) : 0, fit = Math.min(1, (P.max - 96) / Math.max(w0, w1)), w = (Math.max(w0, w1) * fit + 96) * k, h = (body ? LANE_H : 52) * k, a = easeOut(in01), half = w / k / 2, x = (!P.beside ? P.w / 2 : L.right ? Math.min(P.w / 2, P.w - 264 - half) : Math.max(P.w / 2, 264 + half)) * k, y = P.y * k;
    g.globalAlpha *= clamp01(in01 * 1.5); g.drawImage(s.lane, x - w * (0.3 + 0.7 * a) / 2, y, w * (0.3 + 0.7 * a), h);
    if (a > 0.6) { const s0 = 31 * fit * k, s1 = 24 * fit * k; drawLine(g, head, x - w0 * fit * k / 2, y + 37 * k, s0, color, source, s.marks); if (body) drawLine(g, body, x - w1 * fit * k / 2, y + 70 * k, s1, C.bone, source, s.marks); }
    g.globalAlpha = 1;
  }

  function line(L, str, tone, y, a) {
    const k = L.k, sp = L.s.note, w = (wide100(str) * 0.29 + 92) * k * (0.25 + 0.75 * easeOut(a)); g.drawImage(sp, (L.w - w) / 2, y, w, sp.height);
    if (a > 0.5) text(g, str, L.w / 2, y + 34 * k, lab(29 * k), TONE[tone] ?? TONE.info, 'center');
  }

  function drawNotes(L, S, race, dt) {
    let row = 0; const busy = S.banner < BANNER_LIFE || S.splash.t < SPLASH_LIFE || S.wrong > 0.1;
    const y0 = race.time < 0 ? Math.max(104 * L.k, L.h * 0.25) + 190 * L.k : S.laneFull ? (L.lane.y + LANE_H + 4) * L.k : busy ? L.h * 0.27 + 124 * L.k : Math.max(L.h * 0.2, (lay.n <= 2 ? 144 : 106) * L.k);
    for (const n of S.notes) {
      if (n.t >= NOTE_LIFE) continue; n.t += dt; if (S.pump > 0.3 || (n.topic === 'item' && S.laneFull) || (row > 0 && S.laneFull)) continue;
      g.globalAlpha = clamp01((NOTE_LIFE - n.t) * 4); line(L, n.text, n.tone, y0 + row++ * 52 * L.k, n.t * 7); g.globalAlpha = 1;
    }
  }

  function drawSplash(L, S, dt) {
    const p = S.splash; if (p.t >= SPLASH_LIFE) return; p.t += dt;
    if (S.banner < BANNER_LIFE && p.t < SPLASH_LIFE) { if (S.banner < 0.1) p.t = 0; }            // the last lap shows the banner, then the time
    if (S.banner < BANNER_LIFE - 0.3) { p.t = Math.min(p.t, 0.01); return; }
    const k = L.k, sp = L.s.splash, a = easeOut(p.t * 5), w = sp.width * (0.3 + 0.7 * a), y = L.h * 0.25;
    g.globalAlpha = clamp01((SPLASH_LIFE - p.t) * 4); g.drawImage(sp, (L.w - w) / 2, y, w, sp.height);
    if (a > 0.6) { const x = (L.w - sp.width) / 2; text(g, p.title, x + 44 * k, y + 32 * k, lab(24 * k, 700), C.boneDim); text(g, p.extra, x + sp.width - 44 * k, y + 32 * k, lab(24 * k), TONE[p.tone], 'right'); text(g, p.time, L.w / 2, y + 89 * k, disp(64 * k), p.tone === 'good' ? C.fuel : C.bone, 'center'); }
    g.globalAlpha = 1;
  }

  function drawFinish(L, S, car, race, dt) {
    S.finish = S.finish < 0 ? 0 : S.finish + dt; const k = L.k, sp = L.s.big, a = easeOut(S.finish * 4), w = sp.width * (0.3 + 0.7 * a), y = L.h * 0.22; g.drawImage(sp, (L.w - w) / 2, y, w, sp.height);
    if (a < 0.6) return;
    text(g, ordinal(car.pos).toUpperCase(), L.w / 2, y + 108 * k, disp(122 * k), car.pos === 1 ? C.fuel : C.bone, 'center'); text(g, clock(car.finishTime), L.w / 2, y + 150 * k, lab(34 * k, 700), C.bone, 'center');
    const out = race.cars.find((c) => c.human >= 0 && !c.finished); if (!out || race.phase !== 'racing' || race.endsAt == null || S.finish < 1.5) return;
    const say = `WAITING FOR ${out.name.toUpperCase()}: ${LEFT[clamp(Math.ceil(race.endsAt - race.time), 0, 60)]}`; line(L, say, 'info', y + 178 * k, 1);
  }

  // How far this frame lies between the last two ticks, read back from the view's own car. Rivals are placed at the same moment.
  function between(car, at) {
    const q = car.prev, dx = car.x - q.x, dz = car.z - q.z; if (Math.abs(dx) + Math.abs(dz) < 1e-4) return 1;
    return clamp01(Math.abs(dx) > Math.abs(dz) ? (at.x - q.x) / dx : (at.z - q.z) / dz);
  }

  function drawMapDots(m, race, ctx, human, ai, ox, oy) {
    const T = race.cars;
    for (const v of T) if (v.human < 0) { const s = ai[v.i % ai.length]; ctx.drawImage(s, ox + m.mx(v.x) - s.width / 2, oy + m.my(v.z) - s.height / 2); }
    for (const v of T) if (v.human >= 0) { const s = human[v.human]; ctx.drawImage(s, ox + m.mx(v.x) - s.width / 2, oy + m.my(v.z) - s.height / 2); }
  }

  function drawWar(L, race) {
    const k = L.k;
    if (now - warAt > 1 / 20) {                             // 20 Hz is plenty for a board, and it halves the text work
      warAt = now; const p = L.live.getContext('2d'); p.drawImage(L.board, 0, 0); p.textBaseline = 'alphabetic';
      drawMapDots(L.m, race, p, L.human, L.ai, 6 * k, 8 * k);
      const n = race.order.length, top = 14, bottom = L.h / k - L.ev - 14, rh = (bottom - top) / n, x = L.ms + 16, xr = L.w / k - 22, fs = Math.min(25, rh * 0.62), bw = Math.min(150, (xr - x) * 0.42);
      p.save(); p.scale(k, k);
      for (let q = 0; q < n; q++) {
        const c = race.cars[race.order[q]], y = top + q * rh, mid = y + rh / 2, base = mid + fs * 0.34, me = c.human >= 0, f = clamp01(c.fuel / c.tank), lowF = f < 0.2;
        if (me) { p.fillStyle = 'rgba(234,223,196,.13)'; p.fillRect(x - 6, y + 2, xr - x + 14, rh - 4); p.fillStyle = PLAYER_COLORS[c.human]; p.fillRect(x - 6, y + 2, 4, rh - 4); }
        text(p, INTS[q + 1], x + 16, base + fs * 0.08, disp(fs * 1.25), me ? C.bone : C.boneDim, 'center');
        p.save(); p.translate(x + 41, mid); if (me) { shapePath(p, PLAYER_SHAPES[c.human], 8); p.fillStyle = PLAYER_COLORS[c.human]; } else { shapePath(p, 'circle', 5); p.fillStyle = AI_COLORS[c.i % AI_COLORS.length]; } p.fill(); p.restore();
        p.save(); p.beginPath(); p.rect(x + 56, y, xr - bw - 12 - (x + 56), rh); p.clip(); text(p, c.name.toUpperCase(), x + 56, base, lab(fs, me ? 800 : 500), me ? C.bone : C.boneDim); p.restore();
        const bx = xr - bw, bh = Math.max(9, rh * 0.36), byy = mid - bh / 2; p.fillStyle = '#0D0A08'; p.fillRect(bx - 2, byy - 2, bw + 4, bh + 4); p.fillStyle = '#3B2F22'; p.fillRect(bx, byy, bw, bh); p.fillStyle = c.pumping ? C.fuelHot : lowF ? '#E2401F' : C.fuel; p.fillRect(bx, byy, bw * f, bh);
        const nx = bx + bw * clamp01(c.needNext / c.tank); p.fillStyle = C.ink; p.fillRect(nx - 2.5, byy - 4, 5, bh + 8); p.fillStyle = f < c.needNext / c.tank ? '#FF7350' : C.bone; p.fillRect(nx - 1, byy - 4, 2, bh + 8);   // the next pump
        if (c.pumping) { p.fillStyle = C.ink; p.fillRect(bx + 3, byy - 2, bh + 4, bh + 4); p.save(); p.translate(bx + bh / 2 + 5, mid); pumpIcon(p, bh + 1, C.fuel); p.restore(); }
      }
      text(p, warText || 'FUEL LEFT PER CAR. THE TICK IS WHAT IT NEEDS FOR THE NEXT PUMP.', 20, L.h / k - 15, lab(Math.min(26, L.w / k / 25), 700), TONE[warTone]);
      p.restore();
    }
    g.drawImage(L.live, L.x, L.y);
  }

  let clean = true;
  const reset = () => { coach.reset(); for (let i = 0; i < 4; i++) states[i] = slotState(); warText = ''; warTone = 'info'; };
  /** Writes a short line into one player's view. tone: 'info' | 'good' | 'warn' | 'bad'. A new line on the same topic replaces the old one. */
  function note(slot, str, tone = 'info', topic = str) {
    const S = states[slot]; if (!S) return;
    let best = S.notes[0]; for (const n of S.notes) { if (n.t < NOTE_LIFE && n.topic === topic) { best = n; break; } if (n.t > best.t) best = n; }
    best.t = 0; best.text = str; best.tone = tone; best.topic = topic;
  }
  // T hides the prompts for everybody, or brings them back.
  function onKey(e) {
    if (e.code !== 'KeyT' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || performance.now() / 1000 - lastDraw > 0.3 || document.body.dataset.state === 'pause') return;
    setTips(!tips.on); for (let i = 0; i < 4; i++) note(i, tips.on ? 'DRIVING TIPS ON' : 'TIPS OFF. T BRINGS THEM BACK', 'info', 'tips');
  }
  addEventListener('keydown', onKey);

  warmUp();
  { const c = makeCanvas(130, 130), p = c.getContext('2d'); drawGauge(p, bakeGauge(48), 65, 65, 1, { ...gs, fuel: 0.4, from: 0.6, next: 0.2, finish: 0.7, heat: 1, warn: 1 }); p.getImageData(0, 0, 1, 1); }   // same for the gauge: half a second now instead of at GO
  resize();
  loadFonts().then(() => { layKey = ''; forgetWidths(); });

  return {
    resize, note, reset,
    /** Empties the canvas while menus are up. Free after the first call. */
    clear() { if (!clean) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H); clean = true; } },
    /** Feed every race event here. */
    handle(e, race) {
      const car = race.cars[e.car], me = car ? car.human : -1, S = states[me], who = car ? car.name.toUpperCase() : '';
      const say = (t, tone) => { warText = t; warTone = tone; };
      coach.event(e, race);
      switch (e.t ?? e.type) {
        case 'count': if (e.n === 3) reset(); break;
        case 'rocket': if (S && ROCKET[e.kind]) note(me, ...ROCKET[e.kind]); break;
        case 'hit': if (S) S.jolt = Math.min(1, e.force / 18); break;
        case 'land': if (S && e.impact > 8) S.jolt = Math.max(S.jolt, Math.min(0.8, e.impact / 30)); break;
        case 'trick': if (S) note(me, 'TRICK BOOST', 'good'); break;
        case 'pumpStart': say(`${who} IS PUMPING`, 'info'); break;
        case 'pumpEnd': if (S && e.litres > 0.5) note(me, `+${Math.round(e.litres)} L`, 'good', 'fuel'); break;
        case 'lowFuel': if (S) note(me, `LOW FUEL. PUMP IN ${Math.round((car.nextPump?.dist ?? 0) / 10) * 10} m`, 'warn', 'fuel'); say(`${who} IS LOW ON FUEL`, 'warn'); break;
        case 'empty': if (S) note(me, 'TANK EMPTY. LIMP TO THE PUMP', 'bad', 'fuel'); say(`${who} IS RUNNING DRY`, 'bad'); break;
        case 'tow': if (S) note(me, 'TOWED: A SPLASH OF FUEL', 'info', 'fuel'); break;
        case 'pickup': if (S && e.kind === 'jerrycan') note(me, 'JERRYCAN: FREE FUEL', 'good', 'fuel'); break;
        case 'itemGet': if (S) note(me, ITEM_NAME[e.item] ?? '', 'info', 'item'); break;
        case 'slicked': { const by = race.cars[e.by]; if (S) note(me, by ? `${by.name.toUpperCase()} OILED YOU` : 'OIL ON THE ROAD', 'bad'); if (by && by.human >= 0) note(by.human, `${who} HIT YOUR OIL`, 'good'); break; }
        case 'rammed': { const by = race.cars[e.by]; if (S && by) note(me, `${by.name.toUpperCase()} RAMMED YOU`, 'bad'); if (by && by.human >= 0) note(by.human, `${e.hard ? 'WRECKED' : 'RAMMED'} ${who}`, 'good'); break; }
        case 'harpoonHit': { const by = race.cars[e.by]; if (S && by) note(me, `${by.name.toUpperCase()} IS STEALING YOUR FUEL`, 'bad'); if (by && by.human >= 0) note(by.human, `SIPHONING ${who}`, 'good'); if (by) say(`${by.name.toUpperCase()} IS SIPHONING ${who}`, 'warn'); break; }
        case 'lap': if (S) { const p = S.splash, l = car.lapTimes, prev = l.length > 1 ? Math.min(...l.slice(0, -1)) : null; p.t = 0; p.title = `LAP ${e.lap}`; p.time = clock(e.time); p.tone = e.best ? 'good' : 'info'; p.extra = e.best ? 'BEST LAP' : prev !== null ? `+${Math.abs(e.time - prev).toFixed(2)}` : ''; } break;
        case 'finalLap': if (S) S.banner = 0; say(`${who} IS ON THE FINAL LAP`, 'info'); break;
        case 'finish': say(`${who} FINISHED ${ordinal(e.pos).toUpperCase()}`, 'good'); break;
        default:
      }
    },
    draw(race, views, step) {
      const dt = clamp(step, 0, 0.1); now += dt; clean = false; lastDraw = performance.now() / 1000;                 // the first frame of a page can report a negative step
      let key = `${W}x${H}`; for (const v of views) key += `|${v.rect}|${v.war ? 'w' : v.car.human + v.car.name}`;
      if (key !== layKey) { layKey = key; build(race, views); warAt = -1; }
      shared2 = views.some((v) => v.source === 'kb1') && views.some((v) => v.source === 'kb2');
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, W, H);
      for (let i = 0; i < views.length; i++) { const L = lay.list[i]; if (L.war) drawWar(L, race); else drawView(L, views[i], race, dt); }
      if (lay.n > 1) {                                       // near-black gutters
        const w = 4 * dpr, wide = lay.n === 2 && views[0].rect[2] === 1; g.fillStyle = '#0A0806';
        if (!wide) g.fillRect((W - w) / 2, 0, w, H); if (lay.n > 2 || wide) g.fillRect(0, (H - w) / 2, W, w);
      }
      const M = lay.map; if (M) { g.globalAlpha = M.alpha; g.drawImage(M.m.canvas, M.x, M.y); g.globalAlpha = 1; drawMapDots(M.m, race, g, M.human, M.ai, M.x, M.y); }
    },
  };
}

const SUFFIX = ['', 'ST', 'ND', 'RD', 'TH', 'TH', 'TH', 'TH', 'TH'], OF = INTS.slice(0, 12).map((n) => `/${n}`), SLASH = OF;
const LEFT = Array.from({ length: 61 }, (_, i) => `${i} s LEFT`), MISS_HOME = Array.from({ length: 200 }, (_, i) => `${i} L MORE TO REACH THE FINISH`), MISS_PUMP = Array.from({ length: 200 }, (_, i) => `${i} L MORE TO THE NEXT PUMP`);
const AUTOPILOT = ['THE AUTOPILOT IS DRIVING'], WAKE_PHONE = ['Wake your phone to take the wheel again.'], WAKE_PAD = ['Your gamepad is gone. Plug it in to drive again.'];
const BURN = Array.from({ length: 26 }, (_, i) => `BURNING \u00d7${(i / 10).toFixed(1)}`);
