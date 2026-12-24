# BBL source file format: teams and players

The position, player and bounty pages (`pt`, `pl` and `bo`). See
[file-format.md](./file-format.md) for the other pages.

## pt pages

Note on `pt` pages: the scraped skill list is a single BB2020-era snapshot,
deliberately NOT written to CRP, CRP+ or BB2016: those three older rules sets
are curated exclusively by `tools/import-manual`'s
[`position-skills.json5`](../import-manual/curated-files.md#known-batch-002-cleanup-files),
and `position_rules_set_skills` is additive per `(position, rules set)`
rather than overwritable, so the BBL snapshot would otherwise merge into a
union with the curated list instead of being excluded from it. See
`BblPositionSkillsImportService`.

## pl pages

Note on `pl` pages: a player page carries the player's `<h1>` name, two links —
the player's position (`default.asp?p=pt&typID=<id>`) and team
(`default.asp?p=tm&t=<code>`) — an "Unspent SPP" row whose middle cell is the
site's own unspent figure (signed: it can be negative) and whose parenthesized
figure is its career total, both as of the scrape and sent to the server
together (the unspent figure is stored only under rules sets that price by
kind, and there the difference between the two figures also settles, where it
can, whether a gained skill was chosen or random, a source later imports keep,
see [players](../game-concepts/players/index.md#unspent-spp)), and the same
MA/ST/AG/PA/AV characteristics table the `pt` pages carry. Most player pages
carry a Passing value, including players whose era predates the characteristic
existing, an artifact of the site's BB2016-to-BB2020 conversion; others show
`-`. Either way the value shown is not evidence about whether the player's
rules set has Passing at all. The positions import also reads these pages, to
resolve the race of a position whose `pt` page lists none.

The player's name appears a second time in a header block under the
portrait, `<div style="…;padding-bottom:1px"><b>Name</b></div>`, and the
`<b>` also carries the player's status icons:
`<img src='gfx/cross.gif' alt='dead'>` for a dead player,
`<img src='gfx/retired.gif' alt='retired'>` for a retired one,
`<img src='https://bloodbowlleague.com/gfx/retire.png' alt='Temporarily retired'>`
for a temporarily retired one, and none for an active one (BBL marks a player
only once their status changes). If several icons are present, dead wins over
retired, which wins over temporarily retired. A bounty icon (`gfx/bounty.gif`,
`alt='Bounty of <N> kgp'`) can share the block and is not a status. Only icons
inside this block count: the same cross and retired icons also appear on links
to other players elsewhere on the page (for example a killer named in a match
report), and a retired team is marked by `gfx/retiredteam.gif` beside the team
link. Every `pl` page in the reference dataset has exactly one such header
block. Only one page (pid 5263) carries the temporarily-retired icon.

### Journeymen on pl pages

Note on journeymen on `pl` pages: a player whose `<h1>` is "Journeyman" (any
case) is a journeyman when his Skills cell lists Loner. BBL shows that Loner in
the gained colour and numbers it, and the import leaves it out of his gained
skills and closes its number, because the server stores a journeyman's Loner as
a starting skill. A "Journeyman" page without Loner is a recruit. A page that is not a journeyman
keeps a gained Loner as an ordinary advancement and sends `isJourneyman` false. The local
dump also has two `journeyman?` pages, which the rule does not match.

## bo pages

`default.asp?p=bo` (active bounties) and `default.asp?p=bo&l=p` (paid
bounties) list one card per bountied player. Their layout and how each card
is imported are described in [bounties.md](bounties.md).
