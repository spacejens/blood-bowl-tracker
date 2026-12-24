# game-rules

`packages/game-rules` holds the pure Blood Bowl rules that both sides of the
API must apply the same way.

## Purpose

Some rules are needed server-side, in `packages/game-data` and
`packages/import-tp-server`, in `apps/discord-bot`, and client-side, in tools
such as `tools/import-manual-planner-cli`. Keeping one implementation here
means a rule change reaches all of them together.

## What it owns

- **Advancement candidates** — `AdvancementKindCandidatesService` works out
  which kinds of advancement a player's gained skills and characteristic
  increases could have been, given the position's skill access and the cost
  rows that apply under one rules set.
- **Spend range** — `AdvancementSpendRangeService` turns those candidates and
  the cost rows into the least and most SPP the advancements can have cost,
  and answers whether an exact spend is possible.
- **Reported pricing** — `ReportedAdvancementPricingService` prices
  advancements whose kind a report fixes (a TP feed report or a roster
  snapshot), the way the server's order check prices a fill.
- **Characteristic direction** — `CharacteristicDirectionService` says whether
  a lower value is the better one: only for AG and PA under a target-number
  format (`plus`, `plus_zero_legal`).
- **Lasting reduction** — `LastingReductionService` works out how many
  lasting reductions one characteristic shows: how far its value sits on the
  worse side of the position's baseline once the player's increases are
  counted.
- **Incomplete-player gaps** — `INCOMPLETE_PLAYER_GAPS`, what makes a
  player's imported data missing. It is the one definition every reader
  uses (the bot's `/debugincompleteimport`, the manual fill and the
  manual-import planner), so the bot counts every player the fill accepts as
  incomplete.
- **Unexplained-player gaps** — `UNEXPLAINED_PLAYER_GAPS`, what makes a
  player's imported data present but unexplained: a non-zero SPP adjustment.
  Only `/debugincompleteimport` reads it, for TP players, because a manual
  fill cannot supply an explanation.
- **Era end dates** — `EraEndDateService` is the one definition of what an
  era's end date means: the era's last day, inclusive. It answers whether an
  era has ended (only once that day is before today's UTC date), whether a
  day falls inside an era, and the instant an era is over (00:00 UTC the day
  after). The Discord bot and the BBL importer use it.
- **Limits** — `MAX_DEDUCED`, the most new advancements whose orders are
  searched, and `FREE_EXTRA_SKILL_NAMES`, the skills gained as free extras
  that never take an advancement number.
- **Types** — the inputs and outputs of those services, such as
  `AdvancementCandidatesInput` and `SpendRange`, plus the shared row types:
  `AdvancementRow` (one advancement of a player), `PricingCostRow` (an
  applicable cost row with its league) and `StoredAdvancementCost` (that row
  with its rules set, as stored).

Consumers: game-data uses the candidates, spend range, limits, lasting
reduction and both lists of player gaps; the Discord bot and import-bbl use
the era end dates; import-manual-planner-cli uses reported pricing, lasting
reduction and the limits, and the incomplete-player gaps through game-data's
`INCOMPLETE_PLAYER_CRITERIA`. import-tp-server uses the characteristic
direction and lasting reduction; import-manual-planner-cli uses the
characteristic direction too. An agreement spec ties reported pricing to the
server's order check inside this package.

The package exports `GameRulesModule`, which provides and exports every
service. `packages/game-data` imports it in the modules that need it, such as
`AdvancementsModule` and `PlayerFillModule`.

## Why it is shared

The planner tool and `packages/game-data` both price advancements, derive
lasting reductions and decide which players are incomplete, and
`packages/import-tp-server` derives lasting reductions too. With one shared
implementation there is no second copy to keep in step, so no drift spec is
needed.

## Dependencies

Only `packages/domain-enums`, plus NestJS for the `@Injectable()` services. The
package does no I/O and touches no database, so both sides of the
client/server boundary can use it.

## Development

```bash
pnpm --filter @blood-bowl-tracker/game-rules run verify
pnpm --filter @blood-bowl-tracker/game-data run verify
```

Specs build each service through `Test.createTestingModule`, like every other
service in the repo.
