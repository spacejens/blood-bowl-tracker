# Import modules

What each module of [import-bbl](index.md) reads and imports, and when it runs.

## SourceModule

Reusable, data-type-agnostic core. `BblSourceReader`
classifies files by page type (`p=` param) and streams pages one at a time
(`pages(type)`), keeping memory bounded; listing the data folder and
decoding Windows-1252 are delegated to
[`packages/read-bbl-mirror`](../read-bbl-mirror/index.md), shared with the
review tools. This is the pattern future data types reuse.
`NormalizeExtractedTextService` cleans the text the page parsers extract: it
collapses whitespace (non-breaking spaces included) and folds curly single
and double quotes to `'` and `"`, so a BBL name equals the same
straight-quoted name from TP and the curated data, as Name external IDs
require. Dashes and ellipses are kept.

## CoachesModule

First data-type extractor. `CoachPageParser` reads a
coach from a team page; `BblCoachesImportService` streams team pages,
deduplicates coaches by exact name, and upserts each through the API.

## RacesModule

Data-type extractor for races. `RacePageParser` reads a
race's numeric BBL id and name from the race link on a team page, and
`RaceListPageParser` reads every race's id and name off the `p=tl` master
race-list page. `BblRacesImportService` streams team pages (independently of
the coaches walk), deduplicates races by id and upserts each, then runs a
second, gap-filling pass over the `tl` page: any race whose id was not already
seen on the team-page pass is upserted the same way. The team-page pass is
authoritative — on a shared id it wins — so races with no team page still
import while `tm`-derived races are unaffected.

## PositionsModule

Data-type extractor for positions. `PositionPageParser`
reads a position's name, its "Can play for" races, whether it is a star
player (the `None (star player)` marker), and its MA/ST/AG/PA/AV
characteristics line from a `p=pt` page; `BblPositionsImportService` streams
position pages and imports one row per (position, race) pair. Positions that
list no race are reverse-engineered from player pages (`PlayerPageParser`,
see PlayersModule): each of the position's players belongs to a team whose
race is known, so the position's race(s) are recovered from
`teamRaceIdsByCode`. `BblPositionRaceErasImportService` then rules on
per-(position, race, era) availability, and
`BblPositionCharacteristicsImportService` writes the scraped characteristics
under the same rules sets. Both require positive evidence the position was
played — an override, star-player status, or a recorded player use. An era
in which the race fielded no teams at all is not evidence of availability
and yields no row; genuine availability the source data cannot show is
curated by hand in `tools/import-manual`. Runs after races and teams.

## PlayersModule

Data-type extractor for players. `PlayerPageParser` reads
a player's own `pid`, `<h1>` name, position (`p=pt&typID`) and team
(`p=tm&t`) links, and MA/ST/AG/PA/AV characteristics line off a `p=pl` page.
The positions import uses the position/team links to resolve the races of
positions that list none; `BblPlayersImportService` streams player pages and
imports one row per player, resolving its team era (via the team code and
the era chosen by `teamCodeOverrides`, `playerIdOverrides` or, failing those,
the configured player-id range that contains the pid) and position (via
the composite `<typID>-<raceBblId>` key). Runs after teams, team eras, and
positions (all referenced).

### Sustained injuries

The player page's "Sustained Injuries" field is parsed into the player's
current lasting injuries: a comma-separated list of stat-reduction tags, an
optional niggling-injury count, and a miss-next-game line. A tag suffixed
"(no effect)" is not counted — it means the rules absorbed the reduction, so
the stored characteristic never moved — and it is not read as a
miss-next-game either, since BBL prints that line itself whenever one applies.
The death marker is ignored here: death is not modelled as a lasting injury,
but as the player's status (below). A page with no such row is read as an
uninjured player, not a parse failure.

### Skills

The player page's Skills cell is read alongside the characteristics line. A
plain entry is a starting skill; a coloured (green) entry is one gained via
advancement, recorded under the `advancement` source since BBL records
nothing about how it was gained. The closing SPP adjustment sync then
records it as `chosen` or `random` when the page's reported spend allows
only one (see [players](../game-concepts/players/index.md#unspent-spp)); a
later import keeps that settled source rather than resetting it to
`advancement`. A coloured entry holding only the red `?` marker is a
pending, unresolved advancement roll, and is skipped silently.
The same cell also carries five characteristic-increase pseudo-entries
(`+MA`/`+ST`/`+AG`/`+PA`/`+AV`), rendered in the same gained colour as a
real skill. Skills and increases form one ordered list in page order, and an
increase takes an `advancementOrder` slot like a skill, so a skill after an
increase is numbered one higher. That order is the order the player took
them, so every numbered skill and increase is sent with its order confirmed
(starting skills and a pending `?` take no number). A trophy-granted skill
is numbered like the rest, but the server marks it a free extra, stores it
unconfirmed and closes its slot in the paid numbering (see
[Order of advancements](../database/star-player-points.md#order-of-advancements)). Each increase is sent as
a characteristic entry, and every player's increases are sent in full on
every run, so the server can reconcile them against what it stores.

### Status

The player's status comes from the icons inside the `<b>` of the page's
player header (the name block under the portrait): the cross icon is
`dead`, the retired icon is `retired`, the `retire.png` icon is
`temporarily_retired`, and no icon is `active`. Precedence is dead, then
retired, then temporarily retired. Icons elsewhere on the page belong to
links to other players and are ignored. A page without the header block
fails parsing like one without a name or team link, which also drops it
from the positions step's pre-scan of player pages without a recorded error.
A player on a retired team with no icon of their own is still `active`: the
team's `retiredteam.gif` marker says nothing about the player.

### Lasting-injury history backfill

A final step after the match-events step backfills lasting-injury history for
the players this run inserted. See "Lasting-injury history backfill" in
[the TP importer's documentation](../import-tp/player-import.md#lasting-injury-history-backfill), which describes the
identical step.

## PlayerReferencesModule

Runs right after the players step. `BblReferencedPidsService` collects every
pid the match-events, bounties and trophy-awards steps will read, from the
same local pages those steps read. `BblPlayerReferencesService` then looks up
the pids the players step did not upsert this run, in batches through
`players.lookupBatch` (see [RPC conventions](../api/rpc-conventions.md)), and
adds each found player's id, team era and era to the pid maps those three
steps receive. A player whose team failed to import is therefore still
linked. Entries the run imported win, and a pid found nowhere stays unknown.
A failed lookup chunk is reported as an import error, and the pids in it
then also surface as the "not imported" skip messages in the bounties and
trophy-awards steps. Match-event and trophy page-parse errors are reported
under this step, because it is the first caller of their memoized readers.

## TeamsModule

Data-type extractor for teams. `TeamPageParser` reads a
team's page id and `<h1>` name from a team page; `BblTeamsImportService`
streams team pages (independently of the coaches/races walks), deduplicates
teams by page id, resolves each team's race and coach foreign keys through
the API's `resolve` procedures (see
[RPC conventions](../api/rpc-conventions.md#reference-resolution)), and
upserts each through the API. Runs after races and coaches, since it depends
on both.

## MatchesModule

Data-type extractor for matches. `MatchListPageParser` reads each match's date
and numeric BBL id (`m=<id>`, from the row's `onclick` link
`default.asp?p=m&m=<id>`) off a competition's match-list page
(`p=ma&so=s&s=<id>`). `MatchTeamsPageParser` reads a match's home and away team
page ids (`t=<id>`) off its detail page (`p=m&m=<id>`);
`BblMatchDetailReaderService` performs the single, memoized walk over
`pages('m')` and returns each match's two team ids keyed by match BBL id, which
the team-participation import consumes. `BblMatchListReaderService` performs the
single, memoized walk over `pages('ma')` and returns the parsed `BblMatch[]` per
competition; the competitions and team-participation imports both consume it
instead of each walking the `ma` pages themselves.

`BblMatchesImportService` upserts each completed match, keyed by its numeric BBL
id under the competition's BBL external system (matches have no `Name` external
id), with `competitionId` resolved to the imported competition's DB id. Runs
after competitions, its only dependency; per-team results/scores and per-player
events (`match_teams`/`match_events`) are populated by later steps, described
below.

`CompetitionTrophyPageParser` reads a competition's 1st/2nd/3rd-place team codes
off the "Team trophy" table on its `sr` results page, if present;
`BblCompetitionTrophyReaderService` performs the single, memoized walk over
`pages('sr')` and returns the parsed placements per competition.

Finally, `BblMatchOutcomesImportService` runs last of every match-related step
(after match events, since it counts scores from the `touchdown` events they
import): per competition, it sends `matches.resolveOutcomes` a configured
`matches.resultOverrides` entry as an override (translating its BBL team code to
a `team_era_id` via the team-participation import's
`teamEraIdsByCompetitionBblId` map) and, for the competition's final and bronze
matches, its trophy-table 1st/3rd-place team as a tie-break — the only matches a
placement identifies the winner of. Every match the server cannot settle is
reported as an import error naming its BBL id and pointing at
`matches.resultOverrides`.

## CompetitionsModule

Data-type extractor for competitions.
`CompetitionListPageParser` reads every competition's numeric BBL id and name
off the master dropdown embedded on any `se`/`sr` page (one page suffices).
`BblCompetitionsImportService` reads that list, then reads each competition's
matches (via `BblMatchListReaderService`) to derive its `type` (season vs
cup, from the date span) and `eraId` (the era containing its earliest match
date), and upserts each through the API. Runs after eras, whose
`eraIdsByName` map it uses to resolve `eraId`.

## TeamParticipationModule

Derives the team↔era, competition↔team, and
race↔era links from real match participation (it reads each competition's
standings page, one per competition, through `BblCompetitionStandingsReaderService` as well as the
shared match readers; the standings page adds registered teams that played no
matches). `BblTeamParticipationImportService` reads each
competition's matches via the shared `BblMatchListReaderService` for grouping,
resolves each match's two team ids from `BblMatchDetailReaderService`, and
resolves those ids to imported teams via the teams import's `teamsByCode` map,
syncs that team's era (`team_eras`), collects the resulting team-era ids onto
the competition (`competition_teams`), and records each team's race against the
era (`race_eras`). Runs after teams, races, and competitions (whose payload
maps it re-upserts to attach the links). Team ids that don't match an imported
team, matches with no detail page, and standings rows with no team code are
recorded as errors and skipped.

## MatchEventsModule

`BblMatchEventsReaderService` reads each match's raw
event occurrences; `MatchEventCorrelationService` correlates casualty
actions with Sustained-Injury consequences and emits correlated events;
`BblMatchEventsImportService` resolves each event's team codes to team-era
ids and each player pid to its DB id, synthesizes a stable external id per
event side, and upserts into `match_events` (requesting server-side SPP
valuation on every event via `computeSppValue: true`, since BBL reports no
SPP of its own). A merged match's events come from both source rows' pages.
A pid with no player id (neither imported this run nor found in the database
by PlayerReferencesModule) is recorded as a warning, not a data error:
the event is still emitted with the player field omitted (not set to null,
so an existing stored player link is kept), since its external id does not
depend on the player, so it does not fail the run. When the unresolved player
is the acting one, the stored SPP value is kept too, unless the event's action
rules an award out (see
[what a payload does to the stored SPP value](../database/star-player-points.md)).
Runs after matches, teams, and players (all referenced).

## SPP adjustments

Part of `PlayersModule`. `BblSppAdjustmentsImportService` reconciles
`players.spp_adjustment` and `players.spp_total` for every imported player:
since BBL's displayed career SPP total was recalculated at BB2020 rates when
the site re-platformed, the server compares it against a forced-rate replay
of the player's events to recover the unexplained remainder as
`spp_adjustment`, then rebuilds `spp_total` as the era-correct event sum plus
that adjustment. Runs after match events, since it depends on
`match_events.spp_value` already being populated. A player whose skills were
not all written (a skill whose upsert failed, or every player when a skill
sync failed) is sent without BBL's unspent figure, so the server does not
settle a skill's source from an incomplete history. As for a page with no
figure, the server then stores none, replacing any figure stored earlier
until the next run that writes every skill.

## TrophyAwardsModule

`BblTrophyAwardsImportService` records every team
and player award from the competition results pages' trophy tables (read via
the already-described `CompetitionTrophyPageParser` /
`BblCompetitionTrophyReaderService`), resolving each award to a
previously-curated trophy (seeded by `tools/import-manual`, which always runs
first) and to the winning team era or player. Runs after team participation
and players (it needs their resolved team-era/player ids). `main.ts` runs it
after match outcomes, but it uses nothing from that step.

## BountiesModule

`BountyPageParser` reads the active and paid bounty pages (`p=bo` and
`p=bo&l=p`). `BblBountiesImportService` upserts one bounty per recorded
donation (or per card that records none, with no paying team), linked to the
bountied player, the paying team era when known, the claiming team era and
the claiming match, in batches through [import](../import/index.md)'s
`BountiesImportService`. Runs right after match events: a claimed bounty
names its killer only when the deaths those events recorded prove who it was.
See [bounties.md](bounties.md) for the page format, the external id, the
outcome rules and what is skipped.
