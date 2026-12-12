import { pgSchema } from 'drizzle-orm/pg-core';

/**
 * The game event framework's tables: the outbox and the subscribers'
 * cursors. Kept apart from `game_data`, as packages/game-events is apart
 * from packages/game-data.
 */
export const gameEventsSchema = pgSchema('game_events');
