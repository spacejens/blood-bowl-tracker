import { ADVANCEMENT_KINDS } from '@blood-bowl-tracker/domain-enums';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { advancementCosts, advancementKindEnum } from './advancement-costs';
import { leagues } from './leagues';
import { rulesSets } from './rules-sets';
import { skills } from './skills';

describe('advancement_costs', () => {
  const config = getTableConfig(advancementCosts);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('advancement_costs');
  });

  it('has non-null integer rules set, number and cost columns and a non-null kind', () => {
    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('rules_set_id')?.notNull).toBe(true);
    expect(byName.get('advancement_number')?.notNull).toBe(true);
    expect(byName.get('advancement_kind')?.notNull).toBe(true);
    expect(byName.get('spp_cost')?.notNull).toBe(true);
    expect(byName.get('advancement_number')?.getSQLType()).toBe('integer');
    expect(byName.get('spp_cost')?.getSQLType()).toBe('integer');
  });

  it('uses the shared domain-enums advancement kind list', () => {
    expect(advancementKindEnum.enumName).toBe('advancement_kind');
    expect(advancementKindEnum.enumValues).toEqual(ADVANCEMENT_KINDS);
  });

  it('references rules_sets', () => {
    const fk = config.foreignKeys.find((f) =>
      f.reference().columns.some((c) => c.name === 'rules_set_id'),
    );
    expect(fk).toBeDefined();
    expect(fk!.reference().foreignTable).toBe(rulesSets);
  });

  it('has nullable integer league and skill columns', () => {
    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('league_id')?.notNull).toBe(false);
    expect(byName.get('skill_id')?.notNull).toBe(false);
    expect(byName.get('league_id')?.getSQLType()).toBe('integer');
    expect(byName.get('skill_id')?.getSQLType()).toBe('integer');
  });

  it.each([
    ['league_id', leagues],
    ['skill_id', skills],
  ])('%s references its table', (column, table) => {
    const fk = config.foreignKeys.find((f) =>
      f.reference().columns.some((c) => c.name === column),
    );
    expect(fk).toBeDefined();
    expect(fk!.reference().foreignTable).toBe(table);
  });

  it('is unique on (rules_set_id, league_id, advancement_number, advancement_kind) with NULLS NOT DISTINCT', () => {
    const constraint = config.uniqueConstraints.find(
      (c) => c.name === 'advancement_costs_rules_set_league_number_kind_unique',
    );
    expect(constraint).toBeDefined();
    expect(constraint!.columns.map((c) => c.name)).toEqual([
      'rules_set_id',
      'league_id',
      'advancement_number',
      'advancement_kind',
    ]);
    // Without NULLS NOT DISTINCT, Postgres would let two rules-set rows
    // (league_id null) share a number and kind.
    expect(constraint!.nullsNotDistinct).toBe(true);
    expect(config.uniqueConstraints).toHaveLength(1);
  });

  describe('check constraints', () => {
    const checkSql = (name: string): string => {
      const check = config.checks.find((c) => c.name === name);
      expect(check).toBeDefined();
      return new PgDialect()
        .sqlToQuery(check!.value)
        .sql.replaceAll('"game_data"."advancement_costs".', '');
    };

    it('declares exactly the three checks', () => {
      expect(config.checks.map((c) => c.name).sort()).toEqual([
        'advancement_costs_advancement_number_positive',
        'advancement_costs_skill_matches_kind',
        'advancement_costs_spp_cost_positive',
      ]);
    });

    it('names a skill exactly on granted_skill rows, comparing the kind as text', () => {
      expect(checkSql('advancement_costs_skill_matches_kind')).toBe(
        '("skill_id" is not null) = ("advancement_kind"::text = \'granted_skill\')',
      );
    });

    it('requires a positive advancement number', () => {
      expect(checkSql('advancement_costs_advancement_number_positive')).toBe(
        '"advancement_number" > 0',
      );
    });

    it('requires a positive SPP cost', () => {
      expect(checkSql('advancement_costs_spp_cost_positive')).toBe(
        '"spp_cost" > 0',
      );
    });
  });
});
