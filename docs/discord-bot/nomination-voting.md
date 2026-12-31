# Season MVP voting

When a competition's [grace period](nominations.md#grace-period) ends, people
vote for its Season MVP in the
[nominations channel](nominations.md#nominations-channel), and the bot awards
the trophy and announces the winner.

## The ballot

The ballot lists every candidate (a player with a standing nomination) by name,
with their position and team, and each nomination's reason, nominator and
match. In a re-vote only the players who tied are candidates. It takes as many
messages as Discord's limits require. The last one says when voting closes and
has the **Vote 🗳️** button. In a forum or media channel the ballot is one post,
with the further parts inside it. Nobody is notified.

A candidate's team line ends with a link to their roster in TP (`Roster in TP`,
or `Roster A in TP`, `Roster B in TP` and so on for a team with several), and a
nomination about a match ends with a link to it (`Match in TP`). A link is
shown or left out by the same rules as in
[nomination posts](nominations.md#nominations-channel). Unlike a post, a ballot
is updated by the next [check](nominations.md#stages) after a link becomes
available or stops being so.

When a link lookup fails or times out, it is logged and no more links are looked
up for that ballot, so that a slow database does not delay announcements. The
ballot is posted or updated with the links found until then, and without the
rest, even ones it showed before. Voting starts all the same. The bot then checks
again after five minutes, or sooner if another check is due, and repeats that
until the lookups succeed and the links are back. A ballot whose round has ended
says so at once, but gets its last update only when every lookup has succeeded;
after that it no longer changes.

Voting starts, and its deadline is stored, once the ballot is posted in full. A
ballot that fails partway is taken down and posted again by a later
[check](nominations.md#stages). A round without candidates gets no ballot.

The bot compares every ballot with what is stored at each check:

- Removing a nomination updates the ballot shortly afterwards. A player with no
  nominations left stops being a candidate, votes for them stop counting, and
  those voters can vote again.
- When a round ends, its ballot loses the button, and every message of it says
  that voting is over.
- When a message of a running ballot has been deleted by hand, the bot notices
  only once it has to change that message. It then posts the whole ballot
  again, with the same deadline.
- When a link to TP comes or goes, the ballot is edited in place. Its pages
  leave room for the links they could have, so this normally does not change
  how many messages it takes. Links that need more than that room, such as those
  of a team with several rosters, can. A further message is posted at the end of
  the channel, also for a ballot whose round has just ended. A finished ballot
  with a message deleted by hand gets no further one.

## Voting

**Vote** opens a private picker with menus of 25 players, up to 100 on a page.
A menu holding all the candidates says "Choose a player"; when there are more
than 25, each menu instead names the first and last player it holds.
The players are shown as in the
[deepdive dropdowns](slash-commands/deepdive.md), with position, team, era and
coach on a second line.
Everyone has one vote per round and can change it until the deadline.

With `NOMINATION_VOTER_DISCORD_ROLE_ID` set, only members with that role can
vote. Left unset, everyone who can see the ballot can. That is a choice a
league can make, to open voting to all its Discord users, not a fault.

Votes are secret. The picker's replies cannot be shared,
[`/debuginteractions`](slash-commands/debug-interactions.md) shows that
somebody used the picker but not whom they chose, and the result gives only
counts.

## The result

A round ends at its deadline.

| Result                                                   | What happens                                        |
| -------------------------------------------------------- | --------------------------------------------------- |
| One player leads                                         | They are awarded                                    |
| A tie, in the first round                                | A re-vote between the tied players, on a new ballot |
| A tie, in the re-vote                                    | All players tied in it are awarded                  |
| Nobody voted, first round                                | Nobody is awarded; admins are told                  |
| Nobody voted in the re-vote                              | All its candidates are awarded                      |
| No candidates are left                                   | Nobody is awarded; admins are told                  |
| The trophy is already awarded, such as by a manual batch | Nothing is added or announced; admins are told      |

The last two need no deadline for a round whose ballot was never posted: it
ends at the next check.

The award is recorded for every trophy that takes the competition's
nominations. The bot then announces the winner with the candidates' vote
counts, once, [like its other announcements](nominations.md#announcements). The
announcement is a single message, so a very long list of candidates ends with
how many were left out. Admins are told in the debug channel.

## Settings

| Variable                           | Default                |
| ---------------------------------- | ---------------------- |
| `NOMINATION_VOTING_PERIOD_HOURS`   | 24                     |
| `NOMINATION_REVOTE_PERIOD_HOURS`   | 24                     |
| `NOMINATION_VOTER_DISCORD_ROLE_ID` | Unset: anyone can vote |

The periods are positive whole numbers of at most 8760, or the bot fails to
start. Changing them does not move a running deadline.

Without `NOMINATIONS_DISCORD_CHANNEL_ID` there is nowhere to post a ballot. The
competition waits without a deadline, and admins are told the first time this
is noticed after each start. Setting the channel posts the ballot. A round
already running when the setting is removed still ends at its deadline.

Pointing the setting at another channel does not move a ballot at once: it
stays in the old channel, where its button keeps working. Between two forum or
media channels it also stays up to date there. Otherwise the next change to it
posts the whole ballot in the new channel and leaves the old one as it was.

## Known limits

- A vote cannot be run again or reopened. An admin corrects an award with a
  [manual import batch](../import-manual/batches.md).
- A round that cannot be closed, for example because no trophy takes the
  competition's nominations any more, is logged and tried again every five
  minutes.
- A message to admins that fails to send is logged and not repeated.
- A bot stopped between posting a ballot message and recording it leaves that
  message behind, to be deleted by hand.
