import {
  AdvancementKindSchema,
  CharacteristicLineSchema,
  ExternalSystemCategorySchema,
  isoDateSchema,
  KeywordKindSchema,
  PlayerCharacteristicSchema,
  RulesSetFormatsSchema,
  SkillCategorySchema,
  SppEarningActionTypeSchema,
  TrophyAwardRuleEventTypeSchema,
  TrophyAwardRuleKindSchema,
  TrophyAwardRuleMeasureSchema,
  TrophyAwardRuleRoleSchema,
  TrophyRecipientKindSchema,
} from '@blood-bowl-tracker/api-contract';
import {
  COMPETITION_TYPES,
  LEARNABLE_SKILL_CATEGORIES,
} from '@blood-bowl-tracker/domain-enums';
import {
  ExternalRefSchema,
  IncompletePlayerFillEntrySchema,
  LastingInjuryRepairEntrySchema,
  PositionRulesSetSkillRefSchema,
} from '@blood-bowl-tracker/manual-batch';
import { z } from 'zod';

const IsoDate = isoDateSchema('must be an ISO date (YYYY-MM-DD)');

const externalIds = z.array(ExternalRefSchema).min(1);

const ExternalSystemEntrySchema = z.object({
  name: z.string().min(1),
  category: ExternalSystemCategorySchema,
});

/**
 * A rules set, plus the configuration saying which position characteristics
 * it has and how each is displayed. Each format is optional for the same
 * overlay reason every other entry field is: an entry that says nothing about
 * characteristics leaves the stored configuration alone. The database
 * defaults describe the older rules sets, so a rules set an importer creates
 * without curated formats is still valid — just not necessarily right, which
 * is why every rules set declared here states all five.
 */
const RulesSetEntrySchema = z.object({
  name: z.string().min(1),
  ...RulesSetFormatsSchema.partial().shape,
  // Whether niggling injuries and characteristic reductions never heal under
  // this rules set. Optional with no default: an entry that says nothing
  // leaves the stored flag alone, and a new rules set gets the database's
  // default of false ("may heal").
  lastingInjuriesNeverHeal: z.boolean().optional(),
  externalIds,
});

const LeagueEntrySchema = z.object({
  name: z.string().min(1),
  externalIds,
});

const EraEntrySchema = z.object({
  name: z.string().min(1),
  league: ExternalRefSchema.optional(),
  rulesSets: z.array(ExternalRefSchema).default([]),
  startDate: IsoDate.optional(),
  endDate: IsoDate.nullable().optional(),
  externalIds,
});

const RaceEntrySchema = z.object({
  name: z.string().min(1),
  eras: z.array(ExternalRefSchema).default([]),
  externalIds,
});

const RaceEraRefSchema = z.object({
  race: ExternalRefSchema,
  era: ExternalRefSchema,
});

const PositionEntrySchema = z.object({
  name: z.string().min(1),
  isStarPlayer: z.boolean().optional(),
  raceEras: z.array(RaceEraRefSchema).default([]),
  externalIds,
});

/**
 * One position's characteristics under one rules set. `passing` is optional
 * because the three older rules sets have no Passing characteristic at all;
 * the processor sends an omitted value as an explicit null, which the API
 * validates against the rules set's declared passingFormat — supplying a
 * value a rules set does not have, or omitting one it requires, is rejected
 * there rather than silently stored.
 */
const PositionRulesSetEntrySchema = z.object({
  position: ExternalRefSchema,
  rulesSet: ExternalRefSchema,
  ...CharacteristicLineSchema.shape,
  passing: CharacteristicLineSchema.shape.passing.unwrap().optional(),
});

/**
 * A curated skill. Besides a skill no source importer creates, every skill a
 * curated category row references needs an entry: batch 001 runs before the
 * source importers, and the row's skill reference has to resolve. BBL's and
 * TP's own upserts land on the same row under the same "Name" external id.
 */
const SkillEntrySchema = z.object({
  name: z.string().min(1),
  externalIds,
});

/**
 * One skill's category under one rules set. The row's existence is itself the
 * assertion that the rules set has the skill at all, which is what the source
 * importers read back before recording a starting skill -- so every skill any
 * importer can produce needs a row here for each rules set it exists under.
 * `unique` is a category like any other: it is how a star player's exclusive
 * skill is marked (there is no per-association flag).
 */
const SkillRulesSetEntrySchema = z.object({
  skill: ExternalRefSchema,
  rulesSet: ExternalRefSchema,
  category: SkillCategorySchema,
  /**
   * BB2025's orthogonal "elite" marker, optional here and defaulted to false:
   * only the handful of genuinely elite BB2025 rows spell it out, and every
   * other row -- every pre-BB2025 rules set, plus every non-elite BB2025
   * skill -- needs no change. The stored column is NOT NULL, so the default
   * is applied here rather than left undefined.
   */
  isElite: z.boolean().default(false),
});

/**
 * One position's full starting-skill list under one rules set. Grouped per
 * (position, rules set) rather than one entry per skill because that is
 * exactly the batch `positionRulesSetSkills.sync` takes, and because the
 * curated source material (a roster table row) is grouped the same way.
 */
const PositionRulesSetSkillsEntrySchema = z.object({
  position: ExternalRefSchema,
  rulesSet: ExternalRefSchema,
  skills: z.array(PositionRulesSetSkillRefSchema).min(1),
});

/**
 * One position's complete primary and secondary skill categories under one
 * rules set: what an advancing player of that position may take skills from.
 *
 * - Only learnable categories are allowed (no trait or unique).
 * - A category may appear only once across both lists.
 * - An empty list is allowed. Every curated CRP, CRP+ and BB2016 entry has a
 *   primary category, but a gap-fill pair may have none: DB2021's Beer Boar,
 *   for example, has no skill categories at all in TP's list.
 *
 * The sync replaces the pair's whole set, so an entry is always the complete
 * set, never a delta.
 */
const PositionRulesSetSkillCategoriesEntrySchema = z
  .object({
    position: ExternalRefSchema,
    rulesSet: ExternalRefSchema,
    primary: z.array(z.enum(LEARNABLE_SKILL_CATEGORIES)),
    secondary: z.array(z.enum(LEARNABLE_SKILL_CATEGORIES)),
  })
  .refine(
    (entry) =>
      new Set([...entry.primary, ...entry.secondary]).size ===
      entry.primary.length + entry.secondary.length,
    { error: 'lists a skill category more than once' },
  );

/**
 * One curated BB2025 keyword. Hand-authored because no imported source
 * publishes keyword names at all -- tourplay.net exposes only numeric codes,
 * which is why every entry carries that code as a `tourplay.net` external id
 * beside its `Name` one.
 */
const KeywordEntrySchema = z.object({
  name: z.string().min(1),
  kind: KeywordKindSchema,
  externalIds,
});

const CoachEntrySchema = z.object({
  name: z.string().min(1),
  externalIds,
});

/**
 * An era of a team. Its `externalIds` are ids of the team era it resolves to
 * (a TP roster id names a team era, not the team).
 */
const TeamEraSchema = ExternalRefSchema.extend({
  externalIds: z.array(ExternalRefSchema).min(1).optional(),
});

/**
 * A team. As in the team upsert, an era's `externalIds` are only allowed when
 * the entry names exactly one era, so they always belong to that era.
 */
const TeamEntrySchema = z
  .object({
    name: z.string().min(1),
    race: ExternalRefSchema.optional(),
    coach: ExternalRefSchema.optional(),
    eras: z.array(TeamEraSchema).default([]),
    externalIds,
  })
  .refine(
    (entry) =>
      entry.eras.length === 1 ||
      entry.eras.every((era) => era.externalIds === undefined),
    {
      error: 'an era with externalIds needs to be the only era',
      path: ['eras'],
    },
  );

/**
 * A competition belonging to at most one era. Every field except
 * `externalIds` is optional: the upsert overlays only what an entry
 * supplies, so a rename-only entry carries just the new name and the
 * external ids that match the existing row.
 */
const CompetitionEntrySchema = z.object({
  // Optional: most entries exist only to classify an already-imported
  // competition into its group, and restating a scraped name they do not
  // intend to change would risk renaming it by accident.
  name: z.string().min(1).optional(),
  type: z.enum(COMPETITION_TYPES).optional(),
  era: ExternalRefSchema.optional(),
  // Both dates stay optional, and endDate nullable, for the same overlay
  // reason every other field here is: a rename-only entry says nothing about
  // dates and leaves the stored ones alone. An entry that creates a
  // competition row (as data/batches/001-initial-seed/competitions.json5
  // does, ahead of the BBL and TP importers) normally supplies a startDate;
  // the column is nullable only for a competition announced before its first
  // match.
  startDate: IsoDate.optional(),
  endDate: IsoDate.nullable().optional(),
  // An explicit external-id pair naming the competition group, in the same
  // synthetic "Name" system a group's own upsert registers itself under (e.g.
  // { system: 'Name', id: 'Major Season' }) -- resolved against the database
  // like any other cross-reference. Optional, so an entry that says nothing
  // about a group leaves the stored classification alone.
  competitionGroup: ExternalRefSchema.optional(),
  externalIds,
});

/**
 * One standardised SPP award. `race` is optional and its absence is
 * meaningful: an entry with no `race` is the rules set's baseline for that
 * action type, applying to every race with no more specific entry, while an
 * entry naming a race overrides that baseline for it.
 */
const SppAwardValueEntrySchema = z.object({
  rulesSet: ExternalRefSchema,
  race: ExternalRefSchema.optional(),
  actionType: SppEarningActionTypeSchema,
  sppValue: z.number().int(),
});

/**
 * The SPP cost of one advancement under a rules set: `advancementNumber` is
 * 1-based (skills and characteristic increases counted alike) and `sppCost`
 * is that advancement's own cost -- the gap to the previous threshold, not a
 * cumulative threshold.
 *
 * `league` is optional. An entry without one is the rules set's own cost and
 * applies to every player under it; an entry naming a league, in the source
 * system's own namespace (e.g. { system: 'tloeg.bbleague.se', id: 'tLoEG' }),
 * is a house rule that applies only to that league's players, on top of the
 * rules set's entries. `skill` names the fixed skill a `granted_skill`
 * advancement grants (e.g. { system: 'Name', id: 'Fan Favourite' }); the API
 * rejects a `granted_skill` entry without one and a skill on any other kind.
 */
const AdvancementCostEntrySchema = z.object({
  rulesSet: ExternalRefSchema,
  league: ExternalRefSchema.optional(),
  advancementNumber: z.number().int().positive(),
  advancementKind: AdvancementKindSchema,
  skill: ExternalRefSchema.optional(),
  sppCost: z.number().int().positive(),
});

const TrophyEntrySchema = z.object({
  name: z.string().min(1),
  recipientKind: TrophyRecipientKindSchema,
  description: z.string().min(1).optional(),
  // An explicit external-id pair naming the competition group, in the same
  // synthetic "Name" system a group's own upsert registers itself under (e.g.
  // { system: 'Name', id: 'Major Season' }) -- resolved against the database
  // like any other cross-reference. Optional, so an entry that says nothing
  // about a group leaves the stored classification alone.
  competitionGroup: ExternalRefSchema.optional(),
  // The league this trophy is awarded across, when it is not tied to one
  // competition group -- a normal external-id cross-reference in the source
  // system's own namespace (e.g. { system: 'tloeg.bbleague.se', id: 'tLoEG' }),
  // the same convention competition-groups.json5 and eras.json5 use for a
  // league. Optional and mutually exclusive with `competitionGroup`; the
  // database's own check constraint is what enforces that exactly one is set.
  league: ExternalRefSchema.optional(),
  externalIds,
  // How this trophy's winner is determined. Required for every entry: a
  // trophy with no stated rule is an authoring gap, and the database's own
  // NOT NULL would reject it anyway.
  awardRuleKind: TrophyAwardRuleKindSchema,
  // Required for `direct_source`/`manual`, forbidden for the computed kinds.
  // Which combination is legal is enforced by the database's
  // `trophies_award_rule` check, not restated here.
  awardProcedure: z.string().min(1).optional(),
  awardRuleRole: TrophyAwardRuleRoleSchema.optional(),
  awardRuleTieCutoff: z.number().int().positive().optional(),
  awardRuleThreshold: z.number().int().positive().optional(),
  awardRuleMeasure: TrophyAwardRuleMeasureSchema.optional(),
  // Whether an award of this trophy gives its player a skill outside his
  // advancements (Gudarnas Förkämpe's free mutation). Optional with no
  // default: an entry that says nothing leaves the stored flag alone, and a
  // new trophy gets the database's default of false.
  grantsSkill: z.boolean().optional(),
  // Whether coaches nominate players for this trophy. Optional with no
  // default: an entry that says nothing leaves the stored flag alone, and a
  // new trophy gets the database's default of false.
  acceptsNominations: z.boolean().optional(),
  // Whether the bot nominates this trophy's leaders when a competition's grace
  // period starts. Optional with no default, like acceptsNominations. The
  // database allows it only for `max_count` and `max_spp_sum`.
  nominatesSeasonLeaders: z.boolean().optional(),
  // Where the trophy sits in trophy lists, ascending (name breaks ties).
  // Optional with no default: an entry that says nothing leaves the stored
  // value alone, and a new trophy starts at its recipient kind's value.
  sortOrder: z.number().int().optional(),
  // Default `[]` rather than optional: an entry that says nothing about its
  // rule types really does have none, and letting the processor send `[]`
  // clears any stale rows from a previous classification.
  awardRuleMatchEventTypes: z.array(TrophyAwardRuleEventTypeSchema).default([]),
  awardRuleExcludedMatchEventTypes: z
    .array(TrophyAwardRuleEventTypeSchema)
    .default([]),
  // Which positions may win a computed trophy at all -- Bierhallenführer is
  // "the Ogre who...", so only the Ogre positions are eligible. Each entry is
  // a position's "Name"-system external id ("<raceName>: <positionName>", what
  // NameExternalIdService.forPosition builds), NOT an external-id
  // cross-reference: trophies are curated in batch 001, read before any `positions` row exists,
  // so there is nothing for a reference to resolve against.
  // The ids are matched at award-computation time instead, when the positions
  // do exist. Default `[]` for the same reason the two arrays above have one:
  // an entry that says nothing restricts nothing, and sending `[]` clears any
  // stale rows from a previous classification.
  awardRuleEligiblePositions: z.array(z.string().min(1)).default([]),
});

/**
 * One curated competition group -- the recurring track a
 * competition instance belongs to. `league` is required and is a normal
 * external-id cross-reference, resolved against the database like any other
 * cross-reference, so the group only has to have been imported at some
 * point -- not necessarily by the same run or in the same directory as the
 * one declaring the leagues they name.
 *
 * A group declares no `externalIds` of its own: its id under the synthetic
 * "Name" system is derived in code from `name` (see
 * CompetitionGroupsProcessor), the same way BblLeaguesImportService derives a
 * league's, so there is nothing for a curator to keep in sync.
 *
 * `namePattern` is required on every group: a regular expression, compiled
 * with flags `iu` exactly as TP competition import compiles it, that a
 * brand-new TP competition's raw name is matched against to classify it into
 * this group automatically. Validated here so a malformed pattern fails the
 * curated file rather than a later import.
 */
const CompetitionGroupEntrySchema = z.object({
  name: z.string().min(1),
  league: ExternalRefSchema,
  namePattern: z
    .string()
    .min(1)
    .refine(
      (pattern) => {
        try {
          // eslint-disable-next-line require-unicode-regexp -- v rejects the unescaped hyphen in [\s-] that curated patterns use
          return new RegExp(pattern, 'iu').source.length > 0;
        } catch {
          return false;
        }
      },
      { error: 'namePattern must be a valid regular expression' },
    ),
});

/**
 * One hand-curated trophy award: who won which trophy in which competition.
 * This exists only for trophies classified `manual` in
 * `batches/001-initial-seed/trophies.json5` — no statistic determines their
 * winner, so nothing can compute them and no source records them.
 *
 * `trophy` is the trophy's exact curated `name`, not an external-id
 * cross-reference: trophies carry no shared "Name"-system id (the same name
 * across competition tiers is genuinely a different trophy), and this file is
 * hand-authored alongside `trophies.json5` itself, so the curated name is the
 * identity a curator already has in front of them. A name no trophy carries
 * -- or one two trophies share -- is an authoring error that skips the entry.
 *
 * `competition` and `player` are ordinary external-id cross-references,
 * resolved against the database like every other reference in this tool.
 * Both name entities the BBL/TP importers create, which is why the entries
 * live in batches applied after those importers.
 *
 * There is no `teamEra` reference and deliberately so: a player never changes
 * teams, so the award's team era is the winning player's own, and the API
 * derives it from the resolved player (see `UpsertTrophyAwardSchema`). Nor is
 * there a team-award variant -- both `manual` trophies are player trophies,
 * and a team award would have no player to derive a team era from.
 */
const TrophyAwardEntrySchema = z.object({
  trophy: z.string().min(1),
  competition: ExternalRefSchema,
  player: ExternalRefSchema,
  // The skill the trophy gave the player outside their advancements (the
  // Gudarnas Förkämpe free mutation), as an external-id reference. Optional:
  // most trophies grant nothing, and an entry that leaves it out leaves any
  // stored granted skill alone.
  grantedSkill: ExternalRefSchema.optional(),
});

/**
 * One player's complete hand-curated advancement order: every paid
 * advancement he has, first taken first, each a skill (with the variant his
 * stored row carries, if any) or a characteristic increase. Starting skills
 * and free extras are not listed. See
 * docs/import-manual/player-advancement-orders.md.
 */
const PlayerAdvancementSchema = z.union([
  z
    .object({
      skill: ExternalRefSchema,
      attributeValue: z.string().min(1).optional(),
    })
    .strict(),
  z.object({ characteristic: PlayerCharacteristicSchema }).strict(),
]);

const PlayerAdvancementOrderEntrySchema = z.object({
  player: ExternalRefSchema,
  advancements: z.array(PlayerAdvancementSchema),
});

export const ManualDataFileSchema = z
  .object({
    externalSystems: z.array(ExternalSystemEntrySchema).default([]),
    rulesSets: z.array(RulesSetEntrySchema).default([]),
    skills: z.array(SkillEntrySchema).default([]),
    skillRulesSets: z.array(SkillRulesSetEntrySchema).default([]),
    keywords: z.array(KeywordEntrySchema).default([]),
    leagues: z.array(LeagueEntrySchema).default([]),
    eras: z.array(EraEntrySchema).default([]),
    races: z.array(RaceEntrySchema).default([]),
    positions: z.array(PositionEntrySchema).default([]),
    positionRulesSets: z.array(PositionRulesSetEntrySchema).default([]),
    positionRulesSetSkills: z
      .array(PositionRulesSetSkillsEntrySchema)
      .default([]),
    positionRulesSetSkillCategories: z
      .array(PositionRulesSetSkillCategoriesEntrySchema)
      .default([]),
    coaches: z.array(CoachEntrySchema).default([]),
    teams: z.array(TeamEntrySchema).default([]),
    competitions: z.array(CompetitionEntrySchema).default([]),
    sppAwardValues: z.array(SppAwardValueEntrySchema).default([]),
    advancementCosts: z.array(AdvancementCostEntrySchema).default([]),
    trophies: z.array(TrophyEntrySchema).default([]),
    competitionGroups: z.array(CompetitionGroupEntrySchema).default([]),
    trophyAwards: z.array(TrophyAwardEntrySchema).default([]),
    playerAdvancementOrders: z
      .array(PlayerAdvancementOrderEntrySchema)
      .default([]),
    incompletePlayerFills: z.array(IncompletePlayerFillEntrySchema).default([]),
    lastingInjuryRepairs: z.array(LastingInjuryRepairEntrySchema).default([]),
  })
  .strict();

export type PlayerAdvancementOrderEntry = z.infer<
  typeof PlayerAdvancementOrderEntrySchema
>;
export type {
  ExternalRef,
  IncompletePlayerFillEntry,
  LastingInjuryRepairEntry,
  PositionRulesSetSkillRef,
} from '@blood-bowl-tracker/manual-batch';
export type PositionEntry = z.infer<typeof PositionEntrySchema>;
export type ManualDataFile = z.infer<typeof ManualDataFileSchema>;
