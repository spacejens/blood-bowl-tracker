# `/deepdive`

`/deepdive` is a lookup and drill-down command for a single recorded subject.
Today it supports these targets — an era, a coach, a team, a player, a star
player, a race, a position, a competition, a competition group, a trophy, and
a league — and is designed to grow further optional, mutually exclusive
targets in future work.

Every reply is private, visible only to whoever ran the command or clicked the
drill-down button that opened it. In a server channel, the reply has a Share
publicly button that posts it to the channel (see [Slash
commands](../index.md#slash-commands)).

Every deepdive embed's headline is the subject's name prefixed with its entity
type's emoji — 🕰️ era, 📋 coach, 🛡️ team, 🎽 player, ⭐ star player, 🧬 race,
🏃 position, 🏟️ competition, 🔁 competition group, 🏛️ league, 🏆 trophy — so
the title
visually matches the button or dropdown entry that opened it. These are the
same emoji the drill-down components carry, read from the single map in
`apps/discord-bot/src/entity-components.service.ts`, so the two can never drift
apart. Where a target's description in
[`/deepdive` embed formats](deepdive-embeds.md) says "the `<x>` name as the
title", that title carries this prefix too. The not-found and database-timeout replies
are plain messages with no embed, so they have no headline to prefix.

## Arguments

The command takes optional string arguments, each autocompleted by name: `era`,
`coach`, `team`, `player`, `star-player`, `race`, `position`, `competition`,
`competition-group`, `trophy` and `league`. A suggestion carries a disambiguator
wherever names repeat, identifying the entity the way the insights toplists do:
a team names its race and coach, `Name (Race, Coach)`; a player names its
position, team, race, era and coach, `Name (Position, Team, Race, Era, Coach)`; a coach shows the span of their recorded
matches, `Name (2021-09-01 – 2023-06-10)`, or the bare name when they have no
matches yet; eras and competitions name their league and date span,
`Name (League, 2021-09-01 – present)`. Position names repeat across races
(nearly every race has a "Lineman"), so a position names its race, and a
position available to several races produces one suggestion per race, all
selecting the same position. Competition groups name their league; trophies
name the owning competition group and its league, or just the league when
awarded directly, `Name (Competition Group, League)`. A star
player has no single team to name, so stars are shown bare, as are races and
leagues. A position with no race recorded is not suggested, since there would
be no race to name, and star positions are excluded from `position`
suggestions — they are looked up via `star-player` instead. Discord caps a
suggestion's label at 100 characters, so an over-long label is cut short with
`…`, losing the end of its context first and the name itself only when the
name alone is too long. Labels are built
in `apps/discord-bot/src/slash-commands/deepdive-autocomplete.service.ts` and,
for the context-carrying ones,
`apps/discord-bot/src/slash-commands/autocomplete-choice-label.service.ts`.

The [default league](insights.md#default-league) setting does not affect
`/deepdive`: every deepdive names its own target.

The command validates its arguments:

- **No argument** — the bot replies with a short usage prompt, because a
  deepdive needs a target. This is framed as "specify a target", not a hard
  validation error, so the command can add targets later without changing this
  contract.
- **More than one argument** (e.g. both `era` and `coach`) — the bot rejects
  the call with an error message instead of guessing which target was
  intended.

## Targets

One line per target — what its embed shows at a glance. The full embed format
for each, including its drill-down buttons, is in
[`/deepdive` embed formats](deepdive-embeds.md).

- **`era:<era>`** — an embed for that era: its league, its start-end dates, its
  rules sets, and a chronological list of its competitions. See
  [the full format](deepdive-embeds.md#era).
- **An era that matches nothing** — the bot replies with a not-found message.
- **`coach:<coach>`** — an embed for that coach: their career span, the
  trophies their teams have won, their most recently played teams and their
  top five teams by matches played. See
  [the full format](deepdive-embeds.md#coach).
- **A coach that matches nothing** — the bot replies with a not-found message.
- **`team:<team>`** — an embed for that team: its race, coach, era list and
  career span, its trophies grouped by era, and its top five players by SPP. See
  [the full format](deepdive-embeds.md#team).
- **A team that matches nothing** — the bot replies with a not-found message.
- **`player:<player>`** — an embed for that player: their team, era, race and
  position, a killer-attribution line if they died, their characteristics, their
  trophies, their per-match-event counters, their star player points, and their
  kills. See [the full format](deepdive-embeds-player.md).
- **A player that matches nothing** — the bot replies with a not-found message.
- **`star-player:<star>`** — an embed for that star: one stat line per rules set
  they have recorded characteristics for, and every team that has hired them.
  See [the full format](deepdive-embeds.md#star-player).
- **A star player that matches nothing** — the bot replies with a not-found
  message.
- **`race:<race>`** — an embed for that race: the eras it has appeared in, its
  positions grouped by era, and its top five teams by matches played. See
  [the full format](deepdive-embeds.md#race).
- **A race that matches nothing** — the bot replies with a not-found message.
- **`position:<position>`** — an embed for that
  [position](../../glossary.md#position): its race(s), one stat line per rules
  set, how many players hold it, and its top five players by SPP. See
  [the full format](deepdive-embeds.md#position).
- **A position that matches nothing** — the bot replies with a not-found
  message.
- **`competition:<competition>`** — an embed for that competition: its type,
  era, group and duration, and its participating teams. See
  [the full format](deepdive-embeds.md#competition).
- **A competition that matches nothing** — the bot replies with a not-found
  message.
- **`competition-group:<group>`** — an embed for that recurring group: its
  league, the trophies it awards, and its competition instances grouped by era.
  See [the full format](deepdive-embeds.md#competition-group).
- **A competition group that matches nothing** — the bot replies with a
  not-found message.
- **`league:<league>`** — an embed for that league: the trophies it awards
  directly and the competition groups it runs. See
  [the full format](deepdive-embeds.md#league).
- **A league that matches nothing** — the bot replies with a not-found message.
- **`trophy:<trophy>`** — an embed for that trophy: what it is awarded for, its
  description, and its recipients grouped by era. See
  [the full format](deepdive-embeds.md#trophy).
- **A trophy that matches nothing** — the bot replies with a not-found
  message.

If the database does not respond in time, the command falls back to a themed
timeout message instead of its normal reply, so it always answers within
Discord's response window.

## Relationship to `/insights`

Toplists and lists in `/insights` of an entity type that has a deepdive attach
one button per listed entity, opening the same view `/deepdive` shows for it —
the button and the command share a single resolver, so their output is always
identical. See [`/insights`](insights.md).

- Skills have no `/deepdive` view, so skill toplists carry no button.
- The consequence-only player toplists (the "happened to the player"
  categories) still get buttons, even though the player deepdive embed never
  shows those categories.
- No `/insights` fact lists leagues, so the `league` target has no `/insights`
  button coverage.

Which facts attach links is decided where each fact builds its reply, in the
services under `apps/discord-bot/src/insights/facts/`.

This is the intended pattern going forward: as `/deepdive` grows more lookup
targets, most `/insights` views that list items of a supported target type are
expected to gain a button per listed item, opening that item's deepdive the
same way the existing lists and toplists do.

Drill-down links render as buttons while a view lists at most 25 items —
Discord's per-message button ceiling. A longer list switches entirely to
dropdown menus instead (one menu per linked entity type, 25 entries per menu,
at most five menus per message), which raises the ceiling to 125 links. Each
menu's placeholder names the kind of entry it holds, such as "Choose a
player", with "(part 1 of 2)" added when one type needs several menus.
Choosing an entry opens the same deepdive its button would have.
Each click or choice answers with a new private reply, visible only to whoever
clicked, below the message it was on; that message is left unchanged. If even that
is not enough, the remaining items are still listed in the embed text and the
description ends with a note counting the ones left without a link — the cap
is visible rather than silent. See
`apps/discord-bot/src/entity-components.service.ts`.

See the implementation in `apps/discord-bot/src/slash-commands/deepdive-command.service.ts`
and the resolvers in `apps/discord-bot/src/deepdive/facts/era-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/coach-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/team-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/player-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/star-player-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/race-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/position-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/competition-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/competition-group-deepdive.service.ts`,
`apps/discord-bot/src/deepdive/facts/league-deepdive.service.ts`, and
`apps/discord-bot/src/deepdive/facts/trophy-deepdive.service.ts`.
