# game-data

`packages/game-data` is the server-side business logic and database access
for the core game entities: ingestion, and the reads that importers, the RPC
API and the Discord bot share. It is used directly, in-process, by
`packages/api-server`, `packages/import-tp-server`, `packages/game-data-queries`
and `apps/discord-bot`, and by `tools/import-manual-planner-cli` as a
deliberate exception (see Rules).

## Rules

- **No network dependency.** It is pure business logic over `packages/db`, so
  any app can use it in-process without pulling in the network-transport
  layer. Its other workspace dependencies are `packages/api-contract`, for the
  shared contract shapes (the `Upsert*` types), `packages/domain-enums`, for
  enum value types, `packages/game-rules`, for the Blood Bowl rules shared with
  client-side tools, and `packages/game-events`, for publishing game events.
- **Game event origin.** The writers of player statuses, deaths (killing
  match events) and era ends publish a game event in the same transaction as
  the write (see [game-events](../game-events/index.md)). Every in-process
  caller of such a writer must run inside a game event origin context
  (`GameEventOriginContextService.run`); otherwise a write with an event to
  publish throws `MissingGameEventOriginError` and rolls back.
- **Bounty settlement rules.** `BountySettlementRulesService` decides which
  bounty settlement, if any, a game event calls for: whose bounties, the
  outcomes they may move from, the outcome they move to and the claim. It is
  pure and exported through `BountiesModule`. The bot's `bounty-settlement`
  subscriber applies it and then announces the settlements (see
  [bounty announcements](../discord-bot/bounty-announcements.md#settlement-messages)).
- **Nomination stages.** `NominationStagesService` opens a competition for
  nominations and moves it on to the grace period and to voting, deciding from
  stored state only, so a repeated or late run is safe, and tells when the next
  deadline of a grace period or vote is. Voting does not start before the
  competition's season leaders are dealt with.
  `DecidingMatchesService` is the pure rule for whether the matches that settle
  a competition are played: a cup's final, or a season's final and bronze match
  (the final alone when the season has two playoff places). Both are in
  `src/nominations/`, exported through `NominationStagesModule`.
- **Nomination announcements.** `NominationAnnouncementRecordsService` lists
  the messages about nominations opening and closing soon, and about vote
  results, that are still to be sent, from stored state. The caller claims one
  before sending it and releases it if sending fails, so concurrent runs never
  both send it. Also exported through `NominationStagesModule`.
- **Nominations.** `NominationRecordsService` stores and removes nominations
  and records the id of each one's post in the nominations channel. It decides
  by the competition's stage in the transaction that writes: a nominator may
  remove their own while nominations are taken, an administrator anyone's until
  voting is over, with or without an award. It answers `duplicate`, storing
  nothing, when the bot has already nominated the player for the match, even if
  that nomination has been removed since; people are not limited. Exported
  through `NominationRecordsModule`.
- **Season leaders.** `SeasonLeadersService` finds who leads a competition in
  each category whose trophy is marked to nominate them, computed from match
  events by the rules that award that trophy. Exported through
  `TrophyAwardsModule`.
- **Leader nominations.** `LeaderNominationRecordsService` lists the
  competitions in their grace period whose leaders are still to be nominated,
  and stores a competition's set and the mark that it is done in one
  transaction, so the set is never partial or repeated. Exported through
  `NominationStagesModule`.
- **Votes.** `NominationVotesService` stores one vote per voter and round,
  refusing one outside the round's deadline or for a player who is no
  candidate. `NominationVoteTallyService` lists a round's candidates (players
  with a standing nomination, in a re-vote those who tied) and counts the votes
  for them; the counts are secret until the round is closed.
  `NominationVoteClosingService` ends a round at its deadline and records the
  awards in the same transaction. `NominationBallotRecordsService` records which
  Discord messages show each ballot and starts a round once its ballot is
  posted. Exported through `NominationVotingModule`.
- **Server-side only.** Client-side tools reach it through
  `packages/api-client` and the RPC API. The one deliberate
  exception is `tools/import-manual-planner-cli`, a local-only
  developer aid that uses `INCOMPLETE_PLAYER_CRITERIA` from this package (see
  [architecture](../architecture.md#clientserver-boundary)).
- **Bot-only reads live elsewhere.** A read only `apps/discord-bot` uses
  belongs in [game-data-queries](../game-data-queries/index.md), which depends
  on this package one-way; this package never imports it. A read an importer
  or the API also needs stays here.
- **Concurrent inserts.** Entity services recover from concurrent-insert races
  with `packages/db`'s `isUniqueViolationOn` (see
  [db](../db/index.md#driver-facing-helpers)).

The generic helpers in `src/shared/` that take a table as a type parameter
are loose functions rather than services; see `CLAUDE.md`'s "Service vs. loose
function", case 1.

## SPP and advancements

Four folders under `src/` share this area:

| Folder | Job |
| --- | --- |
| `spp/` | Earned SPP: award values, event counts, totals and adjustments. |
| `advancements/` | What advancements cost, in what order they were gained and what SPP is left unspent. Includes inferring whether a BBL skill was chosen or random, which is worked out from the prices. |
| `player-skills/` | Writing and reading a player's advancement rows. |
| `curated-advancement-order/` | Applying a hand-curated advancement order to the stored rows. |

`spp/` imports `advancements/`, because the closing SPP sync
(`SppAdjustmentsService`) also settles unspent SPP and skill sources, and
rechecks confirmed orders. `advancements/` imports `player-skills/` and never `spp/` or
`curated-advancement-order/`. A module that needs both `SppModule` and
`AdvancementsModule` imports both; neither re-exports the other.

## Matches

A match can be stored before it is played: an upsert may send a
`scheduledAt` instead of a `playedAt`, never both
(`MatchScheduleConflictError`, a BAD_REQUEST through the API). A later
upsert that sends `playedAt` completes the same match and clears its
scheduled time. Outcome resolution reads played matches only, so an
unplayed match is never reported as unresolved and its empty winner never
reads as a draw. Creating a match with neither `playedAt` nor `scheduledAt`
stores an unscheduled upcoming match; an update that omits both preserves
the stored times. A `scheduledAt` of null clears a stored scheduled time.
An upsert that sends `playedAt` or `scheduledAt` (null included) also clears
the match's `removed` flag.
An upsert with the `markForBotNominations` option, which only live imports
ask for, sets the match's `awaitsBotNominations` mark when it is what records
the match as played: a new match, or one stored as not yet played. Other
writes leave the mark alone, and `MatchesService.clearAwaitsBotNominations`
clears it once the bot has dealt with the match.

`MatchesService.findUnplayedExternalIds` lists a competition's matches not
played yet, removed ones included, by their external ids under one system.

`PlannedMatchesService` follows a source's changes to matches not played yet,
and never touches a played one. `removeUnlisted` flags the upcoming matches a
source no longer lists as `removed`, leaving alone any changed since the fetch
of the list started (an identical rewrite is no change). `replaceTeams` links a
match to exactly its current teams, updating the link of a replaced team in
place. A match with more teams than that fails with a `SurplusMatchTeamsError`,
since a link cannot be deleted.

A match event that breaks a rule of its own payload fails with a
`MatchEventValidationError`, a BAD_REQUEST through the API: a `death`
consequence sent with an action type other than `death` or `foul`, or a team
era that does not play in the match. Only an event whose external ids match
several stored events is a `CONFLICT` (`MatchEventUpsertConflictError`).

## Position keywords sync

`PositionRulesSetKeywordsService.sync` is insert-only: it adds a keyword
association missing from a later batch, but never removes one that batch no
longer lists, so the join is not authoritative-by-replacement. Not every sync
works this way: the position skill categories sync replaces a position's whole
set, flagging a category it no longer lists `removed`.

The database is long-lived, so an association that should no longer hold is not
corrected by a later import, and retiring one is not currently supported: a tracked row cannot
be deleted (see [History tracking](../database.md#history-tracking)), and
the join has no removal flag. Supporting it would first take a schema change
adding one, with readers filtering on it, as the trophy award rule tables do
(see [Curated sets that shrink](../database.md#curated-sets-that-shrink)).

## Testing

`pnpm run test` runs the unit tests and then a real-Postgres integration
suite (`pnpm run test:e2e`), so a running Docker daemon is required:
`testcontainers` starts a throwaway Postgres container on a random port for
the run. It is deliberately not the docker-compose `postgres` service, whose
fixed container name only one worktree can hold at a time.

## Development

```bash
pnpm --filter @blood-bowl-tracker/game-data run test      # unit + integration tests (needs Docker)
pnpm --filter @blood-bowl-tracker/game-data run test:e2e  # integration tests only
pnpm --filter @blood-bowl-tracker/game-data run verify    # build + lint + typecheck + format + test
```
