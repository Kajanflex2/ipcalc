/* ==========================================================================
   ipcalc-modern - app logic
   Vanilla JS, no dependencies. IPv4 (32-bit) and IPv6 (BigInt 128-bit).
   ========================================================================== */

(function () {
  'use strict';

  // ------------------------------------------------------------------------
  // Constants & helpers
  // ------------------------------------------------------------------------

  const V6_MAX = (1n << 128n) - 1n;
  const V4_MAX = 0xffffffff;

  class CalcError extends Error {}

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatInt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }

  // ------------------------------------------------------------------------
  // IPv4 parsing / formatting
  // ------------------------------------------------------------------------

  function parseIPv4(str) {
    const parts = str.split('.');
    if (parts.length !== 4) {
      throw new CalcError('Invalid IPv4 address: expected 4 octets separated by dots.');
    }
    let value = 0;
    for (const part of parts) {
      if (!/^\d{1,3}$/.test(part)) {
        throw new CalcError('Invalid IPv4 address: each octet must be a number.');
      }
      const octet = Number(part);
      if (octet > 255) {
        throw new CalcError('Invalid IPv4 address: each octet must be between 0 and 255.');
      }
      value = (value << 8) | octet;
    }
    return value >>> 0;
  }

  function ipv4ToString(value) {
    return [
      (value >>> 24) & 255,
      (value >>> 16) & 255,
      (value >>> 8) & 255,
      value & 255,
    ].join('.');
  }

  function maskFromPrefix4(prefix) {
    return prefix === 0 ? 0 : (V4_MAX << (32 - prefix)) >>> 0;
  }

  function prefixFromMask4(mask) {
    let prefix = 0;
    let m = mask;
    while (m & 0x80000000) {
      prefix++;
      m = (m << 1) >>> 0;
    }
    if (mask !== maskFromPrefix4(prefix)) {
      throw new CalcError('Invalid IPv4 mask: the 1-bits must be contiguous.');
    }
    return prefix;
  }

  // ------------------------------------------------------------------------
  // IPv6 parsing / formatting
  // ------------------------------------------------------------------------

  function parseIPv6Groups(str) {
    let s = str.trim();
    const pct = s.indexOf('%');
    if (pct !== -1) s = s.slice(0, pct); // strip zone id (%eth0)
    if (s === '') throw new CalcError('Empty IPv6 address.');

    const parts = s.split('::');
    if (parts.length > 2) {
      throw new CalcError('Invalid IPv6 address: only one "::" is allowed.');
    }

    const hasDouble = parts.length === 2;
    let head = parts[0] === '' ? [] : parts[0].split(':');
    let tail = hasDouble ? (parts[1] === '' ? [] : parts[1].split(':')) : null;

    const hexGroup = /^[0-9a-fA-F]{1,4}$/;

    function convertEmbeddedIPv4(tokens, mustBeLast) {
      const out = [];
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        if (tok.includes('.')) {
          if (!mustBeLast || i !== tokens.length - 1) {
            throw new CalcError('Invalid IPv6 address: an embedded IPv4 must come last.');
          }
          const v4 = parseIPv4(tok);
          out.push(((v4 >>> 16) & 0xffff).toString(16));
          out.push((v4 & 0xffff).toString(16));
        } else {
          if (!hexGroup.test(tok)) {
            throw new CalcError('Invalid IPv6 address: bad hexadecimal group.');
          }
          out.push(tok);
        }
      }
      return out;
    }

    head = convertEmbeddedIPv4(head, !hasDouble);
    if (tail) tail = convertEmbeddedIPv4(tail, true);

    let tokens;
    if (!hasDouble) {
      if (head.length !== 8) {
        throw new CalcError('Invalid IPv6 address: expected 8 groups (or use "::").');
      }
      tokens = head;
    } else {
      const total = head.length + tail.length;
      if (total > 7) {
        throw new CalcError('Invalid IPv6 address: "::" must replace at least one group.');
      }
      tokens = head
        .concat(new Array(8 - total).fill('0'))
        .concat(tail);
    }

    return tokens.map((t) => parseInt(t, 16));
  }

  function ipv6ToBigInt(groups) {
    let v = 0n;
    for (const g of groups) v = (v << 16n) | BigInt(g);
    return v;
  }

  function bigIntToGroups(value) {
    const groups = [];
    for (let i = 7; i >= 0; i--) {
      groups.push(Number((value >> BigInt(i * 16)) & 0xffffn));
    }
    return groups;
  }

  function compressIPv6(groups) {
    const hex = groups.map((g) => g.toString(16));

    let bestStart = -1;
    let bestLen = 0;
    for (let i = 0; i < 8; ) {
      if (groups[i] !== 0) { i++; continue; }
      let j = i;
      while (j < 8 && groups[j] === 0) j++;
      const len = j - i;
      if (len >= 2 && len > bestLen) {
        bestStart = i;
        bestLen = len;
      }
      i = j;
    }

    if (bestStart === -1) return hex.join(':');
    const before = hex.slice(0, bestStart).join(':');
    const after = hex.slice(bestStart + bestLen).join(':');
    return before + '::' + after;
  }

  function expandIPv6(groups) {
    return groups.map((g) => g.toString(16).padStart(4, '0')).join(':');
  }

  function ipv6ToString(value) {
    return compressIPv6(bigIntToGroups(value));
  }

  function maskFromPrefix6(prefix) {
    if (prefix === 0) return 0n;
    return (V6_MAX << BigInt(128 - prefix)) & V6_MAX;
  }

  // ------------------------------------------------------------------------
  // Classification
  // ------------------------------------------------------------------------

  function classifyIPv4(value) {
    const top = (value >>> 24) & 255;
    const inNet = (net, mask) => ((value & mask) >>> 0) === net;

    if (value === 0) return 'This network (RFC 1122)';
    if (value === V4_MAX) return 'Limited broadcast';
    if (inNet(0x0a000000, 0xff000000)) return 'Private (RFC 1918)';
    if (inNet(0xac100000, 0xfff00000)) return 'Private (RFC 1918)';
    if (inNet(0xc0a80000, 0xffff0000)) return 'Private (RFC 1918)';
    if (inNet(0x7f000000, 0xff000000)) return 'Loopback';
    if (inNet(0xa9fe0000, 0xffff0000)) return 'Link local (APIPA)';
    if (inNet(0x64400000, 0xffc00000)) return 'Shared / CGNAT (RFC 6598)';
    if (inNet(0xc0000200, 0xffffff00)) return 'Documentation (RFC 5737)';
    if (inNet(0xc6336400, 0xffffff00)) return 'Documentation (RFC 5737)';
    if (inNet(0xcb007100, 0xffffff00)) return 'Documentation (RFC 5737)';
    if (inNet(0xc6120000, 0xfffe0000)) return 'Benchmarking (RFC 2544)';
    if (top >= 224 && top <= 239) return 'Multicast (RFC 1112)';
    if (top >= 240) return 'Reserved (RFC 1112)';
    if (top === 0) return 'Reserved (this network)';
    return 'Public';
  }

  function classLabelIPv4(value) {
    const top = (value >>> 24) & 255;
    if (top < 128) return 'A';
    if (top < 192) return 'B';
    if (top < 224) return 'C';
    if (top < 240) return 'D (multicast)';
    return 'E (reserved)';
  }

  function classifyIPv6(value) {
    const top16 = Number((value >> 112n) & 0xffffn);
    const top32 = (value >> 96n) & 0xffffffffn;

    if (value === 0n) return 'Unspecified (::)';
    if (value === 1n) return 'Loopback (::1)';
    if (top32 === 0x20010db8n) return 'Documentation (2001:db8::/32)';
    if ((top16 & 0xffc0) === 0xfe80) return 'Link local (fe80::/10)';
    if ((top16 & 0xfe00) === 0xfc00) return 'Unique local (fc00::/7)';
    if ((top16 & 0xff00) === 0xff00) return 'Multicast (ff00::/8)';
    if ((top16 & 0xffc0) === 0xfec0) return 'Site local (deprecated, fec0::/10)';
    if ((value >> 32n) === 0x0000ffffn) return 'IPv4-mapped (::ffff:0:0/96)';
    if ((value >> 32n) === 0x0064ff9bn) return 'NAT64 (64:ff9b::/96)';
    if ((top16 & 0xe000) === 0x2000) return 'Global unicast (2000::/3)';
    return 'Other / reserved';
  }

  // ------------------------------------------------------------------------
  // Computation
  // ------------------------------------------------------------------------

  function computeIPv4(addrValue, prefix) {
    const mask = maskFromPrefix4(prefix);
    const wildcard = (~mask) >>> 0;
    const network = (addrValue & mask) >>> 0;
    const broadcast = (network | wildcard) >>> 0;

    let first;
    let last;
    let hosts;
    if (prefix === 32) {
      first = network;
      last = network;
      hosts = 1n;
    } else if (prefix === 31) {
      first = network;
      last = broadcast;
      hosts = 2n;
    } else {
      first = (network + 1) >>> 0;
      last = (broadcast - 1) >>> 0;
      hosts = (1n << BigInt(32 - prefix)) - 2n;
    }

    return { version: 4, addrValue, prefix, mask, wildcard, network, broadcast, first, last, hosts };
  }

  function computeIPv6(addrValue, prefix) {
    const mask = maskFromPrefix6(prefix);
    const network = addrValue & mask;
    const last = network | (V6_MAX ^ mask);
    const first = prefix >= 127 ? network : network + 1n;
    const count = 1n << BigInt(128 - prefix);
    return { version: 6, addrValue, prefix, mask, network, first, last, count };
  }

  // Split a network into smaller equal subnets (larger prefix).
  function splitNetwork(data, newPrefix) {
    const maxPrefix = data.version === 4 ? 32 : 128;
    if (!Number.isInteger(newPrefix) || newPrefix <= data.prefix || newPrefix > maxPrefix) {
      throw new CalcError('New prefix must be between /' + (data.prefix + 1) + ' and /' + maxPrefix + '.');
    }

    const total = 1n << BigInt(newPrefix - data.prefix);
    const shown = total > 256n ? 256 : Number(total);
    const subnets = [];

    if (data.version === 4) {
      const blockSize = Number(1n << BigInt(32 - newPrefix));
      for (let i = 0; i < shown; i++) {
        const network = (data.network + i * blockSize) >>> 0;
        const broadcast = (network + blockSize - 1) >>> 0;
        let first;
        let last;
        let hosts;
        if (newPrefix === 32) {
          first = network;
          last = network;
          hosts = 1n;
        } else if (newPrefix === 31) {
          first = network;
          last = broadcast;
          hosts = 2n;
        } else {
          first = (network + 1) >>> 0;
          last = (broadcast - 1) >>> 0;
          hosts = (1n << BigInt(32 - newPrefix)) - 2n;
        }
        subnets.push({ index: i, network: network, broadcast: broadcast, first: first, last: last, hosts: hosts });
      }
    } else {
      const blockSize = 1n << BigInt(128 - newPrefix);
      for (let i = 0; i < shown; i++) {
        const network = data.network + BigInt(i) * blockSize;
        const last = network + blockSize - 1n;
        const first = newPrefix >= 127 ? network : network + 1n;
        subnets.push({ index: i, network: network, first: first, last: last, hosts: blockSize });
      }
    }

    return { total: total, shown: shown, subnets: subnets };
  }

  // ------------------------------------------------------------------------
  // Input parsing
  // ------------------------------------------------------------------------

  function parsePrefix(str, max) {
    if (!/^\d{1,3}$/.test(str)) {
      throw new CalcError('Invalid prefix: enter a number, e.g. /24.');
    }
    const prefix = Number(str);
    if (prefix > max) {
      throw new CalcError(
        max === 32
          ? 'Invalid prefix: for IPv4 it must be between 0 and 32.'
          : 'Invalid prefix: for IPv6 it must be between 0 and 128.'
      );
    }
    return prefix;
  }

  function parseQuery(raw) {
    let s = String(raw).trim().replace(/\s+/g, ' ');
    if (s === '') throw new CalcError('Enter an IP address.');

    let addr;
    let prefixStr = null;
    const slash = s.indexOf('/');
    if (slash !== -1) {
      addr = s.slice(0, slash).trim();
      prefixStr = s.slice(slash + 1).trim();
      if (prefixStr === '') throw new CalcError('Missing prefix after "/".');
    } else {
      const tokens = s.split(' ');
      addr = tokens[0];
      if (tokens.length === 2) prefixStr = tokens[1];
      else if (tokens.length > 2) {
        throw new CalcError('Unrecognized format. Example: 192.168.1.1/24');
      }
    }

    if (addr === '') throw new CalcError('Missing address before the prefix.');
    const isV6 = addr.includes(':');

    if (!isV6) {
      const addrValue = parseIPv4(addr);
      let prefix = 32;
      if (prefixStr !== null) {
        prefix = prefixStr.includes('.')
          ? prefixFromMask4(parseIPv4(prefixStr))
          : parsePrefix(prefixStr, 32);
      }
      return computeIPv4(addrValue, prefix);
    }

    const addrValue = ipv6ToBigInt(parseIPv6Groups(addr));
    let prefix = 128;
    if (prefixStr !== null) {
      if (prefixStr.includes('.')) {
        throw new CalcError('A dotted-decimal mask is not valid for IPv6: use a prefix (/64).');
      }
      prefix = parsePrefix(prefixStr, 128);
    }
    return computeIPv6(addrValue, prefix);
  }

  // ------------------------------------------------------------------------
  // Rendering
  // ------------------------------------------------------------------------

  function makeCopyBtn(label, copyTextValue) {
    const btn = el('button', 'copy-btn', 'Copy');
    btn.type = 'button';
    btn.dataset.copy = copyTextValue;
    btn.setAttribute('aria-label', 'Copy ' + label);
    return btn;
  }

  function buildTile(label, value, index, opts) {
    opts = opts || {};
    const tile = el('div', 'tile');
    tile.style.setProperty('--i', index);

    tile.appendChild(el('span', 'tile-label', label));
    const strong = el('strong', 'tile-value', value);
    if (opts.meta) strong.appendChild(el('span', 'meta', opts.meta));
    tile.appendChild(strong);

    if (opts.copy !== false) {
      tile.appendChild(makeCopyBtn(label, opts.copy !== undefined ? opts.copy : value));
    }
    return tile;
  }

  function buildField(label, value, index, opts) {
    opts = opts || {};
    const row = el('div', 'field');
    row.style.setProperty('--i', index);

    row.appendChild(el('dt', null, label));
    const dd = el('dd', null, value);
    if (opts.meta) dd.appendChild(el('span', 'meta', opts.meta));
    row.appendChild(dd);

    if (opts.copy !== false) {
      row.appendChild(makeCopyBtn(label, opts.copy !== undefined ? opts.copy : value));
    }
    return row;
  }

  function buildLegend(netBits, hostBits) {
    const legend = el('span', 'legend');

    const netItem = el('span', null);
    netItem.appendChild(el('span', 'swatch swatch-net'));
    netItem.appendChild(document.createTextNode(netBits + ' network bits'));

    const hostItem = el('span', null);
    hostItem.appendChild(el('span', 'swatch swatch-host'));
    hostItem.appendChild(document.createTextNode(hostBits + ' host bits'));

    legend.appendChild(netItem);
    legend.appendChild(hostItem);
    return legend;
  }

  function buildBinaryV4(data) {
    const block = el('div', 'binary-block');
    const label = el('p', 'binary-label', 'Binary representation');
    label.appendChild(buildLegend(data.prefix, 32 - data.prefix));
    block.appendChild(label);

    const bin = el('p', 'binary');
    const bits = data.addrValue.toString(2).padStart(32, '0');
    for (let i = 0; i < 32; i++) {
      bin.appendChild(el('span', i < data.prefix ? 'net' : 'host', bits[i]));
      if (i % 8 === 7 && i < 31) bin.appendChild(el('span', 'sep', '.'));
    }
    block.appendChild(bin);
    return block;
  }

  function buildBinaryV6(data) {
    const block = el('div', 'binary-block');
    const label = el('p', 'binary-label', 'Binary representation');
    label.appendChild(buildLegend(data.prefix, 128 - data.prefix));
    block.appendChild(label);

    const groups = bigIntToGroups(data.addrValue);
    const grid = el('div', 'groups');
    const bitChars = groups.map((g) => g.toString(2).padStart(16, '0'));

    for (let g = 0; g < 8; g++) {
      const start = g * 16;
      const fullyNet = start + 16 <= data.prefix;
      const fullyHost = start >= data.prefix;
      const box = el('div', 'group' + (fullyNet ? ' net-part' : fullyHost ? ' host-part' : ' mixed-part'));

      const bitsSpan = el('span', 'grp-bits');
      for (let b = 0; b < 16; b++) {
        bitsSpan.appendChild(el('span', start + b < data.prefix ? 'net' : 'host', bitChars[g][b]));
        if (b === 7) bitsSpan.appendChild(document.createTextNode(' '));
      }
      box.appendChild(bitsSpan);
      box.appendChild(el('span', 'grp-hex', groups[g].toString(16).padStart(4, '0')));
      grid.appendChild(box);
    }
    block.appendChild(grid);
    return block;
  }

  function buildSplitTable(data, newPrefix, subnets) {
    const table = el('table', 'split-table');
    const thead = el('thead');
    const headRow = el('tr');
    const cols = data.version === 4
      ? ['#', 'Network', 'Range', 'Broadcast', 'Hosts']
      : ['#', 'Network', 'First', 'Last', 'Addresses'];
    cols.forEach(function (label) { headRow.appendChild(el('th', null, label)); });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = el('tbody');
    subnets.forEach(function (subnet) {
      const row = el('tr');
      row.appendChild(el('td', null, String(subnet.index + 1)));
      if (data.version === 4) {
        row.appendChild(el('td', null, ipv4ToString(subnet.network) + '/' + newPrefix));
        row.appendChild(el('td', null, ipv4ToString(subnet.first) + ' - ' + ipv4ToString(subnet.last)));
        row.appendChild(el('td', null, ipv4ToString(subnet.broadcast)));
        row.appendChild(el('td', null, formatInt(subnet.hosts)));
      } else {
        row.appendChild(el('td', null, ipv6ToString(subnet.network) + '/' + newPrefix));
        row.appendChild(el('td', null, ipv6ToString(subnet.first)));
        row.appendChild(el('td', null, ipv6ToString(subnet.last)));
        row.appendChild(el('td', null, '2^' + (128 - newPrefix)));
      }
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    return table;
  }

  function buildSplitPanel(data) {
    const maxPrefix = data.version === 4 ? 32 : 128;
    const block = el('div', 'split-block');

    const head = el('div', 'split-head');
    head.appendChild(el('h3', null, 'Split into subnets'));

    if (data.prefix >= maxPrefix) {
      block.appendChild(head);
      block.appendChild(el('p', 'split-note', 'This is already a single address (/' + data.prefix + ').'));
      return block;
    }

    const control = el('div', 'split-control');
    control.appendChild(el('span', null, 'New prefix'));
    const input = el('input', 'split-input');
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = String(data.prefix + 1);
    input.max = String(maxPrefix);
    input.value = String(Math.min(data.prefix + 1, maxPrefix));
    input.setAttribute('aria-label', 'New prefix');
    const btn = el('button', 'split-btn', 'Split');
    btn.type = 'button';
    control.appendChild(input);
    control.appendChild(btn);
    head.appendChild(control);
    block.appendChild(head);

    const note = el('p', 'split-note');
    const wrap = el('div', 'split-table-wrap');
    block.appendChild(note);
    block.appendChild(wrap);

    function update() {
      note.classList.remove('error');
      wrap.innerHTML = '';
      const newPrefix = Number(input.value);
      let result;
      try {
        result = splitNetwork(data, newPrefix);
      } catch (err) {
        if (!(err instanceof CalcError)) throw err;
        note.textContent = err.message;
        note.classList.add('error');
        return;
      }
      let message = formatInt(result.total) + ' ' + (result.total === 1n ? 'subnet' : 'subnets') + ' of /' + newPrefix;
      if (result.total > BigInt(result.shown)) {
        message += ' - showing the first ' + result.shown + '.';
      }
      note.textContent = message;
      wrap.appendChild(buildSplitTable(data, newPrefix, result.subnets));
    }

    btn.addEventListener('click', update);
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        update();
      }
    });
    update();
    return block;
  }

  function buildHead(data) {
    const head = el('div', 'results-head');
    const left = el('div', 'head-left');
    const addr = data.version === 4
      ? ipv4ToString(data.addrValue)
      : ipv6ToString(data.addrValue);
    left.appendChild(el('span', 'badge' + (data.version === 6 ? ' v6' : ''), 'IPv' + data.version));
    left.appendChild(el('h2', 'results-title', addr + '/' + data.prefix));
    head.appendChild(left);
    return head;
  }

  function renderResults(data, container) {
    const wasVisible = !container.hidden;
    container.innerHTML = '';

    const card = el('div', 'results-card' + (wasVisible ? ' instant' : ''));
    const inner = el('div', 'results-inner');
    const tiles = el('div', 'tiles');
    const fields = el('dl', 'fields');
    let tileIndex = 0;
    let fieldIndex = 0;

    if (data.version === 4) {
      const networkCidr = ipv4ToString(data.network) + '/' + data.prefix;
      let hostMeta = '';
      if (data.prefix === 31) hostMeta = 'point-to-point';
      if (data.prefix === 32) hostMeta = 'single host';

      tiles.appendChild(buildTile('Network', networkCidr, tileIndex++, { copy: ipv4ToString(data.network) }));
      tiles.appendChild(buildTile('Usable hosts', formatInt(data.hosts), tileIndex++, { meta: hostMeta }));
      tiles.appendChild(buildTile('Scope', classifyIPv4(data.network), tileIndex++, { copy: false }));

      const rows = [
        ['Address', ipv4ToString(data.addrValue)],
        ['Netmask', ipv4ToString(data.mask), { meta: '/' + data.prefix }],
        ['Wildcard', ipv4ToString(data.wildcard)],
        ['Broadcast', ipv4ToString(data.broadcast)],
      ];
      if (data.prefix <= 30) {
        rows.push(['First usable', ipv4ToString(data.first)]);
        rows.push(['Last usable', ipv4ToString(data.last)]);
      }
      rows.push(['Class', classLabelIPv4(data.network), { copy: false }]);

      for (const [label, value, opts] of rows) {
        fields.appendChild(buildField(label, value, fieldIndex++, opts));
      }
    } else {
      const exp = 128 - data.prefix;
      const networkCidr = ipv6ToString(data.network) + '/' + data.prefix;

      tiles.appendChild(buildTile('Network', networkCidr, tileIndex++, { copy: ipv6ToString(data.network) }));
      tiles.appendChild(buildTile('Addresses (2^' + exp + ')', formatInt(data.count), tileIndex++, { copy: false }));
      tiles.appendChild(buildTile('Type', classifyIPv6(data.network), tileIndex++, { copy: false }));

      const rows = [
        ['Address (compressed)', ipv6ToString(data.addrValue)],
        ['Address (expanded)', expandIPv6(bigIntToGroups(data.addrValue))],
        ['Prefix', '/' + data.prefix, { copy: false }],
        ['First usable', ipv6ToString(data.first)],
        ['Last address', ipv6ToString(data.last), { meta: 'no broadcast in IPv6' }],
      ];
      for (const [label, value, opts] of rows) {
        fields.appendChild(buildField(label, value, fieldIndex++, opts));
      }
    }

    inner.appendChild(buildHead(data));
    inner.appendChild(tiles);
    inner.appendChild(fields);
    inner.appendChild(data.version === 4 ? buildBinaryV4(data) : buildBinaryV6(data));
    inner.appendChild(buildSplitPanel(data));
    card.appendChild(inner);
    container.appendChild(card);
    container.hidden = false;
  }

  // ------------------------------------------------------------------------
  // Wiring
  // ------------------------------------------------------------------------

  const form = document.getElementById('calc-form');
  const input = document.getElementById('ip-input');
  const errorBox = document.getElementById('error-message');
  const results = document.getElementById('results');
  const themeToggle = document.getElementById('theme-toggle');

  let debounceTimer = null;
  let toast = null;
  let toastTimer = null;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
    input.setAttribute('aria-invalid', 'true');
  }

  function clearError() {
    errorBox.hidden = true;
    errorBox.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  function calculate(showErrors) {
    const raw = input.value.trim();
    if (raw === '') {
      results.hidden = true;
      clearError();
      return null;
    }
    try {
      const data = parseQuery(raw);
      renderResults(data, results);
      clearError();
      try {
        history.replaceState(null, '', '#' + encodeURIComponent(raw));
      } catch (e) { /* ignore */ }
      return data;
    } catch (err) {
      if (!(err instanceof CalcError)) throw err;
      results.hidden = true;
      if (showErrors) showError(err.message);
      return null;
    }
  }

  function scheduleLiveCalc() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(function () { calculate(false); }, 180);
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    calculate(true);
    input.blur();
  });

  input.addEventListener('input', scheduleLiveCalc);

  document.querySelectorAll('.example').forEach(function (btn) {
    btn.addEventListener('click', function () {
      input.value = btn.dataset.value;
      calculate(true);
      input.focus();
    });
  });

  // Copy - event delegation
  results.addEventListener('click', function (event) {
    const btn = event.target.closest('.copy-btn');
    if (!btn) return;
    copyText(btn.dataset.copy, btn);
  });

  function copyText(text, btn) {
    const done = function () {
      markCopied(btn);
      showToast('Copied to clipboard');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
    done();
  }

  function markCopied(btn) {
    if (!btn) return;
    clearTimeout(btn._copyTimer);
    if (!btn._copyLabel) btn._copyLabel = btn.textContent;
    btn.textContent = 'Copied';
    btn.classList.add('copied');
    btn._copyTimer = setTimeout(function () {
      btn.textContent = btn._copyLabel;
      btn.classList.remove('copied');
    }, 1200);
  }

  function showToast(message) {
    if (!toast) {
      toast = el('div', 'toast');
      toast.setAttribute('role', 'status');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.remove('show'); }, 1800);
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('ipcalc-theme', theme); } catch (e) { /* ignore */ }
  }

  (function initTheme() {
    let stored = null;
    try { stored = localStorage.getItem('ipcalc-theme'); } catch (e) { /* ignore */ }
    document.documentElement.dataset.theme = stored === 'light' ? 'light' : 'dark';
  })();

  themeToggle.addEventListener('click', function () {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
  });

  // Initial value from hash
  (function initFromHash() {
    if (location.hash.length > 1) {
      let raw = location.hash.slice(1);
      try { raw = decodeURIComponent(raw); } catch (e) { /* ignore */ }
      input.value = raw;
      calculate(false);
    }
  })();
})();
