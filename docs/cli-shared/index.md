# cli-shared

`packages/cli-shared` is a library package with the two drivers the repo's CLI
tools start on, `runCli` and `runApp`. It has no CLI entry point of its own.

## What it owns

- **`runCli`** — the subcommand-dispatcher driver these six CLIs'
  entrypoints run on: [dev-workflow-cli](../dev-workflow-cli/index.md),
  [production-ops-cli](../production-ops-cli/index.md),
  [import-manual-planner-cli](../import-manual-planner-cli/index.md),
  [fs-utils-cli](../fs-utils-cli/index.md),
  [backup-cli](../backup-cli/index.md) and
  [workflow-lint](../workflow-lint/index.md). It runs before any Nest context
  exists, the bootstrap case of `CLAUDE.md`'s "Service vs. loose function"
  (case 3). It takes the tool's root module as a class or a dynamic module,
  and creates the context with abortOnError off, so a provider that fails
  while the context starts (a refused or unreachable database, say) is
  reported as the JSON error like any other failure.
- **`runApp`** — the single-run driver for the CLIs that take no
  subcommand. It boots a Nest application context with logging off (or, given
  `logger`, printing those Nest log levels), runs the tool's work against it,
  and closes the context even when that work throws.

  It then hands the outcome to the tool's `onOutcome`, which prints it and
  may return an exit code. A non-zero code ends the process with that code.
  Any failure prints the tool's failure label with the error and exits with
  status 1, unless the tool passed an `abortHandler`.

  The `abortHandler` is a provider class (implementing `RunAbortHandler`) that
  `runApp` resolves from the context as soon as it starts, because the context
  is closed by the time a failure reaches it. On a failure its `onAbort` is
  asked first; when it returns an exit code it has printed its own message,
  and the run ends with that code instead; a handler that throws is ignored,
  and the plain failure path reports the original error. The import tools pass
  [import](../import/index.md)'s `ApiUnreachableAbortService` (exit 3).
  [download-tp](../download-tp/index.md) passes its own, which says when TP
  may next be tried (exit 1). `RunAbortHandler` is a structural interface, so
  `packages/import` needs no dependency on this package.

  `exitOnSuccess` also forces an explicit exit 0, for a tool whose open
  database socket would otherwise keep the process alive.

  [import-bbl](../import-bbl/index.md), [import-tp](../import-tp/index.md),
  [import-manual](../import-manual/index.md) and
  [download-tp](../download-tp/index.md) run on `runApp` directly, and the four
  review tools through [review-harness](../review-harness/index.md)'s
  `runReviewCli`. Same bootstrap case as `runCli`.

The CLI tools' other shared plumbing lives in two separate packages:
worktree and development-workflow helpers in
[dev-workflow-shared](../dev-workflow-shared/index.md), and production
secrets, Postgres clients and Discord REST in
[production-access](../production-access/index.md). A tool that needs only a
driver therefore pulls in neither `discord.js` nor `dotenv`.

## Rules

- **Consumed by tools, depends on no tool.** The CLI tools above depend on
  it, as does [review-harness](../review-harness/index.md) for its
  `runReviewCli`, keeping the `tools/* → packages/*` direction intact. It
  has no runtime dependency on any other workspace package (in particular not
  on dev-workflow-shared or production-access), and must never depend on
  anything under `tools/`.
- **Client-side only.** It is used by tools and the client-side
  review-harness, never by `apps/discord-bot` or the server-side packages.

## Development

```bash
pnpm --filter @blood-bowl-tracker/cli-shared run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/cli-shared run verify  # build + lint + typecheck + format + test
```
