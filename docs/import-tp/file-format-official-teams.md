# `teams/<rulesSet>/rosters_masters?ruleSet=<n>.json` (official team list)

Temporary notes on TP's official team list response, used to coordinate
between development sessions. **Remove an entry once its detail is fully
encoded in code** — the code is the source of truth at that point.

See [file-format.md](./file-format.md) for the other pages. Unlike every other
file documented there, this one is not per competition: it is TP's canonical,
league-independent list of the races, positions and star players a rules set
allows.

## Where it comes from

TP's teams page (`https://tourplay.net/en/blood-bowl/teams`) issues exactly one
API request, `rosters/masters?ruleSet=<n>`, and every race, position and star
player of that rules set arrives in it. Clicking a race on the page issues no
further request — the page only re-renders what it already has — so there is
nothing to scrape per race.

The page's four rules-set tabs are labels only; the downloader does not read
them. Each maps to the `ruleSet` query parameter:

- `Blood Bowl Official BB2025 · BB7` → `ruleSet=25` (BB2025)
- `Secret Bowl Unofficial BB2025 · BB7` → `ruleSet=25` (BB2025)
- `Blood Bowl Official BB2020 · BB7 · GutterBowl` → `ruleSet=20` (BB2020)
- `Dungeon Bowl OfficialDB2021` → `ruleSet=21` (DB2021)

Two consequences:

- The tab labels are marketing copy, not rules set names, so
  `OfficialTeamsDownloaderService` selects a rules set by the `ruleSet` id it
  maps each configured rules set name to, and requests that API URL directly
  over plain HTTP (with the teams page as referer) in one shared session. That
  rules-set-name → `ruleSet` id map lives in `packages/tp-paths`'
  `TpOfficialTeamsPathsService`, shared with the live import. The downloader
  never loads the page, so nothing in it depends on the page's DOM.
- The official BB2025 list and the unofficial "Secret Bowl" one are **the same
  response**; the page splits them client-side by each roster's
  `teamRosterType`. There is no separate Secret Bowl download.

The downloader stores one response per configured rules set, so each
`teams/<rulesSet>/` folder holds exactly one file.

## Response shape

Top level, three arrays (all always present; DB2021's `starplayerMasters` is
empty):

```json
{ "rosterMasters": [], "starplayerMasters": [], "inducementsMasters": [] }
```

Observed sizes: BB2025 — 125 rosters / 568 positions / 66 stars / 17
inducements; BB2020 — 39 / 192 / 67 / 49; DB2021 — 8 / 96 / 0 / 10.

### `rosterMasters[]` — one race/team roster

- `id` — `152`, TP's roster master id (not the per-team roster id).
- `name` — `"Black Orc"`, the race's display name.
- `teamRace` — `"BlackOrc_BB2025"`, the race code the rest of the TP import
  keys races by.
- `teamRosterType` — `0` official, `1` legacy, `3` Secret Bowl (unofficial),
  `4` experimental. BB2025 has 31 / 1 / 93 / 1 of them, BB2020 29 / 9 / 1 / 0,
  DB2021 8 / 0 / 0 / 0.

  **The import takes types `0` and `1`, and drops `3` and `4`** — 93
  rosters (401 positions) of BB2025, 1 (4) of BB2020, none of DB2021 — with
  one exception: BB2025 Slann (`Slann_BB2025`, the only type `4` roster in any
  rules set) is imported although TP flags it experimental, and, like a legacy
  roster, it counts as not official. The exception is by race code, so any
  other experimental roster TP adds stays out until it is added by hand. "Legacy"
  is not "unofficial": it is an older, superseded generation of an official
  roster that leagues really played, and the recorded league data fields those
  rosters' positions (BB2020's `Slann` and `Vampire` legacy rosters are used
  by real teams, and their position ids appear on real players). Types `3` and
  `4` are otherwise genuinely non-canonical and stay out.

  Because official and legacy rosters of one logical race share a display
  name (BB2020 `Norse_BB2020` + `Norse`, `Amazon_BB2020` + `Amazon`,
  `Vampire_BB2020` + `Vampire`, `ChaosDwarf_BB2020` + `ChaosDwarf`; BB2025
  `HighElf_BB2025` + `HighElf_BB2025_Legacy`), the importer's grouping by
  display name merges each such pair into one race carrying both codes — the
  same mechanism it already uses for a race's per-rules-set code variants.

- `ruleSet` — `25`, the same value on every entry in one response.
- `tier` — `3`. Always present.
- `prizeReRoll` — `60000`, the re-roll cost. Always present.
- `apothecary`, `necromancer` — `true` / `false`. Always present.
- `maxBigGuys` — `1`. Optional (absent on rosters with no cap).
- `teamSpecialRules`, `selectableTeamSpecialRules` — `262400`, `0`. Bitmasks,
  always present.
- `leagues`, `selectableLeagues` — `1`. Bitmasks, optional (mostly absent
  under BB2020 and DB2021).
- `lineUpMasters[]` — the roster's positions, see below.

`teamRace` carries a rules-set suffix on every official and legacy BB2025
roster (`Dwarf_BB2025`, `HighElf_BB2025_Legacy`), while BB2025's Secret Bowl
rosters are mostly bare (`Squig`, `Hobgoblin`, with `SavageOrc_2020` the
exception). DB2021's eight codes are all bare (`CollegeOfFire`). BB2020 is
mostly bare (`Dwarf`, `Norse`) with five suffixed codes: the four official
`Norse_BB2020`, `Amazon_BB2020`, `Vampire_BB2020` and `ChaosDwarf_BB2020` —
each of which coexists with a bare, legacy roster of the same display name —
plus the Secret Bowl `Bretonnian_2020`. This matches what
[`rosters_<id>.json`](./file-format-rosters.md) already sees.

### `rosterMasters[].lineUpMasters[]` — one position

- `id` — `929`, **the numeric TP position id**. The same id space
  `lineUpMasterId` uses in match rosters, so registering these ids makes
  roster-embedded players resolvable.
- `rosterMasterId` — `152`, back-reference to the owning roster.
- `position` — `"Goblin Bruiser"`, the position name, unique within a roster.
- `quantity` — `16`, the maximum allowed on a team.
- `cost` — `45000` gold pieces.
- `ma`, `st`, `ag`, `av`, `pa` — `6`, `2`, `3`, `8`, `4`. Always present
  integers; `pa: 0` means "cannot pass".
- `skills[]` — always present, may be empty. See below.
- `skillNormal`, `skillDouble` — `129`, `26`. Bitmasks of the skill categories
  the position may take as primary (`skillNormal`) and secondary
  (`skillDouble`):
  - `1` Agility
  - `2` General
  - `4` Mutation
  - `8` Passing
  - `16` Strength
  - `128` Devious (BB2025 only)

  So `129/26` is primary Agility + Devious, secondary General + Passing +
  Strength. The mapping is inferred from the data and confirmed against the
  physical rulebooks.

  Bits `32` and `64` appear on no position in any rules set. They are
  unobserved and unconfirmed (plausibly Trait and Unique). The importer
  rejects any bit outside the six above, which fails that file's import.

  A category set in both masks of one position is corrupt source data. It
  does not occur in the imported rosters (`teamRosterType` 0 and 1). The
  parser gives that position empty categories and a `skillCategoriesError`
  naming the roster and position, so only that position is reported as an
  error and every other position imports normally.

  Stars carry no categories: BB2020 stars have `0/0`, and BB2025 stars omit
  both fields. The import records the categories in
  `position_rules_set_skill_categories`.

- `iconClass`, `iconVariation` — `"Goblin-Bruiser-Linemen"`, `6`. Presentation
  only.
- `isBigGuy` — `true`. Optional; absent means false.
- `race[]` — `[111]`, or `[112, 121, 110]` for a position open to several
  species. BB2025 only: numeric ids in the 100–133 range identifying the
  player's **species** (100 Dwarf, 101 Elf, 102 Orc, 106 Halfling, 112 Human,
  113 Ogre, 116 Treeman, …), not the team races the entry belongs to.
- `positionTypes` — `1`. Bitmask, optional under BB2025 and absent throughout
  BB2020. One bit per positional keyword, and for the bits 1 to 64 each bit's
  value is that keyword's curated code (see
  [Keyword target decoding](./keyword-target-decoding.md)). DB2021 carries it
  on all 96 positions, with a distinct bit scheme:
  bits 1/2/4/8/16/32/64 mean the same curated positional role as under
  BB2025, but DB2021 also sets an additional bit 128 not used by BB2025 —
  understood as DB2021's own Big Guy signal (11 of its 12 `128` entries also
  carry `isBigGuy: true`), not an 8th positional role. Bit 128 is not a
  curated code itself: it yields the Big Guy keyword code (134), the same one
  `isBigGuy` yields.
- `availableRaces` — `32`. A one-bit-per-team-race bitmask, present on every
  BB2020 (192/192) and DB2021 (96/96) position and all but absent under BB2025
  (1 of 568 — the Secret Bowl Werewolf roster's `Werewolf` position, a literal
  `0`). Identical on every position of one roster, so it is redundant with
  `rosterMasterId` and carries nothing the import needs.
- `specialRuleName` — `"Lycanthrope"`. Optional. The entry's own exclusive
  skill, published as a plain name beside (not inside) `skills`. The importer
  merges it into that entry's starting skills as a name-carrying reference,
  where it resolves against the curated `unique` category in
  `tools/import-manual/data/batches/001-initial-seed/skills.json5` like any
  other starting skill; a missing one is curated in a new batch (see
  [Batches](../import-manual/batches.md)).

### `starplayerMasters[]` — star players, a separate top-level array

Same field set as a `lineUpMasters[]` entry (`id`, `position`, `cost`,
`ma`/`st`/`ag`/`av`/`pa`, `skills[]`, `quantity`, icon fields) plus
`isStarPlayer: true`, and without `rosterMasterId` — a star belongs to no
single roster. Star ids share the same space as position ids (no overlap
observed between the two arrays, nor between rules sets), so a star's `id` is
usable as a TP position external id exactly like a regular position's.

`specialRuleName` (the star's own special rule, e.g. `"Catch of the Day"`) is
always present. It is imported; see above. `linkedWith` (another star's `id`,
for stars hired as a pair) is optional — 6 of 66 BB2025 stars have it.

#### Which races may hire a star

Two parallel bitmasks, AND-ed against the matching pair on each roster. A race
may hire the star when **either** overlaps:

- `star.availableLeagues & (roster.leagues | roster.selectableLeagues)` —
  BB2025's mechanism (60 of its 66 stars).
- `star.availableTeamSpecialRules &
(roster.teamSpecialRules | roster.selectableTeamSpecialRules)` — BB2020's
  mechanism (all 67 stars), and still BB2025's for the 7 chaos/Chaos-Dwarf
  stars whose availability stayed a team special rule.

The `selectable*` halves matter: a rule a race merely _may choose_ still makes
the star hireable by it (BB2025 Norse has `teamSpecialRules: 0` and
`selectableTeamSpecialRules: 1024`, and does get the Favoured-of-Khorne stars).

The two mask spaces are **not** the same bit assignments — they diverge from
bit 8 onward. Bits 0–7 in both spaces match Blood Bowl's published team
special rules: 0 Badlands Brawl, 1 Elven Kingdoms League, 2 Halfling Thimble
Cup, 3 Lustrian Superleague, 4 Old World Classic, 5 Sylvanian Spotlight, 6
Underworld Challenge, 7 Worlds Edge Superleague. From bit 8 the spaces are
distinct:

- `leagues` bit 8 is a separate, broader Thimble Cup grouping from bit 2 —
  bit 2 is Halfling + Gnome alone, while bit 8 additionally covers Wood Elf
  (and its BB2025 variant rosters Eonir, Isha, Kurnous) plus several other
  Old-World-adjacent races (Dryad, Treemen, Lumbria, Giant, Ninja Halfling,
  ForestHalfling, CultOfTaalAndRhya). `leagues` bit 9 is the chaos league
  (Chaos Chosen, Chaos Renegade, Chaos Dwarf, Nurgle, Khorne, Norse, and
  other chaos-aligned rosters). `leagues` has no bit 10 or bit 11 in use.
- `teamSpecialRules` bit 8 is Bribery and Corruption (the Goblin/Dwarf/
  Underworld-adjacent rosters — Black Orc, Dwarf, Goblin, Snotling,
  Underworld Denizens, Squig, Troll, Hobgoblin and its variants, the
  Skryre/Nuln/Gnoblar Dwarf-engineer rosters), bit 10 Favoured of Khorne, and
  bit 11 Favoured of Nurgle.

This was confirmed by decoding both bitmask fields directly from the BB2025
`rosters_masters` and cross-checking every star's resulting race list against
its published availability (e.g. Griff Oberwald → the Old World Classic
teams via `leagues` bit 4, Deeproot Strongbranch → Halfling/Wood Elf/Gnome
via `leagues` bit 8, Max Spleenripper/Scyla Anfingrimm → Khorne via
`teamSpecialRules` bit 10).

Two fields that look like availability and are **not**:

- `star.race[]` (BB2025) is the star's own **species**, the same id space
  `lineUpMasters[].race` uses — Morg 'n' Thorg is `[113]` (Ogre), Deeproot
  Strongbranch `[116]` (Treeman). It says nothing about hireability.
- `star.availableRaces` (BB2020) is a literal `0` on all 67 stars, so it
  carries no information at all.

### `skills[]` — one skill on a position or star

`{ lineUpMasterId, skillMasterId, id }`, where `skillMasterId` identifies the
skill and `lineUpMasterId` points back at the position. Skills that carry a
value add `skillAttributeMasterId` and `skillAttributeMaster`, e.g.
`{ "type": 0, "value": "4+", "id": 3 }` (Loner 4+) or
`{ "type": 1, "value": "+1", "id": 6 }`. Skill _names_ are not in this
response — only the numeric `skillMasterId` (plus the optional
`skillAttributeMaster.value`) — so a skill name lookup is not available from
this file alone.

The name lookup instead comes from scanning the rest of the downloaded
mirror: every real team roster (`rosters_<teamId>.json`) and match snapshot
(`match_*.json`) embeds the full `skillMaster: { id, name }` object wherever
a skill appears, and `SkillMasterNameCollectionService` builds the
`skillMasterId -> name` map by walking every downloaded file once. A
`skillMasterId` this file references but no downloaded roster or match
happens to explain is reported by the positions' skills import as an
`ImportError`, not by this scan — and resolves itself as `download-tp` pulls
more history.

That same embedded `skillMaster` object is also the only place TP's BB2025
"elite" marker appears: an elite skill's master carries `"isElite": true`, and
a non-elite one omits the field entirely rather than writing `false`. It is
present only on BB2025 (`"ruleSet": 25`) skill masters — the BB2020 and DB2021
masters never carry it — and skill-master ids are disjoint across rules sets
(BB2020 Block is id 96, BB2025 Block is id 220), so a single
`skillMasterId -> isElite` map cannot confuse two rules sets. The template
file (`rosters_masters`) carries no `skillMaster` object at all, so it carries
no elite marker either. Beware that TP embeds the same skill master both in
full and as a partial record omitting `ruleSet` and `isElite`, so
`SkillMasterNamesParserService` OR-accumulates the flag rather than letting a
later partial record clear it.

### `inducementsMasters[]`

Not consumed by the import. Shape:
`{ id, name, cost, maxQuantity, inducementType, ruleSet, isInfamous, isWizard }`,
optionally `staffName`, `availableRaces`, `availableSpecialRules`.
