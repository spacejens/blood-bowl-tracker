# `/insights` team facts

The `team.toplist.*` facts of [`/insights`](insights.md), which describes
how a fact path is chosen and which scope options apply.

## Matches

- `team.toplist.matches.played` — teams ranked by number of matches played.
- `team.toplist.matches.won` — teams ranked by number of matches won. Counts
  matches whose recorded winner is that team.
- `team.toplist.matches.lost` — teams ranked by number of matches lost:
  matches with a recorded winner that was the opponent. Ranked
  most-losses-first, as its own leaderboard.
- `team.toplist.matches.drawn` — teams ranked by number of drawn matches
  (matches with no recorded winner).
- `team.toplist.matches.eventful.descending` — teams ranked by the average
  number of match events per match played, most eventful first. Every
  recorded event of the match counts, whichever side it belongs to and
  whatever its kind (actions, consequences, weather rolls and so on), so it
  measures how eventful the team's matches are rather than how the team
  played. Like every team per-match average it is shown to two decimals
  (`3.42 per match`), ranks only teams with at least 5 matches in scope and
  takes the league, era and match-category scopes but not competition. See
  [Per-match averages](../../insights/per-match-averages.md).
- `team.toplist.matches.eventful.ascending` — the same average, least
  eventful first. Same 5-match floor and scopes.

## Competitions, eras and trophies

- `team.toplist.competitions.played` — teams ranked by number of distinct
  competitions entered.
- `team.toplist.eras.active` — teams ranked by number of distinct eras they
  have existed across. It takes none of the scope options: scoping to a
  single era would always yield 0 or 1, so era scoping in particular makes no
  sense.
- `team.toplist.trophies.won` — teams ranked by number of trophies won. Counts
  every recorded trophy award tied to the team, including player awards (MVP,
  most casualties, ...) won by one of its players, so an unfiltered listing
  matches the trophy count on that team's own `/deepdive`. A trophy
  award is not a match event, so a match category cannot scope this count.

## Players

- `team.toplist.players.total` — teams ranked by how many players they have
  had. Every player of the team counts whatever their status, so dead,
  retired and departed players are included: it is a history count, not the
  current roster. Journeymen (temporary fill-ins) and star players (hired for
  a match rather than part of the team) are left out. It takes the league
  and era scopes, and without one sums the team's players across all its
  eras; it takes neither competition nor match category, since a player has
  no competition or match of its own.

## Touchdowns

- `team.toplist.touchdowns.scored` — teams ranked by number of touchdowns
  scored. Counts touchdown events credited to the team.
- `team.toplist.touchdowns.average.scored.descending` — teams ranked by
  average touchdowns scored per match, highest first. Every team per-match
  average fact (`team.toplist.*.average.*` and
  `team.toplist.matches.eventful.*`) is shown to two decimals
  (`3.42 per match`) and ranks only teams with at least 5 matches in scope,
  so one lucky match cannot top the list. They take the league, era and
  match-category scopes but not competition, like matches played. See
  [Per-match averages](../../insights/per-match-averages.md).
- `team.toplist.touchdowns.average.scored.ascending` — the same average,
  lowest first. Same 5-match floor and scopes.
- `team.toplist.touchdowns.average.conceded.descending` — teams ranked by
  average touchdowns scored against them per match, highest first. Every
  other side of a match counts, so in a four-team merged final all three
  opponents' touchdowns are conceded. Same 5-match floor and scopes.
- `team.toplist.touchdowns.average.conceded.ascending` — the same conceded
  average, lowest first. Same 5-match floor and scopes.

## Passing

- `team.toplist.completions` — teams ranked by number of passes completed.
  Counts completed-pass events credited to the team.
- `team.toplist.interceptions` — teams ranked by number of interceptions made.
  Counts interception events credited to the team.
- `team.toplist.deflections` — teams ranked by number of passes deflected.
  Counts pass-deflection events credited to the team.

## Casualties

- `team.toplist.casualties.caused` — teams ranked by casualties inflicted.
  Counts every casualty event credited to the acting team, from a plain
  knock-out through serious injuries and deaths.
- `team.toplist.casualties.suffered` — teams ranked by casualties suffered.
  Counts every match event whose consequence for the victim is a casualty of
  any severity — a plain knock-out, a serious injury, a missed next game, a
  niggling injury, a lasting characteristic reduction, or death — credited to
  the team the victim belongs to.
- `team.toplist.casualties.average.caused.descending` — teams ranked by
  average casualties inflicted per match, highest first. Counts the same
  casualties as `team.toplist.casualties.caused`. Same 5-match floor and
  scopes.
- `team.toplist.casualties.average.caused.ascending` — the same average,
  lowest first. Same 5-match floor and scopes.
- `team.toplist.casualties.average.suffered.descending` — teams ranked by
  average casualties suffered per match, highest first. Counts the same
  casualties as `team.toplist.casualties.suffered`. Same 5-match floor and
  scopes.
- `team.toplist.casualties.average.suffered.ascending` — the same average,
  lowest first. Same 5-match floor and scopes.

## Serious injuries

- `team.toplist.injuries.serious.caused` — teams ranked by serious injuries
  inflicted. Counts serious-injury events credited to the acting team.
- `team.toplist.injuries.serious.suffered` — teams ranked by serious injuries
  suffered. Counts the consequences that keep a player out of action or leave a
  mark on them — a serious injury, a missed next game, a niggling injury, or a
  lasting characteristic reduction — credited to the team the victim belongs to.
  Plain knock-outs and deaths are counted by the casualty and death facts
  instead, not here.
- `team.toplist.injuries.serious.average.caused.descending` — teams ranked
  by average serious injuries inflicted per match, highest first. Counts the
  same events as `team.toplist.injuries.serious.caused`. Same 5-match floor
  and scopes.
- `team.toplist.injuries.serious.average.caused.ascending` — the same
  average, lowest first. Same 5-match floor and scopes.
- `team.toplist.injuries.serious.average.suffered.descending` — teams ranked
  by average serious injuries suffered per match, highest first. Counts the
  same consequences as `team.toplist.injuries.serious.suffered`. Same 5-match
  floor and scopes.
- `team.toplist.injuries.serious.average.suffered.ascending` — the same
  average, lowest first. Same 5-match floor and scopes.

## Lasting injuries

- `team.toplist.injuries.lasting.caused` — teams ranked by lasting injuries
  inflicted. Counts casualty events credited to the acting team whose outcome,
  on the same event, is a niggling injury or a lasting characteristic
  reduction. A foul that leaves a lasting injury does not count, nor does one
  with no recorded causer, so across all teams this is usually lower than
  lasting injuries suffered (see
  [lasting injuries caused](../../insights/match-event-counts.md#lasting-injuries-caused)).
- `team.toplist.injuries.lasting.average.caused.descending` — teams ranked by
  average lasting injuries inflicted per match, highest first. Counts the same
  events as `team.toplist.injuries.lasting.caused`. Same 5-match floor and
  scopes.
- `team.toplist.injuries.lasting.average.caused.ascending` — the same average,
  lowest first. Same 5-match floor and scopes.
- `team.toplist.injuries.lasting.suffered` — teams ranked by lasting injuries
  suffered. Counts only the career-spanning consequences — a niggling injury or a
  lasting characteristic reduction — credited to the team the victim belongs to.
- `team.toplist.injuries.lasting.average.suffered.descending` — teams ranked
  by average lasting injuries suffered per match, highest first. Counts the
  same consequences as `team.toplist.injuries.lasting.suffered`. Same 5-match
  floor and scopes.
- `team.toplist.injuries.lasting.average.suffered.ascending` — the same
  average, lowest first. Same 5-match floor and scopes.

## Deaths

- `team.toplist.deaths.caused` — teams ranked by opponents killed. Counts fatal
  events credited to the acting team.
- `team.toplist.deaths.suffered` — teams ranked by players killed. Counts match
  events that killed a player, credited to the team the dead player belongs to.
- `team.toplist.deaths.average.caused.descending` — teams ranked by average
  opponents killed per match, highest first. Counts the same events as
  `team.toplist.deaths.caused`. Same 5-match floor and scopes.
- `team.toplist.deaths.average.caused.ascending` — the same average, lowest
  first. Same 5-match floor and scopes.
- `team.toplist.deaths.average.suffered.descending` — teams ranked by average
  deaths suffered per match, highest first. Counts the same events as
  `team.toplist.deaths.suffered`. Same 5-match floor and scopes.
- `team.toplist.deaths.average.suffered.ascending` — the same average, lowest
  first. Same 5-match floor and scopes.

## Fouls and sending off

- `team.toplist.fouls.committed` — teams ranked by fouls committed. Counts foul
  events credited to the acting team.
- `team.toplist.fouls.suffered` — teams ranked by fouls suffered. Counts foul
  events against the team the victim belongs to or, when no victim is
  recorded, against the other team of a two-team match. A foul with no
  recorded victim in a match with more teams is not counted (see
  [fouls suffered](../../insights/match-event-counts.md#fouls-suffered)).
- `team.toplist.sent_off` — teams ranked by players sent off. Counts match
  events that sent a player off, credited to the team that player belongs to.

## Expensive mistakes

- `team.toplist.expensiveMistakes.total` — teams ranked by the total money lost
  to expensive mistakes across their history (the amounts lost are summed, not
  the events counted). Amounts render with a thousands
  separator and a `gp` suffix (e.g. `150,000 gp`).
- `team.toplist.expensiveMistakes.biggest` — individual expensive-mistake events
  ranked by amount, each row showing the losing team and the ISO `YYYY-MM-DD`
  date of the match it occurred in and, for a knock-out stage, its category.
  A team can appear more than once.

## SPP

- `team.toplist.sppInMatch` — teams ranked by the most star player points
  their players gained together in one single match. Sums the SPP of every
  event the team's players acted in within that match, so each entry is one
  team in one match, and a team with several outstanding matches appears
  several times. Each entry names the team and the opposing team (every
  opposing team when the match had several, as in a merged final), each with
  its race and coach, followed by the match date, the match category when it
  is a knock-out stage (a normal match shows none, as in the
  expensive-mistakes rows), and the competition with its era; the era is left
  out when the request is scoped to one era. Star players' SPP is not
  counted, and a match in which the team's players gained no SPP is never
  listed.

## Bounties

- `team.toplist.bounties.posted` — teams ranked by the total gold they have
  put up as [bounties](../../game-concepts/bounties/index.md). Every bounty
  counts except a removed one; a bounty with no known paying team counts
  toward nobody.
- `team.toplist.bounties.placed` — teams ranked by the total bounty gold
  placed on their players. Every bounty counts except a removed one, whether
  or not its paying team is known.
- `team.toplist.bounties.claimed` — teams ranked by the total bounty gold they
  collected by killing a player with a bounty on them. Only claimed bounties
  count: a player who died with the killer unknown was collected by nobody.
- `team.toplist.bounties.escaped` — teams ranked by the total bounty gold
  their players escaped, by retiring or by outliving their era with the
  bounty unclaimed.

The `team.toplist.bounties.*` toplists rank by gold, never by number of
bounties, and show each total with a thousands separator and a `gp` suffix
(e.g. `150,000 gp`). League and era scope them (the era of the player the
bounty is on); a bounty is neither tied to a competition nor a match event,
so competition and match category cannot.

Each team listed by the `team.toplist.*` facts above also gets a
button, in the same order as the list, that opens that team's
[`/deepdive`](deepdive.md) detail view. For the biggest-events and single-match SPP
facts, buttons are deduplicated so a team that appears on multiple rows gets a
single button.

The `team.toplist.sppInMatch` fact also gets buttons for the opposing teams
and competitions it lists, after the team buttons: the opposing teams (one
button each), then the competition of each entry.
