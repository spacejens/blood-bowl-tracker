# Configuration

The configuration file of [import-bbl](index.md), field by field.

## The configuration file

Configuration is supplied through a JSON5 file in the tool directory
(`tools/import-bbl/`): `import-bbl-config.json5` by default, or
`import-bbl-config.production.json5` when the tool is run with the
environment variable `IMPORT_CONFIG_ENV=production`. Both files have exactly
the same shape and the same committed template
(`import-bbl-config.example.json5`); they differ only in the values they
carry, so a production run can point at the production api-server without
disturbing the local-development config. JSON5 allows comments and multi-line
structured values, so the era and match-merge lists can be documented and
formatted inline. The file is the sole configuration source. Top-level keys are
camelCase, grouped into nested objects by concern. BBL records are registered
under the `tloeg.bbleague.se` external system (`BBL_EXTERNAL_SYSTEM_NAME` in
`packages/domain-enums`); the name is not configurable.

## dataDir and connection

- `dataDir` — path to the folder that directly contains the
  `default.asp?p=...` files. This is a subfolder of the git-ignored `data/`
  directory (each `wget` download lands in its own subfolder). A relative path
  resolves against the current working directory. Ask the developer for the
  download if you don't have it.
- `connection` — runtime settings for reaching the api-server to import into.
  The group itself is required.
  - `apiBaseUrl` — base URL of the running api-server to import into. Defaults
    to `http://localhost:3000` (a local docker-compose deployment) if unset.
  - `apiToken` — **required.** The bearer token this tool authenticates with;
    the api-server rejects unauthenticated requests with `401`. Must match the
    `IMPORT_BBL_API_TOKEN` value in `apps/discord-bot/.env` (see
    [RPC conventions](../api/rpc-conventions.md)) — or, in
    `import-bbl-config.production.json5`, the `IMPORT_BBL_API_TOKEN` value in
    `apps/discord-bot/.env.production`. Treat it like a password — both
    `import-bbl-config.json5` and `import-bbl-config.production.json5` are
    git-ignored, so they are never committed.

## leagues

- `leagues` — an array of the leagues the BBL data covers. Each entry has a
  `name` and an `eras` array. The BBL data mirror covers a single league
  whose name is not present in the data, so league names are supplied here. The
  leagues, eras and rules sets themselves are curated in
  `tools/import-manual/data/batches/001-initial-seed`; this config holds only
  their names and the BBL-specific mapping. **Nota bene: era names must be
  unique across all leagues**, since they feed a single flat era map
  downstream.
  - `name` — the name of a league the BBL data covers.

## leagues[].eras

`eras` — a JSON array describing the eras a league played through. Each
entry is grouped into six parts. An era's dates and rules sets are curated
in batch 001, not set here.

- `identity` — `name`, which the eras step finds the curated era by.
- `dates` — `autoAssignByDate` (required boolean). When it is `false`, the
  era is excluded from the automatic match-date → era resolution scan,
  which reads the curated era's dates; the era is then only ever reached
  through its competition override lists.
- `players` — `firstPlayerId` (required, positive integer, only when
  `autoAssignByPlayerId` is `true`; optional otherwise), `lastPlayerId`
  (optional — when it is omitted, the era matches any pid
  `>= firstPlayerId` with no upper bound), `autoAssignByPlayerId` (required boolean), and
  `playerIdOverrides` (an optional array of pids explicitly assigned to
  this era, checked before the range bounds — BBL player ids are only
  roughly chronological, so a handful of players drafted right at an era
  changeover can land on the "wrong" side of a range split; overrides
  correct those known exceptions without widening the range). When
  `autoAssignByPlayerId` is `false`, the era is excluded from the
  pid-range fallback scan; the era is then only ever reached through
  `teamCodeOverrides`/`playerIdOverrides`.
- `competitions` (optional) — `overrides`, an optional array of
  `{ bblId, type, startDate?, endDate? }` objects, each hard-assigning
  one competition bblId to this era and forcing its `type` (`season` or
  `cup`), regardless of match dates — used for a competition with an
  empty match list, or one whose date-span would otherwise misclassify
  its type. `startDate`/`endDate` are only consulted when that
  competition has no dated matches at all to derive them from (one that
  does have matches always uses those instead); `startDate` is then
  required, since BBL never imports a competition without one — a match-less
  override with no `startDate` is skipped with a recorded import error.
- `teams` (optional) — `teamCodeOverrides`, an optional array of team
  codes whose players are pinned to this era regardless of pid, for
  side-competition eras (Stunty Leeg, Dungeon Bowl) that share the
  concurrent regular era's pid range.
- `matches` (optional) — settings for individual matches:
  - `merges` — an optional JSON array of `[id, id]` BBL match-id pairs to merge
    into a single match, e.g. `[["1061","1062"],["1311","1312"]]`. BBL's match
    model only supports two teams, so the special four-team "Bierhallentodball"
    finals (Ogretoberfest cups) were each registered as two separate two-team
    match rows. Each configured pair is imported as one match carrying both
    source matches' external ids, all four teams, and every event from both rows
    (with casualty actions correlated to their Sustained-Injury consequences
    across both source matches, not just within each). Both ids of a pair must
    appear in the same competition's match list; a pair that does not resolve is
    left unmerged and recorded as an error, with both ids imported as ordinary
    matches. Unset or empty means no merges are configured for that era (the
    common case). The `import-bbl-config.example.json5` ships this league's six
    confirmed pairs, all under `First era`, as a working example. `merges` is
    optional within `matches` too, so an era may configure only
    `categoryOverrides` with no merges.
  - `categoryOverrides` — an optional array of `{ matchId, category }` entries,
    e.g. `[{ matchId: "1061", category: "cup_final" }]`. This lets the developer
    explicitly assign a match category for a BBL match id the keyword classifier
    cannot recognize (a thematic cup-final name such as
    "Bierhallentodball"/"Bierhallentotball") or deliberately refuses to guess at
    (an ambiguous stage-like name). A configured override always wins over the
    keyword classifier's guess. A match whose name the classifier cannot
    recognize, and which has no override here, fails the import until it gets
    either a keyword the classifier understands or an entry in this list.
  - `resultOverrides` — an optional array of `{ matchId, winnerTeamCode }`
    entries, e.g. `[{ matchId: "1061", winnerTeamCode: "sew" }]`.
    `winnerTeamCode` is either a BBL team code (that team won) or the literal
    `"draw"`. This lets the developer settle a match whose winner cannot be
    derived from the touchdown count plus the competition's "Team trophy"
    placements — a tied knock-out match in a competition whose `sr` page carries
    no trophy table (e.g. Ogretoberfest 6), or a stage that normally forbids a
    draw but genuinely ended level because the competition was abandoned before
    its roll-off. A configured override always wins over the computed result. A
    match whose outcome cannot be determined, and which has no override here, is
    reported as an import error until it gets one.

### Uniqueness across eras

A competition bblId may appear in only one `competitions.overrides` entry,
in only one era, across all eras; a team code in only one era's
`teamCodeOverrides`;
a match id in only one `matches.merges` pair across all eras; a match
id in only one `matches.categoryOverrides` entry across all eras; and a
match id in only one `matches.resultOverrides` entry across all eras.
Leagues, eras and rules sets are not present in the source data; they are
curated in batch 001 and keyed by name under the `Name` external system.
The league, era and rules-set steps attach each name as a BBL external id
(`tloeg.bbleague.se`) to those curated rows.
