import type { TpCompetitionAward } from '@blood-bowl-tracker/api-contract';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { TpIdShapeService } from './tp-id-shape.service';
import { TpRawIdSchema } from './tp-raw-id.schema';

const TpAwardEntrySchema = z.object({
  id: z.number(),
  awardType: z.number(),
  name: z.string().optional(),
  /** The winner; TP omits the key until the award has been won. */
  inscription: z
    .object({
      id: z.number().int().optional(),
      roster: z.object({
        id: TpRawIdSchema,
        imageFile: z.string().nullish(),
      }),
    })
    .optional(),
});

/**
 * One parsed award, before TpAwardTeamLinkService names its team through
 * the inscriptions file: `inscriptionId` is present only in newer data,
 * whose `inscription.roster.id` is still the team's old numeric id.
 */
export type TpParsedAward = TpCompetitionAward & { inscriptionId?: number };

/** The file is an object keyed by TP's category id, each value an array. */
const TpAwardsFileSchema = z.record(z.string(), z.array(TpAwardEntrySchema));

@Injectable()
export class AwardsParserService {
  constructor(private readonly ids: TpIdShapeService) {}

  /**
   * Validate and flatten a parsed TP awards JSON body into one list of
   * awards, in category order then file order. Extra fields are allowed and
   * dropped. Throws an Error whose message names the failing field on any
   * shape mismatch. TP may list a competition's awards before anyone has won
   * them, without an `inscription`; those are validated but left out. A file
   * with no won awards, no categories, or only empty ones yields an empty
   * list rather than an error. Each award is one `TpCompetitionAward`
   * (packages/api-contract), which documents what `awardType` and `name` mean.
   */
  parse(content: unknown): TpParsedAward[] {
    const result = TpAwardsFileSchema.safeParse(content);
    if (!result.success) {
      throw new Error(
        `Invalid TP awards JSON: ${result.error.issues
          .map(
            (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
          )
          .join('; ')}`,
      );
    }
    return Object.values(result.data).flatMap((entries) =>
      entries.flatMap((entry): TpParsedAward[] => {
        const { inscription } = entry;
        if (inscription === undefined) {
          return [];
        }
        const rosterId = this.ids.normalize(inscription.roster.id);
        const fallback = this.ids.legacyIdFromImageFile(
          inscription.roster.imageFile,
        );
        return [
          {
            id: entry.id,
            awardType: entry.awardType,
            ...(entry.name === undefined ? {} : { name: entry.name }),
            rosterId,
            ...(fallback === undefined || fallback === rosterId
              ? {}
              : { fallbackRosterId: fallback }),
            ...(inscription.id === undefined
              ? {}
              : { inscriptionId: inscription.id }),
          },
        ];
      }),
    );
  }
}
