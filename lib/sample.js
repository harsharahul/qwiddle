// Draft content. Coordinates come from OpenStreetMap search results and the
// questions from public descriptions. Nobody has walked this route to check it.
// The city renamed the plaza in October 2026, so old and new names both count.
export const SAMPLE_ID = 'SOUTHBAY';
export const SAMPLE_VERSION = 1;
export const sampleHunt = {
  title: 'South Bay draft: downtown San José',
  intro: 'Three stops, a few minutes apart on foot. This is an unverified draft: signs, access and map positions have not been checked on site.',
  finale: 'You went from a plaza to a ring of palms to a museum. That is the whole draft route.',
  checkpoints: [
    {
      id: 'plaza', name: 'Plaza de San José (formerly Plaza de César Chávez)', lat: 37.33216, lng: -121.8896, radius: 60,
      clues: ['I am a long green island in the middle of downtown San José.', 'Market Street splits in two to get around me. People come to me for shade, fountains and festivals.'],
      puzzle: { prompt: 'What kind of place are you looking for?', answers: ['park', 'plaza', 'square', 'city park', 'public park', 'town square', 'green'], hint: 'Grass, benches, trees, open to everyone.' },
      arrival: 'Look for a sign that names this place.',
      questions: [{ prompt: 'What is the name of this plaza?', answers: ['Plaza de San José', 'San Jose Plaza', 'Plaza de César Chávez', 'Plaza de Cesar Chavez Park', 'Cesar Chavez Plaza', 'Cesar Chavez Park', 'Cesar Chavez'], hint: 'It was renamed in late 2026. The old name and the new one both count.' }],
      success: 'Named it. The next stop is close enough to spot from the north end.',
    },
    {
      id: 'palms', name: 'Circle of Palms', lat: 37.33344, lng: -121.88967, radius: 25,
      clues: ['Head north from the plaza. Tall, thin trunks stand in a ring, as if holding a meeting.'],
      puzzle: { prompt: 'What kind of tree makes the ring?', answers: ['palm', 'palms', 'palm tree', 'palm trees', 'fan palm', 'fan palms'], hint: 'You would also find them on a beach postcard.' },
      arrival: 'Stand inside the ring and look down.',
      questions: [{ prompt: 'Which state’s seal is set in the pavement?', answers: ['California', 'State of California', 'CA', 'California state'], hint: 'You are standing in it.' }],
      success: 'That is the one. One short walk left.',
    },
    {
      id: 'museum', name: 'San José Museum of Art', lat: 37.33367, lng: -121.89004, radius: 25,
      clues: ['Right beside the palms, an old stone post office sits next to a modern wing.', 'It stopped handling letters long ago. Now people come to look at the walls.'],
      puzzle: { prompt: 'What kind of place is it today?', answers: ['museum', 'art museum', 'museum of art', 'gallery', 'art gallery'], hint: 'Paintings, sculpture, a ticket desk.' },
      arrival: 'You can answer from outside. Find the name on the building.',
      questions: [{ prompt: 'Which city is named in the museum’s title?', answers: ['San José', 'San Jose, California', 'San Jose CA', 'City of San Jose'], hint: 'You have been walking in it all along.' }],
      success: 'Last answer, last stop.',
    },
  ],
};
