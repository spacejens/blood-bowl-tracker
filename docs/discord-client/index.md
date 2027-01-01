# discord-client

`packages/discord-client` is a NestJS module wrapping discord.js: connecting
to Discord, registering slash commands, dispatching slash commands and
message components to their handlers, and posting messages. Its consumer is
`apps/discord-bot` (see [discord-bot](../discord-bot/index.md)); the CLI tools
use only its REST factory, through
[production-access](../production-access/index.md).

## The interaction-handled hook

The package reports every interaction it has handled to registered listeners,
as plain data, after the interaction has already been replied to. It does not
record anything itself: `apps/discord-bot` decides what to do with each event,
and today records it through [discord-bot-usage](../discord-bot-usage/index.md).

## The bot's own identity

`BotIdentityService.userId()` returns the bot's own Discord user id, for what
the bot does in its own name. The id is known once the gateway connection is
ready; before that the call throws.

## Other users' names

`UserDisplayNameService.displayName(userId, guildId)` returns the name Discord
shows for a user: their display name in the guild, or their global display name
or username when `guildId` is `null` or they are not a member. It fetches one
member or user through the gateway client, which needs no privileged intent.
Any other failure is passed to the caller.

## Commands that act as their invoker

A command normally reads only its options, so that `/debuginteractions` can run
a recorded one again. A command that acts in the name of the user who ran it, or
on what that user may do, sets `actsAsInvoker` on its `SlashCommandDefinition`.
It may then read the interaction's user and member, and `/debuginteractions`
refuses to run it again.

## Private handlers

A button or select-menu handler that acts on a secret choice of the user, such
as a vote, is registered with `{ isPrivate: true }`. For such a handler:

- its replies get no "Share publicly" button and no share prompt;
- interaction-handled listeners get its matched prefix with no parameters, so
  neither the rest of the customId nor the selected values are recorded, and
  the "Handled" log line names only the prefix;
- a failure is reported to the listeners with a fixed message instead of the
  error's own, which may hold the choice. The error itself is still logged;
- `DiscordClientService.isPrivateComponent(customId)` is true, and
  `/debuginteractions` refuses to run it again.

It may read the interaction's user.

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
its own through `sendMessage`, `sendMessageOverRest` or
`ChannelMessageService` are not interaction replies and are public.

## Slow replies

Discord rejects a first answer that arrives more than about 3 seconds after a
command or click. `AutoDeferralService` defers a slow handler's reply, so a
handler that does not acknowledge the interaction itself needs nothing of its
own to stay within that window, as long as the deferral succeeds:

- A handler that finishes within 1.5 seconds is answered with a direct reply.
- A slower one has its reply deferred, privately, at that point. Discord shows
  its "thinking" state, and the handler's result is edited in when it is ready.
  A deferral that fails is logged as a warning, and a direct reply is tried.
  If it failed because the interaction was already acknowledged (a retried
  deferral that Discord had accepted), the result is edited in instead.
- A handler that was deferred this way and has not finished 15 seconds after it
  started is given up on: the reply becomes "That took too long, please try
  again." and the interaction is reported as a failure. The handler itself is
  not stopped; what it comes to later is only logged.

This covers buttons, select menus and slash commands. Autocomplete is left out,
since Discord offers no way to defer it.

An interaction can be acknowledged only once, so code that does it itself has to
say so:

- A command that writes, or that is known to be slow, must set
  `deferEphemeral`. It is deferred before it starts, can show a
  `deferredMessage`, and has no time limit, which could otherwise report a
  failure for a write that succeeds.
- A component handler that finds out while running that it is about to be slow
  calls `CommandDeferralService.defer` on the real interaction. That claims the
  interaction from the auto-deferral, which ends the time limit, and defers it
  unless that has already happened. If the time limit has passed, it throws, so
  that the slow work does not start after the user was told to try again.
- A component handler that calls `deferReply` or `deferUpdate` directly, before
  it waits for anything else, is registered with `{ acknowledgesItself: true }`,
  which turns auto-deferral off for it. The share button below is one.

## Sharing a reply publicly

`InteractionReplyShapeService` appends a "Share publicly" button, in its own
action row after the reply's own rows, to every reply and every edit of a
deferred reply, progress edits included. That covers command, button and
select-menu replies, the access-denied refusal and the generic failure reply.
The button is left off:

- on every reply of a [private handler](#private-handlers);
- in a direct message, where there is no one to share with;
- on a reply that already has five action rows, Discord's limit, where a
  share prompt is offered instead (below);
- when the interaction's member permissions show the user cannot post in the
  channel (`SendMessages`, or `SendMessagesInThreads` in a thread); when
  Discord sent no member permissions it is offered, and the click re-checks;
- on the reply to a click of the share button itself.

The deferred placeholder a `deferEphemeral` command shows before its first
progress update, the expired-reply channel fallback and the bot's own posts
(`sendMessage`, `sendMessageOverRest`, `ChannelMessageService`) get no button.

A click is handled by `ShareReplyService`, which the dispatcher registers on
the reserved customId `discord-client:share-publicly` before any host
handler, so it is answered and reported to interaction-handled listeners like
any other button. It re-checks that the user may post in the channel, then
that the bot may, and posts the private message's text, embeds and
components, minus the share button, as a normal bot message. The text starts
with a line naming the sharer with a mention (`Shared by <@id>`), with all
mentions suppressed so nobody is notified. Other buttons and menus on the post
keep working; their clicks are answered privately to whoever clicked.

Once the checks pass, the click is acknowledged straight away, before the post
is sent, so a slow post cannot outlast Discord's three seconds for answering.
When the post has gone out, the private reply is deleted: the public post is
the confirmation. A private reply a command edited while the post was being
sent (a progress message becoming its result) is left in place, so the new
version is not lost unseen. If Discord refuses the post after the
acknowledgement, or the post fails in any other way, the user gets a new
private message saying so, and the private reply stays. The message says
whether nothing was posted (Discord answered with an error) or the outcome is
unknown (such as a lost response), and the failure is logged; the dispatcher's
generic failure reply is not used, since it would overwrite the private reply. A command that shows progress edits its reply again
later, and those edits bring the button back.

The handler also remembers the private messages it has shared, each as of its
last edit (the most recent thousand completed shares, in memory, so the record
is lost when the bot restarts; a share still being sent is never dropped from
it), and refuses a repeat click on the same version with a private
explanation, so two quick clicks do not post twice. A message a command has
since edited, such as progress that became a result, can be shared again. A
post that Discord rejected with an error response drops its record, so the
user can try again; any other failure, such as a lost response, keeps it,
because the post may have gone out.

A reply with all five rows used, such as the competition deepdive's five
dropdowns, has no room for the button. The dispatcher then sends a second
private message after the reply, "Share the reply above with the channel?",
carrying the same button (`ShareReplyService.offerPrompt`). Its customId is
the reserved one followed by `:` and a random key, which the bot maps to the
reply that was just sent. Clicking it shares that reply exactly as above and
deletes both private messages. Up to 200 prompts are held, in memory, so a
prompt stops working when the bot restarts or after 200 newer ones, and the
click then gets a private explanation. A failure to send the prompt is
ignored, since the reply itself has already gone out. Progress edits of a
reply (`ReplyProgressService`) get no prompt.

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

## Posting, editing and deleting channel messages

`ChannelMessageService` is for a message the bot keeps track of so it can
edit or take down later, such as an announcement that is replaced whenever what
it announces changes. `postMessage(channelId, body, options?)` posts a raw message
body and resolves to the posted message's id. `options.photo` (a file name and
its bytes) is uploaded as the message's only file, which a Components V2 body
shows as `attachment://<name>`. `editMessage(location, body)` replaces a
message's body; `location` is a `channelId` and a `messageId`, plus the
`postId` for a further message in a forum or media post (not needed for the
post's first message, and ignored in any other channel). It resolves `false`
when the message, or the post it is in, no longer exists.
`deleteMessage(channelId, messageId, postId?)` deletes a message. A message
that no longer exists, for example because someone deleted it by hand, counts
as deleted. Any other failure from either is passed to the caller.

The channel may be a text channel or a forum or media channel. The service
asks Discord for the channel's type (`GET /channels/{id}`) once per channel,
cached together with the guild id, before its first post, edit, delete or read
in it, text channels included. `findChannel(channelId)` exposes that cached
answer, the guild id and whether the channel holds posts, so a caller can tell
how to link to a message; `findGuildId` returns just the guild id from the same
cache. In a forum or media channel `postMessage`
starts a new post titled `options.title` (required there, ignored elsewhere,
cut to Discord's 100-character limit) and resolves to the post's id, which is
its thread's id and its starter message's id. With `options.postId` naming an
existing post, `postMessage` instead adds the message to that post and resolves
to the message's own id. `deleteMessage` deletes the whole post when given its
first message, and only the one message when `postId` names a post that the
message is a further message of. `readPhoto` reads the starter message from the
post's thread. A post that no longer exists ("Unknown Channel") counts as
deleted and as having no photo. An archived post is opened again before a
message in it is edited, or a further message in it is deleted.
In a forum, deleting a post needs **Manage Threads**, and starting one needs
**Send Messages** (shown as **Create Posts**). Adding a further message to a
post needs **Send Messages in Threads** (shown as **Send Messages in Posts**).

`readPhoto(channelId, messageId)` downloads the first image of a message, so
a replacement message can upload the same photo again. Discord lists no
attachments on a Components V2 message: a photo uploaded with one is only in
its media gallery, so the image is taken from an image attachment or, failing
that, from the first image in a media gallery, however deeply nested in the
message's components. A gallery item counts as an image by its content type
or, when Discord gives none, by a `.png`, `.jpg`, `.jpeg`, `.gif` or `.webp`
ending on its URL path. A gallery photo is named after the last segment of its
URL, decoded, or `photo.<subtype>` when that segment has no file extension.
It resolves `undefined` when
the message no longer exists or has no image; any other Discord error, or a
download that fails, is passed to the caller. Reading a message needs **Read
Message History** in its channel.

All of these go through Discord's REST API with one client per service, built
by `DiscordRestFactoryService` (see [Building a REST client](#building-a-rest-client)),
so they share its rate-limit tracking and never need the gateway session.
Unlike `sendMessage`, the body is the raw REST shape, which is what a
Components V2 message is written in.

`findGuildId(channelId)` resolves the id of the guild a channel belongs to,
for building a message link, or `undefined` for a channel outside any guild.
It asks Discord once per channel and remembers a successful answer for as
long as the bot runs; a failure is passed to the caller and not remembered,
so the next call asks again.

## Checking a channel's setup

`ChannelSetupCheckService.check(channelId, required)` tells whether the bot
can post in a configured channel. It resolves to one of:

- `ok`, with a label for the channel's type, such as `text channel`;
- `not-found`: Discord knows no such channel, the bot cannot see it, or the
  id is not a valid channel id;
- `unsupported-type`: the channel is not a text, announcement, forum or
  media channel, with a label for its type (`channel of unknown type <n>` when the type has
  no label of its own);
- `missing-permissions`: the bot lacks some of the required permissions in
  the channel, with their names.

The caller passes the permissions it needs twice over: once for a text or
announcement channel and once for a forum or media channel, each as a flag
and the name to report it by. This keeps the package free of any knowledge of
what the channel is for. The bot's permissions are worked out from its own
member in the channel's guild, channel overrides included. Any other failure
is passed to the caller.

The check reads through the gateway session, so it only works on the active
machine after `connect()`. It shares the one discord.js `Client` with
`DiscordClientService`: the module builds it with `createGatewayClient()`
and provides it under `DISCORD_GATEWAY_CLIENT`.

## Building a REST client

`DiscordRestFactoryService.create(token)` is the only place a discord.js
`REST` client is built, both for the bot (`ChannelMessageService`,
`sendMessageOverRest`) and for the CLI tools, through
[production-access](../production-access/index.md)'s `DiscordRestService`.
Every client targets API v10, sends its requests through Node's global
`fetch`, and aborts and retries (3 times by default) an attempt whose
response headers take longer than 30 seconds. Reading the response body is
not bounded by that timeout. `fetch` reports a reset connection
inside the `cause` of its error, which discord.js's retry check does not
read, so the factory rethrows a reset as an `ECONNRESET` error and discord.js
retries it. Each call builds a new client, so a caller that
wants discord.js's rate-limit tracking to span several requests keeps the
client it got, as `ChannelMessageService` does.

`DiscordRestFactoryModule` provides the factory alone, with no bot token or
gateway client, so a CLI can import it without `DiscordClientModule`, which
imports it too.

## Rules

- **No database or business-logic dependency.** Its workspace dependencies
  are `packages/domain-enums`, for the interaction kind and outcome types
  (constants and types only), and `packages/logging`. Keeping the usage
  wiring in the app is what keeps this transport package free of any database
  dependency.
- **Transport, kept separate.** It holds reusable Discord client lifecycle
  plumbing, deliberately separate from the business logic built on it (see
  [Key decisions](../architecture.md#key-decisions)).
- **Shared with the CLI tools only through the REST factory.**
  [production-access](../production-access/index.md) imports
  `DiscordRestFactoryModule` so the CLIs build their Discord REST client the
  same way the bot does; nothing else in this package is meant for tools.

## Development

```bash
pnpm --filter @blood-bowl-tracker/discord-client run test    # unit tests with coverage
pnpm --filter @blood-bowl-tracker/discord-client run verify  # build + lint + typecheck + format + test
```
