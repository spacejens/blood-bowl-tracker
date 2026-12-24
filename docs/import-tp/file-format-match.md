# `match_<id>.json` (dates and name parsed)

See [file-format.md](./file-format.md) for the other pages, and
[file-format-match-events.md](./file-format-match-events.md) for the
`matchEvents[]` log.

`packages/parse-tp`'s `MatchParserService.parse()` extracts
`{ id: string, playedDate?: Date, scheduledDate?: Date, name: string }` — mapping `matchId` (a
number in older files, a UUID string in newer ones; see
[entity identifiers](./file-format-general.md#entity-identifiers)) to `id`,
building `name` from `group.phase.roundName` title-cased plus `round` (e.g.
`"Round 3"`, `"Day 2"`; only `"ROUND"`, `"DAY"` and `"MATCHDAY"` roundNames
appear in the dataset, but the field is treated as an arbitrary string).

A match is played when `scoreResume.winner` is recorded. Only a played match
gets a `playedDate`, resolved with a three-step fallback:

1. `scoreResume.startInstant` (a completed match's own recorded start time —
   the most direct "actually played" signal TP exposes — see
   [Remaining fields](#remaining-fields)) when present and non-null;
2. else `scheduledDate` (the agreed play date);
3. else `createdInstant` as a last resort. It is only a record-setup timestamp
   (when the match slot was created, e.g. at schedule generation) and can
   predate the actual play date by months — it is deliberately not an earlier
   fallback.

An unplayed match gets only `scheduledDate`, when TP has one, and never
`createdInstant`, so it contributes only its scheduled date to its
competition's span. TP competition import uses these dates to classify a
competition as a cup or season by their span.

Each match is then imported as a `Match` row linked to its competition through
`tpMatches.import` (`tools/import-tp`'s `TpMatchFilesImportService` sends each
match file's raw content to it; a live match import calls the same shared
core — see [import-tp-server's match import](../import-tp-server/match-import.md)),
carrying only a TP external id (the `matchId` as a string); match names are not
unique, so they are never used as an external id. A UUID match file carries no
trace of the match's old numeric id; a match stored under that old id is found
by its fixture instead (see
[import-tp-server's match import](../import-tp-server/match-import.md)).

The parser also reads `inscriptionLocal.roster.id` /
`inscriptionVisitor.roster.id` (the home/away team roster ids); the server
resolves these to team eras and links them to the match (`match_teams`), and
the competition import (`tpCompetitions.import`) separately links every team
registered to the competition — in bulk, the roster files under its directory.
Each side's roster `imageFile` gives that team's old numeric id, parsed as
`homeTeamLegacyTpId` / `awayTeamLegacyTpId` when it differs from the team's id;
star hires are keyed by it (see
[Match events](./file-format-match-events.md#match-events)).

An unplayed match has `state: 0`, no `scoreResume` and no events, but both
teams. It has `scheduledDate` only when a time is set: a planned match
without one has no such key. A phase's fixture list carries the same facts.
None of the local match files is unplayed.

## Match category classification (`phaseOrder`/`round`/`winner`)

TP never names a match's stage in text — `group.phase.roundName` only ever
holds `DAY`/`MATCHDAY`/`ROUND` across all local data. The only stage signal is
numeric: `group.phase.order` and the match's own top-level `round`.
`MatchParserService.parse()` exposes these as `phaseOrder`/`round` on
`TpMatch`, plus `winner` (`'home'`/`'away'`/`'draw'`, mapped from
`scoreResume.winner`, absent when no result is recorded). `TpMatch` extends
the contract's `TpBracketMatch`, which carries `id`, `phaseOrder`, `round`,
`homeTeamTpId`, `awayTeamTpId` and `winner`. TP also gives each phase a
numeric kind code, `group.phase.type`, which the parser ignores because it is
not a stable stage signal (see the `season` bullet below). Decoding
this into a `MatchCategory` is `packages/import-tp-server`'s
`TpMatchCategoryService.classify()`'s job (see
[import-tp-server's match import](../import-tp-server/match-import.md)) — see its
doc comment for the full algorithm. Summary, with the evidence behind it:

- `phaseOrder === 1` is always the main phase (regular season, or a cup's
  pool play) — `normal`, for both `season` and `cup` competitions. Every
  single-phase competition in the local data (`chaos-cup-8`,
  `ogretoberfest-11/12/13`, `dungeon-bowl-season-2/3/4`) only ever has this
  phase order, confirming there's no cup-final signal in the current fixtures.
- For a `season` competition, `group.phase.type`'s _literal value_ (`30` vs
  `110` in the fixtures) is **not** a stable stage signal — which numeric phase
  hosts which stage flips between seasons (`tloegbbl-sasong-28` is the local
  example: its playoff matches split `4`+`2` across the `(type, order, round)`
  triples `(30, 2, 70)`/`(110, 3, 70)`, the reverse of every other season's
  `2`+`4`). The stable signal is
  each match's `(phaseOrder, round)` pair's ascending _position_ among all of
  its competition's non-main-phase matches — that always matches
  chronological (`playedDate`) order, confirmed against real `startInstant`
  timestamps.
- Which stages a season's playoff has follows from its number of
  [playoff places](./file-format-tournament.md#playoff-places), never from how
  many matches exist: matches are drawn up only once the ones feeding them have
  winners, so a playoff under way shows only its first stages. In ascending
  `(phaseOrder, round)` order:
  - **6 places**: `season_qualifier`, `season_semi_final`, then the terminal
    stage (final and bronze). Every downloaded season has this shape.
  - **4 places**: `season_semi_final`, then the terminal stage.
  - **2 places**: `season_final` alone, one match with no bronze match.
  - A stage holds one or two matches (the 2-place final just one), so a half
    drawn-up stage is classified too. Any other number of places, none given,
    more stages than the shape has, or a stage with too many matches is an
    error: the classifier throws rather than guessing. The shapes are
    `packages/import-shared`'s `TpPlayoffShapeService`.
- A missing stage would shift every later one, so when an earlier part of the
  bracket may be missing (`stagesUncertain`), every season match outside the
  main phase is an error. The bulk import says so for a competition with a
  match file that is not valid JSON or did not parse, since where that match
  belongs is unknown, and for one with fewer playoff match files than its whole
  bracket has (6 matches for 6 places, 4 for 4, 1 for 2), counted across all its
  directories, so a playoff downloaded part-way is an error too; for the live
  imports see
  [import-tp-server's match import](../import-tp-server/match-import.md#incomplete-fixture-lists).
- A terminal stage's final and bronze match share an identical
  `(phaseOrder, round)` tuple — nothing in the data tells them apart directly.
  They're split by tracing which two teams _won_ the semifinal stage's two matches (via
  `winner`/`homeTeamTpId`/`awayTeamTpId`): the terminal match pairing the two
  semifinal winners is `season_final`; the one pairing the two semifinal losers
  is `season_bronze`. Verified by hand against real team ids and scores for
  every season competition in the local data.

  One fixture (`tloegbbl-sasong-29`) has a tied semifinal (`winner: 'draw'`) —
  resolved transitively, since the _other_ semifinal's confirmed winner can
  only appear in one of the two terminal matches, making that one the final and
  the other bronze regardless of the tied semifinal's own score.

  While only one of the two terminal matches is drawn up, it is the final when
  it has a confirmed semifinal winner in it, and otherwise the bronze match.
  Both teams of that lone match must have played in the semifinals, but not in
  the same one, and when both semifinals have a confirmed winner, it must pair
  the two winners or the two losers; anything else is an inconsistent bracket,
  and the classifier throws.

  If both semifinal matches were ever tied in the same season, there'd be no
  confirmed winner to anchor that inference on — the classifier throws rather
  than guessing (never observed locally).

  The bulk import's bracket names each team by its team key (its numeric id,
  else its UUID's old id from the run-wide alias map, else the UUID), so a
  semifinal naming a team by its numeric id still traces into a final naming it
  by its UUID.

- A `cup` competition match with `phaseOrder !== 1` has no confirmed mapping
  (no local cup has more than one phase) and throws.

This mapping was derived directly from the TP fixture data itself, not by
cross-referencing the BBL mirror as originally planned: the local BBL mirror's
newest recorded match result is 2023-06-10, while every TP competition that
needs this classification (`tloegbbl-major-season-25` onward) starts on or
after 2023-06-28 — after the mirror's data ends. There is no BBL data to
cross-reference against for any of these competitions.

## Facts TP does not record

Two facts the match-event model can record are absent from TP's data, so the
corresponding columns stay null for TP-sourced events:

- **How a casualty was prevented.** No casualty (code 6) or injury (code 8)
  event carries any apothecary or regeneration signal. Apothecaries appear
  only away from the casualty itself: `inscription*.roster.apothecary`, a
  boolean saying the team _has_ one, and a `WanderingApothecaries` entry in a
  code 11 inducements roll's `common[]`, saying one was hired. Neither says
  whether it was used on a given casualty, and regeneration has no
  representation at all. An apothecary-erased casualty is only inferable as an
  unpaired code 6 (see the
  [casualty/injury correlation](./file-format-match-events.md#casualtyinjury-correlation-code-6--code-8)
  section).
- **An unidentified participant's kind.** Every event references its
  participant by `lineUpId`, and journeymen, mercenaries and star players are
  all imported as real player rows, so TP has no name-only or unidentified
  participant to describe in the first place. Journeymen appear as `lineUps`
  entries literally named `Journeyman` (plus event code 15), and star players
  are flagged `isStarPlayer` (plus the `starPlayers[]` array on code 11).

Both are things BBL's HTML mirror does state and TP does not — the reverse of
the usual direction, where TP is the richer source.

## Secret objectives

`secretObjective`'s payload is TP's own opaque identifier code for _which_
secret-objective card was drawn — not a count of objectives completed. The
same roster can have multiple `secret_objective` events in one match with
different, non-sequential values, and the same value can recur across
different matches for different rosters.

## Remaining fields

Notable remaining fields seen:

- `matchId`, `state`, `statePostMatch`, `createdInstant`, `ruleSet`,
  `weatherTable`, `round`, `order`, `turn { current, half, ... }`.
- `inscriptionLocal.roster { id, imageFile, lineUps, ... }` /
  `inscriptionVisitor.roster { id, imageFile, lineUps, ... }` — the home/away
  teams. The rest of these nested roster bodies, beyond the fields below,
  remains unhandled.
  - Each side's roster `id` is parsed into `homeTeamTpId`/`awayTeamTpId`.
  - Its `imageFile` is parsed into the legacy id above.
  - Its `lineUps[]` — a per-match snapshot of that side's roster, same shape as
    the standalone roster file's own `lineUps[]` — is parsed into
    `homeRosterPlayers`/`awayRosterPlayers`, see
    [`rosters_<id>.json`](./file-format-rosters.md).
  - Each snapshot entry's `state`, `isActive` and `starPlayerPoints` (the
    unspent SPP, beside the entry's `totalStarPlayerPoints`) are kept too, but
    they describe the player as of the download, not as of the match, so a
    snapshot also says whether a player who has since left died, retired or is
    temporarily retired. The unspent figure is used for players no roster file
    lists.
  - A snapshot entry's `skills[]` is a bare `{ skillMasterId }` list with no
    position template, no `isRandom` and no names, so it is kept only as the
    entry's `skillMasterIds`, which the import reads for Loner when deciding
    whether a player named Journeyman is a journeyman.
- `scoreResume { startInstant, finishInstant }`.
- The important ones, `scheduledDate`/`endScheduledDate`, are covered below.

`scheduledDate` (and `scoreResume.startInstant`, which tracks it closely) is
the closest thing to "when the match was actually played" anywhere in TP's
data; there is no tournament- or era-level date-boundary field, so the era
date ranges, which live in batch 001's `eras.json5`
(`tools/import-manual/data/batches/001-initial-seed`), were derived by
scanning every `match_*.json` under each era's directory for the earliest/latest
`scheduledDate` (a one-off manual step, not something the import tool itself
does).
