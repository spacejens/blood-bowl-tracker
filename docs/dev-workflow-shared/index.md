# dev-workflow-shared

`packages/dev-workflow-shared` is a library package with the worktree and
development-workflow plumbing the repo's CLI tools share. It has no CLI entry
point of its own.

## What it owns

- **Git roots** — main-checkout and worktree resolution (`GitRootsService`).
- **Child processes** — `ProcessRunnerService` runs a process to completion
  (with `ProcessResult` and `TIMED_OUT_EXIT_CODE`), and `ChildProcessService`
  spawns a detached one.
- **Gitignored file lists** — `src/gitignored-files.ts`, the canonical lists:
  the dev config files `fs-utils-cli`'s `sync-gitignored` copies into a fresh
  worktree, the production import configs `production-ops-cli` checks, the
  drift list `dev-workflow-cli`'s `check-drift` compares, the data
  directories symlinked into a worktree, and `ENV_PRODUCTION_PATH`, the
  production secrets file [production-access](../production-access/index.md)
  reads. A new tool's gitignored config is added here.
- **Symlink-safe file writes** — `WriteFileService`, which writes a file at a
  repo-relative path and refuses any path or symlink that would land outside
  the worktree or the main checkout. `fs-utils-cli`'s `write-file` and
  `import-manual-planner-cli`'s `generate-incomplete-player-fills` both use it.
- **Local database guard** — `LocalDatabaseGuardService`, which refuses
  any connection string whose host is not `localhost`, `127.0.0.1` or `::1`
  (a `host` or `hostaddr` query parameter is refused too), and
  `DEFAULT_LOCAL_DATABASE_URL`, the docker-compose database.
  `backup-cli`'s `verify` and `restore` and `import-manual-planner-cli`'s
  `generate-incomplete-player-fills` use both.

`DevWorkflowSharedModule` provides `GitRootsService`, `ProcessRunnerService`,
`WriteFileService` and `LocalDatabaseGuardService`. `ChildProcessModule` is
separate, so only [production-ops-cli](../production-ops-cli/index.md),
which starts the production tunnel, resolves `ChildProcessService`.

[dev-workflow-cli](../dev-workflow-cli/index.md),
[fs-utils-cli](../fs-utils-cli/index.md),
[backup-cli](../backup-cli/index.md),
[import-manual-planner-cli](../import-manual-planner-cli/index.md),
production-ops-cli and production-access use it.

## Rules

- **The lowest of the CLI packages.** It depends on no other workspace
  package. production-access depends on it, never the reverse, and it never
  depends on [cli-shared](../cli-shared/index.md) or anything under `tools/`.
- **No production access.** It names the production secrets file but never
  reads it. Reading production secrets, production databases and Discord
  belongs to production-access.
- **Client-side only.** It is used by tools and client-side packages, never
  by `apps/discord-bot` or the server-side packages.

## Development

```bash
pnpm --filter @blood-bowl-tracker/dev-workflow-shared run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/dev-workflow-shared run verify  # build + lint + typecheck + format + test
```
