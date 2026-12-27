# Architecture

Qwiddle is one JavaScript worker with a SQLite database. The worker serves the
site and its API. It runs unchanged as a [Docklets](https://docklets.dev) worker
and on Node.

```
worker.js     routes, response headers, static files
lib/          game rules, answer matching, distance check, validation, storage,
              sample hunt, clue templates
public/       browser code: player, studio, map, importer, geolocation
scripts/      build, Node server, SQLite adapter
test/         node:test suites
```

## Build

A Docklets worker can load only JavaScript modules. `scripts/build.mjs` copies
the server code to `dist/` and wraps each file in `public/` as a module that
exports a string. The wrapper is a raw template literal, so client files cannot
contain backticks or `${`; the build stops if one does. It also stops if the
result would pass the worker limits of 50 files and 1 MiB.

## Game states

Each stop moves through three states, and the server alone advances them.

| State | The player sees | Moves on when |
| --- | --- | --- |
| `clue` | Clues and the clue question | The answer is right. Skipped if there is no question |
| `travel` | The location and its unlock circle | The location check passes |
| `onsite` | Questions, one at a time | All are right |

Every request names the step it belongs to, so a repeated or late request cannot
skip ahead. After two misses the hint appears. After five, answers pause for 30
seconds.

## Answer matching

Answers match when they are equal after ignoring case, accents, punctuation,
spacing and a leading "the", "a" or "an". Typos are not forgiven, so organizers
list other spellings.

## Location check

The browser sends latitude, longitude, accuracy and age when the player asks.
A position passes when its distance to the stop is within the unlock distance
plus its own accuracy, with that allowance capped at 20 m. Positions rougher
than 100 m or older than 30 seconds are refused with advice. Browser positions
can be faked, so this paces the game and is not evidence of presence.

## Storage

Each database call commits on its own, so changes that matter are single
statements guarded by a revision number.

- `hunts` holds drafts, the hashed organizer key and the live version number.
- `versions` holds fixed copies. Going live adds one, and a game keeps the
  version it started with.
- `runs` holds games: name, hashed token and state. Practice games are deleted
  after seven days.

Limits: 30 stops per hunt, 40 new hunts an hour, 400 hunts in total, 600 new
games an hour, and 2,000 games per hunt.

## Map

Three layers are kept apart. `public/map.js` wraps MapLibre GL JS and is the
only file that calls it. `public/style.js` is an original style for tiles in the
OpenMapTiles schema. Markers and cards are ordinary HTML and CSS.

The player map names streets only, because labels for parks and buildings would
give answers away. The studio map shows them. If the map cannot load, the rest
of the page keeps working.
