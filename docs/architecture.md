# Architecture

Qwiddle is one JavaScript worker with a SQLite database. The worker serves the
site and its API. It runs unchanged as a [Docklets](https://docklets.dev) worker
and on Node.

```
worker.js     routes, response headers, static files
lib/          game rules, answer matching, distance check, validation, storage,
              visitor limits, admin, sample hunt, clue templates
public/       browser code: player, studio, admin, map, importer, geolocation
scripts/      build, Node server, SQLite adapter
test/         node:test suites
```

## Build

A Docklets worker can load only JavaScript modules. `scripts/build.mjs` copies
the server code to `dist/` and wraps each file in `public/` as a module that
exports a string. The wrapper is a raw template literal, so client files cannot
contain backticks or `${`; the build stops if one does. It also stops if the
result would pass the worker limits of 50 files and 1 MiB.

The build also hashes the client files into a version. The page is fetched fresh
on every visit and loads its scripts and styles from a folder with that name, so
a release reaches everyone on their next page load and versions never mix.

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
statements guarded by a revision number or a condition.

| Tables | Contents | Kept |
| --- | --- | --- |
| `hunts` | Drafts, the hashed organizer key, the live version number | Live hunts stay. Drafts go after 30 days without changes, empty ones after 2 |
| `versions` | Fixed copies. Going live adds one, and a game keeps the version it started with | While live or in use, up to 96 KB per hunt. Beyond that the oldest copy goes, with its games |
| `runs` | Games: name, hashed token and state | 30 days without play, 2 if the first clue was never solved, 1 for practice |
| `reports`, `hidden` | Reports from players, and hunts the admin has hidden | With the hunt. Reporters' addresses go after 7 days |
| `limits`, `visitors`, `events` | Counts and activity by network address, with a fixed number of rows | 7 days or less |
| `rules` | Blocked and trusted addresses | Until they end or are removed |
| `usage` | Daily totals without addresses | 90 days |
| `admin_devices`, `admin_sessions` | Approved device codes and hashed session tokens | 10 minutes, 12 hours |

Clean-up runs at most once an hour, during a normal request.

## Limits

One query at the start of each API request reads the site mode and any rule for
the visitor's address. IPv6 visitors are counted by /64 network.

| For each visitor | Limit |
| --- | --- |
| API requests | 300 a minute |
| New hunts | 5 an hour, 10 a day |
| Games | 60 an hour, 300 a day |
| Going live | 40 a day |
| Reports | 5 a day |
| Wrong hunt codes | 40 in ten minutes |
| Admin password attempts | 10 in 15 minutes |

For the whole site: 100 new hunts an hour and 1,000 in total, 3,000 new games an
hour and 3,000 per hunt. A hunt holds up to 30 stops and 32 KB.

The storage allowance is 14 MB on Docklets, below its 20 MB database limit, or
`MAX_STORAGE_MB` elsewhere. New and longer hunts stop at 70% of it, new games at
100%, and activity records at 115%. The rest is kept for saved progress and
admin logins.

A hunt with 3,000 games gives up ones that were started and never played.

## Map

Three layers are kept apart. `public/map.js` wraps MapLibre GL JS and is the
only file that calls it. `public/style.js` is an original style for tiles in the
OpenMapTiles schema. Markers and cards are ordinary HTML and CSS.

The player map names streets only, because labels for parks and buildings would
give answers away. The studio map shows them. If the map cannot load, the rest
of the page keeps working.
