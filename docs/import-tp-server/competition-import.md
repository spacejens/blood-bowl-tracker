# Competition import

`TpCompetitionImportService` (in `TpCompetitionModule`) imports one TP
competition: the competition itself, the teams registered to it, and its
trophy awards. Its two callers are
`TpFetchCompetitionImportService.importCompetition(...)`, below, and the
`tpCompetitions.import` procedure.

## Importing a competition live

```ts
const result = await tpFetchCompetitionImportService.importCompetition({
  tournamentSlug: 'tloegbbl-sasong-30',
});
```

### Options

- `tournamentSlug`: the tournament, as named in TP's frontend URLs.
- `era`: optional. The era to import the competition and its teams under, by name.
  - When given, every registered team and the competition itself are imported under it.
  - When omitted, each registered team resolves its own era exactly as a plain live team import does (see [index.md](index.md#era-resolution)), and the competition is imported under the one era every team that resolved an era agrees on.
  - If the teams resolved different eras, or none resolved one (including a competition with no registered teams), the competition stage fails with an error saying so, and the competition, its participation links and its trophy awards are not imported; the teams already imported stay imported.
  - Pass the era explicitly to force such an import through.
- `session`: optional. A `packages/scrape-tp` session to fetch through, so every request of the import is paced as one visit. A fresh session is started when omitted.
- `forceMatchBackfill`: optional, default false. Backfill every completed match of the competition even when it was already imported (see stage 8 below). Without it, such a competition only has the matches stored as planned completed.
  - `/importtp` sets it for a competition's scores page.
  - The TP feed's trophy announcement uses it too.
  - The feed's retry of an import whose match backfill a TP block interrupted uses it too: that block's `TpBlockedError` has `backfillInterrupted` set, which a block met before step 8 does not.
- `onlyIfNew`: optional, default false. Import only a competition not yet imported with its teams.
  - The competition's slug is looked up first among its TP external ids (`TpCompetitionSlugLookupService`); when it is found and the competition has teams, nothing is fetched from TP and the result has `skipped: 'already-imported'`. The lookup reads only the database.
  - A competition whose slug is stored but that has no teams yet is imported like a new one: its registered teams are fetched, its era resolved from them, and the stored competition is overlaid.
  - A competition imported before slugs were recorded has no slug to find and is imported again, which is harmless.
  - When TP lists no registered teams yet, so its era cannot be resolved, the result has `skipped: 'deferred'` instead of counting as a failure; a later call can import it. Teams that disagree on an era, or a failed inscriptions fetch, are still failures.
  - The TP feed's news notification uses it.
- `onProgress`: optional. Told how far the import has got, as `{ stage, done, total }`: stage `teams` while the registered teams are imported, then stage `matches` while the completed matches are backfilled (only when that backfill runs). Each stage reports once with `done: 0` when it starts and again after each team or match, failed ones included. `/importtp` uses it to show progress; the TP feed and `tools/import-tp` pass none.

### Stages

With `onlyIfNew`, a slug lookup runs before stage 1 and ends the import with
`skipped: 'already-imported'` when the competition is stored and has teams. A
competition that is new or has no teams yet, and whose stage 2 listed no
registered teams, ends after stage 3 with `skipped: 'deferred'`.

The import runs these stages in order. Each is reported in the result even
when an earlier one fails:

1. **Fetch the tournament and every phase/round fixture list**, the same way
   a live match import does. This gives the competition's name and TP id,
   its category ids, and every dated match's date (an unplayed match's
   scheduled date included).
2. **Fetch the inscriptions** of each category, the way TP's players page
   does, giving every registration's team's TP roster id, with its
   inscription id where it has one
   (`TpInscriptionsFetchService.fetchParticipants`). A team registered in two
   categories keeps both inscriptions for the award links in step 5, but is
   imported and linked once. A registration with an inscription id in one
   category and none in another is listed twice; this is harmless, since the
   roster backfill removes duplicate roster ids and the award linker ignores
   entries without an inscription id.
3. **Import each registered team live**, under the given era (or, with none
   given, each resolving its own), through the same session, with the
   ordinary live team import (see
   [team-import.md](team-import.md#importing-a-team-live)). A team that
   cannot be imported is reported and the rest of the import carries on.
4. **Settle the competition's era**: the given one, or — with none given —
   the one era the imported teams agree on. With no agreed era the import
   stops here and reports it in `competition`.
5. **Fetch the awards**, the way TP's awards page does. TP may list an
   unfinished competition's awards without a winner. Those are skipped, so
   until an award is won the competition counts as having none. That is not an
   error, and nothing is awarded.
   Each award names its team by the inscription it carries, through the
   inscriptions fetched in step 2 (`packages/parse-tp`'s
   `TpAwardTeamLinkService`): the team's current roster id, keeping the
   award's own (old numeric) roster id as its fallback.
6. **The shared core**, below.
7. **Store the planned matches**, whenever the competition was imported. Every
   match without a recorded result is stored as not yet played, by
   `TpPlannedMatchesImportService`, from the fixture lists of step 1, with no
   further request to TP. Each import replaces a stored match's scheduled date
   with TP's, clearing one TP has removed. A match whose playoff stage cannot be
   told is not stored, and is an error in `plannedMatches`. A match whose teams
   TP changed gets the new ones. The stored planned matches TP no longer lists
   are then removed (see [Removing planned matches](#removing-planned-matches)).
   See also [match-import.md](match-import.md#planned-matches).
8. **Backfill the completed matches**, only when the competition was
   imported: every completed match when the shared core newly created the
   competition or `forceMatchBackfill` is set; otherwise only the matches
   stored as planned that TP now shows as played, completing those same
   matches. With none of either it does not run. A match whose later stages
   (team link, events) failed is no longer planned, so of the competition
   imports only the scores page URL imports it again. A failed lookup of the planned matches is reported in
   `plannedMatches`, and no planned match is completed. A TP block while only
   completing planned matches does not set `backfillInterrupted`: a match not
   completed is still stored as planned, so any later import finds it. Each
   match is imported one at a time through the same session, exactly as a
   live match import imports its own match (fetch it, import both teams,
   write it), reusing the bracket already fetched in step 1. Re-importing an
   already-imported match is harmless.
   Rosters already fetched in step 3 are not fetched from TP again: the
   import keeps its fetched pages for the whole run (see
   [index.md](index.md#visiting-each-tp-page-once)).
9. **Award the extra trophies**: only once the competition is imported and
   finished, meaning step 5 returned at least one won award.
   - The trophies TP does not record itself (`max_count`, `max_spp_sum` and `career_threshold` rules) are computed by game-data's `MissingTrophyAwardsService`, the same service `tools/import-tp`'s bulk run calls at its end.
   - This runs after step 8 and is skipped, with one error in `extraTrophyAwards`, when step 8 reported errors other than star player hire errors (a failed hire leaves its match imported, so it does not skew the awards), or when its lookup of the planned matches failed: a trophy already awarded is never recomputed, so an award computed while a match is missing would stay wrong.
   - In a plain re-import of an existing competition, step 8 covers at most the planned matches since played, so the step relies on the matches imported earlier, and cannot tell whether any other is missing.
   - The step is idempotent, so re-importing is harmless.
10. **Settle the players' SPP**: once the competition is imported, every
    registered team's players, and every player the match backfill imported
    (including players seen only in backfilled match snapshots and teams not
    in the inscriptions), get their `spp_total` and `spp_adjustment`
    from game-data's `SppAdjustmentsService.syncReportedAdjustments`, as in
    a live match import (see
    [match-import.md](match-import.md#importing-a-match-live)). It runs last,
    after step 8: the match backfill re-imports every team's roster, which
    writes TP's raw total back. It runs even when no backfill ran, since step
    3 re-imported the rosters too. A failure is reported in `sppAdjustments`
    and never fails the import. As in a live match import, a confirmed advancement
    order that the stored SPP contradicts is reported there too. A player of a
    backfilled match whose events
    were not imported (a team import failed, the match row was not written,
    participation was not linked, or the events stage reported errors) is not
    settled, from any source, since the imported-event sum is incomplete; a
    later successful import settles them, and errors in other stages do not
    hold settling back. A backfilled match that throws names no players to
    leave out. When the era is unresolved or the competition upsert fails, the
    teams already re-imported are left unsettled.

### Removing planned matches

Step 7 flags a match of the competition as `removed` when it is unplayed, has
a TP id, and none of its TP ids is among the fixtures TP lists, played or not,
in any phase. A fixture missing a team (a bye) is not a match, so it does not
count as listed. A match changed since the import began fetching the fixture
lists is not removed, because the TP feed may have added it meanwhile. Storing
the listed matches has no such guard: a team change or date another import
stored during a long import is overwritten with the fetched one, until the next
import or the result corrects it. A
removed match is no longer upcoming anywhere. It is restored when TP lists it
again: planned, or with a result, in which case step 8 completes it.

Removal runs only when the fixture lists are complete: the tournament has at
least one phase, every phase's first response has a rounds list, and every
response has a matches list (an empty one counts). Otherwise the planned
matches TP does list are still stored, and the skipped removal is logged as a
warning, not an error, since a tournament may have a phase not drawn yet. When
the missing part comes before a listed playoff match, the playoff matches are
errors instead of being stored (see
[Incomplete fixture lists](match-import.md#incomplete-fixture-lists)).

Each removed match is logged with its TP match id and competition, which also
covers the imports the TP feed triggers. The bulk import never removes a match.

### Fetch failures

- A failed inscriptions fetch still imports the competition, with no teams linked and no awards — when `era` is given explicitly; without one, a failed inscriptions fetch leaves no teams to resolve an era from, so the competition stage fails instead (see the zero-teams row in the Failures table below).
- A failed awards fetch still imports the competition and links its teams.
- Either failure is reported in its own stage.
- Neither counts as an unfinished competition: with the awards unknown, no extra trophies are awarded and a stored end date is left exactly as stored, neither reset nor written.

### Result

The result carries:

- `competition`, `participation` and `trophyAwards` (one `ImportResult` each).
- `teams`: one live team import result per registered team, with its `rosterId`.
- `era`: the era the competition was imported under — the given one or the one the teams agreed on — or undefined when the import stopped before settling one.
- `plannedMatches`: one `ImportResult` counting the planned matches step 7 stored, with their errors and step 8's failed lookup, plus `removed`, the number of matches step 7 removed. Absent when the competition was not imported.
- When step 8 ran, `matchesBackfill`: one `ImportResult` counting the matches written and holding every backfilled match's errors.
- `extraTrophyAwards`: one `ImportResult` counting the awards step 9 created (nothing imported when it did not run, and one error when it was skipped because step 8 reported errors other than star player hire errors, or could not look up the planned matches).
- `sppAdjustments`: one `ImportResult` counting the players step 10 settled (nothing imported when the competition was not imported).

A team whose coach was never imported before is still imported: the live
team import creates the coach from the roster's own coach id and name, with
no NAF number (see [team-import.md](team-import.md#importing-a-team-live)).

## The shared core

`TpCompetitionImportService.importCompetition` runs three stages over
already-fetched, already-parsed input.

### Competition

- **Competition**: upserted by its TP id, with its tournament slug recorded as a second TP external id (so the TP feed can tell whether a competition was imported without asking TP). Running `tools/import-tp` again adds the slug to competitions imported before it was recorded.
  - **New competition**
    - A new competition gets its era by name, and its type and start date from its matches' dates.
    - With no dated match yet (a competition announced before play starts) it is created with no start or end date and the type its group shares; if the group shares no type it is skipped with an error saying the type cannot be determined without dated matches.
  - **End date**
    - Its end date is written only once the competition is finished, meaning the call's awards are non-empty: the latest played date, or a later stored end date.
    - Until then a new competition's end date is null, and an overlay resets a stored end date to null, even when the call has no new match dates, so a competition stored with an end date but no awards is corrected by its next full import.
    - A call whose awards are unknown (the live import's awards or inscriptions fetch failed) is neither: a new competition still gets a null end date, but a stored one keeps its end date exactly as stored.
    - A finished overlay with no dated matches has nothing to derive an end date from and leaves it as stored.
  - **Type**
    - The matches' dates are classified by the same ≤ 3-day cup rule as [match import](match-import.md).
  - **Playoff places**
    - The tournament's number of [playoff places](../import-tp/file-format-tournament.md#playoff-places) is stored whenever TP gives one, by every upsert: a new competition, an overlay and a live match import's own upsert alike.
    - When TP gives none, or no single number, the stored one is kept. [Nominations](../discord-bot/nominations.md#grace-period) read it to tell whether a season has a bronze match.
  - **Overlay**
    - An already-imported competition has its era, type and start date overwritten (and its end date, when finished) from this call's data.
    - With no new match dates only the end date reset applies.
    - A stored competition whose start date is still null gets its era, type and dates derived from the call's dated matches even without an overlay, so a live match import sets the start date from the first imported match.
    - The competition's stored name is kept (TP's raw name never overwrites it) and its external id kept in sync (a live match import's own upsert leaves the stored era, type and dates alone).
  - **Group**
    - A new competition's group is found by matching its raw TP name against every curated group's `namePattern` (see [docs/import-manual](../import-manual/data-file-format.md#competition-groups)); exactly one match gives it:
      - that group
      - a name continuing the group's numbering (`"<group> <n>"`, where `n` is the trailing number of TP's raw name when it has one no existing competition in the group already carries, so out-of-order imports keep their real number; otherwise the highest existing number + 1, or the bare group name for a group with no competition yet)
      - the type every existing competition in the group shares
    - No match, or several, skips the competition with an error saying which, and it needs curating by hand.
    - On both create and overlay, a type the group's competitions all share wins over the ≤ 3-day date rule, which applies only when they disagree or there are none.
  - **Created flag**
    - This stage also reports whether the competition was newly created; the live import reads that to decide on step 8, and the `tpCompetitions.import` procedure drops it.

### Participation and trophy awards

- **Participation**: each registered roster is resolved to its team, and
  then to that team's era in the competition's era. Every resolved team era
  is added to the competition (`competition_teams`). The sync only ever
  adds, so re-importing is harmless, and teams already linked by imported
  matches stay linked.
  All resolved team eras go in one competition upsert, so if the competition's
  [enrollment rules](../game-concepts/competitions/index.md#enforcement)
  reject a single registered team, the whole participants batch fails and
  the trophy awards are skipped.
- **Trophy awards**: each award is recorded as a team award for its winning
  team, which must be one of the linked participants. `TpAwardTeamEraService`
  picks it: the
  participant linked under the award's `rosterId`, else under its
  `fallbackRosterId`, else the team either id resolves to through its TP
  external ids (a team linked under its UUID that the award names only by
  its old numeric id). The trophy is resolved
  by its TP external id `${disambiguator}-${groupName}` and never created.
  The disambiguator is the award's `name` when present (Best Stunty, Wooden
  Spoon) and its numeric `awardType` otherwise. `groupName` is the
  competition's curated group. See
  [import-tp's awards format](../import-tp/file-format-awards.md) for the
  catalog.

A stage whose prerequisite failed is not attempted and reports nothing
imported. Nothing is linked without a competition, and no award is recorded
when the team link failed.

## The tpCompetitions.import procedure

`tools/import-tp`'s bulk run calls this once per competition directory, so
a bulk import and a live one import a competition through the same core.
Input:

```ts
{
  tournament: TpCompetitionTournament, // { id, name, slug, playoffPlaces? }; slug is the name in TP's frontend URLs
  playedDates: Date[],            // ISO strings on the wire
  era: string,
  participantRosterIds: string[], // every registered team's TP roster id
  awards: TpCompetitionAward[],   // { id, awardType, name?, rosterId, fallbackRosterId? }; empty when none yet
}
```

Output: `{ competition, participation, trophyAwards }`, one `ImportResult`
per stage.

## Failures

Neither entry point throws for an import problem. Every failure is one
`ImportError` in the result, except a TP block, which the live import throws
as `TpBlockedError` and which stops it at once, mid-backfill included (see
[Failures in the index](index.md#failures)).

| Failure                                                                                                                                                                               | Reported in                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Tournament or fixture-list request/parse failure; live only                                                                                                                           | `competition`; nothing else is attempted              |
| Unknown era, a new competition with no dated matches whose group shares no type, a new competition matching no curated group's name pattern or several, or competition upsert failure | `competition`                                         |
| Inscriptions request/parse failure; live only                                                                                                                                         | `participation`; no team is imported or linked        |
| Team import failure; live only                                                                                                                                                        | that team's entry in `teams`, as for a team import    |
| No era given, and the teams' eras disagree or none resolved one; live only                                                                                                            | `competition`; no participation or awards imported    |
| Registered team not imported, or with no team era in the competition's era                                                                                                            | `participation`; the other teams are still linked     |
| Team-link failure, including an enrollment-rule rejection                                                                                                                             | `participation`; no award is recorded                 |
| Awards request/parse failure; live only                                                                                                                                               | `trophyAwards`; the competition imports with none     |
| Competition group not in the curated catalog                                                                                                                                          | `trophyAwards`                                        |
| Award for a team that is not a linked participant                                                                                                                                     | `trophyAwards`                                        |
| Looking up an award's team fails                                                                                                                                                      | `trophyAwards`; the other awards are still recorded   |
| Unresolvable trophy key                                                                                                                                                               | `trophyAwards`, once per key; further rows summarized |
| Trophy award upsert failure                                                                                                                                                           | `trophyAwards`                                        |
| A planned match's team or playoff stage unresolved, or its write fails; live only                                                                                                     | `plannedMatches`; the other matches are still stored  |
| Removing the planned matches TP no longer lists fails; live only                                                                                                                      | `plannedMatches`; the rest of the import carries on   |
| A backfilled match's fetch, team import or write fails; live only                                                                                                                     | `matchesBackfill`; the other matches still import     |
| Computing the extra trophy awards fails; live only                                                                                                                                    | `extraTrophyAwards`; TP's own awards stay recorded    |
| Looking up the matches stored as planned fails; live only                                                                                                                             | `plannedMatches`; none is completed, extras skipped   |
| The match backfill reported errors other than star player hire errors, so the extra trophy awards are skipped; live only                                                              | `extraTrophyAwards`; nothing awarded                  |

A `skipped` result (`already-imported` or `deferred`, see `onlyIfNew`) is not a
failure: it carries no `ImportError`.
