// Shared static file mapping for dev tools. The real game server (server/) must serve the same URLs.
//   /                 -> public/
//   /vendor/three/*   -> node_modules/three/*   (build/ and examples/jsm/)
//   /vendor/qrcode.mjs-> node_modules/qrcode-generator/dist/qrcode.mjs
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.hdr': 'application/octet-stream', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };

export function resolveUrl(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  let base = path.join(ROOT, 'public'), rel = p;
  if (p.startsWith('/vendor/three/')) { base = path.join(ROOT, 'node_modules', 'three'); rel = p.slice('/vendor/three'.length); }
  else if (p === '/vendor/qrcode.mjs') { base = path.join(ROOT, 'node_modules', 'qrcode-generator', 'dist'); rel = '/qrcode.mjs'; }
  const file = path.resolve(base, '.' + rel);
  if (!file.startsWith(base + path.sep)) return null;
  return file;
}

export function startStatic(port = 0) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      if (req.url === '/favicon.ico') { res.writeHead(204); return res.end(); }
      const file = resolveUrl(req.url || '/');
      const type = file && MIME[path.extname(file)];
      if (!file || !type) { res.writeHead(404); return res.end('not found'); }
      try { const buf = await readFile(file); res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); res.end(buf); }
      catch { res.writeHead(404); res.end('not found'); }
    });
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { port } = await startStatic(Number(process.argv[2] || 8399));
  console.log(`dev static server: http://127.0.0.1:${port}`);
}
