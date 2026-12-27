import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { client, keyed, tokened, worker } from './helpers.mjs';
import { openDatabase } from '../scripts/local-db.mjs';
import { createHuntServer } from '../scripts/server.mjs';
import { DAY, HOUR, KEEP, createStore } from '../dist/lib/store.js';
import { createAdminStore } from '../dist/lib/admin-store.js';
import { cleanHunt, reviewHunt } from '../dist/lib/schema.js';
import { sampleHunt } from '../dist/lib/sample.js';
import { normalizeAddress } from '../dist/lib/visitor.js';

const memory = () => openDatabase(':memory:');
const count = async (DB, table) => (await DB.query('SELECT COUNT(*) AS n FROM ' + table))[0].n;
const owner = { 'x-docklets-caller': 'connector' };
const ADMIN = { 'x-qwiddle-admin': '1' };

async function liveCopy(call) {
  const { data: { id, key } } = await call('POST', 'hunts', { from: 'sample' });
  assert.equal((await call('POST', 'studio/' + id + '/publish', {}, keyed(key))).status, 200);
  return { id, key };
}
// Goes through the real approval flow and returns a logged-in caller.
async function admin(DB, call = client(DB)) {
  const { data: device } = await call('POST', 'admin/device', {}, ADMIN);
  assert.equal((await call('POST', 'owner/approve', { code: device.code }, owner)).status, 200);
  const claim = await call('POST', 'admin/device/claim', { secret: device.secret }, ADMIN);
  const cookie = claim.headers.get('set-cookie').split(';')[0];
  const as = (method, path, body, headers = {}) => call(method, 'admin/' + path, body, { ...ADMIN, cookie, ...headers });
  return Object.assign(as, { password: claim.data.password, cookie, setCookie: claim.headers.get('set-cookie') });
}

test('one visitor reaching the game limit does not stop anyone else', async () => {
  const DB = memory();
  const greedy = client(DB);
  let started = 0;
  let last;
  while (started < 200 && (last = await greedy('POST', 'runs', { hunt: 'SOUTHBAY' })).status === 201) started++;
  assert.equal(started, 60);
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
  assert.equal((await client(DB)('POST', 'runs', { hunt: 'SOUTHBAY' })).status, 201);
});
test('hunt creation is limited per visitor, and IPv6 neighbours share a limit', async () => {
  const DB = memory();
  for (let i = 0; i < 5; i++) assert.equal((await client(DB, '2001:db8:1:2::' + i)('POST', 'hunts', { from: 'blank' })).status, 201);
  assert.equal((await client(DB, '2001:db8:1:2:ffff::9')('POST', 'hunts', { from: 'blank' })).status, 429);
  assert.equal((await client(DB, '2001:db8:1:3::1')('POST', 'hunts', { from: 'blank' })).status, 201);
});
test('requests without an address share one allowance', async () => {
  const DB = memory();
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await client(DB, null)('POST', 'hunts', { from: 'blank' })).status);
  assert.equal(statuses.at(-1), 429);
});
test('a flood of requests is cut off, recorded once, and leaves others alone', async () => {
  const DB = memory();
  const flood = client(DB, '203.0.113.50');
  let refused = 0;
  for (let i = 0; i < 330; i++) if ((await flood('GET', 'hunts/SOUTHBAY')).status === 429) refused++;
  assert.ok(refused >= 29, String(refused));
  assert.equal((await DB.query("SELECT COUNT(*) AS n FROM events WHERE kind = 'refused'"))[0].n, 1);
  assert.equal((await client(DB)('GET', 'hunts/SOUTHBAY')).status, 200);
});
test('guessing hunt codes is limited', async () => {
  const DB = memory();
  const guess = client(DB);
  let last;
  for (let i = 0; i < 41; i++) last = await guess('GET', 'hunts/NOPE' + i);
  assert.equal(last.status, 429);
  assert.equal((await guess('GET', 'hunts/SOUTHBAY')).status, 429, 'a right guess is refused too');
  assert.equal((await guess('POST', 'runs', { hunt: 'SOUTHBAY' })).status, 429);
  assert.equal((await client(DB)('GET', 'hunts/SOUTHBAY')).status, 200);
});

test('saving and rehearsing over and over cannot grow the database without bound', async () => {
  const DB = memory();
  const call = client(DB);
  const { data: { id, key } } = await call('POST', 'hunts', { from: 'sample' });
  const draft = (await call('GET', 'studio/' + id, null, keyed(key))).data.draft;
  draft.checkpoints = Array.from({ length: 11 }, (_, i) => ({ ...draft.checkpoints[0], id: 'c' + i, clues: Array(5).fill('x'.repeat(430)) }));
  let rev = 1;
  let refused = 0;
  for (let i = 0; i < 90; i++) {
    const saved = await call('PUT', 'studio/' + id, { rev, draft }, keyed(key));
    assert.equal(saved.status, 200);
    rev = saved.data.rev;
    if ((await call('POST', 'runs', { hunt: id, practice: true }, keyed(key))).status === 429) refused++;
  }
  assert.equal(refused, 30);
  const [{ bytes }] = await DB.query('SELECT SUM(octet_length(doc)) AS bytes FROM versions WHERE hunt_id = ?', [id]);
  assert.ok(bytes <= 96 * 1024, bytes + ' bytes kept');
  const before = await count(DB, 'versions');
  await call('PUT', 'studio/' + id, { rev, draft }, keyed(key));
  await call('POST', 'runs', { hunt: id, practice: true }, keyed(key));
  assert.equal(await count(DB, 'versions'), before, 'a refused rehearsal stores nothing');
});
test('a nearly full database refuses new things but keeps saving progress', async () => {
  const DB = memory();
  const call = client(DB);
  const { data: run } = await call('POST', 'runs', { hunt: 'SOUTHBAY' });
  const full = client(DB, '198.18.0.1', { MAX_STORAGE_MB: '0.001' });
  assert.equal((await full('POST', 'hunts', { from: 'blank' })).status, 503);
  assert.equal((await full('POST', 'runs', { hunt: 'SOUTHBAY' })).status, 503);
  assert.equal((await full('POST', 'run/answer', { step: run.view.step, answer: 'park' }, tokened(run.token))).data.view.phase, 'travel');
});
test('oversized hunts are refused by bytes, not characters', () => {
  const big = { ...sampleHunt, checkpoints: Array.from({ length: 8 }, () => ({ clues: Array(6).fill('\u6771'.repeat(400)) })) };
  assert.throws(() => cleanHunt(big), /too long/);
});

test('old and abandoned data expires, and live hunts and active games stay', async () => {
  const DB = memory();
  let clock = 1000 * DAY;
  const store = createStore(DB, { now: () => clock });
  await store.gate('198.51.100.1');
  const blank = await store.createHunt(cleanHunt({ title: 'Blank', checkpoints: [] }));
  const draft = await store.createHunt(cleanHunt(sampleHunt));
  const live = await store.createHunt(cleanHunt(sampleHunt));
  await store.publish(live.id, 1, cleanHunt(sampleHunt));
  const state = { index: 1, phase: 'clue', question: 0 };
  const active = await store.createRun(live.id, 1, 'A', false, state);
  const untouched = await store.createRun(live.id, 1, 'B', false, { ...state, index: 0 });
  await store.record({ address: '198.51.100.1', country: 'US' }, 'games', 'game.started', live.id);
  await store.report(live.id, 'other', 'note', '198.51.100.1');
  clock += KEEP.blankDraft + HOUR;
  await store.gate('198.51.100.1');
  assert.equal(await store.openStudio(blank.id, blank.key), null);
  assert.equal(await store.getRun(untouched), null);
  assert.ok(await store.getRun(active));
  clock = 1000 * DAY + KEEP.address + DAY;
  await store.gate('198.51.100.1');
  for (const table of ['visitors', 'events', 'limits']) assert.ok(!JSON.stringify(await DB.query('SELECT * FROM ' + table)).includes('198.51.100.1'), table);
  assert.equal((await DB.query('SELECT address FROM reports'))[0].address, '', 'the report stays without the address');
  assert.ok(await store.openStudio(draft.id, draft.key));
  clock = 1000 * DAY + KEEP.draft + DAY;
  await store.gate('198.51.100.1');
  assert.equal(await store.openStudio(draft.id, draft.key), null);
  assert.equal(await store.getRun(active), null);
  assert.ok(await store.liveHunt(live.id));
});
test('a database from the first release keeps its hunts and games', async () => {
  const DB = memory();
  await DB.exec('CREATE TABLE hunts (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL, draft TEXT NOT NULL, rev INTEGER NOT NULL, live_version INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
  await DB.exec('CREATE TABLE versions (hunt_id TEXT NOT NULL, version INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (hunt_id, version))');
  await DB.exec('CREATE TABLE runs (token_hash TEXT PRIMARY KEY, hunt_id TEXT NOT NULL, version INTEGER NOT NULL, nickname TEXT NOT NULL, practice INTEGER NOT NULL, state TEXT NOT NULL, rev INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)');
  const doc = JSON.stringify(cleanHunt({ ...sampleHunt, title: 'Kept' }));
  await DB.exec("INSERT INTO hunts VALUES ('KEEPME', 'x', ?, 3, 3, 1, 1)", [doc]);
  await DB.exec("INSERT INTO versions VALUES ('KEEPME', 3, ?)", [doc]);
  assert.equal((await client(DB)('GET', 'hunts/KEEPME')).data.title, 'Kept');
  assert.equal((await client(DB)('POST', 'runs', { hunt: 'KEEPME' })).status, 201);
});

test('only the owner can approve a device, and a code works once', async () => {
  const DB = memory();
  const call = client(DB);
  const { data: device } = await call('POST', 'admin/device', {}, ADMIN);
  const claim = () => call('POST', 'admin/device/claim', { secret: device.secret }, ADMIN);
  assert.equal((await call('POST', 'owner/approve', { code: device.code })).status, 404, 'a visitor cannot approve');
  assert.equal((await claim()).data.status, 'waiting');
  await call('POST', 'owner/approve', { code: device.code.toLowerCase() }, owner);
  const other = (await client(DB)('POST', 'admin/device', {}, ADMIN)).data;
  for (const secret of [device.code, other.secret, '', null]) assert.equal((await call('POST', 'admin/device/claim', { secret }, ADMIN)).data.status, 'waiting', 'only the matching secret works');
  const results = await Promise.all([claim(), claim()]);
  assert.equal(results.filter((r) => r.data.status === 'approved').length, 1);
  assert.equal((await claim()).data.status, 'waiting', 'an approval is used up');
  assert.equal((await call('POST', 'owner/approve', { code: 'SHORT' }, owner)).status, 400);
});
test('device codes and sessions expire', async () => {
  const DB = memory();
  let clock = 5000 * DAY;
  const now = () => clock;
  const store = createStore(DB, { now });
  await store.init();
  const a = createAdminStore(DB, store, { now });
  const device = await a.newDevice();
  await a.approveDevice(device.code);
  clock += 11 * 60000;
  assert.equal((await a.claimDevice(device.secret)).status, 'waiting');
  await a.approveDevice(device.code);
  const { session } = await a.claimDevice(device.secret);
  assert.equal(await a.hasSession(session.token), true);
  clock += 13 * HOUR;
  assert.equal(await a.hasSession(session.token), false);
});
test('admin needs a session, and the cookie is locked down', async () => {
  const DB = memory();
  const call = client(DB);
  for (const path of ['overview', 'visitors', 'events', 'hunts', 'hunts/SOUTHBAY']) {
    assert.equal((await call('GET', 'admin/' + path, null, ADMIN)).status, 401, path);
    assert.equal((await call('GET', 'admin/' + path, null, { ...ADMIN, cookie: 'qwiddle_admin=' + 'a'.repeat(48) })).status, 401, path);
    assert.equal((await call('GET', 'admin/' + path, null, { ...ADMIN, ...owner })).status, 401, path);
  }
  for (const path of ['mode', 'rules', 'hunts/SOUTHBAY/hide', 'logout']) assert.equal((await call('POST', 'admin/' + path, { mode: 'locked' }, ADMIN)).status, 401, path);
  const as = await admin(DB);
  assert.match(as.setCookie, /HttpOnly/);
  assert.match(as.setCookie, /; Secure/);
  assert.match(as.setCookie, /SameSite=Strict/);
  assert.match(as.setCookie, /Path=\/api\/admin/);
  assert.equal((await as('GET', 'overview')).status, 200);
  const stored = JSON.stringify([await DB.query('SELECT * FROM meta'), await DB.query('SELECT * FROM admin_sessions')]);
  assert.ok(!stored.includes(as.password) && !stored.includes(as.cookie.split('=')[1]), 'only hashes are stored');
});
test('admin password: right one works, wrong ones are limited and logged, a new device replaces it', async () => {
  const DB = memory();
  const as = await admin(DB);
  assert.match(as.password, /^([A-Z2-9]{5}-){4}[A-Z2-9]{5}$/);
  assert.equal((await client(DB)('POST', 'admin/login', { password: as.password.toLowerCase() }, ADMIN)).status, 200);
  const guess = client(DB, '203.0.113.9');
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await guess('POST', 'admin/login', { password: 'WRONG' + i }, ADMIN)).status);
  assert.deepEqual(statuses.slice(0, 10), Array(10).fill(401));
  assert.deepEqual(statuses.slice(10), [429, 429]);
  const row = (await as('GET', 'visitors')).data.visitors.find((v) => v.address === '203.0.113.9');
  assert.equal(row.failedLogins, 10);
  const next = await admin(DB);
  assert.equal((await as('GET', 'overview')).status, 401, 'the old session ends');
  assert.equal((await client(DB)('POST', 'admin/login', { password: as.password }, ADMIN)).status, 401);
  await next('POST', 'logout', {});
  assert.equal((await next('GET', 'overview')).status, 401);
});
test('login fails when no password was ever set', async () => {
  const call = client(memory());
  for (const password of ['', 'null', undefined]) assert.equal((await call('POST', 'admin/login', { password }, ADMIN)).status, 401);
});
test('requests from other sites are refused', async () => {
  const DB = memory();
  const as = await admin(DB);
  const call = client(DB);
  const cross = { 'sec-fetch-site': 'cross-site' };
  assert.equal((await as('POST', 'mode', { mode: 'locked' }, cross)).status, 403);
  assert.equal((await as('POST', 'mode', { mode: 'locked' }, { 'sec-fetch-site': 'same-site' })).status, 403);
  assert.equal((await call('POST', 'admin/mode', { mode: 'locked' }, { cookie: as.cookie })).status, 404, 'the dashboard header is required');
  assert.equal((await call('POST', 'hunts', { from: 'blank' }, cross)).status, 403);
  assert.equal((await call('POST', 'hunts', { from: 'blank' }, { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await as('GET', 'overview')).data.mode, 'open');
});

test('locking and pausing work, keep everything, and never lock the admin out', async () => {
  const DB = memory();
  const call = client(DB);
  const as = await admin(DB);
  const { id } = await liveCopy(call);
  const { data: run } = await call('POST', 'runs', { hunt: id });
  await as('POST', 'mode', { mode: 'no-hunts' });
  assert.equal((await call('POST', 'hunts', { from: 'blank' })).status, 503);
  assert.equal((await call('GET', 'config')).data.newHunts, false);
  assert.equal((await call('POST', 'runs', { hunt: id })).status, 201);
  await as('POST', 'mode', { mode: 'locked' });
  for (const [m, p, b, h] of [['GET', 'config'], ['GET', 'hunts/' + id], ['POST', 'runs', { hunt: id }], ['GET', 'run', null, tokened(run.token)]]) assert.equal((await call(m, p, b, h)).status, 503, p);
  assert.equal((await client(DB)('POST', 'admin/login', { password: as.password }, ADMIN)).status, 200);
  assert.equal((await as('POST', 'mode', { mode: 'nonsense' })).status, 400);
  await as('POST', 'mode', { mode: 'open' });
  assert.equal((await call('GET', 'run', null, tokened(run.token))).data.view.step, run.view.step);
});
test('blocking an address stops it alone, and trusting one raises its limits', async () => {
  const DB = memory();
  const as = await admin(DB, client(DB, '203.0.113.77'));
  const bad = client(DB, '2001:db8:9:9::1');
  assert.equal((await as('POST', 'rules', { address: '2001:db8:9:9:abcd::5', action: 'block', hours: 24 })).data.address, '2001:db8:9:9::/64');
  assert.equal((await bad('GET', 'config')).status, 403);
  assert.equal((await client(DB)('GET', 'config')).status, 200);
  await as('POST', 'rules', { address: '2001:db8:9:9::/64', action: null });
  assert.equal((await bad('GET', 'config')).status, 200);
  await as('POST', 'rules', { address: '203.0.113.77', action: 'block', hours: 0 });
  assert.equal((await as('GET', 'overview')).status, 200, 'an admin cannot lock themself out');
  await as('POST', 'rules', { address: '198.18.7.7', action: 'trust', hours: 24 });
  const venue = client(DB, '198.18.7.7');
  for (let i = 0; i < 8; i++) assert.equal((await venue('POST', 'hunts', { from: 'blank' })).status, 201);
  for (const address of ['', 'everyone', '1.2.3', '999.1.1.1', '::1::2']) assert.equal((await as('POST', 'rules', { address, action: 'block' })).status, 400, address);
});
test('a reported hunt can be read, hidden, restored and deleted by the admin', async () => {
  const DB = memory();
  const call = client(DB);
  const as = await admin(DB);
  const { id, key } = await liveCopy(call);
  const { data: run } = await call('POST', 'runs', { hunt: id });
  assert.equal((await call('POST', 'hunts/' + id + '/report', { reason: 'nonsense', note: '' })).status, 400);
  assert.equal((await call('POST', 'hunts/' + id + '/report', { reason: 'private', note: 'my <b>house</b>' })).status, 201);
  const [first] = (await as('GET', 'hunts')).data.hunts;
  assert.deepEqual([first.id, first.reports], [id, 1]);
  assert.equal((await as('GET', 'hunts/' + id)).data.reports[0].note, 'my <b>house</b>');
  await as('POST', 'hunts/' + id + '/hide', {});
  assert.equal((await call('GET', 'hunts/' + id)).status, 404);
  assert.equal((await call('GET', 'run', null, tokened(run.token))).status, 410);
  assert.equal((await call('GET', 'studio/' + id, null, keyed(key))).data.hidden, true);
  assert.equal((await call('POST', 'studio/' + id + '/publish', {}, keyed(key))).status, 403);
  await as('POST', 'hunts/' + id + '/restore', {});
  assert.equal((await call('GET', 'run', null, tokened(run.token))).status, 200);
  await as('POST', 'hunts/' + id + '/delete', {});
  assert.equal((await call('GET', 'studio/' + id, null, keyed(key))).status, 404);
  assert.equal((await as('POST', 'hunts/SOUTHBAY/delete', {})).status, 400);
  const kinds = (await as('GET', 'events')).data.events.map((e) => e.kind);
  for (const kind of ['admin.hide', 'admin.restore', 'admin.delete', 'hunt.reported']) assert.ok(kinds.includes(kind), kind);
});
test('reports are limited and do not hide a hunt by themselves', async () => {
  const DB = memory();
  const { id } = await liveCopy(client(DB));
  const spammer = client(DB);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await spammer('POST', 'hunts/' + id + '/report', { reason: 'other', note: '' })).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  assert.equal(await count(DB, 'reports'), 1, 'repeats from one address count once');
  for (let i = 0; i < 30; i++) await client(DB)('POST', 'hunts/' + id + '/report', { reason: 'other', note: '' });
  assert.equal(await count(DB, 'reports'), 25);
  assert.equal((await client(DB)('GET', 'hunts/' + id)).status, 200);
});
test('usage shows who did what without storing where players are', async () => {
  const DB = memory();
  const as = await admin(DB);
  const call = client(DB, '203.0.113.200');
  const { data: run } = await call('POST', 'runs', { hunt: 'SOUTHBAY' }, { 'cf-ipcountry': 'US' });
  const { data } = await call('POST', 'run/answer', { step: run.view.step, answer: 'park' }, tokened(run.token));
  await call('POST', 'run/arrive', { step: data.view.step, fix: { lat: 12.3456789, lng: 98.7654321, accuracy: 5, ageMs: 0 } }, tokened(run.token));
  const row = (await as('GET', 'visitors')).data.visitors.find((v) => v.address === '203.0.113.200');
  assert.deepEqual([row.games, row.country], [1, 'US']);
  assert.equal((await as('GET', 'overview')).data.days.at(-1).games, 1);
  const tables = await DB.query("SELECT name FROM sqlite_master WHERE type = 'table'");
  for (const { name } of tables) assert.ok(!JSON.stringify(await DB.query('SELECT * FROM ' + name)).includes('12.3456789'), name);
});

test('addresses normalize to one visitor, and junk is rejected', () => {
  assert.equal(normalizeAddress(' 203.0.113.7 '), '203.0.113.7');
  assert.equal(normalizeAddress('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(normalizeAddress('2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
  assert.equal(normalizeAddress('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(normalizeAddress(normalizeAddress('2001:db8::1')), '2001:db8:0:0::/64');
  for (const bad of ['', null, '256.1.1.1', '1.2.3.4.5', ':::', '1:2:3', '1:2:3:4:5:6:7:8:9', "1.2.3.4'; DROP", 'g::1', '1::2::3']) assert.equal(normalizeAddress(bad), null, String(bad));
});
test('text cannot carry control characters or direction overrides', () => {
  assert.equal(cleanHunt({ title: 'a\u202eb\u0000c\u2066d' }).title, 'abcd');
  assert.equal(cleanHunt({ intro: 'line one\nline two' }).intro, 'line one\nline two');
});
test('the script policy names the exact map library the page loads', async () => {
  const policy = (await worker.fetch(new Request('https://hunt.example/'), { DB: null })).headers.get('content-security-policy');
  const source = await readFile(new URL('../public/map.js', import.meta.url), 'utf8');
  const library = source.match(/const LIB = '([^']+)'/)[1];
  assert.ok(policy.includes("script-src 'self' " + library + '.js;'));
  assert.ok(policy.includes(library + '.css'));
  assert.ok(!/unsafe-|script-src[^;]*(\*|https: )/.test(policy));
  assert.ok(/frame-ancestors 'none'/.test(policy));
});
test('the Node server drops headers that visitors must not control', async () => {
  const DB = memory();
  const start = async (env) => {
    const server = createHuntServer(worker, { DB, ...env });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server;
  };
  // Raw requests, because fetch would refuse to send some of these headers.
  const send = (server, path, headers, body) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method: 'POST', path: '/hunt/api/' + path, headers: { 'content-type': 'application/json', ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
  const plain = await start({});
  const proxied = await start({ PROXY_ADDRESS_HEADER: 'X-Real-IP' });
  try {
    const { data: device } = await client(DB)('POST', 'admin/device', {}, ADMIN);
    assert.equal(await send(plain, 'owner/approve', { 'X-Docklets-Caller': 'connector' }, { code: device.code }), 404);
    const forged = [];
    for (let i = 0; i < 6; i++) forged.push(await send(plain, 'hunts', { 'CF-Connecting-IP': '198.18.1.' + i, 'X-Real-IP': '198.18.1.' + i }, { from: 'blank' }));
    assert.equal(forged.at(-1), 429, 'a made-up address does not earn a new allowance');
    for (let i = 0; i < 6; i++) assert.equal(await send(proxied, 'hunts', { 'X-Real-IP': '198.18.2.' + i }, { from: 'blank' }), 201);
  } finally { for (const s of [plain, proxied]) { s.close(); s.closeAllConnections(); } }
});

test('saves cannot grow hunts when space is short, but can shrink them', async () => {
  const DB = memory();
  const { data: { id, key } } = await client(DB)('POST', 'hunts', { from: 'sample' });
  const full = client(DB, '198.18.0.2', { MAX_STORAGE_MB: '0.001' });
  const { draft, rev } = (await full('GET', 'studio/' + id, null, keyed(key))).data;
  assert.equal((await full('PUT', 'studio/' + id, { rev, draft: { ...draft, intro: 'x'.repeat(500) } }, keyed(key))).status, 503);
  assert.equal((await full('PUT', 'studio/' + id, { rev, draft: { ...draft, intro: '' } }, keyed(key))).status, 200);
});
test('hunts run out of space before games do', async () => {
  const DB = memory();
  await client(DB)('GET', 'config');
  const used = await createStore(DB).usedBytes();
  const nearly = client(DB, '198.18.0.3', { MAX_STORAGE_MB: String((used * 1.2) / 1048576) });
  assert.equal((await nearly('POST', 'hunts', { from: 'blank' })).status, 503);
  assert.equal((await nearly('POST', 'runs', { hunt: 'SOUTHBAY' })).status, 201);
});
test('a flood of new addresses leaves a bounded history and a working login', async () => {
  const DB = memory();
  const as = await admin(DB);
  for (let i = 0; i < 3300; i++) await client(DB, '2001:db8:' + i.toString(16) + ':1::1')('POST', 'admin/login', { password: 'nope' }, ADMIN);
  assert.equal(await count(DB, 'visitors'), 3001);
  assert.equal(await count(DB, 'limits'), 0, 'failed logins leave no limit rows');
  assert.equal((await as('GET', 'overview')).data.days.at(-1).failedLogins, 3300);
  assert.ok((await as('GET', 'visitors')).data.visitors.some((v) => v.address === 'other'));
  assert.equal((await client(DB)('POST', 'admin/login', { password: as.password }, ADMIN)).status, 200);
  assert.ok((await as('GET', 'events')).data.events.some((e) => e.kind === 'login.ok'));
});
test('the activity log is bounded and keeps admin actions', async () => {
  const DB = memory();
  const store = createStore(DB);
  await store.init();
  const visitor = { address: '198.51.100.9', country: '' };
  await store.record(visitor, null, 'admin.hide', 'ABC234');
  for (let i = 0; i < 5200; i++) await store.record(visitor, null, 'game.started');
  assert.ok(await count(DB, 'events') <= 5002);
  assert.equal((await DB.query("SELECT COUNT(*) AS n FROM events WHERE kind = 'admin.hide'"))[0].n, 1);
});
test('strangers cannot crowd out the owner when a device needs approval', async () => {
  const DB = memory();
  for (let i = 0; i < 100; i++) await client(DB)('POST', 'admin/device', {}, ADMIN);
  assert.equal(await count(DB, 'admin_devices'), 0, 'unapproved devices store nothing');
  assert.ok((await admin(DB)).password);
});
test('a full hunt makes room by dropping games that were never played', async () => {
  const DB = memory();
  let clock = 2000 * DAY;
  const store = createStore(DB, { now: () => clock, site: { gamesPerHunt: 3 } });
  await store.init();
  const start = { index: 0, phase: 'clue', question: 0 };
  const played = await store.createRun('SOUTHBAY', 1, 'Played', false, { ...start, phase: 'travel' });
  for (let i = 0; i < 2; i++) await store.createRun('SOUTHBAY', 1, 'Spam', false, start);
  assert.equal(await store.canStartGame('SOUTHBAY'), false, 'recent games are left alone');
  clock += HOUR;
  assert.equal(await store.canStartGame('SOUTHBAY'), true);
  assert.ok(await store.getRun(played));
  assert.equal(await count(DB, 'runs'), 1);
});
test('one failing clean-up step does not keep addresses past their time', async () => {
  const DB = memory();
  let clock = 3000 * DAY;
  const store = createStore(DB, { now: () => clock });
  await store.init();
  await store.record({ address: '198.51.100.77', country: '' }, 'games', 'game.started');
  await DB.exec('DROP TABLE hidden');
  clock += 9 * DAY;
  const quiet = console.error;
  console.error = () => {};
  try { await store.clean(); } finally { console.error = quiet; }
  assert.equal(await count(DB, 'visitors') + await count(DB, 'events'), 0);
});
test('checking a hostile draft stays fast', () => {
  const hunt = cleanHunt({ title: 'x', checkpoints: Array.from({ length: 10 }, () => ({ clues: Array(6).fill('['.repeat(500)) })) });
  const started = performance.now();
  reviewHunt(hunt);
  assert.ok(performance.now() - started < 50);
});
test('the admin cookie is marked secure everywhere except localhost', async () => {
  const DB = memory();
  const server = createHuntServer(worker, { DB });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { password } = await admin(DB);
  const login = (host) => new Promise((resolve, reject) => {
    const req = http.request({ port: server.address().port, method: 'POST', path: '/hunt/api/admin/login', headers: { host, 'content-type': 'application/json', ...ADMIN } }, (res) => { res.resume(); resolve(res.headers['set-cookie']?.[0] || ''); });
    req.on('error', reject);
    req.end(JSON.stringify({ password }));
  });
  try {
    assert.match(await login('hunts.example.com'), /; Secure/);
    assert.match(await login('192.168.1.20:4173'), /; Secure/);
    assert.doesNotMatch(await login('localhost:4173'), /; Secure/);
  } finally { server.close(); server.closeAllConnections(); }
});
