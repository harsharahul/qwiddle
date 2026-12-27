import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { versionOf } from '../scripts/build.mjs';
import { worker } from './helpers.mjs';

const get = (path) => worker.fetch(new Request('https://hunt.example' + path), {});
const page = await (await get('/')).text();
const [, folder] = page.match(/src="([^"/]+)\/app\.js"/) || [];

test('the page is always fetched fresh and names its files by version', async () => {
  for (const path of ['/', '/index.html']) assert.equal((await get(path)).headers.get('cache-control'), 'no-cache');
  assert.match(folder || '', /^[0-9a-f]{12}$/);
  const local = [...page.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('https:'));
  assert.deepEqual(local, ['app.css', 'pages.css', 'app.js'].map((f) => folder + '/' + f));
});

test('every client file is served under the version and can be kept', async () => {
  for (const name of (await readdir(new URL('../public/', import.meta.url))).filter((n) => n !== 'index.html')) {
    const reply = await get('/' + folder + '/' + name);
    assert.equal(reply.status, 200, name);
    assert.equal(reply.headers.get('cache-control'), 'public, max-age=31536000, immutable', name);
    assert.equal(reply.headers.get('x-content-type-options'), 'nosniff', name);
    // Imports stay relative, so each file loads others from its own version.
    for (const [, target] of (await reply.text()).matchAll(/(?:from |import\()'(\.\/[^']+)'/g)) {
      assert.equal((await get(new URL(target, 'https://hunt.example/' + folder + '/').pathname)).status, 200, name + ' loads ' + target);
    }
  }
});

test('other versions are refused and not kept', async () => {
  for (const path of ['/app.js', '/000000000000/app.js', '/' + folder + '/', '/' + folder + '/worker.js']) {
    const reply = await get(path);
    assert.equal(reply.status, 404, path);
    assert.equal(reply.headers.get('cache-control'), 'no-store', path);
  }
});

test('any change to a client file makes a new version', () => {
  const before = versionOf([['a.js', 'one'], ['b.js', 'two']]);
  assert.match(before, /^[0-9a-f]{12}$/);
  assert.equal(versionOf([['b.js', 'two'], ['a.js', 'one']]), before);
  assert.notEqual(versionOf([['a.js', 'one'], ['b.js', 'two!']]), before);
  assert.notEqual(versionOf([['a.js', 'two'], ['b.js', 'one']]), before);
});
