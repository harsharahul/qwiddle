import { DAY, HOUR, SITE, createStore } from './lib/store.js';
import { createAdminStore } from './lib/admin-store.js';
import { adminApi, ownerApi } from './lib/admin-api.js';
import { HttpError, assertOwnPage, json, readBody } from './lib/http.js';
import { createMeter, readVisitor } from './lib/visitor.js';
import { InputError, cleanHunt, plainText, reviewHunt } from './lib/schema.js';
import { arrive, newGame, playerView, startArea, submitAnswer } from './lib/game.js';
import { clueTemplates } from './lib/templates.js';
import { SAMPLE_ID, sampleHunt } from './lib/sample.js';
import indexHtml from './assets/index.html.js';
import appCss from './assets/app.css.js';
import appJs from './assets/app.js.js';
import uiJs from './assets/ui.js.js';
import playJs from './assets/play.js.js';
import studioJs from './assets/studio.js.js';
import mapJs from './assets/map.js.js';
import styleJs from './assets/style.js.js';
import importJs from './assets/import.js.js';
import locateJs from './assets/locate.js.js';
import aboutJs from './assets/about.js.js';
import adminJs from './assets/admin.js.js';
import pagesCss from './assets/pages.css.js';
import version from './assets/version.js';

const HTML = 'text/html; charset=utf-8';
const CSS = 'text/css; charset=utf-8';
const JS = 'text/javascript; charset=utf-8';
const pages = { '/': [indexHtml, HTML], '/index.html': [indexHtml, HTML] };
// Client files sit in a folder named after their contents. Browsers can keep
// them for good, and a new release is picked up on the next page load.
const assets = {
  'app.css': [appCss, CSS], 'pages.css': [pagesCss, CSS],
  'app.js': [appJs, JS], 'ui.js': [uiJs, JS], 'play.js': [playJs, JS], 'studio.js': [studioJs, JS],
  'map.js': [mapJs, JS], 'style.js': [styleJs, JS], 'import.js': [importJs, JS], 'locate.js': [locateJs, JS],
  'about.js': [aboutJs, JS], 'admin.js': [adminJs, JS],
};
const files = {
  ...Object.fromEntries(Object.entries(pages).map(([path, file]) => [path, [...file, 'no-cache']])),
  ...Object.fromEntries(Object.entries(assets).map(([name, file]) => ['/' + version + '/' + name, [...file, 'public, max-age=31536000, immutable']])),
};
// Must match the address in public/map.js. Naming the exact files keeps the
// rest of the package host out of the policy.
const MAP_LIBRARY = 'https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl';
const securityHeaders = (env) => {
  // A custom style can name its own tile hosts, so only that case opens up https.
  const maps = mapConfig(env);
  const hosts = maps.styleUrl ? 'https:' : [...new Set([maps.tilesUrl, maps.glyphsUrl].map((u) => u.split('/').slice(0, 3).join('/')))].join(' ');
  return {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'geolocation=(self), camera=(), microphone=()',
    'cross-origin-opener-policy': 'same-origin',
    'content-security-policy': [
      "default-src 'none'", "script-src 'self' " + MAP_LIBRARY + '.js', "style-src 'self' https://fonts.googleapis.com " + MAP_LIBRARY + '.css',
      'font-src https://fonts.gstatic.com', "img-src 'self' data: blob: " + hosts, "connect-src 'self' " + hosts,
      'worker-src blob:', "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '),
  };
};

const mapConfig = (env) => ({
  styleUrl: env.MAP_STYLE_URL || '',
  tilesUrl: env.MAP_TILES_URL || 'https://tiles.openfreemap.org/planet',
  glyphsUrl: env.MAP_GLYPHS_URL || 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  attribution: env.MAP_ATTRIBUTION || '',
});

// Per-visitor limits. People often share one address on mobile networks and
// venue wifi, so these leave room for a group. Trusted addresses get more.
const TRUST_FACTOR = 20;
const REPORT_REASONS = ['unsafe', 'private', 'offensive', 'other'];
const REQUESTS_A_MINUTE = 300;
const WRONG_CODES = 40;
const countRequest = createMeter(60000);
const countWrongCode = createMeter(600000);

const runView = (run, state) => ({ huntId: run.huntId, nickname: run.nickname, practice: run.practice, ...playerView(run.hunt, state, Date.now()) });
const FULL = 'This site cannot take more hunts right now. Try again later.';
const NO_HUNT = 'No live hunt uses that code. Check it with the organizer.';

async function api(request, env, path) {
  const method = request.method;
  const [, , area, rawId, action] = path.split('/');
  if (area === 'health' && method === 'GET') return json({ ok: true });

  const visitor = readVisitor(request);
  const storageBytes = (Number(env.MAX_STORAGE_MB) || SITE.storageBytes / 1048576) * 1048576;
  const store = createStore(env.DB, { site: { storageBytes } });
  const seen = countRequest(visitor.address);
  if (seen > REQUESTS_A_MINUTE) {
    if (seen === REQUESTS_A_MINUTE + 1) await store.record(visitor, 'refused', 'refused', 'requests');
    throw new HttpError(429, 'Too many requests from your network. Wait a minute and try again.', { retryAfter: 60 });
  }
  const gate = await store.gate(visitor.address);
  const limit = async (bucket, max, period) => {
    const use = await store.take(bucket, visitor.address, gate.trusted ? max * TRUST_FACTOR : max, period);
    if (use.ok) return;
    if (use.first) await store.record(visitor, 'refused', 'refused', bucket);
    throw new HttpError(429, 'Your network has reached the limit for this. Try again later.', { retryAfter: Math.ceil((period - (Date.now() % period)) / 1000) });
  };
  const id = (rawId || '').toUpperCase();

  // Admin access keeps working while the site is locked or an address is blocked.
  if (area === 'owner') return ownerApi(request, createAdminStore(env.DB, store), rawId);
  if (area === 'admin') return adminApi(request, { store, admin: createAdminStore(env.DB, store, { storageBytes }), visitor }, path.split('/').slice(3));
  if (gate.blocked) throw new HttpError(403, 'This site is not available from your network.');
  if (gate.mode === 'locked') throw new HttpError(503, 'This site is closed for now. Saved games and hunts are kept. Try again later.');

  if (area === 'config' && method === 'GET') return json({ sampleId: SAMPLE_ID, templates: clueTemplates, map: mapConfig(env), newHunts: gate.mode === 'open' });

  if (area === 'hunts' && !rawId && method === 'POST') {
    const body = await readBody(request);
    if (gate.mode !== 'open') throw new HttpError(503, 'New hunts are paused for now. Existing hunts still work.');
    // Space is checked first: when it is short, nothing at all is written.
    if (!await store.hasRoom('hunts')) throw new HttpError(503, FULL);
    await limit('hunts-hour', 5, HOUR);
    await limit('hunts-day', 10, DAY);
    const start = body.from === 'sample' ? { ...sampleHunt, title: 'My South Bay hunt' } : { title: 'Untitled hunt', checkpoints: [] };
    const made = await store.createHunt(cleanHunt(start));
    if (!made) throw new HttpError(503, FULL);
    await store.record(visitor, 'hunts', 'hunt.created', made.id);
    return json(made, 201);
  }
  const checkGuessing = () => {
    if (countWrongCode.peek(visitor.address) >= WRONG_CODES) throw new HttpError(429, 'Too many wrong codes. Wait ten minutes and try again.', { retryAfter: 600 });
  };
  if (area === 'hunts' && rawId) {
    checkGuessing();
    const live = await store.liveHunt(id);
    if (!live) {
      countWrongCode(visitor.address);
      throw new HttpError(404, NO_HUNT);
    }
    if (!action && method === 'GET') return json({ id, title: live.doc.title, intro: live.doc.intro, total: live.doc.checkpoints.length, area: startArea(live.doc), sample: id === SAMPLE_ID });
    if (action === 'report' && method === 'POST') {
      const body = await readBody(request);
      if (!REPORT_REASONS.includes(body.reason)) throw new HttpError(400, 'Choose a reason.');
      if (typeof body.note !== 'string' || body.note.length > 300) throw new HttpError(400, 'Notes can be up to 300 characters.');
      if (!await store.hasRoom('activity')) throw new HttpError(503, 'Reports cannot be saved right now. Try again later.');
      await limit('reports', 5, DAY);
      await store.report(id, body.reason, plainText(body.note), visitor.address);
      await store.record(visitor, 'reports', 'hunt.reported', id);
      return json({ reported: true }, 201);
    }
  }

  if (area === 'studio' && rawId) {
    const hunt = await store.openStudio(id, request.headers.get('x-hunt-key'));
    if (!hunt) throw new HttpError(404, 'This hunt needs its organizer link. Open the full link you saved.');
    const reply = (h) => json({ ...h, review: reviewHunt(h.draft) });
    if (!action && method === 'GET') return reply(hunt);
    if (!action && method === 'PUT') {
      const body = await readBody(request);
      const draft = cleanHunt(body.draft);
      const rev = await store.saveDraft(id, body.rev, draft);
      if (rev === 'full') throw new HttpError(503, 'This site is short of space, so hunts cannot get longer right now. Try again later.');
      if (!rev) throw new HttpError(409, 'This hunt was changed in another tab. Reload to get the latest version.');
      return reply({ ...hunt, rev, draft });
    }
    if (!action && method === 'DELETE') { assertOwnPage(request); await store.deleteHunt(id); return json({ deleted: true }); }
    if (action === 'publish' && method === 'POST') {
      await readBody(request);
      if (hunt.hidden) throw new HttpError(403, 'The site owner has hidden this hunt, so it cannot go live.');
      const review = reviewHunt(hunt.draft);
      if (review.problems.length) throw new HttpError(422, 'A few things need finishing before this can go live.', { review });
      await limit('publish', 40, DAY);
      const result = await store.publish(id, hunt.rev, hunt.draft);
      if (result === 'full') throw new HttpError(503, FULL);
      if (result === 'stale') throw new HttpError(409, 'This hunt was changed in another tab. Reload to get the latest version.');
      await store.record(visitor, null, 'hunt.live', id);
      return reply({ ...hunt, liveVersion: hunt.rev });
    }
    if (action === 'players' && method === 'GET') return json({ players: await store.players(id), total: hunt.draft.checkpoints.length });
  }

  if (area === 'runs' && method === 'POST') {
    const body = await readBody(request);
    const huntId = String(body.hunt || '').toUpperCase().slice(0, 12);
    const nickname = plainText(String(body.nickname || '')).slice(0, 30) || 'Player';
    const practice = body.practice === true;
    let live;
    let rehearsal = false;
    if (practice && huntId !== SAMPLE_ID) {
      const own = await store.openStudio(huntId, request.headers.get('x-hunt-key'));
      if (!own) throw new HttpError(403, 'Only the organizer can rehearse this hunt.');
      const review = reviewHunt(own.draft);
      if (review.problems.length) throw new HttpError(422, 'Finish the checklist before rehearsing.', { review });
      live = { version: own.rev, doc: own.draft };
      rehearsal = true;
    } else {
      checkGuessing();
      live = await store.liveHunt(huntId);
    }
    if (!live) { countWrongCode(visitor.address); throw new HttpError(404, NO_HUNT); }
    // Every limit is checked before anything is stored.
    const busy = 'This site is busy right now. Try again later.';
    if (!await store.hasRoom(rehearsal ? 'hunts' : 'games')) throw new HttpError(503, busy);
    await limit('games-hour', 60, HOUR);
    await limit('games-day', 300, DAY);
    if (!await store.canStartGame(huntId, gate.trusted)) throw new HttpError(503, busy);
    if (rehearsal) await store.snapshot(huntId, live.version, live.doc);
    const state = newGame(live.doc, Date.now());
    const token = await store.createRun(huntId, live.version, nickname, practice, state);
    if (!token) throw new HttpError(503, 'This hunt just changed. Try again.');
    if (!practice) await store.record(visitor, 'games', 'game.started', huntId);
    return json({ token, view: runView({ huntId, nickname, practice, hunt: live.doc }, state) }, 201);
  }

  if (area === 'run') {
    const run = await store.getRun(request.headers.get('x-run-token'));
    if (!run) throw new HttpError(404, 'This saved game no longer exists. Start the hunt again.');
    if (run.hidden) throw new HttpError(410, 'This hunt is not available right now.');
    if (!rawId && method === 'GET') return json({ view: runView(run, run.state) });
    if ((rawId === 'answer' || rawId === 'arrive') && method === 'POST') {
      const body = await readBody(request);
      if (rawId === 'answer' && (typeof body.answer !== 'string' || body.answer.length > 200)) throw new HttpError(400, 'Answers can be up to 200 characters.');
      const { state, result } = rawId === 'answer'
        ? submitAnswer(run.hunt, run.state, body.step, body.answer, Date.now())
        : arrive(run.hunt, run.state, body.step, body.fix, run.practice);
      if (state !== run.state && !await store.saveRun(run, state)) {
        const fresh = await store.getRun(request.headers.get('x-run-token'));
        if (!fresh) throw new HttpError(404, 'This saved game no longer exists. Start the hunt again.');
        return json({ result: { outcome: 'moved-on' }, view: runView(fresh, fresh.state) });
      }
      if (result.outcome === 'finished' && !run.practice) await store.countUsage('finished');
      return json({ result, view: runView(run, state) });
    }
  }
  throw new HttpError(404, 'Not found.');
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    try {
      if (path.startsWith('/api/')) return await api(request, env, path);
      const file = files[path];
      if (!file || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', { status: 404, headers: { ...securityHeaders(env), 'cache-control': 'no-store' } });
      return new Response(file[0], { headers: { ...securityHeaders(env), 'content-type': file[1], 'cache-control': file[2] } });
    } catch (error) {
      if (error instanceof HttpError) {
        const { retryAfter, ...extra } = error.extra || {};
        return json({ error: error.message, ...extra }, error.status, retryAfter ? { 'retry-after': String(retryAfter) } : {});
      }
      if (error instanceof InputError) return json({ error: error.message }, 400);
      console.error(error);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  },
};
