# `inscriptions_<slug>_inscriptions.json` and `inscriptions_<slug>_category_<n>_inscriptions?<query>.json` (coaches and roster ids parsed)

See [file-format.md](./file-format.md) for the other pages.

The file comes in two names. Older downloads hold one
`inscriptions_<slug>_inscriptions.json` per competition; newer ones one paged
file per category, `inscriptions_<slug>_category_<n>_inscriptions?page=<p>&pageSize=<s>.json`
(the query string kept verbatim in the file name). Both have the same shape
and are read the same way.

`packages/parse-tp`'s `InscriptionsParserService.parseCoaches()` extracts every
registered coach. The file is an object keyed by category id (a string, e.g.
`"22494"` — matches `tournament.categories[].id` from the base tournament
file), each value an array of registration entries. Only each entry's `player`
object is consumed, yielding `{ id: string, name: string, nafNumber?: number }`
per coach:

- `player.id` — TP's own stable internal account GUID; identical for the same
  coach across every competition and era. Used as the canonical TP external id.
- `player.userNameToShow` — the coach's display name (trimmed). Used as the
  Name external id.
- `player.nafNumber` — the coach's NAF number when NAF-linked (absent for some
  coaches). When present, used as a NAF external id (stringified).

`InscriptionsParserService.parseInscriptionTeams()` reads the same file for
each entry's own `id` (the inscription id, numeric in both formats; an entry
without one still gives its team) and its
`roster.id` (the team's TP roster id, a number in older files and a UUID in
newer ones, carried as a string), across every category, duplicates kept.
`parseRosterIds()` returns just those roster ids. A competition import links
these teams to the competition, and links each award to its team through the
inscription id (see [awards](./file-format-awards.md) and
[import-tp-server's competition import](../import-tp-server/competition-import.md)).

The rest of each entry is unhandled — `state`, `inscriptionDate`, `categoryId`,
the other `player` fields (`nafUser`, `nafVerified`, `country`, `language`),
`coachRank { ... }`, the rest of `roster { ... }`, and `hasMatches`. `roster`
here is a nested copy that lacks `rosterMaster` and, per
[`rosters_<id>.json`](./file-format-rosters.md), is not a source for team import.
