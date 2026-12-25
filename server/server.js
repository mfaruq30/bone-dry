// One port for everything: files over http, phones and the laptop page over WebSocket.
import http from 'node:http';
import { serveFile } from './files.js';
import { lanCandidates } from './lan.js';
import { createRelay, isLoopback } from './relay.js';
import { PORT } from '../public/js/config.js';

/**
 * Starts the game server. Rejects with the listen error (EADDRINUSE, EACCES) so the caller can choose another port.
 * `lan` is for tests: a function returning [{ name, address }] in place of the real network list.
 */
export async function startServer({ port = PORT, bind = '0.0.0.0', code, log, lan = lanCandidates, relay: relayOptions = {} } = {}) {
  const relay = createRelay({ ...relayOptions, ...(code && { code }), ...(log && { log }) });
  let allowed = new Set(), addresses = [], urls = [], actual = port;

  const server = http.createServer((req, res) => {
    const plain = (status, text = '', head = {}) => { res.writeHead(status, { 'content-type': 'text/plain', ...head }); res.end(text); };
    if (!allowed.has(req.headers.host)) return plain(421, 'BONE DRY is here, but not at this address. Use the one on the laptop screen.');          // stops other web pages reaching us through a DNS trick
    if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405);
    const outside = !isLoopback(req.socket.remoteAddress);
    if (outside && relay.reach === 'waiting') relay.setNet({ reach: 'seen' });
    if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (req.url === '/info.json') return outside ? plain(404) : plain(200, JSON.stringify({ game: 'BONE DRY', port: actual, code: relay.code, urls, reach: relay.reach, phones: relay.list() }), { 'content-type': 'application/json' });      // for tools/ on this laptop
    const page = req.url.split('?')[0]; if (outside && page !== '/j' && !page.slice(1).includes('.') && !page.slice(1).includes('/')) return plain(302, '', { location: '/j' });      // a typed address: anything that is not a file is the phone page
    serveFile(req, res).catch(() => { if (!res.headersSent) plain(500); else res.destroy(); });
  });
  server.requestTimeout = 15_000;

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    const no = () => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    const host = req.headers.host, ip = req.socket.remoteAddress ?? '';
    if (!allowed.has(host) || req.headers.origin !== `http://${host}`) return no();  // only the pages we served may open a socket
    if (req.url === '/ws/host') return isLoopback(ip) && /^(localhost|127\.0\.0\.1):/.test(host) ? relay.hostUpgrade(req, socket, head) : no();
    if (req.url === '/ws/pad' && relay.padAllowed()) return relay.padUpgrade(req, socket, head, ip);
    no();
  });

  await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, bind, () => { server.off('error', bad); ok(); }); });
  actual = server.address().port;

  // The address changes when Wi-Fi reconnects or a hotspot is switched on, so keep looking.
  async function look() {
    const next = await lan();
    const key = next.map((a) => a.address).join();
    if (urls.length && key === addresses.map((a) => a.address).join()) return;
    addresses = next;
    allowed = new Set(['localhost', '127.0.0.1', ...next.map((a) => a.address)].map((h) => `${h}:${actual}`));
    urls = next.map((a) => ({ url: `http://${a.address}:${actual}/j#${relay.code}`, name: a.name }));
    relay.setNet({ urls });
  }
  await look();
  const watch = setInterval(() => look().catch(() => {}), 5000);
  watch.unref();

  return {
    port: actual, code: relay.code, relay,
    get urls() { return urls; },
    close: () => new Promise((done) => { clearInterval(watch); relay.close(); server.close(done); server.closeAllConnections(); }),
  };
}
