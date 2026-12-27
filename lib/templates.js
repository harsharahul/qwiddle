// Clue starters for the studio. [Bracketed] text must be replaced before a hunt can go live.
const q = (prompt, answers = ['[accepted answer]'], hint = '') => ({ prompt, answers, hint });
export const clueTemplates = [
  {
    id: 'riddle', name: 'Landmark riddle', about: 'The place describes itself. Good for statues, fountains and towers.',
    clues: ['I have [feature] but I never [action].', 'Find me near [street or area].'],
    puzzle: q('What am I?', ['[landmark type]'], 'Think about [helpful detail].'),
    arrival: 'Walk all the way around it before you answer.',
    questions: [q('What is [visible detail] made of or shaped like?')],
  },
  {
    id: 'sign', name: 'Read the sign', about: 'Players find a word on a permanent sign or name plate.',
    clues: ['Look for the place where people go to [activity].'],
    puzzle: q('What kind of place is it?', ['[type of place]']),
    arrival: 'Find the main sign.',
    questions: [q('What is the [first / last / largest] word on the sign?', ['[word on sign]'], 'It starts with [letter].')],
  },
  {
    id: 'count', name: 'Count it', about: 'Players count something fixed, such as arches or steps.',
    clues: ['[Number clue], all in a row, at [area].'],
    puzzle: q('What will you be counting?', ['[object]']),
    arrival: 'Count from the front. Ignore anything that can be moved.',
    questions: [q('How many [objects] can you see?', ['[7]', '[seven]'], 'More than [low number], fewer than [high number].')],
  },
  {
    id: 'year', name: 'Find the year', about: 'A date on a plaque, cornerstone or monument.',
    clues: ['Someone thought this spot was worth remembering, so they wrote it down in [metal / stone].'],
    puzzle: q('What kind of marker are you looking for?', ['plaque', 'sign', 'marker', 'monument'], 'It is fixed to a wall or a stone.'),
    arrival: 'Read the marker closely.',
    questions: [q('Which year is on the marker?', ['[1950]'], 'It is in the [decade]s.')],
  },
  {
    id: 'look', name: 'Look around', about: 'Players stand at the checkpoint and look for something from there.',
    clues: ['Stand where [two things] meet.'],
    puzzle: q('Which [street or feature] is it?', ['[street or feature]']),
    arrival: 'Face [direction or landmark].',
    questions: [q('What do you see [above / across from] you?', ['[visible thing]'], 'It is [colour or size].')],
  },
  {
    id: 'scramble', name: 'Word scramble', about: 'Rearranged letters spell the next place. Good for younger players.',
    clues: ['Rearrange these letters: [SCRAMBLED LETTERS]'],
    puzzle: q('Which word do they make?', ['[unscrambled word]'], 'It starts with [letter].'),
    arrival: 'You found it. Now look closer.',
    questions: [q('What colour is [visible detail]?', ['[colour]'])],
  },
];
