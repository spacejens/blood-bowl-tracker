import { z } from 'zod';

import { ImportResultSchema } from './import-result';
import { TpIdSchema } from './tp-id';

/**
 * All a competition import reads of a TP tournament: its identity and its
 * number of playoff places.
 */
export const TpCompetitionTournamentSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  /**
   * The tournament as named in TP's frontend URLs. Stored as a second TP
   * external id of the competition, next to the numeric id, so a TP feed
   * notification that only links the competition can tell whether it was
   * imported without asking TP.
   */
  slug: z.string().min(1),
  /**
   * How many teams go on to the playoffs. Left out when TP gives no single
   * number, which keeps the one already stored.
   */
  playoffPlaces: z.number().int().optional(),
});

/**
 * One award handed out in a TP competition, from
 * `awards_<slug>_awards.json`, as packages/parse-tp's AwardsParserService
 * reads it.
 *
 * `rosterId` is the team's current TP id once linked through the
 * inscriptions file, else `inscription.roster.id`. The award entry's coach and
 * player identity fields (`inscription.player`, `inscription.players`,
 * `inscription.coachRank`) are deliberately not carried: they are a less
 * complete duplicate of data the inscriptions import already covers, and TP
 * records no individual player awards at all.
 */
export const TpCompetitionAwardSchema = z.object({
  id: z.number().int(),
  /**
   * TP's raw numeric code (1/2/3 placements; 100 and 200 are the same Best
   * Stunty / Wooden Spoon pair under fourth- and third-era numbering). It is
   * NOT globally unique per trophy: the same code means a different trophy
   * in a different competition group, so classification is left to the
   * importer.
   */
  awardType: z.number().int(),
  /**
   * Present only on the stunty/spoon entries, where it is exactly "Best
   * Stunty" or "Wooden Spoon" and is the only thing separating the two
   * within one file.
   */
  name: z.string().optional(),
  rosterId: TpIdSchema,
  /**
   * Another TP id of the same team, tried when `rosterId` names no linked
   * participant: the team's old numeric id, read from the award's
   * `imageFile` prefix or carried over when the award was linked through
   * its inscription.
   */
  fallbackRosterId: TpIdSchema.optional(),
});

/** Input of `tpCompetitions.import`. */
export const ImportTpCompetitionSchema = z.object({
  /** The tournament's TP id, name and slug. */
  tournament: TpCompetitionTournamentSchema,
  /**
   * Every dated match's date across the competition, an unplayed match's
   * scheduled date included; ISO strings on the wire.
   */
  playedDates: z.array(z.coerce.date()),
  /** The era to import a new competition under, by name (its TP external id). */
  era: z.string().min(1),
  /** TP roster ids of every team registered to the competition. */
  participantRosterIds: z.array(TpIdSchema),
  /** The competition's awards; empty for one with none yet. */
  awards: z.array(TpCompetitionAwardSchema),
});

/**
 * Output of `tpCompetitions.import`, one result per stage: `competition`
 * (its upsert), `participation` (linking its registered teams) and
 * `trophyAwards`. A stage whose prerequisite failed reports nothing imported
 * and no error of its own.
 */
export const TpCompetitionImportResultSchema = z.object({
  competition: ImportResultSchema,
  participation: ImportResultSchema,
  trophyAwards: ImportResultSchema,
});

export type TpCompetitionTournament = z.infer<
  typeof TpCompetitionTournamentSchema
>;
export type TpCompetitionAward = z.infer<typeof TpCompetitionAwardSchema>;
export type ImportTpCompetition = z.infer<typeof ImportTpCompetitionSchema>;
export type TpCompetitionImportResult = z.infer<
  typeof TpCompetitionImportResultSchema
>;
