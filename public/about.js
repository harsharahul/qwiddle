import { h, api, announce } from './ui.js';

export function reportBox(code) {
  const status = h('div', { role: 'status' });
  const reason = h('select', { id: 'report-reason' },
    h('option', { value: 'unsafe' }, 'It leads somewhere unsafe or closed'), h('option', { value: 'private' }, 'It leads to a home or private person'),
    h('option', { value: 'offensive' }, 'It is offensive or harassing'), h('option', { value: 'other' }, 'Something else'));
  const note = h('textarea', { id: 'report-note', rows: '2', maxlength: '300' });
  const button = h('button', { class: 'btn small' }, 'Send report');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    button.disabled = true;
    try {
      await api('hunts/' + code + '/report', { method: 'POST', body: { reason: reason.value, note: note.value } });
      form.replaceChildren(h('p', { class: 'note' }, 'Report sent. The site owner will look at this hunt.'));
      announce('Report sent');
    } catch (error) {
      button.disabled = false;
      status.replaceChildren(h('p', { class: 'feedback bad' }, error.message));
    }
  } }, h('label', { for: 'report-reason', class: 'label' }, 'What is wrong?'), reason, h('label', { for: 'report-note', class: 'label' }, 'Anything to add? (optional)'), note, status, button);
  return h('details', { class: 'found' }, h('summary', {}, 'Report this hunt'), form);
}

export function showAbout(root) {
  document.title = 'Privacy and safety, Qwiddle';
  const part = (title, ...items) => h('section', {}, h('h2', {}, title), h('ul', {}, items.map((i) => h('li', {}, i))));
  root.replaceChildren(h('div', { class: 'page' }, h('main', { class: 'page-body' },
    h('a', { class: 'wordmark', href: '#/' }, 'Qwiddle'), h('h1', { tabindex: '-1' }, 'Privacy and safety'),
    part('Playing safely',
      'Hunts are written by other people. This site does not check them before you play.',
      'Stay on public ground, watch for traffic, and skip any stop that is closed or feels unsafe.',
      'Children should play with an adult.',
      'Use "Report this hunt" on the start card or under Game options if something is wrong.'),
    part('What this site keeps',
      'The name you type and your progress. The organizer can see both. Do not use your full name.',
      'Games are deleted after 30 days without play, or after 2 days if you never solve the first clue.',
      'Your network address and rough country when you start a game, create a hunt, send a report or reach a limit. The site owner uses these to stop abuse. They are deleted after 7 days, unless the owner has blocked or trusted that address.',
      'Hunts and their text, until the organizer or the site owner deletes them. Hunts that never go live are deleted after 30 days without changes.'),
    part('What it does not keep',
      'Your location. When you tap the button, your position is compared with the stop and then discarded.',
      'There are no accounts, ads or tracking cookies for players.'),
    part('Who else sees something',
      'Your browser loads the map library from unpkg, fonts from Google Fonts, and map pictures from the tile provider. They see your network address, and the tile provider sees which area you look at.',
      'The hosting provider and its network handle every request to this site.'),
    h('p', {}, h('a', { class: 'btn', href: '#/' }, 'Go home')))));
  root.querySelector('h1').focus({ preventScroll: true });
}
