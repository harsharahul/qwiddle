import { answerMatches } from './text.js';
import { checkFix } from './geo.js';

export const MISSES_BEFORE_HINT = 2;
export const MISSES_BEFORE_PAUSE = 5;
export const PAUSE_MS = 30000;

const hasPuzzle = (c) => Boolean(c.puzzle.prompt);
const enter = (hunt, index) => ({
  index,
  phase: index >= hunt.checkpoints.length ? 'done' : hasPuzzle(hunt.checkpoints[index]) ? 'clue' : 'travel',
  question: 0,
  misses: 0,
  pausedUntil: 0,
});

export const newGame = (hunt, now) => ({ ...enter(hunt, 0), startedAt: now, finishedAt: null });
export const stepId = (s) => s.index + ':' + s.phase + ':' + s.question;

const currentQuestion = (hunt, s) => {
  const c = hunt.checkpoints[s.index];
  if (s.phase === 'clue') return c.puzzle;
  if (s.phase === 'onsite') return c.questions[s.question];
  return null;
};

// The only shape players ever receive. Later checkpoints appear as a count,
// the current location only once its clue is solved, and answers never.
export function playerView(hunt, s, now) {
  const view = {
    title: hunt.title,
    intro: s.index === 0 ? hunt.intro : '',
    total: hunt.checkpoints.length,
    index: s.index,
    phase: s.phase,
    step: stepId(s),
    completed: hunt.checkpoints.slice(0, s.index).map((c) => ({ name: c.name, lat: c.lat, lng: c.lng, success: c.success })),
    area: startArea(hunt),
  };
  if (s.phase === 'done') {
    return { ...view, finale: hunt.finale, elapsedMs: s.finishedAt - s.startedAt };
  }
  const c = hunt.checkpoints[s.index];
  view.clues = c.clues;
  if (s.phase !== 'clue') view.location = { lat: c.lat, lng: c.lng, radius: c.radius };
  if (s.phase === 'onsite') view.arrival = c.arrival;
  const q = currentQuestion(hunt, s);
  if (q) {
    view.question = {
      prompt: q.prompt,
      number: s.phase === 'onsite' ? s.question + 1 : 1,
      of: s.phase === 'onsite' ? c.questions.length : 1,
      hint: s.misses >= MISSES_BEFORE_HINT ? q.hint : '',
    };
    view.pauseMs = Math.max(0, s.pausedUntil - now);
  }
  return view;
}

// Rounded to roughly a kilometre so the opening map shows a district, not the spot.
export function startArea(hunt) {
  const c = hunt.checkpoints[0];
  return { lat: Math.round(c.lat * 100) / 100, lng: Math.round(c.lng * 100) / 100 };
}

export function submitAnswer(hunt, s, step, given, now) {
  const q = currentQuestion(hunt, s);
  if (!q || step !== stepId(s)) return { state: s, result: { outcome: 'moved-on' } };
  if (now < s.pausedUntil) return { state: s, result: { outcome: 'paused' } };
  if (!answerMatches(given, q.answers)) {
    const misses = s.misses + 1;
    const paused = misses % MISSES_BEFORE_PAUSE === 0;
    return { state: { ...s, misses, pausedUntil: paused ? now + PAUSE_MS : 0 }, result: { outcome: paused ? 'paused' : 'wrong' } };
  }
  const base = { ...s, misses: 0, pausedUntil: 0 };
  if (s.phase === 'clue') return { state: { ...base, phase: 'travel' }, result: { outcome: 'revealed' } };
  if (s.question + 1 < hunt.checkpoints[s.index].questions.length) {
    return { state: { ...base, question: s.question + 1 }, result: { outcome: 'correct' } };
  }
  const next = { ...base, ...enter(hunt, s.index + 1) };
  if (next.phase === 'done') next.finishedAt = now;
  return { state: next, result: { outcome: next.phase === 'done' ? 'finished' : 'completed' } };
}

// practice is decided by the server from the stored run, never by the request.
export function arrive(hunt, s, step, fix, practice) {
  if (s.phase !== 'travel' || step !== stepId(s)) return { state: s, result: { outcome: 'moved-on' } };
  const check = practice && fix?.pretend === true ? { ok: true, distance: 0 } : checkFix(fix, hunt.checkpoints[s.index]);
  if (!check.ok) return { state: s, result: { outcome: check.reason, distance: check.distance, accuracy: check.accuracy } };
  return { state: { ...s, phase: 'onsite', question: 0, misses: 0, pausedUntil: 0 }, result: { outcome: 'arrived' } };
}
