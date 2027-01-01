# `/deepdive`

`/deepdive` is a lookup and drill-down command for a single recorded subject.
Today it supports these targets — an era, a coach, a team, a player, a star
player, a race, a position, a competition, a competition group, a trophy, and
a league — each as an optional, mutually exclusive argument.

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
`competition-group`, `trophy` and `league`.

The [default league](insights.md#default-league) setting does not affect
`/deepdive`: every deepdive names its own target.

### Autocomplete

A suggestion carries a disambiguator wherever names repeat, identifying the
entity the way the insights toplists do:

- **Team** — `Name (Race, Coach)`.
- **Player** — `Name (Position, Team, Race, Era, Coach)`.
- **Coach** — `Name (2021-09-01 – 2023-06-10)`, the span of their recorded
  matches, or the bare name when they have no matches yet.
- **Era and competition** — `Name (League, 2021-09-01 – present)`.
- **Trophy** — `Name (Competition Group, League)`, or `Name (League)` when
  awarded directly.
- **Competition group** — `Name (League)`.
- **Position** — names its race. Position names repeat across races (nearly
  every race has a "Lineman"), and a position available to several races
  produces one suggestion per race, all selecting the same position.
- **Star player, race and league** — the bare name.

A position with no race recorded is not suggested, since there would be no
race to name, and star positions are excluded from `position` suggestions —
they are looked up via `star-player` instead. Discord caps a suggestion's
label at 100 characters, so an over-long label is cut short with `…`, losing
the end of its context first and the name itself only when the name alone is
too long. Labels are built in
`apps/discord-bot/src/slash-commands/deepdive-autocomplete.service.ts` and,
for the context-carrying ones,
`apps/discord-bot/src/slash-commands/autocomplete-choice-label.service.ts`.

### Validation

The command validates its arguments:

- **No argument** — the bot replies with a short usage prompt, because a
  deepdive needs a target.
- **More than one argument** (e.g. both `era` and `coach`) — the bot rejects
  the call with an error message instead of guessing which target was
  intended.
- **A value that is not an id** (a name typed instead of picked from the
  suggestions) — the bot asks for one of the suggestions.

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
  era, group and duration, its match counts, and its participating teams. See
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
timeout message instead of its normal reply. A reply that is slow all the same
is [deferred automatically](../../discord-client/index.md#slow-replies).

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
Choosing an entry opens the same deepdive its button would have. If even 125
is not enough, the remaining items are still listed in the embed text and the
description ends with a note counting the ones left without a link — the cap
is visible rather than silent. See
`apps/discord-bot/src/entity-components.service.ts`.

In a dropdown, entries also have a second line, depending on their kind:

- **Player:** position, team, era and coach, such as "Blitzer, Reikland
  Reavers, 2026, Jens".
- **Star player:** how often it was hired and by how many teams, over all eras:
  "Hired 14 times by 9 teams", or "Never hired".
- **Team:** race and coach, such as "Orc, Jens".
- **Coach:** the team that played most recently, how many other teams the coach
  has, and the years of the coach's first and last played match, such as
  "Reikland Reavers + 3 more, 2019–2026". For a coach who has not played, the
  line names one of the teams, without years: "Reikland Reavers + 3 more". A
  coach without a team has no second line.
- **Competition:** league and dates, such as "Old World League, 2025-03-01 –
  2025-06-15". The dates are "2025-03-01 – present" without an end date, and
  "not started" without a start date.
- **Era:** league and dates, such as "Old World League, 2019-01-01 – present".
- **Competition group:** league, number of competitions, and the years from the
  first start to the last end, such as "Old World League, 12 competitions,
  2019–2026". The years end with "present" while a started competition has no
  end date, and are left out when none has started.
- **League:** the years from the first era's start to the last era's end, and
  the number of eras and competitions, such as "2019–2026, 3 eras, 40
  competitions". The years end with "present" while an era has no end date, and
  are left out when the league has no eras.
- **Race:** the number of teams that have ever played it, in any league or era:
  "14 teams", "1 team" or "No teams".
- **Position:** the races it belongs to, such as "Dwarf", or "Dwarf, Human" for
  several. A position without a race has no second line.
- **Trophy:** the competition group, or the league for a trophy awarded across
  it, whether a team or a player wins it, and its description, such as "Major
  League, player trophy: Voted by all coaches." A long line loses the end of
  its description. A trophy without a description ends after the recipient:
  "Major League, player trophy".

If looking these up fails or takes too long, the dropdown is shown without them.

Each click or choice answers with a new private reply, visible only to whoever
clicked, below the message it was on; that message is left unchanged.

See `apps/discord-bot/src/slash-commands/deepdive-command.service.ts` and the
per-target resolvers, `apps/discord-bot/src/deepdive/facts/*-deepdive.service.ts`.
