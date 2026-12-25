// Pretend phones, to test the real game with four players and no phones.
//   node tools/fake-phone.mjs --n 4                 joins the server on this laptop (it asks the server for the code)
//   --url http://localhost:8377   another server     --code K7QX2M   needed when the server is on another computer
//   --drive weave | hold | still  weave (default): gentle S-curves, boost in bursts, pumps when low. hold: boost all the time.
//   --cars kingsnake,oxcart       which cars          --names A,B     --start  press START once everybody is ready
//   --drop 20                     after 20 s of racing the last phone loses its connection for 4 s, then returns
//   --quiet                       no status line      Ctrl+C leaves the game.
import WebSocket from 'ws';
import { PORT } from '../public/js/config.js';
import { CAR_IDS } from '../public/js/sim/cars.js';
import { packInput, PACKET, BIT } from '../public/js/net/protocol.js';

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; }, has = (n) => args.includes(`--${n}`);
const url = (opt('url', `http://localhost:${process.env.BONE_DRY_PORT || PORT}`)).replace(/\/$/, ''), count = Math.max(1, Number(opt('n', 1))), mode = opt('drive', 'weave');
const cars = opt('cars', '').split(',').filter(Boolean), names = opt('names', 'ALPHA,BRAVO,CHARLIE,DELTA').split(',');
const code = opt('code') ?? await fetch(`${url}/info.json`).then((r) => r.json()).then((i) => i.code).catch(() => null);
if (!code) { console.error(`No BONE DRY server at ${url}. Start it with: npm start -- --no-open`); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Phone {
  constructor(i) { this.i = i; this.state = { phase: 'lobby', hud: null, lobby: null, slot: -1 }; this.seq = 0; this.item = 0; this.born = performance.now(); this.slowSince = 0; this.stats = { hud: 0, fx: 0, rtt: null }; this.pumping = false; }
  connect() {
    const ws = this.ws = new WebSocket(`${url.replace('http', 'ws')}/ws/pad`, { origin: url });
    ws.on('open', () => this.say({ t: 'hello', code, name: names[this.i] ?? `BOT ${this.i + 1}`, carId: cars[this.i] ?? CAR_IDS[this.i % CAR_IDS.length], token: this.token }));
    ws.on('message', (d) => this.hear(JSON.parse(d)));
    ws.on('close', (c, why) => { if (this.ws === ws && c >= 4000) console.log(`\nphone ${this.i + 1}: closed ${c} ${why}`); });
    ws.on('error', (e) => console.log(`\nphone ${this.i + 1}: ${e.message}`));
    return new Promise((r) => { this.joined = r; });
  }
  say(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  hear(m) {
    const s = this.state;
    if (m.t === 'you') { Object.assign(s, { slot: m.slot, phase: m.phase, lobby: m.lobby }); this.token = m.token; if (m.phase !== 'race') setTimeout(() => this.say({ t: 'ready', on: true }), 150 + this.i * 100); this.joined?.(); }
    else if (m.t === 'phase') { if (m.phase === 'lobby' && s.phase !== 'lobby') setTimeout(() => this.say({ t: 'ready', on: true }), 400); if (m.phase === 'results') setTimeout(() => this.say({ t: 'again', on: true }), 1500); s.phase = m.phase; s.hud = null; }
    else if (m.t === 'slot') s.slot = m.slot; else if (m.t === 'hud') { s.hud = m; this.stats.hud++; } else if (m.t === 'fx') { this.stats.fx++; this.fx = m.k; } else if (m.t === 'k' && m.e != null) this.stats.rtt = (Math.round(performance.now()) - m.e) & 0xffff;
  }
  /** The driving: no idea where the road is, so gentle curves, and what the phone screen says about fuel. */
  think() {
    const h = this.state.hud, t = (performance.now() - this.born) / 1000 + this.i * 1.7; let bits = 0, steer = 0;
    if (!h || this.state.phase !== 'race' || mode === 'still') return { bits, steer };
    if (h.s === 'cd') return { bits: h.cd < 1.02 ? BIT.BOOST : 0, steer };
    steer = Math.sin(t * 0.9) * 0.22;
    if (h.s === 'bay' && h.f < 0.6) this.pumping = true; if (h.f > 0.85 || h.s === 'go') this.pumping = false;
    if (this.pumping) return { bits: BIT.BRAKE, steer: 0 };
    if (mode === 'hold' || (h.f > 0.3 && t % 6 < 1.4)) bits |= BIT.BOOST; if (t % 11 > 10.2) { bits |= BIT.BRAKE; steer = Math.sign(steer) * 0.7; }
    if (h.it && t % 4 < 0.05) this.item++;
    if (h.v < 12 && h.s === 'go') { this.slowSince ||= t; if (t - this.slowSince > 3) bits |= BIT.RESET; if (t - this.slowSince > 3.8) this.slowSince = t; } else this.slowSince = 0;
    return { bits, steer };
  }
  send() { if (this.ws?.readyState !== 1 || this.ws.bufferedAmount) return; const b = Buffer.alloc(PACKET); packInput(new DataView(b.buffer, b.byteOffset, PACKET), { ...this.think(), seq: ++this.seq, item: this.item, clock: Math.round(performance.now()), pitch: 0 }); this.ws.send(b); }
}

const phones = Array.from({ length: count }, (_, i) => new Phone(i));
for (const p of phones) { await Promise.race([p.connect(), sleep(3000)]); if (p.state.slot < 0) console.log(`phone ${p.i + 1} did not get a seat`); else console.log(`phone ${p.i + 1} is P${p.state.slot + 1} ${names[p.i] ?? ''}`); }
setInterval(() => { for (const p of phones) p.send(); }, 33);
if (has('start')) setInterval(() => { if (phones[0].state.phase !== 'race') phones[0].say({ t: 'start' }); }, 2500);
if (opt('drop')) (async () => { while (phones[0].state.phase !== 'race') await sleep(200); await sleep(Number(opt('drop')) * 1000); const p = phones.at(-1); console.log(`\nphone ${p.i + 1} drops out`); p.ws.terminate(); await sleep(4000); await p.connect(); console.log(`\nphone ${p.i + 1} is back as P${p.state.slot + 1}`); })();
if (!has('quiet')) setInterval(() => { const line = phones.map((p) => { const h = p.state.hud; return h ? `P${p.state.slot + 1} ${h.p}. L${h.l}/${h.L} ${String(h.v).padStart(3)}km/h ${String(h.lt).padStart(3)}L ${h.s}` : `P${p.state.slot + 1} ${p.state.phase}`; }).join('  |  '); process.stdout.write(process.stdout.isTTY ? `\r${line.padEnd(110).slice(0, process.stdout.columns - 1)}` : `${line}\n`); }, process.stdout.isTTY ? 250 : 5000);
process.on('SIGINT', () => { for (const p of phones) p.say({ t: 'leave' }); console.log('\nleft'); setTimeout(() => process.exit(0), 200); });
