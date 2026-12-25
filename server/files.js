// Static files. Same URL mapping as tools/static.mjs, plus /j (the phone page), path safety, 304s and
// byte ranges (iOS refuses to play a video from a server that ignores Range).
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.hdr': 'application/octet-stream', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };

/** Maps a URL path to { file, type }, or null when it must not be served. */
export function resolveFile(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split(/[?#]/)[0]); } catch { return null; }
  if (!p.startsWith('/') || p.includes('\0') || p.includes(':') || p.includes('\\') || p.split('/').some((s) => s.startsWith('.'))) return null;
  if (p === '/j' || p === '/j/') p = '/pad.html';
  if (p.endsWith('/')) p += 'index.html';
  let base = path.join(ROOT, 'public'), rel = p;
  if (p.startsWith('/vendor/three/')) { base = path.join(ROOT, 'node_modules', 'three'); rel = p.slice('/vendor/three'.length); }
  else if (p === '/vendor/qrcode.mjs') { base = path.join(ROOT, 'node_modules', 'qrcode-generator', 'dist'); rel = '/qrcode.mjs'; }
  const file = path.resolve(base, '.' + rel);
  const type = MIME[path.extname(file).toLowerCase()];
  return file.startsWith(base + path.sep) && type ? { file, type } : null;
}

export async function serveFile(req, res) {
  const hit = resolveFile(req.url || '/');
  const info = hit && await stat(hit.file).catch(() => null);
  if (!info?.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
  const etag = `"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}"`;
  const head = { 'content-type': hit.type, etag, 'cache-control': 'no-cache', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff',
    'x-bone-dry': '1' };                                            // net/host.js looks for this header to tell us from the dev server
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, head); return res.end(); }
  let start = 0, end = info.size - 1, code = 200;
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    if (r[1]) { start = Number(r[1]); if (r[2]) end = Math.min(end, Number(r[2])); }
    else start = Math.max(0, info.size - Number(r[2]));
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${info.size}` }); return res.end(); }
    code = 206; head['content-range'] = `bytes ${start}-${end}/${info.size}`;
  }
  head['content-length'] = Math.max(0, end - start + 1);
  res.writeHead(code, head);
  if (req.method === 'HEAD' || info.size === 0) return res.end();
  createReadStream(hit.file, { start, end }).on('error', () => res.destroy()).pipe(res);
}
