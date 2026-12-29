import type {
  ActionType,
  ConsequenceType,
  TrophyAwardRuleMeasure,
  TrophyAwardRuleRole,
} from '@blood-bowl-tracker/domain-enums';

/**
 * One trophy rule's curated match-event types, split by which `match_events`
 * column each filters. Either list may be empty, which means "do not narrow on
 * that column at all" — a `max_spp_sum` rule with both empty sums every event
 * that carries SPP.
 */
export interface TrophyRuleEventTypes {
  actionTypes: readonly ActionType[];
  consequenceTypes: readonly ConsequenceType[];
}

/**
 * The `positions` rows a trophy rule accepts a candidate from, already
 * resolved from the curated `Name`-system external ids in
 * `trophy_award_rule_eligible_positions`.
 *
 * `undefined` means the trophy curates no restriction and every position is
 * eligible. An empty array is NOT the same thing: it means the trophy does
 * restrict, but none of its curated positions exist, so nothing is eligible.
 * See `TrophyRulePositionFilterService.build`.
 */
export type TrophyRuleEligiblePositions = readonly number[] | undefined;

/**
 * One player a rule selected, with the team era their `trophy_awards` row must
 * name. The team era is the player's own (`players.team_era_id`), not the
 * match's: a player never changes teams, which is exactly why `trophy_awards`
 * can carry a team era for a player award at all.
 */
export interface TrophyRuleWinner {
  playerId: number;
  teamEraId: number;
}

/** A winner of a rule for the most of something, with the winning figure. */
export interface TrophyRuleLeader extends TrophyRuleWinner {
  figure: number;
}

/** The competition group and league whose trophies apply to a competition. */
export interface TrophyRuleScope {
  competitionGroupId: number;
  leagueId: number;
}

/** What every computable trophy rule has, as read from `trophies`. */
interface TrophyRuleColumns {
  id: number;
  name: string;
  awardRuleRole: TrophyAwardRuleRole | null;
  awardRuleTieCutoff: number | null;
  awardRuleThreshold: number | null;
  awardRuleMeasure: TrophyAwardRuleMeasure | null;
}

/** A rule that awards the most of something within one competition. */
export interface MaxTrophyRule extends TrophyRuleColumns {
  awardRuleKind: 'max_count' | 'max_spp_sum';
}

/** A rule that awards everyone who reaches a career total. */
export interface CareerThresholdTrophyRule extends TrophyRuleColumns {
  awardRuleKind: 'career_threshold';
}

/** A rule whose winners can be computed from match statistics. */
export type ComputableTrophyRule = MaxTrophyRule | CareerThresholdTrophyRule;

/** What a rule counts and who may win it, from its curated rows. */
export interface TrophyRuleCuration {
  types: TrophyRuleEventTypes;
  excludedTypes: TrophyRuleEventTypes;
  eligiblePositionIds: TrophyRuleEligiblePositions;
}

/** A rule together with its curation. */
export interface CuratedTrophyRule {
  rule: ComputableTrophyRule;
  curation: TrophyRuleCuration;
}
