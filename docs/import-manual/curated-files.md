# Curated data files

`tools/import-manual`'s committed data lives in numbered batch directories, and every
file in them exists for a specific reason — mostly to unify records the BBL and
TP importers would otherwise create as separate, duplicate rows. This page is
the reference for what each file holds. See [import-manual](index.md) for how
the tool is configured and run, and [Data layout](index.md#data-layout) for how
the batches are laid out on disk.

Files below are named by the batch that holds them; batches 001 and 002 are
historical and never edited (with the exceptions [Batches](batches.md)
lists).

## Known batch 001 dedup files

A few `data/batches/001-initial-seed/*.json5` files exist specifically to unify
records the BBL and TP importers would otherwise create as separate,
duplicate rows because the two source systems name or key the same
real-world entity differently:

- `leagues.json5` — the league catalog: the two real leagues, tLoEG and
  GBBL, each keyed by its plain name under the `Name` system (alongside its
  `tloeg.bbleague.se` id). The BBL and TP importers find a league by that
  `Name` id and attach only their own source id, so the TP data imports into
  tLoEG, the same league as BBL's tLoEG data. `competition-groups.json5` (see
  below) references these leagues in the same batch.
- `competition-groups.json5` — the curated catalog of competition groups:
  the recurring tracks (Major Season, Minor Season, Chaos Cup,
  Ogretoberfest, and so on) that `competitions.json5` and `trophies.json5`
  classify instances and trophies into. Not a dedup file in the usual sense —
  like `trophies.json5`, nothing else creates competition groups, so this is
  the sole source of the catalog.
  Every group also carries a required `namePattern` that TP competition
  import uses to classify a brand-new instance automatically.
- `eras.json5` — the authoritative era catalog: the 8 eras' names, league,
  dates and rules sets, each era keyed by its plain name under the `Name`
  system. The order of an era's rules sets matters: where one has to be
  chosen, the last-listed one is preferred. The BBL and TP importer configs
  hold only era names and source-specific mapping, and find each era by its
  `Name` id. `competitions.json5` in the same batch references these eras.
- `rules-sets.json5` — the rules-set catalog: the six rules sets CRP, CRP+,
  BB2016, BB2020, DB2021 and BB2025, each keyed under the `Name` system by its
  **bare name** (`CRP`, not `name:crp`), with the format of each position
  characteristic. The BBL and TP importers attach their own source ids to
  these rows. No other file in the batch declares rules sets.
- `competitions.json5` — every known competition instance, each with its
  curated [competition group](data-file-format.md#competition-groups) and the real
  data needed to create the row. Classification has to happen
  here, ahead of the BBL and TP importers, because `tools/import-tp`'s awards
  import resolves a trophy by the competition's group name. Renaming stays in
  batch 002.
- `races-and-positions.json5` — BBL/TP race and regular position name
  variants. `positions_race_eras` availability restoration is curated
  separately, in `position-availability.json5` (see below). Source importers
  set a race's or position's name only when they create it, so the names here
  stick.
- `coaches.json5` — BBL's partial name vs. TP's full name for the same coach.
- `teams.json5` — team name variants. Source importers set a team's name only
  when they create the team, so the name here sticks.
- `star-players.json5` — star player `Position` rows. Both BBL and TP
  importers attach a `Name` external id equal to the star's bare name across
  all three star-position code paths (the roster-catalog path, the
  inducement-hire path, and the Big Guy mercenary fallback — see
  [file-format-rosters.md](../import-tp/file-format-rosters.md)).
  Star players whose names match verbatim between the two systems therefore
  dedupe automatically via that shared `Name` external id, so this file is
  needed only for genuine spelling mismatches where BBL and TP disagree —
  smart vs. straight quotes, a leading "The", trailing epithets — which are
  deliberately left unmerged rather than guessed at, for the same reason
  `races-and-positions.json5` leaves ambiguous position renames unpaired: a
  wrong guess would silently conflate two different star players' rows.
- `spp-award-values.json5` — the standardised SPP award table. It declares no
  rules sets itself: it references the ones `rules-sets.json5` declares, by
  bare name under the `Name` system.
- `trophies.json5` — the curated catalog of known trophies,
  split between team and player recipients, from BBL's own `p=tt`/`p=ppr`
  legend pages plus the TP-only Ogretoberfest and the three Dungeon Bowl
  placements. Some of the player entries are group-scoped duplicates of a BBL
  player-trophy label that BBL awards in more than one competition group,
  keyed by a composite `${label}-${groupName}` external id.
  Not a dedup file in the usual sense — nothing else creates trophies yet, so
  this is the sole source of the catalog.

  Every entry also carries an `awardRuleKind`, saying where the trophy's
  winner comes from. Pick `direct_source` when the source data already records
  the winner and the BBL/TP importers create the award; `manual` when nothing
  determines the winner mechanically (a coaches' vote, a D3 roll) and each
  winner is curated by hand in batch 002's `trophy-awards.json5`
  (see below). Both describe how the league hands the trophy out in their own
  words.

  The other three are computed from imported match events instead, and
  describe themselves: `max_count` for the competition's leader on a count of
  matching events, `max_spp_sum` for its leader on the Star Player Points
  those events awarded, and `career_threshold` for every player who passes a
  lifetime figure, however many that turns out to be.

- `position-characteristics-gap-fill.json5` — gap-fill `position_rules_sets`
  rows: `(position, rules set)` pairs no source importer can ever produce,
  curated early so a source importer can read them back. Also registers the
  positions those rows reference, since nothing else in this batch does.
  Currently one entry, Giant Mercenary under BB2020, which `tools/import-tp`
  reads for its mercenary hires.
- `skills.json5` — the skills that exist only in CRP/CRP+/BB2016, plus the
  category table (`skill_rules_sets`) for **every** skill under **every** rules
  set. A missing row means the rules set does not have that skill, and the BBL
  and TP skill imports read these rows back before recording a starting skill —
  so an uncurated (skill, rules set) pair becomes an import error naming this
  file. `unique` is the only marker a star player's exclusive skill has.

  A `skillRulesSets` entry may also carry `isElite: true`. That is BB2025's
  orthogonal "elite" marker on a handful of skills — Block, Dodge, Guard and
  Mighty Blow — that cost more player value to pick than a non-elite skill,
  not a restriction on which skills can be picked. It is not another
  category, so it is a separate boolean. The field is optional and defaults
  to `false`; only the four BB2025 elite rows spell it out, and no rules set
  older than BB2025 has the concept at all.

- `keywords.json5` — the sole source of every BB2025 keyword's name and
  `kind` (`species`/`positional`/`special`). No downloaded source names a
  keyword at all — `tourplay.net` exposes only the opaque numeric codes it
  assigns each one — so this file's hand-curated rows are the entire
  catalogue, each carrying its `tourplay.net` numeric code as an external id.
  That id is what `tools/import-tp` resolves a `race` array code, or a
  Hatred/Animosity target code, back against.

### Position renamed across rules-set generations

TourPlay assigns a **fresh numeric position id for every rules-set generation**
of a roster — whether or not the position's name changed. Blood Bowl also
renames the occasional roster slot at a rules-set boundary while it stays the
same slot: Lizardmen's "Skink Runner Lineman" became "Skink Lineman" in BB2025,
Dwarf's "Dwarf Blocker Lineman" became "Dwarf Lineman", Norse's "Norse Raider
Lineman" became "Norse Raider", and Underworld Denizens' "Underworld Troll"
became "Troll".

Position matching is strictly by external id, never by name text, so an
unregistered new-generation id creates a brand new, disconnected `positions`
row. The position's characteristics history then splits across two rows, and
[review-race](../review-race/index.md) reports "missing" for every rules set
the other row's era does not cover — even though it is genuinely one position.

The fix, and the convention for any future rename, is to register **every
generation's id on the one existing curated row** in
`races-and-positions.json5` rather than letting a second row appear. Batches
001 and 002 are applied once and never edited (see
[Batches](batches.md#changing-curated-data)), so a rename made today goes in a
new batch: an entry for the position carrying its current `name` and
the complete set of external ids, new ones included. The bullets below describe
what that entry must contain, as they did for the original files:

- Add the new id to the existing entry's `externalIds`; never remove the older
  one. Order the array BBL id, newest TP id, older TP id(s), `Name` id.
- Where the name changed, set the entry's `name` to the **current** name.
  Keep the `Name` id it was first curated under, and also list every
  `<race>: <source name>` id the BBL/TP importers derive for the same row
  (after it): those derived ids are what `position-characteristics.json5` and
  `position-availability.json5` reference, and listing them here makes every
  pairing visible to the curated-data tests.
- Every `position-availability.json5` entry sharing a `Name` id with an entry
  here carries the same `name` (a test enforces it). Batch 002
  renames the position, so a different spelling there would flip the
  row's name on every run. Which spelling: the position's current (BB2025)
  name as TP uses it, falling back to the name in the batch 001 file when
  TP has no data for the position.
- `position-characteristics.json5` requires no change: each entry is keyed by
  the position's `Name` external id, not a display name, so the renamed row's
  merged identity (with both old and new ids registered) resolves the reference
  correctly. The same holds for batch 001's
  `position-characteristics-gap-fill.json5`, except that its own `positions`
  entries carry a display `name` that must be kept current like any other.
  Batch 002's `position-skills.json5` is keyed the same way, by the
  position's `Name` external id, so it needs the identical no-change treatment.
- Leave a comment on the entry naming each source, its id, and which generation
  that id belongs to, so the next curator can tell a genuine rename from a
  spelling difference between the two sources.

Only merge ids you can positively confirm — same race, same roster slot, same
characteristics — against locally downloaded source data. An ambiguous rename is
deliberately left unpaired rather than guessed at, for the same reason
`star-players.json5` leaves ambiguous star names unmerged: a wrong guess
silently conflates two different positions' histories, which is far harder to
notice and undo than a missing merge.

## Known batch 002 cleanup files

`data/batches/002-initial-cleanup/*.json5` files run once the BBL and TP importers
have created their records, to fix up names or attach external IDs the source
systems could not supply:

- `coaches.json5` — TP usernames replaced with a readable coach name. These
  names are pseudonymized (see [Data layout](index.md#data-layout)), so this is
  where a coach's displayed pseudonym is set. Source importers set a coach's name only when they
  create the coach, so a name set here sticks.
- `competitions.json5` — rename-only: classification lives in the
  batch 001 (see above). Its 36 entries normalize the
  recurring numbered competitions the two source systems named inconsistently
  (`Season N` / `Major Season N` / `tLoEGBBL Säsong N` all become `Major
Season N`; stray prefixes are stripped from Ogretoberfest, Chaos Cup and
  Dungeon Bowl entries; each track's unnumbered first instalment — e.g. bare
  `Chaos Cup` — is numbered `1`; and BBL's three identically-named `Reserves
Rumble` events become `Reserves Rumble 1`–`3`). Batch 001
  file already creates these under their canonical names and source importers
  never rename an existing competition, so this pass only changes a row a
  source importer created before it was curated there.
- `skills.json5` — restates the canonical name of every skill registered under
  more than one spelling, with the same external ids as batch 001's
  `skills.json5`. Batch 001 normally creates these skills first and source
  importers never rename an existing one, so this only changes a skill a
  source importer created before it was curated there.
- `position-characteristics.json5` — hand-curated Move/Strength/Agility/Armour
  values for the three older rules sets no importer can supply correctly (CRP,
  CRP+, BB2016); `tools/import-bbl` deliberately writes no row for a rules set
  whose `agilityFormat` is `'bare'`, which is exactly those three. It sits in
  a batch applied after the sources because its position references use the
  "`<raceName>: <positionName>`" `Name` external id that only
  `tools/import-bbl` creates, so those positions have to exist first. A
  _gap-fill_ entry — a `(position, rules set)` pair no importer can ever write
  — goes in batch 001's `position-characteristics-gap-fill.json5`
  instead (see [Position characteristics](data-file-format.md#position-characteristics)).
- `position-availability.json5` — hand-restored `positions_race_eras`
  availability the source data cannot evidence, from the rulebook rosters.
  It is applied after the sources for the same reason as the file above,
  spelled out in more detail: many of its position references use the
  "`<raceName>: <positionName>`" `Name` external id that only
  `tools/import-bbl`'s position importer creates. Curating before the
  importers would create an orphan position row
  under that id, and BBL's later upsert of the same real position would then
  see its own external id and that `Name` id point at two different rows,
  throwing `PositionUpsertConflictError`. Curating after ensures BBL has
  already established the position's identity, so these references resolve
  onto the existing row, not a duplicate.
- `trophy-awards.json5` — hand-curated winners of the two
  [`manual`-kind](#known-batch-001-dedup-files) trophies
  (Season MVP, Gudarnas Förkämpe), for which no importer records a
  winner. It is applied after the sources because each entry references a
  competition and a player by external id, both created by the BBL/TP
  importers. An entry may also name a `grantedSkill`, the skill the trophy
  gave the player outside their advancements (see
  [trophy awards](../game-concepts/trophies/index.md#trophy-award)); leaving
  it out leaves any stored one alone. A later batch can replace a granted skill
  but not remove one, because an entry has no way to say "no skill".
- `position-skills.json5` — hand-curated starting skills
  (`position_rules_set_skills`) for CRP, CRP+ and BB2016, one entry per
  (position, rules set) carrying that position's whole skill list. Each entry's
  pair must already be curated in `position-characteristics.json5`, and each
  skill must have a category for that rules set in `skills.json5`; both are
  asserted by `curated-data-skills.spec.ts`. Star players under these three
  rules sets are absent because they have no curated characteristics to hang a
  starting skill off.
  The `positionRulesSetSkillCategories` section (fields `position`, `rulesSet`,
  `primary` and `secondary`) uses the same (position, rules set) keying to
  record the skill categories a position may take as primary and secondary;
  only learnable categories are allowed (no trait or unique), a category may
  appear once across both lists, and each entry is the pair's complete set.

### Expected first-run import errors

`skills.json5`'s curated category table (`skill_rules_sets`) was fully
reconciled against every real BBL/TP skill name at the time it was written, so
a from-empty-database run of the BBL and TP importers against the same
downloaded data should see few or no "no curated category for rules set"
`ImportError`s. Any that do occur can only ever name `BB2020`, `DB2021`, or
`BB2025` — the only rules sets BBL and TP write starting skills to.
[`skills.json5`](#known-batch-001-dedup-files) does not curate
CRP/CRP+/BB2016 categories for every skill name — but BBL is deliberately
excluded from writing to those three rules sets (see
[import-bbl/file-format-teams-players.md](../import-bbl/file-format-teams-players.md#pt-pages)), and the TP eras'
curated rules sets in `eras.json5` (Third era, Second Dungeon Bowl era and
Fourth era) are only `BB2020`, `DB2021` and `BB2025`, so neither importer can
ever produce a curation-gap error for CRP, CRP+, or BB2016.

The gap this error guards against is an ongoing one, not a one-time backlog:
as `download-tp` and BBL scraping pick up new skills over time — a newly
published star player, a newly observed skill variant — those will surface as
curation gaps needing a `skills.json5` update when they do. A skill with no
category there is reported and left out of that position's starting skills
rather than blocking the rest of the import.

A second, narrower error comes from the same curated rows: the TP importer
cross-checks each starting skill's `isElite` against the curated value and
reports an `ImportError` naming this file when the two disagree, once per
(skill, rules set) pair. It can only ever name `BB2025` — TP publishes the
marker on BB2025 skill masters only, and BBL supplies `false` unconditionally
because it has no concept of eliteness and is excluded from writing BB2025
starting skills anyway. Unlike the missing-category error, the starting skill
is still recorded: only the curated flag disagrees. Such an error means either
that BB2025 changed which skills are elite, or that TP started publishing the
marker on a skill this file has not caught up with — fix the curated row.

## Batch 003

`data/batches/003-reset-curated-names/` restates the curated name of
every coach, team, race, position, competition and skill that batches 001 and
002 curate; see [Batch history](batch-history.md#003-reset-curated-names) for what it does and why. A new curated
rename goes into a new batch, restating `name` and the row's `externalIds`.

## Batch 004

`data/batches/004-advancement-costs/advancement-costs.json5` holds the SPP
cost of advancements 1 to 6 under every rules set. CRP, CRP+ and BB2016 share
the thresholds 6, 16, 31, 51, 76 and 176 SPP; each row stores the gap to the
previous threshold (6, 10, 15, 20, 25, 100), not the threshold, and the
file's header comment shows the derivation. BB2020, DB2021 and BB2025 price an
advancement by what the coach takes, so each has one row per kind for every
advancement number (BB2025 has no random secondary skill). The header comment
tabulates these costs and `curated-data-batch-004.spec.ts` pins them and
checks the fixed-threshold running totals. The rules sets are referenced under
the `Name` system by bare name, as batch 001 declares them.

Three more rows hold tLoEG's house rule under each of CRP, CRP+ and BB2016:
league `{ system: 'tloeg.bbleague.se', id: 'tLoEG' }`, advancement 7, kind
`granted_skill`, skill Fan Favourite, cost 125, so a tLoEG player reaches it
at 176 + 125 = 301 SPP. The header comment records the rule and the rules
sets it applies to, and `curated-data-batch-004.spec.ts` checks that the
league rows exist only for CRP, CRP+ and BB2016 and bring each total to 301.

`data/batches/004-advancement-costs/position-skill-categories.json5` holds the
primary and secondary skill categories of each position under a rules set.
Every entry is the pair's complete set: the sync flags any category an entry
leaves out as removed. Only learnable categories are allowed (general,
agility, passing, strength, mutation, devious), and a category is never both
primary and secondary. The rulebooks' letter codes map as G general, A
agility, P passing, S strength, M mutation, D devious; the Normal column is
primary and the Double column secondary. CRP+'s source (NTBB2015) has only a
Talent column, so CRP+ takes primary from it and secondary from the same
position's CRP entry; mutation that NTBB2015 allows only on a doubles roll is
secondary. The few CRP+ positions with no CRP entry come from the developer's
physical rulebooks, except Slann. BB2016 comes from the Teams of Legend PDF for
the teams it lists, and from the developer's physical BB2016 rulebook for the
rest except Slann. Slann's CRP+ and BB2016 categories come from NTBB2015:
primary from its Talent column, secondary every other category except mutation.
`curated-data-batch-004-skill-categories.spec.ts` checks that every CRP,
CRP+ and BB2016 position with curated characteristics has an entry. A
gap-fill entry must never name a pair TP's official team list supplies,
because the next TP import would replace it with TP's set.

`data/batches/004-advancement-costs/trophy-awards.json5` names the free
mutation each Gudarnas Förkämpe award granted, as a `grantedSkill` on an entry
that otherwise repeats the award's trophy, competition and player. Each skill
was identified from the downloaded BBL/TP data as the player's gained
mutation; an award the data does not settle carries no skill.
`curated-data-batch-004-trophy-awards.spec.ts` pins every entry.

## Batch 005

`data/batches/005-tp-advancement-orders/player-advancement-orders.json5` holds
the advancement order of five TP players (Kalle Kvist, Friska Fläkten,
K'Lent, Gruamax and Nadiddnur), as the TP feed's "New skill/characteristic"
notifications list their advancements oldest first; for Nadiddnur, whose
first skill is not in the feed, the price of the one notification and the
order of TP's skill row ids place it. Players are referenced by
TP line-up id and skills by curated name; the header comment records how the
orders were chosen. `curated-data-batch-005.spec.ts` pins every entry and
checks that each skill is one batch 001 declares.

## Batch 006

`data/batches/006-bb2016-gutter-runner-skills/position-skills.json5` adds
Weeping Dagger to the BB2016 starting skills of Skaven: Gutter Runner. Batch
002's `position-skills.json5` curates BB2016 starting skills for fourteen
races from the Teams of Legend PDF. For the other ten (Human, Orc, Dwarf,
Skaven, Dark Elf, Elven Union, High Elf, Wood Elf, Nurgle and Slann), the
developer checked every position: the nine other than Slann against the
physical BB2016 rulebook, Slann (which that rulebook does not cover) against
Narrow-Tier Blood Bowl 2015 (NTBB2015.pdf). All of them matched except the
Gutter Runner, which this batch corrects.
`curated-data-batch-006.spec.ts` pins the entry and checks that its pair and
skills are curated in batches 002 and 001.
