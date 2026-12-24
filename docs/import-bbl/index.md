# import-bbl

`tools/import-bbl/` imports data from the BBL league website into the tracker
via the API. The source data is a `wget` mirror: a folder of HTML pages named
`default.asp?p=<type>&<params>`, encoded Windows-1252 (the pages declare ISO-8859-1).

## Configuration

The tool reads its configuration from a JSON5 file in the tool directory. See
[Configuration](configuration.md) for every field.

## Run it

1. Copy the template and fill in real values:

   ```bash
   cp tools/import-bbl/import-bbl-config.example.json5 tools/import-bbl/import-bbl-config.json5
   ```

   `tools/import-bbl/import-bbl-config.json5` is git-ignored, so your
   configuration is never committed.

2. Run the tool from the `tools/import-bbl/` directory so the config file is
   picked up automatically:

   ```bash
   pnpm --filter @blood-bowl-tracker/import-bbl run start
   ```

To import into the production api-server instead, keep a second config file
`tools/import-bbl/import-bbl-config.production.json5` (copied from the same
example template, with `apiBaseUrl` changed to `http://localhost:3001`), run
`flyctl proxy 3001:3000` from the repository root in another terminal, and
set `IMPORT_CONFIG_ENV=production` for the run. See
[Running import tools against production](../discord-bot/production-imports.md).

## Architecture

Its sibling is [import-tp](../import-tp/index.md): the same domain data
usually exists in both sources, so behavior added to one importer is usually
wanted in the other. It reads the mirror's files through
[read-bbl-mirror](../read-bbl-mirror/index.md), while every BBL page-type and
HTML interpretation stays in this tool. Competitions are classified as cups
or seasons through [import-shared](../import-shared/index.md)'s
`CompetitionTypeService`, and every upsert goes through
[import](../import/index.md).

Each module, from reading the source pages to importing bounties, is described in
[Import modules](modules.md).

### API calls and re-runs

API calls go through `packages/import` — the shared import services that other
`tools/import-*` tools reuse — which in turn call the API through
`packages/api-client`. No tool talks to the API directly.

Imports are close to idempotent, but not exactly: re-running never creates
duplicates (records are matched by their external IDs), yet the same import can
still change the database. For example, another tool may have altered the
underlying data since the last run, or import-bbl may have been improved to
extract more than before — in which case existing records are updated.
Re-running is always safe and fills any gaps left by transient failures.

### Reference resolution

Where an import step needs the database id of an entity it does not create
itself — an era's league and rules sets, a competition's era, a team's race
and coach, a player's position, a competition id — it asks the API to resolve
that entity's external id (see
[RPC conventions](../api/rpc-conventions.md#reference-resolution)). Each step
resolves everything it needs in one batched call and then looks the records up
locally, so the network cost is one round trip per step, not per record.
When that one call fails in transport, the step records the failure once and
tags every miss that depends on that call as a transport failure too. A miss
that does not depend on it, such as a reference the source never supplied, stays
a data error, so the run exits 2 (a re-run is expected to fix it) only when no
data errors remain (see [import](../import/index.md)).

A page or match whose import throws is recorded as an error and the run goes
on, except an `ApiUnreachableError`: exit 3, see [import](../import/index.md).

The ordering in `main.ts` matters: a race has to be upserted before a team
referencing it can be resolved. `main.ts` runs on
[cli-shared](../cli-shared/index.md)'s `runApp` and folds every step's
`ImportResult` into the printed summary and exit code through
[import](../import/index.md)'s `ImportRunSummaryService`.

Some maps deliberately remain. The player maps (`playerIdsByPid`, plus
`teamEraIdsByPid` for trophy awards and `eraIdsByPid` for bounties) start
from what the player upserts return and are completed from the database by
[PlayerReferencesModule](modules.md#playerreferencesmodule) before being handed to match events, trophy awards and
bounties. The bounties step also gets each imported match's id, date and era
(`importedMatchesByBblId`) and the deaths the match-events step recorded
(`deathsByMatchId`), since a death's causer is only known from the parsed
events. The others cannot be answered by an
external-id resolve: payload carriers that get re-upserted later (`competitionsByBblId`,
`teamsByCode`, `racesByRaceId`), a race's display name (`racesByBblId`), a
team-to-race relationship (`teamRaceIdsByCode`), `team_eras` and `race_eras`
rows (which have no external ids of their own), derived classification and
evidence sets, and matches (which have no resolve procedure).

## Data types

What the importer reads and how each entity is keyed: see
[data-types.md](data-types.md). See also [file-format.md](file-format.md) and
[prototype.md](prototype.md).
