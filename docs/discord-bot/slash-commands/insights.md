# `/insights`

`/insights` shares a fact drawn from a growing tree of categorized
[insights](../../glossary.md#insight) derived from the recorded game data. When
invoked, the bot replies privately, visible only to whoever ran the command —
most facts reply with an embedded leaderboard. In a server channel, the reply
has a Share publicly button that posts it to the channel (see [Slash
commands](../index.md#slash-commands)).

## Argument

The command takes one optional string argument, `category`, a dotted path into
the [fact tree](../../glossary.md#fact-tree) (for example `coach.toplist.teams`):

- **No argument** — the bot picks a random fact from the whole tree.
- **A specific fact path** (e.g. `coach.toplist.matches.played`) — the bot
  returns that fact.
- **A branch path** (e.g. `coach.toplist`) — the bot picks a random fact from
  under that branch.
- **A path that matches nothing** — the bot replies with a not-found message.

As you type the argument, autocomplete suggests the next segment of valid paths
so you can navigate the tree without memorizing it.

## Scope options

Besides `category`, the command takes four optional scope options — `league`,
`era`, `competition` and `match-category`, in that drill-down order. They are
mutually exclusive: supplying more than one replies with a conflict message.
With none of them, facts cover the [default league](#default-league) when
one is configured, and every league otherwise. The embed title names the
scope; see [Titles](#titles).

`league`, `era` and `competition` autocomplete against the recorded data.
The `league` suggestions start with **All leagues** (whenever what you have
typed matches it), which covers every league even when a default league is
configured, and counts as a league choice for the one-scope rule. An
era or competition suggestion names its league and date span —
`BB2020 (Premier League, 2020-01-01 – present)` — the same label `/deepdive`
uses, so same-named eras or competitions can be told apart; a league
suggestion is its bare name.
`match-category` instead offers every match category as a fixed choice, so
there is no id to mistype and no "not found" reply.

Each fact declares which of the four scopes it supports; a fact that does not
support the scope in play is skipped, and asking for it by name replies with a
per-scope refusal message. Exact per-fact scope support is declared on each
fact in `apps/discord-bot/src/insights/fact-tree.ts`. Facts whose values are
not derived from matches or match events (counts of teams, rostered players,
skills, eras, trophies, bounties, competition groups, star player hires) cannot
take a match category. Facts that count competitions played, or that total
match-event points per player, can, because those values do come from matches
(see below).
`stats` is excluded deliberately: only two of the counts it reports have a
category at all, so a category-scoped `stats` would mix scoped and all-time
numbers.

Note that `coach.toplist.competitions.played` and
`team.toplist.competitions.played` change meaning under a match category: they
then count the competitions in which that coach or team actually played a
match of the chosen category (e.g. with Season Final, the seasons whose final
they reached), rather than every competition entered.

## Titles

Every ranked toplist has its own fixed, flavorful headline as its embed title,
and a plain sentence above the rows saying what is ranked and any minimum
number of matches. Both are declared on the fact in
`apps/discord-bot/src/insights/fact-tree.ts`, and no two toplists share a
headline. The headline ends in a phrase naming the scope:

| Scope          | Phrase                       |
| -------------- | ---------------------------- |
| League         | `in <league>`                |
| All leagues    | `across all leagues`         |
| Era            | `in <era> (<dates>)`         |
| Competition    | `in <competition> (<dates>)` |
| Match category | `in <Category> matches`      |

A toplist that takes no scope option shows the bare headline. The sentence is
also shown when there is nothing to rank, above the no-data message.

Other facts (lists, `stats` and `date.onThisDate`) have a plain title, followed
by the scope when they support one: `Eras — GBBL`, or `— All leagues` when
nothing narrows them.

An era or competition is dated as well as named — `BB2020 (2020-01-01 –
present)` — so a reader can tell whether it is finished or still running. A
league and a match category have no date range of their own.

## Default league

The bot can be configured with a default league (`DEFAULT_LEAGUE_NAME`, see
[configuration](../index.md)). When it is set and names a recorded league:

- An `/insights` or [`/onthisdate`](on-this-date.md) run with no `league`,
  `era`, `competition` or `match-category` is narrowed to that league, and
  titled with its name. Pick **All leagues** in `league` to cover every
  league instead.
- Asking by name for a fact that cannot be scoped to a league runs it across
  every league (titled as covering all leagues, or with no scope when it takes
  none) rather than refusing; choosing a league explicitly still gets the
  refusal.
- Drill-down buttons keep the scope the reply was shown under, including an
  explicit **All leagues**.
- The scheduled random insights stay within the default league: an unfiltered
  post covers that league, and an era- or competition-scoped one draws only
  from that league's eras and competitions.

Left unset, or naming no recorded league, everything covers every league as
described above; a name that matches no league is reported in the debug
channel. [`/deepdive`](deepdive.md) is not affected.

## Available facts

The exact event and consequence kinds these facts count live in the database
schema rather than here — see `packages/db/src/schema/game-data/match-events.ts`
(`actionTypeEnum` and `consequenceTypeEnum`) for the authoritative list.

The facts are listed by the part of the fact tree they belong to:

- [Coach facts](insights-facts-coach.md) — `coach.toplist.*`
- [Team facts](insights-facts-team.md) — `team.toplist.*`
- [Player facts](insights-facts-player.md) — `player.toplist.*`
- [Other facts](insights-facts-other.md) — `stats`, `coach.list`, and the race,
  position, skill, star player, era, trophy, competition group and date facts

The bot's startup message carries only the deployment embed; it does not
post a fact from this tree.

The scheduled random insights the bot posts on its own are public, and follow
the default league as described above. A drill-down button on one answers
whoever clicks it with a private reply.

Leaderboards show the top five ranks; ties share a rank, so a leaderboard can
list more than five entries. If the database does not respond in time, the
command falls back to a themed timeout message.
