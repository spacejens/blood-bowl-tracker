import { COMPETITION_TYPES } from '@blood-bowl-tracker/domain-enums';
import {
  nonBlankStringSchema,
  optionalIsoDateSchema,
} from '@blood-bowl-tracker/import';
import { z } from 'zod';

const NOT_AN_OBJECT = 'must be an object.';
const NOT_A_BOOLEAN = 'must be a boolean.';
const NOT_A_POSITIVE_INTEGER = 'must be a positive integer.';
const NOT_A_POSITIVE_INTEGER_WHEN_PRESENT =
  'must be a positive integer when present.';
const NOT_A_POSITIVE_INTEGER_ARRAY =
  'must be an array of positive integers when present.';
const NOT_A_NON_EMPTY_STRING_ARRAY =
  'must be an array of non-empty strings when present.';

/**
 * The era's name is also how the eras step finds the curated era (by its Name
 * external id). The era's league, dates and rules sets are the curated
 * catalog's (batch 001), not this config's, and are read back from the era
 * upsert.
 */
const identitySchema = z.object(
  { name: nonBlankStringSchema },
  { error: NOT_AN_OBJECT },
);

const datesSchema = z.object(
  {
    /**
     * When false, this era is excluded from the match-date -> era resolution
     * scan (bbl-competitions-import), which reads the curated era's dates.
     * Override lists resolve competitions regardless.
     */
    autoAssignByDate: z.boolean({ error: NOT_A_BOOLEAN }),
  },
  { error: NOT_AN_OBJECT },
);

/**
 * `autoAssignByPlayerId` is declared first so a bad flag is the issue
 * reported when several player fields are wrong at once — zod reports object
 * issues in key-declaration order.
 */
const playersSchema = z
  .object(
    {
      /**
       * When false, this era is excluded from the pid-range fallback scan
       * (bbl-players-import). Override lists still pin players to the era.
       */
      autoAssignByPlayerId: z.boolean({ error: NOT_A_BOOLEAN }),
      /** Required when autoAssignByPlayerId is true; optional otherwise. */
      firstPlayerId: z
        .number({ error: NOT_A_POSITIVE_INTEGER_WHEN_PRESENT })
        .int(NOT_A_POSITIVE_INTEGER_WHEN_PRESENT)
        .positive(NOT_A_POSITIVE_INTEGER_WHEN_PRESENT)
        .optional(),
      lastPlayerId: z
        .number({ error: NOT_A_POSITIVE_INTEGER_WHEN_PRESENT })
        .int(NOT_A_POSITIVE_INTEGER_WHEN_PRESENT)
        .positive(NOT_A_POSITIVE_INTEGER_WHEN_PRESENT)
        .optional(),
      /**
       * Explicit pids assigned to this era regardless of firstPlayerId/
       * lastPlayerId, for players drafted right at an era boundary whose pid
       * lands on the "wrong" side of the range split. Checked before the
       * range.
       */
      playerIdOverrides: z
        .array(
          z
            .number({ error: NOT_A_POSITIVE_INTEGER_ARRAY })
            .int(NOT_A_POSITIVE_INTEGER_ARRAY)
            .positive(NOT_A_POSITIVE_INTEGER_ARRAY),
          { error: NOT_A_POSITIVE_INTEGER_ARRAY },
        )
        .optional(),
    },
    { error: NOT_AN_OBJECT },
  )
  .superRefine((value, ctx) => {
    if (value.autoAssignByPlayerId && value.firstPlayerId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['firstPlayerId'],
        message: NOT_A_POSITIVE_INTEGER,
      });
    }
    if (value.lastPlayerId !== undefined && value.firstPlayerId === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['lastPlayerId'],
        message: 'requires firstPlayerId to be set.',
      });
    }
    if (
      value.firstPlayerId !== undefined &&
      value.lastPlayerId !== undefined &&
      value.firstPlayerId > value.lastPlayerId
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['firstPlayerId'],
        message: 'must be less than or equal to lastPlayerId.',
      });
    }
  });

/**
 * One competition hard-assigned to an era and forced to a type, regardless
 * of match dates. startDate/endDate are only consulted by the competitions
 * import's override path when it finds no match dates to derive a range
 * from; ignored otherwise (an overridden competition that has matches always
 * derives its dates from those instead). endDate is optional; startDate is
 * required only in that no-matches case, so the schema leaves it optional --
 * an override for a competition that does have matches never needs one --
 * but a match-less override with no startDate is skipped at import time with
 * a recorded error.
 */
export const competitionOverrideSchema = z
  .object(
    {
      bblId: nonBlankStringSchema,
      type: z.enum(COMPETITION_TYPES, { error: 'must be "season" or "cup".' }),
      startDate: optionalIsoDateSchema,
      endDate: optionalIsoDateSchema,
    },
    {
      error:
        'must be an object with bblId, type, and optional startDate/endDate.',
    },
  )
  .superRefine((value, ctx) => {
    if (value.endDate !== undefined && value.startDate === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'requires startDate to also be set.',
      });
    }
    if (
      value.startDate !== undefined &&
      value.endDate !== undefined &&
      value.endDate < value.startDate
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'must not be before startDate.',
      });
    }
  });

const competitionsSchema = z
  .object(
    {
      /**
       * Competitions hard-assigned to this era and forced to a type,
       * regardless of match dates -- for a competition with a genuinely empty
       * match list, or whose date span would otherwise misclassify its type.
       * Checked before the match-date scan, so unaffected by
       * autoAssignByDate. A competition bblId may appear in only one
       * override, in only one era, across all eras.
       */
      overrides: z
        .array(competitionOverrideSchema, {
          error: 'must be an array of override objects.',
        })
        .optional(),
    },
    { error: NOT_AN_OBJECT },
  )
  .optional();

const teamsSchema = z
  .object(
    {
      /** Team codes whose players are pinned to this era regardless of pid. */
      teamCodeOverrides: z
        .array(
          z
            .string({ error: NOT_A_NON_EMPTY_STRING_ARRAY })
            .refine(
              (value) => value.trim() !== '',
              NOT_A_NON_EMPTY_STRING_ARRAY,
            ),
          { error: NOT_A_NON_EMPTY_STRING_ARRAY },
        )
        .optional(),
    },
    { error: NOT_AN_OBJECT },
  )
  .optional();

/**
 * The three matches lists are carried through unvalidated: their per-entry
 * shape and cross-era uniqueness belong to MatchMergeConfigService,
 * MatchCategoryConfigService and MatchResultConfigService, which flatten
 * them across every era.
 */
const matchesSchema = z
  .object(
    {
      /**
       * BBL match-id pairs to merge into one match. Per-pair and cross-era
       * uniqueness validation lives in MatchMergeConfigService. An era may
       * carry only categoryOverrides.
       */
      merges: z
        .array(z.unknown(), { error: 'must be an array of [id, id] pairs.' })
        .optional(),
      /**
       * Explicit match-category assignments for matches the keyword
       * classifier cannot recognize (thematic cup finals such as
       * "Bierhallentodball", or stage-like names it deliberately refuses to
       * guess at).
       */
      categoryOverrides: z
        .array(z.unknown(), {
          error: 'must be an array of { matchId, category } entries.',
        })
        .optional(),
      /**
       * Explicit match outcomes for matches whose winner cannot be determined
       * from scores plus the source's own placement data (or that the source
       * gets wrong).
       */
      resultOverrides: z
        .array(z.unknown(), {
          error: 'must be an array of { matchId, winnerTeamCode } entries.',
        })
        .optional(),
    },
    { error: NOT_AN_OBJECT },
  )
  .optional();

/**
 * Position availability overrides for an era, for cases where the
 * zero-players heuristic mis-decides a position's availability. The era is
 * implied by the containing era block (no eraId field).
 */
const positionsSchema = z
  .array(
    z.object(
      {
        /** BBL position typId. */
        positionId: nonBlankStringSchema,
        /** BBL race bblId. */
        raceId: nonBlankStringSchema,
        available: z.boolean({ error: NOT_A_BOOLEAN }),
      },
      { error: NOT_AN_OBJECT },
    ),
    { error: 'must be an array.' },
  )
  .optional();

/** One era, as it appears inside a `leagues[].eras` array. */
export const eraConfigSchema = z.object(
  {
    identity: identitySchema,
    dates: datesSchema,
    players: playersSchema,
    competitions: competitionsSchema,
    teams: teamsSchema,
    matches: matchesSchema,
    positions: positionsSchema,
  },
  { error: NOT_AN_OBJECT },
);

/**
 * The `leagues[]` array as EraConfigService reads it: each entry's `eras`
 * must be a non-empty array, but its elements are parsed one at a time by
 * `eraConfigSchema` so EraConfigService can prefix each error with the era's
 * `leagues[i].eras[j]` location.
 */
export const leaguesShellSchema = z
  .array(
    z.object(
      {
        name: nonBlankStringSchema,
        eras: z
          .array(z.unknown(), { error: 'must be a non-empty array of eras.' })
          .min(1, 'must be a non-empty array of eras.'),
      },
      { error: NOT_AN_OBJECT },
    ),
    { error: 'must be a non-empty array of leagues.' },
  )
  .min(1, 'must be a non-empty array of leagues.');
