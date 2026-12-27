// npm test builds dist/ before any suite runs.
export const { default: worker } = await import('../dist/worker.js');
export const keyed = (key) => ({ 'x-hunt-key': key });
export const tokened = (token) => ({ 'x-run-token': token });

let nextAddress = 0;
// Each client is a separate visitor unless an address is given.
export function client(DB, address = '198.51.' + (nextAddress >> 8) + '.' + (nextAddress++ & 255), env = {}) {
  return async (method, path, body, headers = {}) => {
    const reply = await worker.fetch(new Request('https://hunt.example/api/' + path, {
      method, body: body === undefined || body === null ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
      headers: { ...(address ? { 'cf-connecting-ip': address } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    }), { DB, ...env });
    return { status: reply.status, headers: reply.headers, data: await reply.json() };
  };
}
