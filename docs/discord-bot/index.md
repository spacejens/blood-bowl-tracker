# Discord Bot

The `apps/discord-bot` application connects to Discord using a bot account. On
launch it posts a deployment status message to a configured channel, it posts
scheduled random facts from a tree of tracked-data insights on a cron
schedule, and it serves slash commands such as `/insights`. This page
explains how to set up the bot on the Discord side and how to configure the
application.

## How it fits together

- It hosts [`packages/api-server`](../api/index.md#api-server)'s `/rpc`
  endpoint in-process; there is no separately deployed API.
- It reads tracked data through [game-data](../game-data/index.md) and its
  bot-only statistics and lookups through
  [game-data-queries](../game-data-queries/index.md), in-process, without a
  network hop. Data newly landed by any importer is a candidate for a new
  command, fact or insight.
- The [bounty commands](slash-commands/bounties.md) write through game-data's
  `BountiesService` in-process, and replace the player's
  [announcement](bounty-announcements.md) in the bounties channel.
- It is also a direct importer: the [`/importtp`](slash-commands/import-tp.md)
  command and the [TP notification feed](tp-feed.md) classify a TP URL with
  [tp-paths](../tp-paths/index.md)' `TpPageClassifierService` and call the
  matching [import-tp-server](../import-tp-server/index.md) entry point in-process,
  through one shared dispatch.
- It connects to Discord through [discord-client](../discord-client/index.md)
  and records each handled interaction, best effort, into
  [discord-bot-usage](../discord-bot-usage/index.md) through its
  `UsageRecordingService`.
- Its user-facing error and status messages follow the conventions in
  [architecture.md](../architecture.md#discord-bot-user-facing-messages).

## 1. Create a Discord application and bot

1. Sign in to the [Discord Developer Portal](https://discord.com/developers/applications).
2. Click **New Application**, give it a name, and create it.
3. Open the **Bot** tab. The application already has a bot user attached.
4. Under **Token**, click **Reset Token** and copy the value. This is your
   `DISCORD_BOT_TOKEN`. Treat it like a password — anyone with it can control
   your bot. If it leaks, reset it here to invalidate the old one.
5. Under **Privileged Gateway Intents**, enable **Message Content Intent**.
   The bot declares this intent unconditionally, so Discord refuses the
   connection outright — the bot fails to start — unless it is enabled here,
   regardless of whether you use the [TP notification feed](tp-feed.md). It
   is what lets the bot read the embeds of messages it did not post itself,
   which that feed needs; nothing else the bot does uses it.

## 2. Invite the bot to your server

1. Open the **OAuth2 > URL Generator** tab.
2. Under **Scopes**, select `bot` and `applications.commands`. The
   `applications.commands` scope is required for the bot's slash commands
   (e.g. `/insights`) to register.
3. Under **Bot Permissions**, select at least **Send Messages**, **Embed
   Links** (the startup message and most `/insights` facts are embeds), and
   **View Channel** for the target channels. If you use the
   [TP notification feed](tp-feed.md) (see [its setup](tp-feed-setup.md#configuration)), also select **Read Message History**
   and **Add Reactions** for the source channel.
4. Copy the generated URL, open it in a browser, choose your server, and
   authorize. You need **Manage Server** permission on that server to add the
   bot.

## 3. Find the channel id

1. In Discord, open **User Settings > Advanced** and enable **Developer Mode**.
2. Right-click the channel you want the bot to post its developer-facing
   messages in, such as its startup message, and choose **Copy Channel ID**.
   This is your `DEBUG_DISCORD_CHANNEL_ID`.
3. Do the same for the channel the scheduled random insights should go to, to
   get `RANDOM_INSIGHTS_DISCORD_CHANNEL_ID`. Once the bot is serving real server
   members, these should be two different channels: the debug channel carries
   diagnostic output for whoever runs the bot, while the scheduled insights are
   the bot's regular output for everyone. Give the insights channel a name
   that signals it carries the bot's automated posts rather than conversation
   — something along the lines of `bot-updates` or `tracker-insights` — so
   members know what to expect there. Pointing both variables at the same test
   channel is fine for purely local development.
4. Make sure the bot can see and post in those channels (channel permissions
   must allow the bot's role to View Channel, Send Messages, and Embed Links —
   both the startup message and the scheduled insights are posted as plain
   channel messages, not slash-command replies, so they need Embed Links
   rather than relying on Discord's own interaction-response handling).

## 4. Configure the application

Configuration is supplied through an environment file in the app directory.

1. Copy the template:

   ```bash
   cp apps/discord-bot/.env.example apps/discord-bot/.env
   ```

2. Edit `apps/discord-bot/.env` and set:
   - `DISCORD_BOT_TOKEN` — the token from step 1.
   - `DEBUG_DISCORD_CHANNEL_ID` — required; the channel id from section 3.
     The bot posts every developer-facing message here, such as startup
     messages and error diagnostics, so it belongs in a maintainer channel.
     The bot needs **View Channel**, **Send Messages** and **Embed Links**
     there.
   - `STANDBY_STARTUP_MESSAGE_ENABLED` — optional, and enabled by default.
     Only a `false` value (case-insensitive, surrounding whitespace ignored)
     disables it; an unset, empty, or otherwise unrecognised value keeps the
     default. It controls whether a _standby_ instance also
     posts a startup announcement — the active instance always posts its own,
     regardless of this setting. It matters only where a standby actually
     runs, which is why `apps/discord-bot/.env.example` leaves it commented
     out. See [Production topology](production-topology.md) and
     [Production monitoring](production-monitoring.md) for how the standby
     works and why silencing its announcement can be useful.
   - `DEBUG_COMMAND_DISCORD_ROLE_ID` — optional, and unset by default. The id of a
     Discord server role whose members may run the `debug` maintainer slash commands
     ([`/debuginteractions`](slash-commands/debug-interactions.md),
     [`/debugtopusers`](slash-commands/debug-top-users.md),
     [`/debugfilterusage`](slash-commands/debug-filter-usage.md) and
     [`/debugincompleteimport`](slash-commands/debug-incomplete-import.md)). Left unset,
     those commands are open to everyone who can see them. Set it and anyone
     without the role gets a private refusal instead — including anyone
     running one in a direct message with the bot, where there is no server
     role to check against. Copy a role id with Developer Mode enabled, from
     Server Settings > Roles > right-click the role > Copy Role ID.
   - `ADMIN_COMMAND_DISCORD_ROLE_ID` — optional, and unset by default. The id of a
     Discord server role whose members may run the league-administrator
     slash commands ([`/importtp`](slash-commands/import-tp.md), the
     [bounty commands](slash-commands/bounties.md),
     [`/givenupevents`](slash-commands/given-up-events.md) and
     [`/opennominations`](slash-commands/open-nominations.md)). Independent
     of `DEBUG_COMMAND_DISCORD_ROLE_ID`, and behaves the same way: left unset, those
     commands are open to everyone who can see them. The role also decides who
     may remove other people's nominations with
     [`/removenomination`](slash-commands/remove-nomination.md); left unset,
     everyone may.
   - `RANDOM_INSIGHTS_CRON` — when the bot posts a scheduled random insight,
     as a standard 5-field cron expression (an optional sixth leading field is
     seconds), in the bot process's local time zone (in the Docker deployment
     this is UTC unless `TZ` is set). `0 * * * *` posts hourly. An invalid
     expression makes the bot fail to start. The hourly example exists for
     local testing, where fast feedback while developing matters; a channel
     serving real members generally wants a far lower frequency, such as once
     a day (`0 8 * * *`).
   - `RANDOM_INSIGHTS_DISCORD_CHANNEL_ID` — the channel the scheduled random
     insights are posted to, from section 3. Once the bot is released to real
     members this is its own dedicated channel, separate from the debug
     channel.
   - `RANDOM_INSIGHTS_FILTER_PROBABILITY` — percent chance (integer 0-100)
     that a scheduled insight is scoped to one randomly chosen era or
     competition instead of being unfiltered. With `DEFAULT_LEAGUE_NAME`
     set, "unfiltered" means the default league, and the era or competition
     is drawn from that league only. The template's value is a starting
     point picked for local testing.
   - `RANDOM_INSIGHTS_FILTER_CURRENT_ERA_PROBABILITY` — percent chance
     (integer 0-100) that an era- or competition-scoped insight draws only
     from ongoing eras (those that have started and have no end date or a last
     day not yet past). Like `RANDOM_INSIGHTS_FILTER_PROBABILITY`, the
     template's value is a local-testing starting point; how varied the posts
     in a live channel should feel is worth deciding deliberately for that
     audience.
   - `TP_FEED_SOURCE_DISCORD_CHANNEL_ID` — optional, and unset by default. The
     channel TP's own Discord integration posts its league notifications into.
     Set it and the bot parses those notifications; left unset, the feature is
     entirely off. See [TP notification feed setup](tp-feed-setup.md).
   - `BOUNTIES_DISCORD_CHANNEL_ID` — optional, and unset by default. The
     channel the bot announces bounties in, one message per player with
     active bounties, replaced whenever a
     [bounty command](slash-commands/bounties.md) changes them, and one
     message per settlement when a bounty is claimed or escapes (none when
     a BBL import caused the settlement). The channel may be a text or a
     forum channel (a forum gets one post per message). Left unset, no bounty
     is announced. The bot needs **View Channel**, **Send Messages**,
     **Attach Files** and **Read Message History** there; deleting its own
     earlier messages needs nothing more in a text channel. In a forum it also
     needs **Create Posts** and **Manage Threads**. See
     [Bounty announcements](bounty-announcements.md).
   - `NOMINATIONS_DISCORD_CHANNEL_ID` — optional, and unset by default. The
     channel the bot announces open nominations and their deadline in, and
     posts each nomination in, deleting it when the nomination is removed.
     [Voting](nomination-voting.md) happens there too, so it needs the channel.
     Left unset, nominations are recorded but nothing is posted. The bot needs
     **View Channel** and **Send Messages** there, or in a forum **View
     Channel**, **Create Posts**, **Send Messages in Posts** and **Manage
     Threads**. See
     [Season MVP nominations](nominations.md#nominations-channel).
   - `DEFAULT_LEAGUE_NAME` — optional, and unset by default. The name of the
     league (matched case-insensitively) that insights with no league, era,
     competition or match category are narrowed to, in `/insights`,
     `/onthisdate` and the scheduled random insights. Left unset, such
     insights cover every league. A name that matches no league is reported
     to the debug channel when the bot becomes active, and insights then
     cover every league until a league with that name is imported. See
     [`/insights`](slash-commands/insights.md#default-league).
   - `NOMINATION_GRACE_PERIOD_HOURS` — optional, 2 by default. How many hours
     nominations stay open once a competition's final and bronze match are
     played (the final alone where there is no bronze match). The bot nominates
     the season's statistical leaders when that time starts. Anything but a
     positive whole number of at most 8760 (one year) makes the bot fail to
     start. Changing it does not move a grace period that has already started.
     See [Season MVP nominations](nominations.md).
   - `NOMINATION_VOTING_PERIOD_HOURS`, `NOMINATION_REVOTE_PERIOD_HOURS` —
     optional, 24 each by default. How many hours people can vote for a
     Season MVP, and how many a re-vote between tied players lasts. Validated
     like the grace period, and changing them does not move a running
     deadline. See [Season MVP voting](nomination-voting.md).
   - `NOMINATION_VOTER_DISCORD_ROLE_ID` — optional, and unset by default. The
     ID of the Discord role whose members may vote for a Season MVP. Left
     unset, everyone who can see the ballot can vote. See
     [Season MVP voting](nomination-voting.md#voting).
   - `IMPORT_BBL_API_TOKEN`, `IMPORT_TP_API_TOKEN`, `IMPORT_MANUAL_API_TOKEN`
     — the bearer tokens the API accepts on `/rpc`, one per importer tool
     (`tools/import-bbl`, `tools/import-tp`, `tools/import-manual`). Any
     hard-to-guess string works for local development; each must match the
     `connection.apiToken` in that tool's `import-*-config.json5`. A request
     with no token, or one matching none of these, is rejected with `401`.
     Leaving a variable empty disables that caller.
   - `TP_FRONTEND_BASE_URL`, `TP_BACKEND_BASE_URL` — required; the bot fails
     to start without them. TP's frontend and backend API base URLs, each
     with a trailing slash, which [`/importtp`](slash-commands/import-tp.md)
     needs to import from TP.
   - `TP_SCRAPING_ENABLED` — required; `true` or `false` (case-insensitive),
     and any other value, or leaving it unset, makes the bot fail to start.
     The master switch for the bot's TP scraping and live importing. Set to `false`, the
     bot sends no request to TP:
     [`/importtp`](slash-commands/import-tp.md) replies that TP scraping is
     disabled, and the [TP notification feed](tp-feed.md) still parses and
     echoes notifications but imports nothing. The two TP settings above
     are required either way.

`apps/discord-bot/.env` is git-ignored, so your secrets are never committed.
Docker Compose loads this file via the `env_file` entry for the `discord-bot`
service.

## 5. Run it

With Docker Compose:

```bash
docker compose up discord-bot
```

On startup the bot logs in and posts a deployment status message to
`DEBUG_DISCORD_CHANNEL_ID`. If a required token or channel id is
missing or invalid, startup fails with an error in the logs (the bot is
intentionally fail-fast about misconfiguration).

For the production deployment — the Fly.io app, the Neon database, and how
production configuration and secrets get there — see
[Production hosting](production-hosting.md).

For local development alongside the always-on production bot — why a local
instance needs its own Discord application and its own dev-only server, and
how to set them up — see
[Local development bot identity](local-development.md).

To turn on the [TP notification feed](tp-feed.md), with its channels, the
bot's channel permissions and the Message Content Intent, see
[TP notification feed setup](tp-feed-setup.md).

## Slash commands

The bot registers these slash commands globally rather than per server, so they
work both in every server the bot belongs to and in a direct message to the bot
(see each command's page for details), though DM use still requires the user to
share a server with the bot — this is the guild-install model, not a broader
user-install. If the database does not respond in time, a command falls back to
a themed timeout message instead of its normal reply. A reply that takes longer
than Discord's response window, for example because several reads are slow, is
[deferred automatically](../discord-client/index.md#slow-replies): Discord shows
that the bot is thinking until the reply is ready.

Global registration is what makes DM use possible, and it trades away the
near-instant propagation that per-server registration had. After a deploy that
changes what a command _looks_ like — its name, description, or options —
Discord can take up to about an hour to show the new definition, and the old
definition keeps working in the meantime. An unchanged `/insights` or
`/deepdive` listing shortly after such a deploy is normal, not a sign the deploy
failed. The delay only applies to changes in what the bot sends to Discord at
startup; a deploy that only changes how a command answers (handler logic) takes
effect immediately.

Every reply to a slash command, button click or select-menu choice is
private: only the user who triggered it sees it. A drill-down button on a
private reply adds a new private reply below it, and one on a scheduled
random insight, which is public, answers whoever clicked privately. In a
server channel, each private reply carries a **Share publicly** button
(unless the user cannot post there, or the reply belongs to
[Season MVP voting](nomination-voting.md#voting)): clicking it posts the reply to the
channel, marked as shared by that user without pinging anyone, and removes
the button from the private reply. Messages the bot posts on its own (the
startup message, the scheduled random insights and the
[TP notification feed](tp-feed.md)'s lines) stay public. Apart from shared
replies, the only public replies to an interaction are
[`/importtp`](slash-commands/import-tp.md)'s progress and result messages
once Discord no longer lets the bot update its private reply; see
[discord-client](../discord-client/index.md#reply-visibility) and
[sharing a reply publicly](../discord-client/index.md#sharing-a-reply-publicly).

- [`/insights`](slash-commands/insights.md) — shares a random or chosen fact
  from a tree of categorized insights, with autocomplete to navigate the fact
  tree.
- [`/deepdive`](slash-commands/deepdive.md) — a lookup/drill-down command for
  a single recorded subject. It supports eleven targets — an era, a coach, a
  team, a player, a star player, a race, a position, a competition, a
  competition group, a trophy, and a league — each reachable both directly and
  via the drill-down buttons and select menus on `/insights` and on other
  `/deepdive` embeds.
- [`/onthisdate`](slash-commands/on-this-date.md) — what happened on one
  calendar date across every recorded year, and which matches are scheduled for
  it.
- [`/nominate`](slash-commands/nominate.md) — nominate a player for the
  [Season MVP](nominations.md) while a competition takes nominations; the
  winner is then [voted for](nomination-voting.md).
- [`/nominations`](slash-commands/nominations.md) — list a competition's
  nominations.
- [`/removenomination`](slash-commands/remove-nomination.md) — take back a
  nomination: one's own, or for a league administrator anyone's.
- [`/debuginteractions`](slash-commands/debug-interactions.md) — maintainer
  tooling: the most recent recorded bot interactions, optionally filtered to
  one user and/or one outcome, with a numbered button per row for retriggering that interaction.
- [`/debugtopusers`](slash-commands/debug-top-users.md) — maintainer
  tooling: the Discord users with the most recorded bot interactions, most
  active first, optionally narrowed to one interaction kind and/or a recent
  window.
- [`/debugfilterusage`](slash-commands/debug-filter-usage.md) — maintainer
  tooling: which Discord users have ever narrowed a command with an optional
  filter argument versus those who have only ever invoked commands plain,
  optionally narrowed to a recent window.
- [`/debugincompleteimport`](slash-commands/debug-incomplete-import.md) —
  maintainer tooling: the teams with players whose import data is
  incomplete, grouped by coach with the largest problems first, and
  paginated.
- [`/importtp`](slash-commands/import-tp.md) — league-administrator tooling:
  imports the TP competition, match, team or official team list a URL
  points to, right away, replying with a per-stage summary.
- [`/addbounty`, `/editbounty` and `/removebounty`](slash-commands/bounties.md)
  — league-administrator tooling: put a bounty on a player, change an active
  bounty's amount or reason, or take back one recorded by mistake.
- [`/givenupevents`](slash-commands/given-up-events.md) —
  league-administrator tooling: the game event deliveries the bot gave up
  on, with a button to replay or dismiss each one.
- [`/opennominations`](slash-commands/open-nominations.md) —
  league-administrator tooling: open a competition for
  [Season MVP nominations](nominations.md) when no live import did.

### Number formatting

Every count in `/insights`, `/deepdive` and `/onthisdate` replies, and in the
admin, debug and TP-import output, goes through `NumberFormatterService`
(`apps/discord-bot/src/shared/number-formatter.service.ts`), so equivalent
numbers look the same in every reply: counts are grouped with thousands
separators (`1,234`), and a counted noun agrees with its number (`1 day`,
`91 days`, `1 serious injury`). Money amounts keep the same grouping with a
`gp` suffix. Ranks, years, dates and ids are not quantities and are printed
as-is.

### Presentation conventions

The same concept is shown the same way in every reply:

- **Date spans** (an era's or competition's `Dates:`, a coach's or team's
  `Career:`, an era named with its range) go through
  `DateRangeFormatterService`
  (`apps/discord-bot/src/shared/date-range-formatter.service.ts`):
  `2021-09-01 – 2023-06-10`, `2021-09-01 – present` for an ongoing range,
  `not started` for a competition with no start date yet (announced before
  its first match),
  and a single `2024-03-16` when both ends fall on the same day.
  Dropdown second lines for coaches, competition groups and leagues use years
  only, from the same service: `2019–2026`, `2025` or `2019–present`.
- **Points in time** (the startup message's commit time, TP back-off
  deadlines) use Discord's timestamp markup, `<t:N:f>` with `N` in epoch
  seconds, built with discord.js `time()` and `TimestampStyles`, so each
  reader sees them in their own time zone.
- **Bold** marks section headings in the text-style debug and admin replies
  (`/importtp`, `/debugfilterusage`), and the gp amounts, the total and the
  claiming team in the bounties-channel wanted and settlement posts, which
  are styled as posters (see [Bounty announcements](bounty-announcements.md)).
  Usernames are never bold, and deepdive and list embeds, bounty command
  replies, autocomplete labels and toplists stay plain.
- **Lists of three or more items** in running text take a comma before the
  final "and" or "or": `A, B, and C`.
- **Star player points** are written as `SPP` in labels and headings.
- **Titles** are sentence case (`Star players`, `Top bot users`).

### Drill-down buttons and blank entity names

Every drill-down button and select-menu option (from both `/insights` and
`/deepdive`) is built in one place, `EntityComponentsService` in
`apps/discord-bot/src/entity-components.service.ts`. Discord rejects a
component with an empty `label` outright — failing the whole interaction — and
some imported entities (players, so far) genuinely have a blank name in the
source data. `ComponentTextService` in
`apps/discord-bot/src/component-text.service.ts`, which the Season MVP vote
picker uses too, substitutes a placeholder whenever a label is empty or
whitespace-only.

That placeholder is a **zero-width space** (`U+200B`), not the more obvious
non-breaking space (`U+00A0`): Discord's API rejects an NBSP-only label with
a `400 BASE_TYPE_REQUIRED` error, treating it as blank the same as `''` —
confirmed against the live API while fixing #350, after it passed code
review and every unit test with NBSP. A zero-width space isn't normalized
away the same way and is accepted, while still rendering visually blank.
Any future case needing a Discord text field that must be non-empty but
visually blank should use the same character, and should be confirmed
against a live bot before trusting a "should be valid" assumption about
Discord's validation.

Discord also rejects a button label over 80 characters and a select-menu option
label over 100, while names can be longer. `ComponentTextService` cuts such a
label to the limit, measured in UTF-16 units without splitting a surrogate
pair, and ends it with `…`.

A select-menu option's second line comes from `EntityOptionDescriptionsService`
in `apps/discord-bot/src/entity-option-descriptions.service.ts`, with one batch
query per kind of entity. Drill-down dropdowns look it up only for the options
they render; the Season MVP vote looks it up for every candidate, on all pages.
It is cut to 100 characters like the label. A coach's line is shortened in its
team name instead, and a competition's, competition group's or era's in its
league name, so that the counts and dates stay visible.
`ScopeOptionLinesService` words the lines of those three kinds and of leagues,
and `CatalogOptionLinesService` those of races, positions and trophies. A kind
of entity without a lookup in `EntityOptionDescriptionsService` has no second
line.
