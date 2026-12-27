import { h, api, announce, copyField } from './ui.js';

const call = (path, body) => api('admin/' + path, { method: body ? 'POST' : 'GET', body, headers: { 'x-qwiddle-admin': '1' } });
const when = (ms) => new Date(ms).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
const KINDS = {
  'hunt.created': 'Hunt created', 'hunt.live': 'Hunt went live', 'hunt.reported': 'Hunt reported', 'game.started': 'Game started', refused: 'Limit reached',
  'login.ok': 'Admin login', 'login.failed': 'Wrong admin password', 'admin.device': 'Admin device approved', 'admin.mode': 'Site mode changed', 'admin.block': 'Address blocked',
  'admin.trust': 'Address trusted', 'admin.unlist': 'Address rule removed', 'admin.hide': 'Hunt hidden', 'admin.restore': 'Hunt restored', 'admin.delete': 'Hunt deleted', 'admin.dismiss': 'Reports cleared',
};
const REASONS = { unsafe: 'Unsafe or closed place', private: 'Home or private person', offensive: 'Offensive or harassing', other: 'Something else' };
const MODES = [['open', 'Open', 'Everything works.'], ['no-hunts', 'Pause new hunts', 'People can still play and edit existing hunts.'], ['locked', 'Lock the site', 'Nobody can play, edit or create. Everything is kept.']];

// A second press confirms, so a slip cannot delete or lock anything.
function confirmButton(label, sure, run, kind = '') {
  let armed = false;
  const button = h('button', { type: 'button', class: 'btn small ' + kind, onclick: async () => {
    if (!armed) { armed = true; button.textContent = sure; setTimeout(() => { armed = false; button.textContent = label; }, 4000); return; }
    button.disabled = true;
    await run();
    button.disabled = false;
  } }, label);
  return button;
}

export async function showAdmin({ root, isCurrent, onLeave }) {
  document.title = 'Admin, Qwiddle';
  let timer = null;
  onLeave(() => clearInterval(timer));
  const shell = (...children) => { root.replaceChildren(h('div', { class: 'page' }, h('main', { class: 'page-body admin' }, ...children))); };

  function showLogin(message) {
    clearInterval(timer);
    const problem = h('p', { class: 'feedback bad', role: 'alert', hidden: !message }, message || '');
    const fail = (text) => { problem.hidden = false; problem.textContent = text; };
    const password = h('input', { id: 'password', type: 'password', autocomplete: 'current-password', required: true });
    const button = h('button', { class: 'btn primary' }, 'Log in');
    const device = h('div');
    shell(h('a', { class: 'wordmark', href: '#/' }, 'Qwiddle'), h('h1', {}, 'Admin login'),
      h('form', { class: 'login', onsubmit: async (e) => {
        e.preventDefault();
        button.disabled = true;
        try { await call('login', { password: password.value }); showDashboard(); }
        catch (error) { fail(error.message); button.disabled = false; password.select(); }
      } },
        h('input', { type: 'text', autocomplete: 'username', value: 'admin', hidden: true }),
        h('label', { for: 'password', class: 'label' }, 'Admin password'), password, problem, button),
      h('section', { class: 'block' }, h('h2', {}, 'First time, or lost the password?'),
        h('p', {}, 'Get a code here, then have the site owner approve it. Approving gives this device a new password and logs out every other one.'),
        h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: (e) => requestDevice(e.currentTarget, device, fail) }, 'Get a code')), device));
  }

  async function requestDevice(button, box, fail) {
    button.disabled = true;
    try {
      const device = await call('device', {});
      const ends = Date.now() + 30 * 60000;
      const state = h('p', { class: 'help', role: 'status' }, 'Waiting for approval. Keep this page open.');
      box.replaceChildren(h('p', { class: 'device-code' }, device.code.match(/.{4}/g).join('-')),
        h('p', {}, 'Hosted on Docklets: ask your connected assistant to approve this code. Running your own server: run ', h('code', {}, 'npm run approve-admin -- ' + device.code), '.'), state);
      clearInterval(timer);
      let busy = false;
      timer = setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
          const result = Date.now() > ends ? { status: 'expired' } : await call('device/claim', { secret: device.secret });
          if (!isCurrent()) return;
          if (result.status === 'approved') showPassword(result.password);
          else if (result.status === 'expired') { clearInterval(timer); state.textContent = 'That code has expired. Get a new one.'; button.disabled = false; }
        } catch { /* keep waiting through a dropped connection */ }
        busy = false;
      }, 3000);
    } catch (error) { fail(error.message); button.disabled = false; }
  }

  function showPassword(password) {
    clearInterval(timer);
    shell(h('p', { class: 'wordmark' }, 'Qwiddle'), h('h1', {}, 'Save your admin password'),
      h('form', { class: 'login', onsubmit: (e) => { e.preventDefault(); showDashboard(); } },
        h('p', {}, 'This is shown once. Keep it in a password manager. Anyone who has it can control the site.'),
        h('input', { type: 'text', autocomplete: 'username', value: 'admin', hidden: true }),
        copyField('Admin password', password), h('button', { class: 'btn primary' }, 'I saved it, open the dashboard')));
  }

  function chart(days) {
    const top = Math.max(1, ...days.map((d) => d.games));
    const label = (d) => new Date(d.date + 'T00:00:00Z').toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const columns = days.map((d, i) => {
      const bar = h('span', { class: 'bar' });
      bar.style.height = (d.games / top) * 100 + '%';
      return h('li', { tabindex: '0', 'aria-label': label(d) + ': ' + d.games + ' games started, ' + d.finished + ' finished' },
        h('span', { class: 'plot' }, bar), h('span', { class: 'tick' }, i % 3 === 1 ? label(d) : ''),
        h('span', { class: 'tip', 'aria-hidden': 'true' }, h('strong', {}, d.games + ' started'), h('span', {}, d.finished + ' finished'), h('span', {}, label(d))));
    });
    return h('figure', { class: 'chart' }, h('figcaption', {}, h('strong', {}, 'Games started each day'), h('span', { class: 'help' }, ' Last 14 days, UTC. Highest: ' + Math.max(...days.map((d) => d.games)))),
      h('ol', {}, columns),
      h('details', {}, h('summary', {}, 'Show as a table'), table(['Day', 'Started', 'Finished', 'New hunts', 'Reports', 'Refused', 'Failed logins'],
        [...days].reverse().map((d) => [label(d), d.games, d.finished, d.hunts, d.reports, d.refused, d.failedLogins]))));
  }
  function table(heads, rows) {
    return h('div', { class: 'scroll', tabindex: '0' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, typeof x === 'number' ? String(x) : x)))))));
  }

  async function showDashboard() {
    clearInterval(timer);
    const usage = h('div'); const mode = h('div'); const hunts = h('div'); const people = h('div'); const log = h('div');
    const problem = h('p', { class: 'feedback bad', role: 'alert', hidden: true });
    let find = '';
    // Runs one change, then reloads what is on screen.
    const act = async (work, done) => {
      try { await work(); problem.hidden = true; if (done) announce(done); await load(); }
      catch (error) { if (error.status === 401) return showLogin('You were logged out. Log in again.'); problem.hidden = false; problem.textContent = error.message; problem.scrollIntoView({ block: 'nearest' }); }
    };

    function renderUsage(o) {
      const now = o.days.at(-1);
      const mb = (n) => (n / 1048576).toFixed(1);
      const tile = (label, value, note) => h('div', { class: 'tile' }, h('span', {}, label), h('strong', {}, String(value)), note && h('span', { class: 'help' }, note));
      usage.replaceChildren(h('section', { class: 'block' }, h('h2', {}, 'Usage'), h('div', { class: 'tiles' },
        tile('Games started today', now.games, now.finished + ' finished'), tile('Games played in 24 hours', o.activeGames), tile('Live hunts', o.live, o.hunts + ' in total, ' + o.hidden + ' hidden'),
        tile('Open reports', o.reports), tile('Limits reached today', now.refused, now.failedLogins + ' failed logins'),
        tile('Storage', mb(o.storage.used) + ' MB', 'New hunts and games stop at ' + mb(o.storage.limit) + ' MB')), chart(o.days)));
      mode.replaceChildren(h('section', { class: 'block mode-' + o.mode }, h('h2', {}, 'Site access'), h('div', { class: 'modes' }, MODES.map(([value, name, about]) => h('div', { class: 'mode' + (o.mode === value ? ' on' : '') },
        h('strong', {}, name), h('p', { class: 'help' }, about), o.mode === value ? h('p', { class: 'now' }, 'On now')
          : value === 'locked' ? confirmButton(name, 'Lock it now?', () => act(() => call('mode', { mode: value }), 'Site locked'), 'danger')
            : h('button', { type: 'button', class: 'btn small', onclick: () => act(() => call('mode', { mode: value }), name) }, value === 'open' ? 'Open the site' : name))))));
    }

    function renderHunts(list) {
      const search = h('input', { id: 'find', value: find, placeholder: 'ABC234', maxlength: '12' });
      hunts.replaceChildren(h('section', { class: 'block' }, h('h2', {}, 'Hunts'), h('p', { class: 'help' }, 'Reported hunts come first. Titles and clues were written by visitors.'),
        h('form', { onsubmit: (e) => { e.preventDefault(); find = search.value.trim(); act(async () => {}); } }, h('label', { for: 'find', class: 'label' }, 'Find by code'), h('div', { class: 'inline' }, search, h('button', { class: 'btn small' }, 'Find'))),
        list.length ? h('ul', { class: 'rows' }, list.map(huntRow)) : h('p', {}, 'No hunts match.')));
    }
    function huntRow(x) {
      const detail = h('div');
      const box = h('details', { ontoggle: async () => {
        if (!box.open || detail.firstChild) return;
        try {
          const full = await call('hunts/' + x.id);
          const doc = full.live || full.draft;
          detail.replaceChildren(
            full.reports.length > 0 && h('div', {}, h('h3', {}, 'Reports'), h('ul', {}, full.reports.map((r) => h('li', {}, REASONS[r.reason] || r.reason, ', ' + when(r.at), r.address && ', from ' + r.address, r.note && h('p', {}, r.note))))) || '',
            h('h3', {}, full.live ? 'Live text' : 'Draft text'), doc.intro && h('p', {}, doc.intro) || '',
            h('ol', {}, doc.checkpoints.map((c) => h('li', {}, h('strong', {}, c.name || 'Unnamed'), c.lat !== null && ' (' + c.lat + ', ' + c.lng + ')',
              h('p', {}, [...c.clues, c.puzzle.prompt, c.arrival, ...c.questions.map((q) => q.prompt), c.success].filter(Boolean).join(' / '))))),
            doc.finale && h('p', {}, doc.finale) || '');
        } catch (error) { detail.replaceChildren(h('p', { class: 'feedback bad' }, error.message)); }
      } }, h('summary', {}, 'Read it'), detail);
      const go = (action, done) => () => act(() => call('hunts/' + x.id + '/' + action, {}), done);
      return h('li', {}, h('div', { class: 'row-head' }, h('strong', {}, x.title || 'Untitled hunt'), h('span', { class: 'help' }, x.id),
        x.reports > 0 && h('span', { class: 'flag bad' }, x.reports === 1 ? '1 report' : x.reports + ' reports'), x.hidden && h('span', { class: 'flag' }, 'Hidden'), !x.live && h('span', { class: 'flag' }, 'Draft'), x.sample && h('span', { class: 'flag' }, 'Sample')),
      h('p', { class: 'help' }, (x.games === 1 ? '1 game' : x.games + ' games') + '. Changed ' + when(x.updatedAt) + '.'), box,
      h('div', { class: 'actions' }, x.hidden ? h('button', { type: 'button', class: 'btn small', onclick: go('restore', 'Hunt restored') }, 'Restore') : h('button', { type: 'button', class: 'btn small', onclick: go('hide', 'Hunt hidden') }, 'Hide'),
        x.reports > 0 && h('button', { type: 'button', class: 'btn small', onclick: go('dismiss', 'Reports cleared') }, 'Clear reports'),
        !x.sample && confirmButton('Delete', 'Delete for good?', go('delete', 'Hunt deleted'), 'danger')));
    }

    function renderPeople({ you, visitors, rules }) {
      const address = h('input', { id: 'address', placeholder: '203.0.113.7', maxlength: '50' });
      const hours = h('select', { id: 'hours' }, h('option', { value: '24' }, '1 day'), h('option', { value: '168' }, '7 days'), h('option', { value: '0' }, 'Until removed'));
      const rule = (target, action, length) => act(() => call('rules', { address: target, action, hours: length }), 'Address rule saved');
      people.replaceChildren(h('section', { class: 'block' }, h('h2', {}, 'Visitors'),
        h('p', { class: 'help' }, 'Addresses seen in the last 7 days when someone started a game, created or reported a hunt, reached a limit or failed to log in. One address can be a whole household, school or mobile network.'),
        visitors.length ? table(['Address', 'Country', 'Games', 'Hunts', 'Reports', 'Limits', 'Failed logins', 'Last seen', ''], visitors.map((v) => [
          h('span', {}, v.address, v.address === you && h('span', { class: 'flag' }, 'You'), v.rule && h('span', { class: 'flag' + (v.rule === 'block' ? ' bad' : '') }, v.rule === 'block' ? 'Blocked' : 'Trusted')),
          v.country || 'Unknown', v.games, v.hunts, v.reports, v.refused, v.failedLogins, when(v.lastSeen),
          v.address === 'unknown' ? '' : v.rule ? h('button', { type: 'button', class: 'btn small', onclick: () => rule(v.address, null) }, 'Remove rule') : confirmButton('Block 1 day', 'Block it?', () => rule(v.address, 'block', 24), 'danger')])) : h('p', {}, 'Nobody yet.'),
        h('h3', {}, 'Block or trust an address'), h('p', { class: 'help' }, 'Blocked addresses cannot play or edit. Trusted ones get 20 times the limits, which helps at an event where everyone shares one wifi. Admin login always works.'),
        h('div', { class: 'rule-form' }, h('div', {}, h('label', { for: 'address', class: 'label' }, 'Address'), address), h('div', {}, h('label', { for: 'hours', class: 'label' }, 'For'), hours),
          h('button', { type: 'button', class: 'btn small', onclick: () => rule(address.value, 'block', Number(hours.value)) }, 'Block'), h('button', { type: 'button', class: 'btn small', onclick: () => rule(address.value, 'trust', Number(hours.value)) }, 'Trust')),
        rules.length > 0 && h('div', {}, h('h3', {}, 'Current rules'), table(['Address', 'Rule', 'Until', ''], rules.map((r) => [r.address, r.action === 'block' ? 'Blocked' : 'Trusted', r.until ? when(r.until) : 'Removed by hand', h('button', { type: 'button', class: 'btn small', onclick: () => rule(r.address, null) }, 'Remove')])))));
    }
    const renderLog = (events) => log.replaceChildren(h('section', { class: 'block' }, h('h2', {}, 'Recent activity'), events.length ? table(['Time', 'What', 'Detail', 'Address'], events.map((e) => [when(e.at), KINDS[e.kind] || e.kind, e.detail, e.address])) : h('p', {}, 'Nothing yet.')));

    async function load() {
      // Each part loads by itself, so one failure cannot hide the site lock.
      const parts = [['overview', renderUsage, usage], ['visitors', renderPeople, people], ['hunts?find=' + encodeURIComponent(find), (d) => renderHunts(d.hunts), hunts], ['events', (d) => renderLog(d.events), log]];
      const results = await Promise.allSettled(parts.map(([path]) => call(path)));
      if (!isCurrent()) return;
      const out = results.find((r) => r.reason?.status === 401);
      if (out) throw out.reason;
      results.forEach((r, i) => { if (r.value) parts[i][1](r.value); else parts[i][2].replaceChildren(h('section', { class: 'block' }, h('p', { class: 'feedback bad' }, 'This part did not load. ' + r.reason.message))); });
    }
    try {
      await load();
      if (!isCurrent()) return;
      shell(h('div', { class: 'studio-top' }, h('a', { class: 'wordmark', href: '#/' }, 'Qwiddle'), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn small', onclick: () => act(async () => {}, 'Refreshed') }, 'Refresh'),
        h('button', { type: 'button', class: 'btn small', onclick: async () => { await call('logout', {}); showLogin(); } }, 'Log out'),
        confirmButton('Log out everywhere', 'Log out all devices?', async () => { await call('logout', { everywhere: true }); showLogin(); }))),
      h('h1', {}, 'Admin'), problem, mode, usage, hunts, people, log);
    } catch (error) { if (error.status === 401) showLogin(); else throw error; }
  }
  await showDashboard();
}
