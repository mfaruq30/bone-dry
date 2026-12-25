// Headless screenshot + console capture for any page under public/. Uses the real GPU.
//   node tools/shot.mjs dev/cars.html --out shots/cars.png --wait 1500 --w 1280 --h 720
// Pass the page path WITHOUT a leading slash (Git Bash rewrites arguments that start with "/"). Query strings are fine: "dev/zone.html?zone=canyon".
// Options:
//   --out <png>      where to save (default shots/shot.png)
//   --wait <ms>      extra wait after load (default 1200). If the page sets window.__ready = true, we wait for that first (max 90 s).
//   --w/--h <px>     viewport (default 1280x720)
//   --eval "<js>"    expression evaluated in the page after the wait; its JSON result is printed
//   --keys "KeyW:1500,Space:400"   hold each key (event.code) for ms, in order, before the screenshot
//   --url <full>     use a full URL (e.g. the real game server) and do not start the static server
//   --mobile         emulate a phone (390x844, touch, DPR 3)
// Exit code 1 if the page threw an uncaught error or logged console.error.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { startStatic, ROOT } from './static.mjs';
import { acquireSlot } from './slot.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes('--' + n);
const VALUE_OPTS = new Set(['out', 'wait', 'w', 'h', 'eval', 'keys', 'url']);
let pagePath = '/';
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) { if (VALUE_OPTS.has(args[i].slice(2))) i++; continue; }
  let a = args[i].replace(/\\/g, '/');
  const git = a.indexOf('/Git/'); if (/^[A-Za-z]:/.test(a) && git >= 0) a = a.slice(git + 4);   // undo Git Bash path rewriting
  pagePath = a.startsWith('/') ? a : '/' + a; break;
}
const out = path.resolve(ROOT, opt('out', 'shots/shot.png'));
const wait = Number(opt('wait', 1200));
const W = Number(opt('w', 1280)), H = Number(opt('h', 720));

export const BROWSERS = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
export const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];

await acquireSlot();
const exe = BROWSERS.find((p) => fs.existsSync(p));
const st = opt('url') ? null : await startStatic(0);
const url = opt('url') || `http://127.0.0.1:${st.port}${pagePath}`;
const browser = await puppeteer.launch({ executablePath: exe, headless: true, args: GPU_ARGS });
let bad = 0;
try {
  const page = await browser.newPage();
  if (flag('mobile')) await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  else await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  page.on('console', (m) => { const t = m.type(); if (t === 'error') bad++; if (t !== 'debug') console.log(`[console.${t}] ${m.text()}`); });
  page.on('pageerror', (e) => { bad++; console.log(`[pageerror] ${e.message}`); });
  page.on('requestfailed', (r) => console.log(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) console.log(`[http ${r.status()}] ${r.url()}`); });
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction('window.__ready === true || window.__ready === undefined', { timeout: 90000 }).catch(() => console.log('[shot] __ready never became true'));
  const keys = opt('keys');
  if (keys) for (const k of keys.split(',')) { const [code, ms] = k.split(':'); await page.keyboard.down(code); await new Promise((r) => setTimeout(r, Number(ms || 200))); await page.keyboard.up(code); }
  await new Promise((r) => setTimeout(r, wait));
  const ev = opt('eval');
  if (ev) console.log('[eval] ' + JSON.stringify(await page.evaluate(ev)));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  console.log(`[shot] saved ${path.relative(ROOT, out)}`);
} finally {
  await browser.close();
  st?.server.close();
}
process.exit(bad ? 1 : 0);
