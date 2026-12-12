# Bounty commands

`/addbounty`, `/editbounty` and `/removebounty` let a league administrator
record [bounties](../../game-concepts/bounties/index.md): gold one team puts up
for killing a named player of another team.

Access is limited to the league-administrator role, exactly as for
[`/importtp`](import-tp.md): where the deployment sets
`ADMIN_COMMAND_DISCORD_ROLE_ID`, only members holding that role can run them,
and anyone else gets a private "you don't have permission to use this command"
reply. Where it is unset, the commands are open to everyone who can see them.

Each command acknowledges at once and replies privately (ephemerally) that
the change is being made, since storing it and updating the bounties-channel
announcement can take a few seconds. The result then replaces that reply. A
problem is answered privately, visible only to the admin, and nothing is
changed. A success is confirmed with an embed showing what was recorded: the
player, the paying team ("a mysterious stranger" for an imported bounty with
no known payer), the amount and the reason. When the bounties-channel
announcement could not be updated, the confirmation ends with a note saying
so. Like every reply to a command, it is private to the admin and, in a
server channel, carries a **Share publicly** button that posts it to the
channel (see [Slash commands](../index.md#slash-commands)).

## `/addbounty`

- `player` (required): the player the bounty is on, picked from suggestions
  labelled with position, team, race, era and coach as in
  [`/deepdive`](deepdive.md). Star players are not offered.
- `paid-by-team` (required): the team that pays the bounty, which is not the
  player's own team, picked from suggestions.
- `amount` (required): the bounty in gold coins, a whole number of at least 1.
- `reason` (required): why the bounty is put up, up to 1000 characters; it
  cannot be blank.

The bounty is refused when the player is dead or retired (a temporarily
retired player, or one whose status is unknown, can still get one), when the
player's era has ended, when the
paying team is the player's own team, or when the paying team did not play
in the player's era: the paying team era is always the team's team era in
the same era as the player's team. Adding never replaces an existing bounty;
a player can carry any number, even several from the same team. A bounty
added this way has no external id: those identify data imported from
external systems.

Command suggestions are not role-restricted: Discord asks the bot for them
before a command is run, so a member without the admin role can see
suggestions listing players, teams and, for `/editbounty` and `/removebounty`,
active bounties. They still cannot run the commands.

## `/editbounty`

- `bounty` (required): the bounty to change, picked from suggestions. Only
  active bounties are offered, searched by player name, each labelled with
  the player, paying team ("a mysterious stranger" for an imported bounty with
  no known payer), amount and reason.
- `amount` (optional): the new amount, a whole number of at least 1.
- `reason` (optional): the new reason, up to 1000 characters, not blank.

At least one of `amount` and `reason` must be given. Only an active bounty
can be edited; everything but the amount and reason stays as it was. The
confirmation shows a changed amount as old → new, and a changed reason as the
old and the new one.

## `/removebounty`

- `bounty` (required): the bounty to take back, picked as for `/editbounty`.

Only an active bounty can be removed. Bounties keep their history, so the
bounty is not deleted: it is settled as removed, which means it no longer
counts as active anywhere (announcements, toplists, settlement).

Bounties imported from BBL carry external ids, and a BBL re-import rewrites
their amount, reason and settlement, which undoes admin edits and removals of
them.

## Announcements

Each successful command then replaces the player's announcement in the
bounties channel, which lists all of their active bounties; removing the last
one takes the announcement down. If Discord cannot update the announcement,
the command still succeeds and its confirmation says so. See
[Bounty announcements](../bounty-announcements.md).

## Retriggering

A `/debuginteractions` retrigger runs the command again for real: retriggering
an `/addbounty` adds another bounty. It is acknowledged the same way, and its
reply goes only to the maintainer who retriggered it, never to the channel.
