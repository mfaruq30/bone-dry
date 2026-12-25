// The join code survives a restart: phones that were in the game come back by themselves, and the QR code somebody
// photographed an hour ago still works. After half a day without a start there is a new one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newCode } from './relay.js';

const KEEP = 12 * 3600_000;

/** In the player's own folder: the temp folder is shared on Linux, where another account could read the code or plant a link. */
export const sessionFile = (port) => path.join(os.homedir(), '.bone-dry', `session-${port}.json`);

/** Reads the last code for this port, or makes a new one, and remembers it. */
export function sessionCode(port, now = Date.now(), file = sessionFile(port)) {
  let code = newCode();
  try { const old = JSON.parse(fs.readFileSync(file, 'utf8')); if (/^[2-9A-HJKMNP-Z]{6}$/.test(old.code) && now - old.at >= 0 && now - old.at < KEEP) code = old.code; } catch { /* first start */ }
  try { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); fs.writeFileSync(file, JSON.stringify({ code, at: now }), { mode: 0o600 }); } catch { /* a new code next time, nothing worse */ }
  return code;
}
