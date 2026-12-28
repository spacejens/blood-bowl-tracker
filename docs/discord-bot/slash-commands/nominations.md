# `/nominations`

`/nominations` lists the [Season MVP nominations](../nominations.md) of one
competition. Anyone can run it, at any stage of the competition.

It takes one required option, `competition`, which suggests the competitions
that have nominations and whose name starts with the typed text, newest first,
at most 25, each with its league and dates. Removed nominations do not count and
are not listed.

## The reply

The reply is private (ephemeral) and lists the nominations oldest first. Each
shows the player with position and team, the reason, the match if any, and a
mention of the nominator, which notifies nobody. A reason is shown as written:
its markdown, links disguised by other text included, is not rendered.

A long list is split into pages of at most ten nominations, with Previous and
Next buttons. A click is answered with the page as a new private reply, read
again from the database, so it can differ from what an earlier page showed. A
page that no longer exists is answered with the nearest one that does.

When the value is not a valid competition id, or the competition has no
nominations, the reply says so. A button clicked after every nomination has
been removed says that there are none left.
