# Running import tools against production

See [Production hosting](production-hosting.md) for the other pages.

The `tools/import-*` importers write to the api-server hosted in-process by
the bot, and that server is not published to the internet. Reach it with a
private tunnel instead: `flyctl proxy` connects over Fly's WireGuard network
and forwards a local port to the machine, so nothing is ever exposed
publicly. This was chosen over publishing a TCP/HTTPS port (bearer-token auth
alone does not justify an unrestricted RPC surface on the open internet) and
over a persistent WireGuard peer via `flyctl wireguard create` (more standing
setup than an occasional, developer-initiated import run needs).

## Ports and tokens

The tunnel listens on `localhost:3001` — deliberately not the `3000` the
local docker-compose stack binds, so a production import that runs for an
hour or more does not block local development in the meantime. An
importer's production `apiBaseUrl` is therefore `http://localhost:3001`,
while its local-development `apiBaseUrl` stays `http://localhost:3000`. The
bearer token differs too: production `apiToken` values come from the
`IMPORT_*_API_TOKEN` secrets in `apps/discord-bot/.env.production`, not from
the local `.env`.

## Config files

Each importer therefore keeps a second, git-ignored config file next to its
default one:

| Tool                  | Local config                 | Production config                       |
| --------------------- | ---------------------------- | --------------------------------------- |
| `tools/import-bbl`    | `import-bbl-config.json5`    | `import-bbl-config.production.json5`    |
| `tools/import-tp`     | `import-tp-config.json5`     | `import-tp-config.production.json5`     |
| `tools/import-manual` | `import-manual-config.json5` | `import-manual-config.production.json5` |

Both variants share one committed template per tool — the existing
`import-*-config.example.json5`, copied twice — because the file shape is
identical and only the values differ. Setting `IMPORT_CONFIG_ENV=production`
for a run makes that tool read its `.production.json5` file; unset (or any
other value) reads the default one. This mirrors the
`.env` / `.env.production` split used for the bot itself.

## Running an import

To run an import against production:

1. Create the production config files once, from the same templates as the
   local ones:

   ```bash
   cp tools/import-bbl/import-bbl-config.example.json5 tools/import-bbl/import-bbl-config.production.json5
   cp tools/import-tp/import-tp-config.example.json5 tools/import-tp/import-tp-config.production.json5
   cp tools/import-manual/import-manual-config.example.json5 tools/import-manual/import-manual-config.production.json5
   ```

   Then edit each newly created file: fill in the production
   `connection.apiToken` value, **and** change `connection.apiBaseUrl` to
   `http://localhost:3001`. The shared template ships `http://localhost:3000`,
   which is correct for the local config but wrong for the production one —
   the tunnel listens on `3001`.

   The BBL and TP configs also hold only era names plus source-specific
   mapping: BBL's `autoAssignByDate` flags, competition overrides and
   player, team, match and position mapping; TP's per-era `dataSubdir` and
   its league name (`tLoEG`). The league, era and rules-set catalog (names,
   dates, rules sets) is curated in `tools/import-manual`'s batch 001, so
   every era and league name in these configs must be one that batch
   curates, and batch 001 must be applied before BBL or TP runs.

2. Build the tools:

   ```bash
   pnpm build
   ```

3. Open the tunnel in its own terminal, from the repository root where
   `fly.toml` lives, and leave it running:

   ```bash
   flyctl proxy 3001:3000
   ```

   `3001` is the local port the tunnel listens on; `3000` after the colon is
   the production machine's own listening port (see `fly.toml`), which is
   unrelated to this change and stays `3000`.

4. In a second terminal, run the importers. For a full import into an empty
   database — the last-resort recovery path when no usable backup exists (see
   [Restoring a backup into production](production-restore.md#when-to-use-it)),
   not a routine run — the order is the one the `deploy-local` skill's full
   import uses locally, each from its own tool directory: manual batch 001,
   BBL, TP, remaining manual batches, then BBL and TP again. The second BBL
   and TP run is part of the sequence: both importers read the advancement
   costs in batch 004, which exist only once the remaining batches are applied
   (see [import-manual batches](../import-manual/batch-commands.md#operating-procedure)).

   **Confirm the database is a scratch build** before the first command: the
   `game_data.manual_import_batches` ledger has no rows, and every other
   `game_data` table has no rows either (a read-only query against production
   answers it; the `deploy-production` skill's full-import guard holds the
   query that sums every table). The query reads `DATABASE_URL` from
   `apps/discord-bot/.env.production`, but the importers write through the
   deployed API, so run it from the main checkout's copy of that file (the one
   pushed to Fly) and first confirm that copy has been applied to Fly since
   its `DATABASE_URL` last changed. An empty ledger beside real data means a
   plain `apply` would re-import batches 001 and 002 over later curation.

   **Run and read each command.** Run the commands one at a time and read each
   result before starting the next — pasting the whole block as one input
   would carry on past a failure. What to do after each result:

   - A manual `apply` that exits non-zero: stop.
   - A BBL or TP run that exits 1 printing `Import completed with <N> errors:`
     (a collected result without `Import failed:`), or exits 2 printing
     `Import finished without data errors, but <N> transport failure(s) ...`:
     continue to the next command (records the later BBL and TP passes are
     expected to import). The continuation applies only to a pass followed by
     another pass.
   - Any other non-zero exit of a BBL or TP run: stop. An exit 3 (`Import
     stopped early: …`) means the API stayed unreachable: check the tunnel and
     the Fly machine, then re-run that same command.
   - After the final BBL or TP pass: re-run it until its output lists no
     transport failures before stopping the tunnel. Exit 2 means only
     transport failures remain, while exit 1 with transport failures listed
     also means data errors, which are handled on their own (a re-run may
     clear some of them, and the pass still exits 1 while any remain).

   The full sequence:

   ```bash
   ( cd tools/import-manual && IMPORT_CONFIG_ENV=production node dist/main.js apply 001-initial-seed )
   ( cd tools/import-bbl    && IMPORT_CONFIG_ENV=production node dist/main.js )
   ( cd tools/import-tp     && IMPORT_CONFIG_ENV=production node dist/main.js )
   ( cd tools/import-manual && IMPORT_CONFIG_ENV=production node dist/main.js apply )
   ( cd tools/import-bbl    && IMPORT_CONFIG_ENV=production node dist/main.js )
   ( cd tools/import-tp     && IMPORT_CONFIG_ENV=production node dist/main.js )
   ```

   To bring a long-lived production database up to date with new curated
   data, run only a plain `apply` — it applies the batches not yet recorded
   there. See
   [import-manual batches](../import-manual/batch-commands.md#operating-procedure).

5. Stop the tunnel (Ctrl-C) when the imports are done.

## Common failures

- **`ECONNREFUSED` on `localhost:3001`** — the tunnel is not running, or it
  died. Check the `flyctl proxy` terminal. A locally running docker-compose
  stack is not the cause: it binds `3000`, and the tunnel deliberately does
  not.
- **`401`** — the `apiToken` in the `.production.json5` file does not match
  the corresponding `IMPORT_*_API_TOKEN` secret pushed to Fly.
- **Wrong data imported** — `IMPORT_CONFIG_ENV` was not set (or was set in a
  different shell than the one that ran the tool), so the default config file
  was used.

## The `deploy-production` skill

The `deploy-production` skill automates this flow: it opens the tunnel,
runs the importers in the order above with `IMPORT_CONFIG_ENV=production`,
and closes the tunnel afterwards, in any combination of the four import
steps, or all six steps in order as its full import, which first checks that
production's manual-batch ledger is empty and that it holds no rows in any other `game_data` table. It also checks first that nothing
else holds port 3001, since another
production tunnel left running would stop this one from binding.

The manual steps above stay documented because they are what the skill does
under the hood — which is what you need when an automated run fails partway
through. Step 1 in particular stays a human job: the skill checks that the
`.production.json5` files exist and syncs them into a worktree, but never
creates one, because a config generated from the example template would
carry a placeholder token and fail with `401`.
