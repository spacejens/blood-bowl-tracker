# Configuration and secrets

See [Production hosting](production-hosting.md) for the other pages.

Production values live in `apps/discord-bot/.env.production`, which is
git-ignored and never committed. It uses the same variables as local
development — see `apps/discord-bot/.env.example`, which documents both
files — plus `DATABASE_URL`.

Its values are an independent set, not a copy of your local `.env`: the
Discord token and channel ids point at the real production Discord
application and server, the `IMPORT_*_API_TOKEN` values are separate
production secrets, and the `RANDOM_INSIGHTS_*` tunables are set for a live
audience rather than for development.

Concretely: `RANDOM_INSIGHTS_DISCORD_CHANNEL_ID` in production points at a
channel dedicated to the bot's scheduled output for real server members,
distinct from the maintainer channel named by `DEBUG_DISCORD_CHANNEL_ID` —
startup messages and other diagnostics are noise that members should not have
to scroll past. `RANDOM_INSIGHTS_CRON` is likewise lower-frequency than the
hourly expression in the local template: hourly exists for quick feedback while developing, whereas a channel people
actually read wants something closer to once a day (`0 8 * * *`). The
`RANDOM_INSIGHTS_FILTER_*` probabilities deserve the same second look — the
template's values were chosen for local iteration, not for a live audience.

`BOUNTIES_DISCORD_CHANNEL_ID` is optional. In production it points at the
league's bounties channel, where the bot needs **View Channel**, **Send
Messages**, **Attach Files** and **Read Message History**. If the bounties
channel is a forum, the bot needs **Create Posts** instead of **Send
Messages**, and **Manage Threads** to delete its posts. Left unset,
bounties are still recorded but never announced. See
[Bounty announcements](bounty-announcements.md).

`NOMINATIONS_DISCORD_CHANNEL_ID` is optional. In production it points at the
league's nominations channel, where the bot needs **View Channel** and **Send
Messages**, or in a forum **View Channel**, **Create Posts**, **Send Messages
in Posts** and **Manage Threads**. Left unset, nominations are still recorded,
but neither they nor [announcements](nominations.md#announcements) are posted,
and [voting](nomination-voting.md) cannot start. See
[Season MVP nominations](nominations.md#nominations-channel).

`DEBUG_DISCORD_CHANNEL_ID` is mandatory: without it the bot cannot become
active. In production it points at a maintainer channel, where the bot needs
**View Channel**, **Send Messages** and **Embed Links**. Every
developer-facing message goes there.

`DEFAULT_LEAGUE_NAME` is optional. In production it names the league the
server is about, so unscoped insights stay on that league. Left unset,
unscoped insights cover every league. See
[`/insights`](slash-commands/insights.md#default-league).

`NOMINATION_GRACE_PERIOD_HOURS` is optional and 2 when unset. It is how many
hours nominations stay open once a competition's final and bronze match are
played (the final alone where there is no bronze match). Anything but a
positive whole number of at most 8760 (one year) makes the bot fail to start,
and changing it does not move a grace period that has already started. See
[Season MVP nominations](nominations.md).

`NOMINATION_VOTING_PERIOD_HOURS` and `NOMINATION_REVOTE_PERIOD_HOURS` are
optional and 24 each when unset. They are how many hours people can vote for
a Season MVP, and how many a re-vote between tied players lasts. They are
validated like the grace period, and changing them does not move a running
deadline. See [Season MVP voting](nomination-voting.md).

`NOMINATION_VOTER_DISCORD_ROLE_ID` is optional. It is the ID of the Discord
role whose members may vote for a Season MVP. Left unset, everyone who can see
the ballot can vote. See [Season MVP voting](nomination-voting.md#voting).

`DATABASE_URL` is Neon's **direct** (non-pooled) connection string, not the
pooled PgBouncer variant Neon also offers. Each of the two always-on
machines (see [Production topology](production-topology.md)) maintains its
own connection pool through drizzle-orm, not a burst of short-lived
serverless invocations, so Neon's pooler has nothing to add.

Write `.env.production` as plain `KEY=VALUE` lines with no surrounding
quotes — `fly secrets import` stores each value verbatim, so
`RANDOM_INSIGHTS_CRON="0 * * * *"` would push the literal quote characters
and make the bot fail to start on an invalid cron expression.

`TP_SCRAPING_ENABLED` is mandatory: `.env.production` must set it to `true`
or `false`, or the bot fails to start on deploy. Setting it to `false` and
applying the configuration (which restarts the machine, see below) stops all
TP traffic from production — `/importtp` refuses and the TP notification feed
imports nothing — without a code change; set it back to `true` the same way.
Because merging to `main` deploys automatically, add the variable to
`.env.production` and apply the configuration _before_ merging the change that
introduced it, or the new release cannot start; likewise add it to each local
`apps/discord-bot/.env` before pulling that change.

Push the file to Fly as secrets. The `deploy-production` skill automates
this via its "Apply production configuration" action (main checkout
only); the equivalent command by hand is:

```bash
fly secrets import < apps/discord-bot/.env.production
```

Fly stores these encrypted and injects them as environment variables.
Pushing secrets restarts the machine, so it also acts as a way to apply a
config change without a redeploy.

Non-secret settings (`NODE_ENV`, `PORT`) are in `fly.toml`'s `[env]` block
instead, since they are not sensitive and belong in version control.

No database migration step is needed. `packages/db`'s `createDb` runs
drizzle-orm's `migrate()` at startup before the app serves anything, so the
first deploy against an empty Neon database creates the whole schema by
itself.
