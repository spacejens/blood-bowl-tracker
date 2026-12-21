# production-access

`packages/production-access` is a library package with the guarded
production access the repo's CLI tools share: production's secrets, Postgres
through `psql`/`pg_dump`/`pg_restore` (production's database, and the local
databases `backup-cli` restores into), and Discord's REST API with the
production bot token. It has no CLI entry point of its own.

## What it owns

- **Production secrets** — `ProductionEnvFileService`, the dotenv-based
  reader for `apps/discord-bot/.env.production` (the path is
  [dev-workflow-shared](../dev-workflow-shared/index.md)'s
  `ENV_PRODUCTION_PATH`) in the checkout it runs in. It never prints a value.
- **Postgres tooling** — the guarded `psql`/`pg_dump`/`pg_restore` runner
  (`PgClientService`), which removes the libpq variables `PGHOSTADDR`,
  `PGHOST`, `PGSERVICE` and `PGSERVICEFILE` from the child's environment,
  with connection-string redaction (`DatabaseUrlRedactorService`).
- **Read-only production queries** — `RunProductionQueryService`, in
  `ProductionQueryModule`: one query from the caller, run against
  production's `DATABASE_URL` in a read-only transaction with a statement
  timeout and a process deadline, psql meta-commands refused.
  `production-ops-cli`'s `run-production-query` uses it.
- **Discord REST** — `DiscordRestService`, in `DiscordRestModule`: a
  discord.js `REST` client built once per process, on the first request, by
  [discord-client](../discord-client/index.md)'s `DiscordRestFactoryService`
  with the production bot token. It returns Discord's responses verbatim and
  never prints the token. `production-ops-cli`'s Discord fetches and
  `import-manual-planner-cli`'s `read-tp-feed-history` both use it.

`ProductionAccessModule` provides the secrets reader, the Postgres runner and
the redactor. `ProductionQueryModule` and `DiscordRestModule` are separate, so
only the CLIs that query production or call Discord import them.
[backup-cli](../backup-cli/index.md),
[production-ops-cli](../production-ops-cli/index.md) and
[import-manual-planner-cli](../import-manual-planner-cli/index.md) use it.

## Rules

- **Builds on the lower packages, never the reverse.** It depends on
  dev-workflow-shared, for the checkout roots, the process runner and the
  secrets file's path, and on discord-client, only for
  `DiscordRestFactoryModule`. Neither depends on it. It never depends on
  [cli-shared](../cli-shared/index.md) or anything under `tools/`.
- **Credentials never reach output.** An error that names a file, a
  requested target or a URL names the file, the target or the URL with its
  password redacted, never a secret value.
- **Client-side only.** It is used by tools, never by `apps/discord-bot` or
  the server-side packages.

## Development

```bash
pnpm --filter @blood-bowl-tracker/production-access run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/production-access run verify  # build + lint + typecheck + format + test
```
