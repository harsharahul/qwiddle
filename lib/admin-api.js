import { HttpError, assertOwnPage, json, readBody } from './http.js';
import { HOUR } from './store.js';
import { SAMPLE_ID } from './sample.js';
import { createMeter, normalizeAddress } from './visitor.js';

const COOKIE = 'qwiddle_admin';
const countLogin = createMeter(HOUR / 4);

function readCookie(request) {
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && /^[0-9a-f]{48}$/.test(value || '')) return value;
  }
  return '';
}

function cookie(request, token, seconds) {
  const prefix = request.headers.get('x-docklets-prefix') || '';
  const path = /^\/[a-z0-9-]*$/.test(prefix) ? prefix : '';
  const local = ['localhost', '127.0.0.1'].includes(new URL(request.url).hostname);
  return COOKIE + '=' + token + '; Path=' + path + '/api/admin; Max-Age=' + seconds + '; HttpOnly; SameSite=Strict' + (local ? '' : '; Secure');
}

// Approving a device is the root of admin access. On a hosted Docklets name the
// gateway removes this header from every visitor's request and adds it only to
// calls from the account owner. The Node server removes it from all requests.
export async function ownerApi(request, admin, action) {
  if (request.headers.get('x-docklets-caller') !== 'connector') throw new HttpError(404, 'Not found.');
  if (action !== 'approve' || request.method !== 'POST') throw new HttpError(404, 'Not found.');
  const { code } = await readBody(request);
  if (!await admin.approveDevice(code)) throw new HttpError(400, 'Codes have 12 letters and numbers.');
  return json({ approved: true });
}

export async function adminApi(request, { store, admin, visitor }, [area, item = '', action = '']) {
  const method = request.method;
  const id = item.toUpperCase();
  // The dashboard always sends this. Other sites cannot add it without a preflight.
  if (request.headers.get('x-qwiddle-admin') !== '1') throw new HttpError(404, 'Not found.');
  assertOwnPage(request);

  if (area === 'device' && method === 'POST') {
    const body = await readBody(request);
    if (item === 'claim') {
      const { session, ...result } = await admin.claimDevice(body.secret);
      if (!session) return json(result);
      await store.record(visitor, null, 'admin.device');
      return json(result, 200, { 'set-cookie': cookie(request, session.token, session.seconds) });
    }
    return json(await admin.newDevice(), 201);
  }
  if (area === 'login' && method === 'POST') {
    const body = await readBody(request);
    // Counted in memory, so failed logins cannot fill the database.
    if (countLogin(visitor.address) > 10) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.', { retryAfter: 900 });
    const session = await admin.login(body.password);
    if (!session) {
      await store.record(visitor, 'failed_logins', 'login.failed');
      throw new HttpError(401, 'That password is not right.');
    }
    await store.record(visitor, null, 'login.ok');
    return json({ ok: true }, 200, { 'set-cookie': cookie(request, session.token, session.seconds) });
  }

  const token = readCookie(request);
  if (!await admin.hasSession(token)) throw new HttpError(401, 'Log in to continue.');
  const log = (kind, detail) => store.record(visitor, null, 'admin.' + kind, detail);

  if (method === 'GET') {
    if (area === 'overview') return json(await admin.overview());
    if (area === 'visitors') return json({ you: visitor.address, visitors: await admin.visitors(), rules: await admin.rules() });
    if (area === 'events') return json({ events: await admin.events() });
    if (area === 'hunts' && !id) return json({ hunts: await admin.hunts((new URL(request.url).searchParams.get('find') || '').trim().toUpperCase().slice(0, 12)) });
    if (area === 'hunts') {
      const hunt = await admin.hunt(id);
      if (!hunt) throw new HttpError(404, 'That hunt no longer exists.');
      return json(hunt);
    }
  }
  if (method === 'POST') {
    const body = await readBody(request);
    if (area === 'logout') {
      await (body.everywhere === true ? admin.logoutAll() : admin.logout(token));
      return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
    }
    if (area === 'mode') {
      if (!await admin.setMode(body.mode)) throw new HttpError(400, 'Choose a listed mode.');
      await log('mode', body.mode);
      return json({ mode: body.mode });
    }
    if (area === 'rules') {
      const address = normalizeAddress(body.address);
      if (!address) throw new HttpError(400, 'Enter an IPv4 or IPv6 address.');
      if (!['block', 'trust', null].includes(body.action)) throw new HttpError(400, 'Choose block or trust.');
      const hours = [1, 24, 168].includes(body.hours) ? body.hours : null;
      await admin.setRule(address, body.action, hours);
      await log(body.action || 'unlist', address);
      return json({ address });
    }
    if (area === 'hunts' && id && ['hide', 'restore', 'dismiss', 'delete'].includes(action)) {
      if (action === 'delete' && id === SAMPLE_ID) throw new HttpError(400, 'The sample cannot be deleted. Hide it instead.');
      if (action === 'hide') await admin.setHidden(id, true);
      if (action === 'restore') await admin.setHidden(id, false);
      if (action === 'dismiss') await admin.clearReports(id);
      if (action === 'delete') await store.deleteHunt(id);
      await log(action, id);
      return json({ id });
    }
  }
  throw new HttpError(404, 'Not found.');
}
