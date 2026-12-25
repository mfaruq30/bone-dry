// The garage: four bays that players join with a key, a gamepad button or a phone, the race board and the phone sign.
import { qrcode } from '../../vendor/qrcode.mjs';
import { PLAYER_COLORS, PLAYER_NAMES, PLAYER_SHAPES } from '../config.js';
import { CARS, CAR_IDS } from '../sim/cars.js';
import { KEYMAP, labelsFor } from '../input/mapping.js';
import { C, SHAPE_SVG, mountPlate } from './paint.js';
import { ARROW, mountRows } from './rows.js';
import { silhouetteSVG } from './silhouettes.js';
import { range } from './story.js';

const SOURCE_NAME = { kb1: 'Left keyboard', kb2: 'Right keyboard', phone: 'Phone' };
const sourceName = (s) => SOURCE_NAME[s] ?? `Gamepad ${Number(s.slice(3)) + 1}`;
const goKey = (s) => labelsFor(s).boost, outKey = (s) => (s.startsWith('kb') ? labelsFor(s).look : labelsFor(s).boost === 'A' ? 'B' : 'CIRCLE');
const BARS = [['speed', 'Speed'], ['boost', 'Boost'], ['accel', 'Pull'], ['grip', 'Grip'], ['mud', 'Mud'], ['weight', 'Weight']];
const TAPE = 3.4;                                              // laps shown on the range tape
const FIREWALL = "New-NetFirewallRule -Name 'BoneDry-8377' -DisplayName 'BONE DRY phone controllers (TCP 8377, local subnet)' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8377 -RemoteAddress LocalSubnet -Profile Private,Public -Program \"$((Get-Command node).Source)\"";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const key = (label, code = '') => `<kbd${code ? ` data-code="${code}"` : ''}>${esc(label)}</kbd>`;

/** Key caps for one source, as HTML. The caps light up while their key is down, which doubles as a keyboard test. autoGas: two players share the keyboard. */
export function controlsHint(source, autoGas = false) {
  if (source === 'phone') return '<p class="keys">Left thumb steers, the gas is automatic. BRAKE while steering drifts.</p>';
  const l = labelsFor(source), m = KEYMAP[source] ?? {}, one = (a, word) => `<span>${key(l[a], m[a])}${word}</span>`;
  return `<p class="keys"><span>${key(l.left, m.left)}${l.right ? key(l.right, m.right) : ''}steer</span>${one('gas', autoGas ? 'gas, holds itself' : 'gas')}${one('brake', 'brake')}${one('boost', 'boost')}${one('drift', 'drift')}${one('item', 'item')}</p>`;
}

export function createLobby(el, ctx) {
  const { link, settings, roster, emit, sound, rows } = ctx;
  el.innerHTML = `
    <section class="board" aria-label="Race settings"><h2>The race</h2><div class="rows"></div></section>
    <section class="phone" aria-label="Play with a phone"><h2>Drive with a phone</h2><div class="qr"></div><p class="url"></p><button class="trouble" data-nav>Phone will not connect?</button></section>
    <section class="help" hidden aria-label="Phone connection help"></section>
    <button class="learn" data-act="how" data-nav><b>How to play</b><kbd>H</kbd></button>
    <button class="go" data-act="go"><b></b><span></span></button>
    <div class="bays">${[0, 1, 2, 3].map((i) => `<section class="bay" data-slot="${i}" aria-label="Player ${i + 1}"><div class="in"></div></section>`).join('')}</div>`;
  const $ = (q) => el.querySelector(q), bays = [...el.querySelectorAll('.bay')], go = $('.go'), help = $('.help'), qrBox = $('.qr'), board = $('.board');
  let owner = null, addr = 0, qrFor = '', waited = 0, keys = ['', '', '', ''], sent = '';

  mountPlate(board, { paint: C.teal, seed: 14, wear: 0.5, chips: 0.35, keyline: 'rgba(234,223,196,.75)', cut: [6, 26, 6, 6] });
  mountPlate($('.phone'), { paint: C.bone, seed: 27, wear: 0.5, chips: 0.1, scratches: 0, cut: [26, 6, 6, 6] });
  mountPlate(help, { paint: C.bone, seed: 29, wear: 0.42, chips: 0.08, scratches: 0, cut: [6, 6, 26, 6] });
  const goPlate = mountPlate(go, { paint: null, key: 'off', seed: 33, wear: 0.4, cut: [16, 16, 0, 0], drips: false });
  const plates = bays.map((b, i) => mountPlate(b, { paint: null, key: 'empty', seed: 50 + i, wear: 0.55, cut: [10, 10, 0, 0], bolts: (w) => [[16, 78], [w - 16, 78]], drips: false }));
  const lines = mountRows(board.querySelector('.rows'), [rows.laps, rows.rivals, rows.difficulty, rows.split, rows.tips, rows.quality, rows.music, rows.sfx, rows.shake], () => { sound('move'); refresh(); });
  mountPlate($('.learn'), { paint: C.teal, seed: 18, wear: 0.5, chips: 0.35, cut: [6, 14, 6, 14], bolts: (w, h) => [[14, h / 2], [w - 14, h / 2]], drips: false });

  const leaveBoard = () => { document.activeElement?.blur?.(); owner = null; };

  // ---------- roster ----------

  const bySource = (s) => roster.find((p) => p.source === s), bySlot = (i) => roster.find((p) => p.slot === i);
  const freeSlot = () => [0, 1, 2, 3].find((i) => !bySlot(i) && !(link?.phones ?? []).some((p) => p.slot === i));
  const freeCar = (slot) => { const used = new Set(roster.map((p) => p.carId)); return used.has(CAR_IDS[slot]) ? CAR_IDS.find((c) => !used.has(c)) : CAR_IDS[slot]; };
  const sharedKeys = () => !!bySource('kb1') && !!bySource('kb2');
  const allReady = () => roster.length > 0 && roster.every((p) => p.ready);

  function join(source) {
    if (bySource(source)) return;
    const slot = freeSlot(); if (slot === undefined) return sound('back');
    roster.push({ slot, name: PLAYER_NAMES[slot], color: PLAYER_COLORS[slot], shape: PLAYER_SHAPES[slot], source, carId: freeCar(slot), ready: false });
    const left = bySource('kb1'), right = bySource('kb2');
    if (left && right && left.slot > right.slot) for (const k of ['slot', 'name', 'color', 'shape']) [left[k], right[k]] = [right[k], left[k]];   // seats at the keyboard match the views on screen
    roster.sort((a, b) => a.slot - b.slot); sound('join'); changed();
  }
  function leave(p) {
    if (p.source === 'phone') return link?.kick(p.slot);
    roster.splice(roster.indexOf(p), 1); sound('back'); changed();
  }
  function setCar(p, d) {
    if (p.ready || p.source === 'phone') return;
    p.carId = CAR_IDS[(CAR_IDS.indexOf(p.carId) + d + CAR_IDS.length) % CAR_IDS.length]; p.turn = d; sound('move'); emit('car', { slot: p.slot, carId: p.carId }); changed();
  }
  function setReady(p, on) { if (p.source !== 'phone' && p.ready !== on) { p.ready = on; sound(on ? 'ok' : 'back'); changed(); } }
  function start() { if (!allReady()) return sound('back'); sound('ok'); emit('start', { roster: roster.map(({ turn, ...p }) => p), settings: { ...settings } }); }

  // Phones live in the link; the roster mirrors them.
  function syncPhones() {
    const phones = link?.phones ?? []; let news = false;
    for (let i = roster.length - 1; i >= 0; i--) if (roster[i].source === 'phone' && !phones.some((q) => q.slot === roster[i].slot)) { roster.splice(i, 1); news = true; }
    for (const q of phones) {
      let p = bySlot(q.slot);
      if (!p) { roster.push(p = { slot: q.slot, color: PLAYER_COLORS[q.slot], shape: PLAYER_SHAPES[q.slot], source: 'phone', carId: CARS[q.carId]?.id ?? freeCar(q.slot) }); news = true; sound('join'); }
      if (p.source !== 'phone') continue;
      if (CARS[q.carId]?.id && q.carId !== p.carId) { p.carId = q.carId; emit('car', { slot: p.slot, carId: p.carId }); }
      p.name = q.name || PLAYER_NAMES[q.slot]; p.ready = !!q.ready; p.lost = q.connected === false;
    }
    roster.sort((a, b) => a.slot - b.slot); changed(news);
  }

  function changed() {
    link?.setLocal(roster.filter((p) => p.source !== 'phone').map((p) => p.slot));
    refresh();
  }

  // ---------- drawing ----------

  function bayHTML(p, i) {
    if (!p) {
      const first = [0, 1, 2, 3].find((s) => !bySlot(s)) === i, ways = [];
      if (!bySource('kb1')) ways.push(`<li>${key('SPACE')}<span>left keyboard</span></li>`);
      if (!bySource('kb2')) ways.push(`<li>${key('ENTER')}<span>right keyboard</span></li>`);
      ways.push(`<li>${key('A')}<span>any gamepad</span></li>`); if (link?.urls?.length) ways.push('<li><i class="cam"></i><span>scan the code</span></li>');
      return `<div class="open"><h3>${first ? 'Open bay' : 'Empty'}</h3>${first ? `<ul>${ways.join('')}</ul>` : settings.aiCount < 0 ? '<p>A rival takes this place</p>' : ''}</div>`;
    }
    const c = CARS[p.carId], r = range(c), local = p.source !== 'phone', turn = p.turn ? ` turn${p.turn > 0 ? 1 : 0}` : ''; p.turn = 0;
    return `<header><svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SHAPE_SVG[p.shape]}"/></svg><b>${esc(p.name)}</b><span>${sourceName(p.source)}</span>${local ? '' : '<button class="x" data-act="kick" aria-label="Remove this phone">Remove</button>'}</header>
      <div class="car${turn}">${local && !p.ready ? `<button class="prev" data-act="prev" aria-label="Previous car">${ARROW}</button>` : ''}${silhouetteSVG(p.carId, 7.4, 3.3)}${local && !p.ready ? `<button class="next" data-act="next" aria-label="Next car">${ARROW}</button>` : ''}</div>
      <div class="name"><h3>${c.name}</h3><span>${c.role}</span></div>
      <div class="tape" role="img" aria-label="${r.tank} litres. ${r.cruise.toFixed(1)} laps at cruise, ${r.boost.toFixed(1)} laps with boost held"><i class="cruise" style="--w:${(r.cruise / TAPE * 100).toFixed(1)}%"></i><i class="hot" style="--w:${(r.boost / TAPE * 100).toFixed(1)}%"></i>${[1, 2, 3].filter((n) => n < r.cruise - 0.12).map((n) => `<u style="--x:${(n / TAPE * 100).toFixed(1)}%">${n}</u>`).join('')}</div>
      <p class="fuel"><b>${r.tank} L</b> lasts ${r.cruise.toFixed(1)} laps, or ${Math.round(r.seconds)} s of boost</p>
      <dl>${BARS.map(([k, n]) => `<div><dt>${n}</dt><dd aria-label="${c.bars[k]} of 5" style="--n:${c.bars[k]}"></dd></div>`).join('')}</dl>
      ${controlsHint(p.source, sharedKeys())}
      ${p.ready ? `<div class="stamp">Ready</div>` : ''}<button class="ready" data-act="ready"${local ? '' : ' disabled'}>${p.lost ? 'Phone lost. Waiting' : p.ready ? (local ? `Ready. ${key(outKey(p.source))} to change` : 'Ready') : local ? `${key(goKey(p.source))} when ready` : 'Choosing on the phone'}</button>`;
  }

  function drawBays() {
    bays.forEach((b, i) => {
      const p = bySlot(i), k = p ? `${p.carId}|${p.ready}|${p.source}|${p.name}|${p.lost}|${sharedKeys()}|${goKey(p.source)}` : `-${roster.map((q) => q.source)}${link?.urls?.length}${settings.aiCount}`;
      if (k === keys[i] && !p?.turn) return; keys[i] = k;
      b.querySelector('.in').innerHTML = bayHTML(p, i);
      b.classList.toggle('taken', !!p); b.classList.toggle('is-ready', !!p?.ready); b.style.setProperty('--pc', PLAYER_COLORS[i]);
      plates[i].set(p ? { paint: C.teal, key: `on${i}`, chips: 0.25, art(g, W, H, u) { g.fillStyle = PLAYER_COLORS[i]; g.fillRect(0, 0, W, 60 * u); g.fillStyle = C.ink; g.fillRect(0, 60 * u, W, 3 * u); } } : { paint: null, key: 'empty', art: undefined });
    });
  }

  const names = (l) => l.map((p) => esc(p.name)).join(', ').replace(/, ([^,]*)$/, ' and $1');
  function drawGo() {
    const n = roster.length, r = roster.filter((p) => p.ready).length, on = allReady(), who = roster.find((p) => p.source !== 'phone');
    go.classList.toggle('on', on); goPlate.set(on ? { paint: C.fuel, key: 'on', chips: 0.3 } : { paint: null, key: 'off' });
    go.querySelector('b').textContent = on ? 'Start' : n ? `${r} of ${n} ready` : 'Nobody here yet';
    go.querySelector('span').innerHTML = on ? key(who ? goKey(who.source) : 'A') : n ? (n === 1 ? 'pick a car, then get ready' : `waiting for ${names(roster.filter((p) => !p.ready))}`) : `press ${key('SPACE')} or ${key('ENTER')}`;
  }

  function drawPhone() {
    const urls = link?.urls ?? [], u = urls[addr % Math.max(1, urls.length)], text = u?.url ?? '';
    el.querySelector('.phone').classList.toggle('none', !text);
    if (text === qrFor && qrBox.firstChild) return; qrFor = text;
    if (!text) { qrBox.innerHTML = '<p>Phones work when the game runs on your own computer. Get it at <b>github.com/mfaruq30/bone-dry</b> and this sign shows a code to scan.</p>'; $('.url').textContent = ''; }
    else {
      const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(), m = 4; let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + m} ${y + m}h1v1h-1z`;
      qrBox.innerHTML = `<svg viewBox="0 0 ${n + m * 2} ${n + m * 2}" shape-rendering="crispEdges" role="img" aria-label="QR code for ${esc(text)}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
      const [host, code] = text.replace(/^https?:\/\//, '').split('#'); $('.url').innerHTML = `${esc(host.replace(/\/j$/, ''))}<b>${esc(link.code ?? code ?? '')}</b>`;
    }
    if (!help.hidden) drawHelp();
  }

  function drawHelp() {
    const urls = link?.urls ?? [], cur = addr % Math.max(1, urls.length);
    const box = document.createElement('div'); box.className = 'in';
    box.innerHTML = `<h2>Phone will not connect</h2><ol>
      <li><h3>Same Wi-Fi</h3><p>Turn off mobile data. Guest networks do not count: join the Wi-Fi this laptop is on.</p></li>
      <li><h3>Try another address</h3><p>${urls.length ? `The code now shows <b>${esc(urls[cur].url.replace(/^https?:\/\//, '').split('/')[0])}</b>${urls[cur].name ? ` on <nobr>${esc(urls[cur].name)}</nobr>` : ''}.` : 'No address found. Check that Wi-Fi is on.'}</p>${urls.length > 1 ? `<button data-act="next-url" data-nav>Next address, ${cur + 1} of ${urls.length}</button>` : ''}</li>
      <li><h3>Campus or caf\u00e9 Wi-Fi</h3><p>These often keep devices apart. On the laptop open Settings, Network &amp; internet, Mobile hotspot, and switch it on. Join it with the phone, then scan again.</p></li>
      <li><h3>Page never loads</h3><p>The Windows firewall may block it. Open PowerShell as administrator and run this once. It lets in phones on your own network only.</p><button data-act="copy" data-nav>Copy the command</button></li></ol><button class="close" data-act="help" data-nav>Close</button>`;
    help.querySelector('.in')?.remove(); help.append(box);
  }
  function toggleHelp(on = help.hidden) { help.hidden = !on; el.classList.toggle('helping', on); sound(on ? 'ok' : 'back'); if (on) drawHelp(); }

  function refresh() {
    for (const l of lines) l.refresh();
    drawBays(); drawGo(); drawPhone();
    const info = { players: roster.map((p) => ({ slot: p.slot, name: p.name, color: p.color, shape: p.shape, source: p.source, carId: p.carId, ready: p.ready })), laps: settings.laps, difficulty: settings.difficulty, allReady: allReady() }, s = JSON.stringify(info);
    if (s !== sent) { sent = s; link?.sendLobby(info); }
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act], .trouble'); if (!b) return;
    const p = bySlot(Number(b.closest('.bay')?.dataset.slot ?? -1));
    if (b.classList.contains('trouble')) return toggleHelp();
    switch (b.dataset.act) {
      case 'go': if (!roster.length) join('kb1'); else if (allReady()) start(); else for (const q of roster) setReady(q, true); break;
      case 'prev': setCar(p, -1); break; case 'next': setCar(p, 1); break;
      case 'ready': setReady(p, !p.ready); break; case 'kick': leave(p); break;
      case 'how': ctx.openHow(); break;
      case 'help': toggleHelp(false); break; case 'next-url': addr++; drawPhone(); break;
      case 'copy': navigator.clipboard?.writeText(FIREWALL).then(() => { b.textContent = 'Copied. Paste it with Ctrl+V'; }, () => { b.outerHTML = `<code tabindex="0">${esc(FIREWALL)}</code>`; }); break;
      default:
    }
  });
  bays.forEach((b, i) => b.addEventListener('click', () => { if (!bySlot(i) && !bySource('kb1')) join('kb1'); }));
  link?.on('change', syncPhones); link?.on('net', () => { drawPhone(); keys = ['', '', '', '']; drawBays(); }); link?.on('start', () => { if (ctx.visible()) start(); });

  return {
    join, refresh, bySource,
    open() { for (const p of roster) if (p.source !== 'phone') p.ready = false; keys = ['', '', '', '']; waited = 0; help.hidden = true; el.classList.remove('helping'); syncPhones(); },
    dropPad(source) { const p = bySource(source); if (p) leave(p); },
    /** action from one device: left | right | up | down | ok | back | start. Returns true when used. */
    act(action, source) {
      // The race board and the sign under it: whoever walked in there with "up" steers them, the others go on choosing cars.
      const stops = [...lines.filter((l) => !l.hidden), $('.learn')], at = stops.indexOf(document.activeElement);
      if (at >= 0 && (owner === source || !bySource(source))) {           // a driver's arrows pick their car unless they walked up here
        const cur = stops[at];
        if ((action === 'left' || action === 'right') && cur.step) cur.step(action === 'left' ? -1 : 1);
        else if (action === 'up' || action === 'down') { const to = at + (action === 'up' ? -1 : 1); sound('move'); if (to >= stops.length) leaveBoard(); else stops[Math.max(0, to)].focus(); }
        else if (action === 'ok' && !cur.step) ctx.openHow(); else if (action !== 'left' && action !== 'right') { leaveBoard(); sound('ok'); }
        return true;
      }
      if (!help.hidden && action === 'back') { toggleHelp(false); return true; }
      const kbs = roster.filter((p) => p.source === 'kb1' || p.source === 'kb2');
      const p = bySource(source) ?? (action !== 'ok' && action !== 'start' && kbs.length === 1 && source.startsWith('kb') ? kbs[0] : null);
      if (!p) { if (action === 'ok' || action === 'start') { join(source); return true; } return false; }
      if (action === 'left' || action === 'right') setCar(p, action === 'left' ? -1 : 1);
      else if (action === 'ok' || action === 'start') { if (!p.ready) setReady(p, true); else start(); }
      else if (action === 'back') { if (p.ready) setReady(p, false); else leave(p); }
      else if (action === 'up') { owner = source; $('.learn').focus(); sound('move'); }
      return true;
    },
    /** Escape: closes the help or leaves the race board. False when there was nothing to close. */
    escape() {
      if (!help.hidden) { toggleHelp(false); return true; }
      const a = document.activeElement; if (a && a !== document.body && el.contains(a)) { leaveBoard(); return true; }
      return false;
    },
    keyLight(code, on) { for (const k of el.querySelectorAll(`kbd[data-code="${code}"]`)) k.classList.toggle('down', on); },
    update(dt) {                                                   // nobody reached us for 45 s: point at the help
      if (link?.urls?.length && !link.phones.length && link.reach !== 'seen') { waited += dt; el.querySelector('.trouble').classList.toggle('nudge', waited > 45); } else { waited = 0; el.querySelector('.trouble').classList.remove('nudge'); }
    },
  };
}
