# Production topology and failover

What runs where, and how the two machines elect an active one. See
[Production hosting](production-hosting.md) for the other pages.

## What is deployed where

| Thing        | Value                                                                          |
| ------------ | ------------------------------------------------------------------------------ |
| Fly app      | `blood-bowl-tracker-discord-bot`                                               |
| Fly region   | `arn` (Stockholm)                                                              |
| Fly VM       | two `shared-cpu-1x` machines, 256 MB each, always on (one active, one standby) |
| Neon project | `blood-bowl-tracker`                                                           |
| Neon region  | `eu-central-1` (Frankfurt)                                                     |

Both regions are chosen for proximity to the bot's users, who are all in
Sweden. Fly has a Stockholm region directly; `eu-central-1` (Frankfurt) is
Neon's closest available region.

The Fly configuration lives in `fly.toml` at the repository root. It sits
at the root rather than in `apps/discord-bot/` because Fly uses the
directory containing `fly.toml` as the Docker build context, and
`apps/discord-bot/Dockerfile` builds from the monorepo root — the same
context `docker-compose.yml` uses.

The container runs the bot as the unprivileged `node` user (uid 1000) that the
`node` Alpine base image provides, not as root. The application files are
installed as root and are readable but not writable by the bot. The bot writes
nothing to the filesystem at runtime: no volume is mounted. Its network
traffic is outbound to Discord, Postgres and TP, and inbound on port 3000 for
the TCP health check and the `flyctl proxy` RPC tunnel. A future feature that
needs a writable path has to make one deliberately in
`apps/discord-bot/Dockerfile`.

The machines never scale to zero. `fly.toml` declares no `[[services]]` block
(see below), and Fly's autostop/autostart machinery only acts on machines
behind a declared service — with none declared, there is nothing for it to
stop, so both machines simply keep running once started. Unlike a
stateless web app, the bot holds a persistent connection to Discord's
gateway, so a stopped machine is an offline bot, not a cold start.

The app has a `.fly.dev` hostname, but nothing answers on it. `fly.toml`
declares no `[[services]]` block at all — only a top-level `[checks.tcp]`
health check against port 3000 — so no port is published to the public
internet. The `/rpc` API is reached instead through a private `flyctl proxy`
tunnel; see [Running import tools against production](production-imports.md).

The two machines give redundancy and failover: a crash, a restart, or a
deploy that replaces one machine leaves the other to take over within one
retry interval. There is still no autoscaling and no multi-region
deployment — both are deliberate non-goals for a single-guild, low-traffic
bot. The Neon database is backed up daily to a private Cloudflare R2
bucket and kept for 30 days, with the last backup of each recent week and
month kept longer — see [Database backups](production-backups.md).
Damaged or lost data is recovered by
[restoring a backup into production](production-restore.md). A full
re-import with the `tools/import-*` importers is the last resort, only for
when no usable backup exists, and never a routine one: importers batch only
their high-volume records (matches, match events and bounties) and still
make many round trips over the `flyctl proxy` tunnel (see
[Running import tools against production](production-imports.md)),
so rebuilding the whole dataset takes considerably longer against
production than it does locally, and the bot serves stale or empty data for
that whole window.

## Active and standby

Both machines run the same image, and both start their HTTP/RPC server
immediately — the TCP health check and the `flyctl proxy` import endpoint are
live on both at all times, regardless of which one is active.

What they do _not_ both do is talk to Discord. Discord delivers every gateway
event to every connected session of an unsharded bot, so two live sessions
would both receive the same slash-command interaction and race to answer it
(one succeeds, one fails with "interaction already acknowledged"), and both
would post the scheduled random insight.

The machines therefore elect a leader through a Postgres advisory lock on the
shared Neon database — no new infrastructure, since the bot is already
connected to it. Each machine opens one dedicated connection (separate from
drizzle's pool, because advisory locks are session-scoped) and calls
`pg_try_advisory_lock`. The winner:

1. connects to Discord's gateway,
2. registers the slash commands,
3. starts the `RANDOM_INSIGHTS_CRON` job,
4. starts the game-event polling, the era-end clock and the game-event pruning
   clock,
5. starts the [nomination stage](nominations.md#stages) clock,
6. posts its startup message,
7. checks the bounties channel (see
   [Bounty announcements](bounty-announcements.md#startup-check)) and the
   nominations channel (see
   [Season MVP nominations](nominations.md#nominations-channel)),
8. checks that the configured default league exists (see
   [`/insights`](slash-commands/insights.md#default-league)).

The loser posts a standby startup message — a single plain REST call to
Discord's API, never a gateway session — and retries the lock every 15
seconds, doing nothing else. Setting `STANDBY_STARTUP_MESSAGE_ENABLED=false`
suppresses that message; the machine still stands by exactly as before. It is
enabled whenever the variable is unset.

**Failover** needs no heartbeat or timeout bookkeeping. If the active machine
crashes, is killed, or loses connectivity, its lock connection drops and
Postgres releases the lock immediately; the standby's next retry acquires it
and runs the same eight steps. Its own startup message is the only signal that
a handover happened — there is no separate takeover message.

If an active machine loses its lock connection but keeps running (a transient
network blip), it treats that as fatal and exits rather than guessing whether
it is still the leader. Fly restarts it and it rejoins the election, normally
as the standby.

`Lost the leader lock while active` in the log therefore never comes from a
normal stop: the lock was lost, or could not be confirmed. A normal stop
releases the lock on purpose, so the active machine then stops checking it,
and a stopping standby stops trying to take it.

### Restarts while TP imports run

`/importtp` imports and the TP feed's imports run inside the active
machine's process. When Fly stops that machine for a deploy or a restart,
it sends SIGINT and waits up to `kill_timeout` (300 seconds, Fly's maximum,
set in `fly.toml`) before killing the process. The bot uses that time:

- With no TP import running the import wait is skipped and returns at once. The
  shutdown can still take a few seconds more: the TP feed's last lines, any
  [nomination announcement](nominations.md#announcements) or ballot being sent
  and any [season leader nominations](nominations.md#season-leaders) still
  being stored or waiting to be posted are given up to 5 seconds between them,
  and releasing the leader lock and disconnecting from Discord follow with no
  time limit of their own.
- Otherwise it keeps the leader lock and its Discord connection, so the
  standby does not take over yet, and waits up to 270 seconds for the
  running imports to finish. The debug channel gets one line saying
  the restart is delayed, naming the running imports and the maximum wait.
  An `/importtp` import that finishes during the wait delivers its result
  before it counts as finished, so the result normally reaches the admin
  before Discord disconnects, a retriggered import excepted. That delivery
  is best-effort: if it fails, the failure is logged and the import still
  counts as finished. Once the import returns, the command dispatcher
  edits the reply again, and, should the reply have expired and the
  channel not been found before posting, posts the result to the channel
  instead, where unlike the private reply everyone can see it (see
  [`/importtp`](slash-commands/import-tp.md#the-reply)). A channel send that failed is not retried, since the message
  may have arrived. That second attempt is no longer covered by the wait
  and may be cut off by the disconnect.
- While it waits, other commands work as usual. `/importtp` replies that
  the bot is restarting and to run the import again in a minute or two.
  A TP notification that arrives is not imported, and its failure line
  says so.
- An import still running when the wait runs out is reported as
  interrupted: the `/importtp` reply says so (see
  [`/importtp`](slash-commands/import-tp.md#when-the-bot-restarts)), and
  a TP feed import gets a failure line in the debug channel. A last line
  says how many imports had not finished when the wait ran out, leaving
  out an `/importtp` import that was already delivering its result (it is
  waited for instead, within the same 10-second bound as each
  interruption report, and counted after all should its delivery outlast
  it, though that delivery may still succeed) and one that finished just
  as the wait ran out; with none left, there is no such line. Data
  written before the interruption is kept. Each of these reports is bounded, so a slow
  Discord cannot hold up the shutdown.
- Finally the TP feed's own failure lines still owed (for an import that
  finished during the wait, or one not run because the bot is restarting)
  are given up to 5 seconds to be posted before Discord disconnects.
  A nomination announcement or [ballot](nomination-voting.md#the-ballot)
  being posted shares those 5 seconds; no new message of either is started
  once the shutdown has begun, and the next active machine starts an
  unfinished ballot over. The season leader nominations still being stored or
  waiting to be posted share them too; once the shutdown has begun, no new
  storing of them is started.
  The wait, the interruption reports and these last lines together take
  at most 290 seconds, inside `kill_timeout`.

That 290-second budget is not a bound on the whole shutdown. Releasing the
leader lock (an unlock query, then closing the database connection) and
disconnecting from Discord follow it with no timeout of their own, so a
slow database or Discord can push the shutdown past 290 seconds, and past
`kill_timeout`, at which point Fly kills the process. Fly also treats
`kill_timeout` as best-effort: a machine may be given less than 300
seconds. In that case the bot can be killed before its 270-second wait
ends, and an import still running is then not reported as interrupted: its
`/importtp` reply keeps the underway or progress text, and a TP feed import
gets no failure line.

Once the shutdown steps have finished, the bot ends its own process with
exit code 0. A step that fails is logged and does not change the exit code.
The bot does not depend on the signal ending the process, because Linux
ignores that when Node is the container's first process, as it is under
Docker Compose.

A deploy can therefore take up to five minutes longer while imports run.
A crash, an out-of-memory kill or a lost leader lock ends the process with
no chance to report anything.

The implementation lives in `apps/discord-bot/src/leader-election/`.

### The startup message

Each machine posts a status embed when it starts, so it is clear at a glance
whether something new was deployed, rolled back, or merely restarted. The
title names the role; the description has one `Label: value` line per field
that resolved, then the commit message as its own paragraph below a blank
line:

```text
Bot starting as active
────────────────────────
Machine: 148e123456
App: blood-bowl-tracker-discord-bot
Branch: main
Commit: abcdef1
Committed: <t:1788098722:f>

Show team records on the standings page
```

| Field          | Source in production                                                                                                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Machine id     | `FLY_MACHINE_ID`, injected by Fly                                                                                                                                                                                  |
| App name       | `FLY_APP_NAME`, injected by Fly                                                                                                                                                                                    |
| Branch         | `GIT_BRANCH` build arg, from `$GITHUB_REF_NAME`                                                                                                                                                                    |
| Commit SHA     | `GIT_SHA` build arg, from `$GITHUB_SHA` (shown as the first 7 characters)                                                                                                                                          |
| Commit time    | `GIT_COMMIT_TIMESTAMP` build arg, from `git log -1 --format=%cI` on the runner — the ISO-8601 committer date, shown as a Discord timestamp (`<t:N:f>`) in each reader's time zone, omitted if unparseable          |
| Commit message | `GIT_COMMIT_MESSAGE` build arg, from `git log -1 --pretty=%B` on the runner — the merge commit's PR-title body line when there is one, otherwise its subject line; a separate paragraph, not a `Label: value` line |
| Active/standby | which side of the election this machine ended up on, shown in the title                                                                                                                                            |

An unusually long commit message can push the assembled description past
Discord's length limit; `DeploymentInfoService` truncates it rather than
letting Discord reject the whole message.

The five `GIT_*` values are baked into the image by
`.github/workflows/deploy.yml` at build time, because `.dockerignore` excludes
`.git` — a running container has no way to discover its own commit. Locally,
the `deploy-local` skill exports the same five variables from the host
checkout, and a bare `pnpm start:dev` falls back to running `git rev-parse
HEAD` / `git branch --show-current` directly, plus `git log -1 --pretty=%B`
for the commit message, `git log -1 --format=%cI` for the commit timestamp,
and `git rev-parse HEAD^2` to detect a merge commit. Any field that cannot be
resolved is left off the embed rather than shown blank; none is required, and
none can fail startup.

This is the only message either machine posts on startup, apart from the
configuration-problem notes the active machine posts when the bounties channel
(see [Bounty announcements](bounty-announcements.md#startup-check)) or the
nominations channel (see
[Season MVP nominations](nominations.md#nominations-channel)) is
misconfigured: the status embed alone already answers "what is running right
now."
