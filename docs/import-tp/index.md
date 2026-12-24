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
[Leagues, rules sets, eras and coaches](./catalog-import.md#leagues-rules-sets-eras-and-coaches)).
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

The import steps are described in three topic pages:

- [League catalog, coaches and official team list](./catalog-import.md) — the
  league, eras, rules sets and coaches, the official team list, and position
  keywords.
- [Roster and player import](./player-import.md) — teams, players and their
  status, injuries and skills, hired stars and mercenaries, and the
  lasting-injury history backfill.
- [Competitions, matches and SPP](./competitions-and-matches.md) — competitions
  with their awards, match files, and SPP reconciliation.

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

A downloaded file that is not valid JSON costs only itself: the scan that
reads it goes on with the next file. Several scans read the same kinds of file,
so each bad file is normally recorded as an error by at least one of them:

| Kind of file                                                                                       | Recorded by                                                          |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| base `tournament_<slug>.json`                                                                      | the competition scan, and the eras step for its rules-set code check |
| `match_<id>.json`, `rosters_masters?ruleSet=<id>.json`, tournament subpages and unrecognised files | the competition scan                                                 |
| `inscriptions_*.json`                                                                              | the coaches step, and the awards reader for its award-to-team links  |
| `rosters_<id>.json`                                                                                | the roster scan                                                      |
| `awards_*.json`                                                                                    | the awards reader                                                    |

The skill-name scan and the match-file step skip such a file silently. A
configured era directory that does not exist still ends each scan that meets it.

### Run order

`main.ts` orchestrates the import steps in dependency order on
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

## Related documentation

- [catalog-import.md](./catalog-import.md) — importing the league catalog, coaches and the official team list.
- [player-import.md](./player-import.md) — importing rosters and players.
- [competitions-and-matches.md](./competitions-and-matches.md) — importing competitions and matches, and SPP reconciliation.
- [import-tp-server](../import-tp-server/index.md) — the server-side team/player import behind `tpRosters.import` and the live team import, and the server-side match import behind `tpMatches.import` and the live match import (see its [match-import.md](../import-tp-server/match-import.md)).
- [official-teams-import.md](../import-tp-server/official-teams-import.md) — the server-side official team list import behind `tpOfficialTeams.import` and the live official-teams import.
- [official-teams-requests.md](./official-teams-requests.md) — how the official team list is split into requests and how to read the timing summary.
- [file-format.md](./file-format.md) — the source JSON format.
- [keyword-target-decoding.md](./keyword-target-decoding.md) — type-3
  `Hatred`/`Animosity` skill-attribute decoding and skillMasterId curation.
- [unconfirmed-advancement-orders.md](./unconfirmed-advancement-orders.md) — the 19 TP players that had no automatically confirmed order, which of them were confirmed from the TP feed, and why the rest are not.
