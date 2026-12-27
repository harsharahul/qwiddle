import { h, api, store, announce } from './ui.js';
import { createMap } from './map.js';
import { showPlay } from './play.js';
import { showStudio } from './studio.js';
import { showAbout } from './about.js';

// AGPL-3.0 asks sites to offer visitors the source they run. If you host a
// modified version, point this at your own repository.
const SOURCE = 'https://github.com/harsharahul/qwiddle';
const root = document.getElementById('app');
let config;
let leave = () => {};
let visit = 0;

const sheetPadding = (sheet) => () => {
  const box = sheet.getBoundingClientRect();
  return innerWidth >= 800 ? { left: box.right } : { bottom: Math.min(box.height, innerHeight * 0.6) };
};

async function route() {
  const turn = ++visit;
  leave();
  leave = () => {};
  const [, page, id, key] = location.hash.split('/');
  root.replaceChildren(h('p', { class: 'boot' }, 'Loading the map\u2026'));
  try {
    // These two work even while the site is closed.
    if (page === 'about') return showAbout(root);
    if (page === 'admin') return await (await import('./admin.js')).showAdmin({ root, isCurrent: () => turn === visit, onLeave: (fn) => { leave = fn; } });
    config = await api('config');
    if (turn !== visit) return;
    const code = (id || '').toUpperCase();
    const context = { root, config, sheetPadding, isCurrent: () => turn === visit, onLeave: (fn) => { leave = fn; } };
    if ((page === 'play' || page === 'practice') && code) await showPlay(context, code, page === 'practice');
    else if (page === 'studio' && code) await showStudio(context, code, key);
    else await showHome(context);
  } catch (error) {
    if (turn !== visit) return;
    console.error(error);
    document.title = 'Problem loading, Qwiddle';
    root.replaceChildren(h('main', { class: 'message' },
      h('h1', { tabindex: '-1' }, error.status === 503 ? 'Closed for now' : 'This page did not open'), h('p', {}, error.message),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: route }, 'Try again'), h('a', { class: 'btn', href: '#/' }, 'Go home'))));
    announce(error.message);
  }
}

async function showHome({ config, onLeave, isCurrent }) {
  document.title = 'Qwiddle treasure hunts';
  const mapEl = h('div', { class: 'map' });
  const problem = h('p', { class: 'feedback bad', hidden: true });
  const fail = (message) => { problem.hidden = false; problem.textContent = message; announce(message); };
  const code = h('input', { id: 'code', autocomplete: 'off', autocapitalize: 'characters', maxlength: '8', placeholder: 'ABC234', required: true });
  const create = (from) => async (e) => {
    const button = e.currentTarget;
    button.disabled = true;
    try {
      const made = await api('hunts', { method: 'POST', body: { from } });
      store.set('key:' + made.id, made.key);
      store.set('hunts', [{ id: made.id, title: from === 'sample' ? 'My South Bay hunt' : 'Untitled hunt' }, ...(store.get('hunts') || [])]);
      location.hash = '#/studio/' + made.id;
    } catch (error) { fail(error.message); button.disabled = false; }
  };
  const mine = store.get('hunts') || [];
  const games = store.get('games') || [];
  const sheet = h('main', { class: 'sheet home' },
    h('p', { class: 'wordmark' }, 'Qwiddle'),
    h('h1', {}, 'Solve the clue, walk to the spot, unlock the next one'),
    h('form', { onsubmit: async (e) => {
      e.preventDefault();
      problem.hidden = true;
      const value = code.value.trim().toUpperCase();
      try { await api('hunts/' + encodeURIComponent(value)); location.hash = '#/play/' + value; } catch (error) { fail(error.message); }
    } },
      h('label', { for: 'code', class: 'label' }, 'Hunt code'),
      h('div', { class: 'inline' }, code, h('button', { class: 'btn primary' }, 'Join hunt'))),
    problem,
    games.length > 0 && h('section', {}, h('h2', {}, 'Keep playing'),
      h('ul', { class: 'links' }, games.map((g) => h('li', {}, h('a', { href: (g.practice ? '#/practice/' : '#/play/') + g.id }, g.title, g.practice && ' (practice)'))))),
    h('section', { class: 'sample' },
      h('h2', {}, 'Try the South Bay draft'),
      h('p', {}, 'Three stops in downtown San José. Unverified: nobody has checked the signs, access or map positions on site.'),
      h('a', { class: 'btn', href: '#/practice/' + config.sampleId }, 'Practise from anywhere'), ' ',
      h('a', { class: 'btn', href: '#/play/' + config.sampleId }, 'Play on location')),
    h('section', {}, h('h2', {}, 'Make your own'),
      mine.length > 0 && h('ul', { class: 'links' }, mine.map((m) => h('li', {}, h('a', { href: '#/studio/' + m.id }, m.title || 'Untitled hunt'), ' ', h('span', { class: 'help' }, m.id)))),
      config.newHunts ? h('div', { class: 'actions' },
        h('button', { class: 'btn', onclick: create('blank') }, 'Start a blank hunt'),
        h('button', { class: 'btn', onclick: create('sample') }, 'Copy the South Bay draft')) : h('p', {}, 'New hunts are paused for now. Existing hunts still work.')),
    h('p', { class: 'help' }, h('a', { href: '#/about' }, 'Privacy and safety'), '. Free software under AGPL-3.0: ', h('a', { href: SOURCE }, 'get the source code'), '.'));
  root.replaceChildren(mapEl, sheet);
  const center = { lat: 37.333, lng: -121.89 };
  const map = await createMap(mapEl, config.map, { center, padding: sheetPadding(sheet) });
  if (!isCurrent()) return map.destroy();
  onLeave(() => map.destroy());
  map.focus([center], 15.6);
}

addEventListener('hashchange', route);
route();
