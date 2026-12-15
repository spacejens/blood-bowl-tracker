import { z } from 'zod';

import { ImportResultSchema } from './import-result';
import { UnspentSppSnapshotSchema } from './player';
import { TeamEraSchema } from './team';
import { TpIdSchema } from './tp-id';

/**
 * A player known only from a match's embedded roster snapshot: a player who
 * has since left the roster is absent from the roster file itself, while
 * match events still name them. Only these fields are carried for such an entry.
 */
export const TpMatchEmbeddedPlayerSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  number: z.number().int(),
  lineUpMasterId: z.number().int(),
  rosterId: TpIdSchema,
  fallbackPositionName: z.string(),
  isBigGuy: z.boolean(),
  totalStarPlayerPoints: z.number(),
  /**
   * TP's unspent SPP from the same entry as `totalStarPlayerPoints`, as of
   * the download. Optional: an entry may lack it. Not checked for sign or
   * against the total here: the server decides whether a reported figure
   * makes sense. A roster file's own entry carries it too; a match-embedded
   * entry's is used only for a player no roster file lists.
   */
  starPlayerPoints: z.number().int().optional(),
  /**
   * TP's undocumented `state` bitmask, describing the player as of the
   * download rather than as of the match. Optional: older data may lack it.
   */
  state: z.number().int().nonnegative().optional(),
  /** TP's `isActive` flag, as of the download. Optional like `state`. */
  isActive: z.boolean().optional(),
  /**
   * The skillMasterIds a match snapshot lists for the player, as of the
   * download, with no names attached. The import reads Loner among them to
   * decide whether a player named Journeyman is a journeyman. Optional: a
   * roster file's own entry carries its skills in a richer shape instead.
   */
  skillMasterIds: z.array(z.number().int()).optional(),
});

/** Input of `tpRosters.import`. */
export const ImportTpRosterSchema = z.object({
  /** One TP roster exactly as TP's API returns it; parsed server-side. */
  roster: z.unknown(),
  /** The era to import the team under, by name (its TP external id). */
  era: z.string().min(1),
  /** The name TP's external system is registered under. */
  externalSystemName: z.string().min(1),
  /** This roster's players seen only in match snapshots, if any. */
  matchEmbeddedPlayers: z.array(TpMatchEmbeddedPlayerSchema).default([]),
  /**
   * When true, the players' `spp_total` is left alone: the caller writes it
   * afterwards through `players.syncReportedSppAdjustments`, from the
   * `reportedSppTotal` this import returns. tools/import-tp sends it; the
   * live import does not: it writes TP's total here and, in a match or
   * competition import, settles it in-process afterwards.
   */
  deferSppTotal: z.boolean().optional(),
  /**
   * The team's old numeric TP id, when the roster's own id is a UUID and the
   * caller knows that UUID's old id from more than this one copy (the bulk
   * import's run-wide alias map). When given, the team is keyed by it instead
   * of the old id this copy's image file names; when absent, that image file
   * id is used. Ignored for a roster whose own id is numeric.
   */
  legacyTpId: TpIdSchema.regex(/^[1-9]\d*$/).optional(),
  /**
   * Other TP roster ids the caller knows this same team by (the bulk
   * import's other copies of the team, read under its numeric id or a UUID,
   * that this copy was chosen over). Each is added as a TP external id of
   * the team, so every id resolves to it, whatever the roster's own id.
   */
  aliasTpIds: z.array(TpIdSchema).optional(),
  /**
   * The subset of the team's TP ids that belong to this call's era: the ids
   * of the copies of this same era's roster that this copy was chosen over.
   * Each is added as a TP external id of the team's era, next to the
   * roster's own id and its old numeric id. An id of another era's roster
   * (every `aliasTpIds` entry the caller does not repeat here) stays a
   * team-level id only, so a team era is never linked to another era's
   * roster page on TP.
   */
  eraAliasTpIds: z.array(TpIdSchema).optional(),
});

/** One player the import upserted, by TP `lineUps[].id`. */
export const TpImportedPlayerSchema = z.object({
  lineUpId: z.number().int(),
  playerId: z.number().int(),
  created: z.boolean(),
  /** The career SPP total TP reports for the player (roster or snapshot, the higher). */
  reportedSppTotal: z.number().int(),
  /**
   * One entry's own `starPlayerPoints` with that same entry's own
   * `totalStarPlayerPoints` (not the higher total another entry may report).
   * The entry is the roster file's, or, for a player no roster file lists,
   * the match-embedded one. Absent for an entry with no `starPlayerPoints`.
   */
  unspentSppSnapshot: UnspentSppSnapshotSchema.optional(),
});

/** Output of `tpRosters.import`. */
export const TpRosterImportResultSchema = z.object({
  team: ImportResultSchema,
  players: ImportResultSchema,
  /** Every team era the team has after the import; empty if not imported. */
  teamEras: z.array(TeamEraSchema),
  importedPlayers: z.array(TpImportedPlayerSchema),
});

export type TpMatchEmbeddedPlayer = z.infer<typeof TpMatchEmbeddedPlayerSchema>;
export type ImportTpRoster = z.infer<typeof ImportTpRosterSchema>;
export type TpImportedPlayer = z.infer<typeof TpImportedPlayerSchema>;
export type TpRosterImportResult = z.infer<typeof TpRosterImportResultSchema>;
