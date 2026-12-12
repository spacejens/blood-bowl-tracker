/**
 * A place in the outbox's delivery order: an event's inserting transaction
 * id (`xid8`, as a decimal string) and its own id, compared as a pair.
 */
export interface GameEventPosition {
  txId: string;
  eventId: number;
}

/** Before every event. */
export const START_OF_GAME_EVENTS: GameEventPosition = {
  txId: '0',
  eventId: 0,
};
