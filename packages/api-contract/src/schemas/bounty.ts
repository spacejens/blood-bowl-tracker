import { BOUNTY_OUTCOMES } from '@blood-bowl-tracker/domain-enums';
import { z } from 'zod';

import { ExternalIdSchema } from './external-id';

/**
 * See `BOUNTY_OUTCOMES` in `@blood-bowl-tracker/domain-enums` for what each
 * value means.
 */
export const BountyOutcomeSchema = z.enum(BOUNTY_OUTCOMES);

export const BountySchema = z.object({
  id: z.number(),
  playerId: z.number(),
  payingTeamEraId: z.number().nullable(),
  amount: z.number(),
  reason: z.string(),
  outcome: BountyOutcomeSchema,
  settledAt: z.coerce.date().nullable(),
  claimingTeamEraId: z.number().nullable(),
  claimingPlayerId: z.number().nullable(),
  claimingMatchId: z.number().nullable(),
  announcementMessageId: z.string().nullable(),
  createdAt: z.coerce.date(),
});

/**
 * `playerId`, `amount` and `reason` are required to create a bounty but
 * optional here, so an update can overlay only what changed; creating one
 * without them is rejected as a missing required field. `payingTeamEraId` is
 * `null` (or omitted on create) when it is not known who put the bounty up.
 * `announcementMessageId` follows the usual overlay convention: omitted leaves
 * it alone, `null` clears it.
 *
 * The settlement fields (`outcome`, `settledAt` and the three `claiming*`
 * ids) are written as one group: they may only be supplied together with
 * `outcome`, and when `outcome` is supplied an omitted settlement field is
 * written as `null`. The exception is `claimingPlayerId` on a `claimed`
 * outcome: omitted, it leaves the stored killer alone, so a caller that
 * cannot name a known killer does not erase one stored earlier; `null`
 * clears it. `BountiesService` in packages/game-data enforces that and the
 * outcome rules (settled exactly when not active; claiming ids only on a
 * claimed bounty, which needs `claimingTeamEraId`), because they relate
 * several fields and are easiest to report in one place.
 */
export const UpsertBountySchema = z.object({
  playerId: z.number().int().optional(),
  payingTeamEraId: z.number().int().nullable().optional(),
  amount: z.number().int().positive().optional(),
  reason: z.string().min(1).optional(),
  outcome: BountyOutcomeSchema.optional(),
  settledAt: z.coerce.date().nullable().optional(),
  claimingTeamEraId: z.number().int().nullable().optional(),
  claimingPlayerId: z.number().int().nullable().optional(),
  claimingMatchId: z.number().int().nullable().optional(),
  announcementMessageId: z.string().min(1).nullable().optional(),
  externalIds: z.array(ExternalIdSchema).min(1),
});

export type Bounty = z.infer<typeof BountySchema>;
export type UpsertBounty = z.infer<typeof UpsertBountySchema>;
