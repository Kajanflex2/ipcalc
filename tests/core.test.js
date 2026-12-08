/* Core logic tests for ipcalc-modern. Run: node tests/core.test.js */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'assets', 'app.js'), 'utf8');
const CUT = SRC.indexOf('  // Wiring');
assert(CUT > 0, 'Wiring marker not found in app.js');

const exposed = SRC.slice(0, CUT) +
  '\n  return { parseQuery, parseIPv4, ipv6ToBigInt, parseIPv6Groups, compressIPv6, expandIPv6, classifyIPv4, classifyIPv6, splitNetwork };\n})';
const factory = vm.runInNewContext('(' + exposed + ')', {});
const core = factory();

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('ok   ' + name);
  } catch (err) {
    console.error('FAIL ' + name + '\n     ' + err.message);
    process.exitCode = 1;
  }
}

function v4(input, expected) {
  const d = core.parseQuery(input);
  for (const [key, value] of Object.entries(expected)) {
    assert.strictEqual(d[key], value, input + ' → ' + key + ': ' + d[key] + ' ≠ ' + value);
  }
}

// ---------------- IPv4 ----------------

check('192.168.1.1/24', () => {
  v4('192.168.1.1/24', {
    version: 4, prefix: 24,
    mask: 0xffffff00, wildcard: 0x000000ff,
    network: 0xc0a80100, broadcast: 0xc0a801ff,
    first: 0xc0a80101, last: 0xc0a801fe,
    hosts: 254n,
  });
});

check('10.0.0.0/8', () => {
  v4('10.0.0.0/8', {
    network: 0x0a000000, broadcast: 0x0affffff,
    hosts: 16777214n,
  });
});

check('172.16.5.10 with decimal netmask', () => {
  v4('172.16.5.10 255.255.240.0', {
    prefix: 20, network: 0xac100000, broadcast: 0xac100fff,
    hosts: 4094n,
  });
});

check('203.0.113.42/26', () => {
  v4('203.0.113.42/26', {
    network: 0xcb007100, broadcast: 0xcb00713f, hosts: 62n,
  });
});

check('0.0.0.0/0', () => {
  v4('0.0.0.0/0', {
    mask: 0, wildcard: 0xffffffff, network: 0,
    broadcast: 0xffffffff, hosts: 4294967294n,
  });
});

check('192.168.1.1/32 single host', () => {
  v4('192.168.1.1/32', { hosts: 1n, first: 0xc0a80101, last: 0xc0a80101 });
});

check('192.168.1.0/31 point-to-point', () => {
  v4('192.168.1.0/31', { hosts: 2n, first: 0xc0a80100, last: 0xc0a80101 });
});

check('classifyIPv4', () => {
  assert.strictEqual(core.classifyIPv4(0x0a000001), 'Private (RFC 1918)');
  assert.strictEqual(core.classifyIPv4(0xac100001), 'Private (RFC 1918)');
  assert.strictEqual(core.classifyIPv4(0xc0a80001), 'Private (RFC 1918)');
  assert.strictEqual(core.classifyIPv4(0x7f000001), 'Loopback');
  assert.strictEqual(core.classifyIPv4(0xa9fe0001), 'Link local (APIPA)');
  assert.strictEqual(core.classifyIPv4(0x64400001), 'Shared / CGNAT (RFC 6598)');
  assert.strictEqual(core.classifyIPv4(0xcb007101), 'Documentation (RFC 5737)');
  assert.strictEqual(core.classifyIPv4(0x08080808), 'Public');
  assert.strictEqual(core.classifyIPv4(0xe0000001), 'Multicast (RFC 1112)');
});

// ---------------- IPv6 ----------------

check('2001:db8::1/64', () => {
  const d = core.parseQuery('2001:db8::1/64');
  assert.strictEqual(d.version, 6);
  assert.strictEqual(d.prefix, 64);
  assert.strictEqual(core.expandIPv6(Array.from({ length: 8 }, (_, i) => Number((d.network >> BigInt((7 - i) * 16)) & 0xffffn))),
    '2001:0db8:0000:0000:0000:0000:0000:0000');
  assert.strictEqual(core.compressIPv6(Array.from({ length: 8 }, (_, i) => Number((d.last >> BigInt((7 - i) * 16)) & 0xffffn))),
    '2001:db8::ffff:ffff:ffff:ffff');
  assert.strictEqual(d.count, 1n << 64n);
});

check('fde6:36fc:c985:0:c2c1:c0ff:fe1d:cc7f/64', () => {
  const d = core.parseQuery('fde6:36fc:c985:0:c2c1:c0ff:fe1d:cc7f/64');
  const groups = Array.from({ length: 8 }, (_, i) => Number((d.network >> BigInt((7 - i) * 16)) & 0xffffn));
  assert.strictEqual(core.compressIPv6(groups), 'fde6:36fc:c985::');
});

check('fe80::cafe/10', () => {
  const d = core.parseQuery('fe80::cafe/10');
  const groups = Array.from({ length: 8 }, (_, i) => Number((d.network >> BigInt((7 - i) * 16)) & 0xffffn));
  assert.strictEqual(core.compressIPv6(groups), 'fe80::');
  assert.strictEqual(core.classifyIPv6(d.network), 'Link local (fe80::/10)');
});

check('::1/128 loopback', () => {
  const d = core.parseQuery('::1/128');
  assert.strictEqual(d.count, 1n);
  assert.strictEqual(d.first, 1n);
  assert.strictEqual(core.classifyIPv6(d.network), 'Loopback (::1)');
});

check(':: unspecified', () => {
  const d = core.parseQuery('::/0');
  assert.strictEqual(d.count, 1n << 128n);
  assert.strictEqual(core.classifyIPv6(d.network), 'Unspecified (::)');
});

check('IPv4-mapped ::ffff:192.168.1.1/96', () => {
  const d = core.parseQuery('::ffff:192.168.1.1/96');
  assert.strictEqual(core.compressIPv6(Array.from({ length: 8 }, (_, i) => Number((d.network >> BigInt((7 - i) * 16)) & 0xffffn))),
    '::ffff:0:0');
  assert.strictEqual(core.compressIPv6(Array.from({ length: 8 }, (_, i) => Number((d.addrValue >> BigInt((7 - i) * 16)) & 0xffffn))),
    '::ffff:c0a8:101');
  assert.strictEqual(core.classifyIPv6(d.network), 'IPv4-mapped (::ffff:0:0/96)');
});

check('2a01:cb00:1234::/48 global', () => {
  const d = core.parseQuery('2a01:cb00:1234::/48');
  assert.strictEqual(core.classifyIPv6(d.network), 'Global unicast (2000::/3)');
});

check('compression RFC 5952', () => {
  const cases = [
    [['2001', 'db8', '0', '0', '1', '0', '0', '1'].map((h) => parseInt(h, 16)), '2001:db8::1:0:0:1'],
    [[0, 0, 0, 0, 0, 0, 0, 0], '::'],
    [[0, 0, 0, 0, 0, 0, 0, 1], '::1'],
    [[1, 0, 0, 0, 0, 0, 0, 0], '1::'],
  ];
  for (const [groups, expected] of cases) {
    assert.strictEqual(core.compressIPv6(groups), expected);
  }
});

// ---------------- Subnet splitting ----------------

check('splitNetwork IPv4 /24 -> /26', () => {
  const d = core.parseQuery('192.168.1.0/24');
  const r = core.splitNetwork(d, 26);
  assert.strictEqual(r.total, 4n);
  assert.strictEqual(r.shown, 4);
  const nets = Array.from(r.subnets, (s) => s.network);
  assert.deepStrictEqual(nets, [0xc0a80100, 0xc0a80140, 0xc0a80180, 0xc0a801c0]);
  assert.strictEqual(r.subnets[0].broadcast, 0xc0a8013f);
  assert.strictEqual(r.subnets[3].broadcast, 0xc0a801ff);
  assert.strictEqual(r.subnets[3].hosts, 62n);
});

check('splitNetwork IPv6 /64 -> /66', () => {
  const d = core.parseQuery('2001:db8::/64');
  const r = core.splitNetwork(d, 66);
  assert.strictEqual(r.total, 4n);
  const groups = Array.from({ length: 8 }, (_, i) => Number((r.subnets[1].network >> BigInt((7 - i) * 16)) & 0xffffn));
  assert.strictEqual(core.compressIPv6(groups), '2001:db8:0:0:4000::');
  assert.strictEqual(r.subnets[0].hosts, 1n << 62n);
});

check('splitNetwork caps the table and rejects bad prefixes', () => {
  const d = core.parseQuery('10.0.0.0/8');
  const r = core.splitNetwork(d, 20);
  assert.strictEqual(r.total, 4096n);
  assert.strictEqual(r.shown, 256);
  assert.throws(() => core.splitNetwork(d, 8));
  assert.throws(() => core.splitNetwork(d, 33));
});

// ---------------- Invalid inputs ----------------

check('rejects invalid inputs', () => {
  const bad = ['300.1.1.1/24', '1.2.3', '192.168.1.1/33', 'abc/24',
    '2001:db8::1::2/64', '2001:db8::/129', '1:2:3:4:5:6:7:8:9',
    ':1:2:3:4:5:6:7', '/24', '', '192.168.1.1 255.0.255.0'];
  for (const input of bad) {
    let threw = false;
    try { core.parseQuery(input); } catch (e) { threw = true; }
    assert(threw, 'should reject: ' + JSON.stringify(input));
  }
});

// ---------------- Summary ----------------

console.log('\n' + passed + ' checks passed' + (process.exitCode ? ' - WITH FAILURES' : '.'));
