# Phone as controller over LAN: findings for BONE DRY

Researched 2026-12-24. Tags: **[V]** checked in a primary source or by running code on this laptop. **[S]** secondary source. **[I]** my inference or design number, tune it. **[U]** not verified, needs a real phone.
No real phone was used. Everything marked [U] is on the device checklist in section 12.

## 1. Decisions

| Topic | Take this |
|---|---|
| Transport | One Node HTTP server plus `ws`, plain `http://` and `ws://`, one port: **8377** |
| Host page | Always `http://localhost:8377`. Never open it by LAN IP |
| Phone URL | `http://<lan-ip>:8377/j#K7QX2M`: 36 characters at most, QR version 3, 29x29 modules at level M [V] |
| Steering | Relative thumb slider, left half of the screen, 72 CSS px to full lock, position control |
| Throttle | Automatic. Right thumb: BOOST (hold), BRAKE/DRIFT (hold), USE (tap) |
| Tilt | Not in v1. It cannot work over plain http on iOS or Android |
| Orientation | Landscape first, but portrait must be fully playable (iPhone cannot be locked) |
| Input packet | 8 bytes binary, on change up to 60 Hz, at least every 50 ms |
| Phone HUD | JSON at 10 Hz, plus one-off effect events |
| Drop | 150 ms release boost, 500 ms coast, 2 s autopilot, slot held all race |
| Self-signed HTTPS | Do not build |
| QR | `qrcode-generator` 2.0.4 (already in package.json), rendered locally |
| Firewall | Port 8377 TCP, `LocalSubnet` only. Check what already allows node |

## 2. What to check on the host computer

The network profile (Public or Private), whether the firewall lets Node accept inbound connections on TCP 8377, and virtual adapters (WSL, VPN) that hold private addresses no phone can reach.

## 3. Picking the LAN IPv4

Method: list the interfaces, drop loopback and `169.254/16`, then score. The strongest hint is the address the OS would route from. A UDP `connect()` returns that and sends no packet.

Pitfalls:
- A VPN can own the default route, so routing alone is not enough. Penalise by adapter name too.
- Do **not** filter out `Local Area Connection* N`. Windows Mobile hotspot appears under that kind of name with `192.168.137.1`. [S, name U]
- Names are localised on non-English Windows. Treat them as score, never as a hard filter.
- Always show the other candidates behind a "phone can't connect? try another address" button that redraws the QR.
- Re-run every 5 s in the lobby. The address changes when the hotspot is switched on. Update the server's allowed Host set at the same time.

Tested on Windows 11 with synthetic VPN and hotspot cases. [V]

```js
import os from 'node:os';
import dgram from 'node:dgram';

const VIRTUAL = /vethernet|hyper-?v|wsl|docker|podman|virtualbox|vbox|vmware|vmnet|tailscale|zerotier|wireguard|wintun|openvpn|nordlynx|proton|mullvad|anyconnect|globalprotect|hamachi|\btap\b|\btun\b|\bvpn\b|loopback|bluetooth/i;

// Ask the OS which source address it would use for the internet. connect() on UDP sends no packet.
export function routedIPv4(timeoutMs = 500) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const done = (v) => { clearTimeout(t); try { s.close(); } catch {} resolve(v); };
    const t = setTimeout(() => done(null), timeoutMs);
    s.once('error', () => done(null));
    s.connect(53, '192.0.2.1', () => done(s.address().address)); // TEST-NET-1, never a real host
  });
}

const isPrivate = (ip) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

export async function lanCandidates(ifaces = os.networkInterfaces(), routed) {
  if (routed === undefined) routed = await routedIPv4();
  const out = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;            // no DHCP lease
      let score = 0;
      if (isPrivate(a.address)) score += 20;
      if (VIRTUAL.test(name)) score -= 100;
      if (/^(wi-?fi|wlan|wireless)/i.test(name)) score += 40;
      if (/^ethernet/i.test(name)) score += 30;
      if (a.address === routed) score += 50;
      if (a.address === '192.168.137.1') score += 200;           // Windows Mobile hotspot is on: use it
      out.push({ name, address: a.address, cidr: a.cidr, score });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}
```

## 4. Windows Firewall

Facts from Microsoft [V]:
- No matching rule means inbound is dropped. A dialog may appear on the first listen.
- An admin who cancels or says No gets **Block** rules, typically one TCP and one UDP.
- A non-admin gets Block rules **whatever they click**.
- An explicit Block beats any Allow. Adding an Allow does not help until the Block is deleted.
- The dialog does not come back until those rules are deleted.
- For home or small networks Microsoft recommends restricting the remote address to Local Subnet.

Symptoms:

| What the phone shows | Likely cause |
|---|---|
| Spinner, then a timeout | Firewall drop, client isolation, or wrong IP. These look identical |
| Instant "refused" | Reached a machine with nothing on that port |
| Page loads, socket fails | Origin or Host check, or the code is wrong |

**The laptop opening its own `192.168.x.x` address proves nothing.** That traffic does not cross the inbound filter the way a phone's does. [I]

Diagnose (no admin needed):

```powershell
Get-NetConnectionProfile | Select-Object InterfaceAlias, NetworkCategory
Get-NetFirewallRule -Direction Inbound -Action Block -Enabled True |
  Where-Object { ($_ | Get-NetFirewallApplicationFilter).Program -like '*\node.exe' } |
  Select-Object DisplayName, Name, Profile
```

Fix, only if phones cannot connect. Run in an **admin** PowerShell. The user runs this, the game never does:

```powershell
New-NetFirewallRule -Name 'BoneDry-8377' -DisplayName 'BONE DRY phone controllers (TCP 8377, local subnet)' `
  -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8377 `
  -RemoteAddress LocalSubnet -Profile Private,Public `
  -Program "$((Get-Command node).Source)"

# undo
Remove-NetFirewallRule -Name 'BoneDry-8377'
```

If the diagnose step listed node Block rules, delete those exact rules by `Name` as well.
Never advise turning the firewall off, `-RemoteAddress Any`, or changing a cafe or campus network to Private.
I did not create any rule. The command's parameters match the documentation but it was not run. [U]

`LocalSubnet` limits by subnet, not by trust. On campus Wi-Fi a subnet can hold hundreds of strangers, so section 10 still matters.

## 5. Client isolation and the hotspot fallback

Guest and campus Wi-Fi often stop clients talking to each other. Meraki's version allows only the gateway, and its NAT-mode SSIDs always isolate. [S] No code on the laptop can fix this.

In-game help, in this order:
1. **Same Wi-Fi?** Phone not on mobile data and not on a separate guest network.
2. **Windows Mobile hotspot.** Settings > Network & internet > Mobile hotspot > On. Phones join it, then rescan. Limit is 8 devices. [S] Laptop address is `192.168.137.1`. [S]
3. **Phone hotspot.** One phone shares, the laptop and other phones join it. Whether the sharing phone can reach the laptop varies. [U]

Pitfalls:
- The Windows hotspot needs a connection to share, so it may refuse with no internet. [U]
- Which firewall profile the hotspot adapter gets is not documented where I looked. The rule above covers Private and Public for that reason. [U]
- `netsh wlan hostednetwork` is not an option: this Wi-Fi driver reports "Hosted network supported: No". [V]
- Show the help automatically if the QR has been up 45 s and no non-loopback request has arrived. That one signal separates "never reached us" from every later failure.

## 6. What works over plain http

Verified in the specs, MDN browser-compat-data, and current WebKit and Chromium source, not on phones.

| Feature | iOS Safari, http | Android Chrome, http | Notes |
|---|---|---|---|
| WebSocket `ws://` | Yes | Yes | Page and socket share an origin |
| Pointer events, `touch-action` | Yes | Yes | |
| Tilt (DeviceOrientation/Motion) | **No** | **No** | Both engines check for a secure context and fire nothing. `requestPermission` exists on iOS 14.5+ and Chrome 152+ |
| Vibration | **Never** | **Yes** | Not secure-context gated. Needs a prior tap. Firefox Android returns `true` but does nothing |
| Wake Lock | **No** | **No** | Secure only. Over https: Chrome 84+, iOS 16.4+ |
| Element fullscreen | **No on iPhone at all**, iPad only | **Yes** | Not gated. Needs a tap |
| `screen.orientation.lock` | **Never** | **Yes**, once fullscreen | Not gated in Chromium. Firefox Android 144+ |
| Gamepad API | n/a | n/a | MDN lists it as secure-context. Host uses `localhost`, so it is fine |

Consequences:
- Feature-detect every item. Never sniff the user agent.
- The iOS checkbox "switch" haptic trick reportedly stopped working in iOS 26.5. [S] Do not rely on it. iPhone feedback is flash and sound.
- **Chrome "Always use secure connections"** became the planned default in Chrome 154. Local IP addresses do not show the warning. [V, Chromium doc]
- **Chrome Local Network Access** prompts when a public page reaches into a private network. Our page and socket are both local, so no prompt is expected. [I]
- **iOS Local Network permission:** Apple says traffic from Safari, WKWebView and SFSafariViewController does not need it. [V]
- **Android 17** makes apps that target it ask for local network ("Nearby devices") access. Firefox added this in 154/155. [V] Chrome's status is unknown. [U] Help text: "Allow Nearby devices for your browser".
- iOS Safari has a "Not Secure Connection Warning" setting that can add a tap. [S]

### Self-signed HTTPS: no

It would unlock tilt and Wake Lock. The cost is a full-page certificate warning on every phone, and users report iOS 26 sometimes offering no way past it. [S] It also needs a second scheme, a second origin and certificate handling. That trades the ten-second join for one optional steering mode.
If tilt is ever wanted, the clean route is a real certificate on a domain whose DNS points at the LAN address. That needs internet, and some routers block it. [U]

## 7. Keeping the screen awake over http

The trick is a tiny looping video, but the usual advice (muted, `loop`) **fails on iOS**. Current WebKit only holds the display awake when the video [V, source]:
- does **not** have the `loop` attribute,
- has an audio track and is **not** muted, with volume above 0,
- is playing, and not hidden.

Chrome on Android accepts any playing video with audible-volume audio on a visible page. [V, source]

NoSleep.js 0.12 (MIT) ships a 3.7 kB mp4 that fits: 1.08 s, with an audio track. [V] But it lists a webm first and sets `loop` when a clip is 1 s or less. If Safari picks the webm, the trick may silently fail. [I] So **use only the mp4** and rewind by hand. Vendor it with its MIT notice.

```js
let vid;
export async function keepAwake() {            // call inside the JOIN tap
  if (window.isSecureContext && navigator.wakeLock) {
    try { return await navigator.wakeLock.request('screen'); } catch {}
  }
  if (!vid) {
    vid = document.createElement('video');
    vid.src = '/vendor/nosleep.mp4';
    vid.setAttribute('playsinline', '');       // no loop, no muted: see above
    vid.disableRemotePlayback = true;
    vid.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none';
    vid.addEventListener('timeupdate', () => { if (vid.currentTime > 0.5) vid.currentTime = 0.01; });
    document.body.append(vid);
  }
  await vid.play().catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && vid) vid.play().catch(() => {}); });
```

- Side effect: unmuted playback may pause the player's music. [U]
- Touches reset the sleep timer anyway, so a player who is steering is safe. The risk is the lobby, results and long waits.
- If `play()` is rejected, show "Tap to keep the screen on".

## 8. Touch controls

Evidence:
- Position control beat velocity control for both tilt and touch in a 12-person study. Mean top level: tilt 8.6 vs 4.2, touch 5.7 vs 4.6. The game was not a racer. [V] So map thumb **position** to wheel **angle**, not to turn rate.
- AirConsole's advice for action games: at most four buttons, one per corner, usable without looking, and do not copy a gamepad. [S]

### Layout

- **Left 50%: steering.** The slider's centre is wherever the thumb lands. No fixed target to miss.
- **Right 50%:** BOOST fills the lower right (at least 40% of the height). BRAKE/DRIFT sits above it. USE is a corner button, at least 64x64 px.
- **Top strip, 44 px:** fuel bar, position, lap. Large enough to read at a glance.
- **Option: arrows.** Two half-width buttons that ramp to full lock in 120 ms, for small children.
- No on-screen wheel: it needs circular thumb motion and the player to look down. [I]
- Portrait uses the same split, with controls in the bottom 55%.

### Throttle and fuel

Auto-accelerate at cruise. BRAKE cuts the throttle at once, so easing off to save fuel is always one thumb away. Cruise must be the *economical* speed, so a frugal player wins by doing less, not by tapping. BOOST is hold-only, never a toggle: a stuck toggle would drain the tank.

### Steering maths (tested)

```js
const RANGE = 72, DEAD = 4;                    // CSS px, about 12 mm and 0.7 mm on a typical phone
export function steer(originX, x) {            // returns [newOrigin, -1..1]
  let dx = x - originX;
  if (Math.abs(dx) > RANGE) { originX = x - Math.sign(dx) * RANGE; dx = x - originX; }  // origin follows
  const m = Math.max(0, Math.abs(dx) - DEAD) / (RANGE - DEAD);
  return [originX, Math.sign(dx) * (0.6 * m + 0.4 * m ** 3)];
}
```

The origin follows an over-dragged thumb, so reversing always takes 72 px to centre and never more. Half travel gives 0.32 lock. [V]

### Pointer handling

```js
const pads = new Map();                        // pointerId -> zone
root.addEventListener('pointerdown', (e) => {
  const zone = e.target.closest('[data-zone]'); if (!zone) return;
  e.preventDefault(); zone.setPointerCapture(e.pointerId);
  pads.set(e.pointerId, zone.dataset.zone); press(zone.dataset.zone, e);
});
root.addEventListener('pointermove', (e) => { if (pads.get(e.pointerId) === 'steer') moveSteer(e.clientX); });
const up = (e) => { const z = pads.get(e.pointerId); if (z && pads.delete(e.pointerId)) release(z); };
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) root.addEventListener(t, up);
const releaseAll = () => { pads.forEach((z) => release(z)); pads.clear(); sendNow(); };
addEventListener('blur', releaseAll); addEventListener('pagehide', releaseAll);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
// iOS: also cancel the native touch, or double-tap zoom and callouts can still fire
root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
root.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
```

`preventDefault` on `touchstart` also suppresses `click`, so attach it to the play surface only. Lobby buttons stay ordinary.

```css
html, body { position: fixed; inset: 0; overflow: hidden; overscroll-behavior: none; }
#pad, #pad * { touch-action: none; user-select: none; -webkit-user-select: none;
  -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
#pad { height: 100dvh; padding: env(safe-area-inset-top) max(20px, env(safe-area-inset-right))
  env(safe-area-inset-bottom) max(20px, env(safe-area-inset-left)); }
input { font-size: 16px; }                     /* below 16px iOS zooms on focus */
```
```html
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,user-scalable=no">
```

- `touch-action: none` alone has had WebKit bugs with double-tap zoom on positioned elements. [S] Hence the `touchstart` line as well.
- `-webkit-user-select` is needed: unprefixed support only arrived in iOS 27.3. [V]
- **Edge swipe** cannot be fully blocked. Start no control within 20 px of an edge, and never push history entries, so "back" has nowhere to go.
- Android: on the JOIN tap, `requestFullscreen()` then `screen.orientation.lock('landscape')`, both in `try/catch`.
- Do not block play with a "rotate your phone" screen. An iPhone with rotation lock on would be stuck.

## 9. Protocol

### Input, phone to server: 8 bytes, big-endian

| Byte | Field |
|---|---|
| 0 | type = 1 (the server overwrites it with the slot before relaying) |
| 1 | held bits: 1 boost, 2 brake/drift, 4 gas (manual mode), 8 hidden/away |
| 2-3 | sequence, uint16 |
| 4 | steer, int8, -127..127 |
| 5 | tap counters: low nibble USE, high nibble HORN, each wraps at 16 |
| 6-7 | phone clock in ms, uint16, echoed in the HUD to measure round trip |

**Tap counters matter.** With "latest state wins", a tap that starts and ends between two game frames vanishes. A counter cannot be missed: the host fires `(new - old) & 15` times.

```js
const newer = (a, b) => { const d = (a - b) & 0xffff; return d !== 0 && d < 0x8000; };
```

### Rate

- Button edges: send immediately from the pointer event.
- Steering: at most one packet per 16 ms.
- Nothing changed: one every 50 ms. This is the heartbeat, and steady traffic should also discourage Wi-Fi power-save gaps. [I]
- Skip a send while `ws.bufferedAmount > 0`, then send the newest state. Never queue old steering.
- Use a timer for the heartbeat, not only `requestAnimationFrame`, which can slow down in low-power mode.
- Three phones at 60 Hz is 180 small messages a second, which is trivial. AirConsole caps at 25 a second per device pair [V], so 60 is generous.

### Latency

Relay cost through the prototype on this laptop, LAN address to `localhost` socket: **0.7 ms median, 6 ms p99**. [V] Wi-Fi is not included.
Expected touch to screen: 50 to 90 ms [I]. AirConsole's target is under 100 ms. [V]

- `ws` already sets `TCP_NODELAY`. [V] Leave `perMessageDeflate` off.
- TCP can stall on a lost packet. WebRTC would avoid that but adds signalling and failure modes. Not worth it on a LAN.
- Smooth on the host: `steer += (target - steer) * (1 - Math.exp(-dt / 0.04))`. Do not smooth buttons.
- Do not extrapolate steering.

### HUD, server to phone, 10 Hz

`{"t":"hud","f":0.62,"p":2,"n":8,"l":1,"L":3,"v":143,"e":41233}`: fuel, position, field size, lap, laps, speed, echoed clock. About 65 bytes.
Effects at once: `{"t":"fx","k":"hit"}`. Kinds: hit, land, boost, lowfuel, pump, full, lap, finish.

| Effect | Android vibrate (ms) | All phones |
|---|---|---|
| hit | `[70]` | white edge flash |
| land | `[35]` | |
| boost start | `[20]` | orange glow while held |
| low fuel (<20%), once | `[60,80,60]` | red pulsing gauge |
| pump tick, 4 per second | `[12]` | gauge fills |
| finish | `[120,60,120,60,240]` | result card |

At most one vibration per 100 ms: each call replaces the last. Offer an off switch.

### Connection state

| Event | Action |
|---|---|
| No input 150 ms | Release boost, hold steering |
| 500 ms | Steering eases to 0, coast |
| 2 s or socket closed | Autopilot at cruise, **no boost**. It still stops for fuel. Screen shows "P2 reconnecting" |
| Phone returns | Control back after a 0.5 s blend |
| In a race | Slot kept to the finish |
| In the lobby | Slot freed after 60 s |
| All humans gone 5 s | Pause |

- Autopilot rather than a dead car: no moving obstacle, and dropping is never an advantage because it cannot boost.
- Server pings each socket every 2 s and calls `terminate()` after 6 s of silence. The prototype omits this loop.
- Phone: no HUD for 2 s means close and reconnect. The host must therefore keep sending `hud` in menus.
- Phone retry: 0.25, 0.5, 1, 2 s, then every 2 s, plus or minus 20%. Retry at once on `visibilitychange`, `pageshow` and `online`. iOS suspends sockets in the background, so assume a dead socket after an unlock.
- **Resume token:** 128 random bits issued at join, kept in `localStorage`, sent in the next hello. Same token means same slot, car, name and fuel.
- A second tab with the same token replaces the first with close code **4001**. On 4001 the old tab must **not** retry, or the two fight forever.

Close codes: 4000 bad hello, 4001 replaced, 4003 kicked, 4004 wrong code, 4005 full, 4008 too fast. Do not auto-retry 4001, 4003, 4004 or 4005.

## 10. Security

Threats: strangers on the same Wi-Fi, and any website open in the laptop's browser. The second is the one people forget: a web page can open `ws://localhost:8377`.

| Control | Setting |
|---|---|
| Join code | 6 characters from 31 (887 million), new each launch, in the URL **fragment** so it never reaches request lines or logs. The same code can be typed by hand |
| Wrong codes | 5 per IP, then blocked for 60 s |
| Phones | 3 by default, 4 if nobody uses the keyboard, plus 3 spare unauthenticated sockets |
| Hello | Must be first, within 3 s |
| Size | 256 bytes from phones, 16 kB from host. The `ws` default is **100 MiB** |
| Rate | 90 messages/s with a burst of 90, then close 4008 |
| Origin | Must equal `http://<Host>`, checked during upgrade |
| Host header | Allowlist of `localhost`, `127.0.0.1` and LAN IPs. Stops DNS rebinding |
| Host role | Loopback peer **and** localhost Host **and** matching Origin. Start, pause, kick and settings exist only on that socket |
| Input | Exact length and type. The slot comes from the socket, never from the message |
| Names | Filtered to letters, digits, space, `_`, `-`, 12 characters. Draw with `textContent` or canvas |
| Files | Only from `public/`, GET/HEAD, extension allowlist, resolved path must stay inside. No dotfiles, no `:` |

**Keep `ws` at 8.23.4 or later.** Seven denial-of-service or memory fixes landed between 12 May and 18 December 2026. [V]
There is no encryption: someone sniffing the Wi-Fi could read the code. For a party game that is acceptable. Never collect anything personal.

### Tested reference server

These passed against the code below: 10 path-traversal and malformed paths, bad Host, bad Origin, host role over LAN, fourth phone, resume to the same slot, oversize frame (1009), flood (4008), code lockout. [V]
Not included: ping loop, updating IPs while running, lobby expiry, changing the phone limit.

```js
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

export const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';               // 31 symbols, no 0/O/1/I/L
export const newCode = (n = 6) => Array.from({ length: n }, () => ABC[crypto.randomInt(ABC.length)]).join('');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png' };
const isLoop = (ip = '') => ip === '::1' || ip.replace(/^::ffff:/, '').startsWith('127.');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function startServer({ port = 8377, root, lanIPs = [], maxPhones = 3, code = newCode(), bind = '0.0.0.0' }) {
  const ROOT = path.resolve(root);
  let hosts, slots = Array.from({ length: maxPhones }, () => null), hostSock = null;
  const fails = new Map();                                          // ip -> {n, until}

  const server = http.createServer(async (req, res) => {
    const deny = (c) => { res.writeHead(c, { 'content-type': 'text/plain' }); res.end(); };
    if (!hosts.has(req.headers.host)) return deny(421);             // blocks DNS rebinding
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(405);
    let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return deny(400); }
    if (p.includes('\0')) return deny(400);
    if (p === '/') { if (!isLoop(req.socket.remoteAddress)) { res.writeHead(302, { location: '/j' }); return res.end(); } p = '/index.html'; }
    if (p === '/j') p = '/pad.html';
    const file = path.resolve(ROOT, '.' + path.sep + p);
    const type = MIME[path.extname(file)];
    if (!file.startsWith(ROOT + path.sep) || !type || /[\\/]\./.test(p) || p.includes(':')) return deny(404);
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { deny(404); }
  });
  server.headersTimeout = 5000; server.requestTimeout = 10000; server.maxConnections = 64;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 256, perMessageDeflate: false, maxFragments: 4, maxBufferedChunks: 64 });
  const hostWss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024, perMessageDeflate: false });

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => {});
    const no = () => { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); };
    const o = req.headers.origin, h = req.headers.host;
    if (!hosts.has(h) || o !== `http://${h}`) return no();          // Origin must be the exact page we served
    const ip = req.socket.remoteAddress;
    if (req.url === '/ws/host') {
      if (!isLoop(ip) || !/^(localhost|127\.0\.0\.1):/.test(h)) return no();
      return hostWss.handleUpgrade(req, socket, head, (ws) => onHost(ws));
    }
    if (req.url !== '/ws/pad' || wss.clients.size >= maxPhones + 3) return no();
    if ((fails.get(ip)?.until ?? 0) > Date.now()) return no();
    wss.handleUpgrade(req, socket, head, (ws) => onPad(ws, ip));
  });

  const toHost = (m, bin = false) => { if (hostSock?.readyState === 1) hostSock.send(bin ? m : JSON.stringify(m)); };

  function onHost(ws) {
    hostSock?.close(4001, 'replaced'); hostSock = ws; ws.on('error', () => {});
    toHost({ t: 'lobby', code, slots: slots.map((s) => s && { name: s.name, on: !!s.ws }) });
    ws.on('message', (d, bin) => {                                  // host -> phones: hud / fx / kick / phase
      if (bin) return; let m; try { m = JSON.parse(d); } catch { return; }
      const s = slots[m.slot]; if (!s) return;
      if (m.t === 'kick') { s.ws?.close(4003, 'kicked'); slots[m.slot] = null; return; }
      if (['hud', 'fx', 'phase'].includes(m.t) && s.ws?.readyState === 1 && s.ws.bufferedAmount < 2048) s.ws.send(JSON.stringify(m.d ? { t: m.t, ...m.d } : { t: m.t }));
    });
    ws.on('close', () => { if (hostSock === ws) hostSock = null; });
  }

  function onPad(ws, ip) {
    let slot = -1, tokens = 90, last = Date.now();
    const helloTimer = setTimeout(() => ws.close(4000, 'no hello'), 3000);
    ws.on('error', () => {});
    ws.on('message', (d, bin) => {
      const now = Date.now(); tokens = Math.min(90, tokens + (now - last) * 0.09); last = now;   // 90 msg/s, burst 90
      if ((tokens -= 1) < 0) return ws.close(4008, 'rate');
      if (slot < 0) {
        let m; if (bin) return ws.close(4000, 'hello first');
        try { m = JSON.parse(d); } catch { return ws.close(4000, 'bad'); }
        if (m?.t !== 'hello' || typeof m.code !== 'string') return ws.close(4000, 'bad');
        const resume = typeof m.resume === 'string' ? slots.findIndex((s) => s && same(s.resume, m.resume)) : -1;
        if (resume < 0 && !same(m.code.toUpperCase(), code)) {
          const f = fails.get(ip) ?? { n: 0, until: 0 }; if (++f.n >= 5) { f.until = now + 60_000; f.n = 0; } fails.set(ip, f);
          return ws.close(4004, 'code');
        }
        slot = resume >= 0 ? resume : slots.indexOf(null);
        if (slot < 0) return ws.close(4005, 'full');
        clearTimeout(helloTimer);
        const name = String(m.name ?? '').normalize('NFKC').replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 12) || `P${slot + 2}`;
        if (resume >= 0) slots[slot].ws?.close(4001, 'replaced');
        else slots[slot] = { resume: crypto.randomBytes(16).toString('base64url'), name, ws: null };
        slots[slot].ws = ws;
        ws.send(JSON.stringify({ t: 'you', slot, resume: slots[slot].resume, name: slots[slot].name }));
        return toHost({ t: resume >= 0 ? 'back' : 'join', slot, name: slots[slot].name });
      }
      if (slots[slot]?.ws !== ws) return;
      if (bin) { if (d.length !== 8 || d[0] !== 1) return; d[0] = slot; return toHost(d, true); } // type byte becomes slot
      if (d.length <= 128) { let m; try { m = JSON.parse(d); } catch { return; }
        if (m.t === 'leave') { slots[slot] = null; toHost({ t: 'left', slot }); ws.close(1000); }
        else if (m.t === 'car' && Number.isInteger(m.i) && m.i >= 0 && m.i < 8) toHost({ t: 'car', slot, i: m.i });
        else if (m.t === 'ready') toHost({ t: 'ready', slot, on: m.on === true }); }
    });
    ws.on('close', () => { clearTimeout(helloTimer); if (slot >= 0 && slots[slot]?.ws === ws) { slots[slot].ws = null; toHost({ t: 'drop', slot }); } });
  }

  return new Promise((ok, bad) => { server.once('error', bad); server.listen(port, bind, () => {
    const P = server.address().port;
    hosts = new Set(['localhost', '127.0.0.1', ...lanIPs].map((h) => `${h}:${P}`));
    ok({ server, port: P, code, close: () => { for (const c of [...wss.clients, ...hostWss.clients]) c.terminate(); server.close(); } });
  }); });
}
```

If the port is taken (`EADDRINUSE`) or reserved (`EACCES`), stop with a clear message. A silent move to another port would miss the firewall rule.

## 11. QR code and prior art

| Library | Licence | ES module size (gzip) | Notes |
|---|---|---|---|
| **qrcode-generator 2.0.4** | MIT | 52 kB (11 kB) | No dependencies. Already in package.json. npm package has no LICENSE file, so copy the header notice |
| uqr 0.1.3 | MIT | 27 kB (8 kB) | SVG and terminal output, LICENSE included |
| lean-qr 2.7.4 | MIT | 7 kB (3.6 kB) | Smallest, minified |
| qr 0.7.2 | MIT or Apache-2.0 | 44 kB (14 kB) | Also decodes, handy in tests |
| qrcode 1.5.4 | MIT | not measured | Three dependencies, skip |

Keep `qrcode-generator`: size is irrelevant on localhost. Its output for the real URL was decoded back correctly. [V]

```js
import qrcode from 'qrcode-generator';
const q = qrcode(0, 'M'); q.addData(url); q.make();
el.innerHTML = q.createSvgTag({ cellSize: 8, margin: 32, scalable: true });   // margin = 4 modules
```

Black on white with the 4-module margin, even on a dark themed screen. At least 280 px on the laptop, about 7 px a module. Print the URL and code beside it. Never use an online QR service.

Prior art:
- **AirConsole:** phone browser plus code. Lessons used: few big blind-operable buttons, message cap, under 100 ms.
- **Jackbox:** join with a code, rejoin with the same code and name. [S] Its internals were not verifiable. A token is safer than a name, which anyone can type.
- **SmartController** (WebRTC via PeerJS; licence not identified by GitHub), **virtual-pad** (MIT, Node, QR), **Joycast** (**AGPL-3.0**, do not copy). No code was taken from any of them.

## 12. Test on real phones before calling it done

1. iPhone: scan, join, steer, boost with both thumbs for a full race. No zoom, callout or lost touch.
2. iPhone and Android: leave the lobby untouched for 3 minutes. The screen stays on.
3. Lock the phone mid-race for 10 s. Autopilot, then the same slot returns.
4. Left-edge swipe while steering.
5. iPhone with rotation lock on: portrait is playable.
6. Android: fullscreen, landscape lock, vibration.
7. Windows Mobile hotspot: address picked, page loads, three phones at once.
8. Read round trip from the echoed clock. Target under 20 ms median on the LAN. [I]

## 13. Sources

- MDN: [deviceorientation](https://developer.mozilla.org/en-US/docs/Web/API/Window/deviceorientation_event), [vibrate](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/vibrate), [Wake Lock](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API), [requestFullscreen](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen), [orientation lock](https://developer.mozilla.org/en-US/docs/Web/API/ScreenOrientation/lock), [secure-context list](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts), [browser-compat-data](https://github.com/mdn/browser-compat-data)
- Specs: [Device Orientation](https://github.com/w3c/deviceorientation), [Vibration implementation report](https://w3c.github.io/vibration/reports/implementation.html)
- WebKit source: [HTMLMediaElement.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLMediaElement.cpp) (`shouldDisableSleep`, `computeCanProduceAudio`), [LocalDOMWindow.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/page/LocalDOMWindow.cpp) (motion check). `main` may differ from a shipped iOS version
- Chromium source: [device_orientation](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/modules/device_orientation/), [video_wake_lock.cc](https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/renderer/core/html/media/video_wake_lock.cc), [port_util.cc](https://chromium.googlesource.com/chromium/src/+/main/net/base/port_util.cc), [ask-before-http guide](https://chromium.googlesource.com/chromium/src/+/main/docs/security/ask-before-http/ask-before-http-adoption-guide.md)
- Local network rules: [Chrome LNA](https://developer.chrome.com/blog/local-network-access), [Apple TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy), [Android](https://developer.android.com/privacy-and-security/local-network-permission), [Firefox bug 2044968](https://bugzilla.mozilla.org/show_bug.cgi?id=2044968)
- Microsoft: [firewall rules](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules), [New-NetFirewallRule](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule), [Mobile hotspot](https://support.microsoft.com/en-us/windows/use-your-windows-device-as-a-mobile-hotspot-c89b0fad-72d5-41e8-f7ea-406ad9036b85)
- [Meraki client isolation](https://documentation.meraki.com/MR/Operate_and_Maintain/How_Tos/Firewall_and_Traffic_Shaping/Wireless_Client_Isolation)
- `ws`: [API](https://github.com/websockets/ws/blob/master/doc/ws.md), [security history](https://github.com/websockets/ws/blob/master/SECURITY.md)
- [NoSleep.js](https://github.com/richtr/NoSleep.js) (MIT), [ios-haptics README](https://unpkg.com/ios-haptics@3.1.1/README.md), [WebKit bug 218015](https://bugs.webkit.org/show_bug.cgi?id=218015), [iOS self-signed report](https://discussions.apple.com/thread/256235137)
- Design: [AirConsole FAQ](https://developers.airconsole.com/faq-help), [AirConsole best practices](https://documentation.airconsole.com/best-practices-for-web-games-on-airconsole), [Smartphones as controllers](https://www.gamedeveloper.com/design/airconsole-using-smartphones-as-controllers), [Teather and MacKenzie 2014](https://www.yorku.ca/mack/ie2014.html)
- Projects: [SmartController](https://github.com/SmartControllerJS/SmartController), [virtual-pad](https://github.com/josesaranda/virtual-pad), [Joycast](https://github.com/zenineasa/Joycast)

All code here was written for this project.
