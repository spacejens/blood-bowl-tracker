# import-shared

`packages/import-shared` holds the pure, I/O-free import rules a bulk import
and a live import must apply identically. The client-side
[import](../import/index.md) package (and through it every `tools/import-*`)
and the server-side [import-tp-server](../import-tp-server/index.md) package both
depend on it, so a change here reaches bulk and live imports together.

## What it owns

- **`NameExternalIdService`** — the "Name" external-id formats. A team's is its
  name in lower case, so a source that writes the name in other casing still
  reaches the same team; the other entities keep the name's own casing.
- **`ImportResultService`** — `ImportError`/`ImportResult` construction, typed
  with `packages/api-contract`'s types. `error` builds a data error (no kind);
  `warning` builds one of kind `warning`, for a notice the run's data is
  complete without. This includes the errors for confirmed
  advancement orders that the SPP adjustments sync finds contradicting the
  stored SPP, worded alike for bulk and live imports.
- **`UpsertRecorderService`** — per-item upsert error recording. A call that
  never completed because of a network- or socket-level failure is recorded with kind `transport`: undici's
  `fetch failed` (what the [api-client](../api-client/index.md) rethrows once
  its retries run out), a request timeout, or a socket-level error code
  anywhere in the thrown error's `cause` chain. An HTTP error status is a
  settled answer and stays a data error, except a 502, 503 or 504: the proxy
  in front of the API answered it on every one of the api-client's retries
  while the API was restarting or briefly gone, so it is recorded as
  `transport` too. A transport failure's recorded message
  also names what its `cause` chain says (`transportCauseSuffix`): the error
  code and message of up to four object causes, plus the bytes sent and
  received when a cause is a socket error that reports them. undici's bare `fetch failed` does not say why the
  connection failed.
  `toImportError` builds that error (message, cause and kind) for `record` and
  for the catch sites in `packages/import` that record a failure themselves:
  `ExternalSystemBootstrapService`, `ReferenceLookupService` and
  `PlayerLookupService`. `isTransportFailure` exposes the
  classification, which `packages/import`'s `BatchBufferService` uses to tag
  the per-item errors of a failed batch request.
  An `ApiUnreachableError` (what the api-client throws once the API has
  stayed unreachable) is never recorded: `record` rethrows it, and
  `rethrowIfApiUnreachable` lets every other catch site in the import tools
  do the same, so the run stops (see [import](../import/index.md)). It is
  found in the thrown error's `cause` chain too (`findApiUnreachable`).
  The server-side live import never meets it.
- **`CompetitionTypeService`** — the at-most-three-days cup-versus-season span
  rule. `tools/import-bbl` classifies competitions through it, by way of
  `packages/import`'s re-export.
- **`MatchDateRangeService`** — the earliest and latest of a competition's match
  dates and the days between them, which `CompetitionTypeService` classifies
  by. Used by BBL, TP bulk and TP live.
- **`JourneymanRuleService`** — the journeyman rule: a player named
  "Journeyman" in a basic position. A line-up sets the marker whenever its
  skills list Loner (`lonerListed: true`), even a snapshot taken before the
  player was recruited, and otherwise leaves it alone. A later roster that
  shows him without Loner, or renamed, clears it. A roster states the marker
  for a player named Journeyman in a basic position from whether it lists
  Loner, and leaves the stored marker alone when it cannot check
  (`lonerListed` undefined: a roster entry without a skills group, or no
  Loner skill ids to read it against); any other roster player is unmarked.
  Used by BBL, TP bulk and TP live. The importers leave a detected
  journeyman's gained Loner out of the skills they send, and the server keeps
  [one starting Loner row](../database/star-player-points.md#player-advancements)
  for him.
- **`RosterCopyPrecedenceService`** — which downloaded copies of one TP roster
  count: the one whose newest match finished last, a copy with no finish
  instant counting as older than any with one. The TP import sends one of the
  tied copies (see [roster
  copies](../import-tp/file-format-rosters.md#roster-copies)); the
  manual-import planner counts every tied copy.
- **`TpPlayerFreshnessService`** — which copy of one TP player is fresher: the
  one with the higher career total; at equal totals the one with the lower
  unspent figure, since unspent SPP only rises with the total; the later one
  read when that does not decide. It also gives the highest of each career
  counter across copies. Used by TP bulk and TP live.
- **`TpPlayoffShapeService`** — which stages a TP season's playoff has for 6, 4
  or 2 playoff places, and how many matches the whole bracket has (6, 4 or 1).
  The server classifies a match's stage from the stages; the bulk import finds
  an incomplete download from the match count. Any other number of places has
  no known shape, which the server reports.

## Why the Name ids must be shared

The Name ids are identity-critical: if the bulk and live sides wrote different
strings, a live and a bulk import of the same coach, team or position would
create two rows.

## Dependencies

Its only workspace dependencies are `packages/api-contract` (types) and
`packages/domain-enums`. That keeps it usable from both sides of the
[client/server boundary](../architecture.md#clientserver-boundary), where it
is one of the deliberate two-sided packages.

## Development

```bash
pnpm --filter @blood-bowl-tracker/import-shared run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/import-shared run verify  # build + lint + typecheck + format + test
```
