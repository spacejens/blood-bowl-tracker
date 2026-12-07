# TP source file format — working notes

Temporary notes on TP's JSON API response mirror, used to coordinate between
development sessions. **Remove an entry once its detail is fully encoded in
code** — the code is the source of truth at that point.

One page per source file type, plus the notes that apply across all of them:

- [General notes and entity identifiers](./file-format-general.md) — on-disk
  layout, filename conventions, and TP's own ids and rule-set codes
- [`tournament_<slug>.json`](./file-format-tournament.md) — the competition
  base file
- [`match_<id>.json`](./file-format-match.md) — play date and name, match
  category classification, and the `matchEvents[]` log; `<id>` is numeric
  (older) or a UUID (newer)
- [`rosters_<id>.json`](./file-format-rosters.md) — races, positions, teams
  and players; `<id>` is numeric (older) or a UUID (newer)
- [`teams/<rulesSet>/*.json`](./file-format-official-teams.md) — TP's canonical
  official team list: races, positions and star players with characteristics
- [`inscriptions_<slug>_inscriptions.json`](./file-format-inscriptions.md)
  (or its paged per-category form) — registered coaches and teams
- [`awards_<slug>_awards.json`](./file-format-awards.md) — trophy awards
