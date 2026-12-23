# parse-tp-feed

`packages/parse-tp-feed` reads the notifications TP's Discord integration
posts into the TP feed channel. The bot's
[TP notification feed](../discord-bot/tp-feed.md) and
[import-manual-planner-cli](../import-manual-planner-cli/index.md)'s
`read-tp-feed-history` both use it, so a live notification and one read back
from the channel's history are understood the same way.

## What it owns

- `TpFeedClassifierService` decides what kind of message a message is, from
  its webhook origin and its first embed's title and author: one of the
  notification kinds (match scheduled, start of match, end of match,
  competition trophy, competition news, new skill/characteristic, hired,
  fired, temporarily retired), or `ignored` (registration confirmed, in-match
  events), `not-a-notification` (not from a webhook, or no embed) or
  `unrecognized`. It is the one place this decision is made: the parser
  below parses by it, and `read-tp-feed-history` keeps a message as an
  advancement report when it classifies as `new-skill-or-characteristic`.
- `TpFeedParserService` classifies a message and parses it into a
  `TpFeedParseResult`: a typed `TpFeedEvent` per kind, or one of the three
  non-event statuses. A recognised kind whose fields do not parse is
  `unrecognized`. A scheduled match's time is kept as TP displays it
  (`scheduledText`), never parsed into a date.
- `TpFeedAdvancementParserService` turns one advancement embed into the
  full advancement report described below. The notification parser uses it
  for new skill/characteristic notifications, and its player-line parsing for
  hire, fire and temporary retirement notifications.

The advancement report holds:

- the player line: number, name and position, from the first field's name;
- the team name (the embed footer) and the roster link (the embed author's
  url);
- from the first field's value: `selection` (`random` or `chosen`),
  `category` (`primary`, `secondary` or `characteristics`), `gain` (a skill,
  or a characteristic with its delta) and `sppCost` (the number after the
  star);
- the value as TP wrote it (`rawValue`), and with backticks and extra
  whitespace removed (`valueText`).

A real player line, then three real values (a random characteristic, a
chosen skill, a random skill):

```text
`#6` Grimgor Ironhide *(Black Orc)*
Random Characteristics ` +1 AG ` ` ★16 `
Primary ` Block ` ` ★16 `
Random Primary ` Wrestle ` ` ★3 `
```

A missing player line, team name, roster link or value fails the
advancement parse, and the failure names the field. A value whose wording is
not understood still parses, with `gain` undefined. When none of the
value's shape matched, `selection`, `category` and `sppCost` are undefined too.
The bot keeps echoing such a notification, while `read-tp-feed-history`
lists it as unparsed.

## Structural input, no discord.js

The notification parser and the classifier take `TpFeedMessageInput`: the
message id, whether a webhook posted it, and its first embed as
`TpFeedEmbedLike`, a structural type with only `title`, `description`,
`url`, `author`, `fields` and `footer`. The bot maps a discord.js `Message`
(`webhookId`, `embeds[0]`) to it, and `read-tp-feed-history` a raw REST
message (`webhook_id`, `embeds[0]`). discord.js's `Embed` and the raw REST
JSON both satisfy `TpFeedEmbedLike`, so this package needs no Discord
library: Discord integration is not pure, and stays in its callers.

The package is pure: no I/O. The notification parser logs a warning for an
unrecognized or unparseable notification, naming the message id and the
part that did not match, which keeps it pure (see `CLAUDE.md`'s "Testing
services"). The classifier and the advancement parser do not log; each
caller of the advancement parser reports a failure in its own way.

## Dependency rules

Its only workspace dependency is `packages/domain-enums`, for the
characteristic codes, the skill-access levels and the random/chosen
selection it reports; the feed-only `characteristics` category stays local.
Besides that it uses only `@nestjs/common` (DI and `Logger`), never
`discord.js`. It is used by the server-side `apps/discord-bot` and the
client-side `tools/import-manual-planner-cli`, so it is one of the
deliberate two-sided packages at the
[client/server boundary](../architecture.md#clientserver-boundary).

## Development

```bash
pnpm --filter @blood-bowl-tracker/parse-tp-feed run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/parse-tp-feed run verify  # build + lint + typecheck + format + test
```
