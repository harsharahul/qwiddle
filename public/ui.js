// Builds elements from data. Text always goes in as text nodes, so hunt content
// written by organizers can never become markup.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'class') el.className = value;
    else if (name === 'value') el.value = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  let reply;
  try {
    reply = await fetch('api/' + path, {
      method,
      headers: body ? { 'content-type': 'application/json', ...headers } : headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('No connection. Check your signal and try again.', 0);
  }
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new ApiError(data.error || 'The server did not answer properly. Try again.', reply.status, data);
  return data;
}

const memory = new Map();
export const store = {
  get(key) {
    try { return JSON.parse(localStorage.getItem('qwiddle:' + key)); } catch { return memory.get(key) ?? null; }
  },
  set(key, value) {
    memory.set(key, value);
    try { localStorage.setItem('qwiddle:' + key, JSON.stringify(value)); } catch { /* storage can be blocked */ }
  },
  remove(key) {
    memory.delete(key);
    try { localStorage.removeItem('qwiddle:' + key); } catch { /* storage can be blocked */ }
  },
};

export function announce(message) {
  const live = document.getElementById('live');
  live.textContent = '';
  setTimeout(() => { live.textContent = message; }, 50);
}

export function siteUrl(hash) { return location.origin + location.pathname + hash; }

export function copyField(label, value, help) {
  const input = h('input', { readonly: true, value, 'aria-label': label, onfocus: (e) => e.target.select() });
  const button = h('button', { type: 'button', class: 'btn small', onclick: async () => {
    try { await navigator.clipboard.writeText(value); button.textContent = 'Copied'; announce(label + ' copied'); }
    catch { input.focus(); input.select(); button.textContent = 'Press copy'; }
    setTimeout(() => { button.textContent = 'Copy'; }, 2000);
  } }, 'Copy');
  return h('div', { class: 'field' }, h('span', { class: 'label' }, label), h('div', { class: 'inline' }, input, button), help && h('p', { class: 'help' }, help));
}
