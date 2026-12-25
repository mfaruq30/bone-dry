// What `npm start` prints: the address, the code and a QR code a phone can read straight off the terminal.
import qrcode from 'qrcode-generator';

const ESC = '\x1b[';
const paint = (c) => (s) => (process.stdout.isTTY && !process.env.NO_COLOR ? `${ESC}${c}m${s}${ESC}0m` : s);
export const orange = paint('38;5;208'), dim = paint('2'), bold = paint('1'), red = paint('31');

/** QR as half-block characters. Colours are set explicitly so it is black on white in any terminal theme. */
export function terminalQr(url, indent = '  ') {
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const n = q.getModuleCount(), m = 2, dark = (r, c) => r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c);
  const colour = process.stdout.isTTY, rows = [];
  for (let r = -m; r < n + m; r += 2) {
    let s = '';
    for (let c = -m; c < n + m; c++) { const a = dark(r, c), b = dark(r + 1, c); s += colour ? (a ? (b ? '█' : '▀') : b ? '▄' : ' ') : (a ? (b ? ' ' : '▄') : b ? '▀' : '█'); }
    rows.push(indent + (colour ? `${ESC}38;5;16m${ESC}48;5;231m${s}${ESC}0m` : s));
  }
  return rows.join('\n');
}

/** Everything a host needs to know, in one screen: scan this, or type that. */
export function banner({ port, code, urls }) {
  const out = ['', `  ${bold(orange('BONE DRY'))} is running at ${bold(`http://localhost:${port}`)}`, ''];
  if (urls.length) out.push('  Friends: join the same Wi-Fi and scan this.', '', terminalQr(urls[0].url), '', `  Or type ${bold(urls[0].url.split('//')[1].split('/')[0])} and the code ${bold(orange(code))}`);
  else out.push(`  ${red('No Wi-Fi, so no phones yet.')} Join one or switch on Mobile hotspot. Keyboard and gamepads work.`);
  out.push(dim('  Phone trouble: node tools/phone-check.mjs     Stop: Ctrl+C'), '');
  return out.join('\n');
}
