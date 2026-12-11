# Bounty announcements

The bot announces bounties in a dedicated bounties channel, so the league
learns who has a price on their head. Each player with active
[bounties](../game-concepts/bounties/index.md) has one announcement listing
all of them.

## When an announcement changes

Only the [bounty commands](slash-commands/bounties.md) drive announcements.
After `/addbounty`, `/editbounty` or `/removebounty` stores its change, the
player's announcement is replaced: the old message is deleted and a new one
is posted with all of the player's remaining active bounties, so every change
shows up as a new message at the bottom of the channel. Removing a player's
last active bounty deletes the announcement and posts nothing.

Bounties imported from BBL are not announced on their own. An active
imported bounty appears in its player's announcement once a command touches
that player.

Changes to the same player are applied one at a time, so two admins changing
bounties on one player at once still leave exactly one announcement.

## The message

- A heading naming the player, with their position and team.
- One line per active bounty, oldest first: the amount, the paying team and
  the reason.
- A total of all the player's active bounties.
- Buttons to the deepdives of the player and of each paying team, as on
  insight and deepdive replies. A click is answered privately to whoever
  clicked.

Nobody is notified by an announcement, even when a reason mentions someone.
Long reasons are shortened to keep the message within Discord's length limit;
when a player has so many bounties that even shortened reasons do not fit,
the last ones are summarised as "…and N more", and the total still counts
them all.

## When Discord fails

The bounty is stored before the announcement is touched, so a Discord
failure never undoes or refuses a command. The failure is logged and the
command's confirmation says that the announcement could not be updated; the
next change to that player's bounties replaces the announcement again. An
announcement someone deleted by hand is not a failure.

## Configuration

`BOUNTIES_DISCORD_CHANNEL_ID` names the channel (see
[Configure the application](index.md#4-configure-the-application)). Left
unset, bounties are recorded but never announced. The bot needs **View
Channel** and **Send Messages** in that channel; deleting its own earlier
announcements needs no further permission.
