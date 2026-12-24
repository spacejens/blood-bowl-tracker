# import

`packages/import` is the shared import orchestration every `tools/import-*`
CLI uses to send data to the tracker: generic upsert bookkeeping plus one
import service per entity, each calling [api-client](../api-client/index.md)
to reach a deployed api-server. A change here reaches all importers at once.

## What it owns

- **Upsert bookkeeping** — `ImportRunnerService`, `BatchBufferService` and
  `ExternalIdResolverService`, plus `PlayerLookupService`, which looks
  players up with their team era and era (`players.lookupBatch`) in chunks
  and records a failed chunk as an import error.
  `ReferenceLookupService.lookupMap` resolves a step's references in one
  batched call; when that call fails in transport it answers an empty
  `ResolvedReferences` carrying a `transport` error, which the caller records
  once and uses, through `ResolvedReferencesService`, to tag its own "could
  not resolve" errors `transport` too (any other failure leaves them data
  errors).
  `ExternalSystemBootstrapService`, which upserts the external systems a step
  needs, answers a transport failure as a `transport` error as well, so a run
  that failed only there ends with exit 2.
  None of them records an `ApiUnreachableError` (what the
  [api-client](../api-client/index.md) throws once the API has stayed
  unreachable): `BatchBufferService`, `PlayerLookupService`,
  `ReferenceLookupService` and `ExternalSystemBootstrapService` rethrow it
  through `UpsertRecorderService.rethrowIfApiUnreachable`, as `ImportRunnerService`'s
  recorder does, so the run stops (see the early abort below).
- **The run summary** — `ImportRunSummaryService`, which folds every step's
  `ImportResult` into the lines an import CLI prints and its exit code,
  grouping the errors by kind (`data` when an error carries none):
  - **exit 1** — at least one data error, or a step that reports failure
    without any error to explain it:
    `Import completed with <N> errors:` and one indented `- <message>` line
    per data error on stderr. Data errors win over transport failures.
  - **exit 2** — no data errors, but at least one transport failure (a call
    that never completed because of a network- or socket-level failure,
    client to server or server to database, or that got a 502, 503 or 504
    on every one of the api-client's retries, which a re-run is expected to
    fix):
    `Import finished without data errors, but <N> transport failure(s) kept records from being imported; re-running the import is expected to fix them:`
    and the list on stderr.
  - **exit 0** — only warnings, or nothing:
    `Imported <N> record(s) successfully.` on stdout.

  Kinds beyond the one leading the output follow it on stderr in their own
  sections, `<N> transport failure(s) kept records from being imported; ...`
  and `<N> warning(s):`; warnings are listed even on exit 0.
  [import-bbl](../import-bbl/index.md) and
  [import-tp](../import-tp/index.md) build their outcome with it, and print
  it from [cli-shared](../cli-shared/index.md)'s `runApp`.
- **The early abort** — `ApiUnreachableAbortService`, the `abortHandler`
  [import-bbl](../import-bbl/index.md), [import-tp](../import-tp/index.md)
  and [import-manual](../import-manual/index.md) pass to `runApp`. When the
  API has stayed unreachable (the [api-client](../api-client/index.md)'s
  `ApiUnreachableError`, after 3 requests in a row used all their retries),
  the run stops and ends with:
  - **exit 3** — `Import stopped early: the API could not be reached after <N> consecutive requests that had used all their retries. Records sent before that were imported; re-running the import is expected to import the rest.`
    on stderr. The errors the run collected before stopping are not
    printed; a re-run reproduces any real data error. A request whose
    retries all failed that is not yet the third in a row (a short restart
    or deploy) does not stop the run: it is recorded as a transport
    failure, so the run can still end with exit 2.
- **Entity import services** — coaches, teams, players, matches, trophies,
  bounties and the rest, each calling api-client.
- **The shared upsert plumbing** (`createUpsertImportServiceBase`). For
  entities with exactly one upsert call, the import service is a declarative
  subclass supplying only the client resource it upserts through and the
  wording of its per-item error message, giving it the base class's shared
  `upsert(data, errors)` method. A subclass may still add its own
  entity-specific extra method alongside it.
- **Two kinds of hand-written exception.** Entities with more than one
  _upsert_ entry point stay hand-written, since the base class's single
  `upsert` method can't express two upsert entry points. `ExternalSystems`,
  `SppAwardValues` and `AdvancementCosts` stay hand-written for a different
  reason: an underlying resource that isn't shaped like a plain upsert.
- **The import tools' config services** — `createImportConfigServiceBase`
  (connection getters plus the `IMPORT_CONFIG_ENV` production-file swap, over
  [config-loader](../config-loader/index.md)) and
  `createSourceConfigServiceBase`, so each tool's config and source-config
  services are declarative subclasses supplying only their own file name, env
  var and DI token.
- **Read calls for contract procedures** — `listCompetitionGroups`, backing
  `competitionGroups.list`.
- **Re-exports** — `packages/api-contract`'s `ImportError`/`ImportResult`
  types and [import-shared](../import-shared/index.md)'s result, Name-id,
  cup-rule, match date range, TP player freshness, playoff shape and
  upsert-recorder services, under their established names.

## Why a config-object factory

The base services are class factories taking a config object, not an abstract
class with template methods like
[review-harness](../review-harness/index.md)'s `ReviewServiceBase`. What varies
per entity here is only _data_ (which client resource, what error wording),
not _behavior_, and a config object expresses that directly. This is the
"class factory for a base service" exemption (case 5) in `CLAUDE.md`'s
"Service vs. loose function".

## What it does not own

- **Per-entity parsing.** The BBL and TP entity import services look similar
  but genuinely differ in what they extract, so they stay per-tool (see
  [import-bbl](../import-bbl/index.md) and [import-tp](../import-tp/index.md)).
- **Rules a live import must share.** The server-side `packages/import-tp-server`
  deliberately does not depend on this client-side package, so the rules both
  must apply identically live in [import-shared](../import-shared/index.md).

## Development

```bash
pnpm --filter @blood-bowl-tracker/import run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/import run verify  # build + lint + typecheck + format + test
```
