# RPC Conventions

Every procedure in the API is exposed through `packages/api-contract` and
dispatched over [oRPC](https://orpc.dev/)'s native RPC transport (not
REST/OpenAPI), implemented in `packages/api-server`.

## Authentication

Every `/rpc` request must carry an `Authorization: Bearer <token>` header. The
server (`packages/api-server`) accepts one token per known network caller —
`tools/import-bbl`, `tools/import-tp`, and `tools/import-manual` — configured
as the `IMPORT_BBL_API_TOKEN`, `IMPORT_TP_API_TOKEN`, and
`IMPORT_MANUAL_API_TOKEN` environment variables of the hosting
`apps/discord-bot` process (see [discord-bot](../discord-bot/index.md)).
`apps/discord-bot` itself needs no token: its own commands call
`packages/game-data` in-process, never over HTTP.

A request with no header, a malformed header, or a token matching no
configured caller is rejected before it reaches any procedure, with HTTP `401`
and the body `{"error":"Unauthorized"}`. This is authentication only: every
authenticated caller can invoke every procedure. Tokens are compared in
constant time, and rejections are logged at warn level (the caller is unknown
by definition, so only the method and path are logged).

Callers send the header through `packages/api-client`, which attaches it to
every request, taking the API base URL and token from the calling tool's own
configuration.

## Client transport resilience

The API client sends every request through a resilient fetch wrapper (see
`packages/api-client/src/resilient-fetch.service.ts`) rather than the global
`fetch`. It bounds every individual attempt with a timeout and retries a
failed attempt a fixed number of times with exponential backoff in between.
The timeout, retry count, and backoff are fixed constants in the client;
there is deliberately no configuration surface for them. The timeout is
generous rather than tight because `matches`/`matchEvents` upserts arrive
in chunks of up to 500 items and the server processes a batch's items
sequentially, so a healthy chunk can legitimately take well over a minute —
the timeout only needs to catch a connection that has actually stalled, not
shave time off a slow-but-working one. It bounds the whole request/response
exchange, including the caller reading the response body after the wrapper
returns — a response still being read when the timeout expires aborts
mid-stream, outside the retry loop, and reaches the caller unretried.

An attempt is retried when `fetch` itself throws (a network failure, a
connection reset, or the timeout aborting a stalled request) or when the
response carries a `502`, `503`, or `504` status — the
gateway/infrastructure statuses a Fly machine restart or an overloaded
upstream actually produces. A bare `500` is deliberately **not** retried: it
means the server ran and threw, which every retry would reproduce
identically, and because each importer continues past a failed record
rather than aborting the run, retrying every `500` would turn one systematic
server-side fault into a multi-hour stall across an entire import instead of
a fast, loud failure. A `4xx` is likewise never retried, since it means the
API rejected the record as bad or incomplete and would reject it identically
on every retry; every other non-retried response (2xx, 3xx, `500`) is
returned to the caller immediately and unchanged. When every attempt
fails, the last error or the last retryable response reaches the caller
exactly as an unretried failure would.

This matters because every import here works by upserting, which makes a
repeated request safe, and because a full import can run for hours while any
merge to `main` redeploys production underneath it. Retries need no special
reporting: each tool's existing per-record pass/fail output already covers
the outcome.

## Standard procedures

Most importable entities expose an `upsert` procedure (e.g.
`coaches.upsert`, `externalSystems.upsert`) — see [Imports](imports.md) for
what upsert means and when it's used. An upsert's response is the resulting
record with an added `created` boolean field, distinguishing "a new record
was created" from "an existing record was found and updated" without
relying on a status code.

Most entities that expose `upsert` also expose `upsertBatch`, which takes a
non-empty array of the same inputs and answers with an array of per-item
results, index-aligned with the request. Batching exists because the import
tools otherwise make one network round trip per record — hours of wall-clock
time on a full production import. It collapses network round trips only: the
server still performs one database upsert per item, sequentially, in input
order.

Each item gets its own result: either success, with the stored record and
whether it was created, or failure, with an error message (see
`batchUpsertProcedure` in `packages/api-contract/src/batch-upsert-procedure.ts`). Batch procedures
therefore declare no `CONFLICT` or `BAD_REQUEST` contract errors: those
failure modes are per-item, so one bad item never costs its siblings their
upserts. An unexpected server error is not downgraded that way — it is thrown
as a normal RPC error and fails the whole batch, because a partial import
must never be reported as a complete one.

A handful of entities deliberately expose `upsert` without `upsertBatch`. The
reason is always the same shape of reason: the entity is a small, low-volume
dataset — often hand-curated, sometimes just naturally small — so collapsing
round trips would save nothing worth the extra procedure. Which entities those
are shifts as the data model grows, so
this document does not name them — each exempt router carries its own comment
in `packages/api-contract/src/contract.ts` explaining why that particular
entity is exempt.

**Standard entity routes are built, not written.** Each entity's block is
assembled from shared, composable pieces rather than spelled out by hand, so
the routine upsert/batch/resolve procedures stay uniform across entities
without repetition. An entity that adds a procedure of its own
(`positions.syncRaceEras`, `matches.resolveOutcomes`, the players
SPP-adjustment syncs, `competitionGroups.list`) composes only the pieces that
apply to it and hand-writes the rest, so the extra procedure stays visible at
its own block. A few entities — `sppAwardValues`, `advancementCosts`, `trophyAwards` and
`externalSystems` — stay fully hand-written because they use a different
upsert handler or return a different result shape; each carries its own
comment in `packages/api-contract/src/contract.ts` saying why. The assembly
mechanism itself is `RpcRouterFactoryService`
(`packages/api-server/src/rpc-router-factory.service.ts`). The hand-written
procedures live in injectable route services it calls, grouped by family:
`CuratedEntityRoutesService`, `PlayerRoutesService`, `RulesSetRoutesService`,
`MatchRoutesService` and `TpRoutesService` (each in
`packages/api-server/src/*-routes.service.ts`).

## Reference resolution

Every entity kind an import tool references by external id across files,
phases or tools (see `packages/api-contract/src/contract.ts` for which ones)
additionally exposes
`resolve` and `resolveBatch`. These answer "which record does this
`(external system, identifier)` pair name?" without writing anything:
`resolve` takes one pair, `resolveBatch` a non-empty array of pairs and
answers with an index-aligned array.

An answer says whether the pair names a record and, if it does, that record's
id (`ResolveResultSchema` in `packages/api-contract/src/resolve-procedure.ts`).
A miss is never an error. An unresolved reference is an expected outcome —
a typo in a hand-authored data file, or a reference to a record no import
step has created yet — and the caller decides what it means (the import
tools record one `ImportError` and skip the entry). Both procedures
therefore declare no contract errors at all.

This is the read-only half of the lookup every `upsert` already performs
internally to find an existing record, exposed as its own capability. It is
why the import tools need no in-memory, same-run-only reference map of their
own: because every `upsert` persists immediately, any record created
earlier — in this run, an earlier phase, or a different tool entirely — is
already resolvable.

Matches, match events, trophy awards, SPP award values, advancement costs and external systems
deliberately have no resolve procedure: nothing references them by external
id across files, phases or tools.

Bounties expose `resolve` and `resolveBatch` on the standard routes, because
the bounty import references them by external id.

Players resolve for `tools/import-manual`, whose curated `trophyAwards`,
`playerAdvancementOrders`, `incompletePlayerFills` and `lastingInjuryRepairs`
entries name a player by an external id the [BBL](../glossary.md#bbl) or
[TP](../glossary.md#tp) importer created in an earlier phase.

Players also expose `lookupBatch`, a variant of `resolveBatch` whose found
answer also carries the player's current team era and its era (see
`PlayerLookupResultSchema` in
`packages/api-contract/src/schemas/player-lookup.ts`). The
[BBL importer](../import-bbl/index.md#playerreferencesmodule) uses it to link
match events, bounties and trophy awards to players that are already in the
database but were not upserted by the current run, for example because their
team failed to import. Like the resolve procedures it declares no contract
errors.

Trophies carry a variant of this: `trophies.resolveByName` answers the same
`{ found, id }` shape, but keyed by the trophy's curated `name` rather than
an `(external system, identifier)` pair — trophies carry no shared external
id (see [import-manual](../import-manual/index.md#trophies)), so a name is
the only identity a curated reference has to quote.
`tools/import-manual`'s curated `trophyAwards` entries use it, to name the
trophy an entry awards.

## Other procedures

Not every procedure is upsert-shaped. Some entities instead — or in addition —
expose a custom procedure that either recomputes data already in the database
or syncs a caller-authored batch of rows by their own natural key, rather than
importing records identified by an external id — `sppAwardValues.sync`,
`advancementCosts.sync`, `matches.resolveOutcomes`,
`positions.syncRaceEras`, `positionRulesSets.sync` and
`players.syncScrapedSppAdjustments`/`syncReportedSppAdjustments` are current
examples of the pattern, not an exhaustive list. Because nothing is identified
by an external id, these have no external-id conflict to detect and no
`created` boolean to return: they answer with what was actually written — at
minimum the resulting row or record ids, occasionally alongside a small
summary of what changed. Where the recomputation can fail for individual
entries, those failures come back in the same response rather than as a thrown
error, so one bad entry never costs its siblings their results;
`matches.resolveOutcomes` reports which matches it could not resolve an
outcome for, rather than throwing. As with the batching exceptions above, the
router's own comment and result schema in
`packages/api-contract/src/contract.ts` explain why a given procedure is
shaped this way instead of as an upsert, and its exact result shape.

### Caller-authored syncs

A sync that writes a caller-authored batch (for example
`sppAwardValues.sync`, `advancementCosts.sync` or `positions.syncRaceEras`)
validates the whole batch before writing anything. A batch that
names one natural key twice, or an entry that references a row that does not
exist, fails the whole call with `BAD_REQUEST` naming the offending entry,
instead of a raw database error or an entry silently left out; the import
tools record it as one `ImportError`. `advancementCosts.sync` also rejects a
cost whose kind and skill disagree: a granted-skill cost must name a skill
and no other kind may. `positions.syncRaceEras` only ever adds
availability links, so a pair repeated within its batch is not an error: it
lands as one link. `positionRulesSetSkillCategories.sync` replaces each named
pair's whole category set. A category the entry leaves out is flagged removed,
so a caller always sends the complete set.

### Player fills and lasting reductions

`players.fillIncomplete` writes one caller-authored player at a time: the
complete data a manual import batch supplies for an existing TP player whose
import left it incomplete. Every check runs before anything is written, and a
refusal is `BAD_REQUEST`. Re-sending the data of a player already complete
with exactly that data answers `unchanged` and writes nothing.

`players.recordLastingReductions` records the lasting stat reductions of one
TP player. The caller sends only the player id: the server derives the counts
from the player's stored data. It refuses a player who does not exist, is not
a TP player, is a star player or is still incomplete, with `BAD_REQUEST`; these
checks run first. For any other player it answers `unchanged`, writing nothing,
when a reduction is already stored or the stored data shows none.

The procedures are declared in `packages/api-contract/src/contract.ts`; their
checks and refusals are in the services under
`packages/game-data/src/player-fill/`.

### Read-only procedures

A procedure may also be plainly read-only, existing because a caller needs data
that no `upsert` call's input or output can give it. Such a procedure writes
nothing, and declares no contract errors. Current examples:
`competitionGroups.list`: `tools/import-bbl` holds the `competitionGroupId` of
each competition it imports, but needs that group's curated _name_ to build a
trophy's BBL external id, and no `upsert` response carries it.
`skillRulesSets.list`: a caller that already holds a skill's id from its own
`skills.upsert` response needs the rules sets and categories that skill
belongs to, which `upsert` cannot answer either. `positionRulesSetSkills.list`
is a related shape for a position: given a position id, it answers the
position's starting skills per rules set. A star player's exclusive skill is
not called out separately in this response — a caller identifies it by
checking `skillRulesSets.list` for the `unique` category instead.
`playerSkills.list`: given a player id, answers every skill recorded for that
player — starting and gained alike — which `upsert` cannot answer either,
since it only ever writes the skills it is given, not the player's full set. Each row it answers says whether the skill is a free extra, which the server can mark on its own (from a trophy award, or for a gained Hatred) even when the caller never sent it.

`manualImportBatches.list` and `manualImportBatches.record` are
`tools/import-manual`'s ledger of applied curated-data batches (see
[import-manual batches](../import-manual/batches.md)). Neither is an entity
upsert: a batch has no external ids, only its directory name and a content
hash. `record` answers `created: false` for a batch already recorded with the
same hash, so a retry is safe, and `CONFLICT` for one recorded with a
different hash — an applied batch was edited.

### Source-specific imports

Four procedures are coarse, source-specific imports rather than entity upserts:
`tpRosters.import`, `tpMatches.import`, `tpCompetitions.import` and
`tpOfficialTeams.import`. `tpRosters.import` takes one TP roster exactly as
TP's API returns it and upserts its team and players server-side, in-process
through `packages/import-tp-server`. It exists so a client-only tool can import
a roster in one call without orchestrating the individual upserts itself, and
so the same logic runs in-process for the discord-bot's live import. Every
failure comes back in the result's `ImportResult`s, so it declares no contract
errors, and since everything it writes is an upsert it is safe to retry.

`tpMatches.import` is the same shape of procedure for a match: it takes one
TP match exactly as TP's API returns it, plus its bracket (every match in its
competition), its competition's number of playoff places and whether part of
that bracket is missing or could not be read (`stagesUncertain`), all for classifying
playoff stages, and its competition's TP id, and upserts the
match, links its teams, imports its events, and resolves its outcome — all
server-side, through the same `packages/import-tp-server` module
`tpRosters.import` uses. See
[import-tp-server's match import](../import-tp-server/match-import.md). Like
`tpRosters.import`, every failure comes back in the result rather than being
thrown, so it declares no contract errors either.

`tpCompetitions.import` is the same shape again, for a competition: it takes
one competition's data and upserts the competition, links its teams and
records its trophy awards, all server-side through `packages/import-tp-server`.
See [import-tp-server's competition import](../import-tp-server/competition-import.md).
It also declares no contract errors.

`tpOfficialTeams.import` is the same shape for TP's official team list: it
imports one rules set's races and their positions server-side through
`packages/import-tp-server`. Besides one `ImportResult` per stage it returns
every position's characteristics, which a caller importing hired star players
needs. See [import-tp-server's official team
list import](../import-tp-server/official-teams-import.md). It also declares no
contract errors.

## Error responses

Procedures declare their possible errors on the oRPC contract itself (see
`packages/api-contract/src/contract.ts`), typed and enforced at compile
time. For example, `coaches.upsert` declares a `CONFLICT` error for when a
request's candidate external IDs match more than one existing record;
nothing is changed in that case. Validation errors (malformed input) are
rejected before reaching application code, per the `zod` schemas in
`packages/api-contract`.

Batch procedures move these domain failures into the per-item `error` string
instead (see above); validation of the array itself — including its
non-empty requirement — still happens before application code runs.
