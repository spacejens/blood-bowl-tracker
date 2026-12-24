# import-tp-server

`packages/import-tp-server` imports one TP team, one TP match (completed, or
planned when asked to) with its teams and competition, one TP competition with
its registered teams and trophy awards, or TP's official team list for every
rules set, straight into the database. It is server-side code that calls
`packages/game-data` in-process and never goes over RPC, and it is the
server-side half of every TP import. Both kinds of import share it: the bot's
live entry points call it directly, and the RPC procedures that
`tools/import-tp`'s bulk run calls are implemented with it:

- **The live team import**, `TpFetchTeamImportService.importTeam(...)`, which
  fetches a roster from TP's API first. `apps/discord-bot`'s
  [`/importtp`](../discord-bot/slash-commands/import-tp.md) and its
  [TP notification feed](../discord-bot/tp-feed.md) call it, and the other
  live entry points below, in-process — see [team-import.md](team-import.md).
- **The live match import**, `TpFetchMatchImportService.importMatch(...)` —
  see [match-import.md](match-import.md).
- **The live match-teams import**,
  `TpFetchMatchTeamsImportService.importMatchTeams(...)`, which imports
  both teams of a match in any state, finished or not — see
  [match-import.md](match-import.md#importing-a-matchs-teams-live).
- **The live competition import**,
  `TpFetchCompetitionImportService.importCompetition(...)` — see
  [competition-import.md](competition-import.md).
- **The live official-teams import**,
  `TpFetchOfficialTeamsImportService.importOfficialTeams(...)` — see
  [official-teams-import.md](official-teams-import.md).
- **The `tpRosters.import` RPC procedure**, which `packages/api-server`
  implements with it. `tools/import-tp`'s bulk run calls that procedure once
  per downloaded roster file, so a bulk import and a live one import a team
  the same way — see
  [team-import.md](team-import.md#the-tprostersimport-procedure).
- **The `tpMatches.import` RPC procedure** — see
  [match-import.md](match-import.md).
- **The `tpCompetitions.import` RPC procedure** — see
  [competition-import.md](competition-import.md).
- **The `tpOfficialTeams.import` RPC procedure** — see
  [official-teams-import.md](official-teams-import.md).

## What it owns

- **Live fetch**: every live fetch service (roster, match, official teams,
  awards, inscriptions, bracket) builds its requests as `packages/tp-paths`
  `TpRequest`s and makes them through `TpRequestFetchService`, which fetches
  through `packages/scrape-tp`, rethrows a TP block (`TpBlockedError`) so the
  whole import stops, and records any other failure as one ImportError
  (`Could not fetch <what>: <reason>`). `TpRosterFetchService`, for example,
  builds its request with `TpRosterPathsService` and parses the response with
  `packages/parse-tp`'s `RosterParserService`.
- **Era resolution**: `TpEraResolutionService` (see below).
- **Roster import**: `TpRosterImportService`, in `TpRosterModule`. It
  resolves the TP and Name external systems, the era and the era's rules
  set, upserts the team, then upserts its players. Given the roster's raw
  JSON (the live import and the bulk `tpRosters.import` path both pass it),
  it then syncs each player's own skills through
  `TpRosterPlayerSkillsService` and `TpRosterSkillIdsService`, naming each
  skill from the skill masters that JSON embeds — see
  [team-import.md](team-import.md), and
  [advancement-order.md](advancement-order.md) for how the skills and
  increases are numbered.
- **The live team entry point**: `TpFetchTeamImportService.importTeam(...)`,
  in `ImportTpServerModule`.
- **SPP adjustments**: `TpPlayerSppFactsService` builds each imported
  player's SPP facts, and `TpSppAdjustmentsService` settles them through
  game-data's `SppAdjustmentsService` at the end of a live match or
  competition import (never of a team import alone).
- **Match import**: `TpMatchModule`, with `TpMatchImportService` and its
  match-context, star-player-hire, upsert, events and outcome services, plus
  `TpFetchMatchImportService`, `TpFetchMatchTeamsImportService` and their
  match/bracket fetch services — see [match-import.md](match-import.md).
- **Competition import**: `TpCompetitionModule`, with
  `TpCompetitionImportService` and its upsert, participant and trophy-award
  services (the upsert is shared with the live match import), plus
  `TpFetchCompetitionImportService` and its inscriptions/awards fetch
  services — see [competition-import.md](competition-import.md).
- **Official team list import**: `TpOfficialTeamsModule`, with
  `TpOfficialTeamsImportService` and its context, race, position,
  characteristics, keyword, starting-skill and skill-category
  (`TpOfficialSkillCategoriesSyncService`) services, the
  `TpOfficialBatchSyncService` those sync services share for batched writes,
  plus `TpFetchOfficialTeamsImportService` and `TpOfficialTeamsFetchService` —
  see [official-teams-import.md](official-teams-import.md).

## Era resolution

TP's roster names no era. An era passed explicitly is used once it is found
in the database. An unknown one is not imported. Otherwise the team's race
is looked up by its TP race code, and the race's ongoing eras (eras it is
linked to that have started and have no end date or a last day not yet
past in UTC) decide it:

- exactly one: that era is used;
- none: the team is not imported;
- several: the team is not imported, and the caller must name the era. A
  race belongs to Dungeon Bowl or to normal play, never both, so several
  ongoing eras for one race is a genuine ambiguity — e.g. the race is
  available across two overlapping normal eras — not something to guess at.

The live import registers everything under TP's external system,
`TP_EXTERNAL_SYSTEM` from `packages/domain-enums` (`tourplay.net`, category
`imported_data_source`), the same row the bulk import uses; callers do not
pass it.

## Visiting each TP page once

A live competition or match import visits each TP roster page, and each match
page with a recorded result, at most once per run once it has been fetched and
parsed successfully. The import needs a roster's contents again for every match
its team played (the match's roster snapshot is merged in, the raw roster is
scanned for skills, and the import steps run per match), and a match import's
backfill reaches the triggering match and its rosters again. So each run
keeps a fetch cache: every roster page it fetched (the parsed roster and the
raw response) and every match page with a recorded result, by TP id. A page
already in the cache is not requested again; the import steps (era resolution,
the roster import per match) still run each time. A page answered from the cache
makes no request, so it takes no pacing slot.

The cache is created fresh when `TpFetchCompetitionImportService.importCompetition`
or `TpFetchMatchImportService.importMatch` is called, passed down next to the
session, and dropped when that call ends, so a later import always fetches
fresh data, even when the caller shares one TP session across imports. Only a
page that was fetched and parsed successfully is kept; a failed fetch, a page
that does not parse, and a TP block are not. Nor is a match with no recorded
result: TP may record one during the run, so the backfill fetches it again. A
plain live team import and the match-teams import keep no cache: they fetch
each page once per call anyway.

## Failures

Every import problem is one `ImportError` in the result — with one exception
for the live imports: when TP blocks requests (a 403, or a 429 that was
given up, see [scrape-tp](../scrape-tp/index.md#what-a-request-does)),
`TpBlockedError` is thrown out of the entry point at once. Every further
request would fail the same way, so no further team, match or rules set is
attempted and nothing about the block is reported per stage. The error is
re-exported from this package for callers to catch; its `retryAt` says when
TP is next contacted. `TpRateLimitedError`, the `TpBlockedError` that
`scrape-tp` throws once TP has answered one request 429 Too Many Requests
six times in a row (see
[scrape-tp](../scrape-tp/index.md#what-a-request-does)), is a block in every
respect here: it is thrown out at once the same way, gets
`backfillInterrupted` the same way, and is re-exported too. When the block
interrupts a competition's backfill in a live match or competition import
(see [match-import.md](match-import.md) and
[competition-import.md](competition-import.md)), its `backfillInterrupted`
is set to true before it is thrown: the competition now exists, so a caller
retrying the import passes `forceMatchBackfill` to complete the backfill
rather than skip it. A block met before the backfill leaves it unset. The
other failures:

| Failure                                                                                                               | Reported in                                          |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| TP request fails (network error or other non-2xx; a 403 block or a given-up 429 throws instead, see above); live only | `team`, naming the roster id                         |
| Roster does not parse                                                                                                 | `team`                                               |
| Race unresolvable, no ongoing era, or several ongoing eras; live only                                                 | `team`, naming the race and the eras found           |
| Explicitly passed era does not exist; live only                                                                       | `team`, naming the era                               |
| Era not in the database                                                                                               | `team`, naming the era and roster                    |
| Era declares no single rules set                                                                                      | `team`; the import continues without characteristics |
| External systems cannot be set up                                                                                     | `team`                                               |
| Race unresolvable, coach or team upsert failure                                                                       | `team`                                               |
| Position unresolvable, player upsert failure                                                                          | `players`                                            |
| Skill id neither named by the roster nor carried by a skill                                                           | `players`, once per id                               |
| Hatred/Animosity keyword code not curated                                                                             | `players`, once per skill and code                   |
| Skill upsert, skill lookup, keyword catalogue read or player-skill write                                              | `players`                                            |

When the team is not imported, its players are not attempted and `players`
reports nothing imported.

A skill gap never fails a player or the team: the skill is left out, the
player is still imported, and `players.imported` still counts it.

## Dependencies

It deliberately depends on neither [import](../import/index.md) nor
[api-client](../api-client/index.md): the import rules it must apply exactly
like the bulk importers come from [import-shared](../import-shared/index.md).
The characteristic direction and lasting-reduction rules come from
[game-rules](../game-rules/index.md).

## Wiring it into an app

The package reads no config of its own. `TpRosterModule`, `TpMatchModule`
and `TpCompetitionModule` all need `packages/db`'s `DB`, which the app's
`DbModule` provides.
`ImportTpServerModule` also needs `TP_CONNECTION_PROVIDER`, provided from a
`@Global()` module: `getBackendBaseUrl()` and `getFrontendBaseUrl()`, TP's base
URLs with trailing slashes included. `apps/discord-bot` provides it from its
`TpConnectionModule`, built from its `TP_FRONTEND_BASE_URL` and
`TP_BACKEND_BASE_URL` settings. The bot's mandatory `TP_SCRAPING_ENABLED`
setting decides whether its `/importtp` command and TP notification feed call
these entry points at all; the package itself knows nothing about it.

## Development

```bash
pnpm --filter @blood-bowl-tracker/import-tp-server run test        # unit tests with coverage
pnpm --filter @blood-bowl-tracker/import-tp-server run test:watch  # unit tests in watch mode
pnpm --filter @blood-bowl-tracker/import-tp-server run verify      # build + lint + typecheck + format + test
```
