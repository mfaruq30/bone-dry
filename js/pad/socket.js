// The phone's connection. Reconnects by itself and comes back to the same seat with a token kept on the phone.
import { CLOSE } from '../net/protocol.js';

const FINAL = new Set([CLOSE.REPLACED, CLOSE.KICKED, CLOSE.CODE, CLOSE.FULL, CLOSE.LOCKED, 1000]);     // trying again would not help
const SILENCE = 2600, DIAL = 3500;                                                          // ms; the server speaks once a second. A call into a dead Wi-Fi can hang for a minute

/** hello() returns what to introduce ourselves with; on.message(m), on.state('open' | 'lost' | 'closed', code). */
export function createSocket(hello, on) {
  let ws = null, tries = 0, timer = 0, heard = 0, wanted = false;

  function open() {
    clearTimeout(timer); wanted = true;
    if (ws && ws.readyState < 2) return;
    const s = ws = new WebSocket(`ws://${location.host}/ws/pad`); s.binaryType = 'arraybuffer'; heard = performance.now();
    s.onopen = () => s.send(JSON.stringify({ t: 'hello', ...hello() }));
    s.onmessage = (e) => {
      heard = performance.now(); let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'you') { tries = 0; on.state('open'); }
      on.message(m);
    };
    s.onclose = (e) => {
      if (ws !== s) return;
      ws = null;
      if (FINAL.has(e.code)) { wanted = false; return on.state('closed', e.code); }
      on.state('lost'); timer = setTimeout(open, Math.min(2000, 250 * 2 ** tries++) * (0.8 + Math.random() * 0.4));
    };
  }
  function hurry() { if (wanted && !ws) { tries = 0; open(); } }
  setInterval(() => {
    if (!ws || document.hidden || performance.now() - heard < (ws.readyState === 1 ? SILENCE : DIAL)) return;
    const s = ws; ws = null; s.onclose = s.onmessage = s.onopen = null; s.close(); on.state('lost'); tries = 0; open();
  }, 500);
  // iOS cuts sockets while the phone is locked: try at once when the page is back
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { heard = Math.max(heard, performance.now() - SILENCE + 1200); hurry(); } });
  addEventListener('pageshow', hurry); addEventListener('online', hurry);

  return {
    open,
    get live() { return ws?.readyState === 1; },
    send(m) { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); },
    /** Input packets are skipped, never queued: only the newest thumb position matters. */
    sendBytes(b) { if (ws?.readyState !== 1 || ws.bufferedAmount > 0) return false; ws.send(b); return true; },
  };
}
