import { h, api, store, announce, copyField, siteUrl } from './ui.js';
import { createMap, token } from './map.js';
import { parseCoordinates, parsePoint } from './import.js';

const MAX = 30;
const newId = () => Math.random().toString(36).slice(2, 10) || 'c0';
const blankQuestion = () => ({ prompt: '', answers: [], hint: '' });
const toLines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const show = (n) => String(Math.round(n * 1e6) / 1e6);
let fieldCount = 0;

function field(label, value, onInput, { rows, help, max, placeholder, type } = {}) {
  const id = 'f' + (++fieldCount);
  const props = { id, value, maxlength: max, placeholder, type: rows ? null : type || 'text', rows, 'aria-describedby': help ? id + 'h' : null, oninput: (e) => onInput(e.target.value, e.target) };
  return h('div', { class: 'field' }, h('label', { for: id, class: 'label' }, label), h(rows ? 'textarea' : 'input', props), help && h('p', { class: 'help', id: id + 'h' }, help));
}

export async function showStudio({ root, config, onLeave, isCurrent }, id, linkKey) {
  if (linkKey) {
    store.set('key:' + id, linkKey);
    history.replaceState(null, '', '#/studio/' + id);
  }
  const key = store.get('key:' + id) || '';
  const call = (path, options = {}) => api('studio/' + id + path, { ...options, headers: { 'x-hunt-key': key } });
  let { draft, rev, review, liveVersion, hidden } = await call('');
  if (!isCurrent()) return;
  remember();

  let selected = draft.checkpoints[0]?.id ?? null;
  let adding = false;
  let map = null;
  let timer = null;
  let edits = 0;
  let savedEdits = 0;
  let saving = null;
  let blocked = false;

  const mapEl = h('div', { class: 'map' });
  const saveState = h('span', { class: 'save-state', role: 'status' }, 'All changes saved');
  const retry = h('button', { type: 'button', class: 'btn small', hidden: true, onclick: () => save() }, 'Save again');
  const mapHint = h('p', { class: 'map-hint', hidden: true }, 'Tap the map to place a checkpoint');
  const listBox = h('div');
  const editorBox = h('div');
  const liveBox = h('div');
  const panel = h('main', { class: 'studio-panel' },
    h('div', { class: 'studio-top' }, h('a', { class: 'wordmark', href: '#/' }, 'Qwiddle'), saveState, retry),
    h('h1', {}, 'Build your hunt'), detailsForm(), listBox, editorBox, liveBox);
  root.replaceChildren(h('div', { class: 'studio' }, h('div', { class: 'studio-map' }, mapEl, mapHint), panel));

  const warn = (e) => { if (edits !== savedEdits) e.preventDefault(); };
  addEventListener('beforeunload', warn);
  onLeave(() => { removeEventListener('beforeunload', warn); clearTimeout(timer); if (edits !== savedEdits) save(); map?.destroy(); });

  function remember() {
    const rest = (store.get('hunts') || []).filter((x) => x.id !== id);
    store.set('hunts', [{ id, title: draft.title }, ...rest]);
  }
  function changed() {
    edits++;
    if (blocked) return;
    saveState.textContent = 'Saving\u2026';
    clearTimeout(timer);
    timer = setTimeout(save, 800);
  }
  // One request at a time. Returns true once everything typed so far is stored.
  async function save() {
    clearTimeout(timer);
    if (saving) { await saving; }
    if (edits === savedEdits) return !blocked;
    const mark = edits;
    saving = (async () => {
      try {
        const reply = await call('', { method: 'PUT', body: { rev, draft } });
        rev = reply.rev;
        review = reply.review;
        savedEdits = mark;
        retry.hidden = true;
        saveState.className = 'save-state';
        if (edits === savedEdits) saveState.textContent = 'All changes saved';
        remember();
        renderLive();
        return true;
      } catch (error) {
        blocked = error.status === 409;
        retry.hidden = blocked;
        saveState.className = 'save-state bad';
        saveState.textContent = 'Not saved. ' + error.message;
        return false;
      }
    })();
    const ok = await saving;
    saving = null;
    return ok && edits !== savedEdits ? save() : ok;
  }

  function detailsForm() {
    const box = h('details', { class: 'block', open: !draft.checkpoints.length },
      h('summary', {}, 'Title and messages'),
      field('Hunt title', draft.title, (v) => { draft.title = v; changed(); }, { max: 80 }),
      field('Introduction', draft.intro, (v) => { draft.intro = v; changed(); }, { rows: 3, max: 600, help: 'Players read this before the first clue. Mention meeting point, length and accessibility.' }),
      field('Finish message', draft.finale, (v) => { draft.finale = v; changed(); }, { rows: 2, max: 600 }));
    return box;
  }

  function add(points) {
    const room = MAX - draft.checkpoints.length;
    const made = points.slice(0, room).map((p) => ({
      id: newId(), name: p.name || '', lat: p.lat, lng: p.lng, radius: 40,
      clues: [], puzzle: blankQuestion(), arrival: '', questions: [blankQuestion()], success: '',
    }));
    if (!made.length) { announce('A hunt can have up to ' + MAX + ' checkpoints.'); return 0; }
    draft.checkpoints.push(...made);
    selected = made[0].id;
    changed();
    render();
    map?.focus(made);
    return made.length;
  }
  function setAdding(on) {
    adding = on;
    mapHint.hidden = !on;
    mapEl.classList.toggle('placing', on);
    renderList();
  }
  function select(cid, scroll) {
    selected = cid;
    render();
    const c = draft.checkpoints.find((x) => x.id === cid);
    if (c && c.lat !== null) map?.focus([c]);
    if (scroll) { editorBox.scrollIntoView({ block: 'start' }); editorBox.querySelector('h2')?.focus({ preventScroll: true }); }
  }
  function move(index, by) {
    const list = draft.checkpoints;
    const [item] = list.splice(index, 1);
    list.splice(index + by, 0, item);
    changed();
    render();
    announce((item.name || 'Checkpoint') + ' is now stop ' + (index + by + 1));
    const row = listBox.querySelectorAll('li.stop')[index + by];
    (row.querySelector(by < 0 ? '.up:not(:disabled)' : '.down:not(:disabled)') || row.querySelector('.pick')).focus();
  }

  function renderList() {
    const list = draft.checkpoints;
    const rows = list.map((c, i) => h('li', { class: 'stop' + (c.id === selected ? ' on' : '') },
      h('button', { type: 'button', class: 'pick', 'aria-pressed': String(c.id === selected), onclick: () => select(c.id, true) }, token('stop', String(i + 1)), h('span', {}, c.name || 'Unnamed checkpoint')),
      h('button', { type: 'button', class: 'up mini', disabled: i === 0, 'aria-label': 'Move ' + (c.name || 'checkpoint ' + (i + 1)) + ' earlier', onclick: () => move(i, -1) }, '↑'),
      h('button', { type: 'button', class: 'down mini', disabled: i === list.length - 1, 'aria-label': 'Move ' + (c.name || 'checkpoint ' + (i + 1)) + ' later', onclick: () => move(i, 1) }, '↓')));
    listBox.replaceChildren(h('section', { class: 'block' }, h('h2', {}, 'Checkpoints'),
      list.length ? h('ol', { class: 'stops' }, rows) : h('p', {}, 'No checkpoints yet. Place one on the map, type coordinates or upload a file.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn' + (adding ? ' primary' : ''), 'aria-pressed': String(adding), onclick: () => setAdding(!adding) }, adding ? 'Stop placing' : 'Place on map')),
      importer()));
  }

  let importOpen = !draft.checkpoints.length;
  let importText = '';
  function importer() {
    const result = h('div', { role: 'status' });
    const area = h('textarea', { id: 'coords', rows: '4', value: importText, placeholder: '37.33216, -121.88960, Plaza\n37.33344, -121.88967, Palms', oninput: () => { importText = area.value; check(); } });
    const file = h('input', { id: 'coords-file', type: 'file', accept: '.csv,.txt,.tsv,.json,.geojson,text/csv,application/geo+json', onchange: async () => {
      if (!file.files[0]) return;
      if (file.files[0].size > 1000000) { result.replaceChildren(h('p', { class: 'feedback bad' }, 'That file is over 1 MB. Upload a smaller one.')); return; }
      area.value = importText = await file.files[0].text();
      check();
    } });
    function check() {
      if (!area.value.trim()) return result.replaceChildren();
      const { points, errors } = parseCoordinates(area.value);
      const room = MAX - draft.checkpoints.length;
      const usable = Math.min(points.length, room);
      result.replaceChildren(
        ...(errors.length ? [h('ul', { class: 'feedback bad' }, errors.slice(0, 5).map((e) => h('li', {}, e)), errors.length > 5 && h('li', {}, 'And ' + (errors.length - 5) + ' more.'))] : []),
        ...(points.length > room ? [h('p', { class: 'help' }, 'A hunt holds ' + MAX + ' checkpoints, so ' + (points.length - usable) + ' will be left out.')] : []),
        ...(usable ? [h('button', { type: 'button', class: 'btn primary', onclick: () => { importText = ''; importOpen = false; const n = add(points); announce(n + ' checkpoints added'); } }, usable === 1 ? 'Add 1 checkpoint' : 'Add ' + usable + ' checkpoints')] : []));
    }
    const box = h('details', { class: 'import', open: importOpen, ontoggle: () => { importOpen = box.open; } }, h('summary', {}, 'Upload or type coordinates'),
      h('label', { for: 'coords-file', class: 'label' }, 'CSV or GeoJSON file'), file,
      h('label', { for: 'coords', class: 'label' }, 'Or one place per line'), area,
      h('p', { class: 'help' }, 'Use latitude, longitude, name. CSV files can have lat, lng and name columns in any order.'), result);
    check();
    return box;
  }

  function questionEditor(q, title, { onRemove, help } = {}) {
    return h('fieldset', {}, h('legend', {}, title), help && h('p', { class: 'help' }, help),
      field('Question', q.prompt, (v) => { q.prompt = v; changed(); }, { max: 300 }),
      field('Accepted answers, one per line', q.answers.join('\n'), (v) => { q.answers = toLines(v); changed(); }, { rows: 3, help: 'Capitals, accents, punctuation and a leading "the" are ignored. Add other spellings players may use.' }),
      field('Hint after two misses (optional)', q.hint, (v) => { q.hint = v; changed(); }, { max: 300 }),
      onRemove && h('button', { type: 'button', class: 'btn small', onclick: onRemove }, 'Remove question'));
  }

  function templatePicker(c) {
    const about = h('p', { class: 'help' });
    const select = h('select', { id: 'template', onchange: () => update() }, h('option', { value: '' }, 'Choose a clue style'), config.templates.map((t) => h('option', { value: t.id }, t.name)));
    const button = h('button', { type: 'button', class: 'btn small', disabled: true }, 'Use template');
    const filled = c.clues.length || c.puzzle.prompt || c.arrival || c.questions.some((q) => q.prompt);
    let sure = false;
    function update() {
      const t = config.templates.find((x) => x.id === select.value);
      sure = false;
      about.textContent = t ? t.about : 'Templates fill in sample wording. Replace anything in [brackets].';
      button.disabled = !t;
      button.textContent = 'Use template';
    }
    button.addEventListener('click', () => {
      if (filled && !sure) { sure = true; button.textContent = 'Replace current clues?'; announce('This replaces the clues and questions here. Press again to confirm.'); return; }
      const t = structuredClone(config.templates.find((x) => x.id === select.value));
      Object.assign(c, { clues: t.clues, puzzle: t.puzzle, arrival: t.arrival, questions: t.questions });
      changed();
      renderEditor();
      announce('Template added. Replace the bracketed text.');
      editorBox.querySelector('h2').focus();
    });
    update();
    return h('div', { class: 'template' }, h('label', { for: 'template', class: 'label' }, 'Start from a template'), h('div', { class: 'inline' }, select, button), about);
  }

  function renderEditor() {
    const index = draft.checkpoints.findIndex((c) => c.id === selected);
    const c = draft.checkpoints[index];
    if (!c) return editorBox.replaceChildren();
    const remove = h('button', { type: 'button', class: 'btn danger small' }, 'Delete checkpoint');
    let sure = false;
    remove.addEventListener('click', () => {
      if (!sure) { sure = true; remove.textContent = 'Delete for good?'; return; }
      draft.checkpoints.splice(index, 1);
      selected = draft.checkpoints[Math.max(0, index - 1)]?.id ?? null;
      changed();
      render();
      announce('Checkpoint deleted');
    });
    const spot = field('Latitude, longitude', c.lat === null ? '' : show(c.lat) + ', ' + show(c.lng), (v, input) => {
      const p = parsePoint(v);
      input.setAttribute('aria-invalid', String(!p));
      if (!p) return;
      Object.assign(c, p);
      changed();
      drawMap();
    }, { help: 'You can also drag the pin on the map. Stand at the spot and check it before anyone plays.' });
    const size = h('output', {}, c.radius + ' m');
    const radius = h('input', { id: 'radius', type: 'range', min: '15', max: '200', step: '5', value: String(Math.min(200, c.radius)), oninput: (e) => { c.radius = Number(e.target.value); size.textContent = c.radius + ' m'; changed(); drawMap(); } });
    editorBox.replaceChildren(h('section', { class: 'block editor' },
      h('h2', { tabindex: '-1' }, 'Stop ' + (index + 1)),
      field('Name', c.name, (v) => { c.name = v; changed(); const label = listBox.querySelectorAll('li.stop .pick > span:last-child')[index]; if (label) label.textContent = v || 'Unnamed checkpoint'; }, { max: 80, help: 'Players see the name only after they complete the stop.' }),
      spot,
      h('div', { class: 'field' }, h('label', { for: 'radius', class: 'label' }, 'Unlock distance ', size), radius, h('p', { class: 'help' }, 'Phones are often 5 to 20 m off, and worse beside tall buildings.')),
      templatePicker(c),
      h('h3', {}, 'Before they arrive'),
      field('Clues, one per line', c.clues.join('\n'), (v) => { c.clues = toLines(v); changed(); }, { rows: 4 }),
      questionEditor(c.puzzle, 'Clue question', { help: 'A right answer reveals this location. Leave it empty to reveal the location straight away.' }),
      h('h3', {}, 'Once they are there'),
      field('Arrival note (optional)', c.arrival, (v) => { c.arrival = v; changed(); }, { rows: 2, max: 500 }),
      c.questions.map((q, n) => questionEditor(q, 'On-site question ' + (n + 1), { onRemove: c.questions.length > 1 ? () => { c.questions.splice(n, 1); changed(); renderEditor(); } : null })),
      c.questions.length < 8 && h('button', { type: 'button', class: 'btn small', onclick: () => { c.questions.push(blankQuestion()); changed(); renderEditor(); const sets = editorBox.querySelectorAll('fieldset'); sets[sets.length - 1].querySelector('input').focus(); } }, 'Add another question'),
      field('Message after this stop (optional)', c.success, (v) => { c.success = v; changed(); }, { rows: 2, max: 500 }),
      remove));
  }

  function renderLive() {
    const live = liveVersion !== null;
    const status = h('div', { role: 'status' });
    const goLive = h('button', { type: 'button', class: 'btn primary', disabled: hidden || review.problems.length > 0 || liveVersion === rev, onclick: async () => {
      goLive.disabled = true;
      if (!await save()) { goLive.disabled = false; return; }
      try {
        const reply = await call('/publish', { method: 'POST', body: {} });
        ({ liveVersion, review, rev } = reply);
        renderLive();
        announce('Your hunt is live');
      } catch (error) {
        review = error.data?.review || review;
        renderLive();
        liveBox.querySelector('[role=status]').replaceChildren(h('p', { class: 'feedback bad' }, error.message));
      }
    } }, !live ? 'Go live' : liveVersion === rev ? 'Live and up to date' : 'Update live hunt');
    const rehearse = h('button', { type: 'button', class: 'btn', disabled: review.problems.length > 0, onclick: async () => { if (await save()) { store.remove('run:' + id + ':practice'); location.hash = '#/practice/' + id; } } }, 'Rehearse');
    const players = h('div');
    const loadPlayers = async () => {
      try {
        const data = await call('/players');
        players.replaceChildren(data.players.length
          ? h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Player'), h('th', {}, 'Progress'), h('th', {}, 'Last active'))), h('tbody', {}, data.players.map((p) => h('tr', {}, h('td', {}, p.nickname), h('td', {}, p.done ? 'Finished' : p.solved + ' completed'), h('td', {}, new Date(p.updatedAt).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }))))))
          : h('p', {}, 'Nobody has started yet. Share the player link.'));
      } catch (error) { players.replaceChildren(h('p', { class: 'feedback bad' }, error.message)); }
    };
    const erase = h('button', { type: 'button', class: 'btn danger small' }, 'Delete this hunt');
    let sure = false;
    erase.addEventListener('click', async () => {
      if (!sure) { sure = true; erase.textContent = 'Delete the hunt and all player progress?'; return; }
      try {
        await call('', { method: 'DELETE' });
        savedEdits = edits;
        store.remove('key:' + id);
        store.set('hunts', (store.get('hunts') || []).filter((x) => x.id !== id));
        location.hash = '#/';
      } catch (error) { status.replaceChildren(h('p', { class: 'feedback bad' }, error.message)); }
    });
    liveBox.replaceChildren(h('section', { class: 'block' }, h('h2', {}, 'Go live'),
      hidden && h('p', { class: 'feedback bad' }, 'The site owner has hidden this hunt. Players cannot open it and it cannot go live.'),
      review.problems.length > 0 && h('div', {}, h('p', {}, 'Finish these first:'), h('ul', { class: 'checks' }, review.problems.map((p) => h('li', {}, p)))),
      review.notes.length > 0 && h('div', {}, h('p', {}, 'Worth a look:'), h('ul', { class: 'checks soft' }, review.notes.map((p) => h('li', {}, p)))),
      h('div', { class: 'actions' }, goLive, rehearse), status,
      h('p', { class: 'help' }, 'Anyone with the code can read a live hunt’s clues. Choose public places, and never someone’s home.'),
      h('p', { class: 'help' }, 'Rehearse plays your draft with a pretend location. People already playing keep the version they started with.'),
      live && copyField('Player link', siteUrl('#/play/' + id), 'Or share the code ' + id + '.'),
      live && h('div', {}, h('button', { type: 'button', class: 'btn small', onclick: loadPlayers }, 'Show player progress'), players)),
    h('section', { class: 'block' }, h('h2', {}, 'Keep your organizer link'),
      copyField('Organizer link', siteUrl('#/studio/' + id + '/' + key), 'This is the only way back in from another device, and it cannot be recovered. Anyone who has it can edit or delete the hunt.'),
      h('p', { class: 'help' }, 'Hunts that never go live are deleted after 30 days without changes, and empty ones after 2 days.'), erase));
  }

  function drawMap() {
    if (!map) return;
    const placed = draft.checkpoints.map((c, i) => ({ c, i })).filter(({ c }) => c.lat !== null);
    map.setMarkers(placed.map(({ c, i }) => ({
      kind: c.id === selected ? 'current' : 'stop', label: String(i + 1), title: 'Stop ' + (i + 1) + ': ' + (c.name || 'unnamed'), lat: c.lat, lng: c.lng,
      onClick: () => select(c.id, false),
      onMove: (p) => { Object.assign(c, p); selected = c.id; changed(); render(); },
    })));
    map.setAreas(placed.map(({ c }) => c));
  }
  function render() { renderList(); renderEditor(); drawMap(); }

  document.title = 'Build your hunt, Qwiddle';
  render();
  renderLive();
  const first = draft.checkpoints.find((c) => c.lat !== null) || { lat: 37.333, lng: -121.89 };
  const made = await createMap(mapEl, config.map, { studio: true, center: first, onPick: (p) => { if (adding) { setAdding(false); add([p]); } } });
  if (!isCurrent()) return made.destroy();
  map = made;
  drawMap();
  map.focus(draft.checkpoints.filter((c) => c.lat !== null));
}
