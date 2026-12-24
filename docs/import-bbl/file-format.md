# BBL source file format

What the BBL `wget` mirror's HTML pages look like and the quirks the BBL
importer depends on that its parsing code does not make obvious.

## General

- Files are named `default.asp?p=<type>&<params>` (e.g. `default.asp?p=tm&t=knu`).
  The `p` query param is the page type; remaining params identify the entity.
- Encoding is Windows-1252 with CRLF line endings, although the pages declare
  `charset=iso-8859-1`. Bytes 0x80-0x9F carry curly quotes, dashes and the
  ellipsis (0x92 is the apostrophe in "Doctor Sydow’s Mistakes"); an
  ISO-8859-1 decode turns them into invisible C1 control characters. Decode
  with Windows-1252, which never throws.
- Non-page files (`index.html`, `wget-*.txt/log`) and asset subfolders
  (`badges/`, `gfx/`, `pics/`) are ignored by the reader (they have no `p=`).

## Entity identifiers

- Most BBL entities have a stable id exposed in links to the entity's own page
  (not only in the linking file's params). The id may be numeric — the `Race:`
  field on a team page links the race as `default.asp?p=tl#<id>`, whose fragment
  (`16` for "Orc Team") is the race's canonical BBL id — or alphanumeric, as for
  teams. Some entities (e.g. coaches) have no id at all.
- Convention: key an entity by that id under the **BBL** external system and by
  its display name under the **Name** external system. Fall back to name-only
  keying (as coaches and leagues do) when the source exposes no id. This applies
  to future page types too — look for the id in the link to the entity's own
  page, not just the name text.

## tm page fields

- The team name on a `tm` page is the page's `<h1>` heading (e.g.
  `<h1>40 grinders</h1>`), not a labelled `<td>` cell like `Race:`/`Coach:`.
  The team's own id is the page's `t` param (e.g. `40g`, `äng`). Retired teams
  additionally show a "Retired!" marker (not tracked yet).

## Page types seen in the reference dataset

Fully handled in code: `tm`, `pt`, `tl`, `pl`, `ma`, `m`, `se`, `sr` and `bo` (see
the notes on each above and in the [topic pages](#page-notes), which keep only
what the code cannot express).

Not yet handled (candidates for future work): `mp` (per-match scores, gate, TD
scorers, and sendings-off; per-match identity comes from the `ma` list rows
and each match's teams and display name from its `m` page instead), `ro`
(rosters), `te` (league team list), `ch` (per-season player top charts), plus
others. The `tt` and `ppr` trophy legend pages are not parsed either: they
were read by hand to curate the trophy catalogue (see
[the note on them](./file-format-competitions.md#tt-and-ppr-pages)).

## Page notes

- [Teams and players](./file-format-teams-players.md) — `pt`, `pl` (with
  journeymen) and `bo` pages
- [Matches](./file-format-match.md) — `m` pages: administrative events,
  journeyman counts, multi-entry cells and prevented casualties
- [Competitions, races and trophies](./file-format-competitions.md) — `se`,
  `sr` and `ma` pages, the `sr` trophy and prize tables, competition dates and
  type overrides, and the `tl`, `tt` and `ppr` pages
