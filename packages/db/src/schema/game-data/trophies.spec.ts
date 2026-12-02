import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { trophies } from './trophies';

describe('trophies', () => {
  const config = getTableConfig(trophies);
  const checkSql = (name: string): string => {
    const check = config.checks.find((c) => c.name === name);
    expect(check).toBeDefined();
    return new PgDialect()
      .sqlToQuery(check!.value)
      .sql.replaceAll('"game_data"."trophies".', '')
      .replace(/\s+/g, ' ');
  };

  it('declares exactly the group-or-league and award-rule checks', () => {
    expect(config.checks.map((c) => c.name).sort()).toEqual([
      'trophies_award_rule',
      'trophies_group_or_league',
    ]);
  });

  it('scopes a trophy to exactly one of a competition group and a league', () => {
    expect(checkSql('trophies_group_or_league')).toBe(
      '("competition_group_id" IS NOT NULL) != ("league_id" IS NOT NULL)',
    );
  });

  it('requires exactly the rule columns each award rule kind uses', () => {
    expect(checkSql('trophies_award_rule')).toBe(
      '( "award_rule_kind" IN (\'direct_source\', \'manual\') AND "award_procedure" IS NOT NULL AND "award_rule_role" IS NULL AND "award_rule_tie_cutoff" IS NULL AND "award_rule_threshold" IS NULL AND "award_rule_measure" IS NULL ) OR ( "award_rule_kind" IN (\'max_count\', \'max_spp_sum\') AND "recipient_kind" = \'player\' AND "award_procedure" IS NULL AND "award_rule_role" IS NOT NULL AND "award_rule_tie_cutoff" IS NOT NULL AND "award_rule_threshold" IS NULL AND "award_rule_measure" IS NULL ) OR ( "award_rule_kind" = \'career_threshold\' AND "recipient_kind" = \'player\' AND "award_procedure" IS NULL AND "award_rule_role" IS NOT NULL AND "award_rule_tie_cutoff" IS NULL AND "award_rule_threshold" IS NOT NULL AND "award_rule_measure" IS NOT NULL )',
    );
  });
});
