// Phones cannot connect? This looks at the network and the firewall and says what to do. It only reads, it never changes anything.
//   node tools/phone-check.mjs [--port 8377]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lanCandidates } from '../server/lan.js';
import { terminalQr, bold, dim, orange, red } from '../server/console.js';
import { PORT } from '../public/js/config.js';

const i = process.argv.indexOf('--port'), port = Number(i > 0 ? process.argv[i + 1] : process.env.BONE_DRY_PORT) || PORT;
const ps = async (script) => { try { return JSON.parse((await promisify(execFile)('powershell', ['-NoProfile', '-NonInteractive', '-Command', `${script} | ConvertTo-Json -Compress`], { timeout: 40000, windowsHide: true })).stdout || '[]'); } catch { return null; } };
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const say = (mark, text, more) => { console.log(`  ${mark}  ${text}`); for (const m of [more].flat().filter(Boolean)) console.log(dim(`      ${m}`)); };
const ok = bold('ok '), bad = red('fix'), note = orange('?  ');

console.log(`\n  ${bold(orange('BONE DRY'))} phone check\n`);
const game = await fetch(`http://localhost:${port}/info.json`).then((r) => r.json()).catch(() => null), lan = await lanCandidates();
if (game?.game === 'BONE DRY') say(ok, `The game is running on port ${port}, code ${bold(game.code)}.`, game.phones.length ? game.phones.map((p) => `P${p.slot + 1} ${p.name} ${p.connected ? 'connected' : 'lost'}`) : game.reach === 'waiting' ? 'No phone has reached this laptop yet.' : 'A phone has opened the page. If it is stuck there, scan the newest code again.');
else say(bad, `The game is not running on port ${port}.`, 'Start it with: npm start');

if (!lan.length || lan[0].score < 0) say(bad, 'This laptop has no network a phone could join.', 'Join a Wi-Fi, or switch on Settings > Network & internet > Mobile hotspot and let the phones join that.');
else say(ok, `Phones should open ${bold(`http://${lan[0].address}:${port}/j`)} on ${lan[0].name}.`, lan.slice(1).map((a) => `also here: ${a.address} (${a.name})${a.score < 0 ? ', a virtual adapter no phone can reach' : ''}`));

if (process.platform === 'win32') {
  const [profiles, rules] = await Promise.all([ps('Get-NetConnectionProfile | Select-Object InterfaceAlias, @{n="Kind";e={"$($_.NetworkCategory)"}}'),
    ps('Get-NetFirewallApplicationFilter -Program "*\\node.exe" -ErrorAction SilentlyContinue | ForEach-Object { $f = $_; Get-NetFirewallRule -AssociatedNetFirewallApplicationFilter $f | Where-Object { $_.Enabled -eq "True" -and $_.Direction -eq "Inbound" } | Select-Object Name, DisplayName, @{n="Action";e={"$($_.Action)"}}, @{n="Profile";e={"$($_.Profile)"}} }')]);
  const kind = list(profiles).find((p) => p.InterfaceAlias === lan[0]?.name)?.Kind; if (kind) say(ok, `Windows calls this network ${kind}.`);
  if (!rules) say(note, 'Could not read the firewall rules without more rights.', 'If the phone only shows a spinner, use the command below.');
  else {
    const covers = (r) => r.Profile === 'Any' || !kind || r.Profile.includes(kind), blocks = list(rules).filter((r) => r.Action === 'Block' && covers(r)), allows = list(rules).filter((r) => r.Action === 'Allow' && covers(r));
    if (blocks.length) say(bad, 'The Windows firewall blocks Node. A block beats every allow, so remove these first (PowerShell as administrator):', blocks.map((r) => `Remove-NetFirewallRule -Name '${r.Name}'`));
    else if (allows.length) say(ok, `The Windows firewall lets phones reach Node on ${kind ?? 'this'} networks.`);
    if (blocks.length || !allows.length) say(bad, 'Then allow only this port, only from the same network (PowerShell as administrator):', [`New-NetFirewallRule -Name 'BoneDry-${port}' -DisplayName 'BONE DRY phones (TCP ${port})' -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${port} -RemoteAddress LocalSubnet -Profile Private,Public -Program '${process.execPath}'`, `Undo later: Remove-NetFirewallRule -Name 'BoneDry-${port}'`]);
  }
}
console.log(`\n  ${bold('Still stuck?')}
      1. Phone on the same Wi-Fi as the laptop, mobile data off, not on a guest network.
      2. Campus, hotel and cafe Wi-Fi often keep devices apart. Nothing on the laptop can fix that:
         switch on Mobile hotspot (Windows settings), join it with the phones, scan the new code.
      3. Android 17 asks for "Nearby devices" the first time. Say yes.
      4. Opening the address on this laptop proves nothing: that traffic never meets the firewall.\n`);
if (game?.urls?.[0]) console.log(terminalQr(game.urls[0].url, '      ') + '\n');
