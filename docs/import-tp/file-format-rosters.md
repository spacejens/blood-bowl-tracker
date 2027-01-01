# `rosters_<id>.json` (teams and players parsed; races/positions come from the official team list)

See [file-format.md](./file-format.md) for the other pages. Races, positions
and star players come from TP's official team list, not from this file — see
[file-format-official-teams.md](./file-format-official-teams.md) and
`packages/import-tp-server`'s `TpOfficialRacesUpsertService`/
`TpOfficialPositionsUpsertService` (see
[docs/import-tp-server/index.md](../import-tp-server/index.md)). Roster files
remain the source for teams, players, and (via the
match/competition directory structure) the teams registered to a competition
(see `TpCompetitionsImportService` in
[competitions-and-matches.md](./competitions-and-matches.md)).

## Roster copies

A roster file appears under every competition its team played in, and each
copy was downloaded at its own time, so copies of one roster differ in how
current they are (players hired later, a changed status). The importer sends
one copy per (era, team): the one whose newest finished match is latest,
from the largest `lastMatches[].scores[].finishInstant`, which the parser
exposes as `lastMatchFinishedAt` (a `Date`). A copy with no finish
instant counts as older than any copy with one. On a tie, a copy in which any
player carries `attributeModifiers` (the current TP data format) goes before
one without; otherwise the copy first seen in the order the source reader
walks the folders is kept. A newer finished match wins over the format.

A team is told by its team key (`TpIdShapeService.teamKey`): its id when
numeric, else its old numeric id, else its UUID. A UUID's old id is collected
once per run from every roster copy and match side naming one, so copies of one
UUID roster of which only some name the old id still share one key. When copies
claim different old ids for one UUID, the numerically lowest wins. So a team
downloaded under its numeric id in an older directory and under its UUID in a
newer one is one team, and only its freshest copy is sent. The players seen
only in match snapshots are filed under the same key, so the copy sent gets
those of matches naming the team in either format.

The copy is sent with the other ids the team is known by:

- `legacyTpId` — a UUID copy is sent with its run-wide old id, so the team
  keeps that id even when the copy sent names none, or names another.
- `aliasTpIds` — every other id the team is known by, so each of them resolves
  to the team too: the ids its dropped copies were read under (its UUIDs when a
  numeric copy wins), and every UUID the alias map ties to the team's old id,
  even one seen only on a match side with no roster file of its own.
- `eraAliasTpIds` — only the first kind of alias, the ids of dropped copies,
  belongs to the era being imported, so the call also sends it here. The alias
  map's UUIDs span every era and stay team-level, so another era's UUID never
  becomes this era's team-era id.

One old id mapped to by more than one UUID, or a UUID whose old id's numeric
roster copies share neither a team name nor a coach with its own, is reported
as an import error; the teams are still imported as one.

## What the parser extracts

`packages/parse-tp`'s `RosterParserService.parse()` extracts `{ id, legacyId,
teamName, teamRaceCode, raceName, coachTpId, positions, starPositions,
players, lastMatchFinishedAt }`:

- `id` — TP's roster id, used as a TP external id for teams: a number in
  older files, a UUID in newer ones, carried as a string either way (see
  [entity identifiers](./file-format-general.md#entity-identifiers)).
- `legacyId` — the team's old numeric roster id, read from the `imageFile`
  prefix; present only when it differs from `id`, i.e. for a team TP has
  given a UUID, and never read from a file name that starts with a UUID.
  Used as a second TP external id for the team, unless the call gives
  `legacyTpId` (see [Teams](#teams)).
- `teamName` — the team's registered name, used in lower case as a Name external id for teams.
- `teamRaceCode` — extracted from the `teamRace` field (which carries a
  rule-set-looking suffix like `"Dwarf"` or `"Snotling_BB2025"`). Team import
  resolves each team's race server-side, by this code, against whatever
  `TpOfficialRacesUpsertService` (fed from the official team list, not this
  file) upserted earlier in the same run.
- `raceName` — extracted from `rosterMaster.name`, the display name for the
  race (e.g. `"Dwarf"`, `"Skaven"`, `"Snotling"`). Stable across every
  rule-set-variant code of the same logical race. Not currently consumed by
  the import (race display names now come from the official team list
  instead).
- `coachTpId` — extracted from `player.applicationUserId`, TP's stable coach
  account id. Sent server-side (with `coachName` below) to upsert the team's
  coach — see `coachName`.
- `coachName` — extracted from `player.userNameToShow`, trimmed: the coach's
  display name. The server-side team import (`TpTeamUpsertService` in
  `packages/import-tp-server`, shared by the live team import and this bulk
  import's `tpRosters.import` call) upserts the coach from `coachTpId` and
  `coachName` — creating it if unknown; an existing coach keeps its stored name —
  so this file supplies the identity link (`coachTpId`). The name comes from
  `TpCoachesImportService`'s inscriptions-based coach import (which runs first)
  for coaches known there, and from this file only for coaches the roster import
  creates.
- `positions` — extracted from `rosterMaster.lineUpMasters[]`, each entry
  becomes `{ tpPositionId: id, name: position, characteristics: { move: ma,
strength: st, agility: ag, passing: pa, armour: av } }`. Parsed here, but
  `TpOfficialPositionsUpsertService` does not consume this field: it sources
  positions and their characteristics from TP's official team list instead
  (see [file-format-official-teams.md](./file-format-official-teams.md)),
  which publishes each rules set's own catalog value per position rather than
  one played roster's snapshot of it — and, where a race's official and legacy
  catalog rosters disagree about a `(position, rules set)`, the official one's
  value wins.
- `starPositions` — extracted from `rosterMaster.starPlayersMasters[]` (named
  star players permanently embedded in a roster's line-up, as distinct from
  the star players hired for a single match via `inducements_roll` — see
  below), same shape as `positions`. Likewise parsed here but not consumed
  for star position/characteristics import, for the same reason.
- `players` — extracted from `lineUps[]`, each entry becomes `{ id, name,
number, lineUpMasterId, rosterId, fallbackPositionName, isBigGuy }`.
  `rosterId` is the roster's own id, in the roster's format (a UUID in newer
  files). `id`, numeric in both formats, is
  the per-instance line-up id that `matchEvents[].lineUpId` (see
  [`match_<id>.json` match events](./file-format-match-events.md))
  references; `lineUpMasterId` links to a position TP position id, resolved
  server-side against whatever `TpOfficialPositionsUpsertService` upserted from
  the official team list (the `positions`/`starPositions` fields above are not
  what this resolves against, despite carrying the same `tpPositionId`
  values). `fallbackPositionName` and `isBigGuy` are carried straight from the
  entry's own `position`/`isBigGuy` fields (present on every `lineUps[]`
  entry, standalone or match-embedded) — see "Mercenary Big Guys" below for
  why.
  - `nigglingInjuries` — how many niggling injuries the player currently
    carries. Live state, unlike the sibling `totalInjuries`, which is a career
    counter. Observed range in the downloaded data: 0–3.
  - `canPlayNextGame` — `false` means the player must miss their next game.
    Independent of `nigglingInjuries`: entries exist with either one set and
    the other not.
  - `isActive` — `true` on every entry of a standalone roster file, which
    lists only current players (a player who left is absent from it). In a
    match-embedded snapshot it can be `false`, for a player who has since
    left.
  - `state` — a bitmask TP does not document. The meanings below are
    inferred from the downloaded data and a fresh roster download:
    - 8 — dead. Every player with the bit has a `Dead` match event, and no
      player listed on a roster has it.
    - 16 — left the roster without dying (always with `isActive: false`).
      TP's UI shows a single "Retired" list for players who left and no bit
      separates a subset, so fired and retired are one thing in TP's data.
    - 8192 — temporarily retired. Seen on a player still listed with
      `isActive: true` (`state` 12289, no bit 16) and on departed players
      in match snapshots (who also carry bit 16).

    Other bits (1, 4096, …) carry no known status meaning and are ignored.
    One departed player in the downloaded data has `isActive: false` with
    none of the bits above (`state` 4100, bit 4 on no other player, no `Dead`
    event), so a departed player is recognised by `isActive: false`, not only
    by bit 16.
    Both fields are optional to the parser: an entry without them parses as
    before. How they become a player's status is described in
    [player-import.md](./player-import.md#player-status).

  - `attributeModifiers` — the player's characteristic modifiers, a list of
    `{ "attribute": "MA"|"ST"|"AG"|"PA"|"AV", "value": 1|-1 }`. `1` is an
    improvement and `-1` a reduction, also for AG and PA, whose number falls
    when they improve. Each modifier is its own entry, with no id or date.
    TP leaves the list out for a player with no modifiers, and rosters
    downloaded before TP published it have it on no player. The parser
    therefore decides per file: when any entry has the list, every player
    gets counts of improvements and reductions (`characteristicModifiers`,
    all zero without a list), and when none has, no player does. An
    unrecognised `attribute` or `value` makes the roster unparseable, so it
    is reported. A match-embedded snapshot's modifiers are never read.
  - `lineUpMaster` — the position template the player was recruited from,
    repeated inline on every entry. Its `ma/st/ag/pa/av` are read as the
    baseline of the current-vs-template characteristic comparison, which the
    import needs only for a roster without `attributeModifiers`. The
    per-entry copy is used rather than a lookup into
    `rosterMaster.lineUpMasters[]` by id, since a mercenary hire has no
    catalog entry at all but still carries one here.

## Races and positions

Races and positions are not imported from this file at all — see
[file-format-official-teams.md](./file-format-official-teams.md) and
`packages/import-tp-server`'s `TpOfficialRacesUpsertService`/
`TpOfficialPositionsUpsertService`. The team and player import (server-side,
via `tpRosters.import`)
still resolves a race or position id from a roster file's `teamRaceCode` /
`lineUpMasterId`, but they resolve server-side, by external id, against
whatever those two services upserted from the official team list earlier in
the same run.

## Teams

Teams are keyed by roster `id` and `teamName`
(one TP and one Name external id, the latter in lower case), plus an old
numeric id as a second TP external id for a team whose `id` is a UUID:
`tpRosters.import`'s `legacyTpId` when the call gives it (the bulk import's
run-wide old id), else `legacyId` when present; and every `aliasTpIds` entry
the call gives, whatever the shape of `id`. The team era gets only the ids belonging to its
era: the roster's own ids plus `eraAliasTpIds`. Their race resolves server-side, by
`teamRaceCode`; a team whose race cannot be resolved is recorded as an error
and skipped. Their coach is upserted server-side, from `coachTpId` and
`coachName` (created if unknown; an existing coach keeps its stored name); only a
genuine coach-upsert failure records an error and skips the team.

## Players

Players import every roster's `players`
entry: each resolves a team era (roster id + era) and a position
server-side, by `lineUpMasterId`, against whatever `TpOfficialPositionsUpsertService` upserted from the
official team list. If that lookup fails but the player is flagged
`isBigGuy: true` (a mercenary Big Guy hire like "Giant", with no catalog
entry in either `rosterMaster` array at all — see
[Mercenary Big Guys](#mercenary-big-guys)), it falls back to a reused
`isStarPlayer: true` Position keyed by the player's own inline
`fallbackPositionName` (bare-name TP external id), the same treatment a star
player gets. A player whose team era can't be resolved, or whose position
can't be resolved even via that fallback, is recorded as an error and
skipped. Players carry only a TP external id (the
`lineUps[].id`) — no Name external id, since player names aren't guaranteed
unique. Returns `playerIdsByLineUpId`, consumed by match-event import to
resolve a `matchEvents[].lineUpId` to a player.

### Player identity

Player identity is sourced from BOTH `rosters_<id>.json`'s top-level
`lineUps[]` (a roster's CURRENT composition, as of when the local TP data
mirror was downloaded) AND each `match_<id>.json`'s
`inscriptionLocal.roster.lineUps[]` / `inscriptionVisitor.roster.lineUps[]`
(a per-match historical snapshot of that side's roster at match time, parsed
into `MatchParserService`'s `homeRosterPlayers`/`awayRosterPlayers`).

This is because a player who has since left/been replaced on a roster is
silently absent from the standalone roster file, even though historical
`matchEvents[]` (in this or another match) can still reference them by
`lineUpId` — without the match-embedded snapshot, that player's identity
(and thus the event's player attribution) is lost.

`main.ts` pre-scans every match's `homeRosterPlayers`/`awayRosterPlayers`,
grouping them by roster id into `matchEmbeddedPlayersByRosterId`, and each
roster's match-snapshot players are sent with its `tpRosters.import` call,
where `TpRosterPlayersImportService` merges them with `roster.players`, keyed
by player id — the standalone file's data wins on conflict for a given id
(presumed freshest), so the match-embedded snapshot only fills in ids the
standalone file doesn't list.

**Hired star players** — named via an `inducements_roll` match event's
`extraData.starPlayers[]` (see
[`match_<id>.json` match events](./file-format-match-events.md)),
not via any field on the roster file itself — are imported server-side, inside
`tpMatches.import` (see
[import-tp-server's star player hires](../import-tp-server/match-import.md#star-player-hires)).
Each hired star player gets one reused `isStarPlayer: true` Position (a
bare-name TP external id) and a Player scoped to the hiring roster's team-era
for the era the hiring match's competition belongs to.

### Embedded roster star players

Embedded roster star players (permanently on a roster's line-up, as
opposed to the ones hired for a single match via `inducements_roll`): the
official team list's `lineUpMasters`/`starplayerMasters` share one id space
(see [file-format-official-teams.md](./file-format-official-teams.md)), and
`TpOfficialPositionsUpsertService` registers a TP external id per
`tpPositionId` for both regular and star positions alike, so a `lineUps[]`
entry here whose
`lineUpMasterId` points at either kind still resolves correctly against that
one server-side lookup — no special-casing needed in
`TpRosterPlayersImportService` (server-side) or match-event resolution.

### Mercenary Big Guys

Mercenary Big Guys (e.g. "Giant"): a small class of `lineUps[]` entries
whose `lineUpMasterId` isn't present in EITHER `lineUpMasters` or
`starPlayersMasters` for that roster at all — no catalog entry exists,
whether because the player has since left the roster or because mercenaries
use a genuinely different catalog TP doesn't expose per-roster. Unlike a
regular or star position, every `lineUps[]` entry (standalone AND
match-embedded) carries its own position name and Big Guy flag directly
inline (`position: "Giant Mercenary"`, `isBigGuy: true`), regardless of
whether it also resolves via a catalog. `TpRosterPlayer.fallbackPositionName`
carries this inline name; `TpRosterPlayersImportService` (server-side) uses it (gated on
`isBigGuy`, so a genuine regular-position catalog gap is never masked) as
described above.
These entries also never carry `ma/st/ag/pa/av`, in either the standalone
roster file or the match-embedded snapshot, so a mercenary's characteristics
cannot come from TP at all — the importer takes them from a curated table
instead (see
[Mercenary characteristics](./player-import.md#mercenary-characteristics)).

### SPP fields

`totalStarPlayerPoints` is the player's career SPP. `starPlayerPoints` is the
part of it not yet spent on advancements: across the 1336 entries in the 108
downloaded roster files, `totalStarPlayerPoints - starPlayerPoints` is zero in
626 entries and otherwise a sum of advancement costs. `pendingImprovements` is
0 on every downloaded entry.

The most common gaps (3, 6, 7, 10, 14, 20 and 26) are sums of primary-skill
prices, which are the same in BB2020, DB2021 and BB2025. Hand-checked examples:
a chosen primary skill (6), two random primary skills (3 + 4 = 7), a chosen
then a random primary skill (6 + 4 = 10), and three chosen primary skills
(6 + 8 + 12 = 26).

The secondary-skill and characteristic prices differ between the rules sets,
and the gaps follow the roster's own rules set. Counted per line-up, from its
snapshot with the highest total:

- BB2020 rosters (rule set 20) have a lone chosen skill with a gap of 12, the
  secondary-skill price, twice, and a line-up with no gained skill and a gap of
  18, a lone characteristic increase, once.
- BB2025 rosters (rule set 25) have a lone chosen skill with a gap of 10, their
  secondary-skill price, twice.

The exceptions seen:

- Five entries with a visible skill and a zero gap are all Hatred flagged
  `isExtra` or a Journeyman's Loner, so those skills are present without any
  SPP having been spent.
- Three line-ups have a single chosen skill and a gap equal to the
  characteristic price, not to any skill price: line-up 2094737 in Sasong 29 (a
  BB2020 roster, gap 18 against a secondary-skill price of 12) and two BB2025
  line-ups (gap 14 against 10). Either a characteristic roll was taken as a
  skill at the characteristic price, or a characteristic increase is missing
  from the recorded history, and the data cannot tell which (the review tool,
  `tools/review-player`, models neither, so it lists such a line-up as a spend
  outside its modelled range).
- Line-up 2464153 in Chaos Cup 8 carries 2 unspent points against a total of 0
  (a gap of -2), already present in its first match snapshot, whose only events
  there are a foul (31), a sent-off (32) and injuries suffered (8), none of
  which award SPP to the player.

### Extra skills

A gained skill can carry
`isExtra: true`: TP granted it on top of the player's advancements, without
SPP being spent. Across the downloaded roster files 13 gained skills carry
it: Hatred eleven times and Tentacles twice (one roster, 167599, downloaded
under two competitions). The importer records every flagged skill as a free
extra (see [skills](../game-concepts/skills/index.md#player-skills)); a
missing flag means not extra.

### Skill row ids

Each gained skill also carries its
own row `id` (for example 815435 or 1358380), which the parser reads as the
skill's `rowId`. The ids are a counter shared by every player, not a
per-player one, and TP's list order does not follow them. Their order does
follow the SPP spent, though. Over every TP-only player whose reported spend
rules some skill orders out, priced with each era's costs, ordering the
skills by row id fits the spend for all 49 players whose order was already
confirmed and all 34 whose order was not. TP's list order fits 27 of the 49
and 1 of the 34. The ids are evidence of the order the skills were gained, not
proof of it. A characteristic increase has no id, so its place among the
skills still has to be worked out from the spend. No row id is read from a
match-embedded snapshot: its skills carry no `isRandom`, so the whole skill
group is absent there.

### Characteristic increases and unspent SPP

A roster that carries `attributeModifiers` states its players' characteristic
increases, and the import uses those counts. For any other roster the import
derives increases from the gap between a player's characteristics and the
position template. Either way they are sent as characteristic entries with no
order, since TP gives an increase no id or date.

`starPlayerPoints` is imported: both importers send it with the
`totalStarPlayerPoints` of the same entry, never with a higher total another
entry reports, and the server stores it as the player's unspent SPP under
rules sets that price by kind when it is not negative, not above that total,
and that total is the one stored (see
[players](../game-concepts/players/index.md#unspent-spp)). It is a snapshot
as of the download. A match-embedded line-up entry carries
`starPlayerPoints` and `totalStarPlayerPoints` too, also as of the download
(not as of the match), and the match parser carries both over. They are
read only for a player the team's roster file does not list at all, such as
a dead or retired player: then the freshest entry that carries a figure
(highest total; at equal totals the lower unspent figure, since unspent only
rises with the total; the later entry on a full tie) supplies the figure and
its own total. The same ordering, `packages/import-shared`'s
`TpPlayerFreshnessService`, picks between roster copies of different eras. A
player the roster file lists always uses the roster entry, even when it has no
figure.
`pendingImprovements` is not imported: it
is 0 on every downloaded entry and looks like a count of bought advancements whose random
result is not chosen yet.

## Not yet handled

Still not handled (future work): the other top-level fields on a roster
(`imageFile` beyond its legacy-id prefix, `assistantCoaches`, `cheerLeaders`,
`fanFactor`, `ruleSet`, `necromancer`, `reRolls`, `shortTeamName`, `sponsors`,
`teamColor`, `treasury`, `extraGoldQuantity`, `teamSpecialRules`, `league`,
`hasMatchesInProgress`, `hasMatchesPlayed`, and -- newly observed 2026-07 with
Major Season 30, purely additive with nothing removed or reshaped -- top-level
`state` (distinct from each `lineUps[]` entry's `state`, above),
`freeHireAndFireOrder`, `apothecary`; the parser reads only the fields it
needs, so these required no code change). Note that the same roster shape
reappears nested as `roster` inside `match` and `inscriptions` bodies — not a
coincidence, but the full shape hasn't been reconciled across all three
contexts. Those nested copies lack `rosterMaster` and are not a source for this
import.
