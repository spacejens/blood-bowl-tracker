# Recording lasting reductions

How a fill or a repair records a player's lasting stat reductions, and which
repairs the generator lists.
[Filling in missing players](filling-missing-players.md) describes the fills.

## How the counts are derived

A fill records the player's lasting stat reductions, the counts the player
deepdive shows under "Lasting injuries" (`AV -1`). They are not authored. For
each characteristic, the server takes his characteristic increases on it and
subtracts how many steps better than the position's start value the value is
(a worse value counts as negative steps), never going below 0. The start
value is the one of his era's rules set the deepdive compares against. So a
value one worse than the start value with no increase is one reduction, and a
value equal to it with one increase is also one: an increase undone by a
reduction. AG and PA are better when lower in a target-number format, every
other characteristic when higher. A characteristic with no start value, and
PA under a rules set without Passing, records none. The counts follow the
same identity the TP import uses between a player's increases and his
reductions when it derives them (increases = better-side gap + reduction).
Unlike that derivation, a reduction that cancels an increase is recorded,
because the increases come from the player's stored advancements. A TP roster
that lists its players' characteristic modifiers needs no derivation: the
import stores its counts as they are. A fill never lowers a stored count: for
each characteristic it writes the higher of the stored and the derived one.
Niggling injuries and missing the next game are not recorded.

## Repairing players filled earlier

Players filled before fills recorded their reductions get them through the
`lastingInjuryRepairs` section:

```jsonc
lastingInjuryRepairs: [{ player: { system: "tourplay.net", id: "586220" } }]
```

An entry names one TP player and carries no counts: the server derives them
from his stored characteristics and increases as above, and writes only the
five reduction counts. The importer skips an entry whose player does not
resolve. The server refuses, with an import error, a player who is not a TP
player, is a star player or is still missing data (fill him in
instead). The server writes nothing for a player who already has a reduction
stored, or whose stored line does not show a reduction (it healed, it was
absorbed by a limit, the position has no start value, or the stored line is
out of date). Applying the same entry again changes nothing.

A player complete in production may still be incomplete on a database built
from scratch, when his data came from a source the scratch import lacks; his
repair then stops the batch. The usual cause is the roster copy the TP
import sends, which may no longer list him (see [Roster copies the import
sends](roster-snapshot-evidence.md#roster-copies-the-import-sends)). A
repair of such a player goes with a fill of him in the same batch, which
runs first, as batch 009 does for four players.

## Which repairs the generator lists

`generate-incomplete-player-fills` lists every non-star TP player who is no
longer incomplete, has a stat reduction recorded in a match and has no
reduction stored, and whose stored line shows a reduction the server would
record. It reads his stored line, his active characteristic increases and
the rules set the server compares against, and derives his counts the same
way the server does (a spec runs the derivation side by side). A player whose
reduction healed, was absorbed by a limit, has no start value to compare
against, or whose stored line is out of date is left out, since his entry
would change nothing; the report counts him under
`lastingInjuryRepairsNothingToRecord`.

The generator then keeps only the repairs a database built from scratch can
apply. A player is kept when an earlier batch fills him (a batch directory
named before the one `--out` writes into, or every batch when `--out` is
elsewhere or absent), when the same run fills him, or when at least one roster
group lists him and every roster group listing him lists him in the copy the
TP import sends (none lists him only in a copy it does not send, or in a group
whose sent copy is unknown).
A player no downloaded match or roster file shows is kept too: a scratch
build never creates him, and the importer skips an entry whose player does
not resolve. That rule holds only when `read-tp-roster-snapshots` could read
every file: a file listed under its `unreadable` may show players the
evidence lacks, so while any is listed such a player is left out. The others, players the downloads show but leave incomplete,
are left out and listed under `lastingInjuryRepairsScratchIncomplete`, with
their count and TP ids. To keep one's repair, add a fill of him to the
batch from production data, as batch 009 does for four players. Repairs
therefore need `--snapshots`: a run that finds a repair to list without it
stops with an error. The full import stays the final check (see
[Applying batches](batch-commands.md#operating-procedure)).
