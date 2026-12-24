# Order of advancements

How a [team import](team-import.md) numbers a player's advancements, when it
confirms their order, and how it treats journeymen. See [index.md](index.md)
for the rest of the package.

TP names no order for a player's characteristic increases. Its gained skills
come in a list, and each carries its own row id. Both the live import and the
bulk `tpRosters.import` read the player's stored advancements before writing.

## The gained order

The gained skills are taken in ascending row-id order when the player has at
least two and each carries a row id no other one shares, and in TP's list
order otherwise. The row ids are a counter shared by every player, and their
order fits the SPP spent wherever that was checked (see [What the parser
extracts](../import-tp/file-format-rosters.md#what-the-parser-extracts));
TP's list order often does not. Below, "the gained order" is whichever of the two applies.

## A player with nothing stored

A player with nothing stored has no baseline, so every paid advancement (not
a starting skill or free extra) is numbered from 1: gained skills in the
gained order, then increases in MA/ST/AG/PA/AV order. When TP's SPP figures
are known, the import takes the spend as TP's total SPP less its unspent
figure and prices every assignment of those numbers with the cost model. In
the row-id order, only an assignment that keeps the new skills in that order
counts; increases have no row id, so they can take any place. One fitting
order is written confirmed. When several fit and all cost the same, the
fallback order above is written confirmed, since the choice cannot change a
cost. Otherwise (fitting orders that cost differently, none fitting, more than
six advancements to order, or missing SPP figures) the numbers are written
unconfirmed.

## Live import

In the live import, an advancement not stored before is new, since the import
runs after a match and it was taken since the last one; it comes after every
stored one, and its number counts paid advancements only. A lone new
advancement is appended at the next number and written confirmed, unless TP's
SPP figures are known and the cost model finds the spend does not allow it
there, when it is left unconfirmed. Several new ones are ordered from the
spend as above, numbered after the stored ones. Increases already stored are
resent as stored, so a confirmed order is never replaced by a guess.

One accepted limit: a roster without `attributeModifiers` hides an increase
netted against a reduction of the same characteristic. When a later roster's
modifiers reveal it, it counts as newly taken, so its order number can be
wrong.

## Bulk import

In the bulk import, only a stored paid advancement with a confirmed order is
history to keep. A bulk import of a player with one cannot tell when the rest
was taken, so it sends the gained skills at their position in the gained
order and the increases with an unknown order, all unconfirmed. It rewrites a
stored skill's unconfirmed order to that position (and an unconfirmed
increase's to unknown), while a confirmed stored order is never overwritten.
A bulk import of a player without one (nothing stored, only starting skills
or free extras, or only paid advancements of unconfirmed order) treats him as
a player with nothing stored: every paid advancement is numbered from 1 and ordered from the
spend as above, the stored unconfirmed rows rewritten with the new numbers.
So a later bulk pass, for one run after the advancement costs exist, can
deduce and confirm what an earlier pass left unconfirmed.

## Free extras

A free extra keeps its position in the gained order, unconfirmed and outside
the paid numbering, so it can share a number with a paid advancement. Free
extras are found before numbering by the same rule the write applies: TP's
`isExtra` flag, a gained Hatred or Loner, or a skill one of the player's own trophy
awards grants, even when TP leaves the flag off.

## Journeymen

A player named Journeyman in a basic position (not a mercenary, Big Guy or
roster star position) is marked a journeyman. A roster entry is marked
while it lists Loner and unmarked once it does not; when the import cannot
check (an entry without a skills group, or no Loner skill ids from the
roster file), it leaves the stored marker alone. A match-snapshot-only
entry is marked only when its snapshot's skill ids include Loner, and
otherwise leaves the marker alone: a recruit who kept the name and later
left the team is seen only in snapshots, without Loner (line-up 1008237, a
Rotter Lineman in Sasong 26, is one). A snapshot from before his
recruitment still lists Loner and marks him; a later roster without Loner,
or with a new name, clears it. A snapshot names none of its skills,
so its ids are read against the Loner ids the roster JSON names, and any id
the roster leaves unnamed is named through the skill carrying it as a TP
external id, in one lookup per roster. When a player appears in several match snapshots, the
last one wins for that Loner id check. A journeyman's gained Loner is left
out of the skills sync, since the server keeps his Loner as a starting
skill.

## What the evidence supports

TP's data has no timestamps and no per-skill history. Its skill row ids are
not monotonic with list position (one sampled player's gained skills carry
ids 1597390, 1812869 and 1597388 in list order), but their order fits the
spend in every checked case where the spend rules some orders out: 49 of 49
players whose order was already confirmed and 34 of 34 whose order was not,
against 27 of 49 and 1 of 34 for the list order. They are evidence of the
order, not proof, so they only narrow what the spend can confirm and never
confirm an order by themselves. A characteristic increase has no row id, so
the spend is the only evidence of where it falls. A bulk snapshot has no
stored baseline either.

The TP players whose order stays unconfirmed, and why, are listed in
[Unconfirmed TP advancement orders](../import-tp/unconfirmed-advancement-orders.md).
