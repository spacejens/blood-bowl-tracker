import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { checkSql } from '../../test-helpers/schema-assertions.test-helpers.js';
import { trophies } from './trophies';

describe('trophies', () => {
  const config = getTableConfig(trophies);
  it('declares exactly the group-or-league, award-rule and season-leaders checks', () => {
    expect(config.checks.map((c) => c.name).sort()).toEqual([
      'trophies_award_rule',
      'trophies_group_or_league',
      'trophies_nominates_season_leaders',
    ]);
  });

  it('lets only a trophy for the most of something nominate season leaders', () => {
    expect(checkSql(trophies, 'trophies_nominates_season_leaders')).toBe(
      'NOT "nominates_season_leaders" OR "award_rule_kind" IN (\'max_count\', \'max_spp_sum\')',
    );
  });

  it('scopes a trophy to exactly one of a competition group and a league', () => {
    expect(checkSql(trophies, 'trophies_group_or_league')).toBe(
      '("competition_group_id" IS NOT NULL) != ("league_id" IS NOT NULL)',
    );
  });

  it('requires exactly the rule columns each award rule kind uses', () => {
    expect(checkSql(trophies, 'trophies_award_rule')).toBe(
      '( "award_rule_kind" IN (\'direct_source\', \'manual\') AND "award_procedure" IS NOT NULL AND "award_rule_role" IS NULL AND "award_rule_tie_cutoff" IS NULL AND "award_rule_threshold" IS NULL AND "award_rule_measure" IS NULL ) OR ( "award_rule_kind" IN (\'max_count\', \'max_spp_sum\') AND "recipient_kind" = \'player\' AND "award_procedure" IS NULL AND "award_rule_role" IS NOT NULL AND "award_rule_tie_cutoff" IS NOT NULL AND "award_rule_threshold" IS NULL AND "award_rule_measure" IS NULL ) OR ( "award_rule_kind" = \'career_threshold\' AND "recipient_kind" = \'player\' AND "award_procedure" IS NULL AND "award_rule_role" IS NOT NULL AND "award_rule_tie_cutoff" IS NULL AND "award_rule_threshold" IS NOT NULL AND "award_rule_measure" IS NOT NULL )',
    );
  });
});
