import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../scripts/build.mjs';
import { openDatabase } from '../scripts/local-db.mjs';
import { createHuntServer } from '../scripts/server.mjs';
import { LIMITS } from '../lib/store.js';

await build();
const { default: worker } = await import('../dist/worker.js');
const client = (DB) => async (method, path, body, headers = {}) => {
  const reply = await worker.fetch(new Request('http://local/api/' + path, {
    method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), { DB });
  return { status: reply.status, data: await reply.json() };
};
const fresh = () => client(openDatabase(':memory:'));
const keyed = (key) => ({ 'x-hunt-key': key });
const tokened = (token) => ({ 'x-run-token': token });

async function liveCopy(call) {
  const { data: { id, key } } = await call('POST', 'hunts', { from: 'sample' });
  const live = await call('POST', 'studio/' + id + '/publish', {}, keyed(key));
  assert.equal(live.status, 200);
  return { id, key, hunt: live.data };
}

test('a player finishes a published hunt and the organizer sees it', async () => {
  const call = fresh();
  const { id, key, hunt } = await liveCopy(call);
  const { data: { token, view: start } } = await call('POST', 'runs', { hunt: id.toLowerCase(), nickname: 'Ana' });
  let view = start;
  for (const c of hunt.draft.checkpoints) {
    view = (await call('POST', 'run/answer', { step: view.step, answer: c.puzzle.answers[0] }, tokened(token))).data.view;
    assert.equal(view.phase, 'travel');
    const far = await call('POST', 'run/arrive', { step: view.step, fix: { lat: 0, lng: 0, accuracy: 5, ageMs: 0 } }, tokened(token));
    assert.equal(far.data.result.outcome, 'far');
    assert.equal(far.data.view.question, undefined);
    const cheat = await call('POST', 'run/arrive', { step: view.step, fix: { pretend: true } }, tokened(token));
    assert.equal(cheat.data.result.outcome, 'invalid');
    view = (await call('POST', 'run/arrive', { step: view.step, fix: { lat: c.lat, lng: c.lng, accuracy: 5, ageMs: 0 } }, tokened(token))).data.view;
    view = (await call('POST', 'run/answer', { step: view.step, answer: c.questions[0].answers[0] }, tokened(token))).data.view;
  }
  assert.equal(view.phase, 'done');
  const { data } = await call('GET', 'studio/' + id + '/players', undefined, keyed(key));
  assert.deepEqual([data.players[0].nickname, data.players[0].done], ['Ana', true]);
});

test('hunts and progress survive a restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hunt-'));
  try {
    const path = join(dir, 'a.db');
    const db = openDatabase(path);
    const { id, key } = await liveCopy(client(db));
    const { data: run } = await client(db)('POST', 'runs', { hunt: id });
    await client(db)('POST', 'run/answer', { step: run.view.step, answer: 'park' }, tokened(run.token));
    db.close();
    const again = openDatabase(path);
    assert.equal((await client(again)('GET', 'run', undefined, tokened(run.token))).data.view.phase, 'travel');
    assert.equal((await client(again)('GET', 'studio/' + id, undefined, keyed(key))).data.draft.checkpoints.length, 3);
    again.close();
  } finally { await rm(dir, { recursive: true }); }
});

test('studio needs the right key and the sample is read-only', async () => {
  const call = fresh();
  const { id, key } = await liveCopy(call);
  for (const k of ['', 'wrong', 'none']) {
    assert.equal((await call('GET', 'studio/' + id, undefined, keyed(k))).status, 404);
    assert.equal((await call('GET', 'studio/SOUTHBAY', undefined, keyed(k))).status, 404);
    assert.equal((await call('DELETE', 'studio/' + id, undefined, keyed(k))).status, 404);
    assert.equal((await call('POST', 'runs', { hunt: id, practice: true }, keyed(k))).status, 403);
  }
  assert.equal((await call('POST', 'runs', { hunt: id, practice: true }, keyed(key))).status, 201);
  assert.equal((await call('POST', 'runs', { hunt: 'SOUTHBAY', practice: true })).status, 201);
});

test('public responses hold no answers or stop names', async () => {
  const call = fresh();
  const { id } = await liveCopy(call);
  const text = JSON.stringify([(await call('GET', 'hunts/' + id)).data, (await call('POST', 'runs', { hunt: id })).data]);
  for (const secret of ['answers', 'Circle of Palms', 'Museum of Art', 'key_hash', '37.33216']) assert.ok(!text.includes(secret), secret);
});

test('unfinished hunts cannot go live, and stale saves are refused', async () => {
  const call = fresh();
  const { data: { id, key } } = await call('POST', 'hunts', { from: 'blank' });
  const refused = await call('POST', 'studio/' + id + '/publish', {}, keyed(key));
  assert.equal(refused.status, 422);
  assert.ok(refused.data.review.problems.length);
  assert.equal((await call('GET', 'hunts/' + id)).status, 404);
  assert.equal((await call('PUT', 'studio/' + id, { rev: 1, draft: { title: 'A' } }, keyed(key))).data.rev, 2);
  assert.equal((await call('PUT', 'studio/' + id, { rev: 1, draft: { title: 'B' } }, keyed(key))).status, 409);
});

test('edits after launch do not disturb games in progress', async () => {
  const call = fresh();
  const { id, key, hunt } = await liveCopy(call);
  const { data: run } = await call('POST', 'runs', { hunt: id });
  const draft = structuredClone(hunt.draft);
  draft.title = 'Changed';
  draft.checkpoints.splice(0, 2);
  await call('PUT', 'studio/' + id, { rev: hunt.rev, draft }, keyed(key));
  assert.equal((await call('GET', 'hunts/' + id)).data.title, 'My South Bay hunt', 'draft stays private');
  assert.equal((await call('POST', 'studio/' + id + '/publish', {}, keyed(key))).status, 200);
  assert.equal((await call('GET', 'run', undefined, tokened(run.token))).data.view.total, 3);
  assert.equal((await call('POST', 'runs', { hunt: id })).data.view.total, 1);
});

test('a double-tapped answer counts once', async () => {
  const call = fresh();
  const { data: run } = await call('POST', 'runs', { hunt: 'SOUTHBAY' });
  const replies = await Promise.all([1, 2].map(() => call('POST', 'run/answer', { step: run.view.step, answer: 'park' }, tokened(run.token))));
  assert.ok(replies.every((r) => r.status === 200 && r.data.view.phase === 'travel'));
});

test('bad input gets a clear refusal, and creation is capped', async () => {
  const call = fresh();
  assert.equal((await call('POST', 'hunts', 'not json')).status, 400);
  assert.equal((await call('POST', 'hunts', '{"a":"' + 'x'.repeat(50000) + '"}')).status, 413);
  assert.equal((await call('GET', 'run', undefined, tokened('nope'))).status, 404);
  assert.equal((await call('GET', 'nothing')).status, 404);
  const { data: run } = await call('POST', 'runs', { hunt: 'SOUTHBAY' });
  assert.equal((await call('POST', 'run/answer', { step: run.view.step, answer: 7 }, tokened(run.token))).status, 400);
  assert.equal((await call('POST', 'run/arrive', { step: run.view.step }, tokened(run.token))).data.result.outcome, 'moved-on');
  // The seeded sample hunt counts towards the hourly total too.
  let last;
  for (let i = 0; i < LIMITS.huntsPerHour; i++) last = await call('POST', 'hunts', { from: 'blank' });
  assert.equal(last.status, 429);
});

test('deleting a hunt removes its games', async () => {
  const call = fresh();
  const { id, key } = await liveCopy(call);
  const { data: run } = await call('POST', 'runs', { hunt: id });
  assert.equal((await call('DELETE', 'studio/' + id, undefined, keyed(key))).status, 200);
  assert.equal((await call('GET', 'run', undefined, tokened(run.token))).status, 404);
  assert.equal((await call('GET', 'hunts/' + id)).status, 404);
});

test('pages are served with a content security policy', async () => {
  const reply = await worker.fetch(new Request('http://local/'), { DB: null });
  assert.equal(reply.status, 200);
  assert.match(reply.headers.get('content-security-policy'), /object-src 'none'/);
  assert.match(reply.headers.get('permissions-policy'), /geolocation=\(self\)/);
});

test('the Node server mounts the worker, redirects the root and caps request size', async () => {
  const server = createHuntServer(worker, { DB: openDatabase(':memory:') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.equal((await fetch(base + '/', { redirect: 'manual' })).headers.get('location'), '/hunt/');
    assert.deepEqual(await (await fetch(base + '/hunt/api/health')).json(), { ok: true });
    assert.equal((await fetch(base + '/hunt/api/hunts/southbay')).status, 200);
    const oversized = await fetch(base + '/hunt/api/hunts', { method: 'POST', body: 'x'.repeat(300 * 1024) }).then((r) => r.status, () => 413);
    assert.equal(oversized, 413);
  } finally { server.close(); server.closeAllConnections(); }
});
