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

| Type                    | Payload                                                             | Producers                                       |
| ----------------------- | ------------------------------------------------------------------- | ----------------------------------------------- |
| `player_status_changed` | `playerId`, `from` (a player status or null), `to`                  | player writes in `packages/game-data`           |
| `player_killed`         | `playerId`, `matchId`, optional `killerPlayerId`, `killerTeamEraId` | match and player writes in `packages/game-data` |
| `era_ended`             | `eraId`                                                             | era end detection in `packages/game-data`       |

The list of types lives in `packages/domain-enums` as `GAME_EVENT_TYPES`, and
the schema has exactly one member per type.

## Origins

Each stored event records where it came from, one of `GAME_EVENT_ORIGINS` in
`packages/domain-enums`. Subscribers use the origin to tell live activity from
bulk imports.

## Tables

`game_events` is the outbox, `game_event_cursors` holds each subscriber's
position, and `era_end_events` records era ends. All three are history-tracked
like every other table (see [database](../database.md)).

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

`apps/discord-bot` hosts the dispatcher that reads new events and delivers them
to subscribers in order, advancing each subscriber's cursor. The dispatcher is
documented here as it lands.

## Poison events

An event that a subscriber repeatedly fails to handle must not block the events
behind it. How such events are set aside and surfaced is documented here as it
lands.

## Adding an event type

1. Add the type to `GAME_EVENT_TYPES` in `packages/domain-enums`.
2. Add a member to `gameEventSchema`, with a strict payload.
3. Publish it from the producer, inside the write's transaction.
4. Add a row for it to the table above.

A change to an existing payload shape never edits it in place: add a schema
version with an upgrade-on-read step, or add a new event type.

## Adding a subscriber

A subscriber is an injectable service registered with the dispatcher. It gets
its own cursor, so it sees every event once, independent of other subscribers.

## Dependencies

`packages/db`, `packages/domain-enums` and `packages/logging`, plus NestJS and
zod. It is depended on by `packages/game-data`, `packages/api-server` and
`apps/discord-bot`.

## Development

```bash
pnpm --filter @blood-bowl-tracker/game-events run build
pnpm --filter @blood-bowl-tracker/game-events run test
pnpm --filter @blood-bowl-tracker/game-events run verify
```
