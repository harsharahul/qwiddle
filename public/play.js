import { h, api, store, announce } from './ui.js';
import { createMap, token } from './map.js';
import { locate, locationMessage } from './locate.js';
import { reportBox } from './about.js';

const minutes = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; };

export async function showPlay({ root, config, sheetPadding, onLeave, isCurrent }, code, practice) {
  const runKey = 'run:' + code + (practice ? ':practice' : '');
  const huntKey = store.get('key:' + code) || '';
  let runToken = store.get(runKey);
  let view = null;
  let hunt = null;
  if (runToken) {
    try { view = (await api('run', { headers: { 'x-run-token': runToken } })).view; }
    catch (error) { if (error.status !== 404) throw error; forget(); }
  }
  if (!view) {
    if (practice && code !== config.sampleId) {
      const own = await api('studio/' + code, { headers: { 'x-hunt-key': huntKey } });
      const first = own.draft.checkpoints.find((c) => c.lat !== null) || { lat: 37.333, lng: -121.89 };
      hunt = { title: own.draft.title, intro: own.draft.intro, total: own.draft.checkpoints.length, area: { lat: first.lat, lng: first.lng } };
    } else hunt = await api('hunts/' + code);
  }
  if (!isCurrent()) return;

  const mapEl = h('div', { class: 'map' });
  const body = h('div', { class: 'sheet-body' });
  const toggle = h('button', { type: 'button', class: 'sheet-toggle', 'aria-expanded': 'true', onclick: () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Show more map' : 'Show the card';
    sheet.classList.toggle('closed', !open);
    look();
  } }, 'Show more map');
  const sheet = h('main', { class: 'sheet' }, toggle, body);
  root.replaceChildren(mapEl, h('a', { class: 'home-link', href: '#/' }, 'Qwiddle'), sheet);

  let map = null;
  let timer = null;
  let you = null;
  let busy = false;
  onLeave(() => { clearInterval(timer); map?.destroy(); });

  function forget() {
    store.remove(runKey);
    store.set('games', (store.get('games') || []).filter((g) => g.id !== code || g.practice !== practice));
    runToken = null;
  }
  function look() {
    if (!map) return;
    if (!view) return map.focus([hunt.area], 15);
    const points = [...view.completed.map(({ lat, lng }) => ({ lat, lng }))];
    if (view.phase === 'done') return map.focus(points);
    if (view.location) return map.focus(you && you.near ? [view.location, you] : [view.location], 17);
    map.focus(points.length ? [points.at(-1)] : [view.area], points.length ? 16.6 : 15);
  }
  function drawMap() {
    if (!map) return;
    const items = (view?.completed || []).map((c, i) => ({ kind: 'done', label: '✓', title: 'Completed stop ' + (i + 1) + ': ' + c.name, lat: c.lat, lng: c.lng }));
    const areas = [];
    if (view?.location) {
      items.push({ kind: 'current', label: String(view.index + 1), title: 'Current stop ' + (view.index + 1), lat: view.location.lat, lng: view.location.lng });
      areas.push(view.location);
    }
    if (you) {
      items.push({ kind: 'you', label: '', title: 'Your reported position', lat: you.lat, lng: you.lng });
      areas.push({ lat: you.lat, lng: you.lng, radius: Math.max(3, you.accuracy), you: true });
    }
    map.setMarkers(items);
    map.setAreas(areas);
    look();
  }

  function trail() {
    const stops = Array.from({ length: view.total }, (_, i) => {
      const kind = i < view.index ? 'done' : i === view.index ? 'current' : 'locked';
      const words = { done: 'completed', current: 'current', locked: 'locked' }[kind];
      return h('li', { class: kind, 'aria-current': kind === 'current' ? 'step' : null },
        h('span', { 'aria-hidden': 'true' }, token(kind, kind === 'done' ? '✓' : String(i + 1))),
        h('span', { class: 'sr' }, 'Stop ' + (i + 1) + ', ' + words));
    });
    return h('ol', { class: 'trail', 'aria-label': 'Progress' }, stops);
  }

  function render(children, { focus = true } = {}) {
    clearInterval(timer);
    body.replaceChildren(...children.flat().filter(Boolean));
    body.scrollTop = 0;
    if (focus) body.querySelector('h1')?.focus({ preventScroll: true });
    drawMap();
  }

  function showStart() {
    document.title = hunt.title + ', Qwiddle';
    const problem = h('p', { class: 'feedback bad', hidden: true });
    const name = h('input', { id: 'nickname', maxlength: '30', autocomplete: 'nickname', value: store.get('nickname') || '' });
    const start = h('button', { class: 'btn primary' }, practice ? 'Start practice' : 'Start hunt');
    render([
      h('h1', { tabindex: '-1' }, hunt.title),
      hunt.intro && h('p', {}, hunt.intro),
      h('p', {}, hunt.total === 1 ? 'One stop.' : hunt.total + ' stops, unlocked one at a time.'),
      !practice && code !== config.sampleId && h('p', { class: 'note' }, 'Someone else wrote this hunt and this site has not checked it. Stay on public ground, and leave if a place feels unsafe.'),
      practice && h('p', { class: 'note' }, 'Practice lets you pretend to be at each stop, so you can run through the hunt from home.'),
      h('form', { onsubmit: async (e) => {
        e.preventDefault();
        start.disabled = true;
        try {
          store.set('nickname', name.value.trim());
          const made = await api('runs', { method: 'POST', headers: { 'x-hunt-key': huntKey }, body: { hunt: code, nickname: name.value, practice } });
          runToken = made.token;
          store.set(runKey, runToken);
          store.set('games', [{ id: code, practice, title: hunt.title }, ...(store.get('games') || []).filter((g) => g.id !== code || g.practice !== practice)]);
          update(made.view);
        } catch (error) {
          start.disabled = false;
          problem.hidden = false;
          problem.textContent = [error.message, ...(error.data?.review?.problems || [])].join(' ');
          announce(problem.textContent);
        }
      } },
        h('label', { for: 'nickname', class: 'label' }, 'Your name or team'), name,
        h('p', { class: 'help' }, 'The organizer sees this name and how far you got, so do not use your full name. Positions are checked and then thrown away. ', h('a', { href: '#/about' }, 'Privacy and safety')),
        problem, start),
      !practice && reportBox(code),
    ], { focus: false });
  }

  async function send(action, payload) {
    const reply = await api('run/' + action, { method: 'POST', headers: { 'x-run-token': runToken }, body: { step: view.step, ...payload } });
    return reply;
  }
  function update(next, headline) {
    const moved = !view || view.step !== next.step;
    view = next;
    if (view.phase !== 'travel') you = null;
    showGame(headline);
    if (moved && headline) announce(headline);
  }

  function questionForm(label) {
    const q = view.question;
    const input = h('input', { id: 'answer', maxlength: '200', autocomplete: 'off', required: true, 'aria-describedby': 'feedback' });
    const button = h('button', { class: 'btn primary' }, 'Check answer');
    const feedback = h('p', { id: 'feedback', class: 'feedback', hidden: true });
    const tell = (message) => { feedback.hidden = false; feedback.className = 'feedback bad'; feedback.textContent = message; announce(message); };
    const hintBox = h('div', {}, q.hint && h('p', { class: 'note' }, 'Hint: ' + q.hint));
    const pause = (ms) => {
      const until = Date.now() + ms;
      button.disabled = true;
      const tick = () => {
        const left = Math.ceil((until - Date.now()) / 1000);
        if (left <= 0) { clearInterval(timer); button.disabled = false; button.textContent = 'Check answer'; return; }
        button.textContent = 'Try again in ' + left + ' s';
      };
      clearInterval(timer);
      timer = setInterval(tick, 500);
      tick();
    };
    const form = h('form', { class: 'question', onsubmit: async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      button.disabled = true;
      let waiting = false;
      try {
        const { result, view: next } = await send('answer', { answer: input.value });
        if (result.outcome === 'wrong' || result.outcome === 'paused') {
          view = next;
          hintBox.replaceChildren(...(next.question.hint ? [h('p', { class: 'note' }, 'Hint: ' + next.question.hint)] : []));
          tell(result.outcome === 'paused' ? 'Several misses in a row. Take a short break and look again.' : 'Not that one. Check the clue and try another answer.');
          if (result.outcome === 'paused') { waiting = true; pause(next.pauseMs); }
          input.select();
        } else {
          const last = next.completed.at(-1);
          update(next, {
            revealed: 'Clue solved. The next location is on the map.',
            correct: 'Correct. Next question.',
            completed: last && last.name + ' is complete.',
            finished: last && last.name + ' is complete.',
          }[result.outcome]);
        }
      } catch (error) { tell(error.message); }
      busy = false;
      if (!waiting) button.disabled = false;
    } },
      h('label', { for: 'answer', class: 'prompt' }, q.of > 1 && h('span', { class: 'help' }, 'Question ' + q.number + ' of ' + q.of), q.prompt),
      hintBox, h('div', { class: 'inline' }, input, button), feedback, label && h('p', { class: 'help' }, label));
    if (view.pauseMs > 0) setTimeout(() => { if (form.isConnected) pause(view.pauseMs); });
    return form;
  }

  function arrivalCheck() {
    const status = h('div', { class: 'feedback', hidden: true });
    const button = h('button', { type: 'button', class: 'btn primary wide' }, 'I’m here, check my location');
    const tell = (code, detail) => {
      const [title, text] = locationMessage(code, detail);
      status.hidden = false;
      status.className = 'feedback bad';
      status.replaceChildren(h('strong', {}, title), h('p', {}, text));
      announce(title + '. ' + text);
      button.textContent = 'Check again';
    };
    const attempt = async (getFix) => {
      if (busy) return;
      busy = true;
      button.disabled = true;
      status.hidden = false;
      status.className = 'feedback';
      status.replaceChildren('Finding your position\u2026 If your browser asks, allow location.');
      const here = view.step;
      try {
        const found = await getFix();
        if (!isCurrent() || view.step !== here) return;
        if (!found.ok) tell(found.code);
        else {
          const { result, view: next } = await send('arrive', { fix: found.fix });
          if (!isCurrent()) return;
          if (result.outcome === 'arrived') update(next, 'You made it. Now look around.');
          else if (result.outcome === 'moved-on') update(next);
          else {
            you = Number.isFinite(found.fix.lat) ? { ...found.fix, near: result.outcome !== 'far' || result.distance < 3000 } : null;
            drawMap();
            tell(result.outcome, result);
          }
        }
      } catch (error) {
        status.className = 'feedback bad';
        status.replaceChildren(error.message);
        announce(error.message);
      } finally { busy = false; button.disabled = false; }
    };
    button.addEventListener('click', () => attempt(() => locate()));
    const { lat, lng } = view.location;
    return h('div', { class: 'arrive' }, button, status,
      practice && h('button', { type: 'button', class: 'btn wide', onclick: () => attempt(async () => ({ ok: true, fix: { pretend: true } })) }, 'Pretend I’m there (practice)'),
      h('p', {}, h('a', { href: 'https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=' + lat + ',' + lng, target: '_blank', rel: 'noopener noreferrer' }, 'Walking directions in Google Maps')),
      h('p', { class: 'help' }, 'Your browser reports where you are when you tap the button. That can be wrong or faked, so it runs the game and does not prove anyone was here. Watch for traffic and stay on public ground.'));
  }

  function showGame(headline) {
    document.title = view.title + ', Qwiddle';
    const last = view.completed.at(-1);
    const justFinishedStop = last && view.phase !== 'onsite' && view.phase !== 'done' && headline && headline.startsWith(last.name);
    const banner = headline && h('div', { class: 'banner' }, h('strong', {}, headline), justFinishedStop && last.success && h('p', {}, last.success));
    const clues = h('ul', { class: 'clues' }, (view.clues || []).map((c) => h('li', {}, c)));
    const found = view.completed.length > 0 && h('details', { class: 'found' }, h('summary', {}, 'Stops you have completed'),
      h('ol', {}, view.completed.map((c) => h('li', {}, h('strong', {}, c.name), c.success && h('p', {}, c.success)))));
    const again = h('button', { type: 'button', class: 'btn', onclick: () => { forget(); location.reload(); } }, view.phase === 'done' ? 'Play again from the start' : 'Restart from the first clue');
    const footer = h('details', { class: 'found' }, h('summary', {}, 'Game options'), h('p', { class: 'help' }, 'Restarting begins a new game for ' + view.nickname + '. This one cannot be reopened.'), again, !practice && reportBox(code));
    const head = [practice && h('p', { class: 'practice' }, 'Practice game'), trail(), banner];
    const title = (text) => h('h1', { tabindex: '-1' }, text);
    const stop = 'Stop ' + (view.index + 1);
    if (view.phase === 'clue') {
      render([head, title(stop + ': work out the clue'), view.intro && h('p', {}, view.intro), clues, questionForm('A right answer puts the location on your map.'), found, footer]);
    } else if (view.phase === 'travel') {
      render([head, title(stop + ': go to the marker'), h('p', {}, 'Get inside the dashed circle, about ' + view.location.radius + ' m around the marker. The questions open there.'), arrivalCheck(), clues, found, footer]);
    } else if (view.phase === 'onsite') {
      render([head, title(stop + ': look around'), view.arrival && h('p', { class: 'arrival' }, view.arrival), questionForm(), found, footer]);
    } else {
      sheet.classList.add('finished');
      render([head, title('You finished ' + view.title), h('p', {}, view.nickname + ' completed ' + (view.total === 1 ? 'the only stop' : 'all ' + view.total + ' stops') + ' in ' + minutes(view.elapsedMs) + '.'),
        view.finale && h('p', { class: 'arrival' }, view.finale),
        h('ol', { class: 'finish-list' }, view.completed.map((c) => h('li', {}, token('done', '✓'), h('div', {}, h('strong', {}, c.name), c.success && h('p', {}, c.success))))),
        h('div', { class: 'actions' }, again, h('a', { class: 'btn', href: '#/' }, 'Find another hunt'))]);
    }
  }

  if (view) showGame(); else showStart();
  const made = await createMap(mapEl, config.map, { center: view ? view.location || view.completed.at(-1) || view.area : hunt.area, padding: sheetPadding(sheet) });
  if (!isCurrent()) return made.destroy();
  map = made;
  drawMap();
}
