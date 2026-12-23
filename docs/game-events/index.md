# game-events

`packages/game-events` is the game event bus: plain facts about game data,
delivered to independent subscribers.

## Purpose

A producer records a fact about game data, such as a player's status changing,
in the same transaction as the write it describes. Subscribers react to those
facts on their own schedule, each tracking its own position, so adding a
reaction never changes the producer.

## Event types

The event schema in `src/game-event-schema.ts` is the single source of truth
for payloads. Payloads are strict: an unexpected key fails both publishing and
reading. Every event carries a schema version, `CURRENT_GAME_EVENT_SCHEMA_VERSION`.

| Type                    | Payload                                                             | Producers                                                                           |
| ----------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `player_status_changed` | `playerId`, `from` (a player status or null), `to`                  | `PlayersService` (upsert and `retireAbsentExternalPlayers`) and `PlayerFillService` |
| `player_killed`         | `playerId`, `matchId`, optional `killerPlayerId`, `killerTeamEraId` | `MatchEventsService`                                                                |
| `era_ended`             | `eraId`                                                             | `EraEndEventsService`, run by the bot's era-end clock                               |

`player_killed` is published when a match event write records a death, or
gives a stored death its victim or a different killer, including an update
that supplies only the killer. Re-sending a death unchanged publishes nothing.

The list of types lives in `packages/domain-enums` as `GAME_EVENT_TYPES`, and
the schema has exactly one member per type.

## Origins

Each stored event records where it came from, one of `GAME_EVENT_ORIGINS` in
`packages/domain-enums`. Subscribers use the origin to tell live activity from
bulk imports.

## Tables

All three tables live in the `game_events` Postgres schema
(`packages/db/src/schema/game-events/`), apart from `game_data`, as this
package is apart from `packages/game-data`. `game_events` is the outbox,
`game_event_cursors` holds each subscriber's position, and
`game_event_give_ups` records the deliveries subscribers gave up on (see
[Given-up deliveries](#given-up-deliveries)). None is history-tracked (see
[database](../database.md#history-tracking)): an event row only ever gains
its poison mark, a cursor changes on every delivery, and a give-up goes away
with its event.

An era's `end_event_published` flag records that its `era_ended` event was
published. `EraEndEventsService` sets it with a plain update, in the same
transaction as the event, on every era whose end date is before today
(today's UTC date; see [Era dates](../database.md#era-dates)) and whose flag
is still unset, and publishes an event for each era that update
returned. A concurrent run's update waits for those row locks, then matches
nothing, so each era's end is published once. No importer or API input writes
the flag, so re-importing an era leaves it alone. Every era that had already
ended when the flag was added starts unset, so the first run publishes
`era_ended` for each of them.

Each event records `tx_id`, the id of the transaction that inserted it
(`xid8`, defaulting to `pg_current_xact_id()`), and `occurred_at`, that
transaction's start time. A cursor stores the `(last_tx_id, last_event_id)`
position of the last event its subscriber was delivered or skipped.

## Publishing

`GameEventPublisherService.publish(event, tx?)` writes one event into the
outbox. Producers pass the transaction of the write they describe, so an event
exists if and only if its write committed; without `tx` the insert uses the
connection pool.

The event type is checked at compile time and the payload is parsed against
`gameEventSchema` again at runtime, so an invalid event throws before anything
is written. The stored schema version is `CURRENT_GAME_EVENT_SCHEMA_VERSION`.

The origin comes from `GameEventOriginContextService`, which each entry point
that writes game data sets for its work. Publishing with no origin set throws
`MissingGameEventOriginError`, so the producing write rolls back instead of
committing without its event.

`GameEventsModule` provides and exports the publisher, the origin context and
the parser. It needs `DB` from the host app's global `DbModule`.

## Dispatch

`GameEventDispatcherService.pollAll()` delivers new events to every registered
subscriber. The host app calls it on every tick of its own schedule, with no
overlap guard of its own: a subscriber whose previous poll is still running is
skipped, and the others are still polled. Delivery is at least once, so a
subscriber may see an event again after a crash.

### Delivery order

Delivery order is `(tx_id, id)`, not `id` alone, because serial ids are drawn
at insert, not at commit: a transaction holding a lower id can commit after a
higher id was delivered. The reader only returns events below the horizon,
`tx_id < pg_snapshot_xmin(pg_current_snapshot())`: every transaction older
than the oldest one still running has committed or aborted, and every
transaction still to commit has a higher id, so nothing can later appear
before such an event. It returns the first wanted event strictly after the
cursor, comparing `(tx_id, id) > (last_tx_id, last_event_id)` as a pair. A
long write transaction anywhere on the database server therefore delays
delivery of every later event until it ends, but loses none.

### Independent subscribers

Every subscriber is independent: it has its own cursor in `game_event_cursors`,
its own transaction-scoped advisory lock, and its own retry state. Subscribers
are polled concurrently, so a failing or slow one never delays another: a slow
handler delays only its own subscriber, and a skipped tick does not use up its
retry backoff. While it runs, a subscriber keeps one pooled connection for its
open transaction, and its handler needs a connection of its own, so the number
of concurrent subscribers must stay well below the pool size. A poll delivers at
most `MAX_EVENTS_PER_POLL` (50) events to a subscriber.

### Delivering an event

Each event is delivered in its own transaction. It takes the subscriber's lock
first; when another machine or app holds it, the subscriber is skipped for that
poll. The handler runs, then the cursor moves in the same transaction. A cursor
that does not exist yet starts at the greatest `(tx_id, id)` among events
below the horizon at that moment, or at `(0, 0)` when there are none. A new
subscriber therefore never replays finished events, but still gets the events
of transactions that were open when it was first polled, once they commit.

The cursor moves only when a wanted event is delivered (or skipped), so a
subscriber that lists only rare event types keeps its cursor low until a
matching event arrives, and each poll scans past the newer events of other
types again. With the `(tx_id, id)` index that is an index range scan from the
cursor's position, cheap at the current volume.

### Failing handlers

A handler that throws is retried on later polls with a backoff counted in polls
(`RETRY_BACKOFF_POLLS`), and the subscriber's cursor stays put meanwhile. After
`MAX_HANDLER_ATTEMPTS` failures the dispatcher logs an error naming the
subscriber and the event id, records a give-up (see
[Given-up deliveries](#given-up-deliveries)), and moves the cursor past the
event, all in the event's transaction. Retry state is in memory and per
machine, so a restart starts the count again. If recording the give-up or the
cursor advance fails, the transaction rolls back and the event gets a fresh set
of attempts.

### Startup checks

A subscriber that lists no event types, a subscriber name that is empty or
longer than the cursor's `subscriber` column (64 characters), or two
subscribers with the same name, fail the app at startup.

### Retention

An event may be deleted once every subscriber's cursor is at or
past its `(tx_id, id)` position; it is then also below the horizon, since a
cursor only ever moves onto delivered events. Anything after the lowest cursor
must be kept, or a lagging subscriber would lose events.
`GameEventPrunerService.prune()` deletes such events and returns how many it
deleted. Its cut-off is the lowest cursor among the app's registered
subscribers: cursor rows of subscribers removed from code are ignored, and
while any registered subscriber has no cursor yet, or none is registered, it
deletes nothing. It counts only its own app's subscribers, so an app that
prunes must register every subscriber sharing the database. Below the
cut-off it keeps:

- events at or above the horizon;
- events younger than `GAME_EVENT_RETENTION_DAYS` (30) days, by
  `occurred_at`;
- poison events, for troubleshooting (see [Poison events](#poison-events));
- events with an unresolved give-up (see
  [Given-up deliveries](#given-up-deliveries));
- the newest event below the horizon, where a new subscriber starts, so a new
  subscriber never replays events that lagging subscribers still need.

It deletes in batches of `PRUNE_BATCH_SIZE` (1000) events in `(tx_id, id)`
order, each in its own transaction, until a batch deletes fewer. A batch first
deletes the resolved give-ups of its events, then the events. A give-up
recorded concurrently makes the delete fail on the restricting foreign key;
the batch rolls back, the error propagates, and the next run retries.

### Restoring into another cluster

Positions are cluster-bound: `tx_id` and `last_tx_id` are `xid8` values from
one Postgres cluster's transaction counter. A dump copies them verbatim, and the
counters of different clusters are unrelated (and usually lower), so restored
cursors could sit above every new event and skip them silently. Restoring into
another cluster therefore requires rebasing positions, and because delivery
order is `(tx_id, id)`, which can differ from `id` order, a shared `tx_id`
cannot preserve a cursor's place among the events. `backup-cli restore`
instead sets every event's `tx_id` to `1` and moves every cursor to
`(1, greatest event id)`: after a local restore every restored event counts as
delivered for every subscriber, and only later local events are delivered (see
[backup-cli](../backup-cli/index.md)). Restoring into the same cluster needs
nothing. The dispatcher logs an error naming a
subscriber, once per process, when its cursor is at or past the cluster's
snapshot horizon (`pg_snapshot_xmax`), and still changes nothing.

### Registering the dispatcher

`GameEventDispatchModule.register({ imports, subscribers, poisonReporter })`
hosts the dispatcher in an app and exports `GameEventDispatcherService`,
`GameEventGiveUpService`, `GameEventReplayService` and
`GameEventPrunerService`. The registered module is global, so an app
registers it once, in its root module, and any of its feature modules can
inject those services.
`poisonReporter` is optional; without one, poison events are only logged.

## Given-up deliveries

When the dispatcher gives up on an event for a subscriber, it writes a row to
`game_event_give_ups` through `GameEventGiveUpService.record`, in the same
transaction that moves the cursor past the event. The row names the
subscriber and the event, and holds the number of attempts
(`MAX_HANDLER_ATTEMPTS`) and the last error's message, cut to
`GAME_EVENT_GIVE_UP_ERROR_MAX_LENGTH` (2000) characters, without its stack.
There is at most one row per subscriber and event: a repeated give-up, for
example after a cursor is rewound by hand, leaves the existing row as it is.
The error log line is still written. Poison events never produce a give-up; they are handled on the event itself (see
[Poison events](#poison-events)).

A give-up stays open until `GameEventGiveUpService.resolve(id, resolution)`
marks it `retried` or `dismissed` (`GAME_EVENT_GIVE_UP_RESOLUTIONS` in
`packages/domain-enums`). That sets `resolved_at` and `resolution` together;
resolving an unknown or already resolved give-up changes nothing and returns
`undefined`; otherwise it returns the resolved give-up's id, subscriber and
event id. `listUnresolved()` returns the open give-ups, oldest first, each with
its event's type, origin and time.

`GameEventReplayService.replay(id)` delivers a given-up event again to the
subscriber that gave up on it, once, with no retries.

A replay row-locks the open give-up in a transaction, which serializes replay
attempts of that give-up. A concurrent replay waits for the lock for at most
`GAME_EVENT_GIVE_UP_LOCK_TIMEOUT_MS` (5 seconds, set with `SET LOCAL` so it ends
with the transaction, so waits cannot go on indefinitely) and reports `busy` if
the wait times out. At most `MAX_CONCURRENT_REPLAYS` (2) replays run at once per
service instance, because each holds a pooled connection while its handler needs
another; a further replay reports `busy` at once without opening a transaction.

`resolveBounded(id, resolution)`, which the bot's Dismiss button uses, is
`resolve` in a transaction with the same lock wait: it returns `resolved`,
`not-open` (unknown or already resolved) or `busy` when a running replay holds
the row for longer than the wait, so a click's wait cannot go on indefinitely.
Each call opens a transaction, so concurrent clicks can still hold pooled
connections until their waits expire.

A replay resolves the give-up as `retried` in its transaction when the handler
returns; a waiting replay then finds it resolved and delivers nothing. When the
handler throws, the give-up stays open and the error is logged, and a waiting
replay then delivers it again. A give-up that is already resolved, whose
subscriber is not registered in the app, or whose event no longer parses is
reported as such and left unchanged.

A replay never reads or moves the subscriber's cursor and does not take its
advisory lock: handlers are idempotent, so it is no different from two machines
delivering at once.

The Discord bot's
[`/givenupevents`](../discord-bot/slash-commands/given-up-events.md) command
lists open give-ups and replays or dismisses them.

The row's `event_id` references the event with `ON DELETE RESTRICT`, so the
database refuses to delete an event that still has a give-up row (see
[Retention](#retention)).

## Poison events

A stored event that does not parse against the schema is skipped by every
subscriber, so it never blocks the events behind it. Each subscriber that skips
it logs it. The first subscriber to meet it also marks it reported, in the same
transaction that moves its cursor past it, and hands it to the app's
`PoisonGameEventReporter` once. Without a reporter it is still marked and
logged, never reported. A reporter that fails is logged and ignored.

In the bot, the reporter posts the event's id, type, origin, reason and payload
to the channel in `GAME_EVENTS_DEBUG_DISCORD_CHANNEL_ID`, without mentions. The
variable is optional: left unset, poison events are only logged.

## Hosting

`apps/discord-bot` hosts the dispatcher with `GameEventDispatchModule.register`.
Only the machine that holds the leader lock does anything with it. Once it is
active it polls every 5 seconds (`GameEventPollingService`), runs the
era-end clock (`EraEndClockService`), which publishes `era_ended` under the
`clock` origin at startup and then daily at 06:00 UTC, and prunes the outbox
(`GameEventPruningClockService`, see [Retention](#retention)) at
startup and then daily at 07:00 UTC, logging how many events it deleted. A
failed prune is logged and retried on the next run. The bot registers every
subscriber of the database, as pruning requires. The bot's live TP import
runs under the `tp-live` origin. The dispatcher's per-subscriber locks keep
deliveries single even if two machines poll at once.

## Derived events

Events that follow from a recomputed value, rather than from a write, are not
built. An evaluator for them would publish an event when a recomputed value
differs from its stored one.

## Adding an event type

1. Add the type to `GAME_EVENT_TYPES` in `packages/domain-enums`.
2. Add a migration for the new event type enum value.
3. Add a member to `gameEventSchema`, with a strict payload.
4. Publish it from the producer, inside the write's transaction.
5. Add a row for it to the table above.

A change to an existing payload shape never edits it in place: add a schema
version with an upgrade-on-read step, or add a new event type.

## Subscribers

| Name                | App                | Event types                                           | Notes                                                                                                                                                                                                                       |
| ------------------- | ------------------ | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bounty-settlement` | `apps/discord-bot` | `player_status_changed`, `player_killed`, `era_ended` | Settles bounties and announces them; idempotent on the bounty's outcome; stores but does not announce events of origin `bbl-import`. See [settlement messages](../discord-bot/bounty-announcements.md#settlement-messages). |

## Adding a subscriber

A subscriber is an injectable service that implements `GameEventSubscriber`.
It gets its own cursor, so it tracks its own position independently of other
subscribers.

1. Give it a `name` that is unique across every app sharing the database, and
   the `eventTypes` it wants (at least one).
2. Make `handle` idempotent: an event can be delivered more than once. It may
   ignore events by `origin`, for example bulk imports.
   The dispatcher runs handlers without an origin context, so a handler that
   writes through game-data's publishing services must run that write inside
   `GameEventOriginContextService.run`, typically with the `bot` origin.
3. Export it from a module and list it in the host app's
   `GameEventDispatchModule.register`.

## Dependencies

`packages/db`, `packages/domain-enums` and `packages/logging`, plus NestJS and
zod. It is depended on by `packages/game-data`, `packages/api-server` and
`apps/discord-bot`, and by `packages/game-data-queries` as a dev dependency
for its e2e specs.

## Development

```bash
pnpm --filter @blood-bowl-tracker/game-events run build
pnpm --filter @blood-bowl-tracker/game-events run test
pnpm --filter @blood-bowl-tracker/game-events run verify
```

The package's own tests are unit tests. The dispatcher's real-Postgres e2e
(`game-event-dispatch.e2e-spec.ts`), the pruner's
(`game-event-pruning.e2e-spec.ts`), the replay's
(`game-event-replay.e2e-spec.ts`) and the outbox's
(`game-events-outbox.e2e-spec.ts`) live in `packages/game-data/test`, because
they need the shared Postgres test harness there; run them with
`pnpm --filter @blood-bowl-tracker/game-data run test:e2e`.
