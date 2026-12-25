// One lap in pictures: drives the real game and saves a frame every few seconds. node tools/tour.mjs [--n 12] [--players 1] [--car kingsnake] [--w 1280 --h 720] [--q high] [--from 0] [--to 72]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { startStatic, ROOT } from './static.mjs';
import { acquireSlot } from './slot.mjs';
const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; };
const n = +opt('n', 12), W = +opt('w', 1280), H = +opt('h', 720), from = +opt('from', 0), to = +opt('to', 72), out = opt('out', 'tour');
await acquireSlot(); const st = await startStatic(0);
const browser = await puppeteer.launch({ executablePath: ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p)), headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio', '--disable-background-timer-throttling'] });
try {
  const page = await browser.newPage(); await page.setViewport({ width: W, height: H }); page.on('pageerror', (e) => console.log('ERR', e.message)); page.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text()); });
  await page.goto(`http://127.0.0.1:${st.port}/index.html?auto=${opt('players', 1)}&demo&seed=${opt('seed', 5)}&q=${opt('q', 'high')}&cars=${opt('car', 'kingsnake')}`); await page.waitForFunction('window.__ready === true', { timeout: 60000 });
  for (let i = 0; i < n; i++) {
    const t = from + (to - from) * i / Math.max(1, n - 1);
    const s = await page.evaluate(async (t) => { const r = __game.race; while (r.time < t - 1) r.tick([null, null, null, null]); await new Promise((f) => setTimeout(f, 1000)); const c = __game.views[0].car; return `${c.zone} s ${c.s.toFixed(0)} ${(c.speed * 3.6).toFixed(0)} km/h ${JSON.stringify(__game.engine.info)}`; }, t);
    const f = `shots/${out}-${String(i).padStart(2, '0')}.png`; await page.screenshot({ path: path.join(ROOT, f) }); console.log(f, `t ${t.toFixed(0)}`, s);
  }
} finally { await browser.close(); st.server.close(); }
