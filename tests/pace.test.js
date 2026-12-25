import test from 'node:test';
import assert from 'node:assert/strict';
import { createPacer } from '../public/js/pace.js';
import { gpuMaker, qualityFor } from '../public/js/render/gpu.js';

/** Plays a panel of `hz` for some seconds on a machine that needs cost(t) ms per drawn frame. Returns the steps between drawn frames in the last second. */
function play(hz, want, seconds, cost, pacer) {
  const gap = 1000 / hz, steps = []; let busy = 0;
  if (!pacer) { pacer = createPacer(); for (let i = -80; i < 1; i++) pacer.watch(i * gap); }       // the loading screen
  for (let i = 1; i < seconds * hz; i++) {
    const now = i * gap; if (now < busy) continue;                // the browser skips refreshes while a frame is still being made
    const dt = pacer.due(now, want); if (!dt) continue;
    const ms = cost(now / 1000); busy = now + ms; pacer.spent(ms); if (now > (seconds - 1) * 1000) steps.push(dt);
  }
  return { pacer, steps, fps: 1000 / (steps.reduce((a, b) => a + b, 0) / steps.length), even: Math.max(...steps) - Math.min(...steps) };
}

test('a fast machine draws every second refresh of a 240 Hz panel, and every fourth for four players', () => {
  const two = play(240, 120, 6, () => 5); assert.ok(Math.abs(two.fps - 120) < 1, `${two.fps}`); assert.ok(two.even < 0.1);
  const four = play(240, 60, 6, () => 9); assert.ok(Math.abs(four.fps - 60) < 1, `${four.fps}`); assert.ok(four.even < 0.1);
});

test('a machine that cannot hold 120 settles on an even slower beat instead of stumbling', () => {
  const r = play(240, 120, 12, () => 10.5); assert.ok(Math.abs(r.fps - 80) < 1, `${r.fps}`); assert.ok(r.even < 0.1);
  const slow = play(240, 120, 12, () => 15); assert.ok(Math.abs(slow.fps - 60) < 1, `${slow.fps}`); assert.ok(slow.even < 0.1);
});

test('it climbs back when the load is gone, and a lone hitch changes nothing', () => {
  const r = play(240, 120, 30, (t) => (t < 6 ? 11 : 4)); assert.ok(Math.abs(r.fps - 120) < 1, `${r.fps}`);
  const hitch = play(240, 120, 8, (t) => (t > 4 && t < 4.01 ? 60 : 5)); assert.equal(hitch.pacer.every, 2);
});

test('60, 144 and 165 Hz panels', () => {
  assert.ok(Math.abs(play(60, 120, 5, () => 9).fps - 60) < 1); assert.ok(Math.abs(play(144, 120, 5, () => 4).fps - 144) < 2);
  assert.ok(Math.abs(play(165, 60, 5, () => 9).fps - 55) < 1); const low = play(60, 60, 12, () => 40); assert.ok(low.even < 0.1, `${low.even}`);
});

test('going on battery (240 to 60 Hz) keeps the beat', () => {
  const pacer = createPacer(); play(240, 120, 5, () => 5, pacer); const r = play(60, 120, 10, () => 5, pacer); assert.ok(Math.abs(r.fps - 60) < 1, `${r.fps}`);
});

test('chip names choose a quality the chip can hold', () => {
  const named = { 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028A0) Direct3D11 vs_5_0 ps_5_0, D3D11)': ['nvidia', 'high'], 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x0000A7A0) Direct3D11 vs_5_0 ps_5_0, D3D11)': ['intel', 'low'],
    'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)': ['intel', 'medium'], 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)': ['amd', 'medium'], 'ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)': ['amd', 'high'],
    'ANGLE (NVIDIA, NVIDIA GeForce MX450 (0x00001F97) Direct3D11 vs_5_0 ps_5_0, D3D11)': ['nvidia', 'medium'], 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)': ['none', 'low'], 'Apple M2': ['apple', 'medium'], '': ['other', 'medium'] };
  for (const [name, [maker, q]] of Object.entries(named)) { assert.equal(gpuMaker(name), maker, name); assert.equal(qualityFor(name), q, name); }
});
