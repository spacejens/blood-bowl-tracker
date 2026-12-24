# BBL source file format: matches

The match detail pages (`m`). See [file-format.md](./file-format.md) for the
other pages.

## m pages

Note on `m` pages: `default.asp?p=m&m=<id>` is a single match's detail page.
Its two teams are read from the `<a href="default.asp?p=tm&t=<id>">` links in
the first `table.tblist tr.trborder` row's two `<td width="180">` cells (home
first, away second). Its display name is the text after the comma in the bold
header wrapping the competition link, e.g. `<b><a href="...p=ma...">Season
4</a>, 11 - 12</b>` => name `"11 - 12"`, or `..., Bierhallentodball</b>` => name
`"Bierhallentodball"` (the special cup-final label BBL uses for four-team
Ogretoberfest finals, which this project stores as one merged match — see
`MatchMergeService`). Names are not unique across matches (e.g. "Final"
recurs every season) and are never used as an external id.

### Administrative match events

Administrative match events on `m` pages: an `m` page's two label tables (an
achievement table and a "Sustained Injuries" table) plus a freeform "Match
notes" box are the only structured content. A full sweep of all match-detail
pages found that nine of TP's administrative event/consequence types have **no
structured BBL source** and are deliberately not imported: weather rolls,
inducements rolls, winnings rolls, fan factor rolls, prayers to Nuffle,
dedicated fans, secret objectives, expensive mistakes, and concessions. Where
these appear at all, they are freeform "Match notes" prose on well under 1% of
matches (most have zero occurrences), which is not a parseable field. Two facts
BBL _does_ support are imported: the `-1 PA` passing stat-loss injury (a normal
Sustained-Injuries row, handled like `-1 MA/ST/AG/AV`) and a lower-bound
journeyman-signing count (below).

### Journeyman-count lower bound

Journeyman-count lower bound: BBL delinks a journeyman player to the bare text
`journeyman` with no id, so journeymen cannot be told apart and an exact count
is impossible. A **minimum** count per team per match is derived from
casualty-consequence exclusivity — a player who receives a removal consequence
(`miss_next_game`, `niggling_injury`, any `stat_reduction_*`, `death`, or
`sent_off`) is out for the match and cannot receive a second, so every distinct
`journeyman` mention across a team's removal-consequence rows proves a distinct
journeyman was fielded. Per side: `removalCount` = number of `<br>`-separated
cell segments across that team's removal rows whose text is exactly
`journeyman` (no link); `floor` = 1 if `journeyman` appears anywhere in that
team's cells (catching achievement-row-only mentions); the emitted
`journeymenCount` is `max(floor, removalCount)`, and one `journeymen_signings`
event is emitted per side with a positive count. This is why BBL's
`journeymenCount` is a proven minimum, not TP's exact per-roster count.

### Multi-entry cells

Multi-entry cells: an event cell's `<br>`-separated segments are read one by
one — `<br>` is the only separator BBL uses between entries in a cell, so a
cell with no `<br>` is always exactly one segment. A segment is not the same
as an occurrence, though: a segment with player links yields one occurrence
per link, so a `<br>`-less cell can still produce several occurrences. A
link-less segment is classified against a closed vocabulary of plain-text
annotations (the list below), so an unlinked entry survives alongside a
linked one in the same cell and several unlinked entries stay several
occurrences.

The vocabulary, taken from a survey of every mirrored match-detail page:

| Segment text                             | Meaning                                                                                                                                                    |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fans / random event`                    | unidentified participant, kind `fans_or_random_event`                                                                                                      |
| `mercenary / fans / random event`        | unidentified participant, kind `mercenary_or_fans_or_random_event`                                                                                         |
| `mercenary / star`                       | unidentified participant, kind `mercenary_or_star`                                                                                                         |
| `journeyman`                             | unidentified participant, kind `journeyman`                                                                                                                |
| `mercenary`                              | unidentified participant, kind `mercenary`                                                                                                                 |
| `victim healed by apoth`                 | casualty prevented by an apothecary (consequence rows only)                                                                                                |
| `victim regenerated`                     | casualty prevented by regeneration (consequence rows only)                                                                                                 |
| `foul`                                   | a casualty caused by a foul whose fouler BBL does not identify (casualty action rows only) — the same construct as `foul by <player link>`, minus the link |
| `Extra shoot-out TD after tied overtime` | a known note, deliberately not an occurrence and not an error                                                                                              |

BBL's own ambiguity is preserved rather than resolved: `mercenary / star`
becomes one value meaning "a mercenary or a star player, the source does not
say which". A journeyman or mercenary is a real player BBL merely does not
index, which is why the stored field is called _unidentified_ participant kind
rather than "non-player".

`Extra shoot-out TD after tied overtime` is ignored rather than treated as an
entry, because it annotates the touchdown beside it instead of naming another
scorer — but it is worth keeping in the vocabulary rather than dropping,
because it is the only per-side signal of who won a match that was still drawn
after overtime. A shoot-out touchdown decides such a match without changing the
score the rest of the page reports, so the side whose `TD Scorers` cell carries
this note is the winner. Nothing in the model records that today; a match
decided this way is currently indistinguishable from a draw.

Two caveats for whoever picks that up. The note is rare and not reliably
present: three mirrored matches went to a shoot-out and only one of them
(`m=1892`) marks the deciding touchdown this way. And the accompanying
prose — a `colspan=3` cell reading "This match went into overtime and was
decided on a penalty shoot-out", present on all three — is not reachable from
here at all, since the row walk requires exactly three cells. Recording
shoot-out results properly therefore needs a separate pass over those
merged-cell rows, not just this annotation.

### Prevented casualties

A prevented casualty is stored as `consequence_type = 'casualty_avoided'` with
the prevented severity in `consequence_avoided_severity`, never as the severity
itself, so no casualty-suffered statistic counts it as a real casualty. It is
correlated with a causer action on exactly the same terms as a real casualty of
the same severity: when a severity group holds exactly one candidate action and
exactly one candidate consequence, the two merge into a single event — and that
merged event still records the consequence as `casualty_avoided` with the
prevented severity, not as the severity itself. When two or more consequence
candidates share a group (any mix of real and prevented — say one player killed
outright and another saved by an apothecary), attribution is ambiguous and
nothing merges: the action and each consequence are emitted as separate events,
so no occurrence is lost.
The same all-or-nothing rule covers the cross-team case peculiar to a merged
four-team match: because a consequence's candidate actions are drawn from every
team other than the acting one, two teams' actions can each be the only
plausible cause of one consequence. That contention is resolved before anything
is committed, and it likewise merges nothing — both actions and the consequence
are emitted as separate events rather than the first team in source order
silently claiming it.

### Placement validation

Placement is validated against the row's actual resolved type, not just
achievement-vs-injury: a bare `foul` is only valid in a casualty-severity
action row (`badly_hurt`, `serious_injury`, `death` — e.g. rejected in `TD
Scorers`, where it would otherwise silently turn a touchdown into a foul), and
an avoided-consequence annotation is only valid in an injury-severity
consequence row (`badly_hurt`, `serious_injury`, `death`, `miss_next_game`,
`niggling_injury`, any `stat_reduction_*` — e.g. rejected in `Sent off`, which
is a removal but not an injury and cannot sensibly be "avoided"). Anything
else in a link-less segment, any known annotation misplaced this way, and any
leftover unclassifiable text sitting alongside a player link in the same
segment, produces no occurrence for that text and is reported as a non-fatal
import error naming the match, the row and the text (the linked player's own
occurrence is still emitted). Guessing would re-introduce exactly the data
loss this handling exists to prevent if the mirror's wording ever changes.
