/**
 * The kinds of fact the game event bus carries. An event states what
 * happened to game data; what a subscriber does about it is its own business.
 * Payload shapes live in packages/game-events.
 *
 * - `player_status_changed` — a write changed a player's stored status.
 * - `player_killed` — a match event records a player's death.
 * - `era_ended` — an era's end date has passed.
 */
export const GAME_EVENT_TYPES = [
  'player_status_changed',
  'player_killed',
  'era_ended',
] as const;

export type GameEventType = (typeof GAME_EVENT_TYPES)[number];

/**
 * Where a game event came from: one of the importers calling the API
 * (`bbl-import`, `tp-import`, `manual-import`), the bot's live TP import
 * (`tp-live`), the bot acting on a command (`bot`), or the bot's own
 * schedule (`clock`).
 */
export const GAME_EVENT_ORIGINS = [
  'bbl-import',
  'tp-import',
  'manual-import',
  'tp-live',
  'bot',
  'clock',
] as const;

export type GameEventOrigin = (typeof GAME_EVENT_ORIGINS)[number];

/**
 * How a recorded give-up (a delivery the dispatcher stopped retrying) was
 * settled:
 *
 * - `retried` — the event was delivered to the subscriber again.
 * - `dismissed` — it was decided the delivery is not needed.
 */
export const GAME_EVENT_GIVE_UP_RESOLUTIONS = ['retried', 'dismissed'] as const;

export type GameEventGiveUpResolution =
  (typeof GAME_EVENT_GIVE_UP_RESOLUTIONS)[number];
