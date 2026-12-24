# League catalog, coaches and official team list

How [import-tp](./index.md) imports the league, its eras and rules sets, the
coaches, and TP's official team list with its position keywords.

## Leagues, rules sets, eras and coaches

The first three steps of the [run order](./index.md#run-order) send only
external ids: each finds a batch 001 row by its Name id and adds the same name
under the TP system, so the TP league lands on the curated tLoEG row whether
or not BBL ran first. A name missing from the catalog fails for that row.

- **TpLeaguesImportService** — attaches the TP id to the curated league
  named by `league.name`.
- **TpErasImportService** — attaches the TP id to each configured era and
  returns the curated eras the upserts answer with, keyed by name
  (`erasByName`). Also cross-checks TP's numeric rule-set code for
  consistency within each era's data directory, using
  `TournamentParserService.parse()` from `packages/parse-tp`. A base
  `tournament_<slug>.json` file that is not valid JSON or does not parse is
  reported as left out of that check, and the era is imported all the same.
- **TpRulesSetsImportService** — attaches the TP id to each distinct rules
  set across the curated eras' `rulesSetNames`, read from `erasByName`. The
  official team list import resolves a rules set by this TP id.
- **TpCompetitionSourcesService** — scans every competition found under the
  era directories once, up front, writing nothing. A competition is one
  `<era>/<competition>` subdirectory. Its base `tournament_<slug>.json` gives
  the name, TP id and slug (both ids become TP external ids), its
  `match_*.json` files are parsed (for their dates and for the match-snapshot
  pass), and its era is the directory's own era, resolved to its database id
  with no date-range matching (unlike BBL). A directory missing a base
  tournament file, with an unparsable one, with no dated matches, whose era has
  no known id, or whose TP id another directory also has is skipped with a
  recorded error. A match file that is not valid JSON or does not parse is
  recorded, and its competition counts as incomplete. Returns
  `competitionsByTpId` and `matchesByCompetitionTpId`.
- **TpCoachesImportService** — upserts every coach registered to a competition,
  read from each competition's inscriptions file(s) (either name form) via
  `InscriptionsParserService` from `packages/parse-tp`. Coaches are deduped
  globally by TP's stable `player.id` and keyed under three external systems:
  TP (canonical, by `player.id`), Name (by the coach's name), and NAF (by the
  coach's NAF number — only when present). An inscriptions file that is not
  valid JSON or does not parse is recorded, and costs only its own coaches.
  Returns only its `ImportResult`: the server-side team import upserts each
  team's coach independently, from the roster file's own
  `coachTpId`/`coachName` (see
  [file-format-rosters.md](./file-format-rosters.md)), not from anything this
  step returns.

## Official team list

- **TpOfficialTeamsFilesImportService** — imports TP's official team list (read via
  `OfficialTeamsCollectionService`, not from played rosters) through
  `tpOfficialTeams.import`, in chunks of whole races per `teams/<rulesSet>` folder
  (see [official-teams-requests.md](./official-teams-requests.md)). Each call
  sends a chunk of that rules set's parsed races and the whole scanned
  `skillMasterId -> name` lookup; the server (see
  [import-tp-server's official team list import](../import-tp-server/official-teams-import.md))
  upserts the races (variant codes merged by display name), positions and
  stars (race-scoped / bare Name ids, official characteristics winning over
  legacy), their availability in every TP era declaring the rules set, and
  their characteristics, keywords, starting skills and skill categories. The `teams/<rulesSet>`
  folder name must be spelled exactly like the curated rules set's name in
  batch 001, since the server resolves the rules set by that name under the
  TP system. Returns one `ImportResult` per stage.

## Position keywords

Each position and star player in TP's official team list carries its numeric
keyword codes spread over three fields: the `race` array (species codes), the
`positionTypes` bitmask (positional codes) and the `isBigGuy` boolean, merged
into one array (parsed as `TpOfficialPosition.keywordCodes`, a `packages/api-contract` type). `race` is
non-empty only under BB2025 — species keywords are a BB2025-only concept. The
other two fields are decoded unconditionally, for any rules set that carries
them: DB2021 publishes the full `positionTypes` set, and both BB2020 and
DB2021 publish `isBigGuy` (Trolls, Minotaurs, and similar Big Guys), so an
earlier-rules-set entry can still end up with real positional keyword codes,
including Big Guy. The server-side official team list import resolves every position's codes
against its own curated keyword catalogue (`TpOfficialKeywordCatalogService`, in
`packages/import-tp-server`) and syncs the resulting `(position, rules set, keyword)` rows. A code
with no curated match is reported once as an import error, naming the position it was first seen
on and pointing at adding it to `keywords.json5` in a new `tools/import-manual` batch under `data/batches/`; the
position's other keywords are still written. The same server-side catalogue also decodes a
`Hatred`/`Animosity` skill's type-3 target code, on starting skills and players' own skills
alike — see [Keyword target decoding](./keyword-target-decoding.md).
