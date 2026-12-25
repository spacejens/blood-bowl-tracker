# `/onthisdate`

`/onthisdate` reports what happened on one calendar date across every
recorded year, and which matches are scheduled for it — see
[On this date](../../insights/on-this-date.md) for the underlying date and
scoping rules.

## Arguments

The command takes one optional string argument, `date`, in `MM-DD` form,
defaulting to today. A value that is not a real calendar date — the wrong
shape, a month past December, or an impossibility such as `02-30` — is
rejected with a message rather than silently treated as today, because a
coach who named a date deserves to know their input was not understood.

The command also takes the same four scope options `/insights` describes —
`league`, `era`, `competition` and `match-category` — with the same
autocomplete, mutual exclusivity, and not-found replies. See
[`/insights`](insights.md) for the details: `/onthisdate` uses the literal
same option definitions and the same resolution code, so the two commands
cannot drift apart.

With no scope option, `/onthisdate` covers the
[default league](insights.md#default-league) when one is configured, exactly
like `/insights`, and **All leagues** in `league` covers every league.

## The reply

The reply is private, visible only to whoever ran the command or clicked the
button that opened it. In a server channel, the reply has a Share publicly
button that posts it to the channel (see [Slash
commands](../index.md#slash-commands)). One embed, titled with the named date
and followed by the scope the same way
[other non-toplist insights](insights.md#titles) are, carries the matches
scheduled for the date, the match count, the event breakdown, and the list of
players who died on the date with who killed them. Every identifiable player
or team on the scheduled match and death rows gets its own drill-down button
into [`/deepdive`](deepdive.md), subject to the usual button cap and dropdown
fallback.

The scheduled matches come first and take at most 2000 characters, so they
cannot crowd out the rest; matches that do not fit are counted in a closing
"…and N more not shown." line. Without scheduled matches the section is left
out.

A date on which nothing was ever played shows only its scheduled matches, or a
short message when it has none of those either. A database timeout falls back
to a plain message with no embed.

## Random insights

The same insight, always resolved against today's date, is one of the facts
the scheduled random-insights poster can pick — see
[`/insights`](insights.md).

## Reaching a specific date from a toplist

`/insights`'s `date.toplist.matches.ascending`/`descending` facts also open
this command: each ranked date gets a button that runs `/onthisdate` for that
date, carrying forward whatever scope the toplist itself was viewed under.
See [`/insights`](insights.md) for those facts.
