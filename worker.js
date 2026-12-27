import { createStore } from './lib/store.js';
import { cleanHunt, reviewHunt, InputError } from './lib/schema.js';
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

const JS = 'text/javascript; charset=utf-8';
const files = {
  '/': [indexHtml, 'text/html; charset=utf-8'],
  '/index.html': [indexHtml, 'text/html; charset=utf-8'],
  '/app.css': [appCss, 'text/css; charset=utf-8'],
  '/app.js': [appJs, JS], '/ui.js': [uiJs, JS], '/play.js': [playJs, JS], '/studio.js': [studioJs, JS],
  '/map.js': [mapJs, JS], '/style.js': [styleJs, JS], '/import.js': [importJs, JS], '/locate.js': [locateJs, JS],
};
const MAX_BODY = 48000;
const securityHeaders = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'geolocation=(self), camera=(), microphone=()',
  'content-security-policy': [
    "default-src 'self'", "script-src 'self' https://unpkg.com", "style-src 'self' https://unpkg.com https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com", "img-src 'self' data: blob: https:", "connect-src 'self' https:",
    "worker-src blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'self'",
  ].join('; '),
};

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'That is too much data for one hunt. Shorten some text or remove checkpoints.');
  let body;
  try { body = JSON.parse(text); } catch { throw new HttpError(400, 'The request was not valid JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The request was not valid.');
  return body;
}

const ready = new WeakMap();
async function getStore(env) {
  let entry = ready.get(env.DB);
  if (!entry) {
    const store = createStore(env.DB);
    entry = store.init().then(() => store);
    ready.set(env.DB, entry);
    entry.catch(() => ready.delete(env.DB));
  }
  return entry;
}

const runView = (run, state) => ({ huntId: run.huntId, nickname: run.nickname, practice: run.practice, ...playerView(run.hunt, state, Date.now()) });

async function api(request, env, path) {
  const method = request.method;
  const [, , area, rawId, action] = path.split('/');
  if (area === 'health' && method === 'GET') return json({ ok: true });
  if (area === 'config' && method === 'GET') {
    return json({
      sampleId: SAMPLE_ID,
      templates: clueTemplates,
      map: {
        styleUrl: env.MAP_STYLE_URL || '',
        tilesUrl: env.MAP_TILES_URL || 'https://tiles.openfreemap.org/planet',
        glyphsUrl: env.MAP_GLYPHS_URL || 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
        attribution: env.MAP_ATTRIBUTION || '',
      },
    });
  }
  const store = await getStore(env);
  const id = (rawId || '').toUpperCase();

  if (area === 'hunts' && !rawId && method === 'POST') {
    const body = await readBody(request);
    const start = body.from === 'sample' ? { ...sampleHunt, title: 'My South Bay hunt' } : { title: 'Untitled hunt', checkpoints: [] };
    const made = await store.createHunt(cleanHunt(start));
    if (!made) throw new HttpError(429, 'Too many hunts have been created recently. Try again in an hour.');
    return json(made, 201);
  }
  if (area === 'hunts' && rawId && !action && method === 'GET') {
    const live = await store.liveHunt(id);
    if (!live) throw new HttpError(404, 'No live hunt uses that code. Check it with the organizer.');
    return json({ id, title: live.doc.title, intro: live.doc.intro, total: live.doc.checkpoints.length, area: startArea(live.doc), sample: id === SAMPLE_ID });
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
      if (!rev) throw new HttpError(409, 'This hunt was changed in another tab. Reload to get the latest version.');
      return reply({ ...hunt, rev, draft });
    }
    if (!action && method === 'DELETE') { await store.deleteHunt(id); return json({ deleted: true }); }
    if (action === 'publish' && method === 'POST') {
      const review = reviewHunt(hunt.draft);
      if (review.problems.length) throw new HttpError(422, 'A few things need finishing before this can go live.', { review });
      if (!await store.publish(id, hunt.rev, hunt.draft)) throw new HttpError(409, 'This hunt was changed in another tab. Reload to get the latest version.');
      return reply({ ...hunt, liveVersion: hunt.rev });
    }
    if (action === 'players' && method === 'GET') return json({ players: await store.players(id), total: hunt.draft.checkpoints.length });
  }

  if (area === 'runs' && method === 'POST') {
    const body = await readBody(request);
    const huntId = String(body.hunt || '').toUpperCase();
    const nickname = String(body.nickname || '').trim().slice(0, 30) || 'Player';
    const practice = body.practice === true;
    let live;
    if (practice && huntId !== SAMPLE_ID) {
      const own = await store.openStudio(huntId, request.headers.get('x-hunt-key'));
      if (!own) throw new HttpError(403, 'Only the organizer can rehearse this hunt.');
      const review = reviewHunt(own.draft);
      if (review.problems.length) throw new HttpError(422, 'Finish the checklist before rehearsing.', { review });
      await store.snapshot(huntId, own.rev, own.draft);
      live = { version: own.rev, doc: own.draft };
    } else {
      live = await store.liveHunt(huntId);
    }
    if (!live) throw new HttpError(404, 'No live hunt uses that code. Check it with the organizer.');
    const state = newGame(live.doc, Date.now());
    const token = await store.createRun(huntId, live.version, nickname, practice, state);
    if (!token) throw new HttpError(429, 'This site is busy right now. Try again later.');
    return json({ token, view: runView({ huntId, nickname, practice, hunt: live.doc }, state) }, 201);
  }

  if (area === 'run') {
    const run = await store.getRun(request.headers.get('x-run-token'));
    if (!run) throw new HttpError(404, 'This saved game no longer exists. Start the hunt again.');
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
      if (!file || !['GET', 'HEAD'].includes(request.method)) return new Response('Not found', { status: 404, headers: securityHeaders });
      return new Response(file[0], { headers: { ...securityHeaders, 'content-type': file[1], 'cache-control': 'no-cache' } });
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message, ...error.extra }, error.status);
      if (error instanceof InputError) return json({ error: error.message }, 400);
      console.error(error);
      return json({ error: 'Something went wrong on the server. Try again.' }, 500);
    }
  },
};
