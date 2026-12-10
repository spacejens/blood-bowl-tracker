# discord-client

`packages/discord-client` is a NestJS module wrapping discord.js: connecting
to Discord, registering slash commands, dispatching slash commands and
message components to their handlers, and posting messages. Its one consumer
is `apps/discord-bot` (see [discord-bot](../discord-bot/index.md)).

## The interaction-handled hook

The package reports every interaction it has handled to registered listeners,
as plain data, after the interaction has already been replied to. It does not
record anything itself: `apps/discord-bot` decides what to do with each event,
and today records it through [discord-bot-usage](../discord-bot-usage/index.md).

## Reply visibility

Every reply to an interaction is ephemeral: only the user who ran the
command, clicked the button or chose from the select menu sees it. The
dispatcher enforces this in one place, `InteractionReplyShapeService.toReply`,
which adds `MessageFlags.Ephemeral` to every reply sent with
`interaction.reply` and keeps any other flag the handler set (such as
`SuppressEmbeds`). That covers command, button and select-menu replies, the
access-denied refusal and the generic failure reply, so a handler needs no
flag of its own. A deferred reply is made private when it is deferred, and
editing it keeps that.

A click on a button or select menu is answered with a new reply, never by
updating the message it is on. A click on a public message, such as a
scheduled post, is therefore answered privately to whoever clicked. The one
exception is the share button below, which takes itself off the message it
is on.

Separately, in the expired-reply fallback below, once the
interaction's token has expired the bot can no longer reply privately, so the
reply is posted to the channel, visible to everyone. Messages the bot posts on
its own through `sendMessage` or `sendMessageOverRest` are not interaction
replies and are public.

## Sharing a reply publicly

`InteractionReplyShapeService` appends a "Share publicly" button, in its own
action row after the reply's own rows, to every reply and every edit of a
deferred reply, progress edits included. That covers command, button and
select-menu replies, the access-denied refusal and the generic failure reply.
The button is left off:

- in a direct message, where there is no one to share with;
- on a reply that already has five action rows, Discord's limit;
- when the interaction's member permissions show the user cannot post in the
  channel (`SendMessages`, or `SendMessagesInThreads` in a thread); when
  Discord sent no member permissions it is offered, and the click re-checks;
- on the reply to a click of the share button itself.

The deferred placeholder a `deferEphemeral` command shows before its first
progress update, the expired-reply channel fallback and the bot's own posts
(`sendMessage`, `sendMessageOverRest`) get no button.

A click is handled by `ShareReplyService`, which the dispatcher registers on
the reserved customId `discord-client:share-publicly` before any host
handler, so it is answered and reported to interaction-handled listeners like
any other button. It re-checks that the user may post in the channel, then
that the bot may, and posts the private message's text, embeds and
components, minus the share button, as a normal bot message. The text starts
with a line naming the sharer with a mention (`Shared by <@id>`), with all
mentions suppressed so nobody is notified. Other buttons and menus on the post
keep working; their clicks are answered privately to whoever clicked. On
success only the components of the private message are updated to take the
share button off, so its text and embeds stay as they are; the public post is
the confirmation. If the message was edited while the post was being sent, it
is left as the edit made it, with its own share button. A command that shows progress edits its reply again later,
and those edits bring the button back.

Removing the button only reduces repeat clicks. The handler also remembers
the private messages it has shared, each as of its last edit (the most recent
thousand completed shares, in memory, so the record is lost when the bot
restarts; a share still being sent is never dropped from it), and refuses a repeat click on the
same version with a private explanation, so two quick clicks or a click on a
button that could not be removed do not post twice. A message a command has
since edited, such as progress that became a result, can be shared again. A
post that Discord rejected with an error response drops its record, so the
user can try again; any other failure, such as a lost response, keeps it,
because the post may have gone out.

The click has to be answered within Discord's three seconds, and the post is
sent first. If the post takes longer, or taking the button off fails, the
post is already public but the user may see a failure message or nothing, and
the button stays; clicking it again is refused as already shared.

The post is made with the bot's permissions, after checking only that the
user may send messages (or thread messages) in the channel. It does not
enforce a locked thread, the user's slowmode or other restrictions beyond
that, since the shared content is the bot's own output.

Nothing is posted, and the user gets a new private explanation instead, when
the user or the bot cannot post in the channel or when the attribution line
would push the text over Discord's 2000-character limit (text is never
truncated). A `/debuginteractions` retrigger of a recorded share click has no
message to share and answers with an explanation.

## Reply progress and the expired-reply fallback

A command whose `execute` can outlast the 15 minutes Discord honours an
interaction's token for can opt into `postToChannelWhenReplyExpires`: when
the final edit of its deferred reply fails because the token expired, the
reply is posted to the interaction's channel instead, mentioning the invoking
user.

While such a command works, it can show progress through
`ReplyProgressService.update(interaction, content)`, which edits the deferred
reply. Once the token expires, progress moves to one channel message
mentioning the user, which later updates edit. The final reply then deletes
that message and is posted as a new channel message mentioning the user, since
an edit would not notify them; if the delete fails, that is logged as a
warning and the reply is posted anyway. While progress lives in the channel
message, its updates and the final reply run strictly in order and updates
after the final reply are ignored. As long as the deferred reply is still
editable, the final reply is a plain edit that does not wait for updates
still in flight, so the command awaits its last update before returning.
Progress is best-effort: the first failure is logged as a warning and stops
further updates, and it is never thrown. On the `/debuginteractions`
retrigger's stand-in interaction, which cannot be edited, updates return
quietly without logging.

A command that has to answer before its `execute` returns can call
`ReplyProgressService.replace(interaction, reply)`. It edits the reply, or
posts it to the channel the same way once the reply has expired. That becomes
the interaction's final reply, so a later delivery of a reply to the channel
posts nothing. Should it fail in a way a retry cannot duplicate (the edit
failing other than by expiry, which a retry only repeats on the same reply,
or the channel not being found before posting), the failure is logged and
the reply is not final after all, so a later progress update, `replace` or
channel post still goes ahead. A channel post that failed while being sent
stays final, since it may have arrived.

## Rules

- **No database or business-logic dependency.** Its workspace dependencies
  are `packages/domain-enums`, for the interaction kind and outcome types
  (constants and types only), and `packages/logging`. Keeping the usage
  wiring in the app is what keeps this transport package free of any database
  dependency.
- **Transport, kept separate.** It holds reusable Discord client lifecycle
  plumbing, deliberately separate from the business logic built on it (see
  [Key decisions](../architecture.md#key-decisions)).

## Development

```bash
pnpm --filter @blood-bowl-tracker/discord-client run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/discord-client run verify  # build + lint + typecheck + format + test
```
