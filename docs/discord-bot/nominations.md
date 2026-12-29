# Season MVP nominations

The bot records which competitions are open for Season MVP nominations and
what stage each one is at. A competition takes nominations when a trophy that
accepts them is scoped to its competition group or to that group's league.

## Stages

A competition with no stored stage has never been opened for nominations.

| Stage     | Meaning                                                     |
| --------- | ----------------------------------------------------------- |
| `open`    | Nominations are allowed.                                    |
| `grace`   | The deciding matches are played; still allowed for a while. |
| `voting`  | Nominations are closed.                                     |
| `revote`  | Defined, but nothing moves a competition to it.             |
| `awarded` | Defined, but nothing moves a competition to it.             |

The bot checks for due stage changes on the active machine only (see
[Production topology](production-topology.md)):

- at startup
- daily at 01:00 UTC, which catches a deciding match added by a bulk import
- after each live import
- after [`/opennominations`](slash-commands/open-nominations.md) opens a
  competition
- when the earliest running grace period ends, using a timer that each check
  sets again

The check reads only stored state, and the timer is set from the stored
deadline, so a deployment or restart does not lose a grace period. The check the
newly active machine runs at startup closes nominations whose deadline passed in
the meantime, sets the timer again for one still running, and covers a 01:00 UTC
run that the deployment spanned. A stopping machine cancels its timer and sets no
new one.

A check that fails, or takes longer than 30 seconds, is logged and retried after
five minutes, or sooner if the timer is already set to run before that. Checks
run one at a time, and neither a live import nor
[`/opennominations`](slash-commands/open-nominations.md) waits for them.

## Opening automatically

After each live TP import in the bot (the [TP feed](tp-feed.md) or
[`/importtp`](slash-commands/import-tp.md)), the competition it was for moves to
`open` when all of these hold:

- it takes nominations and has no stage yet
- it has at least one played match, since nominations are about what happened
  in matches
- its deciding matches are not already all played (see
  [Grace period](#grace-period)), so re-importing an old season opens nothing
- no trophy that accepts nominations has been awarded for it

These are checked against what is stored, not against what the import created,
so a competition first added by a bulk import or a manual batch still opens,
as does one whose earlier live import failed partway. An import of a roster or
of the official team list is for no competition and opens none. Bulk imports
never open anything.

Every finished live import then lets the bot
[nominate players](#nominations-by-the-bot) and runs the stage check, in that
order, so a final or bronze match it brought starts the grace period without
waiting. A failure in any of these is logged and does not fail the import.

## Opening by hand

A league administrator can open a competition that did not open automatically
with [`/opennominations`](slash-commands/open-nominations.md). It also accepts
one whose deciding matches are already played, whose grace period then starts at
once.

## Grace period

An `open` competition moves to `grace` once all of its deciding matches are
played:

| Competition                    | Deciding matches               |
| ------------------------------ | ------------------------------ |
| Season                         | The final and the bronze match |
| Season with two playoff places | The final alone                |
| Cup                            | The final                      |

How many playoff places a season has is stored with the competition
(`competitions.playoff_places`) by every TP import, live or bulk, from
[TP's tournament data](../import-tp/file-format-tournament.md#playoff-places).
A live import stores it before the bot opens the competition or checks its
stage. A season whose number is unknown waits for the bronze match, so one with
a match missing from the database never moves on without it.

The deadline is the time the check notices this plus
`NOMINATION_GRACE_PERIOD_HOURS` (a positive whole number of at most 8760, 2 by
default). It is stored, so changing the setting does not move a grace period
that has already started. When the deadline is reached, the bot moves the
competition to `voting`.

## Nominating

Anyone can nominate a player with [`/nominate`](slash-commands/nominate.md)
while a competition is `open`, or in `grace` with its deadline not passed.
[`/nominations`](slash-commands/nominations.md) lists what has been nominated.

While that lasts, people can take back their own nominations with
[`/removenomination`](slash-commands/remove-nomination.md). A league
administrator can remove anyone's until the trophy is awarded, during voting
too.

### Who can be nominated

A star player never can. Any other player can when either holds:

- they have a match event, acting or affected, in one of the competition's
  played matches, so a player who died during it still counts
- their team is registered for the competition and they are neither dead nor
  retired; a player whose status is unknown counts as available

## Nominations by the bot

The bot nominates players who did something rare in a match. It looks at each
match that a live import newly records as played: one not stored before, or one
stored as planned. It waits until an import has brought all of the match's
events, and nominates only if the competition takes nominations at that time. A
competition the same import opened counts. Bulk imports never lead to
nominations.

| Feat                   | Rule                                                                            |
| ---------------------- | ------------------------------------------------------------------------------- |
| Carried the win        | Earned all of the winning team's SPP, at least 6                                |
| Big haul               | Earned at least 12 SPP                                                          |
| Touchdowns             | Scored 4 or more                                                                |
| Casualties             | Caused 4 or more, fouls not counted                                             |
| Kills                  | Killed 2 or more opponents                                                      |
| All-rounder            | Scored a touchdown, completed a pass and caused a casualty                      |
| Interception and score | Made an interception (a deflection is not one) and scored a touchdown           |
| Died a hero            | Died in the match after earning at least 5 SPP in it                            |
| Veteran slayer         | Killed an opponent who is known to have earned at least 31 SPP before the match |
| Star slayer            | Killed an opposing star player                                                  |

- SPP earned in the match leaves out the MVP award, which is given afterwards.
- SPP of the winning team that belongs to a star player or to no known player
  counts as the team's, so nobody else carried that win.
- A kill is an opponent who actually died, by a foul too. A prevented death is
  not one.

A player gets one nomination per match, whose reason lists every feat they met,
cut at 500 characters. It is made in the bot's own name, connected to the match,
and posted like any other. It is never changed afterwards. A league
administrator can remove it with
[`/removenomination`](slash-commands/remove-nomination.md), and the bot does not
make it again.

Each match is dealt with once, also when nobody was nominated or the competition
took no nominations. A match already recorded as played is not looked at again,
except one whose events are still incomplete or whose nominating failed (see
[Known limits](#known-limits)). When opening the competition failed, a match
whose competition takes no nominations is not yet dealt with, so a later live
import of it can still nominate once the competition is open.
Anyone can add a nomination the bot missed with
[`/nominate`](slash-commands/nominate.md).

## Nominations channel

With `NOMINATIONS_DISCORD_CHANNEL_ID` set, each nomination is posted in that
channel: the player with position, team, race, era and coach, the competition,
the match if any, the reason and a mention of the nominator. Below it, a button
opens the nominated player's [deepdive](slash-commands/deepdive.md), answered
privately to whoever clicks. Posts are sent with mentions disabled, so nobody is
notified. Removing a nomination deletes its post.
Without the setting, nominations are recorded but not posted, and setting it
later does not post the earlier ones.

The nomination or removal is stored first. If the post or its deletion then
fails, the change stands: the failure is logged, the person who made the change
is told, and nothing is retried. That includes removing a posted nomination
while no channel is configured.

The channel may be a text, announcement, forum or media channel. The bot needs:

| Kind of channel      | Permissions                                |
| -------------------- | ------------------------------------------ |
| Text or announcement | View Channel, Send Messages                |
| Forum or media       | View Channel, Create Posts, Manage Threads |

Deleting a forum post deletes its thread, which is what Manage Threads is for.
When a machine becomes active the bot checks the channel once and reports a
problem as it does for the
[bounties channel](bounty-announcements.md#startup-check), naming
`NOMINATIONS_DISCORD_CHANNEL_ID`.

Pointing the setting at another channel leaves posts already in the old channel
in place. Removing such a nomination still deletes its post when both channels
are forum or media channels. Otherwise the post stays, and the reply does not
report a failure.

## Known limits

- A competition stays `open` with no final imported, or with no bronze match
  imported where one is expected.
- A live import that does not finish opens nothing until a later import of the
  competition does: one stopped by an error, such as TP refusing a request, or
  by a deployment, or a TP notification refused while the bot restarts (see
  [Production topology](production-topology.md#restarts-while-tp-imports-run)).
- A match gets no nominations by the bot when its import fails to bring all its
  events, is refused by TP partway or is cut off by a restart. The bot makes them
  once a live import of that match, or of its competition with every completed
  match (such as its scores page), succeeds. An event whose player is not known
  counts as missing.
- A failure while nominating (a database error, or the bot's user id not yet
  known) also leaves the match without its remaining nominations until it is
  live imported again.
- When a match's winner is not recorded at the time it is nominated from, the
  winning team rule does not apply, and the match is not reconsidered for it.
- When an import could not settle every player's SPP total, the rule about
  killing an experienced opponent may use an out of date total, and so nominate
  wrongly or miss a nomination.
- A feat added to the bot later does not apply to matches already dealt with.
- An old season with no imported final and no recorded award could be opened by
  a live re-import.
- A two-place season stays `open` after its final while its number of playoff
  places is unknown: TP gives no single number, or the competition has not been
  imported from TP since the bot began storing it. BBL has no such number, so it
  is unknown for every season only BBL describes.
