// Builds public/pad/awake.mp4: ten seconds of black picture and silent sound, used to keep phone screens on.
// Over plain http there is no Wake Lock, and iOS only stays awake for a video that has an audio track, is not muted
// and does not use the loop attribute (docs/research/phone-controller.md section 7). Run once: node tools/make-awake.mjs
// Chrome encodes the frames (WebCodecs), the small muxer below writes a plain, fast-start MP4.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { startStatic, ROOT } from './static.mjs';

const SECONDS = 10, FPS = 4, SIZE = 64, RATE = 44100;
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const st = await startStatic(0);
const browser = await puppeteer.launch({ executablePath: exe, headless: true });
let media;
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${st.port}/js/config.js`);       // any page on a secure origin will do
  media = await page.evaluate(async ({ SECONDS, FPS, SIZE, RATE }) => {
    const b64 = (buf) => { let s = ''; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s); };
    const collect = () => { const o = { chunks: [], config: null, error: null }; o.output = (c, meta) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); o.chunks.push({ key: c.type === 'key', data: b64(d) }); if (meta?.decoderConfig?.description) o.config ??= b64(meta.decoderConfig.description.buffer ?? meta.decoderConfig.description); }; return o; };
    const v = collect(), a = collect();
    const ve = new VideoEncoder({ output: v.output, error: (e) => { v.error = String(e); } });
    ve.configure({ codec: 'avc1.42001e', width: SIZE, height: SIZE, bitrate: 20000, framerate: FPS, avc: { format: 'avc' } });
    const c = new OffscreenCanvas(SIZE, SIZE); c.getContext('2d').fillRect(0, 0, SIZE, SIZE);
    for (let i = 0; i < SECONDS * FPS; i++) { const f = new VideoFrame(c, { timestamp: i * 1e6 / FPS, duration: 1e6 / FPS }); ve.encode(f, { keyFrame: i % FPS === 0 }); f.close(); }
    await ve.flush();
    const ae = new AudioEncoder({ output: a.output, error: (e) => { a.error = String(e); } });
    ae.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 1, bitrate: 96000 });
    for (let i = 0; i < SECONDS * RATE / 1024; i++) { const d = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: 1024, numberOfChannels: 1, timestamp: i * 1024 * 1e6 / RATE, data: new Float32Array(1024) }); ae.encode(d); d.close(); }
    await ae.flush();
    return { video: { chunks: v.chunks, config: v.config, error: v.error }, audio: { chunks: a.chunks, config: a.config, error: a.error } };
  }, { SECONDS, FPS, SIZE, RATE });
} finally { await browser.close(); st.server.close(); }
if (media.video.error || media.audio.error) throw new Error(media.video.error ?? media.audio.error);

const u8 = (...n) => Buffer.from(n), u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; }, u32 = (...n) => { const b = Buffer.alloc(4 * n.length); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]); };
const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
const unity = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), zero = (n) => Buffer.alloc(n);

const tracks = [
  { id: 1, kind: 'vide', scale: FPS * 256, delta: 256, ...media.video }, { id: 2, kind: 'soun', scale: RATE, delta: 1024, ...media.audio },
].map((t) => { const samples = t.chunks.map((c) => Buffer.from(c.data, 'base64')); return { ...t, samples, keys: t.chunks.flatMap((c, i) => (c.key ? [i + 1] : [])), config: Buffer.from(t.config, 'base64'), length: samples.length * t.delta }; });

function sampleEntry(t) {
  if (t.kind === 'vide') return box('avc1', zero(6), u16(1), zero(16), u16(SIZE), u16(SIZE), u32(0x480000, 0x480000, 0), u16(1), zero(32), u16(24), u16(0xffff), box('avcC', t.config));
  const tag = (n, ...p) => { const b = Buffer.concat(p); return Buffer.concat([u8(n, b.length), b]); };
  const esds = tag(3, u16(2), u8(0), tag(4, u8(0x40, 0x15), zero(3), u32(96000, 96000), tag(5, t.config)), tag(6, u8(2)));
  return box('mp4a', zero(6), u16(1), zero(8), u16(1), u16(16), zero(4), u32(RATE * 65536), full('esds', 0, esds));
}
function trak(t, offset) {
  const ms = Math.round(t.length / t.scale * 1000), video = t.kind === 'vide';
  const stbl = box('stbl', full('stsd', 0, u32(1), sampleEntry(t)), full('stts', 0, u32(1, t.samples.length, t.delta)), ...(video ? [full('stss', 0, u32(t.keys.length, ...t.keys))] : []),
    full('stsc', 0, u32(1, 1, t.samples.length, 1)), full('stsz', 0, u32(0, t.samples.length, ...t.samples.map((s) => s.length))), full('stco', 0, u32(1, offset)));
  return box('trak', full('tkhd', 3, u32(0, 0, t.id, 0, ms), zero(8), u16(0), u16(0), u16(video ? 0 : 0x100), u16(0), unity, u32(video ? SIZE << 16 : 0, video ? SIZE << 16 : 0)),
    box('mdia', full('mdhd', 0, u32(0, 0, t.scale, t.length), u16(0x55c4), u16(0)), full('hdlr', 0, u32(0), Buffer.from(t.kind), zero(12), Buffer.from('bonedry\0')),
      box('minf', video ? full('vmhd', 1, zero(8)) : full('smhd', 0, zero(4)), box('dinf', full('dref', 0, u32(1), full('url ', 1))), stbl)));
}
const moov = (offsets) => box('moov', full('mvhd', 0, u32(0, 0, 1000, SECONDS * 1000, 0x10000), u16(0x100), zero(10), unity, zero(24), u32(3)), ...tracks.map((t, i) => trak(t, offsets[i])));
const ftyp = box('ftyp', Buffer.from('isom'), u32(0x200), Buffer.from('isomiso2avc1mp41'));
const first = ftyp.length + moov([0, 0]).length + 8, sizes = tracks.map((t) => t.samples.reduce((n, s) => n + s.length, 0));
const out = path.join(ROOT, 'public/pad/awake.mp4');
fs.writeFileSync(out, Buffer.concat([ftyp, moov([first, first + sizes[0]]), box('mdat', ...tracks.flatMap((t) => t.samples))]));
console.log(`${out}  ${fs.statSync(out).size} bytes, ${tracks.map((t) => `${t.kind} ${t.samples.length} samples`).join(', ')}`);
