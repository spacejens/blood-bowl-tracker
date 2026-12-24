# import-manual

`tools/import-manual/` imports hand-authored supplementary data into the
tracker. Unlike the system-specific importers (`tools/import-bbl/`,
`tools/import-tp/`), which each bring in one external system's data, this tool
lets a developer author a small amount of data by hand — new
leagues/eras/rules-sets/races/positions/coaches/teams, or extra external IDs on
records another importer will also touch. A new entity kind imported by a
source importer often needs matching manual data here.

Its first batch is applied before the system-specific importers, so a
hand-authored record (e.g. a race's full position list, or a team
pre-registered with a BBL numeric ID) already exists for those importers to
match against instead of creating a duplicate. The rest are applied after
them, to clean up names or attach external IDs the system data could not
supply. On a scratch import the BBL and TP importers then run once more,
because they read the advancement costs a later batch supplies (see
[Applying batches](batch-commands.md#operating-procedure)).

Its data is organised in once-applied, numbered batches; see
[Batches](batches.md).

## Configuration

Configuration is supplied through a JSON5 file, `import-manual-config.json5`, in
the tool directory (`tools/import-manual/`). It holds only the connection
settings — what to import is chosen on the command line (see
[Applying batches](batch-commands.md#commands)), not by a config key.
Top-level keys:

- `connection` — runtime settings for reaching the api-server to import into.
  The group itself is required.
  - `apiBaseUrl` — base URL of the running api-server. Defaults to
    `http://localhost:3000` if unset.
  - `apiToken` — **required.** The bearer token this tool authenticates with;
    the api-server rejects unauthenticated requests with `401`. Must match the
    `IMPORT_MANUAL_API_TOKEN` value in `apps/discord-bot/.env` (see
    [RPC conventions](../api/rpc-conventions.md)). Treat it like a password —
    `import-manual-config.json5` is git-ignored, so it is never committed.

Running the tool with the environment variable `IMPORT_CONFIG_ENV=production`
makes it read `import-manual-config.production.json5` from the same directory
instead. Both files have exactly the same shape and the same committed
template (`import-manual-config.example.json5`); they differ only in the
values they carry, so a production run can point at the production api-server
without disturbing the local-development config. Both are git-ignored.

See `import-manual-config.example.json5` for a worked example.

## Data files

[Data file format](data-file-format.md) describes the sections a data file can
hold and the fields of their entries, and links to the pages of the sections
that have their own.

## Re-running on a populated database

See [re-running.md](re-running.md): which names this tool owns, and why
nothing is ever deleted.

## Known curated data files

Every `.json5` file in the batch directories exists for a specific reason —
mostly to unify records the BBL and TP importers would otherwise create as
separate, duplicate rows. See [Curated data files](curated-files.md) for what
each file holds, and for the conventions to follow when adding to them.

## Data layout

The data lives in numbered batch directories under
`tools/import-manual/data/batches/` — see [Batches](batches.md) for the
layout, the naming and ordering rules, and how a change becomes a new batch.
The layout, the naming rule and the fill and repair schemas live in
[manual-batch](../manual-batch/index.md).

The batches are **committed to git** — unlike `tools/import-bbl/data` and
`tools/import-tp/data`, which hold bulky regenerable scrapes and stay
gitignored. A fresh checkout or a new worktree therefore already has the
reconciled dataset, and edits to it go through normal PR review.

Coach `name` values in the committed data are **pseudonyms** — a first name
plus a last initial — because this repository is public. This applies to
every batch's `coaches.json5` and to the coach names mentioned in batch 001's
`teams.json5` comments. Matching and re-import correctness are driven
entirely by `externalIds`, never by `name`, so the pseudonyms have no
functional effect on importing; the only visible consequence is that coaches
are displayed under their pseudonym in the running app. Keep new
hand-authored entries to the same convention, and do not "fix" a pseudonym
back to a real name.

## Run it

1. Copy the template and fill in real values:

   ```bash
   cp tools/import-manual/import-manual-config.example.json5 tools/import-manual/import-manual-config.json5
   ```

   `tools/import-manual/import-manual-config.json5` is git-ignored.

2. Build the tool, then run it:

   ```bash
   pnpm --filter @blood-bowl-tracker/import-manual run build
   ( cd tools/import-manual && node dist/main.js apply 001-initial-seed )
   ```

   `apply` applies the not-yet-applied batches, `apply <batch>` one batch;
   see [Applying batches](batch-commands.md#commands) for every command, its
   output and the order to run them in. This performs a real import against
   a running api-server (see `connection.apiBaseUrl`). Sample success
   output:

   ```text
   Applied batch 001-initial-seed.
   Imported 5 record(s) successfully.
   ```

   On failure the tool exits with a non-zero status. Collected errors (an
   unresolved reference, a rejected upsert) are printed one per line under
   `Import completed with <N> errors:`; an unexpected failure (missing argument,
   malformed JSON5, invalid file shape, an API that is unreachable when the
   run starts or when a batch is recorded) is printed as `Import failed:`.
   Only an API that stays unreachable for three requests in a row during the
   per-record writes of a batch or of a directory import stops the run early
   with exit 3 and `Import stopped early: …` (see
   [import](../import/index.md)'s early abort): the ledger read, the
   external-system bootstrap and the ledger write each fail on their first
   exhausted request, before three in a row can trip the breaker.

To import into the production api-server instead, keep a second config file
`tools/import-manual/import-manual-config.production.json5` (copied from the
same example template, with `apiBaseUrl` changed to `http://localhost:3001`),
run `flyctl proxy 3001:3000` from the repository root in another terminal,
and set `IMPORT_CONFIG_ENV=production` for the run:

```bash
( cd tools/import-manual && IMPORT_CONFIG_ENV=production node dist/main.js apply )
```

On a long-lived database run only a plain `apply`; see
[Applying batches](batch-commands.md#operating-procedure).

See [Running import tools against production](../discord-bot/production-imports.md).

## Architecture

- **ImportManualConfigService** — loads `import-manual-config.json5` (JSON5),
  exposing the api-server base URL via `getApiBaseUrl()`.
- **BatchCatalogService** — finds and validates the batch directories.
- **BatchContentHashService** — computes a batch's content hash.
- **BatchLedgerService** — the applied-batch ledger, kept over the API.
- **BatchRunnerService** — applies the unapplied batches and handles
  `mark-applied`.
- **ImportManualCliService** — maps the command line onto those services or
  onto an ad hoc directory run.
- **ManualDataReader** — reads every `.json5` file in the target directory,
  validates each against a Zod file-shape schema, and pools all sections.
- **ReferenceResolverService** — translates each data file's `{ system, id }`
  pairs into the API's `{ externalSystemId, externalId }` shape and resolves
  cross-references through the API's `resolve`/`resolveBatch` procedures
  (see [RPC conventions](../api/rpc-conventions.md#reference-resolution)),
  recording an `ImportError` per unresolved reference.
- **ExternalSystemsProcessor** — bootstraps every external system referenced in
  the pooled data, building a name → id map.
- **Entity processors** (rules sets, skills, skill categories per rules set,
  keywords, leagues, eras, races, positions, position characteristics, position
  starting skills, position skill categories, coaches, teams, competition
  groups, competitions, SPP award values, advancement costs, trophies, trophy
  awards, player advancement orders, incomplete-player fills, lasting-injury
  repairs) — each resolves its
  references and calls the shared `*ImportService` from [packages/import](../import/index.md). The positions processor
  additionally calls `syncRaceEras` to set race/era availability; a curated
  pair whose race has no `race_eras` row for that era fails that position's
  availability sync with one recorded error (the `race_eras` rows come from
  the BBL and TP importers, so a pass that runs before them reports it and a
  later pass succeeds). The
  position-characteristics processor runs after both rules sets and
  positions, resolving both refs before syncing the whole batch, the same way
  the SPP award values processor does. Every file in a batch directory is
  pooled section-by-section by the reader before any processor runs, so the
  gap-fill file can declare the position it references alongside the
  reference itself. The competitions processor depends on eras and
  competition groups, so it runs after both, and always sends an empty
  `teamEraIds` list, which the API treats additively and so never detaches an
  imported competition's teams.
- **ManualImportService** — orchestrates the reader, the bootstrap, and the
  entity processors in dependency order, aggregating one `ImportResult`.

`main.ts` hands the command line to `ImportManualCliService` and prints its
outcome on [cli-shared](../cli-shared/index.md)'s `runApp`, with the same
console/exit-code contract as `tools/import-tp/src/main.ts`.
