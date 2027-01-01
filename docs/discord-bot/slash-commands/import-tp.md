# `/importtp`

`/importtp` imports whatever [TP](../../glossary.md#tp) (tourplay.net) page a
URL points to, right away: a competition with its registered teams and trophy
awards; one match (played or not) with its teams and competition; one team
roster; or TP's official team list. It lets a league administrator pull in TP
data without waiting for automatic imports, and recover when those missed
something. A finished import can also
[open its competition for nominations](../nominations.md#opening-automatically)
and lead to [nominations by the bot](../nominations.md#nominations-by-the-bot).

Access is limited to the league-administrator role: where the deployment
sets `ADMIN_COMMAND_DISCORD_ROLE_ID` to a Discord server role id, only members
holding that role can run it — anyone else gets a private "you don't have
permission to use this command" reply, as does anyone running it in a direct
message with the bot. Where that variable is unset, the command is open to
everyone who can see it. This role is separate from the `debug` role that
gates the maintainer commands.

Where the deployment sets `TP_SCRAPING_ENABLED` to `false`, the command is
still listed, but every run gets a private reply that TP scraping is
disabled, and nothing is fetched from TP or imported. The underway text
(see "The reply") is shown first and replaced at once by that reply.

## Arguments

- `url` — required. The TP page to import. It must be under the configured
  `TP_FRONTEND_BASE_URL` (normally `https://tourplay.net/en/blood-bowl/`):
  a competition page (`<base><tournament>`, or any page under it such as
  `<base><tournament>/news`), a competition's scores page
  (`<base><tournament>/scores`), a match page
  (`<base><tournament>/match/<id>`), a team roster page
  (`<base>roster/<id>`; each `<id>` is either a numeric id or a UUID, with or
  without hyphens) or the official teams page (`<base>teams`). Anything else
  gets a private error saying so, and nothing is imported; that error replaces
  the underway text at once.
- `era` — optional. The era to import under, by name. Omitted, it is
  resolved automatically: a team from its race's one ongoing era, a match
  from its home team, and a competition from the one era its registered
  teams resolve to. A competition whose teams resolve to different eras, or
  to none, is not imported — re-run with `era` to force it through. The
  official team list has no era and ignores this argument.

The official teams page always imports every rules set TP has.

A competition imported for the first time — by its competition page, or as
a side effect of importing one of its matches — also has every completed
match TP already records for it imported; a match import that creates its
competition imports the competition's registered teams too. To backfill all
the completed matches of a competition that was already imported, give its
scores page URL: that always runs the full match backfill. Once TP lists a winner
for a competition's awards (it is finished), the import also awards the trophies TP
does not record itself, and only then sets the competition's end date. This
applies to a competition page import and to a match import that creates the
competition.

Every competition import also stores the competition's planned matches:
matches not played yet, playoff matches included, with their scheduled date
when TP has one. Importing the competition again picks up new and
rescheduled ones and
changed teams, imports those that have been played since, and removes those TP
no longer lists, so they stop showing as upcoming. A match import does this
only when it creates the competition.

The page of a single match that is not played yet imports both teams and the
competition, and stores the match as planned, with TP's scheduled date when it
has one. Importing it again updates the date, and imports the match as played
once it has been. When the stage of a playoff match cannot be told, the match is
not stored: its teams and competition are imported, and the reply is **Failed**
with an error saying why.

## The reply

The command acknowledges at once and replies privately (ephemerally) that the
import is underway, since fetching from TP can take a long while. In a server
channel, the reply has a Share publicly button that posts it to the channel (see
[Slash commands](../index.md#slash-commands)). When the import finishes, the
result replaces that reply (or arrives as a new channel message, see below).

While a competition import runs (or a match import that backfills the
competition it just created), the reply changes to a progress text with a
line below it per stage, added as the stage starts and updated after each team
or match:

```text
The import is running. It can take a long while, because requests to TP are paced.
(the rest of the progress text)

Teams: 12/12 ✓
Matches: 3/22
```

A finished stage gets a ✓ and stays. Updates come at most about every two
seconds. A single match, team or official team list import shows only the
underway text.

The result is one embed titled after the page imported, starting with a
status:

- **Completed** — every stage succeeded.
- **Completed with errors** — the import happened, but some stage reported
  problems (a team whose coach is unknown, an award for an unlinked team,
  and so on). The imports collect such problems rather than stopping, so
  this is a normal partial success.
- **Failed** — the main thing was not imported: the competition, the match,
  the team, or every rules set of the official team list.

Below it, a line per import stage says how much it imported (a
competition's TP trophy awards are followed by an **Extra trophy awards** line
counting those awarded beyond what TP records; for a competition, match or
team, also the era used), and an **Errors** section lists
every problem reported, labelled by stage. Any backfill the import ran gets
its own lines after the import's own stages.

A **Planned matches** line, before **Matches backfill**, counts the planned
matches stored and, when there were any, those removed because TP no longer
lists them ("3 imported, 1 removed"). **Matches backfill** also appears when a
competition import completed matches that were stored as planned. For a match
import that created its competition, the backfill's own lines are the
backfilled teams, participation and trophy awards, a **Backfilled extra trophy
awards** line
counting the extra trophies awarded once the competition turned out to be
finished, the **Planned matches** and the **Matches backfill**.

When TP returned won awards, so the extra trophies were due, but the match
backfill reported errors other than failed star player hires, the **Backfilled
extra trophy awards** line instead carries one error saying the extra trophies
were skipped. Without won awards there is nothing to skip: that line shows zero
and no error. The same holds when a competition import could not look up which
planned matches have since been played, and for a competition import that ran
a match backfill, as a scores-page `/importtp` always does: when TP returned
awards and that backfill reports such errors, the competition import's own
**Extra trophy awards** line carries the skipped error.

When the errors do not all fit within Discord's embed limit, the reply lists
the first ones that do and ends with a line saying how many more were left
out, such as "…and 12 more errors not shown."; when the first error is itself
too long to fit, it is cut short and the note still says how many more were
left out.

A match or competition import ends with an **SPP adjustments** line counting
the players whose SPP total and adjustment were settled against their
imported match events (for a match that created its competition or forced a
backfill, after the backfill, so every player the backfill imported too); a
team import has none, since it settles nothing. A player whose match events
were not imported is not counted: they stay unsettled until a later import
succeeds.

If the import breaks outright instead of collecting its problems — the
database being unreachable, say — the reply is an embed titled **TP import
failed** with the **Failed** status and the error's message under
**Errors**, rather than a bare generic failure. The error is also logged on
the server. Since the command still replies normally, such a run shows as a
success in [`/debuginteractions`](debug-interactions.md); the reply itself
is what tells the admin it failed.

It uses the same import code as `tools/import-tp`'s bulk import, registered
under the same `tourplay.net` external system. See
[import-tp-server](../../import-tp-server/index.md), and its
[team import](../../import-tp-server/team-import.md#importing-a-team-live),
for what each import needs to already be in the database.

Every fetch from TP is paced, and a backfill fetches every completed match
one at a time, so an import can take longer than the 15 minutes Discord
lets the bot update its reply. The import still finishes and its data still
lands; its result is then posted as a new message in the channel the
command was run in, mentioning the admin so they are notified.

If the import is still showing progress when that happens, the progress moves
to one such channel message, kept updated, mentioning the admin. The result
then arrives as a new message mentioning the admin, and the progress message
is removed. Apart from replies a user shares with the Share publicly button,
these progress and result messages are the only public replies to an
interaction: Discord does not let the bot reply privately once the
interaction's 15 minutes are up.

Unlike the private reply, such a channel message is visible to everyone in
the channel, so it leaves out error detail, which can hold raw internal
exception text. An import that broke outright is posted there only as **TP
import failed** with the **Failed** status and a line saying the details are
in the bot's server log. An import that collected errors keeps its status and
stage rows, but its **Errors** section shows only how many errors were
reported and that the details are in the server log, which holds each
error's label and message. The error detail stays private and in the log.

Should even that post fail, the result is lost (only the failure to post it
is logged); the imported data in the database still shows what happened.

When TP is blocking the bot's requests, the import stops at the first
refused request and the result is a single line instead: TP is blocking
requests (naming the HTTP status TP answered), the import stopped and may
have imported partial data (writes made before the refused request stay),
and the time before which the bot sends TP nothing more. A block can be a
403 "Access denied" or a 429 "Too Many Requests". During a 403's back-off
(see [scrape-tp](../../scrape-tp/index.md#what-a-request-does)) the command
answers at once without contacting TP. A 429 instead pauses the import,
which waits and retries, so the command waits too; only once it gives up,
after up to five pauses (28 minutes when TP sends no `Retry-After`), does it
answer, by then possibly as a channel message.
Run it again after the time shown.

For a 403 and a given-up 429 alike, the bot logs a warning naming the URL, the
HTTP status and when TP may next be tried.

## When the bot restarts

A deploy or restart lets a running import finish first, waiting up to 270
seconds (see
[Restarts while TP imports run](../production-topology.md#restarts-while-tp-imports-run)).
While the bot waits, `/importtp` does not start new imports: it replies
privately that the bot is restarting and to run the import again in a
minute or two.

An import that finishes during the wait still has its result delivered
before the bot disconnects from Discord, a retriggered import excepted: the
reply is replaced with it as usual, or, once Discord no longer lets the
reply be updated, it is posted to the channel mentioning the admin. That
delivery is best-effort. Should it fail, the bot edits the reply once more
after the import returns, or posts to the channel when the reply has
expired and the channel was not found the first time, but without waiting
for that before disconnecting, so the result may then never arrive. A
channel post that failed while being sent is not retried, since it may
have arrived.

An import still running when the wait runs out is interrupted. Its reply is
replaced with **Interrupted**: the bot restarted before the import
finished, the data imported so far is kept, and running `/importtp` again
finishes it. For a competition or match import, the reply says to run it
with the competition's scores page URL (`<base><tournament>/scores`)
rather than the same URL: the interrupted run may already have created the
competition while still importing its completed matches, and only the
scores page backfills all the completed matches of a competition that already
exists (any other competition URL completes only those stored as planned, and
a match URL imports only its own match).
Any other import is finished by running the same URL again. Once Discord
no longer lets the reply be updated, this is posted to the channel
mentioning the admin, like a result. A retriggered import cannot be told this way: its reply normally
keeps the underway text.

## Retriggering

`/importtp` appears in [`/debuginteractions`](debug-interactions.md)' listing
like any command. Retriggering it runs the import again (checking the
clicking member against the admin role) and replies privately that the
import is underway, like the command itself. That path never falls back to
a channel message, so its underway text promises none: the result of an
import that outlasts Discord's 15 minutes never arrives, even though the
import itself runs and its data lands. A retriggered import shows no
progress lines: the underway text alone stays until the result.
