# Qwiddle

**A self-hostable treasure hunt website: solve a clue, walk to the spot, unlock the next one.**

[![CI](https://github.com/harsharahul/qwiddle/actions/workflows/ci.yml/badge.svg)](https://github.com/harsharahul/qwiddle/actions/workflows/ci.yml)
[![Docker](https://img.shields.io/badge/ghcr.io-qwiddle-2496ed?logo=docker&logoColor=white)](https://github.com/harsharahul/qwiddle/pkgs/container/qwiddle)
[![Node 22+](https://img.shields.io/badge/node-22%2B-brightgreen)](package.json)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

Place checkpoints on a map, write clues and questions, and share a link. Players
work out each clue to reveal a location, go there, answer questions about what
they find, and unlock the next stop. It runs in a phone browser with no app to
install and no account to create.

**[Try it](https://qwiddle.docklets.dev/hunt/)**: choose "Practise from anywhere"
to play the sample hunt from your desk.

<table>
  <tr>
    <td width="30%" valign="top"><img src="docs/media/player.png" alt="A player's phone: a tilted street map with a marker for stop 1, above a card asking them to go to the marker"></td>
    <td width="70%" valign="top"><img src="docs/media/studio.png" alt="The hunt studio on a desktop: a list of three checkpoints beside a map showing their pins and unlock circles"></td>
  </tr>
  <tr>
    <td>Playing: the clue is solved, so the location is on the map.</td>
    <td>The studio: order stops, drag pins, write clues.</td>
  </tr>
</table>

## Features

- **Studio.** Click the map, type coordinates, or upload CSV or GeoJSON. Reorder
  stops, start from six clue templates, rehearse, go live, and follow progress.
- **Progressive clues.** The server reveals one step at a time. Answers, stop
  names and later locations never reach a player's browser early.
- **Forgiving answers.** Case, accents and punctuation do not matter. Hints
  appear after two misses.
- **Helpful location checks.** Blocked, missing, slow and rough positions each
  explain how to recover.
- **Admin dashboard.** See usage and visitors, act on reported hunts, block
  addresses, pause new hunts or lock the site.
- **No map key needed.** An original map style on free OpenFreeMap tiles, with
  settings to use another provider.
- **No dependencies.** Plain JavaScript and SQLite.

> Browser location can be wrong or faked. It paces the game and does not prove
> that anyone was somewhere. Do not use it for prizes, attendance or safety.

## Run it

With Docker:

```bash
docker run --rm -p 4173:4173 -v qwiddle-data:/data ghcr.io/harsharahul/qwiddle:edge
```

From source, with Node 22.13 or newer:

```bash
git clone https://github.com/harsharahul/qwiddle.git
cd qwiddle
npm run dev
```

Both serve http://localhost:4173/hunt/. Browsers share location only on `https`
pages and on `localhost`, so put a TLS proxy in front before players join from
their phones, and set `PROXY_ADDRESS_HEADER` so limits apply to each visitor.

To host it on [Docklets](https://docklets.dev), run `npm run build` and publish
the contents of `dist/` as one docklet.

## Configuration

Set these in `.env` (start from [.env.example](.env.example)) or as container
environment variables. All are optional.

| Setting | Purpose |
| --- | --- |
| `MAP_STYLE_URL` | A complete hosted MapLibre style, such as a MapTiler style URL with its key |
| `MAP_TILES_URL`, `MAP_GLYPHS_URL`, `MAP_ATTRIBUTION` | Other tiles and fonts for the built-in style |
| `HOST`, `PORT` | Listening address. The default is `127.0.0.1:4173` from source |
| `PROXY_ADDRESS_HEADER` | Behind a reverse proxy, the header it overwrites with the visitor's address, such as `X-Real-IP` |
| `MAX_STORAGE_MB` | New hunts and games stop at this database size. The default is 500, or 14 on Docklets |
| `DB_PATH` | SQLite file. The default is `data/local.db` from source and `/data/qwiddle.db` in the container |

A browser map key is visible to visitors, so restrict it by origin with the
provider. Hosted styles usually label parks and buildings, which can give
answers away.

### Map providers

Terms checked December 2026. Read the current ones before a launch.

| Provider | Notes |
| --- | --- |
| [OpenFreeMap](https://openfreemap.org) (default) | No key, no stated request limit, commercial use allowed, no uptime guarantee. Attribution required |
| [MapTiler](https://www.maptiler.com/cloud/pricing/) | Free plan for non-commercial use and development. Paid plans cover commercial use |
| [Google Dynamic Maps](https://developers.google.com/maps/billing-and-pricing/pricing) | 10,000 free loads a month, then usage charges. Needs a new `public/map.js` |
| [OpenStreetMap tiles](https://operations.osmfoundation.org/policies/tiles/) | Raster tiles with limited capacity and a usage policy. Not for production traffic |

## Good to know

- **Save the organizer link.** Hunts have no accounts, so that link is the only
  way back in from another device, and it cannot be recovered.
- **Progress stays with the browser** that started the game.
- **Anyone who can open the site can create a hunt**, within limits for each
  visitor. Use the [admin dashboard](docs/admin.md) to remove hunts, pause new
  ones or lock the site.
- **Unused data expires.** Drafts go after 30 days without changes, and games
  after 30 days without play.
- **Network addresses are kept for 7 days** to stop abuse. The site's privacy
  page explains this to players.
- **Online only.** The map library, fonts and tiles load from other hosts.

## Sample hunt

The South Bay hunt in downtown San José is an unverified draft: signs, access and
map positions have not been checked on site. The palms and the museum are about
40 m apart, so a phone may open both from one spot. The plaza was
[renamed in October 2026](https://sanjosespotlight.com/san-joses-oldest-plaza-gets-new-name/),
and the sample accepts both names.

## Documentation

- [Architecture](docs/architecture.md): game states, matching rules, storage, limits
- [Admin dashboard](docs/admin.md): first login, moderation, locking down
- [Security](SECURITY.md): what is protected, what is not, how to report
- [Contributing](CONTRIBUTING.md), [changelog](CHANGELOG.md),
  [references](REFERENCES.md), [third-party notices](THIRD-PARTY-NOTICES.md)

## License

[AGPL-3.0-only](LICENSE). If you run a modified version for others, offer them
its source: the home page has a link for this, set in `public/app.js`.
