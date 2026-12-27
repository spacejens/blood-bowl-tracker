# backup-cli

`tools/backup-cli` is a NestJS CLI application that backs up the production
database to a private Cloudflare R2 bucket and manages the stored backups.

The scheduled GitHub Actions workflow `.github/workflows/backup-production.yml`
runs it, and `.github/workflows/verify-backup.yml` uses it to check the newest
backup after each successful scheduled or manually dispatched run of that
workflow; a failed or cancelled run triggers no verification. A backup taken by
another workflow that calls `backup-production.yml` is not verified
automatically; such a caller must run verification itself, as the deploy
workflow does before every deploy.
`.github/workflows/check-backup-freshness.yml` runs its `check-freshness`
subcommand daily, so a backup that silently stopped appearing is noticed.

When any of those three workflows fails or later succeeds again, it calls
`.github/workflows/backup-alert.yml`, which runs this CLI's `raise-alert` or
`resolve-alert` to open or close a GitHub alert issue (see [Backup
alerts](#backup-alerts)).

CI's `migration-check` job in `.github/workflows/ci.yml` also runs `verify`,
restoring the newest backup so a pull request's migrations can be applied to
real data (see [Migration check on pull
requests](../discord-bot/production-backups.md#migration-check-on-pull-requests)).
Developers can run it locally to list or fetch backups, or to restore one into
their local development database. The `deploy-production` skill uses it to
restore a backup into production (see [Restoring a backup into
production](../discord-bot/production-restore.md)).

For the bucket, tokens, schedule and retention policy, see [Database
backups](../discord-bot/production-backups.md).

## Subcommands

| Subcommand                                                           | Purpose                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`                                                             | `pg_dump --format=custom --no-owner` of the whole database, uploaded as `production/<UTC timestamp>.dump`; prints key, size and timestamp                                                                 |
| `list`                                                               | Stored backups, newest first                                                                                                                                                                              |
| `prune`                                                              | Delete backups outside the retention policy: past the daily window (default 30 days) and not the last backup of one of the recent calendar weeks (default 8) or months (default 12); never the newest one |
| `check-freshness`                                                    | Fail unless the newest backup is at most `maxAgeHours` (default 36) hours old; prints key, upload time, age in hours and the limit                                                                        |
| `download <destination-path> [<backup-key>]`                         | Fetch the named backup, or the newest, to a new local file                                                                                                                                                |
| `verify <target-database-url> [<backup-key>]`                        | Restore the named backup, or the newest, into an empty local database and sanity-check it; prints key, restored migration count and key-table row counts                                                  |
| `restore [<backup-key>]`                                             | Replace the local development database (`localDatabase.url`) with the named backup, or the newest; prints key, restored migration count and key-table row counts                                          |
| `restore-production [<backup-key>] [--dry-run] [--confirm <phrase>]` | Replace production's application schemas with the named backup in one transaction; `--dry-run` only inspects and reports, and checks the newest without a key                                             |
| `raise-alert <kind> <run-url>`                                       | Open the backup alert issue of a kind (`backup`, `verify`, `stale`) linking a failed workflow run, or comment on the one already open                                                                     |
| `resolve-alert <kind> <run-url>`                                     | Close the open backup alert issue of a kind, commenting with a link to the successful run                                                                                                                 |

### Behaviors worth knowing

- Every subcommand that reads the bucket's contents (`list`, `prune`,
  `check-freshness`, and the "newest backup" default of `download`, `verify`,
  `restore` and `restore-production`) sees only objects under `production/`
  whose key ends in `.dump`; any other object is neither listed, pruned nor
  counted towards freshness.

#### Listing and creating

- The dump is a custom-format archive that keeps its ownership entries
  (`--no-owner` has no effect on archives), so restore it with
  `pg_restore --no-owner` when the target database has different roles.
- `create` dumps into a temporary directory and removes it afterwards,
  whether the backup succeeded or not.

#### `prune`

- `prune` throws and deletes nothing if the upload time the bucket reports
  for any stored backup cannot be parsed. If a deletion fails part-way, the error
  names the failing key and the keys already deleted.
- `prune` keeps a backup when it is the newest, when it was uploaded within
  `retentionDays` of now, or when it is the last backup (by upload time; a
  tie goes to the lexically later key) of one of the `retentionWeeks` most
  recent calendar weeks (starting Monday 00:00 UTC) or `retentionMonths`
  most recent calendar months (starting on the 1st, 00:00 UTC), counting the
  current week and month. A week or month with no backups is skipped, not
  replaced by an older one. Setting a tier to 0 disables it. The weekly and
  monthly tiers only ever keep backups the daily window would delete, never
  delete more. On success it prints
  `{ "retentionDays", "retentionWeeks", "retentionMonths", "deleted", "kept" }`.

#### `check-freshness`

- `check-freshness` fails when the bucket holds no backups, when any stored
  backup's upload time cannot be parsed, or when the newest backup is older
  than `maxAgeHours` (exactly at the limit passes; an upload time in the
  future passes too). The newest is picked by
  upload time. On success it prints
  `{ "key", "createdAt", "ageHours", "maxAgeHours" }`, with `ageHours`
  rounded to two decimals.

#### `download`

- `download` refuses to overwrite an existing destination file, and removes
  its partial file if the download fails.

#### `verify`

- `verify` refuses any target whose host is not `localhost`, `127.0.0.1` or
  `::1`; there is no override. The target must be a fresh, empty, local
  database. The restore runs in a single transaction, so a failed restore
  leaves nothing behind. The target URL is an argument, never a setting.
- `verify` restores with
  `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction`,
  so production's roles need not exist locally. A non-zero exit, or a restore
  taking over 30 minutes, fails it. The target URL appears in every error with
  its password masked (`<password>`).
- `verify` then checks, with `psql`, that `drizzle.__drizzle_migrations` is
  non-empty and records exactly the oldest N migrations of this checkout's
  `packages/db/migrations` (a backup older than the checkout is fine; an
  unknown or skipped migration fails), and that `game_data.coaches`, `teams`,
  `players`, `matches` and `competitions` each have at least one row. A
  failure lists every failed check, not just the first.
- `verify` downloads into a temporary directory and removes it afterwards,
  whether verification succeeded or not.

#### `restore`

- `restore` replaces the database named by `localDatabase.url` (by default
  the docker-compose database) and applies the same localhost-only rule as
  `verify`, with no override: a URL carrying a `host` or `hostaddr` query
  parameter is refused too. Unlike `verify`, the target need not be empty.
  The rule is `packages/dev-workflow-shared`'s `LocalDatabaseGuardService`.
- `restore` downloads first, so a network or credential failure never
  touches existing data. It then drops every schema except `pg_*` and
  `information_schema` in one atomic statement and recreates an empty
  `public`; this also removes tables a branch's newer migrations added.
  Finally it restores with the same `pg_restore` flags as `verify`.
- The wipe and the restore are separate transactions: a restore that fails
  after the wipe leaves an empty database, and the error says so. Re-run
  `restore`. Errors name the target with its password masked.
- Right after the restore, `restore` rebases the game event positions
  (`GameEventPositionRebaseService`): every `game_events.game_events.tx_id` is
  set to `1`, and every `game_events.game_event_cursors` row is moved to
  `last_tx_id` `1` and `last_event_id` the greatest restored event id (`0` when
  there are none). Those are `xid8` transaction ids, which are only meaningful
  inside the Postgres cluster that issued them, and the restore target is
  always another cluster, whose counter starts low. Delivery order is
  `(tx_id, id)`, which can differ from `id` order, so a shared `tx_id` could
  not keep a cursor's place among the events; instead every restored event is
  marked as delivered for every subscriber, so a local copy of production does
  not replay old notifications, while later local events are delivered (see
  [game-events](../game-events/index.md)). A backup that predates either of
  those two tables is fine: each update runs only if its table exists.
  `game_events.game_event_give_ups` needs no rebase: it refers to events by
  id, which the dump keeps. If the rebase fails, the
  data stays restored and the error says to re-run `restore`.
  `restore-production` does not rebase: it restores into the same Neon
  cluster the dump came from, where the positions stay valid. `verify` does
  not either, since no bot runs against its target.
- `restore` applies no migrations and checks nothing: it reports the
  backup's applied-migration count and the key tables' row counts. Pending
  migrations are applied by whatever next connects through `packages/db`,
  for example `docker compose restart discord-bot`, as `deploy-local`'s
  "Restore a database backup" action does.
- `restore` downloads into a temporary directory and removes it afterwards,
  whether the restore succeeded or not.

#### `restore-production`

- `restore-production` reads production's `DATABASE_URL` from
  `apps/discord-bot/.env.production` of the checkout it runs in, through
  `packages/production-access`'s `ProductionEnvFileService` (parsed with dotenv, the
  same parser the bot uses; anything but a `postgres://` or `postgresql://`
  URL is refused), never from an argument or setting, and never prints it;
  errors show it with its password masked. The file is gitignored and lives
  in the main checkout, so from a worktree it must be copied in first (see
  the `deploy-production` skill).
- A real `restore-production` run refuses, before reading or downloading
  anything, unless given both an explicit `<backup-key>` (it never defaults
  to the newest backup, which could be one that landed after you chose) and
  `--confirm blood-bowl-tracker-discord-bot` (the Fly app name). `--dry-run`
  and `--confirm` cannot be combined.
- `restore-production` downloads first, then inspects the archive without a
  database: it refuses a backup that creates any schema other than
  `game_data`, `discord_bot_usage`, `game_events`, `drizzle` and `public` (an
  archive never lists `public` as a schema, so in practice the first four),
  whose recorded
  migrations are not exactly the oldest N of this checkout's, or whose key
  tables are empty. It then connects to production, listing which key tables
  exist there, and counts their rows: a connection failure stops the run
  with nothing changed, but a missing key table or `game_data` schema only
  reports that table's count as `null`, so a damaged schema never blocks the
  restore meant to repair it. A dry run stops there and prints
  `{ "mode": "dry-run", "key", "backup": { "migrations", "tableRowCounts" }, "production": { "tableRowCounts" } }`;
  it writes nothing to production.
- A real run turns the archive into a SQL script
  (`pg_restore --no-owner --no-privileges --file=...`) and runs
  `psql --single-transaction --set=ON_ERROR_STOP=1` with the wipe of those
  five schemas (recreating an empty `public`) followed by the script. The
  wipe waits at most 60 seconds for each lock it needs
  (`SET LOCAL lock_timeout`, which applies per lock wait, not to the wipe as
  a whole), so a connection still holding one fails the run instead of
  hanging it. Any failure, including that lock wait or a timeout, rolls back
  both, so production is either fully restored or unchanged. Neon's own
  schemas are never touched. It prints
  `{ "mode": "restored", "key", "restoredMigrations", "tableRowCounts", "previousTableRowCounts" }`.
- `restore-production` applies no migrations: the bot's startup migrations
  apply anything newer than the backup when the machines start. It does not
  stop or start machines or take a safety backup either; the
  `deploy-production` skill does that around it.
- `restore-production` downloads and writes its scripts into a temporary
  directory and removes it afterwards, whether the run succeeded or not.

#### Postgres client tools

- `psql`, `pg_dump` and `pg_restore` run through `packages/production-access`'s `PgClientService`,
  which removes the libpq variables `PGHOSTADDR`, `PGHOST`, `PGSERVICE` and
  `PGSERVICEFILE` from their environment, so they cannot redirect a
  connection `LocalDatabaseGuardService` judged local. `PgClientService` passes
  the URL as `--dbname=` and,
  through `packages/production-access`'s `DatabaseUrlRedactorService`, masks the URL's
  password in every error. `tools/production-ops-cli`'s
  `run-production-query` uses the same runner.
- The three checks of a restored database (its applied migrations, which
  key tables exist, and their row counts, in `RestoredDatabaseQueryService`)
  use `psql` rather than `packages/db`, deliberately. The target is a fresh
  local restore, so a consistent snapshot across the checks does not matter;
  the tool needs `pg_dump`, `pg_restore` and `psql` anyway; the output is
  parsed with a line split and one regex; and `PgClientService` already
  scrubs the environment, redacts the URL and enforces a timeout. Code that
  reads many structured rows goes through `packages/db` instead (see
  [import-manual-planner-cli](../import-manual-planner-cli/index.md#generating-incomplete-player-fills)).

## Backup alerts

```bash
node tools/backup-cli/dist/main.js raise-alert <backup|verify|stale> <run-url>
node tools/backup-cli/dist/main.js resolve-alert <backup|verify|stale> <run-url>
```

`<run-url>` must be a GitHub Actions run URL,
`https://github.com/<owner>/<repo>/actions/runs/<id>`. `gh` takes its token
and repository from `GH_TOKEN` and `GH_REPO`. The kinds, their fixed issue
titles and the `backup-alert` label are defined once in
`src/backup-alert/backup-alert-kinds.ts`; see
[Database backups](../discord-bot/production-backups.md#alerts) for what each
kind means. These two subcommands read none of the settings under
[Configuration](#configuration), so `backup-alert.yml` runs them with no
config file and no `BACKUP_*` variables.

- `raise-alert` looks for an open issue labeled `backup-alert` with the
  kind's exact title. If there is one, it comments `Failed again: <run-url>`
  on it and prints `{"kind", "action": "commented", "issueNumber"}`.
  Otherwise it creates (or updates) the `backup-alert` label, opens an issue
  labeled `bug` and `backup-alert` linking the run, and prints
  `{"kind", "action": "created", "issueUrl"}`.
- `resolve-alert` closes every open issue of the kind with the comment
  `Resolved: a later run succeeded: <run-url>` and prints
  `{"kind", "closed": [<numbers>]}`; `closed` is empty when none was open.

An unknown kind, a malformed run URL, or any failing `gh` call is an error
(exit 1). A failed `raise-alert` fails the workflow job that called it, so
the failure is visible. `backup-alert.yml` tolerates a failed `resolve-alert`
(`continue-on-error`), which leaves the issue open until a later run.

## Running it

```bash
pnpm --filter "@blood-bowl-tracker/backup-cli..." run build
node tools/backup-cli/dist/main.js <subcommand>
```

On success, every subcommand prints JSON on stdout. On failure it prints
`{"error": ...}` on stderr and exits with status 1, like the repo's other
CLIs. `create` needs `pg_dump` on `PATH`, at the production server's major
version or newer. `verify`, `restore` and `restore-production` need
`pg_restore` and `psql`, at the major version of the `pg_dump` that wrote the
backup (`POSTGRES_CLIENT_MAJOR_VERSION` in `backup-production.yml`) or newer.
`raise-alert` and `resolve-alert` need `gh` on `PATH`.

## Configuration

Settings come from the gitignored `tools/backup-cli/backup-cli-config.json5`,
which you copy from `backup-cli-config.example.json5`. Any setting can come
from an environment variable instead. A non-empty variable wins over the
file. Validation is per setting, so `list` never fails over a missing
database url that only `create` needs.

The backup, verification and freshness workflows check the settings they
need before running the CLI and, if any is empty, fail naming the GitHub
environment to fix (see
[Database backups](../discord-bot/production-backups.md#missing-required-settings)).

| Setting                                                    | Environment variable               | Needed by         |
| ---------------------------------------------------------- | ---------------------------------- | ----------------- |
| `storage.endpoint`                                         | `BACKUP_STORAGE_ENDPOINT`          | storage commands  |
| `storage.bucket`                                           | `BACKUP_STORAGE_BUCKET`            | storage commands  |
| `storage.accessKeyId`                                      | `BACKUP_STORAGE_ACCESS_KEY_ID`     | storage commands  |
| `storage.secretAccessKey`                                  | `BACKUP_STORAGE_SECRET_ACCESS_KEY` | storage commands  |
| `database.url`                                             | `DATABASE_URL`                     | `create`          |
| `localDatabase.url` (default: the docker-compose database) | `LOCAL_DATABASE_URL`               | `restore`         |
| `retentionDays` (default 30)                               | `BACKUP_RETENTION_DAYS`            | `prune`           |
| `retentionWeeks` (default 8; 0 disables)                   | `BACKUP_RETENTION_WEEKS`           | `prune`           |
| `retentionMonths` (default 12; 0 disables)                 | `BACKUP_RETENTION_MONTHS`          | `prune`           |
| `maxAgeHours` (default 36)                                 | `BACKUP_MAX_AGE_HOURS`             | `check-freshness` |

`retentionDays` and `maxAgeHours` must be positive integers.
`retentionWeeks` and `retentionMonths` must be non-negative integers, where 0
turns that tier off.

`DATABASE_URL` is the repo-wide name for a Postgres connection string, so a
`DATABASE_URL` already exported in your shell is what `create` dumps. The
restore target is a separate setting, `LOCAL_DATABASE_URL`, so `restore`
never picks up `DATABASE_URL` (see
[Environment variable naming](../architecture.md#environment-variable-naming)).

The storage commands are every subcommand except `raise-alert` and
`resolve-alert`, which read none of these settings.

Put the **read-only** R2 token in your local file. It is enough for `list`,
`check-freshness`, `download`, `verify`, `restore` and `restore-production`.
`create` and `prune` need the write token, which only the `production-backup`
GitHub environment holds. `restore-production` takes its database from
`apps/discord-bot/.env.production`, not from this file.

The file holds only the read-only token, so `sync-gitignored` copies it from
the main checkout into a new worktree like the other dev config, and
`check-drift` flags a worktree copy that differs from the main checkout's.
Never put the write token in a local file.

## Realistic data for tests

`restore` works against any local Postgres, not just the docker-compose one.
To run code against production-shaped data, point it at an existing local
database with the environment variable (the database is wiped first):

```bash
LOCAL_DATABASE_URL=postgres://postgres:postgres@localhost:5432/scratch \
  node tools/backup-cli/dist/main.js restore
```

Then connect through `packages/db`, which applies this checkout's pending
migrations on top of the backup.

## Development

Its entrypoint runs on [cli-shared](../cli-shared/index.md)'s `runCli`
subcommand dispatcher.

```bash
pnpm --filter @blood-bowl-tracker/backup-cli run test        # unit tests with coverage
pnpm --filter @blood-bowl-tracker/backup-cli run test:watch  # unit tests in watch mode
pnpm --filter @blood-bowl-tracker/backup-cli run verify      # build + lint + typecheck + format + test
```
