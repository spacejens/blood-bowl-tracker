# `/givenupevents`

`/givenupevents` lets a league administrator see the
[game event](../../game-events/index.md) deliveries the bot gave up on, and
either replay each one or dismiss it.

When a subscriber (such as bounty settlement) keeps failing on an event, the
dispatcher gives up on it, records a give-up and moves on (see
[Given-up deliveries](../../game-events/index.md#given-up-deliveries)). A
give-up stays open until someone resolves it, and an event with an open
give-up is never pruned. This command is how an admin resolves them: replay
the event once the cause is fixed, or dismiss it when there is nothing more to
do.

Access is limited to the league-administrator role, exactly as for
[`/importtp`](import-tp.md): where the deployment sets
`ADMIN_COMMAND_DISCORD_ROLE_ID`, only members holding that role can run it, and
anyone else gets a private "you don't have permission to use this command"
reply. Where that variable is unset, it is open to everyone who can see it.
The Replay and Dismiss buttons check the same role again when clicked, so a
button kept from before the role was configured, or after it was revoked,
does nothing for someone without it.

## The reply

Every reply is private (ephemeral). With no open give-ups, the reply is the
plain message "No unresolved give-ups.", with no embed and no buttons.

Otherwise one embed lists up to 10 open give-ups, oldest first. Each row
shows its number, the subscriber, the event type and id, where the event came
from and when it happened, when it was given up and after how many attempts,
and the last error, shortened to a fixed length. Rows are listed whole, in
order, as long as they fit the embed's size limit, so long errors can leave
fewer than 10 rows; a row is never cut off, and a row listed always has its
buttons. When any open give-ups are not listed, whether beyond 10 or because
their rows did not fit, the footer says how many; resolving some and running
the command again shows the rest. There is no paging and no view of already
resolved give-ups.

Under the embed, each row has a **Replay** and a **Dismiss** button carrying
its number: first the Replay buttons, then the Dismiss buttons, five to an
action row.

## The buttons

A click answers with a new private message saying what happened. The list
itself is not updated; run `/givenupevents` again for the current list.

- **Dismiss** marks the give-up resolved as dismissed. If it was already
  resolved (another admin got there first) or no longer exists, the reply
  says so. If a replay is working on that give-up, Dismiss waits a few
  seconds for it, then replies that the give-up is being replayed and to try
  again in a moment.
- **Replay** delivers that one event to that one subscriber again, once, and
  shows a "replaying" message while it runs. If the subscriber handles it,
  the give-up is resolved as retried. If the subscriber fails again, the
  reply shows its error and the give-up stays open, so it can be replayed
  again later or dismissed; the failure is also logged. A give-up already
  resolved is reported as such. If another replay of it is still running
  after the wait, or two replays are already running, the reply says so and
  to try again in a moment. A give-up whose subscriber is no longer part
  of the bot, or whose stored event no longer matches the current event
  schema, cannot be replayed; the reply says to dismiss it instead.

Retried and dismissed are only ever set by these two buttons: there is no way
to mark a give-up retried without replaying it.

## Decisions

- A replay leaves the subscriber's position in the event stream alone and
  does not wait for the dispatcher: subscribers must already handle the same
  event more than once safely, so a replay overlapping the dispatcher's
  normal delivery is harmless.
- At most two replays run at a time per bot process; beyond that the reply
  says replays are already running and to try again in a moment.
- Replays of one give-up are serialized by a row lock, and a waiting replay
  gives up after a few seconds (it holds a database connection while it
  waits), replying that another replay is already running. If the first
  replay succeeded, a waiting replay that gets the lock finds the give-up
  resolved and delivers nothing; if the first failed, the give-up is still
  open and the waiting replay delivers it again. Failed attempts can be
  retried.
- The command works on any bot machine, not only the active one: replaying
  needs only the database and Discord.
- A recorded click on these buttons can be retriggered from
  [`/debuginteractions`](debug-interactions.md); the role check still
  applies, and a replayed Replay click of an already resolved give-up just
  reports it as resolved.
- A Replay click retriggered from `/debuginteractions` shows no message while
  it works, only that the bot is thinking. If the subscriber takes longer than
  the [time limit for slow replies](../../discord-client/index.md#slow-replies),
  the reply says that it took too long, but the replay still goes on; run
  `/givenupevents` again to see the outcome.
