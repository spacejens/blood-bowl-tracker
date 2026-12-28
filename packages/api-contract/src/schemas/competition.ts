import { COMPETITION_TYPES } from '@blood-bowl-tracker/domain-enums';
import { z } from 'zod';

import { ExternalIdSchema } from './external-id';
import { isoDateSchema } from './shared/iso-date';
import { RenameExistingSchema } from './shared/rename-existing';

const IsoDate = isoDateSchema('must be an ISO date (YYYY-MM-DD)');

export const CompetitionSchema = z.object({
  id: z.number(),
  name: z.string(),
  type: z.enum(COMPETITION_TYPES),
  eraId: z.number(),
  teamEraIds: z.array(z.number()),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  competitionGroupId: z.number(),
  createdAt: z.coerce.date(),
});

export const UpsertCompetitionSchema = z.object({
  name: z.string().min(1).optional(),
  renameExisting: RenameExistingSchema,
  type: z.enum(COMPETITION_TYPES).optional(),
  eraId: z.number().int().optional(),
  teamEraIds: z.array(z.number().int()).default([]),
  // startDate is optional but not nullable: a competition may be created
  // without one (announced before its first match; the column is then null),
  // and omitting it on an update leaves the stored value alone, but a start
  // date once set is never cleared. endDate stays nullable AND optional —
  // omitting it leaves the stored value alone, an explicit null clears it —
  // because a competition's end date is not always derivable.
  startDate: IsoDate.optional(),
  endDate: IsoDate.nullable().optional(),
  // Optional in this Zod schema for update's overlay semantics: an omitted
  // value on update leaves the stored group alone. On create it is
  // effectively required — the column is NOT NULL with no database default,
  // so an omitted value on create throws MissingRequiredFieldError. Real
  // classification is curated in tools/import-manual.
  competitionGroupId: z.number().int().optional(),
  // Optional but not nullable: an importer that does not know the number
  // omits it, which leaves the stored one alone. It is never cleared.
  playoffPlaces: z.number().int().optional(),
  externalIds: z.array(ExternalIdSchema).min(1),
});

export type Competition = z.infer<typeof CompetitionSchema>;
export type UpsertCompetition = z.infer<typeof UpsertCompetitionSchema>;
