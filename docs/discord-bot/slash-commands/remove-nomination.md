# `/removenomination`

`/removenomination` takes back a
[Season MVP nomination](../nominations.md). Anyone can run it; what they can
remove depends on who they are:

| Who                    | Whose nominations | Until                                    |
| ---------------------- | ----------------- | ---------------------------------------- |
| Anyone                 | Their own         | The competition stops taking nominations |
| A league administrator | Everyone's        | Voting is over                           |

A league administrator is a member holding the `ADMIN_COMMAND_DISCORD_ROLE_ID`
role, and can remove the bot's own nominations too. Where that variable is unset,
everyone counts as an administrator. Where it is set, nobody does in a direct
message with the bot, since there is no server role to check there.

## Choosing the nomination

The command takes one required option, `nomination`. It suggests the
nominations the user can remove whose player's name starts with the typed text,
newest first, at most 25, each with the player, the competition and the reason.

A league administrator also sees who made each nomination, after the player:
their display name in the server, or their Discord display name when they are no
longer a member or the command is run in a direct message. Discord waits only 3
seconds for suggestions, so names are looked up only within the first 2: a slow
search for the nominations leaves less time for them, or none. A name not given
in time, or at all, is left out of its suggestion, and the failure is logged.

## The reply

The reply is private (ephemeral). On success it names the player and the
competition, and the nomination's post in the
[nominations channel](../nominations.md#nominations-channel) is deleted. If that
fails, the reply says so; the nomination is removed all the same. During voting
the [ballot](../nomination-voting.md#the-ballot) is updated shortly afterwards.

Everything is checked again when the command runs. Otherwise nothing is
removed, and the reply says why:

- **No such nomination:** the value names no nomination, or the nomination has
  already been removed.
- **Not yours:** somebody else made it, and the user is not an administrator.
- **Closed:** the competition takes no nominations any more, and the user is not
  an administrator.
- **Already awarded:** the competition's trophy has been awarded.
- **Voting is over:** voting ended without the trophy being awarded.

The command acts in the name of whoever runs it, so
[`/debuginteractions`](debug-interactions.md#retriggering-a-listed-interaction)
does not run it again.
