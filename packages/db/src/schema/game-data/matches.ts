import { MATCH_CATEGORIES } from '@blood-bowl-tracker/domain-enums';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  integer,
  serial,
  timestamp,
  unique,
  varchar,
} from 'drizzle-orm/pg-core';

import { historyTrackedTable } from '../history';
import { competitions } from './competitions';
import { gameData } from './pg-schema';
import { teamEras } from './team-eras';

/**
 * See `MATCH_CATEGORIES` in `@blood-bowl-tracker/domain-enums` for what each
 * value means and why consistency with the competition's `type` is validated
 * in application code rather than in the database.
 */
export const matchCategoryEnum = gameData.enum(
  'match_category',
  MATCH_CATEGORIES,
);

/**
 * `matches` and `match_teams` are defined in one module because their foreign
 * keys point at each other: `match_teams.match_id -> matches.id` and
 * `matches.winning_match_team_id -> match_teams.id`. Splitting them across
 * two modules would require a circular import between them; the repo has no
 * other module cycle (`pnpm hygiene:cycles`), so they are colocated instead.
 *
 * `match_teams.match_id` references `matches.id` via a lazily-evaluated
 * callback (`(): AnyPgColumn => matches.id`) rather than the usual
 * `() => matches.id` inline arrow, because `matches` is declared later in
 * this module — the lazy callback is only invoked after both `const`s have
 * been assigned, so the forward reference resolves correctly and
 * drizzle-kit still emits the `match_teams_match_id_matches_id_fk`
 * constraint.
 */
const matchTeamsTable = historyTrackedTable({
  schema: gameData,
  name: 'match_teams',
  columns: {
    id: serial('id').primaryKey(),
    matchId: integer('match_id')
      .references((): AnyPgColumn => matches.id)
      .notNull(),
    teamEraId: integer('team_era_id')
      .references(() => teamEras.id)
      .notNull(),
    /**
     * This team's final touchdown count for the match — a deliberate
     * denormalization of the `touchdown` match events attributed to this row,
     * computed once at import time (see MatchOutcomesService in
     * packages/game-data). Defaults to 0 so the column can be NOT NULL both
     * before the outcome step has run and for sides that scored nothing.
     */
    score: integer('score').notNull().default(0),
  },
  extraConfig: (t) => ({
    uniqueMatchTeam: unique('match_teams_match_id_team_era_id_unique').on(
      t.matchId,
      t.teamEraId,
    ),
  }),
});

export const matchTeams = matchTeamsTable.table;
export const matchTeamsHistory = matchTeamsTable.historyTable;

export type MatchTeam = typeof matchTeams.$inferSelect;
export type NewMatchTeam = typeof matchTeams.$inferInsert;

/**
 * A match exists before it is played: `played_at` is NULL until the match
 * has been played, and `scheduled_at` optionally says when it is planned.
 * A match is played exactly when `played_at` is set, and a played match
 * never keeps a scheduled time (`matches_scheduled_only_when_unplayed`).
 * Readers select matches through `isPlayed`, `isUpcoming` or `isUnplayed` in
 * `match-played.ts`, which the `local/no-raw-matches-table` lint rule
 * enforces.
 */
const matchesTable = historyTrackedTable({
  schema: gameData,
  name: 'matches',
  columns: {
    id: serial('id').primaryKey(),
    competitionId: integer('competition_id')
      .references(() => competitions.id)
      .notNull(),
    playedAt: timestamp('played_at', { withTimezone: true }),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    name: varchar('name', { length: 255 }).notNull(),
    category: matchCategoryEnum('category').notNull(),
    /**
     * Set when the match's source stopped listing it before it was played.
     * Tracked rows cannot be deleted, so the match is flagged instead, and
     * `isUpcoming` leaves it out. A later planned or played write of the
     * same match clears the flag (see MatchesService in packages/game-data).
     */
    removed: boolean('removed').notNull().default(false),
    /**
     * Whether the bot has yet to nominate players for what they did in this
     * match. Set only by a live import that newly records the match as
     * played, and cleared once the bot has dealt with it.
     */
    awaitsBotNominations: boolean('awaits_bot_nominations')
      .notNull()
      .default(false),
    /**
     * The `match_teams` row that won. On a played match, NULL always and
     * only means a draw: every played match's outcome is fully resolved at
     * import time, so there is no third "not computed" state. On a match
     * that is not yet played, NULL means "no result yet", not a draw, so
     * every outcome and draw count reads played matches only. Works
     * uniformly for the normal two-team match and for the four-team merged
     * Ogretoberfest finals.
     */
    winningMatchTeamId: integer('winning_match_team_id').references(
      () => matchTeams.id,
    ),
  },
  extraConfig: (t) => ({
    scheduledOnlyWhenUnplayed: check(
      'matches_scheduled_only_when_unplayed',
      sql`${t.scheduledAt} IS NULL OR ${t.playedAt} IS NULL`,
    ),
    removedOnlyWhenUnplayed: check(
      'matches_removed_only_when_unplayed',
      sql`${t.removed} = false OR ${t.playedAt} IS NULL`,
    ),
  }),
});

export const matches = matchesTable.table;
export const matchesHistory = matchesTable.historyTable;

export type Match = typeof matches.$inferSelect;
export type NewMatch = typeof matches.$inferInsert;
