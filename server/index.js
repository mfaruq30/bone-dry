// npm start
//   --port 9000     another port (or BONE_DRY_PORT)
//   --no-open       do not open the browser (or BONE_DRY_NO_OPEN=1)
//   --code ABC234   fixed join code, for tests (or BONE_DRY_CODE)
import { spawn } from 'node:child_process';
import { startServer } from './server.js';
import { sessionCode } from './session.js';
import { banner, dim, red } from './console.js';
import { PORT } from '../public/js/config.js';

const args = process.argv.slice(2);
const opt = (name, env) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : process.env[env]; };
const wanted = Number(opt('port', 'BONE_DRY_PORT')) || PORT;
const fixed = opt('code', 'BONE_DRY_CODE')?.toUpperCase();
const open = !args.includes('--no-open') && process.env.BONE_DRY_NO_OPEN !== '1';
const TRIES = 8;

const stamp = () => new Date().toTimeString().slice(0, 5);
const log = (text) => console.log(`  ${dim(stamp())}  ${text}`);
const running = (port) => fetch(`http://localhost:${port}/info.json`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).then((i) => i.game === 'BONE DRY').catch(() => false);

async function start() {
  for (let port = wanted; port < wanted + TRIES; port++) {
    try { return await startServer({ port, code: fixed ?? sessionCode(port), log }); }
    catch (e) {
      if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
      if (port === wanted && await running(port)) {                // a second game would get a port the firewall does not know
        console.log(`\n  BONE DRY is already running: http://localhost:${port}\n  To restart it, press Ctrl+C in its own window first.\n`);
        if (open) openBrowser(`http://localhost:${port}`);
        setTimeout(() => process.exit(0), 500); return null;
      }
      console.log(`  Port ${port} is taken. Trying ${port + 1}. ${dim('Phones may need the firewall opened for it.')}`);
    }
  }
  console.error(red(`\n  Ports ${wanted} to ${wanted + TRIES - 1} are all taken. Try: npm start -- --port 9000\n`));
  process.exit(1);
}

function openBrowser(url) {
  const [cmd, list] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const p = spawn(cmd, list, { stdio: 'ignore', detached: true, windowsVerbatimArguments: true, windowsHide: true });
  p.on('error', () => console.log(`  Could not open a browser. Open ${url} yourself.`));
  p.unref();
}

const game = await start();
if (game) {
  console.log(banner({ port: game.port, code: game.code, urls: game.urls }));
  if (open) openBrowser(`http://localhost:${game.port}`);

  let first = game.urls[0]?.url;
  setInterval(() => {
    const now = game.urls[0]?.url;
    if (now === first) return;
    first = now;
    console.log(now ? banner({ port: game.port, code: game.code, urls: game.urls }) : `  ${red('The Wi-Fi went away.')} Phones come back when it does.`);
  }, 5000).unref();

  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(0);
    stopping = true;
    console.log('\n  Tank empty. Bye.\n');
    setTimeout(() => process.exit(0), 1000).unref();
    await game.close();
    process.exit(0);
  };
  process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop);
}
