# `tournament_<slug>.json` (base file)

The competition base file. Which fields are read is defined by
`TournamentParserService.parse()` in
`packages/parse-tp/src/tournament-parser.service.ts`; the rest of the body
(location, state, flags, each category's full ruleset configuration) is not
read. See [file-format.md](./file-format.md) for the other pages.

## Playoff places

`categories[].phases[].positionsSignificant` on the main phase (`order: 1`) is
how many teams go on to the playoffs. Every downloaded league season gives `6`,
and each played 6 playoff matches. Later phases and the downloaded cups give
`null` or nothing. The parser exposes it as `playoffPlaces`, absent when TP
gives none or when a tournament's categories disagree. The competition import
stores it (see
[playoff places](../import-tp-server/competition-import.md#competition)). It decides
which playoff stages a season has: see
[match category classification](./file-format-match.md#match-category-classification-phaseorderroundwinner).

The main phase's `positionsImportant` (`2` in the same seasons) is a different
number and is not read.
