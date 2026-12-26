import type {
  SppCareerCounts,
  TpMatchEmbeddedPlayer,
  TpOfficialCharacteristics,
  TpOfficialSkillIdRef,
} from '@blood-bowl-tracker/api-contract';
import type { PlayerCharacteristicCounts } from '@blood-bowl-tracker/domain-enums';
import { PLAYER_CHARACTERISTICS } from '@blood-bowl-tracker/domain-enums';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { TpIdShapeService } from './tp-id-shape.service';
import { TpRawIdSchema } from './tp-raw-id.schema';
import { TpSkillRefMapperService } from './tp-skill-ref-mapper.service';

/**
 * One player's OWN current characteristics, from a `lineUps[]` entry. Same
 * shape as the position template they were recruited from
 * (`TpRosterPlayer.positionTemplate`), but a distinct fact: a player's values
 * drift from the template as they level up. `passing` is a plain number,
 * never null: TP writes a literal 0 for a player with no passing ability, and
 * every rules set TP covers declares a Passing characteristic.
 */
export type TpPlayerCharacteristics = TpOfficialCharacteristics;

/**
 * One player's CURRENTLY OUTSTANDING lasting injuries, as TP reports them
 * live in a `lineUps[]` entry. Not a career tally: `totalInjuries` on the same
 * entry is that, and is a different fact — these heal, that one does not.
 *
 * Only two of the three kinds are here. `nigglingInjuries` is a count;
 * `canPlayNextGame: false` is TP's spelling of miss-next-game. Reduced
 * characteristics are in {@link TpRosterPlayer.characteristicModifiers} when
 * the roster states them. When it does not, the importer has to derive them by
 * diffing the entry's own `ma/st/ag/pa/av` against
 * {@link TpRosterPlayer.positionTemplate}.
 */
export interface TpPlayerLastingInjuries {
  nigglingInjuries: number;
  canPlayNextGame: boolean;
}

/**
 * How many times each of a player's characteristics has been improved and
 * reduced, as TP states it in the entry's `attributeModifiers`. The two are
 * counted separately and never netted, so an improvement and a reduction of
 * the same characteristic count once each. An improvement counts as an
 * increase for every characteristic, also Agility and Passing, whose stored
 * number falls when they improve.
 */
export interface TpCharacteristicModifiers {
  increases: PlayerCharacteristicCounts;
  reductions: PlayerCharacteristicCounts;
}

/**
 * One position on a race's roster, from a `rosterMaster.lineUpMasters[]` entry.
 * `tpPositionId` is TP's internal line-up-master id: stable per
 * `(teamRace code, position name)` pair, but NOT stable across the rule-set
 * variant codes of one logical race (e.g. "Dwarf Blocker Lineman" id 280 under
 * `Dwarf` vs "Dwarf Lineman" id 952 under `Dwarf_BB2025`).
 */
export interface TpRosterPosition {
  tpPositionId: number;
  name: string;
  characteristics: TpOfficialCharacteristics;
}

/**
 * One player instance on a team's roster, from a `lineUps[]` entry. `id` is the
 * per-instance line-up id that `matchEvents[].lineUpId` references; `rosterId`
 * matches the roster's top-level `id`; `lineUpMasterId` links to the position
 * template in `rosterMaster.lineUpMasters[]` (or `starPlayersMasters[]`).
 * `fallbackPositionName` and `isBigGuy` are also carried inline on every
 * `lineUps[]` entry -- unlike a regular or star position, a mercenary Big Guy
 * hire (e.g. "Giant") has no catalog entry in either `rosterMaster` array at
 * all, so `lineUpMasterId` never resolves for one. `TpPlayerPositionService`
 * falls back to `fallbackPositionName` (gated on `isBigGuy`) to still import
 * such a player, reusing an `isStarPlayer: true` Position the same way a star
 * player does.
 *
 * The fields a match-embedded snapshot entry also carries (identity, SPP,
 * `state`, `isActive`) come from the contract's `TpMatchEmbeddedPlayer`, the
 * shape `MatchParserService` emits for those snapshots; this type adds only
 * what a standalone roster file carries beyond them. The optional `state`
 * and `isActive` are filled from the same `lineUps[]` entry when it has them.
 * docs/import-tp/file-format-rosters.md describes what TP's SPP fields and
 * `state` bits mean.
 */
export interface TpRosterPlayer extends TpMatchEmbeddedPlayer {
  /**
   * TP's career-wide, per-action-type counters, under the contract's
   * `SppCareerCounts` groups, or `undefined` when the source entry carried
   * none. Only a standalone `rosters_<id>.json` entry has them: the
   * match-embedded roster snapshots `MatchParserService` parses through the
   * same `LineUpSchema` do not, which is why every counter field is optional.
   * Career-wide in exactly the sense `totalStarPlayerPoints` is: inclusive of
   * competitions not downloaded/imported locally yet.
   *
   * TP's raw JSON has no deflection field, so `interception`
   * (`totalInterceptions`) is a combined interception+deflection figure, and
   * no casualty-severity breakdown, so `casualty` (`totalCasualties`) covers
   * every severity. The server prices each with a single representative
   * award value.
   */
  careerCounts?: SppCareerCounts;
  /**
   * The player's own current characteristics, or `undefined` when the source
   * entry carried none. Only a standalone `rosters_<id>.json` entry has them:
   * the match-embedded roster snapshots `MatchParserService` parses through
   * the same `LineUpSchema` do not, which is why every raw field is optional.
   */
  characteristics?: TpPlayerCharacteristics;
  /**
   * The player's live lasting-injury state, or `undefined` when the source
   * entry carried neither field. Optional for the same reason `careerCounts`
   * and `characteristics` are: the match-embedded roster snapshots
   * `MatchParserService` parses through the same `LineUpSchema` have none of
   * it. All-or-nothing, like those two — a half set cannot be acted on.
   */
  lastingInjuries?: TpPlayerLastingInjuries;
  /**
   * The characteristics of the position template this player was recruited
   * from, from the entry's own nested `lineUpMaster`. The baseline for a
   * current-vs-template diff when the roster does not state
   * `characteristicModifiers`. That diff is inexact: an advancement and a
   * reduction on the same characteristic cancel in it.
   *
   * The per-entry copy rather than a cross-reference into
   * `rosterMaster.lineUpMasters[]` by id: it is right there on the player, so
   * the diff needs no lookup, and a mercenary hire that has no catalog entry
   * at all still carries one.
   */
  positionTemplate?: TpOfficialCharacteristics;
  /**
   * The player's characteristic improvements and reductions as TP states
   * them, or `undefined` when the roster file does not state them. TP leaves
   * the list out for an unmodified player, so one entry alone cannot tell "no
   * modifiers" from "downloaded before TP published them". That is decided
   * for the whole file: when any entry has the list, every player gets counts
   * (all zero without a list); when none has, no player does. Never present
   * on a match-embedded snapshot.
   */
  characteristicModifiers?: TpCharacteristicModifiers;
  /**
   * The entry's starting and gained skills, or `undefined` when the entry
   * cannot support the split -- see `TpPlayerSkills` for what that absence
   * means.
   */
  skills?: TpPlayerSkills;
}

/**
 * One skill the player gained via advancement. `isRandom` is TP's own record
 * of whether the advancement was randomly rolled rather than freely chosen --
 * a distinction BBL's data cannot make at all. `isExtra` is TP's flag for a
 * skill granted on top of the player's advancements, without SPP being spent
 * (such as Hatred); false when TP's entry carries no flag.
 */
export interface TpGainedSkillRef extends TpOfficialSkillIdRef {
  isRandom: boolean;
  isExtra: boolean;
  /**
   * TP's own row id for this skill entry (the entry's `id`), or `undefined`
   * when the entry carries none. A global counter rather than a per-player
   * one, and not in TP's list order: its order is evidence of the order the
   * player gained the skills (see docs/import-tp/file-format-rosters.md).
   */
  rowId?: number;
}

/**
 * A roster entry's full skill picture, or `undefined` on `TpRosterPlayer` when
 * the entry carried no position template. Only a standalone `rosters_<id>.json`
 * entry has one: a match-embedded roster snapshot carries a flat `skills` list
 * of bare ids with no starting/gained split, no `isRandom` and no attribute
 * values, which is not enough to record honestly, so the whole group is
 * reported as absent there -- the same all-or-nothing rule `careerCounts`,
 * `characteristics` and `lastingInjuries` already follow on this type.
 * Starting and gained skills share the contract's `TpOfficialSkillIdRef` shape;
 * see it for what each `attributeType` means and why type 3 is an opaque code a
 * consumer must not compose as-is.
 */
export interface TpPlayerSkills {
  starting: TpOfficialSkillIdRef[];
  gained: TpGainedSkillRef[];
}

/**
 * The parsed top-level `rosters_<id>.json` body. `teamRaceCode` is the raw
 * `teamRace` code (may carry a rule-set suffix and is NOT one-per-logical-race);
 * `raceName` is `rosterMaster.name`, the display name stable across every code
 * variant of the same logical race. Only these fields are extracted (the
 * `rosterMaster` positions' skills, quantities and costs are ignored);
 * `rosterMaster.starPlayersMasters` (named star players permanently on the
 * roster) is parsed into `starPositions`.
 */
export interface TpRoster {
  /** TP's roster id: a numeric id's decimal string, or a UUID. */
  id: string;
  /**
   * The team's old numeric roster id, from its `imageFile` prefix, when
   * that differs from `id` (a team TP has since given a UUID).
   */
  legacyId?: string;
  teamName: string;
  teamRaceCode: string;
  raceName: string;
  coachTpId: string;
  /** The coach's display name (`player.userNameToShow`), trimmed. */
  coachName: string;
  positions: TpRosterPosition[];
  starPositions: TpRosterPosition[];
  players: TpRosterPlayer[];
  /**
   * When the newest of the roster's `lastMatches[]` finished
   * (`scores[].finishInstant`), or `undefined` when the file lists no
   * finished match. A roster file appears under every competition its team
   * played in, each copy downloaded at its own time, so this tells the
   * copies apart: the one with the latest value is the freshest.
   */
  lastMatchFinishedAt?: Date;
}

const CharacteristicsFields = {
  ma: z.number().int(),
  st: z.number().int(),
  ag: z.number().int(),
  pa: z.number().int(),
  av: z.number().int(),
};

const SkillAttributeField = {
  skillAttributeMaster: z
    .object({ value: z.string(), type: z.number().int() })
    .optional(),
};

/** A template skill: an id plus an optional attribute, and nothing else. */
const TemplateSkillSchema = z.object({
  skillMasterId: z.number().int(),
  ...SkillAttributeField,
});

/**
 * A player's own skill. `isRandom` is optional ONLY because match-embedded
 * snapshots reuse this schema and carry bare ids; an entry missing it makes
 * the whole skill group absent rather than being guessed at.
 */
const PlayerSkillSchema = z.object({
  id: z.number().int().optional(),
  skillMasterId: z.number().int(),
  isRandom: z.boolean().optional(),
  isExtra: z.boolean().optional(),
  ...SkillAttributeField,
});

const LineUpMasterSchema = z.object({
  id: z.number(),
  position: z.string(),
  ...CharacteristicsFields,
});

const StarPlayerMasterSchema = z.object({
  id: z.number(),
  position: z.string(),
  ...CharacteristicsFields,
});

export const LineUpSchema = z.object({
  id: z.number(),
  name: z.string(),
  number: z.number(),
  lineUpMasterId: z.number(),
  rosterId: TpRawIdSchema,
  position: z.string(),
  isBigGuy: z.boolean().optional(),
  totalStarPlayerPoints: z.number().int(),
  // The part of the career total not yet spent on advancements. Optional so
  // an entry without it still parses. Match-embedded roster snapshots reuse
  // this schema and carry it too. Not checked for sign or against
  // the total here: the server decides whether a reported figure makes sense.
  starPlayerPoints: z.number().int().optional(),
  // Optional because match-embedded roster snapshots reuse this schema (see
  // MatchLineUpSchema) and carry none of these counters. Nonnegative to match
  // SppCareerCountsSchema (packages/api-contract), which TpSppAdjustmentsImportService
  // forwards these values into — a negative counter here would otherwise pass
  // parsing only to reject the whole sync chunk downstream.
  totalTouchdowns: z.number().int().nonnegative().optional(),
  totalPass: z.number().int().nonnegative().optional(),
  totalInterceptions: z.number().int().nonnegative().optional(),
  totalMVP: z.number().int().nonnegative().optional(),
  totalCasualties: z.number().int().nonnegative().optional(),
  // The player's OWN current characteristics. Optional for the same reason
  // the career counters above are: match-embedded roster snapshots reuse this
  // schema (see MatchLineUpSchema in match-parser.service.ts) and carry none
  // of these fields.
  ma: z.number().int().optional(),
  st: z.number().int().optional(),
  ag: z.number().int().optional(),
  pa: z.number().int().optional(),
  av: z.number().int().optional(),
  // The player's live lasting-injury state. Optional for the same reason the
  // characteristics above are: match-embedded roster snapshots reuse this
  // schema and carry neither field. Nonnegative because a negative count is
  // authored nonsense that would otherwise pass parsing only to be rejected
  // by the server's upsert schema.
  nigglingInjuries: z.number().int().nonnegative().optional(),
  canPlayNextGame: z.boolean().optional(),
  // The player's status inputs: TP's undocumented state bitmask and its
  // isActive flag. Optional so an entry without them still parses; the
  // importer, not this parser, decides what they mean.
  state: z.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
  // The nested position template, the baseline a current-vs-template stat
  // diff compares against. Optional for the same reason, and its own
  // characteristics are optional within it: TP's catalog entries are not
  // uniformly complete, and an incomplete template is unusable as a baseline.
  lineUpMaster: z
    .object({
      ma: z.number().int().optional(),
      st: z.number().int().optional(),
      ag: z.number().int().optional(),
      pa: z.number().int().optional(),
      av: z.number().int().optional(),
      skills: z.array(TemplateSkillSchema).default([]),
    })
    .optional(),
  // The player's own gained skills. Defaults to [] because a match-embedded
  // snapshot's flat bare-id list still needs to parse; the missing isRandom
  // on each of those entries is what makes the whole skills group absent.
  skills: z.array(PlayerSkillSchema).default([]),
});

/**
 * One entry of a player's `attributeModifiers`: 1 is an improvement and -1 a
 * reduction, whichever way the characteristic's number moves. Strict, so a
 * value this parser does not know fails the roster instead of being
 * miscounted.
 */
const AttributeModifierSchema = z.object({
  attribute: z.enum(PLAYER_CHARACTERISTICS),
  value: z.union([z.literal(1), z.literal(-1)]),
});

/**
 * A standalone roster file's line-up entry. The modifiers are declared here
 * and not in `LineUpSchema`, which match-embedded snapshots reuse: those
 * never supply modifiers, and must not fail to parse over them.
 */
const RosterLineUpSchema = LineUpSchema.extend({
  attributeModifiers: z.array(AttributeModifierSchema).nullish(),
});

const RosterSchema = z.object({
  id: TpRawIdSchema,
  imageFile: z.string().nullish(),
  teamName: z.string(),
  teamRace: z.string(),
  player: z.object({
    applicationUserId: z.string(),
    userNameToShow: z.string(),
  }),
  lineUps: z.array(RosterLineUpSchema),
  // Only the finish instants are read, and leniently: a malformed
  // lastMatches must never make an otherwise usable roster unparseable.
  lastMatches: z
    .array(
      z.object({
        scores: z
          .array(
            z.object({ finishInstant: z.string().nullish().catch(undefined) }),
          )
          .catch([]),
      }),
    )
    .catch([])
    .optional(),
  rosterMaster: z.object({
    name: z.string(),
    starPlayersMasters: z.array(StarPlayerMasterSchema),
    lineUpMasters: z.array(LineUpMasterSchema),
  }),
});

type RosterOnlyPlayerFields = Pick<
  TpRosterPlayer,
  | 'careerCounts'
  | 'characteristics'
  | 'lastingInjuries'
  | 'positionTemplate'
  | 'characteristicModifiers'
  | 'skills'
>;

@Injectable()
export class RosterParserService {
  constructor(
    private readonly mapper: TpSkillRefMapperService,
    private readonly ids: TpIdShapeService,
  ) {}

  /**
   * Validate and flatten a parsed TP `rosters_<id>.json` body into a `TpRoster`.
   * Extra fields (costs and the like) are allowed and dropped by zod's default
   * non-strict parsing. Throws an Error whose message names the failing field on
   * any shape mismatch.
   */
  parse(content: unknown): TpRoster {
    const result = RosterSchema.safeParse(content);
    if (!result.success) {
      throw new Error(
        `Invalid TP roster JSON: ${result.error.issues
          .map(
            (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
          )
          .join('; ')}`,
      );
    }
    const data = result.data;
    const id = this.ids.normalize(data.id);
    const legacyId = this.ids.legacyIdFromImageFile(data.imageFile);
    const statesModifiers = data.lineUps.some(
      (entry) => entry.attributeModifiers != null,
    );
    const lastMatchFinishedAt = this.lastMatchFinishedAt(data.lastMatches);
    return {
      id,
      ...(legacyId === undefined || legacyId === id ? {} : { legacyId }),
      teamName: data.teamName,
      teamRaceCode: data.teamRace,
      raceName: data.rosterMaster.name,
      coachTpId: data.player.applicationUserId,
      coachName: data.player.userNameToShow.trim(),
      positions: data.rosterMaster.lineUpMasters.map((entry) => ({
        tpPositionId: entry.id,
        name: entry.position,
        characteristics: this.mapper.characteristics(entry),
      })),
      starPositions: data.rosterMaster.starPlayersMasters.map((entry) => ({
        tpPositionId: entry.id,
        name: entry.position,
        characteristics: this.mapper.characteristics(entry),
      })),
      players: data.lineUps.map((entry) => ({
        id: entry.id,
        name: entry.name,
        number: entry.number,
        lineUpMasterId: entry.lineUpMasterId,
        rosterId: this.ids.normalize(entry.rosterId),
        fallbackPositionName: entry.position,
        isBigGuy: entry.isBigGuy ?? false,
        totalStarPlayerPoints: entry.totalStarPlayerPoints,
        starPlayerPoints: entry.starPlayerPoints,
        state: entry.state,
        isActive: entry.isActive,
        ...this.rosterOnlyFields(entry, statesModifiers),
      })),
      ...(lastMatchFinishedAt !== undefined && { lastMatchFinishedAt }),
    };
  }

  /**
   * The player fields only a standalone roster file supplies. A group the
   * entry cannot support has no key.
   */
  private rosterOnlyFields(
    entry: z.infer<typeof RosterLineUpSchema>,
    statesModifiers: boolean,
  ): RosterOnlyPlayerFields {
    const careerCounts = this.careerCounts(entry);
    const characteristics = this.playerCharacteristics(entry);
    const lastingInjuries = this.lastingInjuries(entry);
    const positionTemplate = this.positionTemplate(entry);
    const characteristicModifiers = statesModifiers
      ? this.characteristicModifiers(entry.attributeModifiers ?? [])
      : undefined;
    const skills = this.skills(entry);
    return {
      ...(careerCounts !== undefined && { careerCounts }),
      ...(characteristics !== undefined && { characteristics }),
      ...(lastingInjuries !== undefined && { lastingInjuries }),
      ...(positionTemplate !== undefined && { positionTemplate }),
      ...(characteristicModifiers !== undefined && {
        characteristicModifiers,
      }),
      ...(skills !== undefined && { skills }),
    };
  }

  /** The latest parseable finish instant, or `undefined` when there is none. */
  private lastMatchFinishedAt(
    lastMatches: z.infer<typeof RosterSchema>['lastMatches'],
  ): Date | undefined {
    const instants = (lastMatches ?? [])
      .flatMap((match) => match.scores)
      .map((score) => Date.parse(score.finishInstant ?? ''))
      .filter((instant) => !Number.isNaN(instant));
    return instants.length === 0 ? undefined : new Date(Math.max(...instants));
  }

  /**
   * The entry's per-action-type career counters, or `undefined` when it does
   * not carry the full set. All-or-nothing on purpose: a partial set would
   * silently under-count one action type and inflate the SPP left unexplained,
   * which is the exact failure this data exists to prevent. Named with the
   * contract's groups, so consumers pass the counts on unchanged; this is the
   * only place TP's counter names are translated.
   */
  private careerCounts(
    entry: z.infer<typeof LineUpSchema>,
  ): SppCareerCounts | undefined {
    const {
      totalTouchdowns,
      totalPass,
      totalInterceptions,
      totalMVP,
      totalCasualties,
    } = entry;
    if (
      totalTouchdowns === undefined ||
      totalPass === undefined ||
      totalInterceptions === undefined ||
      totalMVP === undefined ||
      totalCasualties === undefined
    ) {
      return undefined;
    }
    return {
      touchdown: totalTouchdowns,
      completion: totalPass,
      interception: totalInterceptions,
      mvp_award: totalMVP,
      casualty: totalCasualties,
    };
  }

  /**
   * The entry's own characteristics, or `undefined` when it does not carry the
   * full set. All-or-nothing on purpose: the server's upsert contract requires
   * all five or none, and a partial line cannot be validated against a rules
   * set's declared formats.
   */
  private playerCharacteristics(
    entry: z.infer<typeof LineUpSchema>,
  ): TpPlayerCharacteristics | undefined {
    const { ma, st, ag, pa, av } = entry;
    if (
      ma === undefined ||
      st === undefined ||
      ag === undefined ||
      pa === undefined ||
      av === undefined
    ) {
      return undefined;
    }
    return this.mapper.characteristics({ ma, st, ag, pa, av });
  }

  /**
   * The entry's live lasting-injury state, or `undefined` when it does not
   * carry both fields. All-or-nothing on purpose, matching `careerCounts` and
   * `playerCharacteristics`: a half set cannot be acted on, and reporting it
   * as absent is honest where defaulting the missing half would not be.
   */
  private lastingInjuries(
    entry: z.infer<typeof LineUpSchema>,
  ): TpPlayerLastingInjuries | undefined {
    const { nigglingInjuries, canPlayNextGame } = entry;
    if (nigglingInjuries === undefined || canPlayNextGame === undefined) {
      return undefined;
    }
    return { nigglingInjuries, canPlayNextGame };
  }

  /**
   * The entry's nested position template, or `undefined` when it carries none
   * or carries an incomplete characteristics line. An incomplete template is
   * unusable as a diff baseline, so it is reported as absent rather than
   * partially believed.
   */
  private positionTemplate(
    entry: z.infer<typeof LineUpSchema>,
  ): TpOfficialCharacteristics | undefined {
    const master = entry.lineUpMaster;
    if (master === undefined) {
      return undefined;
    }
    const { ma, st, ag, pa, av } = master;
    if (
      ma === undefined ||
      st === undefined ||
      ag === undefined ||
      pa === undefined ||
      av === undefined
    ) {
      return undefined;
    }
    return this.mapper.characteristics({ ma, st, ag, pa, av });
  }

  /** The entry's modifiers, counted per characteristic and direction. */
  private characteristicModifiers(
    modifiers: z.infer<typeof AttributeModifierSchema>[],
  ): TpCharacteristicModifiers {
    const counts: TpCharacteristicModifiers = {
      increases: { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 },
      reductions: { MA: 0, ST: 0, AG: 0, PA: 0, AV: 0 },
    };
    for (const { attribute, value } of modifiers) {
      const direction = value === 1 ? counts.increases : counts.reductions;
      direction[attribute] += 1;
    }
    return counts;
  }

  /**
   * The entry's starting and gained skills, or `undefined` when it carries no
   * position template -- see `TpPlayerSkills` for why that absence is the
   * signal used. A gained entry with no `isRandom` likewise makes the whole
   * group absent: without it there is no honest source to record.
   */
  private skills(
    entry: z.infer<typeof LineUpSchema>,
  ): TpPlayerSkills | undefined {
    const master = entry.lineUpMaster;
    if (master === undefined) {
      return undefined;
    }
    const gained: TpGainedSkillRef[] = [];
    for (const skill of entry.skills) {
      if (skill.isRandom === undefined) {
        return undefined;
      }
      gained.push({
        ...this.mapper.skillRef(skill),
        isRandom: skill.isRandom,
        isExtra: skill.isExtra === true,
        ...(skill.id === undefined ? {} : { rowId: skill.id }),
      });
    }
    return {
      starting: master.skills.map((skill) => this.mapper.skillRef(skill)),
      gained,
    };
  }
}
