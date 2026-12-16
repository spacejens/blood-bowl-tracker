import { z } from 'zod';

/**
 * How one import problem bears on a run's outcome. `data`: something is wrong
 * or missing and needs a person. `transport`: a call never completed because
 * of a network- or socket-level failure (client to server, or server to
 * database); re-running the import is expected to fix it. `warning`: a notice
 * the run's data is complete without.
 */
const ImportErrorKindSchema = z.enum(['data', 'transport', 'warning']);

/**
 * One import problem: what it concerns (`item`, free-form), a readable
 * message and its kind, `data` when absent. The same shape every import tool
 * reports in, so a result an importer receives over RPC merges straight into
 * its own run's results.
 */
export const ImportErrorSchema = z.object({
  item: z.unknown(),
  message: z.string(),
  kind: ImportErrorKindSchema.optional(),
});

/**
 * One import step's outcome; `success` is true exactly when `errors` is
 * empty, whatever their kinds. Only an import CLI's run summary reads kinds.
 */
export const ImportResultSchema = z.object({
  success: z.boolean(),
  imported: z.number().int(),
  errors: z.array(ImportErrorSchema),
});

export type ImportErrorKind = z.infer<typeof ImportErrorKindSchema>;
export type ImportError = z.infer<typeof ImportErrorSchema>;
export type ImportResult = z.infer<typeof ImportResultSchema>;
