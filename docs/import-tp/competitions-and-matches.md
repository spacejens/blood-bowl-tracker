# Competitions, matches and SPP

How [import-tp](./index.md) imports competitions and match files, and then
reconciles each player's SPP with the imported events.

## Competitions and matches

- **TpAwardsReaderService** — parses every competition directory's `awards_*.json`
  file, each award's team linked through the directory's inscriptions files
  (`packages/parse-tp`), returning them and the folder on disk keyed by `${era}::${competition}` (the key
  [`TpCompetitionSourcesService`](./catalog-import.md#leagues-rules-sets-eras-and-coaches)
  groups its competitions by). A directory with no
  awards file is simply absent from the map (normal for an unfinished
  competition, which may also have a file whose awards have no winner yet
  and are skipped); a malformed file records an error and costs only that
  competition's awards. Two files in the same directory accumulate rather than
  overwrite.
- **TpCompetitionsImportService** — imports each collected competition in one
  `tpCompetitions.import` call, after the roster import. The call sends the
  tournament's id, name, slug and number of playoff places, its matches' dates,
  the era directory's name, the roster ids of the roster files under its
  directory (every registered team, whether or not it played), and its parsed
  awards. The server upserts the competition, links those teams (`competition_teams`) and records its team
  trophy awards. See
  [import-tp-server's competition import](../import-tp-server/competition-import.md).
  Award files whose directory matches no collected competition are reported.
  `TpCompetitionIdResolverService` then resolves every imported
  competition's database id once, for the match files and the
  missing-trophy-awards pass.
- **TpMatchFilesImportService** — streams every `match_*.json` again and sends
  each raw to `tpMatches.import` with its competition's TP id, bracket and playoff
  places (an unplayed match's file is stored as a planned match, even one TP has
  since removed); [import-tp-server's match import](../import-tp-server/match-import.md)
  describes what the server does with it (upserting the match, importing the star
  players its teams hired, linking its teams, importing its events — see
  [file-format-match-events.md](./file-format-match-events.md) for the full
  decode table — and resolving its outcome). Runs after the competition
  import, since it needs the competition imported and both teams' team eras
  resolvable. Files are streamed again, so only one raw match is held in memory
  at a time; a file under a competition that was not imported, or that the
  competitions scan could not read or parse (and reported), is skipped. It
  returns the hired star players' ids, and which of them this run inserted.

## SPP reconciliation

- **TpSppAdjustmentsImportService** — reconciles `players.spp_adjustment` for
  every imported player. TP's own career SPP total is trusted. The roster
  import does not store it (this run sends `deferSppTotal`); it returns each
  player's total, and this step sends it as `reportedSppTotal`, writing
  `spp_total` (the reported total with not-yet-imported SPP backed out) and the
  gap to what the player's imported events explain. It is the only writer of
  `spp_total` in this run, so a re-run writes nothing new; a player created by
  this run has no total until this step. Because TP's total is
  career-wide and can include competitions not yet downloaded, each player's
  TP-reported career action counts are sent along so the server can price and
  discount those not-yet-imported events instead of misattributing them as
  unexplained adjustment. It then rechecks every confirmed advancement order
  of the players it wrote against the stored total and unspent SPP (see
  [Player advancement orders](../import-manual/player-advancement-orders.md)).
  A contradiction is an import error of this step, so the run exits
  non-zero, while the order stays as stored. Runs after match-file import,
  since it depends on `match_events.spp_value` already being populated.
