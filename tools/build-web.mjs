// Builds dist-web/: the game as plain static files, for GitHub Pages or an itch.io upload.
// Keyboards and gamepads only: phones need the Node server, which a static host does not run.
//   node tools/build-web.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'public'), out = path.join(root, 'dist-web');
const skip = new Set(['dev', 'pad.html']);          // workbench pages, and the phone page that only waits for a server

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true, filter: (from) => !skip.has(path.relative(src, from).split(path.sep).join('/')) });

const vendor = [
  ['three/build/three.module.js', 'three/build/three.module.js'],
  ['three/build/three.core.js', 'three/build/three.core.js'],
  ['three/examples/jsm/utils/BufferGeometryUtils.js', 'three/examples/jsm/utils/BufferGeometryUtils.js'],
  ['three/LICENSE', 'three/LICENSE'],
  ['qrcode-generator/dist/qrcode.mjs', 'qrcode.mjs'],
];
for (const [from, to] of vendor) {
  const target = path.join(out, 'vendor', to);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, 'node_modules', from), target);
}
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));
fs.writeFileSync(path.join(out, '.nojekyll'), '');    // GitHub Pages would otherwise leave vendor/ out

console.log(`Built ${out}`);
