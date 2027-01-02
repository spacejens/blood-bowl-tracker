# Data file format

What the `.json5` files that [import-manual](index.md) reads contain: the
sections, the rules every entry follows, and the fields of each section.

The tool reads every `.json5` file directly inside a batch directory (or the
directory given on the command line), non-recursively, in alphabetical filename order, and pools
their sections together before importing. A single file may mix any of these optional top-level sections:

```text
externalSystems
rulesSets
skills
skillRulesSets
keywords
leagues
competitionGroups
eras
races
positions
positionRulesSets
positionRulesSetSkills
positionRulesSetSkillCategories
coaches
teams
competitions
sppAwardValues
advancementCosts
trophies
trophyAwards
playerAdvancementOrders
incompletePlayerFills
lastingInjuryRepairs
```

Every external-system name referenced anywhere in the pooled data — in
`externalSystems` itself or in any `{ system, id }` pair below — must have a
matching `externalSystems` entry declaring its
[category](../game-concepts/external-systems/index.md). A referenced name with
no matching declaration, or the same name declared twice with different
categories, is a hard error:

```jsonc
externalSystems: [
  { name: "tloeg.bbleague.se", category: "imported_data_source" },
  { name: "Name", category: "bookkeeping" },
]
```

External-system names must be one of the shared names in
`packages/domain-enums`: `Name`, `NAF`, `tloeg.bbleague.se` (BBL) or
`tourplay.net` (TP). A test over every batch
(`src/data-file/curated-data-external-systems.spec.ts`) fails on any other
name.

Every entry in an entity section requires at least one external ID (the API
enforces `externalIds.min(1)` — a record with none could never be matched
again), with one exception: a `competitionGroups` entry declares no
`externalIds` of its own — the importer derives one for it instead (see the
Competition groups section below). External IDs and cross-references are
written as `{ system, id }` pairs, where `system` is an external-system name
and `id` is the identifier within it: BBL ids are written as the site's own
raw value, while `Name` ids follow the `name:` namespacing convention (see
[docs/api/imports.md](../api/imports.md)):

```jsonc
{ system: "tloeg.bbleague.se", id: "47" }
{ system: "Name", id: "name:necromantic-2020" }
```

Fields that point at another entity (an era's `league` and `rulesSets`; a
race's or team's `eras`; a position's `raceEras`; a team's `race` and `coach`;
a competition's `era`) are written as external-id pairs pointing at the target
— never a numeric
database ID. A reference resolves against the database, so the target only has
to have been imported at some point, by an earlier batch, the same batch, or a
source importer, and it matches by any pair the target declared. A reference to
something not present in the database when it is resolved is a hard error (one
per unresolved reference).

An entry only has to supply the fields it actually changes. Every
`Upsert<Entity>` API schema overlays: a field the entry omits is left exactly
as the database has it, so a rename-only entry carries just `name` and the
`externalIds` that match the existing row — no redeclaring the entity's era,
league or race purely to have something to reference. `externalIds` is how the
row is matched (or, failing that, created) — the one always-required field for
every entity except `competitionGroups` (see above). A field written as
explicit `null` is different from an omitted one:
it clears a nullable value (e.g. reopening an era by setting `endDate: null`).

If an entry's `externalIds` match no existing row, the API creates one — and
then the entry must carry everything the entity genuinely requires, or the
upsert fails with a "missing required field(s)" error naming the entity and
the fields. That error almost always means a typo in `externalIds` rather than
a genuinely new entity.

## Worked example

In a new batch, e.g.
`data/batches/999-necromantic-2020/necromantic-2020.json5` (999 stands in for
whatever the next free batch number is):

```jsonc
{
  "externalSystems": [
    { "name": "tloeg.bbleague.se", "category": "imported_data_source" },
    { "name": "Name", "category": "bookkeeping" },
  ],
  "leagues": [
    {
      "name": "My League",
      "externalIds": [{ "system": "Name", "id": "name:my-league" }],
    },
  ],
  "rulesSets": [
    { "name": "CRP", "externalIds": [{ "system": "Name", "id": "name:crp" }] },
  ],
  "eras": [
    {
      "name": "Season 12",
      "league": { "system": "Name", "id": "name:my-league" },
      "rulesSets": [{ "system": "Name", "id": "name:crp" }],
      "startDate": "2024-01-01",
      "externalIds": [{ "system": "Name", "id": "name:season-12" }],
    },
  ],
  "races": [
    {
      "name": "Necromantic Horror",
      "eras": [{ "system": "Name", "id": "name:season-12" }],
      "externalIds": [
        { "system": "tloeg.bbleague.se", "id": "47" },
        { "system": "Name", "id": "name:necromantic-horror" },
      ],
    },
  ],
  "positions": [
    {
      "name": "Zombie",
      "isStarPlayer": false,
      "raceEras": [
        {
          "race": { "system": "Name", "id": "name:necromantic-horror" },
          "era": { "system": "Name", "id": "name:season-12" },
        },
      ],
      "externalIds": [{ "system": "Name", "id": "name:zombie" }],
    },
  ],
}
```

## Rules sets

A `rulesSets` entry is `{ name, moveFormat?, strengthFormat?, agilityFormat?,
passingFormat?, armourFormat?, lastingInjuriesNeverHeal?, externalIds }`. The
five optional `*Format` fields say which characteristic the rules set has and how it is displayed:
`'bare'` a plain number, `'plus'` a target a die roll has to meet ("+"),
`'plus_zero_legal'` the same except a stored 0 is itself legal and renders as
a bare "0" rather than the meaningless "0+", and `'absent'` no such
characteristic. An entry that omits a format leaves the stored value alone —
a rename-only entry can still carry just `name` and `externalIds`.

Move and Strength are always `'bare'`. Agility and Armour became target
numbers (`'plus'`) starting with BB2020; Passing did too, but as
`'plus_zero_legal'`, since 0 is a legal Passing value (structurally cannot
pass), unlike Agility or Armour. The older rules sets (CRP, CRP+, BB2016)
have no Passing characteristic, so `passingFormat` is `'absent'` there.

`lastingInjuriesNeverHeal` says whether niggling injuries and characteristic
reductions never heal under the rules set: `true` for CRP, CRP+ and BB2016,
`false` for BB2020, DB2021 and BB2025, under which they can heal (in tLoEG only
after a season, never after a cup). An entry that omits it leaves the stored value alone, and a
rules set nobody has curated reads `false`, possibly healing. The fill
generator reads it (see
[Generated fills](generated-fills.md)).

## Keywords

`keywords` entries seed the BB2025 keyword catalogue. Each entry is
`{ name, kind, externalIds }`: `kind` is one of `species`, `positional`, or
`special`. No downloaded source names a keyword — `tourplay.net` publishes
only opaque numeric codes — so this catalogue's `Name` external id (the
canonical spelling) and `kind` classification exist purely as curated data.
Its `tourplay.net` external id is the numeric code that source publishes, and
is what lets `tools/import-tp` resolve a code it reads back to this row. See
[Keywords](../game-concepts/keywords/index.md) for the concept, and
[Curated data files](curated-files.md#known-batch-001-dedup-files)
for what the curated file itself holds.

## Position characteristics

`positionRulesSets` entries seed a position's Move, Strength, Agility,
Passing, and Armour characteristics under one rules set. Each entry is
`{ position, rulesSet, move, strength, agility, passing?, armour }`:
`position` and `rulesSet` are external-id pairs pointing at an already-curated
position and rules set, and `move`/`strength`/`agility`/`armour` are integer
characteristic values. `passing` is omitted for a rules set that has no
Passing characteristic (its `passingFormat` is `'absent'`); the importer sends
the omitted value on as an explicit `null`. The API rejects any entry whose
values disagree with the rules set's declared characteristic formats — for
example, a `passing` value against a rules set with no Passing characteristic,
or a missing `passing` against one that has one. This section is processed
after the rules sets and positions it references.

Two files declare `positionRulesSets` entries, in different batches and for
different reasons.

`data/batches/002-initial-cleanup/position-characteristics.json5` holds the values
for the three older rules sets no importer can supply correctly (CRP, CRP+,
BB2016). No importer writes those keys at all: `tools/import-bbl` skips any
rules set whose `agilityFormat` is `'bare'` — exactly those three — rather
than storing the BB2020 snapshot it cannot convert faithfully, and
`tools/import-tp`'s sources only ever cover BB2020 and later. It still has to
sit in a batch applied after the sources (batch 002), for the same reason `position-availability.json5`
does: its `position` references use the "`<raceName>: <positionName>`" `Name`
external id that only `tools/import-bbl`'s position importer creates, so
curating earlier would create orphan position rows for the importers' own
upserts to collide with.

`data/batches/001-initial-seed/position-characteristics-gap-fill.json5` holds
**gap-fill** entries, and sits in batch 001, applied before the sources, for a different reason:
each of its `(position, rules set)` pairs is one no source importer can
ever produce a row for, so there is no snapshot that could overwrite it, and
curating early means the row already exists when a source importer needs to
read it. The server-side TP roster import (`packages/import-tp-server`, used by
both `tools/import-tp`'s bulk run and a live import) does exactly that for
mercenary hires — reading the curated rows back via `packages/game-data`'s
`PositionRulesSetsService` — which is what lets it hold no duplicate copy of
the values. Whether an entry
qualifies is a case-by-case judgment call every
time, never a rule about the rules set: BBL can write BB2020-keyed rows too,
given real usage evidence, so "it is a BB2020 entry" is not the test. Because
nothing else in batch 001 declares the positions these entries
reference, this file also registers each of them — with the external ids the
source importers will send, so their own upsert lands on the same row, the same
technique `star-players.json5` uses.

## Star Player Points

`sppAwardValues` (the standardised award table) and `advancementCosts` (what
each advancement costs) are described in
[Star Player Points sections](star-player-points.md).

## Competition groups

`competitionGroups` entries seed the curated competition-group catalog — the
recurring track a competition instance belongs to (Major Season, Chaos Cup,
Ogretoberfest, etc.). Each entry is `{ name, league, namePattern }`:
`league` is an external-id pair pointing at the group's owning league. An
entry declares no `externalIds` of its own, but the importer derives one for
it: the group's `name` under the synthetic `Name` external system, exactly
as the BBL importer derives a league's. That derived id is what the group
upsert matches on, like every other entity's upsert, and it is also the
external-id pair a trophy or competition entry's `competitionGroup` field
(see below) names explicitly.

`namePattern` is a required regular expression (flags `iu`) that
[TP competition import](../import-tp-server/competition-import.md) matches a
brand-new competition's raw name against, so a new instance of a known
track is classified, named and typed automatically. Every group carries
one, including groups with a single historical instance so far. Put every
historical naming variant of the track into the one pattern as
alternation, and anchor it so it cannot match another track's names. The
example accepts any `tLoEG…` league prefix made of letters, spaces and
hyphens, as long as it contains no other season-style track's word
(`Minor`, `Dungeon`). The other tLoEG groups accept only the two known
prefix spellings, `tLoEGBBL` and `tLoEG Blood Bowl League`, as explicit
alternation (`tLoEG(?:BBL|\s+Blood\s+Bowl\s+League)[\s-]*` as a regular
expression; the JSON5 file doubles each backslash). The
pattern is validated as a regular expression when the file is parsed, and
restated on every upsert.

```jsonc
{
  "competitionGroups": [
    {
      "name": "Major Season",
      "league": { "system": "tloeg.bbleague.se", "id": "tLoEG" },
      "namePattern": "^(?:tLoEG(?:(?!Minor|Dungeon)[\\p{L}\\s-])*)?(?:Major Season|Season|Säsong)\\s*\\d+$",
    },
  ],
}
```

A trophy's `competitionGroup` field and a competition's `competitionGroup`
field (see below) are both explicit external-id pairs in the group's `Name`
system — a curator writes
`competitionGroup: { system: 'Name', id: 'Major Season' }`, the same pair the
group's own upsert registers. The processor resolves it against the database
like any other cross-reference, so the group only has to have been imported
at some point — not necessarily in this run.

Because references resolve against the database rather than a per-process map,
a batch whose entries name a group does not have to process the group catalog
itself — the group only needs to have been imported by some earlier run or
batch. The catalog is curated in `data/batches/001-initial-seed`, alongside the
competitions that classify into it.

A competition entry's own `name` is optional (unlike a trophy's, which is
required): omitting it means "do not rename" — the upsert leaves the existing
row's name untouched. The curated data uses that only in batch 024,
which corrects just an end date; every entry in
`data/batches/001-initial-seed/competitions.json5` carries a name,
because that batch creates the rows.

## Teams

`teams` entries, including the team-era ids an `eras` item can carry, are
described in [Teams section](teams.md).

## Trophies

`trophies` entries seed the curated trophy catalog; their fields, scope,
skill grant and external ids are described in [Trophies section](trophies.md).

## Other sections

`playerAdvancementOrders` is described in [Player advancement orders](player-advancement-orders.md),
`incompletePlayerFills` in [Filling in missing players](filling-missing-players.md), and `lastingInjuryRepairs` in [Recording lasting reductions](recording-lasting-reductions.md#repairing-players-filled-earlier). What the downloaded TP roster snapshots show is recorded in [Roster snapshot evidence](roster-snapshot-evidence.md).
