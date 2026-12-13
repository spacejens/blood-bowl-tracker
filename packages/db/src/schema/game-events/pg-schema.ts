import { pgSchema } from 'drizzle-orm/pg-core';

/**
 * The game event framework's tables: the outbox, the subscribers' cursors
 * and the deliveries subscribers gave up on. Kept apart from `game_data`, as
 * packages/game-events is apart from packages/game-data.
 */
export const gameEventsSchema = pgSchema('game_events');
