import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { trophies } from './trophies';
import {
  trophyAwardRuleEligiblePositions,
  trophyAwardRuleExcludedMatchEventTypes,
  trophyAwardRuleMatchEventTypes,
} from './trophy-award-rules';

const tables = [
  ['trophy_award_rule_match_event_types', trophyAwardRuleMatchEventTypes],
  [
    'trophy_award_rule_excluded_match_event_types',
    trophyAwardRuleExcludedMatchEventTypes,
  ],
  ['trophy_award_rule_eligible_positions', trophyAwardRuleEligiblePositions],
] as const;

describe.each(tables)('%s', (_tableName, table) => {
  const config = getTableConfig(table);

  it('cascades deletion from its trophy', () => {
    const fk = config.foreignKeys.find((f) =>
      f.reference().columns.some((c) => c.name === 'trophy_id'),
    );
    expect(fk).toBeDefined();
    expect(fk!.reference().foreignTable).toBe(trophies);
    expect(fk!.onDelete).toBe('cascade');
  });

  it('defaults removed to false', () => {
    const removed = config.columns.find((c) => c.name === 'removed');
    expect(removed?.notNull).toBe(true);
    expect(removed?.default).toBe(false);
  });
});

describe.each([
  [
    'trophy_award_rule_match_event_types_one_type',
    trophyAwardRuleMatchEventTypes,
    'trophy_award_rule_match_event_types',
  ],
  [
    'trophy_award_rule_excluded_match_event_types_one_type',
    trophyAwardRuleExcludedMatchEventTypes,
    'trophy_award_rule_excluded_match_event_types',
  ],
] as const)('%s check', (checkName, table, tableName) => {
  it('requires exactly one of action type and consequence type', () => {
    const config = getTableConfig(table);
    expect(config.checks).toHaveLength(1);
    const check = config.checks[0];
    expect(check.name).toBe(checkName);
    const { sql } = new PgDialect().sqlToQuery(check.value);
    expect(sql.replaceAll(`"game_data"."${tableName}".`, '')).toBe(
      '("action_type" IS NOT NULL) != ("consequence_type" IS NOT NULL)',
    );
  });
});

describe('trophy_award_rule_eligible_positions', () => {
  it('is unique on (trophy_id, position_name_external_id)', () => {
    const config = getTableConfig(trophyAwardRuleEligiblePositions);
    expect(config.uniqueConstraints).toHaveLength(1);
    const constraint = config.uniqueConstraints[0];
    expect(constraint.name).toBe(
      'trophy_award_rule_eligible_positions_trophy_position_unique',
    );
    expect(constraint.columns.map((c) => c.name)).toEqual([
      'trophy_id',
      'position_name_external_id',
    ]);
  });
});
