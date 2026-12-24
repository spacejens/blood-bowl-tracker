# TP source file format

What TP's JSON API responses look like and the quirks the importers depend on
that the parsing code does not make obvious. The parsers in `packages/parse-tp`
are the source of truth for which fields are read.

One page per source file type, plus the notes that apply across all of them:

- [General notes and entity identifiers](./file-format-general.md) — on-disk
  layout, filename conventions, and TP's own ids and rule-set codes
- [`tournament_<slug>.json`](./file-format-tournament.md) — the competition
  base file
- [`match_<id>.json`](./file-format-match.md) — dates and name, and match
  category classification; `<id>` is numeric (older) or a UUID (newer)
- [`match_<id>.json` match events](./file-format-match-events.md) — the
  `matchEvents[]` log, casualty/injury correlation and administrative events
- [`rosters_<id>.json`](./file-format-rosters.md) — races, positions, teams
  and players; `<id>` is numeric (older) or a UUID (newer)
- [`teams/<rulesSet>/*.json`](./file-format-official-teams.md) — TP's canonical
  official team list: races, positions and star players with characteristics
- [`inscriptions_<slug>_inscriptions.json`](./file-format-inscriptions.md)
  (or its paged per-category form) — registered coaches and teams
- [`awards_<slug>_awards.json`](./file-format-awards.md) — trophy awards
