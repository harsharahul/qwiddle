import { normalizeAnswer } from './text.js';
import { distanceMeters, validCoordinates } from './geo.js';

export const MAX_CHECKPOINTS = 30;
export const MAX_HUNT_BYTES = 32768;
export class InputError extends Error {}

// Drops control characters and the direction overrides that can disguise text.
export const plainText = (v) => v.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();

const object = (v, what) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new InputError(what + ' is not valid.');
  return v;
};
const text = (v, max, what) => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new InputError(what + ' must be text.');
  if (v.length > max) throw new InputError(what + ' is longer than ' + max + ' characters.');
  return plainText(v);
};
const list = (v, max, what) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new InputError(what + ' must be a list.');
  if (v.length > max) throw new InputError(what + ' can have at most ' + max + ' entries.');
  return v;
};
const lines = (v, count, max, what) => list(v, count, what).map((x) => text(x, max, what)).filter(Boolean);

function question(raw, what) {
  const q = object(raw ?? {}, what);
  return {
    prompt: text(q.prompt, 300, what),
    answers: lines(q.answers, 20, 120, what + ' answers'),
    hint: text(q.hint, 300, what + ' hint'),
  };
}

// Returns a clean copy holding only known fields. Incomplete drafts are allowed.
export function cleanHunt(raw) {
  const hunt = object(raw, 'Hunt');
  const ids = new Set();
  const clean = {
    title: text(hunt.title, 80, 'Title'),
    intro: text(hunt.intro, 600, 'Introduction'),
    finale: text(hunt.finale, 600, 'Finish message'),
    checkpoints: list(hunt.checkpoints, MAX_CHECKPOINTS, 'Checkpoints').map((item, i) => {
      const what = 'Checkpoint ' + (i + 1);
      const c = object(item, what);
      const placed = c.lat !== null && c.lat !== undefined && c.lng !== null && c.lng !== undefined;
      if (placed && !validCoordinates(c.lat, c.lng)) throw new InputError(what + ' has coordinates outside the valid range.');
      const radius = c.radius ?? 40;
      if (!Number.isFinite(radius) || radius < 15 || radius > 500) throw new InputError(what + ' needs an unlock radius from 15 to 500 metres.');
      let id = typeof c.id === 'string' && /^[a-z0-9]{1,16}$/.test(c.id) ? c.id : 'c' + (i + 1);
      while (ids.has(id)) id = 'x' + ids.size + Math.floor(Math.random() * 1e6);
      ids.add(id);
      return {
        id,
        name: text(c.name, 80, what + ' name'),
        lat: placed ? c.lat : null,
        lng: placed ? c.lng : null,
        radius,
        clues: lines(c.clues, 6, 500, what + ' clues'),
        puzzle: question(c.puzzle, what + ' clue question'),
        arrival: text(c.arrival, 500, what + ' arrival note'),
        questions: list(c.questions, 8, what + ' questions').map((q) => question(q, what + ' question')),
        success: text(c.success, 500, what + ' success note'),
      };
    }),
  };
  if (new TextEncoder().encode(JSON.stringify(clean)).length > MAX_HUNT_BYTES) throw new InputError('This hunt is too long to save. Shorten some text or remove a checkpoint.');
  return clean;
}

// problems stop a hunt from going live; notes are advice.
export function reviewHunt(hunt) {
  const problems = [];
  const notes = [];
  if (!hunt.title) problems.push('Give the hunt a title.');
  if (!hunt.checkpoints.length) problems.push('Add at least one checkpoint.');
  hunt.checkpoints.forEach((c, i) => {
    const at = 'Checkpoint ' + (i + 1) + ': ';
    if (!c.name) problems.push(at + 'add a name.');
    if (c.lat === null) problems.push(at + 'place it on the map.');
    if (!c.clues.length) problems.push(at + 'write at least one clue.');
    if (!c.questions.length) problems.push(at + 'add at least one on-site question.');
    const ask = (q, what) => {
      if (!q.prompt) problems.push(at + 'write ' + what + '.');
      if (!q.answers.some(normalizeAnswer)) problems.push(at + 'add an accepted answer with letters or numbers for ' + what + '.');
    };
    if (c.puzzle.prompt || c.puzzle.answers.length) ask(c.puzzle, 'the clue question');
    else notes.push(at + 'has no clue question, so its location shows straight away.');
    c.questions.forEach((q, n) => ask(q, 'on-site question ' + (n + 1)));
    if (/\[[^[\]]+\]/.test(JSON.stringify([c.name, ...c.clues, c.arrival, c.success, [c.puzzle, ...c.questions].map((q) => [q.prompt, q.hint, ...q.answers].join(' ')).join(' ')].join(' ')))) {
      problems.push(at + 'replace the [bracketed] template text.');
    }
    const prev = hunt.checkpoints[i - 1];
    if (prev && prev.lat !== null && c.lat !== null) {
      const gap = distanceMeters(prev, c);
      if (gap < prev.radius + c.radius) notes.push(at + 'is only ' + Math.round(gap) + ' m from the one before, so their unlock circles overlap.');
    }
  });
  return { problems, notes };
}
