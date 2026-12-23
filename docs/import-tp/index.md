# import-tp

`tools/import-tp/` imports data from TP into the tracker. The source data is
a set of JSON API responses, laid out as one subdirectory per era, with a
per-competition subdirectory inside each era (e.g.
`data/fourth-era/tloegbbl-chaos-cup-8/`). Unlike BBL's HTML mirror, TP's
files are JSON.

## Configuration

Configuration is supplied through a JSON5 file, `import-tp-config.json5`, in the
tool directory (`tools/import-tp/`). JSON5 allows comments and trailing commas,
so the era list can be documented inline.

Running the tool with the environment variable `IMPORT_CONFIG_ENV=production`
makes it read `import-tp-config.production.json5` from the same directory
instead. Both files have exactly the same shape and the same committed
template (`import-tp-config.example.json5`); they differ only in the values
they carry, so a production run can point at the production api-server
without disturbing the local-development config. Both are git-ignored.

TP records are registered under the `tourplay.net` external system
(`TP_EXTERNAL_SYSTEM_NAME` in `packages/domain-enums`); the name is not
configurable.

Top-level keys:

- `connection` — runtime settings for reaching the api-server to import into.
  The group itself is required.
  - `apiBaseUrl` — base URL of the running api-server. Defaults to
    `http://localhost:3000` if unset.
  - `apiToken` — **required.** The bearer token this tool authenticates with;
    the api-server rejects unauthenticated requests with `401`. Must match the
    `IMPORT_TP_API_TOKEN` value in `apps/discord-bot/.env` (see
    [RPC conventions](../api/rpc-conventions.md)). Treat it like a password —
    `import-tp-config.json5` is git-ignored, so it is never committed.
- `dataDir` — path to the folder that directly contains one subdirectory per
  era. This is a subfolder of the git-ignored `data/` directory. A relative
  path resolves against the current working directory.
- `league` — the league being imported and the eras it played through.
  - `name` — the name of a league in batch 001's `leagues.json5`.
  - `eras` — an array mapping each era to its data subdirectory:
    - `identity.name` — the era's name in batch 001's `eras.json5`.
    - `dataSubdir` — the subdirectory under `dataDir` holding that era's TP
      files. TP's subdirectory names are its own slugs and don't necessarily
      match the era's name. Every `identity.name` and every `dataSubdir`
      must be unique across the array.
      See `import-tp-config.example.json5` for a worked example.

The league, its eras' dates and their rules sets come from batch 001's
curated catalog (`tools/import-manual/data/batches/001-initial-seed`), since
TP's data carries only an opaque numeric rule-set code, not a name or a date
range. The steps attach TP ids to the curated Name-keyed rows (see
[Leagues, rules sets, eras and coaches](#leagues-rules-sets-eras-and-coaches)).
The tool still reads that code out of each era's data files and cross-checks
it's consistent within the era directory — a diagnostic that catches data
misplaced under the wrong era subdirectory, not a source of truth for naming.

## Data layout

The tool expects, under `dataDir`:

```text
<dataDir>/
  <era.dataSubdir>/
    <competition>/
      match_<id>.json
      rosters_<id>.json
      tournament_<slug>.json
      tournament_<slug>_coach-stats.json
      awards_<slug>_awards.json
      ...
```

Each file's "type" is the kind the read-tp-files classifier gives its filename
(`match`, `rosters`, `tournament`, `awards`, `inscriptions`, `rosters-masters`
or `other`); a name outside those patterns, such as `match_abc.json`, is `other`.

## Run it

1. Copy the template and fill in real values:

   ```bash
   cp tools/import-tp/import-tp-config.example.json5 tools/import-tp/import-tp-config.json5
   ```

   `tools/import-tp/import-tp-config.json5` is git-ignored, so your
   configuration is never committed.

2. Build and run the tool so the config file is picked up automatically:

   ```bash
   pnpm --filter @blood-bowl-tracker/import-tp run build
   pnpm --filter @blood-bowl-tracker/import-tp run start
   ```

   This performs a real import against a running api-server (see
   `connection.apiBaseUrl`). Sample success output:

   ```text
   Imported 5 record(s) successfully.
   ```

   It prints each problem and exits 1 for data errors, or 2 when only transport failures kept records out; see [import](../import/index.md)'s run summary. It stops early with exit 3 when the API stays unreachable (see [import](../import/index.md)'s early abort).

3. To import into the production api-server instead, keep a second config file
   `tools/import-tp/import-tp-config.production.json5` (copied from the same
   example template, with `apiBaseUrl` changed to `http://localhost:3001`),
   run `flyctl proxy 3001:3000` from the repository root in another
   terminal, and set `IMPORT_CONFIG_ENV=production` for the run. See
   [Running import tools against production](../discord-bot/production-imports.md).

## Architecture

Teams, players, competitions, matches and TP's official team list are imported server-side:

- `TpRosterFilesImportService` sends each roster file's raw content to the `tpRosters.import` procedure.
- `TpCompetitionsImportService` sends each competition's parsed data to `tpCompetitions.import`.
- `TpMatchFilesImportService` sends each match file's raw content to `tpMatches.import`.
- `TpOfficialTeamsFilesImportService` sends each rules set's parsed races, in chunks (see [official-teams-requests.md](./official-teams-requests.md)), plus the scanned skill names, to `tpOfficialTeams.import`.

All are implemented by `packages/import-tp-server` (see [docs/import-tp-server/index.md](../import-tp-server/index.md)).

The tool never parses a roster or a match for those upserts; it does parse rosters and matches for competition participation and for the career SPP counts later steps need.

It reads `tools/download-tp`'s files through [parse-tp](../parse-tp/index.md).
The roster parser reads a player's skills only as references; resolving them to
skills and decoding their Hatred/Animosity targets happens only server-side,
inside `tpRosters.import`. Its sibling is
[import-bbl](../import-bbl/index.md): the same domain data usually exists in
both sources, so behavior added to one importer is usually wanted in the
other.

### Configuration and source traversal

- **ImportTpConfigService** — loads `import-tp-config.json5` (JSON5), exposing
  raw top-level values via `get<T>(key)` and the api-server base URL via
  `getApiBaseUrl()`. A missing file is treated as empty so each getter throws
  its own friendly error.
- **LeagueConfigService** — reads the `league.name` config key.
- **EraDataConfigService** — reads the `league.eras` array into flat
  `{ name, dataSubdir }` entries, validating each field and enforcing unique
  era names and data subdirectories.
- **SourceModule** — the reusable traversal core. `SourceConfigService`
  resolves `dataDir` against the current working directory; `TpSourceReader`
  walks the configured eras through
  [`packages/read-tp-files`](../read-tp-files/index.md), classifies each file
  with its `TpFileNameService` and streams one `TpSourceFile` per file (era
  name, competition, folder on disk, type, filename, JSON-parsed content), one at a time. This is the pattern future
  data-type extractors reuse.

### Leagues, rules sets, eras and coaches

The first three steps send only external ids: each finds a batch 001 row by
its Name id and adds the same name under the TP system, so the TP league
lands on the curated tLoEG row whether or not BBL ran first. A name missing
from the catalog fails for that row.

- **TpLeaguesImportService** — attaches the TP id to the curated league
  named by `league.name`.
- **TpErasImportService** — attaches the TP id to each configured era and
  returns the curated eras the upserts answer with, keyed by name
  (`erasByName`). Also cross-checks TP's numeric rule-set code for
  consistency within each era's data directory, using
  `TournamentParserService.parse()` from `packages/parse-tp`.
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
  recorded error. Returns `competitionsByTpId` and `matchesByCompetitionTpId`.
- **TpCoachesImportService** — upserts every coach registered to a competition,
  read from each competition's inscriptions file(s) (either name form) via
  `InscriptionsParserService` from `packages/parse-tp`. Coaches are deduped
  globally by TP's stable `player.id` and keyed under three external systems:
  TP (canonical, by `player.id`), Name (by the coach's name), and NAF (by the
  coach's NAF number — only when present). Returns only its `ImportResult`:
  the server-side team import upserts each team's coach independently, from
  the roster file's own `coachTpId`/`coachName` (see
  [file-format-rosters.md](./file-format-rosters.md)), not from anything
  this step returns.

### Official team list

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

### Rosters

- **TpTeamKeysService** — collects each UUID's old numeric id for the run's team keys.
- **TpRosterFilesImportService** — calls `tpRosters.import` once per distinct
  (era, team key), since a roster file appears under every competition its
  team played in; the freshest [copy](./file-format-rosters.md#roster-copies)
  is sent. Each call sends the file's raw content, its era (from the directory
  it was found in) and the roster's
  match-snapshot-only players. The server upserts the team (keyed by
  roster id and name; race resolved by TP external id, skipped with an error if
  unresolved; coach upserted from the roster's own coach id and name, created
  if unknown; an existing coach keeps its stored name — see
  [import-tp-server/index.md](../import-tp-server/index.md)) and its players. A
  team seen under several eras is sent once per era; the era sync only adds,
  and each team era also records only its own era's roster ids. Returns
  `playerIdsByLineUpId` and `insertedPlayerIds` for the later steps.

### Player import

`TpRosterPlayersImportService` in `packages/import-tp-server` imports every roster player instance from `lineUps[]`, server-side, in the same `tpRosters.import` call that upserts the team.

- Each player's team era is the `teamEraId` that call's own team upsert just returned.
- Players carry only a TP external id (no Name external id — player names aren't unique).
- Returns `playerIdsByLineUpId`, consumed by the later career SPP and SPP-adjustment steps (match events resolve their players from the database instead).

#### Position resolution

- Each player's position comes from `TpPlayerPositionService.resolveCatalogPositions` (one batched `positions.resolveBatch` call per roster, over every distinct `lineUpMasterId` on it).
- If that fails but the player is a mercenary Big Guy (`isBigGuy: true`, e.g. "Giant" — no catalog entry in either `rosterMaster` array at all), the import falls back to a reused `isStarPlayer: true` Position keyed by the player's own inline `fallbackPositionName`, the same treatment a star player gets.
- A player whose team era or position (even via that fallback) can't be resolved is recorded as an error and skipped.

#### Mercenary characteristics

Because TP supplies no characteristics for a mercenary anywhere — the name is in no roster catalog, and the match-embedded `lineUps[]` entry for a hire carries no `ma/st/ag/pa/av` — each hire's characteristics come from the curated `position_rules_sets` row `tools/import-manual` writes in batch 001, applied before the source importers (`data/batches/001-initial-seed/position-characteristics-gap-fill.json5`).

- `TpMercenaryCharacteristicsService` reads that row from the database, once per distinct mercenary name per roster import, and caches it by rules set id for the run's hires.
- The service keeps no copy of the values itself: two copies of the same numbers could drift, and reading the real row removes that risk.
- The per-hire fallback runs only when the hire embedded no characteristics of its own, so a future TP payload that does supply them still wins.
- A mercenary position with no curated row at all, or a hire under a rules set no row covers, is recorded as an `ImportError` rather than silently leaving the characteristics unset.

#### Departed players from match snapshots

The player import also consumes `matchEmbeddedPlayersByRosterId` from `main.ts`'s pre-scan of `matchesByCompetitionTpId`.

- This is each match's `homeRosterPlayers`/`awayRosterPlayers` — a per-match roster snapshot parsed by `MatchParserService`, grouped by roster id.
- For each roster, the import merges these match-embedded players with `roster.players`, keyed by player id.
- A player who has since left/been replaced on the roster (absent from the standalone `rosters_<id>.json` file) is therefore still imported.
- `roster.players`' own data wins on conflict for a given id — see [file-format-rosters.md](./file-format-rosters.md) for why.

#### Player status

Each player's status (`active`, `dead`, `retired`, `temporarily_retired`) is
derived by `TpPlayerStatusService` from the `lineUps[]` entry's `state`
bitmask and `isActive` flag (see
[file-format-rosters.md](./file-format-rosters.md) for what the bits are
inferred to mean), checked in this order:

1. bit 8 — `dead`;
2. bit 16 — `retired` (TP does not tell a fired player from a retired one, and
   a temporarily retired player who then left is retired);
3. bit 8192 — `temporarily_retired`;
4. `isActive: true` — `active`;
5. `isActive: false` — `retired`: a player leaves a team by dying or by being
   fired or retired, and step 1 has ruled out dead;
6. anything else (no `isActive`) — unknown. A missing `state` matches no bit
   in steps 1–3, so an entry with `isActive` is still decided at step 4 or 5.

The source of the entry does not matter: a match snapshot is a download-time
picture of the player just like a roster file. The bulk import sends only one
copy of each team's roster, so players added to a team after that copy
was downloaded are known only from snapshots, and their snapshot `state` and
`isActive` are as trustworthy as a roster file's.

The status is sent with every player upsert that establishes one, so a
re-import replaces a status the player no longer has — one back from temporary
retirement becomes `active` again. An unknown status is left out, so it keeps
the stored one (from an earlier import or a
[manual fill](../import-manual/filling-missing-players.md)) rather than
clearing it. A star player hired through an
`inducements_roll` event has no `lineUps[]` entry, so no status is sent for
them and theirs stays unknown. The retirement below never touches them
either: their TP external id is not a `lineUps` id (it starts with `star-`).

Every roster import then retires the players who left: a stored TP player of
the team era with a numeric TP external id (a `lineUps` id) who is in neither
the roster file nor the match snapshots is no longer on the team, so he
becomes `retired` unless
already `dead` (a `dead` status is never downgraded). This is what turns a
formerly `active` player into `retired` when a roster-only import, such as the
live team import after a "fired" notification, no longer lists him. A player
who died but whose match has not been imported yet reads `retired` until that
match import sets `dead`. A roster file listing no players retires nobody, so
a truncated or failed roster can never retire a whole team. A player whose own
upsert failed still counts as present. The roster file is trusted as the
team's current players, so re-importing an older download retires players
added to the team since that download.

#### Current lasting injuries

A roster player's current lasting injuries come from three places.

- `nigglingInjuries` and `canPlayNextGame` are stated directly in the `lineUps[]` entry.
- Reduced characteristics are TP's own counts when the roster carries [`attributeModifiers`](./file-format-rosters.md#what-the-parser-extracts) on any player. A roster without them says nothing about reductions, so those are derived by comparing the player's own `ma/st/ag/pa/av` against the `lineUpMaster` template they were recruited from:
  - Advancement only ever moves a characteristic toward better, so any current value on the worse side of the template is an active, unhealed reduction.
  - The gap is how many reductions deep it is.
- Which side is "worse" depends on the rules set's declared format for that specific characteristic — under a target-number format Agility and Passing are targets the player rolls, so a lower number is better, while Armour is a target the opponent rolls, so a higher number is better — which is why the import reads the era's rules set, with its formats, from the database.
- One player can legitimately show an advancement on one characteristic and an injury on another at the same time.

A star player hired mid-season through an `inducements_roll` event has no `lineUps[]` entry, so TP publishes no live state for them: no lasting-injury values are sent, leaving the row's defaults.

#### Skills and characteristic increases

- `TpRosterPlayerSkillsService` (in `packages/import-tp-server`) writes each roster player's own skills in the same `tpRosters.import` call, naming each skill from the skill masters the roster file itself embeds; an id the file does not name resolves through a skill already carrying it as a TP external id.
- A roster player's `lineUpMaster.skills` are their starting skills; their own `skills` are the ones gained via advancement, mapped to `random`/`chosen` via TP's `isRandom` flag and numbered as [import-tp-server's Order of advancements](../import-tp-server/index.md#order-of-advancements) describes: they are taken in TP's per-skill row-id order (evidence of the order they were gained, which fits the spend wherever checked) when every one carries a distinct row id, else in list order, and only the reported SPP spend can confirm an order. A gained skill TP flags `isExtra` is recorded as a free extra.
- A match-embedded-only (departed) player gets no skills at all: their only surviving data is the bare skill id list of a [match snapshot](./file-format-match.md), with no starting/gained split, no `isRandom`, and no attribute values.
- Characteristic increases are TP's own counts when the roster carries `attributeModifiers` on any player. Otherwise they are derived by diffing the player's characteristics against the position template (or, without one, the position's stored values under the era's rules set), adding back outstanding reductions; an increase and a reduction on the same characteristic then cancel out. They are sent as characteristic entries, one per increase, ordered together with the gained skills.

### Player facts, hired stars and mercenary availability

- **Hired stars** are imported server-side, inside `tpMatches.import` (see
  [import-tp-server's star player hires](../import-tp-server/match-import.md#star-player-hires)):
  each match's call returns its hired star players' ids, which
  `TpMatchFilesImportService` collects for the SPP and lasting-injury steps.
  Star race/era availability comes from the official team list, not hires.
- **TpRosterPlayerFactsService** — reads each imported roster player's
  career SPP counts off the parsed roster files, keyed by DB player id, for
  the SPP adjustments.
- **Mercenary availability** is recorded server-side, inside `tpRosters.import`
  (see [import-tp-server's mercenary availability](../import-tp-server/index.md#mercenary-availability)):
  no official-list catalog carries a mercenary Big Guy, so its race/era
  availability is derived from the hires each roster import sees.

### Competitions and matches

- **TpAwardsReaderService** — parses every competition directory's `awards_*.json`
  file, each award's team linked through the directory's inscriptions files
  (`packages/parse-tp`), returning them and the folder on disk keyed by `${era}::${competition}` (the key
  `TpCompetitionSourcesService` groups its competitions by). A directory with no
  awards file is simply absent from the map (normal for an unfinished
  competition); a malformed file records an error and costs only that
  competition's awards. Two files in the same directory accumulate rather than
  overwrite.
- **TpCompetitionsImportService** — imports each collected competition in one
  `tpCompetitions.import` call, after the roster import. The call sends the
  tournament's id, name and slug, its matches' dates, the era directory's name, the
  roster ids of the roster files under its directory (every registered team,
  whether or not it played), and its parsed awards. The server upserts the
  competition, links those teams (`competition_teams`) and records its team
  trophy awards. See
  [import-tp-server's competition import](../import-tp-server/competition-import.md).
  Award files whose directory matches no collected competition are reported.
  `TpCompetitionIdResolverService` then resolves every imported
  competition's database id once, for the match files and the
  missing-trophy-awards pass.
- **TpMatchFilesImportService** — streams every `match_*.json` again and sends
  each raw to `tpMatches.import` with its competition's TP id, bracket and playoff
  places (an unplayed match's file is stored as a planned match, even one TP has
  since removed); [import-tp-server's match import](../import-tp-server/match-import.md)
  describes what the server does with it (upserting the match, importing the star
  players its teams hired, linking its teams, importing its events — see
  [file-format-match.md](./file-format-match.md) for the full decode table — and
  resolving its outcome). Runs after the competition import, since it needs the
  competition imported and both teams' team eras resolvable. Files are streamed
  again, so only one raw match is held in memory at a time; a file under a
  competition that was not imported, or that the competitions scan could not
  parse, is skipped. It returns the hired star players' ids, and which of them
  this run inserted.

### SPP reconciliation

- **TpSppAdjustmentsImportService** — reconciles `players.spp_adjustment` for
  every imported player. TP's own career SPP total is trusted. The roster
  import does not store it (this run sends `deferSppTotal`); it returns each
  player's total, and this step sends it as `reportedSppTotal`, writing
  `spp_total` (the reported total with not-yet-imported SPP backed out) and the
  gap to what the player's imported events explain. It is the only writer of
  `spp_total` in this run, so a re-run writes nothing new; a player created by
  this run has no total until this step. Because TP's total is
  career-wide and can include competitions not yet downloaded, each player's
  TP-reported career action counts are sent along so the server can price and
  discount those not-yet-imported events instead of misattributing them as
  unexplained adjustment. It then rechecks every confirmed advancement order
  of the players it wrote against the stored total and unspent SPP (see
  [Player advancement orders](../import-manual/player-advancement-orders.md)).
  A contradiction is an import error of this step, so the run exits
  non-zero, while the order stays as stored. Runs after match-file import,
  since it depends on `match_events.spp_value` already being populated.

### Lasting-injury history backfill

A final step, after match-file import, for the players this run inserted.
A current-state-only write records only what is outstanding now, so an injury
already healed before the first import that captured live state would leave no
trace anywhere. For each freshly-inserted player the server recomputes what
their imported match events say they have accumulated — niggling injuries and
stat reductions, deliberately not miss-next-game, which clears after one game
and would otherwise flag nearly every player who has ever been hurt — and,
when the current row is clean and the accumulated state is nonzero, writes
the accumulated values and immediately writes the real ones back, producing
the two history versions
`tools/review-player`'s "healed" stratum needs.

It must run after match events for a structural reason: `match_events` rows
foreign-key into `players.id`, so players are necessarily imported first, and
the accumulated data does not exist yet at player-insert time. It is scoped to
inserted players so an existing one does not collect a spurious history
version pair on every import. It therefore covers only players inserted
after it was introduced: the importer does not retroactively repair a
long-lived database carrying lasting-injury columns from a partial rollout,
which would take a data migration (see
[Changing data in a long-lived database](../database.md#changing-data-in-a-long-lived-database)).

`main.ts` orchestrates these in dependency order on
[cli-shared](../cli-shared/index.md)'s `runApp`, folding each step's
`ImportResult` into one summary through [import](../import/index.md)'s
`ImportRunSummaryService`, like `tools/import-bbl/src/main.ts`. The order is:

1. League.
2. Eras.
3. Rule sets (named by the curated eras the previous step returned).
4. The competition scan (producing `matchesByCompetitionTpId`, consumed by the match-snapshot pass and the match-file step below).
5. Coaches.
6. The roster files and TP's official team list, each scanned and parsed once client-side (the roster import call re-sends each file's raw content, which `TpRosterImportService.importRawRoster` parses a second time, server-side).
7. The skill-name scan.
8. The official team list import (races, positions, characteristics, keywords, starting skills and skill categories, sent as chunked `tpOfficialTeams.import` calls per rules set, with a timing summary printed as soon as that step finishes).
9. Roster import — teams, players and the players' own skills together, one `tpRosters.import` call per distinct era/roster pair (a roster id in more than one era is sent once per era; see [import-tp-server's architecture](../import-tp-server/index.md#what-it-owns)).
10. Roster player facts (career SPP counts).
11. Competitions (with their registered teams and trophy awards).
12. Match files (one `tpMatches.import` call per file, importing the match, its hired star players, its teams, its events and its outcome together — see [import-tp-server's match import](../import-tp-server/match-import.md)).
13. SPP adjustments.
14. The lasting-injury backfill.
15. Finally, missing trophy awards.

Why the order is what it is:

- The official team list import runs after coaches; it has no FK dependency on the earlier import steps.
- Roster import runs after it (each player resolves a position against the positions the official team list import already upserted).
- Competitions run after that because linking a registered team and awarding it a trophy both need its team era.
- Match files run after competitions because resolving a match's context needs its competition imported and both teams' team eras resolvable.
- SPP adjustments run last of the match-related steps because they depend on `match_events.spp_value`, which match-file import is what populates.

### Reference resolution

Where an import step needs the database id of an entity it does not create
itself — a competition's era, a team's race and coach, a position's race, a
player's position, a competition id — it asks the API to resolve that entity's
external id (see [RPC conventions](../api/rpc-conventions.md#reference-resolution))
rather than consulting a map built earlier in the same run. Each step resolves
everything it needs in one batched call and then looks the records up locally,
so the network cost is one round trip per step, not per record. A lookup that
fails in transport reports its misses as transport failures (see [import](../import/index.md)).

The ordering in `main.ts` matters — a race has to be upserted before a team
referencing it can be resolved — but resolution itself reads the database,
not a client-side id map built earlier in the same run.

Some maps deliberately remain. The player id map (`playerIdsByLineUpId`)
collects the ids the roster import's player upserts return and is handed to the
later steps that need them (career SPP, SPP adjustments). The others cannot
be answered by an external-id resolve: the competition scan's `competitionsByTpId` (each directory's
tournament and era), parsed
match data, a race's display name, `team_eras` rows (which
have no external ids of their own), classification and evidence sets, and
matches (which have no resolve procedure).

### Position keywords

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

## Related documentation

- [import-tp-server](../import-tp-server/index.md) — the server-side team/player import behind `tpRosters.import` and the live team import, and the server-side match import behind `tpMatches.import` and the live match import (see its [match-import.md](../import-tp-server/match-import.md)).
- [official-teams-import.md](../import-tp-server/official-teams-import.md) — the server-side official team list import behind `tpOfficialTeams.import` and the live official-teams import.
- [official-teams-requests.md](./official-teams-requests.md) — how the official team list is split into requests and how to read the timing summary.
- [file-format.md](./file-format.md) — the source JSON format.
- [keyword-target-decoding.md](./keyword-target-decoding.md) — type-3
  `Hatred`/`Animosity` skill-attribute decoding and skillMasterId curation.
- [unconfirmed-advancement-orders.md](./unconfirmed-advancement-orders.md) — the 19 TP players that had no automatically confirmed order, which of them were confirmed from the TP feed, and why the rest are not.
