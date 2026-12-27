import test from 'node:test';
import assert from 'node:assert/strict';
import { answerMatches, normalizeAnswer } from '../lib/text.js';
import { checkFix, distanceMeters } from '../lib/geo.js';
import { cleanHunt, reviewHunt } from '../lib/schema.js';
import { arrive, newGame, playerView, stepId, submitAnswer, PAUSE_MS } from '../lib/game.js';
import { sampleHunt } from '../lib/sample.js';
import { clueTemplates } from '../lib/templates.js';

const hunt = cleanHunt(sampleHunt);
const at = (c, extra = {}) => ({ lat: c.lat, lng: c.lng, accuracy: 10, ageMs: 500, ...extra });
const say = (s, text, now = 1000) => submitAnswer(hunt, s, stepId(s), text, now);

test('answers ignore case, accents, punctuation, spacing and a leading article', () => {
  assert.ok(answerMatches('  the PLAZA de Cesar-Chavez! ', ['Plaza de César Chávez']));
  assert.ok(answerMatches('san jose\u0301', ['San José']));
  assert.ok(answerMatches('O’Brien', ["O'Brien"]));
  assert.equal(normalizeAnswer('The'), 'the');
});
test('the sample accepts the plaza name before and after its 2026 renaming', () => {
  const { answers } = hunt.checkpoints[0].questions[0];
  for (const name of ['Plaza de San Jose', 'plaza de cesar chavez']) assert.ok(answerMatches(name, answers));
});
test('wrong, partial, empty and symbol-only answers fail', () => {
  for (const bad of ['Nevada', 'Calif', '', '   ', '!!!', null, undefined]) assert.equal(answerMatches(bad, ['California', '!!!']), false);
});
test('answers in other scripts keep their letters', () => {
  assert.ok(answerMatches('東京', ['東京']));
  assert.equal(answerMatches('कि', ['का']), false);
});

const target = { lat: 37.33344, lng: -121.88967, radius: 25 };
const north = (m) => target.lat + m / 111195;
test('distance is close to a known value', () => {
  assert.ok(Math.abs(distanceMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 111195) < 5);
  assert.ok(distanceMeters({ lat: 0, lng: 179.9999 }, { lat: 0, lng: -179.9999 }) < 30);
});
test('radius edge includes a capped accuracy allowance', () => {
  assert.equal(checkFix(at(target, { lat: north(34) }), target).ok, true);
  assert.equal(checkFix(at(target, { lat: north(36) }), target).reason, 'far');
  assert.equal(checkFix(at(target, { lat: north(44), accuracy: 95 }), target).ok, true);
  assert.equal(checkFix(at(target, { lat: north(46), accuracy: 95 }), target).reason, 'far');
});
test('poor, old and malformed fixes are refused even at the right spot', () => {
  assert.equal(checkFix(at(target, { accuracy: 101 }), target).reason, 'inaccurate');
  assert.equal(checkFix(at(target, { ageMs: 30001 }), target).reason, 'stale');
  for (const bad of [null, {}, at(target, { lat: '37.3' }), at(target, { lat: 91 }), at(target, { accuracy: -1 }), at(target, { accuracy: NaN }), at(target, { ageMs: undefined })]) {
    assert.equal(checkFix(bad, target).reason, 'invalid');
  }
});

test('the whole hunt unlocks one step at a time', () => {
  let s = newGame(hunt, 1000);
  const replies = [['park', 'Cesar Chavez'], ['palms', 'california'], ['museum', 'San Jose']];
  hunt.checkpoints.forEach((c, i) => {
    assert.deepEqual([s.index, s.phase], [i, 'clue']);
    let r = say(s, replies[i][0]);
    assert.equal(r.result.outcome, 'revealed');
    s = arrive(hunt, r.state, stepId(r.state), at(c), false).state;
    assert.equal(s.phase, 'onsite');
    r = say(s, replies[i][1], 61000);
    s = r.state;
    assert.equal(r.result.outcome, i === 2 ? 'finished' : 'completed');
  });
  const view = playerView(hunt, s, 99000);
  assert.equal(view.phase, 'done');
  assert.equal(view.elapsedMs, 60000);
  assert.equal(view.completed.length, 3);
});
test('players never receive answers, future stops or an unsolved location', () => {
  const s = newGame(hunt, 0);
  const seen = JSON.stringify(playerView(hunt, s, 0));
  for (const secret of ['answers', 'Circle of Palms', 'Museum', '37.33216', 'Plaza de', hunt.checkpoints[0].puzzle.hint]) assert.ok(!seen.includes(secret), secret);
  const solved = say(s, 'park').state;
  const view = playerView(hunt, solved, 0);
  assert.equal(view.location.lat, 37.33216);
  assert.ok(!JSON.stringify(view).includes('name of this plaza'), 'on-site question waits for arrival');
  assert.ok(!JSON.stringify(view).includes('César'), 'name waits for completion');
});
test('steps cannot be skipped or replayed', () => {
  const s = newGame(hunt, 0);
  assert.equal(arrive(hunt, s, stepId(s), at(hunt.checkpoints[0]), false).result.outcome, 'moved-on');
  const solved = say(s, 'park').state;
  assert.equal(submitAnswer(hunt, solved, stepId(s), 'park', 0).result.outcome, 'moved-on');
  assert.equal(say(solved, 'Cesar Chavez').state, solved);
});
test('pretend location works only in practice', () => {
  const s = say(newGame(hunt, 0), 'park').state;
  assert.equal(arrive(hunt, s, stepId(s), { pretend: true }, false).result.outcome, 'invalid');
  assert.equal(arrive(hunt, s, stepId(s), { pretend: true }, true).result.outcome, 'arrived');
});
test('hint after two misses, pause after five, then play continues', () => {
  let s = newGame(hunt, 0);
  for (let i = 0; i < 2; i++) s = say(s, 'nope').state;
  assert.ok(playerView(hunt, s, 1000).question.hint);
  for (let i = 0; i < 2; i++) s = say(s, 'nope').state;
  const fifth = say(s, 'nope');
  assert.equal(fifth.result.outcome, 'paused');
  assert.equal(say(fifth.state, 'park', 1001).result.outcome, 'paused');
  assert.equal(say(fifth.state, 'park', 1000 + PAUSE_MS).result.outcome, 'revealed');
});
test('several on-site questions run in order, and a missing clue question reveals the spot', () => {
  const two = structuredClone(hunt);
  two.checkpoints = [two.checkpoints[0]];
  two.checkpoints[0].puzzle = { prompt: '', answers: [], hint: '' };
  two.checkpoints[0].questions.push({ prompt: 'Second?', answers: ['2'], hint: '' });
  let s = newGame(two, 0);
  assert.equal(s.phase, 'travel');
  s = arrive(two, s, stepId(s), at(two.checkpoints[0]), false).state;
  let r = submitAnswer(two, s, stepId(s), 'cesar chavez', 5);
  assert.equal(r.result.outcome, 'correct');
  assert.equal(playerView(two, r.state, 5).question.number, 2);
  r = submitAnswer(two, r.state, stepId(r.state), '2', 9);
  assert.equal(r.result.outcome, 'finished');
});

test('sample is publishable and every template is held back until filled in', () => {
  assert.deepEqual(reviewHunt(hunt).problems, []);
  for (const t of clueTemplates) {
    const draft = cleanHunt({ title: 'T', checkpoints: [{ name: 'A', lat: 1, lng: 1, ...t }] });
    assert.ok(reviewHunt(draft).problems.some((p) => p.includes('[bracketed]')), t.id);
  }
});
test('unsafe or oversized input is rejected and unknown fields are dropped', () => {
  assert.throws(() => cleanHunt(null));
  assert.throws(() => cleanHunt({ title: 'x'.repeat(81) }));
  assert.throws(() => cleanHunt({ checkpoints: Array(31).fill({}) }));
  assert.throws(() => cleanHunt({ checkpoints: [{ lat: 200, lng: 0 }] }));
  assert.throws(() => cleanHunt({ checkpoints: [{ radius: 5 }] }));
  assert.equal(cleanHunt({ admin: true }).admin, undefined);
  assert.ok(reviewHunt(cleanHunt({ title: 'Empty' })).problems.length);
});
