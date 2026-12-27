// Answers match when they are equal after case, accents, punctuation, spacing
// and a leading article are ignored. There is no fuzzy matching.
export function normalizeAnswer(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2018\u2019]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) (?=.)/, '');
}

export function answerMatches(given, accepted) {
  const answer = normalizeAnswer(given);
  return answer !== '' && accepted.some((a) => normalizeAnswer(a) === answer);
}
