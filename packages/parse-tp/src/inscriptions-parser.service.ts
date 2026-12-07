import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { TpIdShapeService } from './tp-id-shape.service';
import { TpRawIdSchema } from './tp-raw-id.schema';

/**
 * One registered coach extracted from a TP
 * `inscriptions_<slug>_inscriptions.json` file. `id` is TP's own stable
 * internal account GUID (identical for the same coach across every competition
 * and era). `nafNumber` is present for most coaches but genuinely absent for
 * some (no NAF link) — hence optional.
 */
export interface TpCoach {
  id: string;
  name: string;
  nafNumber?: number;
}

const InscriptionEntrySchema = z.object({
  player: z.object({
    id: z.string(),
    userNameToShow: z.string(),
    nafNumber: z.number().optional(),
  }),
});

// An inscriptions file is an object keyed by category id (a string), each
// value an array of registration entries. Extra fields on the entry and the
// player object are allowed and dropped (zod's default non-strict parsing).
const InscriptionsSchema = z.record(
  z.string(),
  z.array(InscriptionEntrySchema),
);

/**
 * One registration's team's TP roster id, with the registration's own
 * inscription id when the entry carries one.
 */
export interface TpInscriptionTeam {
  inscriptionId?: number;
  rosterId: string;
}

// The same file, read for each registration's team and, where present, its
// own id: every entry carries a nested `roster` copy whose `id` is the team's
// TP roster id. Only the roster id is required, so a registration without an
// id of its own still names its team.
const InscriptionTeamsSchema = z.record(
  z.string(),
  z.array(
    z.object({
      id: z.number().int().optional(),
      roster: z.object({ id: TpRawIdSchema }),
    }),
  ),
);

@Injectable()
export class InscriptionsParserService {
  constructor(private readonly ids: TpIdShapeService) {}

  /**
   * Validate and flatten a parsed TP inscriptions JSON body into one flat
   * `TpCoach[]` across every category. `name` is `player.userNameToShow`
   * trimmed. Duplicate ids across categories are left in place — deduping is
   * the importer's job. Throws an Error whose message names the failing field
   * on any shape mismatch.
   */
  parseCoaches(content: unknown): TpCoach[] {
    const result = InscriptionsSchema.safeParse(content);
    if (!result.success) {
      throw this.invalid(result.error);
    }
    return Object.values(result.data).flatMap((entries) =>
      entries.map((entry) => {
        const coach: TpCoach = {
          id: entry.player.id,
          name: entry.player.userNameToShow.trim(),
        };
        if (entry.player.nafNumber !== undefined) {
          coach.nafNumber = entry.player.nafNumber;
        }
        return coach;
      }),
    );
  }

  /**
   * Validate and flatten a parsed TP inscriptions JSON body into the TP
   * roster id of every registration, across every category, in file order,
   * each normalised to its string form. Duplicates are left in place —
   * deduping is the caller's job. Throws an Error whose message names the
   * failing field on any shape mismatch.
   */
  parseRosterIds(content: unknown): string[] {
    return this.parseInscriptionTeams(content).map((team) => team.rosterId);
  }

  /**
   * Every registration's team's TP roster id (normalised), with its
   * inscription id when the entry has one, across every category, in file
   * order. An award names its team by inscription id; this is how it is
   * looked up. Throws an Error whose message names the failing field on any
   * shape mismatch.
   */
  parseInscriptionTeams(content: unknown): TpInscriptionTeam[] {
    const result = InscriptionTeamsSchema.safeParse(content);
    if (!result.success) {
      throw this.invalid(result.error);
    }
    return Object.values(result.data).flatMap((entries) =>
      entries.map((entry) => {
        const rosterId = this.ids.normalize(entry.roster.id);
        return entry.id === undefined
          ? { rosterId }
          : { inscriptionId: entry.id, rosterId };
      }),
    );
  }

  private invalid(error: z.ZodError): Error {
    return new Error(
      `Invalid TP inscriptions JSON: ${error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ')}`,
    );
  }
}
