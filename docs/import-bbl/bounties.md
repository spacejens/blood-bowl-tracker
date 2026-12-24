# BBL bounties

How import-bbl reads BBL's two bounty pages and turns each recorded donation,
or a card that records none, into a
[bounty](../game-concepts/bounties/index.md). The step is `BountiesModule`;
see [BountiesModule](modules.md#bountiesmodule) for where it runs.

## The pages

- `default.asp?p=bo` lists the active bounties.
- `default.asp?p=bo&l=p` lists the paid bounties.

Both are page type `bo`; the paid page is the one whose `l` param is `p`.
Each page is a list of cards, one per bountied player. A card is an
`<a name="<pid>">` anchor followed by the card's `<table>`:

- The player: a cell whose `onclick` opens `default.asp?p=pl&pid=<pid>`. The
  card also links the player's own team under the player's name; that link
  is not a donation.
- The total: `Bounty: <b>470 000</b> gp`. The thousands separator is a spacer
  image, not text, so the digits read as one number.
- A "Recorded donations:" heading followed by a table with one cell per
  donation: `<amount> from <a href="default.asp?p=tm&t=<code>">`, then an
  optional reason in a `<div>`. The reason is wrapped in double quotes, which
  the importer strips.
- On a paid card only, the total's cell goes on with "Was killed in the
  match:", a link `default.asp?p=m&m=<id>`, and "and `<team link>` collected
  the bounty." One team collects the whole card.

The reference mirror holds 11 active and 23 paid cards. On every card the
donations add up to the total, except two paid cards (players 42 and 1804)
whose donation table is empty. Six paid donations have no reason. No card
lists two donations from the same team. Neither those two cards nor any
other page in the mirror says who paid them or why.

A card without this shape fails its whole page as a page-parse error: no
player link, no readable total, no donations table, a donation with no
amount or no team link, or a card on the paid page that does not name its
match and collecting team.

## What gets imported

Each donation row is one bounty: its amount, its paying team and its reason.
A donation with no reason is stored with the placeholder reason `...`,
because a bounty's reason cannot be empty.

A card whose donation table is empty is one bounty for the card's total,
with no paying team and the placeholder reason `...`. Its outcome follows
the same rules as any other card's.

### External id

Each bounty is keyed under the BBL external system (`tloeg.bbleague.se`) by
`<pid>-<payingTeamCode>-<n>`, where `<n>` is the donation's 1-based position
among that team's donations on the card, so a lone donation is `…-1`. The id
comes only from page content, so it is stable between runs. An active
bounty that later shows up on the paid page keeps its id (same player, team
and order), so a re-run updates it in place.

A card whose donation table is empty is keyed `<pid>-unknown-1`. No BBL
team code is `unknown`, so it cannot collide with a donation's id.

### Team eras

The paying team era, when the card names a paying team, is the paying
team's team era in the bountied player's era. The collecting team era is the
collecting team's team era in the era of the match the player was killed in.
Both are looked up, never created: the importer reads a team's existing team
eras and picks one of them.

A team era in the wanted era always wins. Some BBL teams have no team era in
that era (a team that paid for a bounty on a player from an era before its
own, for example), so the importer falls back to another of the team's team
eras:

- If the team has exactly one team era, that one is used.
- If it has several, the one whose era's start date is nearest the wanted
  era's start date is used. On a tie, the earlier era wins.
- If it has several and the start date of the wanted era or of one of the
  team's eras is unknown, no team era can be picked, and the bounty is
  skipped.

A fallback is not reported as an error.

### Outcome

- **Paid card:** claimed. The claiming match is the imported match named on
  the card, the settled date is that match's date, and the claiming team era
  is the collecting team's. The killer is named only when the imported match
  events prove it: exactly one death of the player is recorded in that
  match, its causer is a known player, and that causer played for the
  collecting team. When the events prove no killer, the killer is written as
  unknown, clearing any killer stored earlier. When they prove one but that
  player cannot be looked up (not imported this run and not found in the
  database, or the lookup itself failed), the killer is left out of the
  upsert, so a killer stored by an earlier run is kept. A kept killer is not
  re-checked against the rest of the claim: if the claiming team era or match
  changed in the same run, the stored killer stays until a run resolves the
  killer again.
- **Active card:** the importer applies the general era rule. If the
  bountied player's era has ended (its last day is before today, UTC), the
  bounty escaped when the era ended, settled at 00:00 UTC on the day after
  the era's end date, the same instant the bot's own era-end settlement
  uses. Otherwise the bounty stays active. All BBL eras have ended, so in
  practice every active-page bounty is imported as escaped.

### Skips and errors

Each of these is recorded as an import error, and the import goes on:

- A card whose player was neither imported this run nor found in the
  database by its BBL external id is skipped.
- An active card whose player's era is missing from the eras map is
  skipped.
- A paid card whose match was not imported, or whose collecting team was not
  imported or has no team era to pick (see [Team eras](#team-eras)), is
  skipped.
- A donation whose paying team was not imported or has no team era to pick
  is skipped; the card's other donations are still imported.
- A card whose donations do not add up to its total is reported, and its
  donations are imported as listed.

Importing bounties announces nothing: they go through the same upsert as
every other entity, which has no Discord side effects.

## Admin changes

A re-import rewrites an imported bounty's amount, reason and settlement from
the BBL pages when it processes that bounty's donation or card, so an admin's
`/editbounty` or `/removebounty` of such a bounty is undone by that import. A
bounty whose donation the import skips is not rewritten. Bounties added with
`/addbounty` have no external id and are left alone.
