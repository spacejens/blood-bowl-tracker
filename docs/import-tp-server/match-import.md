# Match import

`TpMatchImportService` (in `TpMatchModule`) imports one TP match. Its two
callers are `TpFetchMatchImportService.importMatch(...)`, below, and the
`tpMatches.import` procedure.

## Importing a match live

```ts
const result = await tpFetchMatchImportService.importMatch({
  matchId: '662796',
  tournamentSlug: 'tloegbbl-sasong-30',
});
```

- `matchId`: TP's match id, as the match page URL shows it: a number in
  older data, a UUID in newer.
- `tournamentSlug`: the match's tournament, as named in TP's frontend URLs.
- `era`: optional. The era to import the home team under, by name. The away
  team and the competition follow whichever era the home team was imported
  under.
- `session`: optional. A `packages/scrape-tp` session to fetch through, so
  every request of the import is paced as one visit. A fresh session is
  started when omitted.
- `forceMatchBackfill`: optional, default false. Run the backfill below even
  when the competition already exists, for one whose earlier backfill a TP
  block interrupted (that block's `TpBlockedError` has `backfillInterrupted`
  set: a block met while the backfill ran, not before it). Every backfill
  write is an upsert, so redoing it is safe.
- `acceptUnplayed`: optional, default false. Accept a match with no recorded
  result and store it as a planned match. The bot sets it for a "Match
  scheduled" notification and for `/importtp` with a match page, but not for
  an end-of-match notification, whose match must be completed.
- `onProgress`: optional. Told how far the backfill, when it runs (a new competition, or `forceMatchBackfill`; below), has got, as `{ stage, done, total }`: stage `teams` for its registered teams, then stage `matches` for its completed matches, each reported once with `done: 0` and again after each item. An import that runs no backfill reports nothing.

The import runs these stages in order, each reported in the result even when
an earlier one fails:

1. **Fetch the match** from TP's live API and parse it.
2. **Refuse it if it has no recorded result**, unless `acceptUnplayed` is
   set. By default only a completed match (one with `scoreResume.winner`) is
   imported.
3. **Import the home team live, then the away team**, each through the
   ordinary live team import (see
   [team-import.md](team-import.md#importing-a-team-live)),
   passing that side's match roster snapshot so a player who has since left
   the roster still exists to be referenced by the match's events.
4. **Fetch the tournament and every phase/round fixture list** — the way
   TP's own scores page does — giving every match in the competition's
   bracket, needed for category classification and for the competition's
   date span.
5. **Upsert the competition**: its TP id, era (the one the home team was
   imported under), type and start date derived from the fixture lists' dates (a
   competition this import creates gets no end date; see below) by
   the ≤ 3-day cup rule in `packages/import-shared`'s `CompetitionTypeService`,
   which `tools/import-bbl` applies too. A new
   competition's group, name and preferred type come from matching its raw
   name against the curated groups' name patterns; one matching no group, or
   several, is not created. An already-imported competition keeps its stored
   name, which TP's raw name never overwrites, and its other fields, with two
   exceptions: a start date still null is set from the fixture lists' dates, and
   the number of playoff places is stored whenever TP gives one. This is the
   competition import's own upsert stage (see
   [competition-import.md](competition-import.md)); a match import does not
   link the competition's other teams or record its awards.
6. **The shared core**, below, importing the match itself and the star
   players either team hired. An accepted unplayed match is stored as a
   planned match here (see [Planned matches](#planned-matches)).
7. **Settle the players' SPP**, once step 6 wrote the match row: both teams'
   players get their `spp_total` and `spp_adjustment` from game-data's
   `SppAdjustmentsService.syncReportedAdjustments`, the step the bulk TP import
   runs after its match events (see [SPP
   reconciliation](../import-tp/competitions-and-matches.md#spp-reconciliation)).
   It measures TP's reported career total against the imported match events,
   after an estimate of the SPP from competitions not imported yet (from TP's
   career action counts, which only a roster player has). Reported in
   `sppAdjustments`; a failure there never fails the import.

   The sync also rechecks the players' confirmed advancement orders against the
   SPP it stored, and each contradiction is an error in `sppAdjustments` (see
   [Player advancement orders](../import-manual/player-advancement-orders.md)).

   A player whose match events were not imported is not settled: the match row
   was not written, participation was not linked (the events are only imported
   after linking), or the `events` stage reported errors. The imported-event sum
   is then incomplete, and a player without career counts has no estimate to
   cover the gap. Such a player stays as is until a later successful import
   settles them; errors in other stages, such as the outcome, do not hold
   settling back.

   When the bracket fetch or the competition upsert fails, the match is not
   imported and nothing is settled; what step 3 wrote for the two teams stays.
   An unplayed match has no events, so this step is skipped for it unless the
   backfill below runs. In that case it also moves to the very end of the
   import.

Only the requested match is imported; its bracket siblings are used only for
classification and the competition's dates — unless step 5 created the
competition, below.

### Backfilling a brand-new competition

When step 5 creates the competition (it was never imported before), the
import then completes it rather than leaving it holding one match, running
up to five more steps after the shared core:

1. **Backfill its registered teams**: fetch the inscriptions, import each
   registered team live under the competition's era, link them to the
   competition, then fetch and record its trophy awards — the same stages a
   live competition import runs (see
   [competition-import.md](competition-import.md)).
2. **Store its planned matches** (see [Planned matches](#planned-matches)),
   from the fixture lists already fetched.
3. **Backfill its completed matches**: every bracket match with a recorded
   result, one at a time through the same session, the requested match
   included again (harmless: every write is an upsert).
   The requested match and every roster already fetched in this run are
   not fetched from TP again (see
   [index.md](index.md#visiting-each-tp-page-once)).
4. **Finish it**: only when step 1's awards fetch returned at least one won
   award, which means the competition is finished (a failed awards fetch
   leaves that unknown, so nothing here runs). Re-upsert the competition as
   finished over the whole bracket's played dates, which settles its end
   date, then award the trophies TP does not record itself, the live competition
   import's step 9 (see
   [competition-import.md](competition-import.md)). The awards run after
   step 3 and are skipped, with one error in `extraTrophyAwards`, when step 3
   reported errors other than star player hire errors, since a missing match would skew them for good; the end
   date is settled either way.
5. **Settle the players' SPP** (the match import's step 7 above), now for
   both match teams and every player the backfill imported, after steps 1–4:
   the registered teams, and the teams and players of every backfilled match,
   including players seen only in match snapshots and teams not in the
   inscriptions. The backfill re-imports those rosters, which writes TP's raw
   total back, so the settling has to come after it. A player imported
   several times is settled once. A player of any backfilled match whose
   events were not imported (a team import failed, the match row was not
   written, participation was not linked, or the events stage reported
   errors) is left out of this, from every source, and stays unsettled until
   a later successful import. A backfilled match that throws names no
   players to leave out, so
   players it would have covered are not held back; a player with career
   counts is still safe, since the unimported events are estimated away. A TP
   block (`TpBlockedError`) during the backfill skips settling until the
   retry with `forceMatchBackfill`.

The result then also carries `participantsBackfill` (`teams`,
`participation`, `trophyAwards`), `plannedMatches` (one `ImportResult`
counting the planned matches stored, with their errors), `matchesBackfill`
(one `ImportResult` for all backfilled matches) and `extraTrophyAwards`
(one `ImportResult`: the finishing re-upsert's errors and the extra awards
created; nothing imported when no award has been won yet or they could not be
fetched). A backfill failure is reported there and never fails the match
import itself. The bulk `tpMatches.import` procedure never upserts a
competition, so it never backfills.

## Importing a match's teams live

```ts
const result = await tpFetchMatchTeamsImportService.importMatchTeams({
  matchId: '670570',
  tournamentSlug: 'tloeg-blood-bowl-league-sasong-31',
});
```

`TpFetchMatchTeamsImportService.importMatchTeams(...)` takes the same options
as `importMatch` and imports only the match's two teams: it fetches the
match, then imports the home team and then the away team through the
ordinary live team import (see
[team-import.md](team-import.md#importing-a-team-live)),
each with that side's match roster snapshot, the away team under the era the
home team was imported under — the same era rule as a full match import. It
accepts a match in any state: a match that has not finished yet is not an
error, because its teams exist and can be brought up to date before it is
played. It writes no match, competition or star player hire. Nor does it settle
any SPP: the match may not be played yet, so the players' events are not in.

The result carries `match` (the match fetch: only ever failures, never
counted as imported), `homeTeam` and `awayTeam`. A failed fetch imports no
team; a home team that was not imported leaves the away team unattempted.
Nothing is thrown except a TP block (`TpBlockedError`, see
[Failures in the index](index.md#failures)): an unexpected error is reported
on `match`.

## Star player hires

A star player a team hires for one match is on no roster, so the match's
own `inducements_roll` events are the only place the hire shows up.
`TpStarPlayerHiresService` imports each distinct hire (one per roster
and TP `lineUpMasterId`, however many times it is listed):

- **The star's position** is upserted as a star player, keyed by its bare
  name as a TP id and its Name id — the same keys the official team list
  import gives a star, so both land on one row.
- **Its stat line** is the position's catalog characteristics for the
  match's era, read from the database. The official team list must already
  have been imported for that era; a hire whose position has no catalog
  characteristics there is skipped with an error.
- **The hired player** is upserted into the hiring team's era, keyed by TP
  id `star-<rosterId>-<lineUpMasterId>`, built by `packages/parse-tp`'s
  `TpStarHireKeyService`, so re-importing a hire updates one row. For a
  team TP has since given a UUID, the hire is keyed by each old numeric id
  the team is known by: the one the match names (read from the match
  roster's image file name), then any its team row already stores under TP
  (read once per match while resolving its context). The hire then keeps
  the key it was first stored under and is also keyed by the UUID, so a
  later match that no longer names the old id finds the same row. A UUID
  team known by no old id is keyed by the UUID alone.

It is a step of the shared core below, so `tpMatches.import`, the live match
import and its matches backfill all import hires the same way. It runs once
the match's context resolves, before the match row is written; a match whose
context does not resolve imports no hire.

## The shared core

`TpMatchImportService.importMatch` resolves the match's competition and
teams, classifies it, and upserts it. A match with no recorded result takes
the planned path instead (see [Planned matches](#planned-matches)):

- **Context**: the competition by its TP id (must already be imported), and
  each team by its TP roster id, resolved to its team era in the
  competition's era. A team TP names by UUID that is not found under it is
  looked up again by its old numeric id (`homeTeamLegacyTpId` /
  `awayTeamLegacyTpId`), since a team stored before the switch is known by
  that id until its roster is imported again.
- **Star player hires**: see [Star player hires](#star-player-hires).
- **Classification**: by the match's ascending `(phaseOrder, round)` position
  among its competition's bracket and the competition's number of playoff
  places — see
  [import-tp's match category classification](../import-tp/file-format-match.md#match-category-classification-phaseorderroundwinner)
  for the full algorithm, including how a final is told from a bronze match
  by which teams won the preceding semifinals. A match whose playoff stage
  cannot be told is not written, and one error in `match` says why.
- **The match row**: upserted under the TP system, keyed by its TP match id
  (matches carry no Name external id — match names are not unique).

  A match TP names by UUID may already be stored under its old numeric id, which
  its file no longer gives. So before the upsert, `TpMatchIdentityService` first
  checks whether the UUID is stored already; if it is, the match is keyed by the
  UUID alone, so a retry repairs that row and never merges another into it.

  Only for a UUID not stored yet does it look up the stored matches of the same
  fixture: competition, name (which embeds the round), exactly these two team
  eras, in either order, and a played time within 24 hours of this match's. The
  day of slack absorbs TP's dates changing precision (a date alone against a
  full timestamp, or another time zone), while the same pairing replayed weeks
  later in another phase, under the same round name, stays a separate match. A
  side without a usable date cannot confirm the played time, so that stored
  match is not reused.

  A match among those found with at least one TP id, all of them numeric (or the
  match's own UUID, which a concurrent import may have stored since the
  existence check), is reused, and gains the UUID, only when it is the only one.
  That upsert checks, inside its transaction, that the reused match carries no
  TP id it was not sent, so two concurrent imports cannot give one stored match
  two UUIDs. With none, or more than one, the match is keyed by its UUID alone,
  so a fixture whose date really differs is stored again rather than merged.

  The lookup runs one way only: a UUID match finds a stored numeric match, but a
  numeric-id match never looks for a stored UUID one: it is keyed by its numeric
  id.

- **Participation**: both teams' eras are linked to the match (`match_teams`)
  and to the competition (`competition_teams`); both syncs only ever add, so
  re-importing a match is harmless. A match stored as unplayed has had its
  teams replaced before its row was upserted (see
  [Planned matches](#planned-matches)).
  A team link the competition's
  [enrollment rules](../game-concepts/competitions/index.md#enforcement)
  reject (for example a second team of a coach already enrolled) fails this
  step: the match row and `match_teams` are already written, but the events
  and outcome are not imported.
- **Events**: every modeled event from the match's `matchEvents[]` is
  imported, resolving each player by TP `lineUpId`. TP embeds the
  acting/victim player and team directly on every event except casualties
  and fouls, whose action and consequence are logged as separate events and
  are correlated first (casualty ↔ injury by shared `turnNumber`, within a
  time cutoff; sent-off is deliberately not paired with a preceding foul).
  Administrative events (weather, inducements, winnings, and the rest) are
  imported the same way the bulk import decodes them. A player that cannot
  be resolved is recorded as a warning (an `ImportError` of kind `warning`,
  which does not fail a bulk TP run): the event still upserts, with that
  field left unset.
- **Outcome**: TP's own recorded winner (`scoreResume.winner`, including a
  genuine draw) is sent as this match's tie-break; the server only consults
  it when the score is tied and the category forbids a draw, preferring
  bracket progression for a tied qualifier or semifinal. Only this match is
  reported — a bracket-traced outcome (e.g. a tied semifinal, resolved by
  checking which team played in, and thus won, its final) settles once the
  later-stage match is imported as played, not before. A tied semifinal imported
  before its final is recorded as a draw in the meantime, since that is what
  TP's own `scoreResume.winner` reports for it, and is corrected once the
  final is imported and the competition's outcomes are re-resolved.

A stage whose prerequisite failed is not attempted and reports nothing
imported.

### Incomplete fixture lists

A response of TP's fixture lists can lack its rounds or matches list. The
bracket is then built from what the others list, but playoff stages are told by
position, so a missing earlier part would shift them. The live imports
therefore report every season match outside the main phase as one whose
playoff stage cannot be told, played or planned, when an incomplete part of a
playoff phase (phase order above 1) comes before a listed match in
`(phaseOrder, round)` order:

- A round whose response has no matches list, or lists no fixtures, is
  incomplete at that round. A response without a matches list that names no
  round is incomplete from the start of its phase.
- A phase whose first response has no rounds list, or that lists no fixtures at
  all, is incomplete from its start.

A round or phase not drawn yet, with no listed match after it, changes nothing,
and main-phase matches are always imported.

## Planned matches

A match is played when TP records a winner for it, and unplayed otherwise.
`TpPlannedMatchUpsertService` stores an unplayed match for both kinds of
import: the live ones, from the fixture lists, and the bulk one, through
`tpMatches.import`.

- A match of any phase is stored. A playoff or qualifier match gets its
  category as a played one does (see [The shared core](#the-shared-core)). When
  its playoff stage cannot be told (the number of playoff places is unknown,
  the bracket does not fit it, an earlier part of the bracket may be missing,
  or it is a cup's later phase), the match is not stored, and one error names
  it and says why: in `match`, or in `plannedMatches` for a competition's
  planned matches.
- It is keyed by its TP match id, named like a played match
  (`<Round name> <round>`), and given TP's scheduled date, or none.
  Both teams are linked to it and to the competition.
- Each write leaves it linked to exactly TP's two current teams: when TP
  changed a team, the old team's link is updated to the new one. Teams are
  only replaced while the match is unplayed, and the old team stays
  registered in the competition. A match that already has more than two teams
  is reported as an error in `participation`, since a link cannot be deleted.
- A match a live competition import flagged as removed (see
  [competition-import.md](competition-import.md#removing-planned-matches)) is
  restored when it is written again, planned or played.
- It has no events, outcome or star player hires.
- Once TP shows it as played, importing it completes the same match and
  clears its scheduled date. Its teams are first replaced with TP's two
  current ones, in case TP changed a team since the match was last written.
  If that fails, the error is reported in `match` and the match stays
  unplayed, so a later import can still replace them: once it is played its
  teams are never replaced. A match with more than two teams is the
  exception: its surplus links can never be deleted, so the error is reported
  but the match is still completed, with its events and outcome. A match
  already stored as played stays played.

A live import of a single unplayed match does this only with
`acceptUnplayed`; otherwise it is refused (step 2 above). It imports both
teams and the competition first, with the full backfill when it creates the
competition. The scheduled date always comes from TP's match data, so it is
current even when the import runs late. When the match itself cannot be
stored, its teams and competition are still imported.

Only a live competition import removes planned matches. A bulk run over a
stale file of an unplayed match stores that match again, even when TP has
since dropped it; the downloads are normally of complete competitions, which
have no planned matches.

## Matches awaiting bot nominations

A live import marks each match it newly records as played: one not stored
before, or one stored as planned. The mark means the bot has yet to nominate
players for what they did in it (see
[Season MVP nominations](../discord-bot/nominations.md)). It covers the
requested match, a backfill's matches and the planned matches a competition
import completes. A match already stored as played is never marked, and
neither is any match of a bulk run through `tpMatches.import`.

The live match and competition imports return the marked matches in
`matchIdsToNominateFrom`, as database ids without repeats, and leave the field
out when there are none. A match is returned only when its events were
imported without errors or warnings; otherwise it stays marked. The ids are also
returned when an unexpected error stops a later step. A TP block
(`TpBlockedError`) returns no result at all, so the matches imported before it
stay marked too.

A marked match is already stored as played, so an ordinary competition import,
which only completes planned matches, does not retry it. Only a live import of
that match or a forced match backfill (`forceMatchBackfill`) of its competition
does, and returns it once its events are complete.

## The tpMatches.import procedure

`tools/import-tp`'s bulk run calls this once per match file, so a bulk import
and a live one import a match through the same core. Input:

```ts
{
  match: unknown,        // one TP match exactly as TP's API returns it; parsed server-side
  bracket: TpBracketMatch[], // every match in the match's competition, itself included
  competitionTpId: number,   // TP's tournament id; must already be imported
  playoffPlaces?: number,    // teams going on to the playoffs; a season's playoff match needs it
  stagesUncertain?: boolean,  // part of the bracket is missing or unreadable, so a season's playoff match is an error
}
```

Output: `{ match, participation, starPlayerHires, events, outcome }` — one
`ImportResult` per stage — plus `hiredStarPlayers`: each hired star player's
id and whether this import inserted it.

## Failures

None of the entry points throw for an import problem; every failure is one
`ImportError` in the result — except a TP block, which the live imports throw
as `TpBlockedError`, stopping at once, backfills included (see
[Failures in the index](index.md#failures)).

| Failure                                                                                                                                                                                                       | Reported in                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Match request or parse failure                                                                                                                                                                                | `match`                                     |
| Match not completed (no recorded result), without `acceptUnplayed`; live only                                                                                                                                 | `match`                                     |
| Team import failures (home or away); live only                                                                                                                                                                | `homeTeam`/`awayTeam`, as for a team import |
| `importMatchTeams` only: match request or parse failure, or an unexpected error                                                                                                                               | `match`                                     |
| Tournament or fixture-list request/parse failure; live only                                                                                                                                                   | `competition`                               |
| Unknown era, no dated fixtures, or competition upsert failure (including a new competition matching no curated group, or several); live only                                                                  | `competition`                               |
| Competition not imported, team era unresolvable, unclassifiable bracket, failure to replace a stored unplayed match's teams, or match upsert failure                                                          | `match`                                     |
| Hiring team era unresolved, star position or player upsert failure, characteristics lookup failure, missing catalog characteristics, or Name external-system upsert failure                                   | `starPlayerHires`                           |
| Team-link failure, including an enrollment-rule rejection                                                                                                                                                     | `participation`                             |
| Event upsert failure, or an unresolved player (a warning)                                                                                                                                                     | `events`                                    |
| Undecidable outcome                                                                                                                                                                                           | `outcome`                                   |
| A backfilled team's import, the link or the awards fail, after creating the competition; live only                                                                                                            | `participantsBackfill`                      |
| A planned match's team or playoff stage unresolved, or its write fails, after creating the competition; live only                                                                                             | `plannedMatches`                            |
| A backfilled match's fetch, team import or write fails, after creating the competition; live only                                                                                                             | `matchesBackfill`                           |
| Settling the end date or computing the extra trophy awards fails, after creating the competition, or they are skipped because `matchesBackfill` reported errors other than star player hire errors; live only | `extraTrophyAwards`                         |

A stage whose prerequisite failed reports nothing imported.
