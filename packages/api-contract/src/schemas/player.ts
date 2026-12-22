import { PLAYER_STATUSES } from '@blood-bowl-tracker/domain-enums';
import { z } from 'zod';

import {
  CharacteristicLineSchema,
  PLAYER_CHARACTERISTIC_KEYS,
} from './characteristic-line';
import { ExternalIdSchema } from './external-id';

/**
 * The seven lasting-injury fields, in a fixed order. Exported so consumers
 * iterate the group rather than restating (and drifting from) the list —
 * which is also what makes the all-or-nothing check below a single loop.
 */
export const PLAYER_LASTING_INJURY_KEYS = [
  'missNextGame',
  'nigglingInjuryCount',
  'moveReductionCount',
  'strengthReductionCount',
  'agilityReductionCount',
  'passingReductionCount',
  'armourReductionCount',
] as const;

/**
 * A player's CURRENTLY OUTSTANDING lasting injuries, as their source reports
 * them right now. Not a career tally: under newer rules sets these heal
 * between competitions, so this is live state rather than history.
 *
 * The five reduction counts are each characteristic's outstanding reductions.
 * For a TP roster that states its modifiers, a count is the number of `-1`
 * entries. Otherwise it is the effective, capped magnitude: the real distance
 * between the stored characteristic and the player's baseline, where a
 * reduction the rules absorbed (the stat was already at its floor, or at the
 * rules' cap on reductions) moved nothing and so counts zero.
 */
export const PlayerLastingInjuriesSchema = z.object({
  missNextGame: z.boolean(),
  nigglingInjuryCount: z.number().int().nonnegative(),
  moveReductionCount: z.number().int().nonnegative(),
  strengthReductionCount: z.number().int().nonnegative(),
  agilityReductionCount: z.number().int().nonnegative(),
  passingReductionCount: z.number().int().nonnegative(),
  armourReductionCount: z.number().int().nonnegative(),
});

export const PlayerSchema = z.object({
  id: z.number(),
  name: z.string(),
  teamEraId: z.number().int(),
  positionId: z.number().int(),
  // The player's own current characteristics. Required, not optional: every
  // stored row has concrete values (a placeholder 0 for the four NOT NULL
  // columns until the BBL and TP imports populate real ones). `passing` is
  // nullable because null asserts that the player's rules set has no Passing
  // characteristic at all.
  ...CharacteristicLineSchema.shape,
  // Whether the player is a journeyman, who has a starting Loner while he
  // stays one. Decided by the importers through the shared journeyman rule.
  isJourneyman: z.boolean(),
  // The player's currently outstanding lasting injuries. Plain required
  // fields rather than the characteristics precedent's superRefine: there is
  // no NULL/absent ambiguity to model here (false and 0 are permanently
  // legitimate "no injury" values, not placeholders), and both importers ship
  // support for them together.
  ...PlayerLastingInjuriesSchema.shape,
  // The player's unspent SPP when it is known exactly; null means not known
  // exactly, never an estimate. Decided server-side by the SPP adjustment
  // syncs, so UpsertPlayerSchema does not carry it.
  unspentSpp: z.number().int().nullable(),
  createdAt: z.coerce.date(),
});

export const UpsertPlayerSchema = z
  .object({
    // Unlike other entities' upsert schemas, a player's name may be empty —
    // some BBL players legitimately have no name.
    name: z.string().optional(),
    teamEraId: z.number().int().optional(),
    positionId: z.number().int().optional(),
    // The source's own reported Star Player Points total, where the source
    // publishes a trustworthy one (TP does). The bulk TP import does not send
    // it: it defers the total to players.syncReportedSppAdjustments, so only
    // the live TP import writes it here. BBL's published figure is NOT
    // sent here: it was recalculated at BB2020 rates by the site's migration,
    // so BBL's spp_total is instead derived server-side as the era-correct
    // event sum plus the recovered spp_adjustment (see
    // players.syncScrapedSppAdjustments). Optional in the "no instruction
    // about that column" sense: an omitted value leaves any previously-stored
    // total untouched. Nullable like `passing`, since the column is nullable:
    // an explicit null clears the stored total.
    sppTotal: z.number().int().nullable().optional(),
    // The player's current status as their source reports it. Same contract
    // as `sppTotal`: an omitted value leaves any stored status untouched, and
    // an explicit null clears it back to unknown. See `PLAYER_STATUSES` in
    // `@blood-bowl-tracker/domain-enums` for what each value means.
    status: z.enum(PLAYER_STATUSES).nullable().optional(),
    // The five characteristics form one optional, all-or-nothing group: a
    // caller supplies all of them (with `passing` possibly null) or none.
    // A partial line cannot be meaningfully validated or stored, and an
    // omitted group leaves whatever is stored untouched.
    ...CharacteristicLineSchema.partial().shape,
    // Validation input only, never persisted: the server checks the supplied
    // characteristics against this rules set's declared formats. Nothing
    // stores a rules set on a player row — an era can list several rules sets
    // in sequence, so no single one can be derived from a player, and
    // whichever caller needs one says which it means.
    rulesSetId: z.number().int().optional(),
    // The seven lasting-injury fields form one optional, all-or-nothing
    // group, for the same reason the characteristics do: a partial group
    // cannot be meaningfully stored, and an omitted group leaves whatever is
    // stored untouched. Unlike characteristics they need no rulesSetId —
    // there are no per-rules-set display formats to validate them against.
    missNextGame: z.boolean().optional(),
    nigglingInjuryCount: z.number().int().nonnegative().optional(),
    moveReductionCount: z.number().int().nonnegative().optional(),
    strengthReductionCount: z.number().int().nonnegative().optional(),
    agilityReductionCount: z.number().int().nonnegative().optional(),
    passingReductionCount: z.number().int().nonnegative().optional(),
    armourReductionCount: z.number().int().nonnegative().optional(),
    // Same contract as `status`: an omitted value leaves the stored marker
    // alone. A line-up only ever sends true; a roster states it either way.
    // The server keeps the player's starting Loner in step with it.
    isJourneyman: z.boolean().optional(),
    externalIds: z.array(ExternalIdSchema).min(1),
  })
  .superRefine((data, ctx) => {
    const supplied = PLAYER_CHARACTERISTIC_KEYS.filter(
      (key) => data[key] !== undefined,
    );
    if (
      supplied.length > 0 &&
      supplied.length < PLAYER_CHARACTERISTIC_KEYS.length
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Characteristics are all-or-nothing: supply every one of ${PLAYER_CHARACTERISTIC_KEYS.join(', ')} or none`,
      });
    }
    const hasCharacteristics =
      supplied.length === PLAYER_CHARACTERISTIC_KEYS.length;
    if (hasCharacteristics && data.rulesSetId === undefined) {
      ctx.addIssue({
        code: 'custom',
        message:
          'rulesSetId is required when characteristics are supplied, so they can be validated against the rules set',
      });
    }
    if (!hasCharacteristics && data.rulesSetId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message:
          'rulesSetId is only accepted alongside a full set of characteristics',
      });
    }
    const suppliedInjuries = PLAYER_LASTING_INJURY_KEYS.filter(
      (key) => data[key] !== undefined,
    );
    if (
      suppliedInjuries.length > 0 &&
      suppliedInjuries.length < PLAYER_LASTING_INJURY_KEYS.length
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Lasting injuries are all-or-nothing: supply every one of ${PLAYER_LASTING_INJURY_KEYS.join(', ')} or none`,
      });
    }
  });

/**
 * The unspent SPP a source reports for a player, with the career total
 * reported beside it in the same snapshot (one roster file entry). The
 * server keeps the unspent figure only when that total is also the total it
 * stores, so a figure is never paired with a total it was not reported
 * against.
 */
export const UnspentSppSnapshotSchema = z.object({
  unspentSpp: z.number().int(),
  snapshotSppTotal: z.number().int(),
});

/**
 * Recompute `players.spp_adjustment` (and `players.spp_total`) for players
 * whose source publishes a career SPP total that this repo does not store
 * verbatim — BBL. `scrapedTotal` is that published figure, or `null` when
 * the source page had none: `null` is a real instruction ("no evidence"),
 * which is why it is required rather than optional. Not an upsert (same
 * rationale as `positions.syncRaceEras`): no external ids, no conflict to
 * detect, no entity+created shape to return. The same call writes
 * `players.unspent_spp`.
 */
export const SyncScrapedSppAdjustmentsSchema = z.object({
  players: z.array(
    z.object({
      playerId: z.number().int(),
      scrapedTotal: z.number().int().nullable(),
      /**
       * The middle cell of the same page's "Unspent SPP" row, signed.
       * Omitted when the page has none. Checked against `scrapedTotal`,
       * which comes from the same row.
       */
      reportedUnspentSpp: z.number().int().optional(),
    }),
  ),
});

/**
 * TP's career-wide action counts for one player, folded into the groups TP's
 * own counters use. Each key IS the `action_type` whose `spp_award_values` row
 * prices the whole group: `interception` stands in for deflections too (TP
 * reports one combined counter and its raw JSON has no deflection field), and
 * `casualty` stands in for every casualty severity (TP reports one combined
 * counter). Career-wide means inclusive of competitions that have not been
 * imported locally yet -- which is the entire point of sending them.
 */
export const SppCareerCountsSchema = z.object({
  touchdown: z.number().int().nonnegative(),
  completion: z.number().int().nonnegative(),
  interception: z.number().int().nonnegative(),
  mvp_award: z.number().int().nonnegative(),
  casualty: z.number().int().nonnegative(),
});

/**
 * Recompute `players.spp_adjustment` and `players.spp_total` from the career
 * total TP reports, sent per player as `reportedSppTotal`. This sync is the only
 * writer of `spp_total` for the bulk TP import: the total is the reported
 * figure with the estimated ongoing SPP removed, never below the confirmed
 * imported total. A player sent without a reported total is skipped.
 *
 * `careerCounts` is optional: when present, the server subtracts an estimate of
 * the SPP the player's not-yet-imported (ongoing competition) events would
 * contribute before measuring what is left unexplained. When absent — e.g. a
 * player only ever seen in a match-embedded roster snapshot, which carries no
 * counters — no estimate is made and the gap is measured against the imported
 * events alone. The same call writes `players.unspent_spp`.
 */
export const SyncReportedSppAdjustmentsSchema = z.object({
  players: z.array(
    z.object({
      playerId: z.number().int(),
      /**
       * The career SPP total TP reports for the player. Omitted when TP
       * reports none (an induced star player): that player is skipped and
       * keeps a NULL adjustment.
       */
      reportedSppTotal: z.number().int().optional(),
      careerCounts: SppCareerCountsSchema.optional(),
      /**
       * TP's `starPlayerPoints` with the `totalStarPlayerPoints` of the same
       * entry: the roster file's, or, for a player no roster file lists, the
       * freshest match-embedded one (a match-embedded entry shows the player
       * as of the download, not as of the match).
       */
      unspentSppSnapshot: UnspentSppSnapshotSchema.optional(),
    }),
  ),
});

/** One player left with a nonzero `spp_adjustment` after a sync. */
export const SppAdjustmentSummarySchema = z.object({
  playerId: z.number().int(),
  name: z.string(),
  adjustment: z.number().int(),
  /**
   * Whether the source supplied career action counts for this player. When
   * false, no ongoing-competition estimate was possible at all, so the whole
   * reported total counts as unexplained — a source-side data gap (the player
   * had already left the team's live roster before any roster snapshot was
   * captured), not an import discrepancy. Distinguishing the two is what
   * makes the review printout actionable.
   */
  hadCareerCounts: z.boolean(),
});

/**
 * A confirmed advancement order the reported SPP adjustments sync found
 * contradicting the SPP figures it just stored. The order itself is left as
 * stored.
 */
export const AdvancementOrderProblemSchema = z.object({
  playerId: z.number().int(),
  name: z.string(),
  /**
   * Why the order does not fit, phrased like the curated order check, e.g.
   * "this order cannot cost exactly the 14 SPP reported as spent under any
   * rules set of the player's era".
   */
  problem: z.string(),
});

export const SyncSppAdjustmentsResultSchema = z.object({
  updatedPlayerIds: z.array(z.number().int()),
  /**
   * Every player this call left with a nonzero adjustment, biggest first — a
   * developer review aid the TP importer prints at the end of its run, so a
   * remaining discrepancy can be eyeballed against the grouping approximations
   * the estimate makes. Optional: only the reported (TP) path populates it.
   */
  nonzeroAdjustments: z.array(SppAdjustmentSummarySchema).optional(),
  /**
   * After writing the figures, the reported (TP) path rechecks every
   * complete confirmed advancement order of the players it wrote against
   * their stored total and unspent SPP, as the curated order check does:
   * one entry per player whose order contradicts them, by player id.
   * Importers report each as an import error. Optional: only the reported
   * path populates it.
   */
  orderProblems: z.array(AdvancementOrderProblemSchema).optional(),
});

/**
 * Manufacture the `players_history` rows a freshly-inserted player needs for
 * an injury that was already healed before this import run.
 *
 * A plain current-state-only write records only what is outstanding *now*, so
 * an injury healed before the first import that captured real live state
 * leaves no trace anywhere — and `tools/review-player`'s "healed" stratum has
 * nothing to sample. For each named player the server sums the lasting
 * injuries their already-imported match events record (niggling injuries and
 * stat reductions only — deliberately NOT miss-next-game, which clears after
 * exactly one game and would otherwise flag nearly every player who has ever
 * been hurt). Where that accumulated state differs from the real current
 * state already on the row, it writes the accumulated values and then
 * immediately writes the real ones back, producing the two history versions
 * in the correct order.
 *
 * Callers must send only players INSERTED during the same import run: an
 * existing player already has whatever history their earlier runs built, and
 * re-manufacturing it would add a spurious version pair on every import.
 *
 * Not an upsert (same rationale as positions.syncRaceEras): no external ids,
 * no conflict to detect, no entity+created shape to return.
 */
export const SyncLastingInjuryHistorySchema = z.object({
  playerIds: z.array(z.number().int()),
});

export const SyncLastingInjuryHistoryResultSchema = z.object({
  /**
   * Only the players that actually needed a backfill — i.e. whose accumulated
   * state differed from their current state. A player whose events agree with
   * their current row is left completely untouched and is absent here.
   */
  backfilledPlayerIds: z.array(z.number().int()),
});

/**
 * Every career-count group key, in a fixed order. Exported so consumers can
 * iterate the groups without restating the list (and drifting from it).
 */
export const SPP_CAREER_COUNT_KEYS = [
  'touchdown',
  'completion',
  'interception',
  'mvp_award',
  'casualty',
] as const satisfies readonly (keyof SppCareerCounts)[];
export type UpsertPlayer = z.infer<typeof UpsertPlayerSchema>;

type UpsertPlayerCharacteristicFields = Required<
  Pick<UpsertPlayer, (typeof PLAYER_CHARACTERISTIC_KEYS)[number] | 'rulesSetId'>
>;

/**
 * The characteristics subset of an `UpsertPlayer` payload, as an importer
 * that has a full line builds it. All five values plus `rulesSetId` travel
 * together or not at all: `UpsertPlayerSchema` rejects a partial set,
 * characteristics without a `rulesSetId`, and a `rulesSetId` without
 * characteristics. `passing` is narrowed to `number` because a caller that
 * builds this group always has a concrete Passing value.
 */
export type UpsertPlayerCharacteristics = Omit<
  UpsertPlayerCharacteristicFields,
  'passing'
> & {
  passing: NonNullable<UpsertPlayerCharacteristicFields['passing']>;
};
export type PlayerLastingInjuries = z.infer<typeof PlayerLastingInjuriesSchema>;
export type SyncLastingInjuryHistory = z.infer<
  typeof SyncLastingInjuryHistorySchema
>;
export type SyncLastingInjuryHistoryResult = z.infer<
  typeof SyncLastingInjuryHistoryResultSchema
>;
export type SyncScrapedSppAdjustments = z.infer<
  typeof SyncScrapedSppAdjustmentsSchema
>;
export type UnspentSppSnapshot = z.infer<typeof UnspentSppSnapshotSchema>;
export type SppCareerCounts = z.infer<typeof SppCareerCountsSchema>;
export type SyncReportedSppAdjustments = z.infer<
  typeof SyncReportedSppAdjustmentsSchema
>;
export type SppAdjustmentSummary = z.infer<typeof SppAdjustmentSummarySchema>;
export type AdvancementOrderProblem = z.infer<
  typeof AdvancementOrderProblemSchema
>;
export type SyncSppAdjustmentsResult = z.infer<
  typeof SyncSppAdjustmentsResultSchema
>;
