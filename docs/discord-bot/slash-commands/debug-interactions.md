# `/debuginteractions`

`/debuginteractions` lists the most recent bot interactions recorded in the
bot's usage data — what was triggered, when, with which parameters, and
whether the handler succeeded. It exists for
answering "it failed for me" without direct database access.

The `debug` prefix on both the name and the description marks this as
maintainer tooling rather than a regular bot feature. The prefix itself is a
visibility convention; access control is separate, and optional. Where the
deployment sets `DEBUG_COMMAND_DISCORD_ROLE_ID` to a Discord server role id, only
members holding that role can run this command — anyone else gets a private
"you don't have permission to use this command" reply, as does anyone who
runs it in a direct message with the bot, since a direct message carries no
server role to check. Where that variable is unset, the command is open to
everyone who can see it.

## Arguments

Both arguments are optional, and they combine — a user plus an outcome
narrows to that user's successes or failures alone.

- `user` — Discord's own user picker. Narrows to interactions by that
  Discord user, matched against the Discord user recorded for each
  interaction.
- `outcome` — a choice of `Success` or `Failure`, matching the recorded
  outcome.

There is no guild-scoping argument. Recorded interactions are not always
tied to a guild — a direct message belongs to none — and someone
diagnosing a report wants the full recent history wherever it happened.

## The reply

One embed, titled `Recent interactions`, listing up to the 20 most recent
matching interactions, newest first. Each row carries, in order:

- The row number (1–20, with a matching retrigger button below). The time it
  happened, as Discord's native timestamp markdown, so every viewer sees it in
  their own locale and timezone.
- Who triggered it and where: the Discord username, followed by the guild
  name and channel name (`coach42 in Test League #general`), or `a DM` in
  place of the guild name when the interaction happened outside any guild
  (`coach42 in a DM`). The channel name is omitted when the channel has none,
  which is common for DMs.
- What was triggered: the slash command as `/name`, or a component as
  `button name` or `select_menu name`, where the name is the recorded
  customId prefix.
- The recorded parameters, as `key: value` pairs in the order they were
  recorded, comma-separated in parentheses. A parameter that identifies an
  entity — most autocomplete-backed slash-command options, or a drill-down
  button or select-menu's target — is looked up and shown as that entity's
  name instead of its raw recorded id: `race: Orc`, not `race: 17`. Some
  options are always shown raw: `/nominate`'s `player`
  (`competition:player`) and `match`, `/removenomination`'s `nomination`, and
  the bounty commands' `bounty` and `paid-by-team`. The lookup is
  best-effort: a parameter with no entity behind it, a value that is not an
  id, and an entity deleted since the interaction was recorded all fall back
  to the raw recorded value. A lookup that fails (a database error, say) falls
  back the same way, and the bot logs the failure. A parameter recorded with no
  value shows as `key: <empty>`; a repeated key (a multi-select's several
  values) is repeated rather than grouped. A value longer than 100 characters
  is cut and ends in `…`; retriggering still uses the whole value. An
  interaction with no parameters gets no parentheses at all.
- The outcome, as a tick for a success or a cross for a failure, followed
  by the recorded error message when there is one — a failure is not
  guaranteed to carry one.

Twenty rows is a fixed cap, not an argument: it keeps the description
comfortably inside Discord's 4096-character embed limit in the common case.
Recorded error messages are unbounded text, though, so
a hard truncation (ending in `…`) is applied as an absolute safety net for
the rare case of very long ones — when that happens, a trailing row's
retrigger button can still exist even though its own numbered line is no
longer visible in the truncated text. When nothing matches, the reply is
the plain message `No matching interactions found.` with no embed.

## Retriggering a listed interaction

Below the embed sits one button per fetched row, labelled with that row's
number. Clicking button 3 reuses whatever row 3's recorded inputs were, to
re-run the same slash command with the same option values — including a
`user` filter recorded for `/debuginteractions` itself, so retriggering a
filtered listing reproduces the same filter rather than silently showing
everyone's history — or the same button or select-menu interaction with
the same selection.

Two things follow from how retriggering reruns the interaction:

- It adds no new row to this command's own history, so retriggering never
  pollutes the very history it reads. The retrigger button click itself is
  still recorded like any other button interaction, though, so it will
  itself show up in the next listing with its own retrigger button —
  clicking that re-runs the original retriggered interaction one level
  removed. This can't loop forever, but it's worth recognizing these rows
  for what they are.
- The reply appears in the channel where the retrigger was clicked, not the
  channel the original interaction happened in. Like every reply the bot
  gives, it is private, visible only to whoever clicked retrigger, whichever
  command, button or select menu it replays.

Retriggering a restricted command also re-checks the clicking member against
the role that command requires (`DEBUG_COMMAND_DISCORD_ROLE_ID` for the `debug`
commands, `ADMIN_COMMAND_DISCORD_ROLE_ID` for admin commands such as
[`/importtp`](import-tp.md)), the same check a direct invocation goes
through. A click by someone who does not hold that role, or a stale
retrigger button held from before the role was configured, gets the same
private "you don't have permission to use this command." reply described
above, and the command does not run.

A private button or select menu, such as the ones used to vote, is listed
with its name and outcome only: the choice made with it is never recorded, and
a failure shows a fixed message rather than the error's own. It cannot be
retriggered.

Four more things can go wrong, and all also answer with a plain ephemeral
message rather than failing:

- The recorded interaction is no longer in the database.
- The command, button or select menu has been renamed or removed since it
  was recorded, so nothing is registered to handle it any more.
- The command acts in the name of whoever runs it, so it is never run again
  from here.
- The button or select menu is a private one, so it is never run again from
  here.

An entity referenced by a recorded parameter that has since been deleted
needs no special handling here: the retriggered command answers with its
own not-found message, exactly as it would for a live invocation.

A recorded click on a reply's Share publicly button is listed as the button
`discord-client:share-publicly`. Retriggering it shares nothing: there is no
private message behind the replay, so it answers with a private explanation.

## Ephemeral by design

Every reply the bot gives to an interaction is ephemeral, visible only to
whoever ran the command or clicked (see
[Slash commands](../index.md#slash-commands)), so `debug`-prefixed commands
are private without any setting of their own. That matters here in
particular: their replies can surface another user's interaction history and
internal error messages, which should not reach a public channel by accident.
Like every private reply, they carry a Share publicly button, so a
maintainer who can post in the channel can deliberately show one there.
Apart from shared replies, the only public replies to an interaction are
[`/importtp`](import-tp.md)'s progress and result messages once its private
reply has expired; that command is admin-only wherever the deployment
configures the admin role (the [`/importtp`](import-tp.md) page covers the
unset case) and its public result leaves out error detail.
