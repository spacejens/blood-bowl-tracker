# Match Events

A [match event](../../glossary.md#match-event) records a noteworthy occurrence during a [match](../matches/index.md).

- A match event belongs to exactly one [match](../matches/index.md).
- A match event may reference an acting [team era](../team-eras/index.md), a consequence team era, an acting [player](../players/index.md), and a consequence [player](../players/index.md); all are optional.
- A match event may record that its acting participant or consequence recipient was not an identified player — a journeyman, a mercenary, a star player, or the crowd/a random event — as far as the source could tell.
- A match event may record a casualty that was _prevented_ (by an apothecary or by regeneration) rather than one that took effect: the event says which severity was prevented and how, and is deliberately not counted as a casualty suffered.

## See also

- [Match event counts](../../insights/match-event-counts.md)
- [Reading SPP from match events](../../database/star-player-points.md#reading-spp-from-match-events)
- How each source records them: [TP](../../import-tp/file-format-match-events.md#match-events)
  and [BBL](../../import-bbl/file-format-match.md#m-pages)
- The importers: [TP](../../import-tp-server/match-import.md) and
  [BBL](../../import-bbl/modules.md#matcheventsmodule)
