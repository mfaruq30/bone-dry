// The whole evening in one minute, with the real server: title, lobby, one keyboard player, one emulated phone (real pad page
// over the network address), two pretend phones and one too many, race, leaving and returning, pause, results, again. Pictures land in shots/e2e-*.png.
//   node tools/e2e.mjs [--port 8390] [--headed]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { ROOT } from './static.mjs';
import { acquireSlot } from './slot.mjs';

const args = process.argv.slice(2), port = Number(args[args.indexOf('--port') + 1]) || 8390, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const kids = [], node = (...a) => { const p = spawn(process.execPath, a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }); p.out = ''; p.stdout.on('data', (d) => { p.out += d; }); p.stderr.on('data', (d) => { p.out += d; }); kids.push(p); return p; };
let bad = 0; const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) bad++; };
await acquireSlot();
const server = node('server/index.js', '--port', String(port), '--no-open'); await sleep(1200);
const info = await fetch(`http://localhost:${port}/info.json`).then((r) => r.json()); console.log('server', port, 'code', info.code, 'phones use', info.urls?.[0]?.url);
const browser = await puppeteer.launch({ executablePath: exe, headless: !args.includes('--headed'), args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
try {
  const hosts = new Set(), watch = (page, name) => { page.on('request', (r) => { if (/^(http|ws)/.test(r.url())) hosts.add(new URL(r.url()).hostname); }); page.on('pageerror', (e) => check(false, `${name}: ${e.message}`)); page.on('console', (m) => { if (m.type() === 'error') check(false, `${name}: ${m.text()}`); }); };
  const page = await browser.newPage(); watch(page, 'laptop'); await page.setViewport({ width: 1920, height: 1080 });
  await page.goto(`http://localhost:${port}/`); await page.waitForFunction('window.__ready === true', { timeout: 60000 });
  const shot = (p, n) => p.screenshot({ path: path.join(ROOT, `shots/e2e-${n}.png`) }), G = (js) => page.evaluate(js);
  await page.keyboard.press('Space'); await sleep(700); check(await G('__game.state') === 'lobby', 'Space opens the lobby');
  if (!(await G('__game.roster.length'))) { await page.keyboard.press('Space'); await sleep(200); } check(await G('__game.roster.map(p=>p.source).join()') === 'kb1', 'Space joins P1 on the left half of the keyboard');
  const pad = await (await browser.createBrowserContext()).newPage(); watch(pad, 'phone'); await pad.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const link = info.urls[0].url.includes('#') ? info.urls[0].url : `${info.urls[0].url}#${info.code}`; await pad.goto(link); await sleep(900); await shot(pad, 'pad-1-join');
  const tap = async (sel) => { const e = await pad.$(sel); if (e) await e.tap(); return !!e; };
  check(await tap('button.join'), 'the phone page shows JOIN over the network address'); await sleep(900); await shot(pad, 'pad-2-name'); await tap('button.done'); await sleep(900); await shot(pad, 'pad-2-car');
  check(await G('__game.roster.length') === 2, 'the phone sits in the lobby as P2');
  node('tools/fake-phone.mjs', '--url', `http://localhost:${port}`, '--n', '2', '--cars', 'motherlode,wishbone', '--quiet'); await sleep(1500); check(await G('__game.roster.length') === 4, 'two more phones fill the grid');
  const fifth = await (await browser.createBrowserContext()).newPage(); watch(fifth, 'fifth phone'); await fifth.setViewport({ width: 360, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true }); await fifth.goto(link); await sleep(900); await (await fifth.$('button.join')).tap(); await sleep(700);
  check(/GRID IS FULL/i.test(await fifth.evaluate("document.querySelector('.shut').innerText")), 'a fifth phone hears that the grid is full'); await shot(fifth, 'pad-6-full'); await fifth.close(); await page.bringToFront();
  await sleep(800); await shot(page, '1-lobby');
  check(await tap('button.ready'), 'the phone presses READY'); await page.bringToFront(); await page.keyboard.press('Space'); await sleep(500); console.log('     ready:', await G('__game.roster.map(p=>p.source+":"+p.ready).join(" ")'));
  if (await G('__game.state') === 'lobby') await page.keyboard.press('Space'); await sleep(900); check(await G('__game.state') === 'race', 'everybody ready starts the race'); await sleep(1200); await shot(page, '2-grid');
  const touch = await pad.createCDPSession(), send = (type, pts) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  await page.keyboard.down('KeyW'); await sleep(2600); await send('touchStart', [{ x: 200, y: 260, id: 0 }]); await send('touchMove', [{ x: 214, y: 260, id: 0 }]); await sleep(300); await send('touchStart', [{ x: 214, y: 260, id: 0 }, { x: 740, y: 320, id: 1 }]); await sleep(1700);
  const two = await G('(()=>{const c=__game.race.cars.find(c=>c.human===1);return{steer:c.steer,speed:c.speed,boosting:c.boosting,fuel:c.fuel/c.tank}})()'); console.log('     P2 by thumb:', JSON.stringify(two)); check(two.speed > 12, 'the phone car drives by itself (automatic gas)'); check(two.boosting, 'holding BOOST on the phone boosts');
  await shot(pad, 'pad-3-race'); await shot(page, '3-race'); await send('touchEnd', []); await page.keyboard.up('KeyW');
  check(await G('__game.race.cars.find(c=>c.human===0).speed') > 12, 'the keyboard car drives');
  const auto = () => G('__game.race.cars.find(c=>c.human===1).autopilot'), key = async (label) => { await pad.bringToFront(); await (await pad.$(`.race [aria-label="${label}"]`)).tap(); await sleep(250); };
  await key('Pause and options'); await tap('.leavegame'); await sleep(700); check(await auto(), 'a phone that leaves in the race hands its car to the autopilot'); await pad.bringToFront(); await tap('.retry'); await sleep(1400); check(!(await auto()), 'and gets it back when it joins again'); await page.bringToFront();
  await page.keyboard.press('Escape'); await sleep(500); check(await G('__game.state') === 'pause', 'Esc pauses'); await shot(page, '4-pause'); await shot(pad, 'pad-4-pause'); await page.keyboard.press('Escape'); await sleep(300);
  await G('(()=>{const r=__game.race;let n=0;while(r.cars.some(c=>c.human>=0&&!c.finished)&&n++<120*600)r.tick([null,null,null,null]);})()'); await sleep(5500);
  check(await G('__game.state') === 'results', 'the race ends with results'); await sleep(800); await shot(page, '5-results'); await shot(pad, 'pad-5-results');
  await page.keyboard.press('Enter'); await sleep(1200); check(await G('__game.state') === 'race' && await G('__game.race.time') < 0, 'again starts a new race with the same drivers');
  check([...hosts].every((h) => h === 'localhost' || net.isIPv4(h) && /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h)), `every request stayed on the local network: ${[...hosts].join(', ')}`);
  console.log('engine', JSON.stringify(await G('__game.engine.info')));
} catch (e) { check(false, e.stack); } finally { await browser.close(); for (const k of kids) k.kill(); if (bad) console.log(server.out.split('\n').slice(-6).join('\n')); }
console.log(bad ? `${bad} problem(s)` : 'all good'); process.exit(bad ? 1 : 0);
