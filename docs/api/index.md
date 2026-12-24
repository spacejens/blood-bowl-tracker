# API

The tracker's backend logic lives in `packages/game-data`, dispatched by a
thin RPC transport layer in `packages/api-server` (hosted in-process by
`apps/discord-bot`) and described by a shared [oRPC](https://orpc.dev/)
contract in `packages/api-contract`. This section documents general concepts
that apply across the whole API, plus the `packages/api-contract` and
`packages/api-server` packages themselves (see Packages below). It describes
the conventions procedures follow, naming procedures only where a convention
needs an example or has an exception (see `packages/api-contract/src/contract.ts`
for the full list).

- [RPC conventions](rpc-conventions.md) — the standard shape procedures
  follow (upsert) and how errors are reported.
- [Imports](imports.md) — how import tools create or update records without
  duplicating them on repeated runs (upsert, external systems, external IDs).

## Packages

### api-contract

`packages/api-contract` is the oRPC contract plus the Zod schemas and inferred
`Upsert*` types for every game entity. It is the single source of truth for
those shapes, and also owns the one MA/ST/AG/PA/AV line type
(`CharacteristicLine`) and the rules set's five characteristic formats
(`RulesSetFormats`) that importers and `packages/game-data` reuse instead
of restating, and the TP wire shapes `packages/parse-tp`'s output is typed
with. Its `isoDateSchema` is the one rule for a `YYYY-MM-DD` day, which also
rejects days no calendar has; the contract, the manual data files and the import
tools' config use it.
It also owns `ApiUnreachableError`, which
[api-client](../api-client/index.md) throws once the API has stayed
unreachable. It lives here because `packages/import-shared`, a two-sided
package, has to recognise it and cannot depend on the client-only
api-client.

- Newly imported data must exist in the contract before an importer can send
  it or a consumer can read it.
- A change here reaches `apps/discord-bot`, `packages/api-server`,
  `packages/api-client`, `packages/game-data`, `packages/game-data-queries`,
  `packages/import`, `packages/import-shared`, `packages/manual-batch`,
  `tools/import-bbl`, `tools/import-manual`,
  `tools/import-manual-planner-cli`, `tools/import-tp` and, for the TP
  wire shapes, `packages/parse-tp` and `packages/import-tp-server` together.
  It reaches `tools/review-race` and `tools/review-star-player` too, for
  `RulesSetFormats` only.
- Its only workspace dependency is `packages/domain-enums`, which its Zod
  enums are built from. Built only on that and external libraries, it is
  allowed on both sides of the
  [client/server boundary](../architecture.md#clientserver-boundary).

### api-server

`packages/api-server` is a thin NestJS transport layer: it mounts a single
oRPC `RPCHandler` at `/rpc` and dispatches each call into
`packages/game-data`. It is a package, not an app: `apps/discord-bot` hosts it
in-process, and there is no separately deployed api-server process. `/rpc`
requires a bearer token per importer tool (see
[RPC conventions](rpc-conventions.md)). Each token also fixes the game event
origin of everything the request writes (see
[origins](../game-events/index.md#origins)).

- It imports `packages/game-data` for persistence and `packages/api-contract`
  for the contract it implements; it has no direct dependency on
  `packages/db`.
- It imports `packages/game-events`, to run each request inside the game event
  origin its token fixes, and `packages/domain-enums`, for the origin values.
- It also imports `packages/import-tp-server` to implement `tpRosters.import`,
  `tpMatches.import`, `tpCompetitions.import` and `tpOfficialTeams.import`
  (see [import-tp-server](../import-tp-server/index.md)).

### api-client

The client side, `packages/api-client`, is documented on its own page:
[api-client](../api-client/index.md).
