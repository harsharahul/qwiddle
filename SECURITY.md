# Security

## What Qwiddle protects

- **Hunt content.** A player's browser receives only the current clues, the
  current location once its clue is solved, and stops already completed.
  Answers are checked on the server and never sent.
- **Editing.** Each hunt has a random 192-bit organizer key. The database holds
  only its SHA-256 hash. The key travels in the link's fragment, which browsers
  do not send to servers, and then in a request header.
- **Saved games.** Each game has its own random 192-bit token, stored the same way.
- **Player positions.** A position is compared with the stop and then discarded.
  It is not written to the database.
- **Pages.** Organizer text is inserted as text and never as markup. A content
  security policy limits scripts to the site and the pinned map library.

## What it does not protect

- **Physical presence.** A browser can report any position. Do not use location
  checks for prizes, attendance or safety.
- **A shared or lost organizer link.** Anyone who has it can edit or delete the
  hunt, and a lost one cannot be recovered.
- **Open creation.** Anyone who can reach a deployment can create hunts, within
  site-wide limits. Put an authenticating proxy in front to restrict that.
- **Third-party requests.** Browsers load the map library, fonts and tiles from
  other hosts, which see the visitor's address and the map area viewed.

## Supported versions

Security fixes land on `main` and in the next release.

## Reporting a vulnerability

Use GitHub's private reporting:
[open a report](https://github.com/harsharahul/qwiddle/security/advisories/new).
Do not open a public issue for security reports. You can expect an
acknowledgement within a few days.
