# Contributing to Qwiddle

Thanks for your interest. Qwiddle is small on purpose, and contributions that
keep it that way are very welcome.

## Principles

- **The server owns the rules.** Answers, stop names, later stops and unsolved
  locations never reach a player's browser early. New endpoints get a test that
  asserts this.
- **Assume strangers.** Every route is public. Check per-visitor limits before
  writing anything, bound what can be stored, and add a test for abuse.
- **Location runs the game and proves nothing.** Browsers can report any
  position. Text and features must not suggest otherwise.
- **The map is replaceable.** Only `public/map.js` knows the map library, and
  the game still works when the map cannot load.
- **No runtime dependencies.** The worker and the browser code use platform
  features. Anything that adds a package needs a strong reason.
- **Playable outdoors, by everyone.** Large targets, readable contrast, keyboard
  access, screen reader text, and states that never rely on color alone.

## Development

Needs Node 22.13 or newer.

```bash
npm run dev     # build, then serve http://localhost:4173/hunt/
npm test        # rules, import, location, API and server tests
```

Restart `npm run dev` after changing code. Client files in `public/` cannot
contain backticks or template placeholders, because the build wraps each one in
a string module. [docs/architecture.md](docs/architecture.md) explains why.

## Submitting changes

1. Branch off `main`.
2. Make the change with tests. Keep `npm run build` and `npm test` green.
3. Match the surrounding style. Comments state constraints and do not narrate
   the code.
4. Add a CHANGELOG entry under the Unreleased heading.
5. Open a pull request describing what changed and why. CI runs the Node 22, 24
   and 26 matrix, a dependency audit, and a container smoke test.

## Contributor License Agreement

By submitting a contribution you agree to the project's
[Contributor License Agreement](CLA.md). In short: you keep ownership of your
work and license it to the project broadly enough that the project can be
licensed consistently, including under licenses other than AGPL-3.0 in the
future. Read the full text before your first pull request; opening one
constitutes agreement.

## Commit style

Conventional prefixes: `feat:`, `fix:`, `refactor:`, `docs:`, `deploy:`.

## Reporting security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
