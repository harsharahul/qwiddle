# Security

## What Qwiddle protects

- **Hunt content.** A player's browser receives only the current clues, the
  current location once its clue is solved, and stops already completed.
  Answers are checked on the server and never sent.
- **Editing.** Each hunt has a random 192-bit organizer key. The database holds
  only its SHA-256 hash. The key travels in the link's fragment, which browsers
  do not send to servers, and then in a request header.
- **Saved games.** Each game has its own random 192-bit token, stored the same way.
- **Admin access.** There is no default password. The owner approves each new
  device, which then receives a generated password of about 123 random bits.
  Sessions use a cookie that page scripts cannot read, and end after 12 hours.
- **Availability.** Limits apply to each visitor's network address, so one
  visitor cannot use up everyone's share. Limits are checked before anything is
  stored, stored copies have a size allowance, and new hunts and games stop
  before the database is full so that saved progress keeps working.
- **Player positions.** A position is compared with the stop and then discarded.
  It is not written to the database.
- **Pages.** Visitors' text is inserted as text and never as markup. A content
  security policy allows scripts only from the site and one pinned map library
  file. Changes sent from other sites are refused.

## What it does not protect

- **Physical presence.** A browser can report any position. Do not use location
  checks for prizes, attendance or safety.
- **A shared or lost organizer link.** Anyone who has it can edit or delete the
  hunt, and a lost one cannot be recovered.
- **Hunt text before it is reported.** Anyone can write a hunt, within limits.
  Players can report one, and the [admin dashboard](docs/admin.md) can hide it.
- **Attacks from many networks at once.** Site-wide caps and the site lock limit
  the damage. Large floods are for the host or proxy in front to stop.
- **Third-party requests.** Browsers load the map library, fonts and tiles from
  other hosts, which see the visitor's address and the map area viewed.

## If you host it

- **Set the visitor address correctly.** Behind a reverse proxy, set
  `PROXY_ADDRESS_HEADER` to a header the proxy always overwrites. Without it,
  all visitors share one limit. Never name a header that visitors can set.
- **Protect the owner route.** The worker trusts `X-Docklets-Caller` to mean the
  site owner. Hosted Docklets and the included Node server both remove it from
  visitors' requests. Any other host must do the same.
- **On Docklets, keep untrusted docklets off the same name.** They would share
  the site's origin and database.

## Supported versions

Security fixes land on `main` and in the next release.

## Reporting a vulnerability

Use GitHub's private reporting:
[open a report](https://github.com/harsharahul/qwiddle/security/advisories/new).
Do not open a public issue for security reports. You can expect an
acknowledgement within a few days.
