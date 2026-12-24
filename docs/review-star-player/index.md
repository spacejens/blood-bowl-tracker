# review-star-player

`tools/review-star-player` renders a side-by-side HTML report of everything known
about a sampled set of star players: each import source's **raw** view of a star's
identity, its per-rules-set characteristics, its starting skills, its BB2025
keywords, and its hire eligibility, next to what the importers and hand curation
actually stored in `positions`, `position_rules_sets`, `position_rules_set_skills`,
`position_rules_set_keywords` and `positions_race_eras`. Like
the other review tools it is a review aid for a human — it cannot decide what is
"correct" on its own, because the interpretation logic it deliberately does not run
is the thing being reviewed. A change to what any of the three importers stores
for star players usually needs a matching renderer change here.

## Why star players get their own tool

`tools/review-race` deliberately excludes star players from its per-race panels: a
star is not owned by one race, and repeating it across every race that can hire it
would add little review benefit (issue #852, closed as not-a-bug). That left star
data reviewed by nothing. Hire eligibility is the part most worth scrutinising,
because `tools/import-bbl`'s star-player exception links a star as available in
essentially every era its races span, rather than deriving eligibility from the
source.

**Architectural boundary:** the raw-source panels never depend on
`packages/game-data`, `packages/parse-tp`, `packages/import`, `tools/import-bbl`,
`tools/import-tp`, `tools/import-manual`, **or on `tools/review-race`** — not for
parsing, not for lookups, and not for "safe" shared domain knowledge such as BBL
page selectors or TP field names. Code that looks duplicated from those tools — the
BBL page selectors, the TP `teamRace`/mask field names, the JSON5 shapes — is
duplicated on purpose: sharing it would let a bug agree with itself instead of
showing up as a difference. That rule covers the **domain-specific** half only. The
domain-agnostic scaffolding (HTML fragment assembly, timestamped report writing,
JSON5 config loading, the `DataTypeReviewer`/`Stratifier` plug-in contracts and the
app-module wiring) is shared with the other review tools through
[`packages/review-harness`](../review-harness/index.md) — it never touches a raw source's meaning, so it cannot
agree with itself about one. Locating and byte-decoding a BBL mirror file is shared
on a similar basis, via [`packages/read-bbl-mirror`](../read-bbl-mirror/index.md): it carries no BBL-page-type
awareness or HTML parsing, so depending on it does not weaken the boundary above. Locating, listing and parsing download-tp's files is shared via [`packages/read-tp-files`](../read-tp-files/index.md), which carries no TP file interpretation.
Walking the curated batches is shared via `packages/review-harness`'s
`ManualBatchReaderService`. It shapes no entry, so every reading of what a curated
entry means still happens in this tool; it only lists the batches and their files in
order, parses them (JSON5) and pools each top-level array.
Reading one field of a raw file leniently is shared too, via `LenientPropertyService`: it knows no field name, and every check of what a field holds stays in this tool, so one malformed field degrades only that field. Containing one failing section to a note, so the panel's other sections still render, is shared via `SectionRenderService`; each section's note names the section.
The rules set format fields of a database row are typed with
`packages/api-contract`'s `RulesSetFormats`. Only that shape is shared: how a
raw source is parsed, which copy of it is fresher and which way a characteristic
improves are decided in this tool.

## What it does

1. Samples star players across the strata below (`starsPerStratum` stars, default 3,
   per stratum — see Configuration; a star player is the sampled unit):
   1. **Star player has no BBL data** — stars with no `positions_external_ids` row
      for the BBL external system. A DB-only check — it does not look at the
      downloaded BBL mirror files.
   2. **Star player has no TP data** — stars with no `positions_external_ids` row
      for the TP external system. Same DB-only check as above, scoped to the TP
      external system.
   3. **Star player has no manual curation entry** — reads every curated
      star entry (`isStarPlayer: true`) across the batches itself (there is no
      external-id space for manual curation to check in the database): every
      star is compared by name or external id against those entries.
   4. **Star player's characteristics changed between rules sets** — stars whose
      move, strength, agility, passing or armour differs between two rules sets
      they have `position_rules_sets` rows for. A pure DB self-join.
   5. **Star player is missing characteristics for a rules set it is hireable
      under** — stars whose stored eligibility implies a rules set they have no
      `position_rules_sets` row for. This is the exact shape
      `tools/import-bbl`'s star-player exception produces, so it is the stratum
      most likely to earn its place in a run.
   6. **Star player has characteristics for some, but not all, rules sets it is
      hireable under** — narrower than stratum 5: only stars with partial,
      inconsistent coverage (at least one rules set with a row and at least one
      without), which is a genuine inconsistency rather than a blanket gap.
   7. **Star player has a rules set with characteristics but no starting skills**
      — stars with a `position_rules_sets` row and no matching
      `position_rules_set_skills` rows. Not proof of a bug by itself — this is a
      sampling stratum, not an assertion — but the exact shape a lost import step
      would take.
   8. **Star player has no unique-category skill under any rules set** — stars
      whose stored skills, across every rules set, include no `unique`-category
      skill. Every star has its own exclusive skill, unlike an ordinary position,
      so a star missing one under every rules set is a stratum worth sampling
      even though some stars genuinely carry no exclusive skill.
   9. **Star player has no keyword recorded under BB2025** — stars with a BB2025
      `position_rules_sets` row and no matching `position_rules_set_keywords` row.
      A stratifier only ever sees the database, so this is the closest
      DB-expressible signal that a keyword was dropped somewhere in the import.
   10. **Star player hireable by more than one race** — the mercenary case, and
       the one `tools/import-bbl`'s star-player exception can inflate.
   11. **Star player hireable by exactly one race** — the rarer, effectively
       roster-embedded case, where a wrongly narrow eligibility row hides.
   12. **Random sample** — a plain random sample of star players, with no selection
       criteria of its own.

   Each stratum declares one or more `sources`, but the sampler
   (`star-player-sampler.service.ts`) samples every stratum exactly once, using
   only the first source it declares — never once per declared source. A stratum
   that finds nothing produces exactly one gap, reported as a warning, never a
   failure.

2. Adds every override entry listed in `overrides`, whatever the strata picked.

3. For each sampled star player, renders two panel pairs.
   - **star-player** — who the star is and what it brings onto the pitch. The
     left panel ("Raw sources (BBL / TP / manual curation)") stacks identity,
     characteristics, starting skills and keywords, every source sub-heading
     naming both aspect and source (`Identity — BBL`,
     `Characteristics — BBL (current page values)`, `Starting skills — TP`,
     `Keywords — TP`, and so on). The right panel ("Imported (database)")
     stacks the same four aspects under plain `Identity`, `Characteristics`,
     `Starting skills` and `Keywords` sub-headings. A part that fails to render
     shows a failure note naming its aspect in its own place only, and the rest
     of that panel still renders.
     - **Identity** — left: BBL's page (typID, page name, inducement price, the
       "Can play for" line, skills), TP's per-rules-set catalog entries (name,
       rules set, cost, special rule, eligible-roster count), the curated
       `star-players.json5` entry, and a `BBL / TP name agreement` verdict that
       treats apostrophe style, quote style, case and a duo star's
       parenthesised partner as expected differences (anything else renders as
       a highlighted `MISMATCH` row). Right: the stored `positions` row,
       `is_star_player`, an explicit **"Cost — not stored"** row (the table has
       no cost column), and every external id.
     - **Characteristics** — left: BBL's single undated page stat line, TP's
       per-rules-set values, and the curated `position_rules_sets` entries
       (from both `position-characteristics.json5` and
       `position-characteristics-gap-fill.json5`, which reference a star by its
       bare name). Right: the stored rows, one per rules set the star's
       eligibility implies, each in that rules set's own display format, with
       a highlighted `missing` row for a rules set with no stored row and a
       highlighted trailing row for a stored row no era implies.
     - **Starting skills** — left: BBL's single, rules-set-less
       starting-skills cell; TP's per-rules-set skill list, with
       `specialRuleName` merged in as the star's own unique skill and any skill
       TP names by an id no downloaded roster file explains shown as
       `skill master #<id>`. There is no curated sub-section — the curated
       files carry no star starting skills. Right: one row per rules set the
       star's eligibility implies, with a highlighted `missing` row for a rules
       set with no stored skills and a highlighted trailing row for a stored
       skill under a rules set no era implies. The two sides are deliberately
       not diffed: BBL's skills carry no rules set at all and TP names skills
       by a per-rules-set id, so matching them up would mean re-running the
       importer's own resolution — the thing under review.
     - **Keywords** — left: one TP row per rules set TP publishes an entry for
       this star under, showing its numeric keyword codes — merged from the
       `race` array, the `positionTypes` bitmask and the `isBigGuy` flag —
       resolved against the curated catalogue (`Goblin (111)`), alongside the
       raw `positionTypes` and `isBigGuy` values so a reviewer can check the
       decode without reading the JSON by hand. A code the catalogue does not
       name is highlighted (`777 — not curated`). There is no BBL sub-section
       (BBL has no keyword concept) and no separate catalogue listing (each
       row already names its curated keyword). Right: the stored
       `position_rules_set_keywords` rows, one row per rules set the star's
       eligibility implies. A rules set with a characteristics row but no
       keywords shows `none`; a rules set with no characteristics row at all
       shows a highlighted `missing (no characteristics row)`, whereas the
       starting-skills view shows a highlighted plain `missing` for a rules set
       with no stored skills. As with
       skills, the two sides are never diffed — TP's codes are resolved through
       this tool's own curated catalogue, not the database's.
   - **star-player-hire-eligibility** — kept as its own pair because it has its
     own comparison and is the longest raw panel. Left: BBL's `Can play for:`
     line verbatim in a column of that name (BBL phrases eligibility as a team
     special rule, not a race list, so it is shown rather than compared), the
     `teamRace` codes TP's `availableLeagues`/`availableTeamSpecialRules` masks
     make the star hireable by (including `selectable*` halves, official and
     legacy rosters only), the curated `raceEras` pairs, and a race-count
     verdict comparing the database's distinct race count against TP's: a
     highlighted `WIDER IN DB` when the database claims strictly more races
     than TP's masks support, a highlighted `NARROWER IN DB` when it claims
     strictly fewer, and a non-highlighted
     `counts match (race identity not compared)` when the counts are equal — a
     count match does not confirm the two sides agree on _which_ races those
     are. Right: one row per stored `(race, era)` pair, headed by the
     distinct-race count.

4. Writes the report under `tools/review-star-player/output/` (gitignored) with a
   timestamp in the filename, and prints where it landed.

Strata that match nothing, and override ids that are not in the database, are
reported as gaps in the report (and as console warnings) — never as failures. Each
stratum is sampled exactly once, using the first source it declares, regardless of
how many sources it lists.

## Configuration

```bash
cp tools/review-star-player/review-star-player-config.example.json5 tools/review-star-player/review-star-player-config.json5
```

| Key | Meaning |
| --- | --- |
| `database.url` | Connection string of the database holding the imported data (required) |
| `starsPerStratum` | Star players sampled per stratum (default 3) |
| `bbl.dataDir` / `tp.dataDir` | The same downloaded data directories `tools/import-bbl` / `tools/import-tp` read |
| `manual.dataDir` | `tools/import-manual`'s committed `data/` directory, holding `batches/` (every batch is read) |
| `overrides.bbl` / `overrides.tp` / `overrides.manual` | Star players always included — BBL's numeric typID, TP's own spelling of the star's name, or (for manual) the star's stored name |
| `outputPath` | Base path each report is written next to, timestamped (default `output/report.html`) |

The tool finds BBL and TP records by their shared external-system names
(`tloeg.bbleague.se` and `tourplay.net`), so they are not configured.

Relative paths resolve against the working directory, which is
`tools/review-star-player/` when the tool is run as documented below.

## Running it

The stack must be running and already imported into.

```bash
pnpm --filter @blood-bowl-tracker/review-star-player run build
pnpm --filter @blood-bowl-tracker/review-star-player run start
```

Exit codes: `0` with `Reviewed <N> star player(s); report written to <path>.` on
success; `1` with `Review failed: <error>` when the database is unreachable or the
config is unusable.

The tool's entrypoint runs on [review-harness](../review-harness/index.md)'s
`runReviewCli`.

A run scans every downloaded `teams/<rulesSet>/*.json` file once, and every one of
the roughly 216 BBL `p=pt` position pages once, the first time any star needs the
name fallback — the slowest part of a run by a wide margin, when it happens. That
cost is the price of not reusing the importers' readers, which are code under
review.

The tool only reads game data. It does connect through `packages/db`'s `DbModule`,
which applies any pending migrations on connect — against a stack deployed from the
same branch that is a no-op.
