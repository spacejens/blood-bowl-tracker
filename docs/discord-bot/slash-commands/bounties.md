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
- `photo` (optional attachment): a photo of the player, shown on their
  wanted announcement. It is required when the player has no announcement
  yet (their first active bounty) and a bounties channel is configured;
  for an announced player it replaces the current photo.

The bounty is refused when the player is dead or retired (a temporarily
retired player, or one whose status is unknown, can still get one), when the
player's era has ended (its last day is before today, UTC; see
[Database](../../database.md#era-dates)), when the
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
- `photo` (optional attachment): a new photo of the player, replacing the
  one on their wanted announcement.

At least one of `amount`, `reason` and `photo` must be given; a photo alone
changes nothing about the bounty and only replaces the announcement's photo.
Only an active bounty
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

## Photos

A photo must be a PNG, JPEG, GIF or WebP image of at most 8 MB. It is checked and downloaded
before anything is stored, so a missing, unusable or undownloadable photo is
answered privately and nothing changes. The photo is kept only on the
announcement message in Discord, and carried over to each new announcement
and settlement message (see
[Bounty announcements](../bounty-announcements.md#the-photo)).
`/removebounty` takes no photo; the remaining announcement keeps its photo.

## Announcements

Each successful command then replaces the player's announcement in the
bounties channel, which lists all of their active bounties; removing the last
one takes the announcement down. If Discord cannot update the announcement,
the command still succeeds and its confirmation says so. See
[Bounty announcements](../bounty-announcements.md).

## Retriggering

A `/debuginteractions` retrigger runs the command again for real: retriggering
an `/addbounty` adds another bounty. A retriggered command has no attachment,
so retriggering an `/addbounty` is refused for lack of a photo when a
bounties channel is configured and the player has no announcement; without a
configured channel it accepts a player without an announcement or photo. It
is acknowledged the same way, and its reply goes only to the maintainer who
retriggered it, never to the channel.
