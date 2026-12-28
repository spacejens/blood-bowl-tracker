# Season MVP nominations

The bot records which competitions are open for Season MVP nominations and
what stage each one is at. A competition takes nominations when a trophy that
accepts them is scoped to its competition group or to that group's league.

## Stages

A competition with no stored stage has never been opened for nominations.

| Stage     | Meaning                                                     |
| --------- | ----------------------------------------------------------- |
| `open`    | Nominations are allowed.                                    |
| `grace`   | The deciding matches are played; still allowed for a while. |
| `voting`  | Nominations are closed.                                     |
| `revote`  | Defined, but nothing moves a competition to it.             |
| `awarded` | Defined, but nothing moves a competition to it.             |

The bot checks for due stage changes on the active machine only (see
[Production topology](production-topology.md)), at startup, every five minutes
and after each live import. The check reads only stored state, so restarts and
deployments lose nothing: a deadline that passed during downtime is handled at
startup, and a deciding match added by a bulk import is noticed by the next
check. A failed check is logged, and the next one tries again.

## Opening automatically

After each live TP import in the bot (the [TP feed](tp-feed.md) or
[`/importtp`](slash-commands/import-tp.md)), the competition it was for moves to
`open` when all of these hold:

- it takes nominations and has no stage yet
- it has at least one played match, since nominations are about what happened
  in matches
- its deciding matches are not already all played (see
  [Grace period](#grace-period)), so re-importing an old season opens nothing
- no trophy that accepts nominations has been awarded for it

These are checked against what is stored, not against what the import created,
so a competition first added by a bulk import or a manual batch still opens,
as does one whose earlier live import failed partway. An import of a roster or
of the official team list is for no competition and opens none. Bulk imports
never open anything.

Every finished live import also runs the stage check right away, so a final or
bronze match it brought starts the grace period without waiting. A failure to
open or to check is logged and does not fail the import.

## Opening by hand

A league administrator can open a competition that did not open automatically
with [`/opennominations`](slash-commands/open-nominations.md). It also accepts
one whose deciding matches are already played.

## Grace period

An `open` competition moves to `grace` once all of its deciding matches are
played:

| Competition                 | Deciding matches               |
| --------------------------- | ------------------------------ |
| Season                      | The final and the bronze match |
| Season without bronze match | The final alone                |
| Cup                         | The final                      |

A season counts as having no bronze match when it has neither a semifinal nor
a bronze match, played or planned: a playoff with two places.

The deadline is the time the check notices this plus
`NOMINATION_GRACE_PERIOD_HOURS` (a positive whole number of at most 8760, 2 by
default). It is stored, so changing the setting does not move a grace period
that has already started. Once the deadline has passed, the next check moves the
competition to `voting`.

## Known limits

- A competition stays `open` with no final imported, or with no bronze match
  imported where one is expected.
- A live import stopped by an error, such as TP refusing a request, opens
  nothing until a later import of the competition finishes.
- An old season with no imported final and no recorded award could be opened by
  a live re-import.
- A four-place season whose semifinals were never imported looks like a
  two-place one, and starts its grace period on the final.
