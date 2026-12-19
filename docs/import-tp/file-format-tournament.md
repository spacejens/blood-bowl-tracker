# `tournament_<slug>.json` (base file)

The competition base file. Which fields are read is defined by
`TournamentParserService.parse()` in
`packages/parse-tp/src/tournament-parser.service.ts`; the rest of the body
(location, state, flags, each category's full ruleset configuration) is not
read. See [file-format.md](./file-format.md) for the other pages.
