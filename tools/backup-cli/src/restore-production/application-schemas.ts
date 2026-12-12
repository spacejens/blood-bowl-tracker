/**
 * The schemas the application's migrations create, and the only ones
 * `restore-production` drops and restores: `game_data`,
 * `discord_bot_usage` and `game_events` hold the tables, `public` the
 * shared trigger functions, and `drizzle` the migration journal. Neon's own
 * schemas are never touched. `public` comes last because the wipe recreates it empty.
 */
export const APPLICATION_SCHEMAS = [
  'game_data',
  'discord_bot_usage',
  'game_events',
  'drizzle',
  'public',
] as const;
