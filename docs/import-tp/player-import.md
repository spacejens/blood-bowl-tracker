# Roster and player import

How [import-tp](./index.md) imports teams and their players from the roster
files, and the later steps that work on those players.

## Rosters

- **TpTeamKeysService** — collects each UUID's old numeric id for the run's team keys.
- **TpRosterFilesImportService** — calls `tpRosters.import` once per distinct
  (era, team key), since a roster file appears under every competition its
  team played in; the freshest [copy](./file-format-rosters.md#roster-copies)
  is sent. Each call sends the file's raw content, its era (from the directory
  it was found in) and the roster's
  match-snapshot-only players. The server upserts the team (keyed by
  roster id and name; race resolved by TP external id, skipped with an error if
  unresolved; coach upserted from the roster's own coach id and name, created
  if unknown; an existing coach keeps its stored name — see
  [import-tp-server/team-import.md](../import-tp-server/team-import.md)) and
  its players. A team seen under several eras is sent once per era; the era
  sync only adds, and each team era also records only its own era's roster
  ids. Returns
  `playerIdsByLineUpId` and `insertedPlayerIds` for the later steps.

## Player import

`TpRosterPlayersImportService` in `packages/import-tp-server` imports every roster player instance from `lineUps[]`, server-side, in the same `tpRosters.import` call that upserts the team.

- Each player's team era is the `teamEraId` that call's own team upsert just returned.
- Players carry only a TP external id (no Name external id — player names aren't unique).
- Returns `playerIdsByLineUpId`, consumed by the later career SPP and SPP-adjustment steps (match events resolve their players from the database instead).

### Position resolution

- Each player's position comes from `TpPlayerPositionService.resolveCatalogPositions` (one batched `positions.resolveBatch` call per roster, over every distinct `lineUpMasterId` on it).
- If that fails but the player is a mercenary Big Guy (`isBigGuy: true`, e.g. "Giant" — no catalog entry in either `rosterMaster` array at all), the import falls back to a reused `isStarPlayer: true` Position keyed by the player's own inline `fallbackPositionName`, the same treatment a star player gets.
- A player whose team era or position (even via that fallback) can't be resolved is recorded as an error and skipped.

### Mercenary characteristics

Because TP supplies no characteristics for a mercenary anywhere — the name is in no roster catalog, and the match-embedded `lineUps[]` entry for a hire carries no `ma/st/ag/pa/av` — each hire's characteristics come from the curated `position_rules_sets` row `tools/import-manual` writes in batch 001, applied before the source importers (`data/batches/001-initial-seed/position-characteristics-gap-fill.json5`).

- `TpMercenaryCharacteristicsService` reads that row from the database, once per distinct mercenary name per roster import, and caches it by rules set id for the run's hires.
- The service keeps no copy of the values itself: two copies of the same numbers could drift, and reading the real row removes that risk.
- The per-hire fallback runs only when the hire embedded no characteristics of its own, so a future TP payload that does supply them still wins.
- A mercenary position with no curated row at all, or a hire under a rules set no row covers, is recorded as an `ImportError` rather than silently leaving the characteristics unset.

### Departed players from match snapshots

The player import also consumes `matchEmbeddedPlayersByRosterId` from `main.ts`'s pre-scan of `matchesByCompetitionTpId`.

- This is each match's `homeRosterPlayers`/`awayRosterPlayers` — a per-match roster snapshot parsed by `MatchParserService`, grouped by roster id.
- For each roster, the import merges these match-embedded players with `roster.players`, keyed by player id.
- A player who has since left/been replaced on the roster (absent from the standalone `rosters_<id>.json` file) is therefore still imported.
- `roster.players`' own data wins on conflict for a given id — see [file-format-rosters.md](./file-format-rosters.md) for why.

### Player status

Each player's status (`active`, `dead`, `retired`, `temporarily_retired`) is
derived by `TpPlayerStatusService` from the `lineUps[]` entry's `state`
bitmask and `isActive` flag (see
[file-format-rosters.md](./file-format-rosters.md) for what the bits are
inferred to mean), checked in this order:

1. bit 8 — `dead`;
2. bit 16 — `retired` (TP does not tell a fired player from a retired one, and
   a temporarily retired player who then left is retired);
3. bit 8192 — `temporarily_retired`;
4. `isActive: true` — `active`;
5. `isActive: false` — `retired`: a player leaves a team by dying or by being
   fired or retired, and step 1 has ruled out dead;
6. anything else (no `isActive`) — unknown. A missing `state` matches no bit
   in steps 1–3, so an entry with `isActive` is still decided at step 4 or 5.

The source of the entry does not matter: a match snapshot is a download-time
picture of the player just like a roster file. The bulk import sends only one
copy of each team's roster, so players added to a team after that copy
was downloaded are known only from snapshots, and their snapshot `state` and
`isActive` are as trustworthy as a roster file's.

The status is sent with every player upsert that establishes one, so a
re-import replaces a status the player no longer has — one back from temporary
retirement becomes `active` again. An unknown status is left out, so it keeps
the stored one (from an earlier import or a
[manual fill](../import-manual/filling-missing-players.md)) rather than
clearing it. A star player hired through an
`inducements_roll` event has no `lineUps[]` entry, so no status is sent for
them and theirs stays unknown. The retirement below never touches them
either: their TP external id is not a `lineUps` id (it starts with `star-`).

Every roster import then retires the players who left: a stored TP player of
the team era with a numeric TP external id (a `lineUps` id) who is in neither
the roster file nor the match snapshots is no longer on the team, so he
becomes `retired` unless
already `dead` (a `dead` status is never downgraded). This is what turns a
formerly `active` player into `retired` when a roster-only import, such as the
live team import after a "fired" notification, no longer lists him. A player
who died but whose match has not been imported yet reads `retired` until that
match import sets `dead`. A roster file listing no players retires nobody, so
a truncated or failed roster can never retire a whole team. A player whose own
upsert failed still counts as present. The roster file is trusted as the
team's current players, so re-importing an older download retires players
added to the team since that download.

### Current lasting injuries

A roster player's current lasting injuries come from three places.

- `nigglingInjuries` and `canPlayNextGame` are stated directly in the `lineUps[]` entry.
- Reduced characteristics are TP's own counts when the roster carries [`attributeModifiers`](./file-format-rosters.md#what-the-parser-extracts) on any player. A roster without them says nothing about reductions, so those are derived by comparing the player's own `ma/st/ag/pa/av` against the `lineUpMaster` template they were recruited from:
  - Advancement only ever moves a characteristic toward better, so any current value on the worse side of the template is an active, unhealed reduction.
  - The gap is how many reductions deep it is.
- Which side is "worse" depends on the rules set's declared format for that specific characteristic — under a target-number format Agility and Passing are targets the player rolls, so a lower number is better, while Armour is a target the opponent rolls, so a higher number is better — which is why the import reads the era's rules set, with its formats, from the database.
- One player can legitimately show an advancement on one characteristic and an injury on another at the same time.

A star player hired mid-season through an `inducements_roll` event has no `lineUps[]` entry, so TP publishes no live state for them: no lasting-injury values are sent, leaving the row's defaults.

### Skills and characteristic increases

- `TpRosterPlayerSkillsService` (in `packages/import-tp-server`) writes each roster player's own skills in the same `tpRosters.import` call, naming each skill from the skill masters the roster file itself embeds; an id the file does not name resolves through a skill already carrying it as a TP external id.
- A roster player's `lineUpMaster.skills` are their starting skills; their own `skills` are the ones gained via advancement, mapped to `random`/`chosen` via TP's `isRandom` flag and numbered as [import-tp-server's Order of advancements](../import-tp-server/advancement-order.md) describes: they are taken in TP's per-skill row-id order (evidence of the order they were gained, which fits the spend wherever checked) when every one carries a distinct row id, else in list order, and only the reported SPP spend can confirm an order. A gained skill TP flags `isExtra` is recorded as a free extra.
- A match-embedded-only (departed) player gets no skills at all: their only surviving data is the bare skill id list of a [match snapshot](./file-format-match.md), with no starting/gained split, no `isRandom`, and no attribute values.
- Characteristic increases are TP's own counts when the roster carries `attributeModifiers` on any player. Otherwise they are derived by diffing the player's characteristics against the position template (or, without one, the position's stored values under the era's rules set), adding back outstanding reductions; an increase and a reduction on the same characteristic then cancel out. They are sent as characteristic entries, one per increase, ordered together with the gained skills.

## Player facts, hired stars and mercenary availability

- **Hired stars** are imported server-side, inside `tpMatches.import` (see
  [import-tp-server's star player hires](../import-tp-server/match-import.md#star-player-hires)):
  each match's call returns its hired star players' ids, which
  `TpMatchFilesImportService` collects for the SPP and lasting-injury steps.
  Star race/era availability comes from the official team list, not hires.
- **TpRosterPlayerFactsService** — reads each imported roster player's
  career SPP counts off the parsed roster files, keyed by DB player id, for
  the SPP adjustments.
- **Mercenary availability** is recorded server-side, inside `tpRosters.import`
  (see
  [import-tp-server's mercenary availability](../import-tp-server/team-import.md#mercenary-availability)):
  no official-list catalog carries a mercenary Big Guy, so its race/era
  availability is derived from the hires each roster import sees.

## Lasting-injury history backfill

A final step, after match-file import, for the players this run inserted.
A current-state-only write records only what is outstanding now, so an injury
already healed before the first import that captured live state would leave no
trace anywhere. For each freshly-inserted player the server recomputes what
their imported match events say they have accumulated — niggling injuries and
stat reductions, deliberately not miss-next-game, which clears after one game
and would otherwise flag nearly every player who has ever been hurt — and,
when the current row is clean and the accumulated state is nonzero, writes
the accumulated values and immediately writes the real ones back, producing
the two history versions
`tools/review-player`'s "healed" stratum needs.

It must run after match events for a structural reason: `match_events` rows
foreign-key into `players.id`, so players are necessarily imported first, and
the accumulated data does not exist yet at player-insert time. It is scoped to
inserted players so an existing one does not collect a spurious history
version pair on every import. It therefore covers only players inserted
after it was introduced: the importer does not retroactively repair a
long-lived database carrying lasting-injury columns from a partial rollout,
which would take a data migration (see
[Changing data in a long-lived database](../database.md#changing-data-in-a-long-lived-database)).
