import { PLAYER_STATUSES } from '@blood-bowl-tracker/domain-enums';
import { z } from 'zod';

import {
  PlayerCharacteristicSchema,
  PlayerSkillSourceSchema,
} from './player-skill';

/**
 * The player's complete current characteristic line. MA, ST, AG and AV are
 * positive: a zero is the placeholder that marks the player incomplete.
 * `passing` is null for a rules set without Passing and may be 0 (TP's "-")
 * otherwise; the server checks which against the player's era rules sets.
 */
export const FillCharacteristicsSchema = z.object({
  move: z.number().int().positive(),
  strength: z.number().int().positive(),
  agility: z.number().int().positive(),
  passing: z.number().int().nonnegative().nullable(),
  armour: z.number().int().positive(),
});

/** One starting skill, with the variant its row carries (null for none). */
const FillStartingSkillSchema = z.object({
  skillId: z.number().int(),
  attributeValue: z.string().min(1).nullable(),
});

/**
 * One advancement, in the order taken: a gained skill (`advancement` when
 * the source does not say whether it was chosen or rolled) or a
 * characteristic increase.
 */
export const FillAdvancementSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('skill'),
    skillId: z.number().int(),
    attributeValue: z.string().min(1).nullable(),
    source: PlayerSkillSourceSchema.extract([
      'advancement',
      'chosen',
      'random',
    ]),
    isFreeExtra: z.boolean(),
  }),
  z.object({
    kind: z.literal('characteristic'),
    characteristic: PlayerCharacteristicSchema,
  }),
]);

/**
 * The missing data of one existing TP player, supplied in full by a manual
 * import batch. All fields but `journeyman` are required, so a fill is never
 * partial. The server writes it only to a non-star TP player still missing
 * data, and only when nothing stored contradicts it; see
 * `players.fillIncomplete`. `/debugincompleteimport` can still count a filled
 * player for an unexplained SPP adjustment.
 */
export const FillIncompletePlayerSchema = z.object({
  playerId: z.number().int(),
  status: z.enum(PLAYER_STATUSES),
  characteristics: FillCharacteristicsSchema,
  sppTotal: z.number().int().nonnegative(),
  unspentSpp: z.number().int().nonnegative(),
  startingSkills: z.array(FillStartingSkillSchema),
  advancements: z.array(FillAdvancementSchema),
  /**
   * True for a player whose stored journeyman marker is set: the server
   * then keeps his starting Loner, which the entry must not list. Absent,
   * the marker and any Loner are not touched.
   */
  journeyman: z.boolean().optional(),
});

/**
 * `filled` when this call wrote the player; `unchanged` when he was already
 * complete with exactly this data (a batch re-run), so nothing was written.
 */
export const FillIncompletePlayerResultSchema = z.object({
  playerId: z.number().int(),
  outcome: z.enum(['filled', 'unchanged']),
});

/**
 * One complete TP player whose lasting stat reductions the server derives
 * from his stored data and records; see `players.recordLastingReductions`.
 */
export const RecordLastingReductionsSchema = z.object({
  playerId: z.number().int(),
});

/**
 * `recorded` when this call wrote his reductions; `unchanged` when he
 * already had one stored or his stored data shows none, so nothing was
 * written.
 */
export const RecordLastingReductionsResultSchema = z.object({
  playerId: z.number().int(),
  outcome: z.enum(['recorded', 'unchanged']),
});

export type FillAdvancement = z.infer<typeof FillAdvancementSchema>;
export type FillIncompletePlayer = z.infer<typeof FillIncompletePlayerSchema>;
export type FillIncompletePlayerResult = z.infer<
  typeof FillIncompletePlayerResultSchema
>;
export type RecordLastingReductions = z.infer<
  typeof RecordLastingReductionsSchema
>;
export type RecordLastingReductionsResult = z.infer<
  typeof RecordLastingReductionsResultSchema
>;
