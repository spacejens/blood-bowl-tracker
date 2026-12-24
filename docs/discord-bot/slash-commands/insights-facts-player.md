# `/insights` player facts

The `player.toplist.*` facts of [`/insights`](insights.md), which describes
how a fact path is chosen and which scope options apply.

## Scoring and passing

- `player.toplist.mvps` — players ranked by number of MVP awards won. Counts MVP
  awards per player, so a player credited with more than one MVP in a single
  match has each award counted.
- `player.toplist.touchdowns.scored` — players ranked by number of touchdowns
  scored. Counts touchdown events credited to the player.
- `player.toplist.completions` — players ranked by number of passes completed.
  Counts completed-pass events credited to the player.
- `player.toplist.interceptions` — players ranked by number of interceptions
  made. Counts interception events credited to the player.
- `player.toplist.deflections` — players ranked by number of passes deflected.
  Counts pass-deflection events credited to the player.

## Casualties and injuries

- `player.toplist.casualties.caused` — players ranked by casualties inflicted.
  Counts every casualty event credited to the acting player, from a plain
  knock-out through serious injuries and deaths.
- `player.toplist.casualties.suffered` — players ranked by casualties suffered.
  Counts every match event whose consequence for the victim is a casualty of
  any severity — a plain knock-out, a serious injury, a missed next game, a
  niggling injury, a lasting characteristic reduction, or death — credited to
  the victim player.
- `player.toplist.injuries.serious.caused` — players ranked by serious injuries
  inflicted. Counts serious-injury events credited to the acting player.
- `player.toplist.injuries.serious.suffered` — players ranked by serious
  injuries suffered. Counts the consequences that keep a player out of action
  or leave a mark on them — a serious injury, a missed next game, a niggling
  injury, or a lasting characteristic reduction — credited to the victim player.
  Plain knock-outs and deaths are counted by the casualty and death facts
  instead, not here.
- `player.toplist.injuries.lasting.suffered` — players ranked by lasting
  injuries suffered. Counts only the career-spanning consequences — a niggling
  injury or a lasting characteristic reduction — credited to the victim player.

## Deaths

- `player.toplist.deaths.caused` — players ranked by opponents killed. Counts
  fatal events credited to the acting player.

## Fouls and sending off

- `player.toplist.fouls.committed` — players ranked by fouls committed. Counts
  foul events credited to the acting player.
- `player.toplist.sent_off` — players ranked by times sent off. Counts match
  events that sent this player off.

## SPP and matches

- `player.toplist.totalSpp` — players ranked by total star player points. For
  the unfiltered, league, and era views this is the same stored total the
  player's own [`/deepdive`](deepdive.md) shows on its
  `Total SPP:` line; a competition- or match-category-scoped
  view instead sums only the scoped match events' SPP, which omits any manual
  adjustment folded into that stored total.
- `player.toplist.sppInMatch` — players ranked by the most star player points
  gained in one single match. Sums the SPP of every event the player acted in
  within that match, so each entry is one player in one match, and a player
  with several outstanding matches appears several times. Each entry names
  the player with their position in parentheses, the team the player played
  for and the opposing team (every opposing team when the match had several,
  as in a merged final), each with its race and coach, followed by the
  match date, the match category when it is a knock-out stage (a normal match
  shows none, as in the expensive-mistakes rows), and the competition with its
  era; the era is left out when the request is scoped to one era. Star
  players are not ranked, a match in which the player gained no SPP is never
  listed, and a match recorded with no opposing team is left out.
- `player.toplist.matchesWithSpp` — players ranked by the number of matches in
  which they gained star player points. A match counts once, however much SPP
  the player gained in it, under the same rules as `player.toplist.sppInMatch`:
  every entry that toplist lists for a player is one match counted here. A
  match in which the player's SPP sums to zero does not count, star players are
  not ranked, and a match recorded with no opposing team is left out.

## Trophies

- `player.toplist.trophies.won` — players ranked by number of trophies won.
  Counts only player-level trophy awards (MVP, most casualties, ...) credited
  to the player; team-level trophies are never counted toward any player. Star
  players are not ranked. A trophy award is not a match event, so a match
  category cannot scope this count.

## Bounties

- `player.toplist.bounties.placed` — players ranked by the total gold of the
  [bounties](../../game-concepts/bounties/index.md) placed on them. Every
  bounty counts except a removed one.
- `player.toplist.bounties.escaped` — players ranked by the total bounty gold
  they escaped, by retiring or by outliving their era with the bounty
  unclaimed.

The `player.toplist.bounties.*` toplists rank by gold, never by number of
bounties, and show each total with a thousands separator and a `gp` suffix
(e.g. `150,000 gp`). League and era scope them (the era of the player the
bounty is on); a bounty is neither tied to a competition nor a match event,
so competition and match category cannot. There is no player toplist of
bounties claimed, since the recorded killers are not reliable enough.

Each player listed by the `player.toplist.*` facts above also gets a
button, in the same order as the list, that opens that player's
[`/deepdive`](deepdive.md) detail view.

The `player.toplist.sppInMatch` fact also gets buttons for the teams and
competitions it lists, after the player buttons: the player's team, the
opposing teams (one button each), then the competition of each entry.
