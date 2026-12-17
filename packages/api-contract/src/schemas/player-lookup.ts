import { z } from 'zod';

/**
 * The answer `players.lookupBatch` gives for one external-id pair: the
 * `resolveBatch` answer plus the player's current team era and that team
 * era's era. An importer needs those two to link a bounty (paid in the
 * player's era) or a trophy award (recorded under the player's team era) to
 * a player it did not upsert itself in the same run. A miss is an ordinary
 * answer, not an error, exactly as for `ResolveResultSchema`.
 */
export const PlayerLookupResultSchema = z.discriminatedUnion('found', [
  z.object({
    found: z.literal(true),
    id: z.number().int(),
    teamEraId: z.number().int(),
    eraId: z.number().int(),
  }),
  z.object({ found: z.literal(false) }),
]);

export type PlayerLookupResult = z.infer<typeof PlayerLookupResultSchema>;
