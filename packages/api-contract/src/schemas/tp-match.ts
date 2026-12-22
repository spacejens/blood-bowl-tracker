import { z } from 'zod';

import { ImportResultSchema } from './import-result';
import { TpIdSchema } from './tp-id';

/**
 * One match's position in its TP competition's bracket: all a match's
 * category classification reads. A season's playoff stage is identified by
 * the ascending `(phaseOrder, round)` position among every match in the
 * competition, together with its number of playoff places, and a final is
 * told from a bronze match by which teams won the semifinals — so classifying
 * one match needs this for all of them.
 */
export const TpBracketMatchSchema = z.object({
  id: TpIdSchema,
  phaseOrder: z.number().int(),
  round: z.number().int(),
  homeTeamTpId: TpIdSchema,
  awayTeamTpId: TpIdSchema,
  /** Absent when TP records no result for the match yet. */
  winner: z.enum(['home', 'away', 'draw']).optional(),
});

/** Input of `tpMatches.import`. */
export const ImportTpMatchSchema = z.object({
  /** One TP match exactly as TP's API returns it; parsed server-side. */
  match: z.unknown(),
  /** Every match in the match's competition, the match itself included. */
  bracket: z.array(TpBracketMatchSchema),
  /** TP's id of the match's competition (its tournament id), already imported. */
  competitionTpId: z.number().int(),
  /**
   * How many teams go on to the competition's playoffs, which decides what
   * stages its playoff has. Without it, a season's playoff match is reported
   * as an error rather than imported; other matches do not need it.
   */
  playoffPlaces: z.number().optional(),
  /**
   * True when part of the bracket that could come before other playoff matches
   * is missing or could not be read. Playoff stages are told by position, so
   * a season's playoff match is then reported as an error rather than
   * imported; other matches are not affected.
   */
  stagesUncertain: z.boolean().optional(),
});

/** A star player a match's team hired through its inducements, by DB id. */
export const TpHiredStarPlayerSchema = z.object({
  playerId: z.number().int(),
  /** True when this import inserted the player row. */
  created: z.boolean(),
});

/**
 * Output of `tpMatches.import`, one result per stage: `match` (resolving its
 * competition and teams, classifying it and upserting its row),
 * `participation` (its teams, on the match and on the competition),
 * `starPlayerHires` (the star players either team hired through the match's
 * inducements), `events` and `outcome`. A stage whose prerequisite failed
 * reports nothing imported and no error of its own. `hiredStarPlayers` lists
 * every star player the hires stage upserted, each once. An unplayed match
 * reports only `match` and `participation`.
 */
export const TpMatchImportResultSchema = z.object({
  match: ImportResultSchema,
  participation: ImportResultSchema,
  starPlayerHires: ImportResultSchema,
  events: ImportResultSchema,
  outcome: ImportResultSchema,
  hiredStarPlayers: z.array(TpHiredStarPlayerSchema),
});

export type TpBracketMatch = z.infer<typeof TpBracketMatchSchema>;
export type TpHiredStarPlayer = z.infer<typeof TpHiredStarPlayerSchema>;
export type TpMatchImportResult = z.infer<typeof TpMatchImportResultSchema>;
