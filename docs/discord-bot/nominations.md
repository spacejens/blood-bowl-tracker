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
[Production topology](production-topology.md)), at startup and then every five
minutes. The check reads only stored state, so restarts and deployments lose
nothing: a deadline that passed during downtime is handled at startup, and a
deciding match added by a bulk import is noticed by the next check. A failed
check is logged, and the next one tries again.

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
`NOMINATION_GRACE_PERIOD_HOURS` (a positive whole number, 2 by default). It is
stored, so changing the setting does not move a grace period that has already
started. Once the deadline has passed, the next check moves the competition to
`voting`.

## Known limits

- With no final imported, a competition stays `open`.
- An old season with no imported final and no recorded award could be opened by
  a live re-import.
- A four-place season whose semifinals were never imported looks like a
  two-place one, and starts its grace period on the final.
