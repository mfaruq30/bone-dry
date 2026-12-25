// Choosing the address in the QR code. The first case is the real network list of the laptop this was built on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lanCandidates } from '../server/lan.js';

const v4 = (address, internal = false) => ({ family: 'IPv4', address, internal, cidr: address + '/24' });
const best = async (ifaces, routed) => (await lanCandidates(ifaces, routed))[0]?.address;

test('Wi-Fi wins over the WSL adapter, which no phone can reach', async () => {
  const list = { 'vEthernet (WSL (Hyper-V firewall))': [v4('172.17.80.1')], 'Wi-Fi': [v4('192.168.1.50'), { family: 'IPv6', address: 'fe80::1', internal: false }], 'Loopback Pseudo-Interface 1': [v4('127.0.0.1', true)] };
  assert.equal(await best(list, '192.168.1.50'), '192.168.1.50');
  assert.equal(await best(list, null), '192.168.1.50');
  assert.equal((await lanCandidates(list, null)).length, 2);
});
test('a VPN that owns the default route does not win', async () => {
  assert.equal(await best({ 'NordLynx': [v4('10.5.0.2')], 'WLAN': [v4('192.168.0.20')] }, '10.5.0.2'), '192.168.0.20');
});
test('the Windows hotspot wins when it is on, whatever its adapter is called', async () => {
  assert.equal(await best({ 'Wi-Fi': [v4('192.168.1.50')], 'Local Area Connection* 10': [v4('192.168.137.1')] }, '192.168.1.50'), '192.168.137.1');
});
test('addresses without a lease are ignored, and no network gives an empty list', async () => {
  assert.deepEqual(await lanCandidates({ 'Ethernet 2': [v4('169.254.10.2')], lo: [v4('127.0.0.1', true)] }, null), []);
});
