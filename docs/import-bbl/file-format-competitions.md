# BBL source file format: competitions, races and trophies

The competition pages (`se`, `sr` and `ma`), the race list (`tl`) and the
trophy legends (`tt` and `ppr`). See [file-format.md](./file-format.md) for
the other pages.

## se and sr pages

Note on `se`/`sr` pages: `default.asp?p=se&s=<id>` ("played"/archived
competitions) and `default.asp?p=sr&s=<id>` (current standings) share one
numeric id space. Every `se`/`sr` page embeds the identical master dropdown
`<option value="default.asp?p=se&s=<id>"><name></option>` listing every
competition, so one page is enough to get the full id/name list (the same
"master list on every page" pattern the `tl` race list uses). The `p=cp&cpid=`
pages look competition-like but are generic static content pages (league
structure, news, gallery) — not reliably competitions — and are out of scope.

## ma pages

Note on `ma` pages: `default.asp?p=ma&so=s&s=<id>` is a competition's match
list. It has no explicit type or date field except each match row's
`title="result added <Month> <Day><suffix>, <Year>"` attribute (e.g.
`result added September 25th, 2021`) — the only date source without a full match
import. The `&gr=` variant of this URL is a byte-identical duplicate (a
group-filter UI artifact); dedupe by the `s` param, keeping the first page seen.
The `so=t` variant is a different, team-sorted view (keyed by `t`) and is not
used here. Each match row's `onclick` (e.g.
`self.location.href='default.asp?p=m&m=<id>'`) carries the match's
globally-unique numeric id; the matches import uses this as the match's BBL
external id. For every competition other than those covered by an era's
`competitions.overrides` entry (see `eras` in [configuration.md](./configuration.md#leagueseras)), `type`
is inferred from its match-date span:
`(latest - earliest) <= 3 days` => `cup`, else `season`. Validated against the
71 non-overridden competitions in the reference dataset; the nearest genuine
cup spans at most 2 days, so 3 days has wide margin. The rule lives in
`packages/import-shared`'s `CompetitionTypeService`, which
`packages/import-tp-server` classifies TP competitions by too.

## sr page team trophy table

Note on the `sr` page's "Team trophy" table: `default.asp?p=sr&s=<id>` carries a
`table.tblist` whose header `<th>` reads "Team trophy" (present on 55 of the 73
mirrored `sr` pages; e.g. "Ogretoberfest 6", `s=46`, has none — a competition
may simply not have one). Each row is a `tr.trlist` with
`onclick="self.location.href='default.asp?p=tm&t=<code>';"` identifying the
team, and a label cell (the row's second `<td>`, after the prize icon) such as
`Major 1st`, `Major 2nd`, `Major 3rd`, `Major Wooden Spoon`, or `Minor 1st` —
the prefix ("Major"/"Minor"/etc.) is
competition-type-specific and not itself meaningful; only the `1st`/`2nd`/`3rd`
suffix identifies a placement. The same table can also hold non-placement award
rows (e.g. `Cabal Vision
Cup`, `Major Best Stunty`, `Major Wooden Spoon`); those say nothing about a
specific match and so are ignored for tie-breaking, but they are real
trophies and every row of this table is imported as a `trophy_awards` row.

## sr page player prize table

Note on the `sr` page's "Player prize" table: the same `default.asp?p=sr&s=<id>`
page carries a second `table.tblist` whose header `<th>` reads "Player prize".
Each row is a `tr.trlist` with
`onclick="self.location.href='default.asp?p=pl&pid=<id>';"` identifying the
winning player, and a label cell (the row's second `<td>`, after the prize
icon) holding the trophy's exact name — `Season MVP`, `Top Scorer`, `Most
Violent Player`, `Deadliest Player`, `Top Thrower`, `Top Fouler`, `Top
Intercepter`, `Most SPP`, `Legendary Player`, `Trogen Tjänst`, and the
cup-specific `Bierhallenführer` (Ogretoberfest) and `Gudarnas Förkämpe` (Chaos
Cup). Unlike the "Team trophy" table's labels, these carry no
competition-tier prefix. All 12 distinct labels found across the mirror match
a curated trophy's `tloeg.bbleague.se` external id exactly, which is how the
importer resolves each row to a trophy.

A trophy tied between several players is listed as one row per player — the
same label repeated with a different `pid`. Real data holds ties of two, three
and four players (e.g. `Deadliest Player`, `Legendary Player`, `Top Fouler`,
`Top Intercepter`), so no cutoff on tie size is applied: every listed winner
gets its own `trophy_awards` row.

## Competition dates and type overrides

Known limitation: "result added" is when a result was entered into the
website, not necessarily when the match was played — a season whose results
were backfilled in one sitting (rather than entered as they happened) can show
a 0-day span indistinguishable from a genuine one-day cup. Roughly 20 genuine
one-day cups share that same 0-day span, so no date-span threshold can
distinguish them from a backfilled season. Three known instances need `eras`
overrides, each for a different reason:

- "Stunty Leeg 1" (`s=30`, 0-day span) is a genuine type-classification
  ambiguity — a 0-day span is indistinguishable from a real one-day cup using
  the heuristic alone — but is resolved correctly via a `type: 'cup'`
  override regardless.
- "Stunty Leeg 2" (`s=33`, 6-day span) is a genuine type _correction_: the
  date-span heuristic would compute `season` (6 days is over the 3-day
  cutoff), but it was actually a `cup`. Its `type: 'cup'` override corrects
  the type, not just the era.
- "Dungeon Bowl 1" (`s=69`, 191-day span) has no type-classification issue at
  all — the heuristic already computes `season` correctly on its own. Its
  only problem is _era_ assignment: its dates would otherwise fall in
  whichever regular era covers that date range. Its `type: 'season'`
  override fixes the era assignment.

Any future similar case should be handled the same way.

## tl page

Note on the `tl` page: `default.asp?p=tl` (no further params) is a single
per-league master race-list page. Each race is introduced by two anchors — a
name anchor and a numeric-id anchor, e.g.
`<a name="CollegeofShadow"></a><a name="48"></a>` — where the numeric one (`48`)
is the race's canonical BBL id (the same fragment used in `default.asp?p=tl#<id>`
links elsewhere). The next `<b>` after the numeric anchor holds the race name;
later `<b>` rows on the same race are roster lines, not names. This list is not a
strict superset of the races `tm` pages reveal: a race no longer offered by the
league can be dropped from it while still attached to old/retired team pages
(id `22` in the reference dataset), so the races import treats `tm` pages as
authoritative and uses `tl` only to fill in races with no team page.

## tt and ppr pages

Note on `tt`/`ppr` pages: `default.asp?p=tt` (no further params) is the single
team-trophy legend page; `default.asp?p=ppr` (no further params) is the single
player-trophy legend page. Each exists exactly once in the mirror. Together
they are BBL's complete, authoritative trophy catalog: 16 team-trophy icons on
`p=tt` and 12 player-trophy icons on `p=ppr`, 28 in total, confirmed by reading
both pages directly. Each legend entry pairs a `gfx/prizeN.gif` icon with a
trophy label and a Swedish description. The icon-to-trophy mapping, read
straight off the two pages:

| `gfx/prizeN.gif`  | Trophy label        |
| ----------------- | ------------------- |
| `gfx/prize1.gif`  | Major 1st           |
| `gfx/prize2.gif`  | Major 2nd           |
| `gfx/prize3.gif`  | Major 3rd           |
| `gfx/prize7.gif`  | Chaos Cup           |
| `gfx/prize8.gif`  | Major Wooden Spoon  |
| `gfx/prize17.gif` | Stunty Leeg Winners |
| `gfx/prize26.gif` | Fright Night        |
| `gfx/prize27.gif` | Snöbollskrieg       |
| `gfx/prize28.gif` | Moot Mania          |
| `gfx/prize29.gif` | Korpen              |
| `gfx/prize31.gif` | Major Best Stunty   |
| `gfx/prize35.gif` | Champion of tLoEG   |
| `gfx/prize36.gif` | NAA                 |
| `gfx/prize38.gif` | Blitzmania!         |
| `gfx/prize40.gif` | Cabal Vision Cup    |
| `gfx/prize41.gif` | Minor 1st           |
| `gfx/prize15.gif` | Season MVP          |
| `gfx/prize19.gif` | Most Violent Player |
| `gfx/prize20.gif` | Deadliest Player    |
| `gfx/prize21.gif` | Most SPP            |
| `gfx/prize22.gif` | Top Intercepter     |
| `gfx/prize23.gif` | Top Scorer          |
| `gfx/prize24.gif` | Top Thrower         |
| `gfx/prize25.gif` | Bierhallenführer    |
| `gfx/prize32.gif` | Gudarnas Förkämpe   |
| `gfx/prize33.gif` | Legendary Player    |
| `gfx/prize37.gif` | Trogen Tjänst       |
| `gfx/prize39.gif` | Top Fouler          |

Every distinct `prizeN.gif` found anywhere else in the mirror also appears in
one of these two legend pages — a full sweep of every mirrored file finds the
same 28 numbers as the union of the `p=tt` and `p=ppr` sets, with no extras — so
the pair is exhaustive: nothing in the mirror uses a prize icon that isn't
legended on one of these two pages.

The label text on `p=tt`/`p=ppr` is self-disambiguating (e.g. `Major 1st` vs.
`Minor 1st`), which is why the curated catalog keys BBL team trophies by the
exact label text itself (no prefix, matching every other curated-data file and
every real BBL importer) — cross-reference
`tools/import-manual/data/batches/001-initial-seed/trophies.json5`.

The player trophy labels that BBL actually awards in more than one competition
group are _not_ self-disambiguating: `Deadliest Player` means a different trophy
depending on the tier. Every curated row for such a label — including its Major
Season row — is keyed by the composite `${label}-${groupName}` id instead of the
bare label, so the awards importer's composite-key attempt always resolves them
regardless of group, with no Major-Season-specific exception.

A handful of other player trophy labels keep a bare-label id exactly like team
trophies do: `Bierhallenführer` and `Gudarnas Förkämpe` are each tied to one
specific event, and `Legendary Player` and `Trogen Tjänst` are lifetime
achievements held as one league-scoped row each. For these, the importer's
composite attempt is expected to miss and its bare-label fallback is what
actually resolves them.

One label is an exception to the 1:1 mapping this implies: `Korpen` is the
pre-rename label for the Minor season award and resolves onto the same curated
`Minor` trophy as `Minor 1st` — the curated catalog carries both labels as
external ids on that one trophy.

### Competitions missing from the curated catalogue

Group-scoped resolution above requires trusting a competition's curated
competition group, which is only true for a competition already curated in the
manual-import batches' `competitions.json5` files.
`competitions.competition_group_id` is `NOT NULL` with no database default,
so a BBL competition this importer has to create fresh — because it is not
yet in that curated catalog — fails its own upsert outright, reported as a
per-record `MissingRequiredFieldError` naming the missing
`competitionGroupId` field. That failed upsert means the competition never
enters `BblCompetitionsImportService`'s internal id map, so every later
importer step keyed off that map also skips the competition — but not all of
them say so. The matches, match-outcome, and trophy-award steps each record
their own stage-specific import error naming the missing competition; the
team-participation and match-event steps iterate the id map directly, so a
competition absent from it is simply never visited, and they skip it without
a trace. The fix, when this shows up in import output, is to add the curated
competition row in a new
[manual-import batch](../import-manual/batches.md), apply it, then re-run the
import.

### Ogretoberfest

Ogretoberfest nuance: BBL tracks Ogretoberfest only as a player trophy
(`Bierhallenführer`); there is no BBL team trophy for it, so the curated
catalog's `Ogretoberfest` team trophy is TP-only and carries no BBL external
id. Relatedly, "der Große Rotzführer" — a Snotling-track equivalent mentioned
in one Ogretoberfest instance's rules text — is absent from the `p=ppr`
legend and is deliberately not seeded as a trophy.

This pair of legend pages is the trophy _catalog_; it says nothing about who
actually won a trophy. That is the job of the `sr` page's "Team trophy" and
"Player prize" tables described above, whose rows the trophy-awards importer
(`tools/import-bbl/src/trophy-awards/bbl-trophy-awards-import.service.ts`)
turns into `trophy_awards` rows, resolving each row's trophy by
its group-scoped composite id, falling back to the bare label, via
`trophies_external_ids`.
