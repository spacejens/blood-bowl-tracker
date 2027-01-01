# Team import

How `packages/import-tp-server` imports one TP team with its players, live or
through the `tpRosters.import` procedure. See [index.md](index.md) for the rest
of the package.

## Importing a team live

```ts
const { team, players } = await tpFetchTeamImportService.importTeam({
  rosterId: '163386',
});
```

- `rosterId`: TP's roster id, as the team's roster page URL shows it: a
  number in older data, a UUID in newer.
- `era`: optional. The era to import the team under, by name. If left out,
  it is resolved automatically.
- `session`: optional. A `packages/scrape-tp` session to fetch through. A
  caller importing several teams in one go should pass one session, so their
  requests are paced as one visit. If left out, the import starts its own.

The result carries two `ImportResult`s: `team` (the team upsert, plus any
failure before it) and `players`. It also names the era the team was
imported under (`era`), undefined when the team was not imported, and its
team era's numeric ids (`teamEra`, as `{ id, eraId }`), undefined when the
team, or its team era for that era, could not be resolved. `sppPlayers`
lists each imported player's id, the career SPP total TP reports for it and,
for a roster player, TP's career action counts; empty when the team was not
imported.

A team import on its own never computes SPP adjustments: the players'
match events may not be imported yet, so `spp_adjustment` stays as it was
(NULL for a new player) and `spp_total` is TP's reported total. A live match
or competition import settles both once the events are in (see
[match-import.md](match-import.md) and
[competition-import.md](competition-import.md)).

A team needs no competition. It is a complete entity on its own, and TP's
roster data carries no competition either. See [match-import.md](match-import.md)
for how a live match import ties a team and a competition together.

What must already be in the database:

- the team's race (by its TP race code);
- the era, with the rules set it declares;
- the positions its players play (by TP `lineUpMasterId`).

The team's coach need not exist yet. It is upserted from the roster's own
coach: its TP coach id (`player.applicationUserId`) and name
(`player.userNameToShow`), keyed by both the TP id and the Name system. An
unknown coach is created under the roster's name; a known one keeps its stored
name. The team's own name is likewise set only when the team is created, and a
name in all capitals is then stored with each word capitalised (see
[imports](../api/imports.md#upserts-overlay-they-do-not-replace)). TP's roster
carries no NAF number, so a coach created live has none until a later bulk
import (`tools/import-tp`) or a curated
[import-manual](../import-manual/index.md) batch adds it.

A missing race or a failed coach upsert skips the team, and a missing
position skips that player. Each is reported as an error.

A live team import brings in the roster's current state only. It has no
match data, so it adds no departed players seen only in match snapshots —
unless the caller passes the match's roster snapshot, which is what a live
match import does for each of its two teams (see
[match-import.md](match-import.md)) so a player who has since left the
roster still exists to be referenced by the match's events. Nor does it add
star players hired through inducements: those appear only in match events,
and a live match import adds them (see
[match-import.md](match-import.md#star-player-hires)).
It does send characteristics, lasting injuries and characteristic
increases, validated against the rules set the era declares, each roster
player's skills, and each player's status (active, dead, retired,
temporarily retired; one TP leaves unknown is left out), derived from TP's
`state` and `isActive` exactly as the bulk import does (see
[Player status](../import-tp/player-import.md#player-status)). A departed player
added from a match snapshot gets a status from the snapshot too, decided
the same way as a roster player's. A team import also retires the team era's stored TP players
who are in neither the roster nor the snapshots, unless already dead, and does
nothing of the kind when the roster lists no players (see the same section).

Characteristic increases and reductions are TP's own counts when any player
in the roster file carries `attributeModifiers`; a player without the list
then has none of either. These counts need no characteristics, position
template or rules set. For a roster with no such list, both are derived by
comparing the player's characteristics with the position template, where an
increase and a reduction on the same characteristic cancel out. Without a
template, increases are instead measured against the position's stored
characteristics under the era's rules set, and reductions are 0. Importing an
older download without the list after a newer one brings the derived values
back. A departed player seen only in a match snapshot gets neither, so their
stored values are kept.

Skills are written to `player_advancements`: the position template's as
`starting`, the player's gained ones as `chosen` or `random` (TP's own
`isRandom`), numbered as described in [Order of advancements](advancement-order.md). A gained skill TP flags `isExtra` is written as a free extra. TP names a skill only by
id, so the roster's own JSON is scanned for the skill names it embeds; a
named skill is upserted under the Name system and every TP id the roster
gives it. An id the roster does not name resolves through a skill already
carrying it as a TP external id — registered by an earlier import, or
curated in `tools/import-manual` (`data/batches/001-initial-seed/skills.json5`; curate a new one in a new batch, see [Batches](../import-manual/batches.md)).
A Hatred or Animosity target, which TP writes as an opaque keyword code, is
named through the curated keyword catalogue
(`data/batches/001-initial-seed/keywords.json5`; curate a missing one in a new batch, see [Batches](../import-manual/batches.md)). A player seen only in a
match snapshot carries no skill data, so contributes none.

### Mercenary availability

A mercenary Big Guy (e.g. "Giant Mercenary") appears on no TP official-list
catalog, so where it may be fielded is derived from actual hires: after a
roster's players are imported, every mercenary position it hired is recorded
as available to the roster's race in the import's era (`positions_race_eras`,
upsert-only). Bulk and live roster imports both do this. An unresolvable race
code is one error on the `players` result, and a race the era does not list
(no `race_eras` row) is one error per mercenary position; the players stay
imported.

## The `tpRosters.import` procedure

Input:

- the roster JSON exactly as TP's API returns it (parsed server-side);
- the era name;
- optionally the roster's players seen only in match snapshots;
- optionally `deferSppTotal`: when true the players' `spp_total` is left alone,
  because the caller writes it afterwards through
  `players.syncReportedSppAdjustments` (the bulk importer does). The live import
  does not defer: it stores TP's raw total and, in a match or competition
  import, overwrites it in-process with the settled total once the match events
  are in. A live team import on its own leaves TP's raw total in place, so
  re-importing a bulk-imported player's team that way rewrites `spp_total` (raw,
  then settled again by the next match, competition or bulk import), adding
  history rows each way. Importing an unplayed match of an existing competition
  is the exception: it settles nobody, so the raw `spp_total` and a NULL
  adjustment stay until the next import that settles.
- optionally `legacyTpId`, a UUID team's old numeric id: the team is keyed by it
  instead of the old id the roster's image file names. The bulk importer sends
  its run-wide old id. The live import passes the numeric id it fetched a UUID
  roster by (a match that still names the team by its old id), else none, so the
  image file's is used.
- optionally `aliasTpIds`, other TP ids the team is known by, each added as a TP
  external id of the team; the bulk importer sends the ids of the copies of the
  team it did not send and every UUID its alias map ties to the team's old id.
- optionally `eraAliasTpIds`, the subset of `aliasTpIds` naming copies of this
  same era's roster.

  The team era's external ids (`eraExternalIds`) are narrower than the team's:
  only the ids that belong to the call's era, namely the roster's own id, its
  old numeric id and `eraAliasTpIds`. An alias id that may belong to another
  era's roster, such as a UUID from the bulk importer's run-wide alias map,
  stays a team-level id only. A TP roster belongs to one era, and the Discord
  bot links a team era to TP by its UUID roster id.

Output: the `team` and `players` results, plus the team's team eras, each
imported player's `lineUpId` → player id (and whether it was inserted) and the
career SPP total TP reports for it. The bulk importer's later steps resolve
teams and players by these. See [import-tp's
architecture](../import-tp/index.md#architecture) for how the bulk run uses it.

In the same call the procedure writes each roster player's own skills, named
from the skill masters the roster file embeds.
