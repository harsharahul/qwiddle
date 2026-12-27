# Changelog

All notable changes to Qwiddle are documented here, following
[Keep a Changelog](https://keepachangelog.com/) and semantic versioning.

## [Unreleased]

## [0.1.0] - 2026-12-27

### Added
- Hunt studio: place checkpoints by clicking the map, typing coordinates, or
  uploading CSV or GeoJSON. Drag pins, reorder stops, and set how close players
  must get.
- Clues, a clue question, and up to eight on-site questions per stop, with
  accepted answers and hints. Six templates help write them.
- A checklist that holds a hunt back until it is complete, a rehearsal mode
  with a pretend location, and a view of player progress.
- Player game on a tilted 3D street map: solve a clue, reveal the location,
  pass the location check, answer the questions, unlock the next clue.
- Clear recovery steps when location is blocked, unavailable, slow, rough or
  out of date.
- Saved progress, and fixed versions so edits do not disturb games in progress.
- Configurable map style, tiles and fonts, with a key-free default.
- A draft South Bay sample hunt in downtown San José.
- Hosting as a Docklets worker or a container image for amd64 and arm64.

### Security
- Answers, stop names and unsolved locations stay on the server until earned.
- Organizer links and saved games are stored only as SHA-256 hashes.
- A content security policy, pinned hashes for the map library, input limits,
  and site-wide caps on new hunts and games.
