// How fast is the real game? Prints one table per question. Uses the real GPU, no frame cap, and a clock that moves 1/60 s per
// frame, so a whole lap is simulated and drawn exactly as in play, only as fast as the machine can.
//   node tools/perf.mjs                          laps for 1-4 players at 1920x1080 and 2560x1600 on high (about 5 minutes)
//   node tools/perf.mjs --players 1,4 --size 1920x1080 --q low,high --lap 40      fewer or other cases; --lap = seconds of racing
//   node tools/perf.mjs load                     click to title: cold cache, then warm, with the time of each step
//   node tools/perf.mjs memory [--n 10]          rematches: geometries, textures, programs, JS heap and GPU memory must not grow
//   node tools/perf.mjs pace [--players 1]       real clock on the real panel (an off-screen window): how even the frames are
//   node tools/perf.mjs resize                   frame cost while the window changes size, and after
//   --alone     wait until no other test browser runs, keep them out meanwhile, and run ahead of other programs (honest numbers on a shared machine)
//   In the table: ms = time from frame to frame, hitches = frames over 25 ms and twice their neighbours, cpu = time inside our code, work = processor time the page really used per frame (other programs do not count).
//   --slow      list every hitch (over 25 ms and twice its neighbours) with what happened in it
//   --split stack   two players above each other
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { startStatic, ROOT } from './static.mjs';
import { acquireSlot } from './slot.mjs';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : d; }, has = (n) => args.includes('--' + n);
const mode = args[0] && !args[0].startsWith('--') ? args[0] : 'lap', list = (n, d) => opt(n, d).split(',');
const HITCH = 25, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EXE = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const FLAGS = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--enable-precise-memory-info'];
const UNCAPPED = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];

for (let i = 0; i < (has('alone') ? Number(process.env.BONE_DRY_SLOTS || 3) : 1); i++) await acquireSlot();

/** Runs in the page before the game: a steerable clock, and a note of every frame and every GPU time the engine reads. */
function probe(fixed) {
  const P = window.__perf = { fixed, on: false, frames: [], gpu: [] }, raf = window.requestAnimationFrame.bind(window); let clock = 0, seen = 0, last = 0, before = null;
  const snap = () => { const g = window.__game, i = g?.engine.renderer.info; return i ? { programs: i.programs.length, textures: i.memory.textures, geometries: i.memory.geometries, heap: performance.memory.usedJSHeapSize } : null; };
  window.requestAnimationFrame = (cb) => raf((t) => {
    if (t !== seen) { seen = t; clock = (clock || performance.now()) + P.fixed * 1000; }
    const t0 = performance.now(); cb(P.fixed ? clock : t); const cpu = performance.now() - t0; if (!P.on) { last = 0; return; }
    const g = window.__game, r = g.engine.renderer.info.render, now = snap(), c = g.views[0]?.car;
    if (last) P.frames.push([t0 - last, cpu, r.calls, r.triangles, before ? now.programs - before.programs : 0, before ? now.textures - before.textures : 0, before ? now.geometries - before.geometries : 0, before ? Math.round((now.heap - before.heap) / 1024) : 0, c ? c.zone : g.state, +(g.race?.time ?? 0).toFixed(2)]);
    last = t0; before = now;
  });
  const get = WebGL2RenderingContext.prototype.getQueryParameter;
  WebGL2RenderingContext.prototype.getQueryParameter = function (q, what) { const v = get.call(this, q, what); if (P.on && what === 0x8866 && v > 1e4) P.gpu.push(v / 1e6); return v; };
}

const sorted = (a) => Float64Array.from(a).sort(), at = (s, p) => (s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0);
/** Frames a player feels: over 25 ms, and at least twice as long as the frames around them. */
const hitches = (frames) => frames.filter((f, i) => f[0] > HITCH && f[0] > 2 * at(sorted(frames.slice(Math.max(0, i - 20), i + 20).map((q) => q[0])), 0.5));
const f1 = (v) => v.toFixed(1), k = (v) => (v / 1e6).toFixed(2);
function table(head, rows) { const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length))); const line = (r) => r.map((c, i) => String(c).padStart(w[i])).join('  '); console.log(line(head)); console.log(w.map((n) => '-'.repeat(n)).join('  ')); for (const r of rows) console.log(line(r)); }

async function open(url, { w = 1920, h = 1080, fixed = 1 / 60, flags = UNCAPPED, headless = true, dir } = {}) {
  const browser = await puppeteer.launch({ executablePath: EXE, headless, args: [...FLAGS, ...flags], userDataDir: dir, defaultViewport: headless ? { width: w, height: h } : null });
  const page = await browser.newPage(); page.on('pageerror', (e) => console.log('PAGE ERROR', e.message)); page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
  await page.evaluateOnNewDocument(probe, fixed); if (url) { await page.goto(url); await page.waitForFunction('window.__ready === true', { timeout: 120000 }); }
  return { browser, page };
}
const gameUrl = (port, players, q, extra = '') => `http://127.0.0.1:${port}/index.html?auto=${players}&demo&seed=5&q=${q}&cars=kingsnake,oxcart,wishbone,motherlode${extra}`;
const useSplit = (page) => (opt('split') ? page.evaluateOnNewDocument((s) => { localStorage.setItem('bone-dry-settings-2', JSON.stringify({ split: s })); }, opt('split')) : null);

const shell = (command) => { try { return execFileSync('powershell', ['-NoProfile', '-Command', command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const family = (browser) => `$k=@(${browser.process().pid}); $k+=(Get-CimInstance Win32_Process -Filter "ParentProcessId=${browser.process().pid}").ProcessId;`;
/** GPU memory of one browser in MB, from the same Windows counters Task Manager shows. */
const gpuMemory = (browser) => Math.round(Number(shell(`${family(browser)} (Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue).CounterSamples | Where-Object { $p=[int]($_.InstanceName -split '_')[1]; $k -contains $p } | Measure-Object CookedValue -Sum | ForEach-Object { $_.Sum }`)) / 1048576);
/** With --alone the browser goes ahead of whatever else keeps the processor busy. */
function goFirst(browser) { if (has('alone')) for (const pid of shell(`${family(browser)} $k`).split(/\s+/)) try { os.setPriority(Number(pid), os.constants.priority.PRIORITY_HIGH); } catch { /* gone already */ } }

async function lap() {
  const st = await startStatic(0), rows = [], slow = [], seconds = Number(opt('lap', 74));
  for (const q of list('q', 'high')) for (const size of list('size', '1920x1080,2560x1600')) for (const n of list('players', '1,2,3,4')) {
    const [w, h] = size.split('x').map(Number), { browser, page } = await open(null, { w, h });
    try {
      await useSplit(page); await page.goto(gameUrl(st.port, n, q)); await page.waitForFunction('window.__ready === true', { timeout: 120000 }); goFirst(browser);
      const cdp = await page.createCDPSession(), own = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000; await cdp.send('Performance.enable', { timeDomain: 'threadTicks' }); const before = await own();
      await page.evaluate(() => { __perf.on = true; });
      await page.waitForFunction(`__game.race.time > ${seconds}`, { timeout: 300000, polling: 500 });
      const r = await page.evaluate(() => { __perf.on = false; return { frames: __perf.frames, gpu: __perf.gpu, scale: __game.engine.info.scale, gl: (() => { const g = __game.engine.renderer.getContext(), e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''; })() }; });
      const work = (await own() - before) / r.frames.length; if (!rows.length) console.log(r.gl);
      const ms = sorted(r.frames.map((f) => f[0])), cpu = sorted(r.frames.map((f) => f[1])), gpu = sorted(r.gpu), calls = sorted(r.frames.map((f) => f[2])), tris = sorted(r.frames.map((f) => f[3])), late = hitches(r.frames);
      rows.push([q, size, n, f1(at(ms, 0.5)), f1(at(ms, 0.95)), f1(at(ms, 0.99)), f1(at(ms, 1)), late.length, f1(work), f1(at(cpu, 0.5)), f1(at(cpu, 0.99)), f1(at(gpu, 0.5)), f1(at(gpu, 0.95)), Math.round(at(calls, 0.5)), Math.round(at(calls, 1)), k(at(tris, 0.5)), k(at(tris, 1)), r.scale, gpuMemory(browser)]);
      for (const f of late) slow.push([`${q} ${size} ${n}p`, f[9], f[8], f1(f[0]), f1(f[1]), f[4], f[5], f[6], f[7]]);
      console.log(rows.at(-1).join('  '));
    } finally { await browser.close(); }
  }
  st.server.close(); console.log('');
  table(['quality', 'size', 'views', 'ms p50', 'p95', 'p99', 'max', 'hitches', 'work', 'cpu p50', 'cpu p99', 'gpu p50', 'gpu p95', 'calls', 'max', 'Mtris', 'max', 'scale', 'GPU MB'], rows);
  if (has('slow') && slow.length) { console.log(''); table(['case', 'race s', 'zone', 'ms', 'cpu', '+programs', '+textures', '+geometries', 'heap KB'], slow); }
}

async function load() {
  const port = Number(opt('port', 8391)), server = spawn(process.execPath, ['server/index.js', '--port', String(port), '--no-open'], { cwd: ROOT, stdio: 'ignore' }), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bone-dry-perf-')), rows = [], q = opt('q', 'high'); await sleep(1500);
  try {
    for (const name of ['cold', 'warm', 'warm again']) {
      const { browser, page } = await open(null, { dir, flags: [], fixed: 0 }); let net = 0, files = 0; const cdp = await page.createCDPSession(); await cdp.send('Network.enable'); await cdp.send('Performance.enable', { timeDomain: 'threadTicks' }); goFirst(browser); cdp.on('Network.loadingFinished', (e) => { net += e.encodedDataLength; files++; });
      await page.goto(`http://localhost:${port}/?q=${q}`); await page.waitForFunction('window.__ready === true', { timeout: 120000 }); const total = Math.round(await page.evaluate(() => performance.now())), work = Math.round((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000); await page.evaluate(() => { __perf.on = true; }); await sleep(4000);
      const r = await page.evaluate(() => ({ marks: performance.getEntriesByType('mark').filter((m) => m.name.startsWith('boot:')).map((m) => [m.name.slice(5), Math.round(m.startTime)]), late: __perf.frames.filter((f) => f[0] > 34).map((f) => Math.round(f[0])), after: __game.engine.renderer.info.programs.length }));
      rows.push([name, files, (net / 1048576).toFixed(1), ...r.marks.map((m, i) => m[1] - (i ? r.marks[i - 1][1] : 0)), total, work, r.late.join(' ') || '-']); rows.head = r.marks.map((m) => m[0]); await browser.close(); await sleep(500);
    }
    table(['cache', 'files', 'MB', ...rows.head, 'TOTAL ms', 'work ms', 'late frames in the first 4 s'], rows);
  } finally { server.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

async function memory() {
  const st = await startStatic(0), rows = [], n = Number(opt('n', 10)), { browser, page } = await open(gameUrl(st.port, opt('players', '4'), opt('q', 'high')));
  try {
    const cdp = await page.createCDPSession();
    for (let i = 0; i <= n; i++) {
      await page.evaluate(() => { const r = __game.race; let c = 0; while (r.time < 60 && c++ < 9000) r.tick([null, null, null, null]); }); await sleep(1500); await cdp.send('HeapProfiler.collectGarbage'); await sleep(300);
      const m = await page.evaluate(() => { const i = __game.engine.renderer.info; let objects = 0; __game.engine.scene.traverse(() => objects++); return [i.memory.geometries, i.memory.textures, i.programs.length, objects, +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), document.querySelectorAll('*').length]; });
      rows.push([i, ...m, i % 5 ? '' : gpuMemory(browser)]);
      if (i < n) await page.evaluate((title) => { if (title) __game.setState('title'); __game.begin({ roster: [...__game.roster] }); }, i % 3 === 2);
    }
    table(['rematch', 'geometries', 'textures', 'programs', 'objects', 'JS heap MB', 'DOM nodes', 'GPU MB'], rows);
  } finally { await browser.close(); st.server.close(); }
}

/** The panel's own refresh drives the page here. The window sits outside the desktop. */
async function pace() {
  const st = await startStatic(0), rows = [];
  for (const n of list('players', '1,2,4')) {
    const [w, h] = opt('size', '2560x1600').split('x').map(Number), { browser, page } = await open(gameUrl(st.port, n, opt('q', 'high')), { fixed: 0, headless: false, flags: ['--window-position=-6000,-6000', `--window-size=${w},${h}`, '--disable-features=CalculateNativeWinOcclusion'] });
    try {
      await page.evaluate(() => { __perf.steps = []; const r = __game.engine.render; __game.engine.render = (v, dt) => { __perf.steps.push(dt * 1000); r(v, dt); }; __perf.on = true; }); await sleep(Number(opt('wait', 15)) * 1000);
      const r = await page.evaluate(() => ({ steps: __perf.steps.slice(60), calls: __perf.frames.map((f) => f[0]), size: `${innerWidth}x${innerHeight}`, info: __game.engine.info })), s = sorted(r.steps), mid = at(s, 0.5), off = r.steps.filter((v) => Math.abs(v - mid) > mid * 0.25).length;
      rows.push([n, r.size, f1(1000 / at(sorted(r.calls), 0.5)), f1(1000 / mid), f1(mid), f1(at(s, 0.99)), f1(at(s, 1)), `${(off / s.length * 100).toFixed(1)} %`, r.info.scale]);
    } finally { await browser.close(); }
  }
  st.server.close(); table(['views', 'window', 'panel Hz', 'drawn fps', 'ms p50', 'p99', 'max', 'uneven frames', 'scale'], rows);
}

async function resize() {
  const st = await startStatic(0), rows = [], { browser, page } = await open(gameUrl(st.port, opt('players', '2'), opt('q', 'high')));
  try {
    for (const [w, h] of [[1920, 1080], [1280, 720], [2560, 1600], [900, 1400], [1920, 1080]]) {
      await page.evaluate(() => { __perf.frames.length = 0; __perf.on = true; }); await page.setViewport({ width: w, height: h }); await sleep(2500);
      const r = await page.evaluate(() => { __perf.on = false; const c = document.getElementById('gl'), i = __game.engine.renderer.info; return { ms: __perf.frames.map((f) => f[0]), size: `${c.width}x${c.height}`, textures: i.memory.textures, geometries: i.memory.geometries, programs: i.programs.length }; }), s = sorted(r.ms);
      rows.push([`${w}x${h}`, r.size, f1(at(s, 0.5)), f1(at(s, 1)), r.ms.filter((v) => v > HITCH).length, r.textures, r.geometries, r.programs]);
    }
    table(['window', 'canvas', 'ms p50', 'max', `>${HITCH}ms`, 'textures', 'geometries', 'programs'], rows);
  } finally { await browser.close(); st.server.close(); }
}

await ({ lap, load, memory, pace, resize }[mode] ?? lap)();
process.exit(0);
