# TP source file format — general notes and entity identifiers

On-disk layout, filename conventions, and how TP's own ids and numeric
rule-set codes are — and are not — used. See
[file-format.md](./file-format.md) for the other pages.

## General

- Layout: `<dataDir>/<era subdirectory>/<competition subdirectory>/*.json`.
  Era subdirectory names are TP's own slugs (e.g. `fourth-era`,
  `second-dungeon-bowl-era`), not necessarily the era's display name — mapped
  via config (`import-tp-config.json5`'s `league.eras[].dataSubdir`).
  Competition subdirectory names are TP's `nameNormalized` slug for the
  tournament (see [`tournament_<slug>.json`](./file-format-tournament.md)) and can be messy: observed examples include
  `-ogretoberfest-12--` (stray leading/trailing hyphens) and
  `tournament_..._clasifications?type=COACH.json`-style filenames that embed a
  literal `?type=COACH` query string (preserved verbatim from the mirrored
  API URL, not a real query string on disk).
- Each competition must be in only one competition subdirectory, across all
  eras. When several hold a base tournament file with the same `tournament.id`,
  the bulk import reports one error naming them all and imports no competition,
  participations, awards or matches from any of them. Their roster files are
  still imported, and their match sides still tell which old numeric team ids
  belong to which UUIDs. Correct the data so only one subdirectory holds the
  competition, then import again.
- Files are JSON (unlike BBL's HTML), one JSON document per file. Encoding is
  UTF-8.
- Filename convention: `<type>_<rest>.json`. The importer's `type` is
  [read-tp-files](../read-tp-files/index.md)' classification of the filename.
  Kinds: `match`, `rosters`, `tournament`, `awards`, `inscriptions`,
  `rosters-masters` and `other`.
- `tournament_*` files have a base form and several suffix variants that
  share the same `tournament_` prefix but carry additional detail for one
  tournament: `tournament_<slug>.json` (base — the only variant parsed so
  far), `tournament_<slug>_coach-stats.json`, `tournament_<slug>_team-stats.json`,
  `tournament_<slug>_lineup-stats.json`, `tournament_<slug>_statistics.json`,
  `tournament_<slug>_news.json`, `tournament_<slug>_clasifications?type=COACH.json`,
  `tournament_<slug>_phases?type=COACH.json`. Since TP slugs use hyphens, never
  underscores, the base file is the one the read-tp-files classifier gives a
  `tournament` kind with no subpage (`isBaseTournamentFile` in
  `tp-source-reader.ts` asks it).

## Entity identifiers

- TP's own ids are sent as TP external ids: `tournament.id` for
  competitions, `match.matchId` for matches, roster `id` for teams,
  `coachTpId` for coaches, `player.id` (the line-up id) for players,
  `lineUpMasterId` for positions and `skillMasterId` for skills.
  Era and rule-set identity are curated in batch 001
  (`tools/import-manual/data/batches/001-initial-seed`), not supplied by the
  config, since TP's data carries no human-readable name for either. The
  config names only which curated era each data subdirectory holds (see
  [index.md](./index.md)).
- Roster and match ids come in two formats. Older TP data gives them as
  positive integers (`163386`); newer data as lower-case hyphenated UUIDs
  (`bdc37d92-e867-4968-b3aa-ced1ff984414`), and file names follow suit
  (`rosters_<uuid>.json`, `match_<uuid>.json`). One download, even one
  competition directory, may mix both, so each id's format is told by its
  shape, per id, never per file set (`packages/parse-tp`'s
  `TpIdShapeService`). Every id is carried as a string: a numeric id as its
  plain decimal string, which is also its TP external id. All other TP ids
  (competition, category, phase, line-up, line-up master, skill master,
  award, inscription) stay numeric in both formats.
- Match events give a UUID roster id (`rosterId`, `turnRosterId`) as 32 bare
  hex digits without hyphens; the parser normalises it to the hyphenated
  form, so it equals the roster's own id. Only event roster ids may take
  that form: any other roster or match id given as 32 bare hex digits is
  rejected, since a team id kept in that spelling would never match its
  events' hyphenated ids.
- A roster's `imageFile` starts with the team's old numeric roster id, in
  both formats: `167599-wtyewp1m.2ep.png` (older),
  `220540_x3_2ytqr45g0a33.avif` (newer). It is read as the team's legacy id
  only from standalone roster files and from the rosters nested in match
  files; inscriptions and awards files carry an `imageFile` too, but it is
  not read.
  A team seen in the new format is therefore keyed by both TP ids, its UUID
  and its old numeric id, so a team first imported under its numeric id is
  found again and gains the UUID rather than being duplicated.
- Two more fields differ in the newer format, neither read by the importer:
  `rosterMaster.lineUpMasters[].positionType` is named `positionTypes`, and
  `rosterMaster.teamRace` is a number (the importer reads the roster's own
  `teamRace` string, below).
- `tournament.ruleSet` (and the same field mirrored on `match` and `rosters`
  bodies) is an **opaque numeric code** with no name anywhere in the API
  response — e.g. `20` for `third-era`, `21` for `second-dungeon-bowl-era`,
  `25` for `fourth-era` in the reference dataset, all internally consistent
  within their era's directory. TP's own meaning for these codes is unknown;
  the code is used only as a cross-check that every tournament under one
  era's directory agrees (`TpErasImportService`'s consistency check), never
  as the source of a rule-set's display name.
- Both roster bodies (`rosters_<id>.json` and the `roster` object nested in
  `match`/`inscriptions` files — see [`match_<id>.json`](./file-format-match.md)
  and [`inscriptions_<slug>_inscriptions.json`](./file-format-inscriptions.md))
  and TP's official team list (`teams/<rulesSet>/*.json`, see
  [file-format-official-teams.md](./file-format-official-teams.md)) carry a
  `teamRace` field that embeds a rule-set-looking suffix, e.g.
  `"Snotling_BB2025"`, `"Khemri_BB2025"`.

  Parsed as `teamRaceCode`, this is what team import resolves each team's race
  by, and what position import resolves each position's race by — both
  server-side, by external id, against whatever the official-team-list-driven
  races import upserted earlier in the same run.

  The embedded suffix does NOT necessarily match this project's own rule-set
  names (compare to the opaque `ruleSet` numeric code above, which is the
  field actually used for cross-checking).

  Positions do not use this suffix for any characteristics tie-break — the
  tie-break they need instead works differently: the official team list
  carries one set of characteristics per `(position, rules set)` per roster,
  and a race's official (`teamRosterType === 0`) and legacy (`1`) rosters can
  disagree about the same pair. `packages/import-tp-server`'s
  `TpOfficialPositionsUpsertService` resolves that by the roster kind — the
  official roster's value wins, whichever roster it happens to process
  first — not by the code's rule-set suffix.
