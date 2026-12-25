// At most SLOTS headless browsers at once on this machine, so parallel agents do not run it out of memory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const SLOTS = Number(process.env.BONE_DRY_SLOTS || 3), DIR = path.join(os.tmpdir(), 'bone-dry-slots');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
export async function acquireSlot() {
  fs.mkdirSync(DIR, { recursive: true });
  for (;;) {
    for (let i = 0; i < SLOTS; i++) {
      const f = path.join(DIR, `slot-${i}`);
      try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); const free = () => { try { if (fs.readFileSync(f, 'utf8') === String(process.pid)) fs.unlinkSync(f); } catch { /* already gone */ } }; process.on('exit', free); return free; }
      catch { try { const pid = Number(fs.readFileSync(f, 'utf8')); if (pid && !alive(pid)) fs.unlinkSync(f); } catch { /* another process just took or freed it */ } }
    }
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 400));
  }
}
