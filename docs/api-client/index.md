# api-client

`packages/api-client` is a NestJS module wrapping an oRPC `RPCLink` client for
calling a deployed api-server's `/rpc` endpoint (see [API](../api/index.md)).
`packages/import` and each `tools/import-*` CLI configure it.

## What it owns

- **Connection wiring** — `ApiClientModule.forRoot` / `forRootAsync` take the
  base URL and API token from the caller. The importers supply them from the
  JSON5 connection section their config service reads through
  [import](../import/index.md)'s `createImportConfigServiceBase`.
  `ApiClientConfigService` (reading `API_BASE_URL`, default
  `http://localhost:3000`) is registered by `forRootAsync`. The module
  does not inject it; a caller's options factory can, to supply the base URL.
  The URL a client uses is always the one the options factory passes in.
- **The client bootstrap** — `createApiClient` builds the client as the
  module's `useFactory`, the bootstrap case of `CLAUDE.md`'s "Service vs. loose
  function" (case 3).
- **Resilient transport** — `ResilientFetchService` is the `fetch` it hands to
  `RPCLink`: it bounds each attempt with a timeout and retries
  transport-level failures with exponential backoff. The imports this client
  serves upsert everything they send, so a retried request does not duplicate
  rows. One consequence: when a response is lost after the server committed,
  the retry reports a newly inserted player as already existing, and the TP
  bulk import's lasting-injury history backfill, which only covers players the
  run inserted, then skips that player.
  It also notices an API that is down: once 3 requests in a row have used
  all their retries without the API answering (every attempt threw, or every
  attempt got a 502, 503 or 504 from the proxy in front of it), it throws
  `ApiUnreachableError` (from `packages/api-contract`) and fails every later
  request at once with that same error, so an import stops instead of
  waiting out the retries for every remaining record. Any answer from the
  API, a 4xx or a bare 500 included, starts the count again; a request the
  caller aborted neither counts nor resets it.

## Rules

- **Client-side only.** Tools reach server-side logic through this package
  rather than importing a server-side package; an app never uses it to call
  the api-server it hosts itself (see the
  [client/server boundary](../architecture.md#clientserver-boundary)).
- **Transport only.** It holds reusable transport plumbing, kept separate from
  the business logic that uses it (see
  [Key decisions](../architecture.md#key-decisions)). Its only workspace
  dependency is `packages/api-contract`.

## Development

```bash
pnpm --filter @blood-bowl-tracker/api-client run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/api-client run verify  # build + lint + typecheck + format + test
```
