# Checking on the deployment

See [Production hosting](production-hosting.md) for the other pages.

```bash
fly status    # should show two machines, both in state "started"
fly logs      # live log stream from both running machines
```

A healthy startup shows the drizzle migrations applying (or nothing pending)
on both machines, one machine logging `Acquired the leader lock; becoming
active`, that machine logging in to Discord's gateway and posting the active
startup message to `DEBUG_DISCORD_CHANNEL_ID`, then logging that the
bounties channel and the nominations channel are set up correctly (each only
when `BOUNTIES_DISCORD_CHANNEL_ID` or `NOMINATIONS_DISCORD_CHANNEL_ID` is
set), and the other logging `Another machine holds the leader lock; standing by`. The standby machine
also posts a standby message, unless `STANDBY_STARTUP_MESSAGE_ENABLED=false`
suppresses it (see [Production topology](production-topology.md)) — in that
case the standby log line is still the signal to look for, and the absence
of a Discord post is expected, not a failure. `fly logs` interleaves both
machines, prefixed by machine id.

Common failures and where they surface:

- **Missing or invalid configuration** — the bot is intentionally
  fail-fast, so a missing variable throws at startup (`DATABASE_URL is not
configured`, and similar) and the machine crash-loops. `fly status` shows
  repeated restarts; `fly logs` shows the thrown error. Fix the value and
  re-run `fly secrets import`. If the machine already hit Fly's max restart
  count (`fly status` shows `stopped` and `fly logs` shows "machine has
  reached its max restart count"), fixing the secret alone does not bring it
  back — explicitly restart it with
  `fly machine start <machine-id-from-fly-status>`.
- **Database unreachable** — a wrong or pooled `DATABASE_URL` shows as a
  connection error during migration in `fly logs`. Neon's free tier
  autosuspends its compute after a period of inactivity by design; the first
  connection after that incurs a brief cold-start delay while it resumes,
  which is normal and not itself a failure.
- **Bad image** — a failed build stops the `fly deploy` command itself,
  before anything is replaced; the previous machine keeps running.
- **Both machines standby, none active** — nothing is posted and slash
  commands go unanswered. Neither machine could take the advisory lock, which
  in practice means a third process holds it (a local bot pointed at the
  production database) or the lock connection cannot be opened at all;
  `fly logs` shows `Failed to reserve the advisory-lock connection`, followed
  by a colon and the underlying error (stack frames on the lines below), in the
  latter case.
- **A machine restarting after `Lost the leader lock while active`** — the
  active machine's dedicated lock connection dropped, which is fatal by
  design. A single occurrence is the intended reaction to a blip and the
  standby will already have taken over; a repeating loop points at the
  database dropping connections.
- **A machine restarting after `Failed to complete startup after connecting
to Discord; exiting`** — a step after a successful gateway connection
  (registering slash commands, starting the cron, or posting the startup
  message) failed. This is fatal by design too, for the same reason as
  above: once connected, releasing the lock and retrying would risk two
  live gateway sessions instead of one. Fly restarts the machine and it
  rejoins the election. Check the logged error for the underlying cause
  (a Discord API error, a misconfigured channel id, and similar).
- **`Configuration problem with BOUNTIES_DISCORD_CHANNEL_ID` in the logs and
  the debug channel** — the active machine found the bounties channel
  missing, invisible to the bot, of an unsupported type, or lacking
  permissions. The message names what is wrong. The bot keeps running, but
  bounty announcements fail until the channel or its permissions are fixed
  (see [Bounty announcements](bounty-announcements.md#startup-check)).
- **`Configuration problem with NOMINATIONS_DISCORD_CHANNEL_ID` in the logs
  and the debug channel** — the same for the nominations channel. Nominations
  are still recorded, but not posted until it is fixed.
  [Announcements](nominations.md#announcements) are retried every five minutes
  (see [Season MVP nominations](nominations.md#nominations-channel)), and so
  are [ballot](nomination-voting.md#the-ballot) updates.
- **`failed to nominate the season leaders` in the debug channel** — voting is
  held for that competition until nominating succeeds, which the bot retries
  every five minutes. The line is posted once, while the logs show every
  attempt (see [Season leaders](nominations.md#season-leaders)).
- **`Season MVP voting cannot start for ...` in the debug channel** — the
  nominations channel is not configured, so no ballot can be posted. Set
  `NOMINATIONS_DISCORD_CHANNEL_ID` and restart the bot (see
  [voting settings](nomination-voting.md#settings)).
- **`Failed to close the Season MVP vote for competition ...` in the logs**,
  repeating every five minutes — the vote is over but cannot be closed. The
  usual cause is that no trophy takes nominations for the competition any
  more, so there is nothing to award. The error and stack trace logged with
  that line say what failed.
- **`Configuration problem with DEFAULT_LEAGUE_NAME` in the debug channel**
  (and a `matches no league` warning in the logs) — the configured default
  league name matches no recorded league. The bot keeps running, and
  unscoped insights cover every league until a league with that name is
  imported or the setting is corrected (see
  [`/insights`](slash-commands/insights.md#default-league)).
- **A machine shows no further output after "Waiting for the migration lock"
  while the other migrates** — both machines log this line at every startup,
  before they ask for the lock.
  `packages/db`'s migration step runs on both machines at boot, under a
  Postgres advisory lock (see [Migrations](../database.md#migrations)). The
  machine that does not get the lock waits until the other has finished
  migrating, then finds nothing left to apply and starts normally. This is
  expected whenever both machines start at the same moment with a pending
  migration (a deploy, `fly apps restart`, or a simultaneous crash-restart),
  and a long data migration makes the wait longer. No manual fix is needed; if
  the wait never ends, look at the other machine's logs for a stuck or failed
  migration.
