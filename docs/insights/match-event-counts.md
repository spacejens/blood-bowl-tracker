# Match event counts

Counts of [match events](../glossary.md#match-event) grouped by player, by team, or by coach,
backing the `/insights` top lists.

Every such count except [fouls suffered](#fouls-suffered) is the same query
shaped by three inputs: the **role** the counted entity played in the event (the
acting side or the consequence side), the **set of event types** that count, and
the **grouping entity** (player, team, or coach). The role decides who is
credited: an acting-role count credits the side whose player performed the
action, a consequence-role count the side whose player suffered the consequence.
An acting-role count may also narrow on the consequence recorded together with
the action (see [lasting injuries caused](#lasting-injuries-caused)).

For the exact query shape behind the role-based counts — how each role is
resolved, and how the grouping and filters are applied — see
`packages/game-data-queries/src/shared/match-event-counts.service.ts`.

## The player/team grid is deliberately incomplete

Not every count exists for both grouping entities, and that is by design — not an oversight:

- Deaths **suffered** are counted by team but not by player. A player who dies is dead; a per-player
  top list of deaths suffered would be a list of ones.
- MVP awards are counted by player but not by team. The award is a per-player honour; totalling it
  per team measures matches played, not merit.
- A handful of counts are additionally counted by **coach**, reached from the
  per-team count by way of the team's coach and summed over every team the coach
  has coached: fouls committed, touchdowns scored, completions, interceptions,
  deflections, casualties, serious injuries, lasting injuries and deaths caused,
  casualties, serious injuries, lasting injuries and deaths suffered, fouls
  suffered, and times sent off. They exist because someone wanted to read those
  lists, not because every player/team count needs a coach twin. The
  match-event-backed coach grouping takes league, era and match-category scopes
  only; the trophies-by-coach toplist is the one coach toplist that takes a
  competition scope.

The shared count helper makes filling in the grid mechanically trivial. Do not. A count exists
because someone wants to read it, not because the grid has a hole.

## Lasting injuries caused

Most caused counts filter on the action alone. Lasting injuries caused
cannot: a serious-injury action may end in a missed next game or in a lasting
injury, so the action does not say which. This count therefore takes an
acting-side selector that also names consequence types: it counts a row when
its action is any casualty severity **and** the consequence on that same row
is a niggling injury or a characteristic reduction, and credits it to the
acting side.

- A foul that leaves a lasting injury does not count, as for casualties,
  serious injuries and deaths caused: Blood Bowl awards no casualty credit
  for a foul. Lasting injuries suffered still counts it for the victim.
- A consequence-only row (a self-inflicted injury, or a [BBL](../glossary.md#bbl) group whose
  action and consequences could not be paired) has no causer and counts for
  no team.
- The causer is read from the row; the importers already pair an action with
  its consequence where the source allows it.

This gives three accepted differences from the other caused counts:

1. When BBL cannot pair a group, it stores the action and its consequences as
   separate rows. Serious injuries caused still counts the action; lasting
   injuries caused cannot classify it, so it skips it.
2. A casualty an apothecary prevented is recorded with a consequence marking
   it as avoided (see [BBL file format](../import-bbl/file-format-match.md#prevented-casualties)).
   A count that filters on the action alone sees the merged event by its
   action severity; lasting injuries caused never counts it, since an
   avoided casualty is not a lasting consequence.
3. Summed over all teams, lasting injuries caused is usually lower than
   lasting injuries suffered, mainly because of the foul-caused and
   unattributable rows (and any lasting consequence recorded against a
   non-casualty action). This is not an invariant.

## Fouls suffered

A foul that hurts nobody is usually recorded with the fouling team only, so
filtering on a recorded victim would miss most fouls. This count works out the
suffering side instead. The first rule that applies decides:

1. The event records the suffering team: that team.
2. It records only the suffering player: that player's team in the match.
3. It records neither, and the match has exactly two teams: the team that did
   not commit the foul.
4. Otherwise the foul is not counted: with more than two teams (a merged
   final) the victim could be any of the others, and with no fouling team
   recorded there is no "other team". A foul whose recorded victim player
   belongs to neither team in the match is not counted either.

Each foul counts at most once. Summed over all teams, fouls suffered can
differ from fouls committed, mainly because of the fouls left out by the last
rule.

It is counted by team and by coach, not by player, since most fouls do not
record which player was fouled. The query lives in
`packages/game-data-queries/src/shared/fouls-suffered-counts.service.ts`.

## Date-scoped counts

The [on-this-date](on-this-date.md) insight counts these same event
categories again, but with no grouping entity at all: one total per category
over every event of the scoped population, narrowed by a calendar month and
day rather than by a player, team, or coach. It deliberately omits MVP
awards, for the same reason the team grouping does above.

## Expensive-mistake money queries

Two `/insights` team toplists rank money rather than counting events, but reuse
the same consequence-side grouping the counts do, narrowed to expensive-mistake
events:

- **Total lost per team** sums the money lost, grouped by team.
- **Biggest individual events** returns one row per event (no grouping), each
  labelled with the team and the date of the match it happened in, ordered by amount.
  The date is the match's UTC calendar day — the same rule
  [on-this-date](on-this-date.md) uses — so it never depends on the database
  session's timezone.

Both return every matching row rather than a database-side top slice; the
application layer ranks and truncates them with ties, exactly as the count
toplists do.

## Total SPP: one toplist, two calculations

The player toplist ranking by total
[Star Player Points](../glossary.md#star-player-points-spp) is the one
`/insights` query whose meaning changes with its scope, because SPP has two
sources: a player's stored career total, which already folds in any
adjustment recorded outside match events, and the sum of the SPP awarded by
that player's own events.

- **All-time, league, or era scope:** ranks by the stored career total,
  including adjustments. A player qualifies for a league/era-scoped list
  through the [team era](../glossary.md#team-era) their own player record
  belongs to — never through a match they played. A player with no stored
  total is excluded.
- **Competition or match-category scope:** these are narrower than an era,
  and an adjustment's originating match is unknown, so it cannot be
  attributed to a competition or category. This scope instead sums the SPP
  earned by that player's own events within the scope, across every event
  type that awards SPP rather than one fixed set. A player whose scoped sum
  is zero is excluded, for the same "nothing to rank" reason as the
  no-stored-total case above.

The `/insights` command only ever resolves a single league, era, competition,
or match category for one request, so the choice between the two
calculations above is a plain two-way branch — never a blend of more than
one scope at once.
