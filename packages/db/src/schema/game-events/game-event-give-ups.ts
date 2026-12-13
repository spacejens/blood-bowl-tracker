import { GAME_EVENT_GIVE_UP_RESOLUTIONS } from '@blood-bowl-tracker/domain-enums';
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  serial,
  text,
  timestamp,
  unique,
  varchar,
} from 'drizzle-orm/pg-core';

import { GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH } from './game-event-cursors';
import { gameEvents } from './game-events';
import { gameEventsSchema } from './pg-schema';

/** See `GAME_EVENT_GIVE_UP_RESOLUTIONS` in `@blood-bowl-tracker/domain-enums`. */
export const gameEventGiveUpResolutionEnum = gameEventsSchema.enum(
  'game_event_give_up_resolution',
  GAME_EVENT_GIVE_UP_RESOLUTIONS,
);

/**
 * Deliveries a subscriber gave up on: one row per subscriber and event,
 * written by the dispatcher in the same transaction that moves the
 * subscriber's cursor past the event. `attempts` is how many times the
 * handler ran, and `last_error` is the last error's message, truncated
 * (no stack).
 *
 * A row is open until it is resolved: `resolved_at` and `resolution` are
 * set together, as the check below enforces.
 *
 * `event_id` restricts deletion: an event with a give-up row cannot be
 * deleted, so pruning must keep events with open give-ups and delete a
 * resolved give-up before its event. The `event_id` index serves that
 * lookup and the foreign key check on every event delete.
 *
 * Not history-tracked (see docs/database.md): it is operational dispatcher
 * state that goes away with its event.
 */
export const gameEventGiveUps = gameEventsSchema.table(
  'game_event_give_ups',
  {
    id: serial('id').primaryKey(),
    subscriber: varchar('subscriber', {
      length: GAME_EVENT_SUBSCRIBER_NAME_MAX_LENGTH,
    }).notNull(),
    eventId: integer('event_id')
      .notNull()
      .references(() => gameEvents.id, { onDelete: 'restrict' }),
    attempts: integer('attempts').notNull(),
    lastError: text('last_error').notNull(),
    givenUpAt: timestamp('given_up_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolution: gameEventGiveUpResolutionEnum('resolution'),
  },
  (t) => [
    unique('game_event_give_ups_subscriber_event_id_unique').on(
      t.subscriber,
      t.eventId,
    ),
    index('game_event_give_ups_event_id_index').on(t.eventId),
    check(
      'game_event_give_ups_resolved_together',
      sql`(${t.resolvedAt} IS NULL) = (${t.resolution} IS NULL)`,
    ),
  ],
);

export type GameEventGiveUp = typeof gameEventGiveUps.$inferSelect;
