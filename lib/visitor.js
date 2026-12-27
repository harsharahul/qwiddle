// Identifies visitors by network address so limits and blocks apply to one
// visitor and not to everybody. The address header is set by the host in front
// of the worker, which must discard any copy the visitor sends.
export const ADDRESS_HEADER = 'cf-connecting-ip';

const V4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

// IPv4 stays whole. IPv6 is cut to its /64, because one connection usually
// controls that whole range. Returns null for anything else.
export function normalizeAddress(value) {
  let text = String(value ?? '').trim().toLowerCase().replace(/\/64$/, '');
  if (V4.test(text)) return text;
  const mapped = text.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return V4.test(mapped[1]) ? mapped[1] : null;
  if (!text.includes(':') || !/^[0-9a-f:]+$/.test(text)) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const gap = 8 - head.length - tail.length;
  if (halves.length === 1 ? gap !== 0 : gap < 1) return null;
  const groups = [...head, ...Array(gap).fill('0'), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':') + '::/64';
}

export function readVisitor(request) {
  const country = request.headers.get('cf-ipcountry') || '';
  return {
    // Requests without an address share one allowance and never go unlimited.
    address: normalizeAddress(request.headers.get(ADDRESS_HEADER)) || 'unknown',
    country: /^[A-Z][A-Z0-9]$/.test(country) ? country : '',
  };
}

// Counts requests in memory before any database work. It resets when the worker
// restarts, so durable limits live in the store.
export function createMeter(periodMs, now = Date.now) {
  let slot = 0;
  let counts = new Map();
  const roll = () => {
    const current = Math.floor(now() / periodMs);
    if (current !== slot || counts.size > 20000) { slot = current; counts = new Map(); }
  };
  const add = (key) => {
    roll();
    const n = (counts.get(key) || 0) + 1;
    counts.set(key, n);
    return n;
  };
  add.peek = (key) => { roll(); return counts.get(key) || 0; };
  return add;
}
