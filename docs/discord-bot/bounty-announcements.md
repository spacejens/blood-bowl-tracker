# Bounty announcements

The bot announces bounties in a dedicated bounties channel, so the league
learns who has a price on their head. Each player with active
[bounties](../game-concepts/bounties/index.md) has one announcement listing
all of them.

## When an announcement changes

The [bounty commands](slash-commands/bounties.md) drive the wanted
announcement; game events settle bounties (see
[Settlement messages](#settlement-messages)). After `/addbounty`, `/editbounty` or `/removebounty` stores its change, the
player's announcement is replaced: the old message is deleted and a new one
is posted with all of the player's remaining active bounties, so every change
shows up as a new message at the bottom of the channel. Removing a player's
last active bounty deletes the announcement and posts nothing.

Bounties imported from BBL are not announced on their own. An active
imported bounty appears in its player's announcement once a command touches
that player. When such a bounty is settled, the player's announcement is
taken down like any other (see [Settlement messages](#settlement-messages)),
but a BBL re-import that only changes active imported bounties leaves
announcements as they are.

Changes to the same player are applied one at a time, so two admins changing
bounties on one player at once still leave exactly one announcement.

## The message

- A heading naming the player, with their position and team.
- A `Show in TP` link to the TP roster page of the player's team era (the
  team in the heading), when that team era is recorded with a UUID TP
  roster id. A team era recorded with several different UUIDs gets one link
  per roster, ordered by UUID: `Show in TP: Roster A · Roster B` (nothing
  stored says which roster is which). It is left out for a retired or dead
  player (TP's team page lists only current players) and when the lookup
  fails or times out (either is logged), and it is the first thing left out,
  whole, when the message has no room for everything.
- A photo of the player, under the heading. The admin attaches it to
  `/addbounty` or `/editbounty` (see [Bounty commands](slash-commands/bounties.md)).
- One line per active bounty, oldest first: the amount, the paying team ("a
  mysterious stranger" when nobody knows who paid) and the reason.
- A total of all the player's active bounties. Each gp amount and the total
  are bold, as poster styling, in announcements and in settlement posts alike
  (both are built from the same lines); the same amounts are plain everywhere
  else the bot shows them.
- Buttons to the deepdives of the player and of each known paying team, as on
  insight and deepdive replies. A click is answered privately to whoever
  clicked.

Nobody is notified by an announcement, even when a reason mentions someone.
Long reasons are shortened to keep the message within Discord's length limit;
when a player has so many bounties that even shortened reasons do not fit,
the last ones are summarised as "…and N more", and the total still counts
them all.

## The photo

The photo is stored nowhere but on the Discord message: the bot keeps no
copy. Since every change replaces the announcement with a new message, the
bot reads the photo back from the old message before deleting it and uploads
it again with the new one. A command that attaches a new photo uses that
one instead. If the old message is gone or has no photo, the new
announcement is posted without one. If the photo cannot be read, nothing is
deleted or posted: the old announcement and its photo stay, and the command
says the announcement could not be updated. If posting the replacement fails
after the old message was deleted, the photo is gone with the old message,
the command reports that the announcement could not be updated, and an admin
restores the photo by attaching it with `/editbounty` (or `/addbounty`).
Taking the last announcement
down reads no photo.

Settlement messages carry the same photo (see [The message](#the-message-1)
under settlement messages). Bounties imported from BBL that were never
announced have no photo, so their settlement messages have none either.

## Settlement messages

The bot settles bounties from [game events](../game-events/index.md) with the
`bounty-settlement` subscriber and announces each settlement in the same
channel. Each event settles the bounties of its player (an era's end: every
active bounty in the era) that are still open or have escaped, plus, for a kill
with a known killer's team, ones already marked killed. That kill claims them;
a kill without one, or a death, marks them killed; a retirement or an era's end marks
active ones escaped. The exact event-to-outcome rules are
`BountySettlementRulesService` in [game-data](../game-data/index.md)
(`packages/game-data/src/bounties/bounty-settlement-rules.service.ts`), so
any app can decide a settlement without the bot.

A claimed bounty records the killer's team and, when known, the killing
player and the match. The outcomes an event settles from never include the
target outcome, `claimed` or `removed`, so redelivering an event finds nothing
left to settle, a claimed bounty never changes and a removed one is never
revived. Other status changes settle nothing.

### The message

Settling bounties reads the photo of the player's wanted announcement, posts
the settlement messages with it, and only then takes the wanted announcement
down, since none of their bounties is active any more. A photo that cannot be
read is logged and the messages are posted without one; it never holds up a
settlement. A message replaced by a correction keeps the photo of the
message it replaces, and falls back to the wanted announcement's photo when
that message has none. The settlement message lists the bounties settled
together, laid out like the wanted announcement (lines, total, nobody
mentioned), under an outcome-specific heading:

- claimed: "Bounties claimed", naming the claiming team and, when known, the
  killing player. When the claimant cannot be found, the message says so.
- killed: "Bounties claimed" with a line saying the player is dead and the
  claimant is not yet known.
- escaped_retired and escaped_era_ended: "escaped justice and disappeared",
  with a line telling whether they retired or their era ended.

The buttons open the deepdives of the player, the claiming player and team
when known, and each known paying team. A claiming star player's button opens
the star player deepdive. An unknown payer is named as in the wanted
announcement. The message's id is stored on the bounties it announces.

### Corrections

Data can arrive in either order, so a settlement can be corrected. A death
known from a status change before its match is recorded settles the bounties
as killed, with no claimant. When the match event arrives with the killer's
team, the message is replaced by one saying claimed, naming the claimant.
A retirement later corrected to a death settles as killed (or claimed) the
same way, because the death rules accept escaped_retired. A death recorded
after the player's era ended corrects the escaped_era_ended settlement too,
since the death rules accept that outcome as well: a player only ever plays
in one era, so the death still belongs to it.

A correction replaces every message that already announces one of the
settled bounties with a new message, so the channel is notified of it however
late the correction arrives. The new message is built from
every bounty the old one announces, as they now stand, and its id is stored
on exactly those bounties. Only then is the old message deleted, so a failure
part way never loses the message. A failure to delete the old message is
logged and otherwise ignored, leaving it to be deleted by hand. A message
someone deleted by hand is replaced like any other.

A bounty first settled by a BBL import was never announced, so a later
correction from an event that is not silent posts a fresh settlement message
for it, since no message exists yet. A correction from a silent event (a BBL
import) updates the bounty but never replaces a message already posted.

### Silent settlements

Settlements caused by a BBL import (origin `bbl-import`) are stored and take
the wanted announcement down, but post no settlement message. With no
bounties channel configured, nothing is posted either. No photo is read or
copied.

### Retries

Every player an event concerns is settled first, and only then is each one
announced, so a Discord failure never keeps a settlement from being stored.

The event's `occurredAt` is the settlement instant, except for an ended era,
which settles at 00:00 UTC on the day after the era's end date (the instant a
BBL import stores too); it is worked out from the era, so a retry uses the
same instant.

The announcer finds the player's bounties by the settlement instant, so
a retry after a failure posts what was not posted yet and replaces what was
posted, which can replace a message a second time. A wanted announcement
that cannot be taken down fails the run after its messages were posted; the
retry replaces them, finding the wanted photo still in place. An era's
players are found as those with an active bounty in the era plus those already
settled as escaped at that instant, so players settled before a failure are
announced on the retry.

A failure is logged, naming the channel, player and message ids, and rethrown:
the dispatcher retries the event a few times and then gives it up with a log
line and a give-up record (see
[failing handlers](../game-events/index.md#failing-handlers)).
Once the cause is fixed, an admin can replay it with
[`/givenupevents`](slash-commands/given-up-events.md).

An event given up this way leaves its settled players in one of two states,
until a later change to the player settles or announces again:

- A failure before the settlement message was posted leaves the player without
  one and with the wanted announcement still up.
- A failure while taking the wanted announcement down, which happens after the
  settlement message was posted, leaves both the settlement message and the
  wanted announcement visible.

A crash between posting a message and storing its id can post it twice, and a
crash between storing the new id and deleting the old message leaves the old
message posted until someone deletes it by hand. Both are accepted.

The subscriber's cursor starts at the end of the event table, so events that
finished before the subscriber's first poll are not replayed: bounties that
should have settled earlier are not settled retroactively.

## When Discord fails

The bounty is stored before the announcement is touched, so a Discord
failure never undoes or refuses a command. (Settlement failures are retried
instead; see [Retries](#retries).) The failure is logged, with the
channel, the player and the ids of the messages involved, and the command's
confirmation says that the announcement could not be updated; the next
change to that player's bounties replaces the announcement again. An
announcement someone deleted by hand is not a failure.

A player who cannot be found leaves their announcement untouched. A new
announcement whose id cannot be stored is deleted again, because the bot
could otherwise never replace or take it down; should that delete fail too,
the log names the message, which then has to be deleted by hand.

## Deepdive

A player's deepdive shows their bounties on one line under the status line
(see [the player embed](slash-commands/deepdive-embeds-player.md#bounty)):
the total of their active bounties, linked to the player's announcement, or,
when none is active, their most recent settlement, linked to its settlement
message. Removed bounties never count. In a forum bounties channel the stored
message id is the post's, so the link goes to the post
(`discord.com/channels/<server>/<post>`) instead of into the channel.

A link needs the bounties channel's server, which the bot asks Discord for
as soon as it has started and then remembers until it restarts. A failed
lookup at startup is only logged; the first deepdive that needs the server
asks again. Without a configured channel, a
stored message id or that answer, the line is shown without a link: this is
the case for a settlement imported from BBL that the bot never announced. A
BBL correction keeps any message id already stored, so that line can stay
linked. A failed lookup is logged and tried again on the next deepdive,
and a guild lookup that takes too long is treated as failed, so the amount
shows without a link.
The bot does not check that the message still exists, so a message someone
deleted by hand leaves a link that leads nowhere. A failed or slow bounty
lookup is logged and leaves the line out; the rest of the deepdive is
unaffected.

## Forum channels

The bounties channel may be a text channel or a forum (or media) channel. In a
forum, each announcement is a post instead of a message, titled "Wanted:
_player_ (_team_)"; it is deleted and posted again on every change, exactly
like a message, and taking the announcement down deletes the post.

Each settlement message is a separate new post titled "Bounties claimed:
_player_" or "Escaped justice: _player_", not a reply in the player's wanted
post, because deleting the wanted post on settlement would delete its replies
with it.

Photo, buttons and layout are the same as in a text channel. A wanted
post's title keeps the team when it would pass Discord's 100-character limit,
shortening the player's name instead. When the team name alone leaves no room
for one character of the player's name plus the ellipsis (a team name of 88
characters or more), the title is cut at the end, which can cut into the team
name; so is any other title longer than the limit. A
forum that requires tags
on its posts rejects the bot's posts, so leave tags optional.

## Configuration

`BOUNTIES_DISCORD_CHANNEL_ID` names the channel (see
[Configure the application](index.md#4-configure-the-application)). Left
unset, bounties are recorded but never announced. The bot needs **View
Channel**, **Send Messages**, **Attach Files** (to upload the photo) and
**Read Message History** (to read the photo back from the message it
replaces) in that channel; deleting its own earlier messages needs no further
permission. In a forum the bot needs **View Channel**, **Create Posts** (the
forum's name for **Send Messages**), **Attach Files**, **Read Message
History** and **Manage Threads**, since deleting a post deletes its thread.

Changing `BOUNTIES_DISCORD_CHANNEL_ID` leaves announcements already posted in
the old channel in place. The next change to a player's bounties tries to
delete the stored message in the new channel, finds none there, and posts a
new announcement in the new channel.

### Startup check

When a machine becomes active, right after its startup message, the bot
checks the configured channel once. With `BOUNTIES_DISCORD_CHANNEL_ID`
unset, nothing is checked. A correctly set up channel logs
`The bounties channel <id> is set up correctly (<type>)`. A channel that cannot
be found or that the bot cannot see, a channel that is not a text,
announcement, forum or media channel (a voice channel or a category, for
example), or one where the bot lacks any of the permissions above, is
reported twice:

- an error in the log, naming the channel id and what is wrong (the
  channel's actual type, or the missing permissions), starting
  `Configuration problem with BOUNTIES_DISCORD_CHANNEL_ID:`;
- the same text posted in the `DEBUG_DISCORD_CHANNEL_ID` channel.

The bot keeps running either way, and the bounty commands behave as
described in [When Discord fails](#when-discord-fails). A failure of the
check itself, or of posting its note, is only logged. The standby machine
does not check; it does when it takes over.
