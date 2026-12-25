// Which of this computer's addresses can a phone reach? Names are only a hint (they are localised), the
// strongest signal is the address the system would route from.
import os from 'node:os';
import dgram from 'node:dgram';

const VIRTUAL = /vethernet|hyper-?v|wsl|docker|podman|virtualbox|vbox|vmware|vmnet|tailscale|zerotier|wireguard|wintun|openvpn|nordlynx|proton|mullvad|anyconnect|globalprotect|hamachi|\btap\b|\btun\b|\bvpn\b|loopback|bluetooth/i;
const isPrivate = (ip) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

/** Asks the system which source address it would use for the internet. connect() on UDP sends no packet. */
export function routedIPv4(timeoutMs = 500) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const done = (v) => { clearTimeout(t); try { s.close(); } catch { /* already closed */ } resolve(v); };
    const t = setTimeout(() => done(null), timeoutMs);
    s.once('error', () => done(null));
    s.connect(53, '192.0.2.1', () => done(s.address().address));   // TEST-NET-1, never a real host
  });
}

/** Every IPv4 address a phone might reach, best first: [{ name, address, score }]. */
export async function lanCandidates(ifaces = os.networkInterfaces(), routed) {
  if (routed === undefined) routed = await routedIPv4();
  const out = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 0;
      if (isPrivate(a.address)) score += 20;
      if (VIRTUAL.test(name)) score -= 100;
      if (/^(wi-?fi|wlan|wireless)/i.test(name)) score += 40;
      if (/^ethernet/i.test(name)) score += 30;
      if (a.address === routed) score += 50;
      if (a.address === '192.168.137.1') score += 200;             // Windows Mobile hotspot is on: phones are there
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((x, y) => y.score - x.score);
}
