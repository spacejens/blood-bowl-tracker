# TP notification feed

Blood Bowl leagues that run on [tourplay.net](https://tourplay.net) ("[TP](../glossary.md#tp)")
post their own notifications into a Discord channel through TP's Discord
integration. The bot can watch that channel, parse those notifications, and
echo a one-line interpretation of each into the bot's debug channel, so a
maintainer can confirm by eye that they are being read correctly, and import
what each one is about (see [What is imported](#what-is-imported)).

Every notification the bot fully and successfully handles also gets a ✔️
reaction in the source channel. A notification the bot recognises but
deliberately ignores gets a ✖️ instead, to show that nothing was done with it.
A message that is not a TP notification at all, such as a human post, gets a
❔ instead.
A message without the checkmark was never fully handled: the bot was down when
it arrived, posting its interpretation (or the line saying its import was
skipped) to the debug channel failed, its import had a real failure (see [What
is imported](#what-is-imported)), TP scraping was disabled so it was not
imported (see [When parts of the feed are
off](#when-parts-of-the-feed-are-off)), or the notification was not understood
at all (reported as unrecognised — see below). Unrecognised notifications
never get the checkmark, even when their debug-channel notice posts
successfully.

## What is parsed

Nine notification kinds are recognised and interpreted:

- Match scheduled, e.g.
  `Match scheduled: A (Human, Ann) vs B (Skaven, Bo), Monday, November 23, 2026 · 5:00:00 PM (UTC +1)`;
  the time is TP's own text, echoed as it is
- Start of match, e.g. `Match started: A (Human, Ann) vs B (Skaven, Bo)`
- End of match (draw and win, with the score), e.g.
  `Match ended: A (Human, Ann) won 2-1 vs B (Skaven, Bo)` or
  `Match ended: A (Human, Ann) drew 1-1 vs B (Skaven, Bo)` (home team first for a draw)
- New skill/characteristic gained by a player
- Player hired (including `Hired Journeyman`, a player created during a match by a special rule and then kept, handled identically; the special rules themselves are not modelled)
- Player fired
- Player temporarily retired
- Competition trophy announcement (`:trophy:  Award <trophy>!`)
- Competition news post (`:loudspeaker:  <headline>`)

The match lines show each team's race and coach in parentheses, as TP's
notification gives them.

Two more are recognised and deliberately ignored, because they are out of
scope or there is nothing to import from them: registration-confirmed
notifications, which only name the competition and the registered coach, while
TP still hides the registered teams and the competition's start date is not yet
known; and the in-match event notifications (touchdown, casualty, MVP, foul,
and so on) that all share a generic `Match Event` embed author.

Every notification is classified and parsed by the shared
[parse-tp-feed](../parse-tp-feed/index.md) package, which also logs the
warnings described below; the bot maps each Discord message to the
package's input and handles the result. The
[import-manual-planner-cli](../import-manual-planner-cli/index.md) reads the
channel's past notifications with the same package, so it reads them the
same way. The feed echoes a new skill/characteristic
notification whenever its player, team, roster link and value are present,
even if TP worded the value in a way the package does not understand.
To read the advancement reports already in the channel, see
[Reading the TP feed history](../import-manual-planner-cli/index.md#reading-the-tp-feed-history).

Anything else posted by a webhook with an embed in the source channel logs a
warning naming the message id and a short excerpt of the embed, and so does
any recognised notification whose fields do not parse. Both cases also post a
short `Unrecognized TP notification` line, linking back to the original
message, into the debug channel — TP can change its message format without
notice, and this is how that drift becomes visible without anyone watching
the server log. The log warning carries the detail; the debug post is the
heads-up that there is detail worth reading.

## What is imported

Each interpreted notification also triggers an import, through the same
in-process import code [`/importtp`](slash-commands/import-tp.md) uses:

| Notification                                                       | Import                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Match scheduled                                                    | the match, as `/importtp` imports a match page: both teams, the competition, and the match, stored as planned while it is not played                                                                                                                                                                                              |
| End of match                                                       | the match, as `/importtp` imports a match page                                                                                                                                                                                                                                                                                    |
| Start of match                                                     | both participating teams (not the match itself)                                                                                                                                                                                                                                                                                   |
| New skill/characteristic, player hired, fired, temporarily retired | the affected team, from its roster page link                                                                                                                                                                                                                                                                                      |
| Competition trophy announcement                                    | the whole competition, as `/importtp` imports its scores page: every completed match, its planned matches, TP's awards, and the trophies TP does not record                                                                                                                                                                       |
| Competition news post                                              | the competition, its registered teams and their players and its planned matches, as `/importtp` imports a competition page, but only until it has teams: nothing when the competition was already imported with its teams. Fixtures drawn after the post's import arrive only via a manual `/importtp` or the trophy announcement |

A finished import can also
[open its competition for nominations](nominations.md#opening-automatically)
and lead to [nominations by the bot](nominations.md#nominations-by-the-bot).

A match-scheduled import takes the scheduled date from TP's match data, not
from the notification, so a notification handled late still stores the
current date. A match TP already shows as played is imported as played. The
match is stored under its TP match id, so a match already planned by a
competition import is updated rather than duplicated, and an end-of-match
import completes it. That covers playoff and qualifier matches too. When
the bot cannot tell which playoff stage a match is, it does not store the
match, and the import counts as failed: its line in the debug channel names
the match and says why the stage could not be told, and the notification gets
no ✔️ reaction. The same goes for the planned matches a competition import
meets.

A team import records each player's current status, so the import triggered
by a player-temporarily-retired notification records that player as
temporarily retired, and a later import records them as active again once
TP lists them as back. The import after a player-fired notification no longer
finds that player on the roster, so it records them as retired (unless
already dead; see
[Player status](../import-tp/player-import.md#player-status)).

A trophy announcement is only a signal. It imports all of the competition's
awards, not just the trophy it names. TP posts one per trophy, all at once.
While one is still waiting to start, further announcements for the same
competition are merged into it, so announcements arriving together run one
import. That merge only covers the time an announcement spends queued plus
the delay before its import starts: an announcement arriving after that
starts a further import, which merges any later ones the same way. When that
import fails, its failure is posted to the debug channel once, not once per
merged announcement, though none of the merged announcements gets the ✔️
reaction. Each import is a full, paced backfill of the competition.

A news post is a signal too, but only for a competition not yet imported
with its teams: its import first looks the competition's slug up in the
database and does nothing, without contacting TP, when it is stored and the
competition has teams, so general news about a running competition never
triggers a heavy import. A competition whose slug is stored but that has no
teams yet is still imported. The slug is stored as an external id:
competitions imported before that gain it when `tools/import-tp` runs, and
until then the first news post for such a competition imports it once more.
A competition without teams is imported with its registered teams before any match
is played, with no start date until its first match is imported. When TP
lists no registered teams yet, the import is deferred, not failed: the post
still gets the ✔️ reaction, and a later notification can import it. News
posts for one competition that arrive together are merged into one import,
as trophy announcements are (but never with a trophy announcement).

When a news post's import is skipped, for either reason, the debug channel
gets one more line that names the competition, says why and links to the post:

- `TP import of competition <slug> skipped. Already imported: nothing to do — <link>`
- `TP import of competition <slug> skipped. Deferred: no teams are registered yet — <link>`

A skip is not a failure, so the post still gets the ✔️ reaction, unless
posting this line fails. News posts merged into one import get the line once,
and each of them gets the ✔️ reaction.

Ignored and unrecognised notifications import nothing.

Imports run one at a time, in the order the notifications arrived, each
after a delay of about a second — TP can post a notification a moment
before its own page reflects it, and spacing the requests keeps them paced
like a person browsing rather than a burst hitting TP and the database at
once. A failed import never holds up the ones behind it (an import waiting
out a TP block does; see below).

Only real problems count as a failed import:

- a match that has not finished yet is expected when a match is scheduled or
  starts and is not a failure there — but an end-of-match notification whose
  match TP still reports as not completed is;
- a notification whose link is not the expected TP match, roster or
  competition page is;
- an import that ran but reported errors in any stage (the same
  "completed with errors" `/importtp` shows) is, and its errors are listed.

A match-end notification can occasionally arrive before TP serves the
completed match. That is reported as a failure in the debug channel, with no
✔️ reaction; running `/importtp` on the match link afterwards fixes it.

A failed import is always logged. An import that throws unexpectedly is logged
as an error with its stack trace when it has one, and otherwise with its error
detail; a failure the import reported itself (a
failed or partly failed import, a link to the wrong kind of page, or TP still
blocking requests) is logged as a warning listing its errors. It is also
posted to the debug channel as a short `TP import …` line
keeping the notification's link, followed by one line per error. A post is
limited to Discord's 2000 characters: when the errors do not all fit, it lists
the first ones that do and ends with a line saying how many more were left
out, such as "…and 12 more errors not shown."; when the first error is itself
too long for the post, it is cut short and the note still says how many more
were left out.

### When TP blocks requests

TP answers a client it is blocking with 403 "Access denied" (any 403
counts; the body is not inspected). The first refused request stops that
import at once (see
[import-tp-server's Failures](../import-tp-server/index.md#failures)), and for a
back-off period — 5 minutes, growing to 15 minutes and then 1 hour while
TP keeps refusing — the bot sends TP nothing at all (see
[scrape-tp](../scrape-tp/index.md#what-a-request-does)). The feed does not
drop such an import: it waits until the back-off ends and runs it again, up
to three times, and the imports queued behind it wait too. Only a retry TP
itself refuses counts toward the three; one the bot turned away without
contacting TP, because the back-off had been extended meanwhile, does not.

TP can also answer 429 Too Many Requests. `scrape-tp` handles that on its
own, pausing all TP traffic and repeating the request (see
[scrape-tp](../scrape-tp/index.md#what-a-request-does)); the import just
takes longer. Only when TP still answers one request 429 after five such
retries does the import stop, with a `TpRateLimitedError` the feed treats
exactly like a block: it waits until its `retryAt`, retries, counts the
retry toward the three, and its debug-channel notice says HTTP 429 instead
of 403. Sustained 429s can stall the queue far longer than a 403 block: an
import can wait out several long pauses on each attempt before giving up,
and the imports behind it wait too. `/importtp` likewise replies as for a
block, naming HTTP 429.

A retry redoes a competition's backfill only when the block interrupted
one. For a match import, that means the import had just created the
competition and TP blocked it while backfilling the competition's teams and
matches; the competition then already exists, so without being forced the
retry would skip the backfill and leave it partial. Once forced, every later
retry of that import forces it too. A block met anywhere else — the
import's first requests, a team, or a match's teams — retries the import as
it was. A trophy announcement's competition import backfills every match
on every run anyway.

The debug channel gets one line when TP starts blocking, saying until when
imports are paused, and one when an import next gets through — not a
failure line per import. An import TP is still blocking after its third
retry is given up and reported as a failed import like any other; running
`/importtp` on its link later brings it in. From then until an import gets
through again, the imports behind it do not wait: one that starts before
the back-off ends fails at once without contacting TP, and one TP still
refuses after it is not retried. Each is reported as a failure line like
any other, so the debug channel lists every import to re-run; the line for
an import skipped this way says it was skipped because TP is blocking
requests and an earlier import gave up, rather than that it gave up after
retries of its own.

The queue is held in memory only. A deploy or restart lets the running
import finish first, waiting up to 270 seconds (see
[Restarts while TP imports run](production-topology.md#restarts-while-tp-imports-run)).
If it is still running then, it is reported as a failure line saying the
import was interrupted by a restart. Imports waiting behind it, and
notifications arriving while the bot waits, are not run and are reported
as failure lines saying the bot restarted before they ran. The bot gives
these failure lines, and those of an import that finished during the wait,
a few seconds to be posted before it disconnects from Discord. None of these
gets a ✔️ reaction, so after a restart an admin re-runs `/importtp` on the
link of every notification with no reaction from the bot. A crash drops waiting imports with
no failure line at all.

## When parts of the feed are off

With no source channel configured, the bot does not listen for TP
notifications at all and the feature is entirely off.

While the bot's TP scraping switch is off, the bot still listens, parses
notifications and echoes its interpretation to the debug channel, but imports
nothing and sends no request to TP. Those notifications get no ✔️ reaction,
since they were not imported; once scraping is back on, running `/importtp`
on the link of each notification with no reaction from the bot brings them
in. For a start-of-match notification this also imports the match itself, as
planned while TP records no result for it.

Setting the feed up (the channel variables, the bot's channel permissions and
the Discord application's Message Content Intent) is covered in
[TP notification feed setup](tp-feed-setup.md).
