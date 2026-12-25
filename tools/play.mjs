// Three players who cannot react in real time race each other in the real game. Time stands still until everybody has made a move.
// P1 is on the left half of the keyboard, P2 on the right half, P3 on the phone page.
//   node tools/play.mjs start                          run in the background: opens the server, the game and the phone page
//   node tools/play.mjs look  --player 1               a picture of what this player sees
//   node tools/play.mjs press --player 1 Space         menus: press a key once (P3: a button on the phone, e.g. button.join)
//   node tools/play.mjs do    --player 1 "KeyW:0.8 KeyW+KeyA:0.4"     racing: hold these keys, seconds per group, one turn = 1.2 s
//   node tools/play.mjs do    --player 3 "steer=-0.4+boost:1.2"       phone: steer -1..1 (+ = right), boost, brake, item
//   node tools/play.mjs stop
// 'do' answers when the turn is over. What really happened goes to shots/play.jsonl for the developer.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';
import { ROOT } from './static.mjs';

const PORT = 8501, CTL = 8601, TURN = 1.2, PATIENCE = 150000, W = 1920, H = 1080;
const [cmd, ...args] = process.argv.slice(2), at = args.indexOf('--player'), who = at >= 0 ? Number(args[at + 1]) : 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (cmd !== 'start') {
  const text = args.filter((a, i) => at < 0 || (i !== at && i !== at + 1)).join(' ');
  const answer = await new Promise((done) => { const q = http.request({ host: '127.0.0.1', port: CTL, path: `/${cmd}/${who}`, method: 'POST' }, (r) => { let s = ''; r.on('data', (d) => { s += d; }); r.on('end', () => done(s)); }); q.on('error', (e) => done(`not running: ${e.message}`)); q.end(text); });
  console.log(answer); process.exit(0);
}
const shot = (n) => path.join(ROOT, 'shots', n);
const server = spawn(process.execPath, ['server/index.js', '--port', String(PORT), '--no-open'], { cwd: ROOT, stdio: 'ignore' }); await sleep(1500);
const info = await fetch(`http://localhost:${PORT}/info.json`).then((r) => r.json());
const browser = await puppeteer.launch({ executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p)), headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
const page = await browser.newPage(), errors = []; await page.setViewport({ width: W, height: H });
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.evaluateOnNewDocument(() => {            // frames wait in a queue while __hold is on; it goes on by itself when a race begins
  const raf = window.requestAnimationFrame.bind(window), wait = []; window.__hold = false; window.__turn = false;
  const run = (f, t) => { if (window.__game?.state === 'race' && !window.__turn) window.__hold = true; if (window.__hold) wait.push(f); else f(t); };
  window.requestAnimationFrame = (f) => raf((t) => run(f, t));
  window.__go = (on) => { window.__turn = on; window.__hold = !on; if (on) for (const f of wait.splice(0)) raf((t) => run(f, t)); };
});
await page.goto(`http://localhost:${PORT}/`); await page.waitForFunction('window.__ready === true', { timeout: 90000 });
const pad = await (await browser.createBrowserContext()).newPage(); await pad.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); await pad.goto(info.urls[0].url); const touch = await pad.createCDPSession();
await page.bringToFront();
const state = () => page.evaluate(() => { const g = window.__game, r = g.race; return { state: g.state, t: +r.time.toFixed(1), players: r.cars.filter((c) => c.human >= 0).map((c) => ({ p: c.human + 1, pos: c.pos, lap: c.lap, s: Math.round(c.s), lat: +(c.lat ?? 0).toFixed(1), zone: c.zone, kmh: Math.round(c.speed * 3.6), fuel: +(c.fuel / c.tank).toFixed(2), surf: c.surf, wrong: c.wrongWay, limping: c.limping, pumping: c.pumping, item: c.item, drift: c.drift, finished: c.finished, time: c.finishTime, stops: c.stats.stops, boost: +c.stats.boostTime.toFixed(1), respawns: c.stats.respawns, auto: c.autopilot })) }; });
async function picture(p, s) {
  const f = shot(`play-p${p}.png`), racing = s.state === 'race', n = s.players.length, i = s.players.findIndex((q) => q.p === p), half = n > 2;
  const clip = racing && i >= 0 && n > 1 ? { x: (i % 2) * W / 2, y: half ? Math.floor(i / 2) * H / 2 : 0, width: W / 2, height: half ? H / 2 : H } : undefined;
  await page.screenshot({ path: f, clip }); let text = `picture: ${f}`; if (p === 3) { await pad.screenshot({ path: shot('play-phone.png') }); text += ` and phone: ${shot('play-phone.png')}`; }
  return `[${s.state}] ${text}`;
}
const parse = (t) => { let left = TURN; return t.trim().split(/\s+/).filter(Boolean).map((g) => { const [k, d] = g.split(':'), sec = Math.min(left, Math.max(0.05, Number(d) || 0.15)); left -= sec; return { keys: k.split('+').filter((x) => x && x !== 'none'), sec }; }).filter((g) => g.sec > 0.01); };
async function keys(groups) { const t0 = Date.now(); let down = [], end = 0; for (const g of groups) { for (const k of down) if (!g.keys.includes(k)) await page.keyboard.up(k); for (const k of g.keys) if (!down.includes(k)) await page.keyboard.down(k); down = g.keys; end += g.sec * 1000; await sleep(Math.max(0, t0 + end - Date.now())); } if (end < TURN * 1000 - 20) for (const k of down.splice(0)) await page.keyboard.up(k); return down; }
let touching = false;
async function thumbs(groups) {
  const t0 = Date.now(); let end = 0; const send = (type, touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints }), lift = async () => { if (touching) await send('touchEnd', []); touching = false; };
  for (const g of groups) { const st = g.keys.find((k) => k.startsWith('steer=')), spot = { boost: [740, 320], brake: [753, 65], item: [615, 65] }, pts = []; if (st) pts.push({ x: 200, y: 260, id: 0 }); Object.keys(spot).forEach((k, i) => { if (g.keys.includes(k)) pts.push({ x: spot[k][0], y: spot[k][1], id: i + 1 }); });
    await lift(); if (pts.length) { await send('touchStart', pts); touching = true; if (st) { pts[0].x = 200 + Math.max(-1, Math.min(1, Number(st.slice(6)) || 0)) * 76; await send('touchMove', pts); } } end += g.sec * 1000; await sleep(Math.max(0, t0 + end - Date.now())); }
  return lift;
}
let moves = {}, waiting = [], timer = null, busy = false;
async function turn() {
  if (busy) return; busy = true; clearTimeout(timer); timer = null; const m = moves, w = waiting; moves = {}; waiting = []; let s = null;
  try {
    await page.evaluate('window.__go(true)');
    const [a, b, lift] = await Promise.all([keys(parse(m[1] || '')), keys(parse(m[2] || '')), thumbs(parse(m[3] || '')), sleep(TURN * 1000)]);
    await page.evaluate('window.__go(false)'); for (const k of [...a, ...b]) await page.keyboard.up(k); await lift();
    s = await state(); if (s.state !== 'race') await page.evaluate('window.__go(true)');
    fs.appendFileSync(shot('play.jsonl'), JSON.stringify({ moves: m, ...s, errors: errors.splice(0) }) + '\n');
  } catch (e) { fs.appendFileSync(shot('play.jsonl'), JSON.stringify({ failed: e.message }) + '\n'); }
  busy = false; for (const q of w) q.res.end(s ? await picture(q.p, s) : 'the turn failed, look again');
}
const quit = async () => { await browser.close().catch(() => {}); server.kill(); process.exit(0); };
fs.writeFileSync(shot('play.jsonl'), '');
const web = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c; const [, c, p0] = req.url.split('/'), p = Number(p0);
  try {
    if (c === 'stop') { res.end('stopped'); return quit(); }
    let s = await state();
    if (c === 'do' && s.state === 'race') {
      moves[p] = body; waiting.push({ res, p }); timer ??= setTimeout(turn, PATIENCE);
      if ([1, 2, 3].every((i) => i in moves || !s.players.some((q) => q.p === i) || s.players.find((q) => q.p === i).finished)) turn(); return;
    }
    if (c === 'press' && s.state !== 'race') { if (p === 3) { const e = await pad.$(body.trim()); if (e) await e.tap(); else return res.end('the phone has no such button'); } else await page.keyboard.press(body.trim()); await sleep(900); s = await state(); fs.appendFileSync(shot('play.jsonl'), JSON.stringify({ press: `P${p} ${body}`, state: s.state, errors: errors.splice(0) }) + '\n'); }
    res.end(await picture(p, s));
  } catch (e) { res.end(`failed: ${e.message}`); }
});
web.requestTimeout = 0; web.headersTimeout = 0; web.timeout = 0; web.listen(CTL, '127.0.0.1', () => console.log('ready')); setTimeout(quit, 90 * 60 * 1000);
