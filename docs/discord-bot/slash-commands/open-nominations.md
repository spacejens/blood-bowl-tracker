# `/opennominations`

`/opennominations` lets a league administrator open a competition for
[Season MVP nominations](../nominations.md) when no live import did: for
example when its matches arrived through a bulk import.

Access is limited to the league-administrator role, exactly as for
[`/importtp`](import-tp.md): where the deployment sets
`ADMIN_COMMAND_DISCORD_ROLE_ID`, only members holding that role can run it, and
anyone else gets a private "you don't have permission to use this command"
reply. Where that variable is unset, it is open to everyone who can see it.

## Choosing the competition

The command takes one required option, `competition`. It suggests the
competitions whose name starts with the typed text, that take nominations and
have no stage yet, newest first, at most 25. Each suggestion shows the league
and the competition's dates.

## The reply

Every reply is private (ephemeral). On success it says that nominations are now
open for the competition, which is then in stage `open`.

Otherwise nothing changes, and the reply says why:

- **No such competition:** the value is not a valid id, is out of range, or is
  the id of no competition. Picking a suggestion always sends a valid id; an id
  typed by hand works too, a competition's name does not.
- **No trophy that takes nominations:** none is scoped to the competition's
  group or that group's league.
- **Already opened:** the competition has a stage, whichever it is.
- **No played match:** nominations are about what happened in matches.
- **Already awarded:** a trophy that takes nominations has been awarded for the
  competition.

## Decided seasons

Unlike [opening automatically](../nominations.md#opening-automatically), the
command accepts a competition whose
[deciding matches](../nominations.md#grace-period) are already played. It
opens as `open`, and the stage check the command then runs starts a normal
[grace period](../nominations.md#grace-period) at once, so nominations stay
possible for the configured number of hours. The nominations channel then gets
a single [announcement](../nominations.md#announcements) with the deadline.
