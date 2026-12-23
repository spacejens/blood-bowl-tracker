# Players

A [player](../../glossary.md#player) is an individual on a [team era](../team-eras/index.md)'s roster.

- A player has a name.
- A player belongs to exactly one [team era](../team-eras/index.md), and therefore to exactly one [team](../teams/index.md) and exactly one [era](../eras/index.md).
- A player has exactly one [position](../positions/index.md), which must be
  available for the team era's [race era](../../glossary.md#race-era) — i.e. the
  position must have a relation to that race era. (This is still aspirational:
  no validation code enforces it yet.)
- A player has a **current status**: active, dead, retired, or temporarily
  retired, as their source reports it. A player whose status no source has
  reported has an _unknown_ status, which is deliberately kept distinct from
  being known to be active. This is the source's live state; deaths derived
  from [match events](../match-events/index.md) are a separate thing.
- A player has a **current [lasting injury](../../glossary.md#lasting-injury)
  state**: whether they must miss their next game, how many niggling injuries
  they carry, and how many reductions each of their five
  [characteristics](../../glossary.md#characteristics) currently sits under.
  This is live state, not history: newer [rules sets](../rules-sets/index.md)
  let these heal between [competitions](../competitions/index.md), so what a
  player has ever suffered (which the [match events](../match-events/index.md)
  record) and what is still outstanding are two different facts.
  [BBL](../../glossary.md#bbl) publishes this live state directly.
  [TP](../../glossary.md#tp) publishes miss-next-game and niggling injuries
  directly. Its newer roster downloads also list each characteristic reduction;
  for older ones the importer derives reductions from characteristic values.
- A reduction count is what is outstanding now, not a tally of every reduction
  ever suffered. Where TP lists its reductions, it is the number listed.
  Otherwise it is the _effective_ magnitude: how far the stored characteristic
  actually sits below the player's baseline. Counted that way, a reduction the
  rules absorbed, because the characteristic was already at its floor or at the
  rules' cap on reductions, moved nothing and counts zero.
- A player's **[characteristic
  increases](../../glossary.md#characteristic-increase)** are recorded one by
  one, as [advancements](../../glossary.md#advancement) beside their gained
  skills, each naming the characteristic it raised. An increase carries its
  place among the player's advancements where a source knows it and no place
  otherwise (see [advancement order](../skills/index.md#player-skills)). Neither
  source publishes a per-increase event: BBL lists them in its advancement list,
  and TP's newer roster downloads list them without a place. For an older TP
  download they are inferred by diffing a player's current characteristics
  against their position's baseline. The
  [deepdive](../../discord-bot/slash-commands/deepdive-embeds-player.md#skills)
  shows them on its Advancements line.
- A player has a set of **skills**, recorded individually rather than implied
  by their position — see [skills](../skills/index.md). Every skill a player
  has is recorded, starting skills included, each tagged with how they came by
  it.
- Death is not tracked as a lasting injury. It is recorded as a match event
  and surfaced separately.

## Unspent SPP

A player's unspent [SPP](../../glossary.md#star-player-points-spp) is their
total SPP less what their [advancements](../../glossary.md#advancement) cost.
`UnspentSppService` in `packages/game-data` works it out, together with
whether it covers at least the cheapest advancement the player could take
next. `PlayerUnspentSppService` in `packages/game-data-queries` settles that
range against the stored figure for the player deepdive. Holding SPP back is a
normal state, so this is information, never a data error, and dead, retired and
departed players are worked out like any other.

- **It is a range.** [CRP](../../glossary.md#crp-and-crp), [CRP+](../../glossary.md#crp-and-crp) and [BB2016](../../glossary.md#bb2016) charge the same for every
  advancement of a given number, so the spend is exact. [BB2020](../../glossary.md#bb2020), [DB2021](../../glossary.md#db2021) and
  [BB2025](../../glossary.md#bb2025) price an advancement by its number and its kind, and the recorded
  history rarely pins both down. BBL does not say whether a gained skill was
  rolled or chosen; the import works it out where it can (see
  [Chosen or random on BBL](#chosen-or-random-on-bbl) below).
  Characteristic increases are advancements of their own kind, and an entry
  whose order is confirmed is pinned to its number while every other entry
  stays interchangeable. BBL's order is always confirmed; TP's only where its
  reported spend decides it.
  Whether a skill was primary or secondary comes from the position's
  [skill categories](../skills/index.md#primary-and-secondary-categories); a
  skill outside them could be either. Unspent SPP is therefore the least and
  the most it could be over every order and kind the history allows.
  A stored figure inside the range settles it to that one value; one outside
  it leaves the range and is flagged.
- **What counts as an advancement.** Starting skills and [free extra](../skills/index.md#player-skills)
  skills (a gained Hatred, a Loner gained as a skill, a skill TP flags as extra, a skill a trophy granted
  such as Gudarnas Förkämpe's mutation) cost nothing and are not
  advancements. A skill a league's
  house rule grants at a fixed advancement ([tLoEG](../../glossary.md#tloeg)'s Fan Favourite) counts only
  as that advancement.
- **Several rules sets.** When the player's era lists several rules sets, each
  is tried and the widest range kept. A rules set whose costs the history
  cannot fit is ignored.
- **The verdict.** _Yes_ when even the smallest unspent figure covers the
  cheapest next advancement, _no_ when even the largest does not or no further
  advancement exists, and _maybe_ otherwise. A negative unspent figure is
  reported as is. When the era lists several rules sets, each one that fits
  gives its own verdict: the answer is _yes_ or _no_ only when every one of
  them says so, and _maybe_ otherwise. The reported unspent range and cheapest
  next cost are the widest across those rules sets and can come from different
  ones, so the verdict can be _maybe_ even when the reported smallest unspent
  figure is at least the reported next cost.
- **Accuracy.** Advancements missing from the recorded history make the spend
  look smaller and unspent SPP larger than it is. A _no_ is therefore
  reliable, while a _yes_ can be generous. The exception is a tLoEG player
  under fixed thresholds who has Fan Favourite but a gap in the recorded
  history: Fan Favourite can only be the seventh advancement, so too few
  recorded advancements before it leave no fitting order, and the answer is
  unknown (an inconsistent history) rather than a generous range.
- **Unknown.** The answer is unknown, with a reason, for a star player (star
  players never advance), a player with no total SPP, an era with no rules
  set, rules sets with no advancement costs, or a history that no rules set's
  costs can fit. A history of more than 16 advancements is not searched at all
  and counts as one that cannot fit; no rules set prices anywhere near that
  many. When several apply, the first in that list is reported.
- **Where it is shown.** Of the Discord bot's views, only the
  [player deepdive](../../discord-bot/slash-commands/deepdive-embeds-player.md#star-player-points)
  shows it, under `Total SPP:`. The bot's toplists of players by SPP
  deliberately leave it out. When the stored figure lies outside the range, the
  deepdive shows both the stored figure and the calculated range.
- **Checked against the sources.** `tools/review-player` re-prices each
  player's advancements independently and compares the resulting spend
  range with the spend each source reports (its total minus its unspent
  figure); BBL is not compared under the fixed-threshold rules sets, since
  it prices every player at BB2020 costs
  ([review-player](../../review-player/index.md)). It also checks the stored
  figure against the range and against the source's own unspent figure. BBL's
  figures are never compared under the fixed-threshold rules sets; the stored
  figure, worked out from the history, covers those players.

### The stored figure

The player record holds unspent SPP only when it is known exactly; an empty
value means not known exactly, never an estimate. How it is known depends on
how the rules sets of the player's era price advancements, and they must
agree, or nothing is stored.

Under fixed thresholds (CRP, CRP+, BB2016) the cost depends only on how many
advancements there are, so it is the total less that cost, kept only when the
history makes it exact. A source's own figure is ignored there: BBL prices
every player at BB2020 costs.

Under rules sets that price by kind (BB2020, DB2021, BB2025) it is the figure
the source reports (for a TP player no roster file lists, the freshest
match-embedded entry's), kept unless it makes no sense on its own terms:
negative, larger than the total reported beside it, or reported beside a total
other than the stored one.

It is never worked out from the range, and a figure outside the range is
still kept: the model pins only advancements whose order is confirmed and
treats every other order as unknown
([#1234](https://github.com/spacejens/blood-bowl-tracker/issues/1234)),
or whether a BBL skill the reported spend leaves open was rolled or chosen,
and the stored figure is what shows the gap.

A BBL figure on a rules set that prices by kind can still be too low when BBL
priced a rolled skill as a chosen advancement; it is stored as reported unless
it fails the checks above.

Being outside the range only points to a possible gap in the history: free
skills, an unrecorded order of advancements and uncertainty over chosen or
random can also cause it. Both sources' figures are as of the download or
import that read them.

### Chosen or random on BBL

BBL's player page does not say how a gained skill was gained, so the BBL
import records it as gained by advancement. Under rules sets that price by
kind (BB2020, DB2021, BB2025) the SPP BBL counts as spent, its career total
less its unspent figure, is matched against the cost table.

When every order and kind of the player's advancements that costs exactly that
much, under every rules set of the era that fits, agrees that a skill was
rolled, or that it was chosen, the skill is recorded so. The recorded source is
therefore how BBL priced the skill, which can differ from how it was gained
when BBL priced a rolled skill as a chosen advancement (see
[The stored figure](#the-stored-figure) above).

It stays recorded as gained by advancement when no order fits (an inconsistent
history), when the fits disagree (including over which of two skills that could
swap places was the rolled one), when the page gives no usable unspent figure,
and whenever the era only prices by fixed thresholds, where every advancement
costs the same.

`BblSkillSourceInferenceService` does this in the import's closing SPP sync,
before the unspent figure is stored; the stored figure is BBL's own and does
not depend on it. A skill settled once stays settled: a later import re-sends
it as gained by advancement, which keeps the recorded chosen or random, and
only the skills still open are worked out again.

The [player deepdive](../../discord-bot/slash-commands/deepdive-embeds-player.md#skills)
flags a skill still recorded as gained by advancement when the era prices by
kind, so it does not read as chosen.

## Journeymen

A [journeyman](../../glossary.md#journeyman) is marked explicitly on the
player, not inferred from his name when read. The rule is shared by the BBL, TP bulk and TP
live importers (`JourneymanRuleService`, see
[import-shared](../../import-shared/index.md)): a player named Journeyman, in
any case, in a basic position, meaning a position of the team's race that is
not a star player's, mercenary or Big Guy hire.

- **Where the marker comes from.** A roster (or a BBL player page) states it:
  the player is a journeyman while it lists Loner for him, and stops being one
  when it does not or when he is renamed. A roster entry whose Loner the
  import cannot check leaves the stored marker alone. A match line-up only ever sets it,
  and only when the snapshot's skills include Loner; otherwise it says nothing
  and the stored marker stays. A recruit who kept the name and left the team
  is seen only in line-ups without Loner, which leave the marker alone, but
  a line-up from before his recruitment still lists Loner and marks him; a
  later roster that shows him without Loner, or renamed, clears it.
- **His Loner is a starting skill.** The importers leave a detected
  journeyman's gained Loner out of the skills they send, and the server keeps
  one starting Loner row for him. A journeyman seen only in a line-up that
  lists Loner gets that starting Loner, with no variant, from the server.
  Starting skills are not [advancements](../skills/index.md#player-skills), so
  he has no gained skill from it. A gained Loner still sent for a marked
  journeyman (from a manual batch, say) is turned back into the starting row
  by the next write of the player, unless a starting Loner remains beside it,
  in which case it stays a free extra.
- **Recruitment.** When a write flips the stored marker from set to cleared,
  the server retires only that starting Loner by its `removed` flag; it never
  deletes it, and spares a Loner that belongs to the player's position.
  Other writes of a player who is not a journeyman leave his starting skills
  alone. If the retire fails after the marker was written, the Loner stays
  until the marker is set and cleared again. A
  starting row holds no number, so the recruit's advancement numbering is
  unchanged. A Loner the source still lists as gained stays a free extra.
- **Existing data.** A migration marked the stored players named Journeyman,
  in a basic position, that have a non-removed Loner row, and turned at most
  one gained Loner of each into the starting one, closing its number. It
  invents no Loner: a journeyman seen only in line-ups, with no Loner stored,
  stays unmarked until a later import sees Loner in his snapshot and marks
  him.
- **Filling a missing journeyman.** A TP journeyman the import left
  incomplete can be filled by a manual batch entry with `journeyman: true`,
  which keeps his marker and starting Loner (see
  [Filling in missing players](../../import-manual/filling-missing-players.md#journeymen)).
  Only a player whose marker is set is filled this way; one merely named
  Journeyman stays incomplete.

How the starting row is kept and retired is described under
[Player advancements](../../database/star-player-points.md#player-advancements).
