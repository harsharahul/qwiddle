export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

const MAX_BODY = 48000;

// Changes are accepted only from this site's own pages. A JSON content type
// cannot be sent across sites without a preflight, which is never granted.
export function assertOwnPage(request) {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'This request came from another site.');
}

export async function readBody(request) {
  assertOwnPage(request);
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) throw new HttpError(415, 'Send JSON.');
  if (Number(request.headers.get('content-length')) > MAX_BODY) throw new HttpError(413, 'That is too much data. Shorten some text or remove checkpoints.');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'That is too much data. Shorten some text or remove checkpoints.');
  let body;
  try { body = JSON.parse(text); } catch { throw new HttpError(400, 'The request was not valid JSON.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The request was not valid.');
  return body;
}
