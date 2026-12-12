import type {
  GameEventOrigin,
  GameEventType,
} from '@blood-bowl-tracker/domain-enums';
import { PLAYER_STATUSES } from '@blood-bowl-tracker/domain-enums';
import { z } from 'zod';

/**
 * The schema version every event is published with today. A change to a
 * published payload shape adds a version (with an upgrade-on-read step in
 * `GameEventParserService`) or a new event type; it never edits a shape in
 * place.
 */
export const CURRENT_GAME_EVENT_SCHEMA_VERSION = 1;

const id = z.number().int().positive();

/**
 * The single source of truth for game event payloads, keyed on `type`.
 * Payloads are strict, so an unexpected key fails both publishing and
 * reading.
 */
export const gameEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('player_status_changed'),
    payload: z.strictObject({
      playerId: id,
      from: z.enum(PLAYER_STATUSES).nullable(),
      to: z.enum(PLAYER_STATUSES),
    }),
  }),
  z.object({
    type: z.literal('player_killed'),
    payload: z.strictObject({
      playerId: id,
      matchId: id,
      killerPlayerId: id.optional(),
      killerTeamEraId: id.optional(),
    }),
  }),
  z.object({
    type: z.literal('era_ended'),
    payload: z.strictObject({ eraId: id }),
  }),
]);

/** An event as a producer publishes it. */
export type GameEvent = z.infer<typeof gameEventSchema>;

export type GameEventOfType<T extends GameEventType> = Extract<
  GameEvent,
  { type: T }
>;

/** What the outbox adds to every event. */
export interface GameEventEnvelope {
  id: number;
  origin: GameEventOrigin;
  occurredAt: Date;
}

/**
 * An event as a subscriber receives it. Distributed over the union, so
 * narrowing on `type` narrows `payload`.
 */
export type StoredGameEvent = GameEvent extends infer E
  ? E extends GameEvent
    ? E & GameEventEnvelope
    : never
  : never;
