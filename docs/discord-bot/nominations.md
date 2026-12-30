# Season MVP nominations

The bot records which competitions are open for Season MVP nominations and
what stage each one is at, and then has people
[vote](nomination-voting.md) for the winner. A competition takes nominations
when a trophy that accepts them is scoped to its competition group or to that
group's league.

## Stages

A competition with no stored stage has never been opened for nominations.

| Stage       | Meaning                                                      |
| ----------- | ------------------------------------------------------------ |
| `open`      | Nominations are allowed.                                     |
| `grace`     | The deciding matches are played; still allowed for a while.  |
| `voting`    | Nominations are closed; people [vote](nomination-voting.md). |
| `revote`    | The vote tied and is held again between the tied players.    |
| `awarded`   | The trophy has been given out.                               |
| `unawarded` | Voting is over and nothing was given out.                    |

The bot checks for due stage changes on the active machine only (see
[Production topology](production-topology.md)):

- at startup
- daily at 01:00 UTC, which catches a deciding match added by a bulk import
- after each live import
- after [`/opennominations`](slash-commands/open-nominations.md) opens a
  competition
- after [`/removenomination`](slash-commands/remove-nomination.md) removes a
  nomination
- when the earliest running grace period or vote ends, using a timer that each
  check sets again

The check reads only stored state, and the timer is set from the stored
deadline, so a deployment or restart does not lose a grace period or a vote. The
check the newly active machine runs at startup closes nominations and votes
whose deadline passed in the meantime, sets the timer again for those still
running, and covers a 01:00 UTC run that the deployment spanned. A stopping
machine cancels its timer and sets no new one.

Each check does this in order:

1. starts the grace periods that are due
2. [nominates the season leaders](#season-leaders) of each competition in
   `grace` where that is not done yet
3. starts voting where the grace period is over and step 2 is done
4. [closes the votes](nomination-voting.md) whose deadline has passed

A check that fails, or takes longer than 30 seconds, is logged and retried after
five minutes, or sooner if the timer is already set to run before that. Checks
run one at a time, and neither a live import nor either command waits for them.

After each successful check the bot brings the
[ballots](nomination-voting.md#the-ballot) up to date and sends the
[announcements](#announcements) that are due, and then posts the season
leaders' nominations. Each of the two gets 60 seconds, and later checks wait
for them up to that; slower ones carry on by themselves. Slow announcements and
ballots also have the check retried as above.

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
that has already started. When the deadline is reached, people can no longer
nominate, and the bot moves the competition to `voting` once its
[season leaders](#season-leaders) are nominated, and
[posts the ballot](nomination-voting.md).

## Nominating

Anyone can nominate a player with [`/nominate`](slash-commands/nominate.md)
while a competition is `open`, or in `grace` with its deadline not passed.
[`/nominations`](slash-commands/nominations.md) lists what has been nominated.

While that lasts, people can take back their own nominations with
[`/removenomination`](slash-commands/remove-nomination.md). A league
administrator can remove anyone's until voting is over, with or without an
award.

### Who can be nominated

A star player never can. Any other player can when either holds:

- they have a match event, acting or affected, in one of the competition's
  played matches, so a player who died during it still counts
- their team is registered for the competition and they are neither dead nor
  retired; a player whose status is unknown counts as available

## Nominations by the bot

The bot nominates players who did something rare in a match, and the
[season leaders](#season-leaders). For the former it looks at each match that a
live import newly records as played: one not stored before, or one stored as
planned. It waits until an import has brought all of the match's events, and
nominates only if the competition takes nominations at that time. A competition
the same import opened counts. Bulk imports never lead to these nominations.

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

A nomination the bot fails to make, or makes but cannot post, is reported in
the debug channel. A match that did not import all its events is not reported
there; the import itself reports its errors.

### Season leaders

When a competition's grace period starts, the bot also nominates the players who
led it. Which categories count is curated: those of the trophies marked
`nominatesSeasonLeaders` (see
[Trophies section](../import-manual/trophies.md)) that are scoped to the
competition's group or league. For Major Season they are touchdowns, casualties,
kills, fouls, completions and SPP.

The leaders are found by the rules that award those trophies, so the two agree:
star players do not count, and a category where nobody has anything, or where
more players tie than the trophy allows (4 for those above), nominates nobody.
They are computed from match events; a trophy award recorded some other way is
not looked at.

A player gets one nomination, whose reason lists everything they lead with the
figure, such as "Season leader: most touchdowns (7), most SPP (42)." A category
is worded like that only when its trophy's rule is plain: it counts what players
did, in any position, with no consequence required and nothing excluded, and
there is a word for what it counts (SPP from every event, or touchdowns,
completions, fouls, kills or casualties). Otherwise the trophy's name stands in
its place. The nomination is made
in the bot's own name, with no match, and is separate from any nomination for a
match.

This happens once per competition, recorded in `leaders_nominated_at`, also when
there was nobody to nominate. All of a competition's leader nominations are
stored together or not at all. A league administrator can remove one, and the
bot does not make it again.

If nominating for a competition fails, that is logged and tried again after
five minutes, also after the deadline. Voting for that competition waits for it.
A failure to find which competitions are due fails the whole
[stage check](#stages), which is logged and retried, and no competition moves to
voting meanwhile. Either failure is reported in the debug channel once, and
again only if it returns after succeeding, or after a restart. A post that fails
is reported in the debug channel, but not retried.

Once shutting down, the bot stores no more leader nominations, also for a
search for leaders already under way, and waits up to 5 seconds for the ones
being stored or posted. A competition left unstored is not reported as a
failure; the next active machine nominates it.

## Nominations channel

With `NOMINATIONS_DISCORD_CHANNEL_ID` set, each nomination is posted in that
channel: the player with position, team, race, era and coach, the competition,
the match if any, the reason and a mention of the nominator. Below it, a button
opens the nominated player's [deepdive](slash-commands/deepdive.md), answered
privately to whoever clicks. Posts are sent with mentions disabled, so nobody is
notified. Removing a nomination deletes its post.
Without the setting, nominations are recorded but not posted, and setting it
later does not post the earlier ones.

The post ends with a `Show in TP` line, so that people can check what a
nomination is based on. It lists the links there are, and is left out when there
are none:

- **Roster**: the player's team in TP. A team with several TP rosters gets
  `Roster A`, `Roster B` and so on. There is no link for a retired or dead
  player, whom TP's team page does not list, or for a team without a UUID
  roster id.
- **Match**: the match the nomination is about. There is no link when TP
  identifies the match only by number, or when the match has several UUIDs or
  its competition does not have exactly one TP slug.

A link lookup that fails or times out is logged, and the nomination is posted
without that link. Posts already in the channel are not changed when a link
becomes available.

The nomination or removal is stored first. If the post or its deletion then
fails, the change stands: the failure is logged, the person who made the change
is told, and nothing is retried. That includes removing a posted nomination
while no channel is configured.

The channel may be a text, announcement, forum or media channel. The bot needs:

| Kind of channel      | Permissions                                                        |
| -------------------- | ------------------------------------------------------------------ |
| Text or announcement | View Channel, Send Messages                                        |
| Forum or media       | View Channel, Create Posts, Send Messages in Posts, Manage Threads |

Deleting a forum post deletes its thread, which is what Manage Threads is for.
A long [ballot](nomination-voting.md#the-ballot) continues inside its post,
which needs Send Messages in Posts.
When a machine becomes active the bot checks the channel once and reports a
problem as it does for the
[bounties channel](bounty-announcements.md#startup-check), naming
`NOMINATIONS_DISCORD_CHANNEL_ID`.

Pointing the setting at another channel leaves posts already in the old channel
in place. Removing such a nomination still deletes its post when both channels
are forum or media channels. Otherwise the post stays, and the reply does not
report a failure. For a ballot, see
[voting settings](nomination-voting.md#settings).

## Announcements

The bot also tells the nominations channel when people can nominate, and who
won the vote:

| When                                        | Message                                                   |
| ------------------------------------------- | --------------------------------------------------------- |
| A competition is `open`                     | Nominations are open                                      |
| It is in `grace`                            | Last call, with the time voting starts                    |
| It is in `grace`, its opening not announced | Nominations are open but not for long, with the same time |
| It is `awarded` by a vote                   | The winner and the vote counts                            |

Each names the competition and notifies nobody, and all but the result name
`/nominate`. A time shows in the reader's own time zone. In a forum channel
each message is its own post.

The [stage check](#stages) sends them, from what is stored rather than from
which change just happened:

- A bulk import opens nothing, so it causes no opening message. When the daily
  or startup check starts a grace period because a bulk import added the
  deciding match, that is announced, since people need the deadline.
- An `open` competition whose deciding matches are all played is not announced
  as open. The next check starts its grace period, which gets the single
  combined message.
- A grace period whose deadline has passed is not announced, and neither is any
  later stage apart from a vote's result.

Each message is sent once per competition. The bot records it as sent just
before sending it (`open_announced_at`, `grace_announced_at` and
`result_announced_at`). If sending fails, it takes that back, logs the error
and runs the check again after five minutes, or sooner if one is already due,
for as long as the stage lasts. If taking it back fails too, the next run tries
that again first, and a restart before it succeeds loses the message. Sending
runs take turns, so a grace period is never announced while the opening is
still being sent. A bot stopped between recording and sending loses that
message, which is preferred over posting it twice. A deploy or restart normally
does not do that: once shutting down, the bot records no more messages, takes
back one it was still recording, and waits up to 5 seconds for one being sent.
The next active machine's startup check sends what is left. A message is still
lost to a crash or kill, or to a send that outlasts that wait. It can also be
repeated if Discord creates it but the response is lost, since that counts as a
failure to send.

Without `NOMINATIONS_DISCORD_CHANNEL_ID`, messages are recorded as sent, so
setting it later posts no old announcements.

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
- Season leaders are nominated from what is stored when their nominations are
  successfully stored, which is normally when the grace period starts; a retry
  finds them again. A match whose events are incomplete then counts as far as it
  was imported, and a later correction changes no nomination.
- A competition whose season leaders are dealt with while no trophy is marked
  for it gets no season leader nominations, also not once one is.
- A season leader nomination is posted only by the process that stored it. A
  deploy or restart waits up to 5 seconds, after any running TP imports, for the
  nominations being stored and the posts still to be made. A crash, a kill or
  work that outlasts that wait loses the posts. A nomination already stored
  stands.
