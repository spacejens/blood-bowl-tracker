# Teams section

`teams` entries curate teams. Each entry is
`{ name, race?, coach?, eras?, externalIds }`. `race`, `coach` and each `eras`
item are external-id pairs pointing at the target (see
[Data file format](data-file-format.md)); `externalIds` is how the team is
matched. A `Name` id is lower-cased before it is sent, as the source
importers' team Name ids are, so any casing matches the same team. The name is
curated: it renames an existing team, and the source importers set a team's
name only when they create it.

The era sync is additive: an entry's `eras` are added to the team's
eras, and an omitted list leaves them alone.

An `eras` item can also carry `externalIds`: external ids of the **team
era** it resolves to, rather than of the team. A TP roster id names one
team's roster in one era. They are allowed only when the entry has exactly
one `eras` item. An id already attached to another team era is skipped with
a warning, not moved; the Discord bot's "Show in TP" link reads a team era's
UUID `tourplay.net` id. Batch `022-tp-team-era-uuids` (see
[Batch history](batch-history.md#022-tp-team-era-uuids)) uses it to give older TP team eras their UUID roster
id:

```jsonc
{
  name: "Example Team",
  eras: [
    {
      system: "Name",
      id: "Third era",
      externalIds: [
        { system: "tourplay.net", id: "0f1e2d3c-4b5a-4968-8776-655443322110" },
      ],
    },
  ],
  externalIds: [{ system: "tourplay.net", id: "12345" }],
}
```
