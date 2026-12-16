import { z } from 'zod';

import { ExternalIdSchema } from './external-id';
import { RenameExistingSchema } from './shared/rename-existing';

export const TeamEraSchema = z.object({
  id: z.number(),
  eraId: z.number(),
});

export const TeamSchema = z.object({
  id: z.number(),
  name: z.string(),
  raceId: z.number(),
  coachId: z.number(),
  eras: z.array(TeamEraSchema),
  createdAt: z.coerce.date(),
});

export const UpsertTeamSchema = z
  .object({
    name: z.string().min(1).optional(),
    renameExisting: RenameExistingSchema,
    raceId: z.number().int().optional(),
    coachId: z.number().int().optional(),
    eras: z.array(z.number().int()).default([]),
    // External ids of the team era this call's one era resolves to, e.g. a
    // TP roster id, which names a team era rather than the team.
    eraExternalIds: z.array(ExternalIdSchema).optional(),
    externalIds: z.array(ExternalIdSchema).min(1),
  })
  .refine(
    (data) =>
      (data.eraExternalIds ?? []).length === 0 || data.eras.length === 1,
    {
      message: 'eraExternalIds needs exactly one era',
      path: ['eraExternalIds'],
    },
  );

export type TeamEra = z.infer<typeof TeamEraSchema>;
export type Team = z.infer<typeof TeamSchema>;
export type UpsertTeam = z.infer<typeof UpsertTeamSchema>;
