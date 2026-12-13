# Per-match averages

Per-match averages per team and per coach, backing the `/insights` average
top lists (see the
[team facts](../discord-bot/slash-commands/insights-facts-team.md) and
[coach facts](../discord-bot/slash-commands/insights-facts-coach.md)).
Teams and coaches both have average touchdowns scored and conceded,
casualties caused and suffered, serious injuries caused and suffered,
lasting injuries caused and suffered, and deaths caused and suffered, per
match. Teams also have average match events per match, a measure of how
eventful their matches are.

Every such average is the same query, shaped by one input: the **per-side
value** summed for each match side counted. The query divides that sum by
the number of distinct matches in scope. For the exact queries, see
`packages/game-data-queries/src/teams/team-average-statistics.service.ts`
and `packages/game-data-queries/src/coaches/coach-average-statistics.service.ts`;
the parts they share live in
`packages/game-data-queries/src/shared/per-match-average-sql.service.ts`.

## Per-side values

- **Touchdowns scored** — the team's own final score for the match, the
  per-side touchdown count recorded once at import (see
  [matches](../game-concepts/matches/index.md)).
- **Touchdowns conceded** — the summed final score of every _other_ side of
  the same match. A normal match has one opponent; a four-team merged final
  has three, and all of their touchdowns count as conceded.
- **Casualties, injuries and deaths** — the number of this side's match events
  of the right types. Caused measures count events the team's players acted
  in, selected by the kind of action; suffered measures count events whose
  victim belongs to the team, selected by the consequence. Lasting injuries
  caused also narrows on the consequence recorded together with the action
  (see
  [lasting injuries caused](match-event-counts.md#lasting-injuries-caused)).
  The type sets are the ones the total-based team
  toplists use, so an average times the matches played matches the
  total-based figure up to rounding, over the same league, era and match
  category scope (the averages ignore competition scope):
  - casualties caused: any casualty severity; a foul that injures does not
    count, as Blood Bowl awards no casualty credit for a foul;
  - serious injuries caused: serious-injury actions;
  - casualties suffered: any casualty consequence, from a plain knock-out
    through lasting injuries to death;
  - serious injuries suffered: consequences that outlast the match;
  - lasting injuries caused: any casualty action whose own row carries a
    niggling injury or characteristic reduction; a foul does not count,
    nor does an injury with no causer;
  - lasting injuries suffered: niggling injuries and characteristic
    reductions;
  - deaths caused: death actions; like casualties caused, a foul that kills
    does not count;
  - deaths suffered: death consequences, however the player died, fouls
    included.
- **Match events** (teams only) — the total number of match events recorded
  for the side's match, whichever side each event belongs to and whatever its
  kind: actions, consequences, and events with neither, such as a weather
  roll. Every side of a match gets the same value, so the average measures
  how eventful the team's matches are, not how the team itself played. The
  events are counted once per match and joined on the side's match; a team
  has one side per match, so each match counts once, even a merged
  multi-team match.

A match where the team (or, for a coach, none of the coach's teams) recorded
no such event counts as zero, so it still counts towards the matches played.
Likewise a match with no recorded events at all counts as zero match events.

A new average adds only its per-side value (and, for event counts, which
events feed it); the division, floor, rounding, ordering and scope stay
shared.

## Coaches

A coach's average spans every team the coach has coached. The per-side
values of all of those teams' match sides are summed and divided by the
distinct matches any of them played. A match between two of the coach's
own teams therefore counts once as a match, while both of its sides'
values count: both sides' touchdowns are scored, each side concedes the
other's, and both sides' events count. The per-side values are the team
ones above, so a coach's average counts the same touchdowns and events as
the team averages.

## Minimum matches

A team or coach is ranked only once it has at least 5 matches in scope
(`MIN_MATCHES_FOR_PER_MATCH_AVERAGE`). An average over one or two matches is
noise: a single high-scoring match would otherwise top the list. This is the
same 5-match threshold the coach average-time-between-matches toplist uses.

## Rounding and ordering

The average is rounded to two decimals in the database, so teams or coaches
whose averages agree to two decimals tie, and the bot shows them with the same
rank. Each average is ranked both highest first and lowest first. Ties are
broken by team or coach name so the order is stable.

## Scope

League, era and match category narrow the matches counted, the same way they
do for matches played. Competition scope is not offered, matching matches
played, so the helper ignores any competition in the scope it is given.
