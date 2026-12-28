# `/nominate`

`/nominate` lets anyone nominate a player while a competition takes
[Season MVP nominations](../nominations.md): it is open, or in a grace period
that has not ended.

## Options

- `player` (required) suggests the players who
  [can be nominated](../nominations.md#who-can-be-nominated) and whose name
  starts with the typed text, across every competition that takes nominations
  now. Each suggestion shows the player's position, team, race, era and coach,
  and the competition too when several take nominations.
- `reason` (required) is free text of at most 500 characters.
- `match` (optional) is the match the nomination is about. It suggests the
  played matches of that competition the player's team took part in, most recent
  first, at most 25, with the date and the teams. Matches played after the one
  the player died in are left out. Typing narrows them down by any part of the
  suggestion, which also reaches older ones. It suggests nothing until a player
  is picked.

The same player can be nominated any number of times, by the same person too.

## The reply

Every reply is private (ephemeral). On success it names the player and the
competition. If the nomination could not be posted in the
[nominations channel](../nominations.md#nominations-channel), the reply says so;
the nomination is recorded all the same.

Everything is checked again when the command runs. Otherwise nothing is
recorded, and the reply says why:

- **No player picked:** the value is not one of the suggestions.
- **No reason:** the reason is blank.
- **Not taking nominations:** the competition is no longer open, or its grace
  period has ended.
- **Not eligible:** the player cannot be nominated in that competition.
- **Not one of the player's matches:** the match is not a played one of the
  player's team in that competition, or was played after the player died.

The command acts in the name of whoever runs it, so
[`/debuginteractions`](debug-interactions.md#retriggering-a-listed-interaction)
does not run it again.
