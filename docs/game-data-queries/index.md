# game-data-queries

`packages/game-data-queries` holds the read-only statistics, toplists,
deepdive counts and lookups that only `apps/discord-bot` uses. Everything
that writes game data, and every read an importer or the RPC API also needs,
stays in `packages/game-data`.

## Why it exists

`packages/api-server` and `packages/import-tp-server` load `packages/game-data`
to persist imported data. If every `game-data` entity service also carried
the bot's reporting queries, the importers would ship code they never call,
and a change to a Discord insight would land in the same class as ingestion
logic. Keeping the bot-only reads here gives each side its own reason to
change.

## Rules

- A read lives here only when `apps/discord-bot` is its only caller. A read
  that an importer, the API or `game-data` itself also uses stays in
  `packages/game-data`, and the bot calls it there.
- The dependency points one way: this package imports `packages/game-data`
  (for `FactScope`, the match scope filter, the match event type groups, the
  advancement pricing model and modelled unspent SPP); `packages/game-data`
  never imports this package.
- Only `apps/discord-bot` depends on this package.
- Its workspace dependencies are [game-data](../game-data/index.md) (one-way:
  game-data never imports it), `packages/db`, `packages/domain-enums` and
  `packages/api-contract`.

## Layout

Per entity, a `<Entity>QueriesService` holds that entity's bot-only reads, for
example `CoachesQueriesService` beside `game-data`'s `CoachesService`.
Statistics that grew into their own services keep their own names, such as
`TeamsStatisticsService`, `TeamAverageStatisticsService`,
`CoachAverageStatisticsService`, `CoachTeamSummariesService` (each coach's
latest team, team count and span of play, behind the second line of coach
dropdown options), `PlayerDeathService`, `OnThisDateService`,
`OnThisDateScheduledMatchesService`, `BountyToplistQueriesService` (bounty gold
totals behind the `/insights` bounty toplists) and `SppInMatchService` (SPP
gained per player, or per team, in a single match, and players ranked by how
many matches they gained SPP in, see [star player
points](../database/star-player-points.md)). `SppToplistService` ranks players
by SPP earned within a competition or match category.
`StarPlayersService` reads star players by their position: who hired them and
how often, including the hire totals shown on star player dropdown options.
`src/advancements/` holds what the player deepdive shows about advancements:
`CharacteristicAdvancementsQueriesService` (characteristic increases),
`PlayerPricingModelService` (how the player's era prices advancements) and
`PlayerUnspentSppService` (`game-data`'s modelled unspent SPP, settled against
the stored figure). `src/nominations/` holds the reads behind
[nominations](../discord-bot/nominations.md): `NominationCandidatesService`
(who can be nominated now, and for which matches) and
`NominationsQueriesService` (stored nominations, for the nomination commands,
and their counts, for the `stats` insight). It also holds `MatchFeatsService`,
which finds the players who did something rare in one match, by the rules in
`MatchFeatRulesService`. `src/shared/` holds the read helpers only these
queries use, such as `MatchEventCountsService`, `PerMatchAverageSqlService`
and `LikePatternService`.

## Played and upcoming matches

Every query that touches `matches` applies `isPlayed(matches)` or
`isUpcoming(matches)` from `packages/db`, which the
`local/no-raw-matches-table` lint rule enforces, and its spec asserts the
filter with `containsCondition`. By default they read played matches only,
because a match that is not yet played has no result, so counting it would add a
phantom draw. None of the exceptions below counts a removed match.
`MatchesQueriesService.countByStatus` reads both played and upcoming matches, to
split them by status. Two others read exactly the matches still to be played:
`MatchesQueriesService.countUpcomingByCompetition` counts them, and
`OnThisDateScheduledMatchesService` lists those scheduled for a calendar date.

## Testing

Unit specs follow the repo-wide service testing rules in `CLAUDE.md`.
`pnpm run test` also runs a real-Postgres suite (`test/*.e2e-spec.ts`), so a
running Docker daemon is required; see [game-data's Testing section](../game-data/index.md#testing).
