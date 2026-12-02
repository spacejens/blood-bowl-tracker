import type { SQL } from 'drizzle-orm';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import {
  playerAdvancements,
  playerAdvancementSourceEnum,
  playerCharacteristicEnum,
} from './player-advancements';

describe('player_advancements', () => {
  const config = getTableConfig(playerAdvancements);

  it('lives in the game_data schema under its own name', () => {
    expect(config.schema).toBe('game_data');
    expect(config.name).toBe('player_advancements');
  });

  it('carries the source enum and the two nullable advancement columns', () => {
    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('source')?.notNull).toBe(true);
    expect(byName.get('player_id')?.notNull).toBe(true);
    expect(byName.get('skill_id')?.notNull).toBe(false);
    // Nullable: most skills carry no variant, and a starting skill has no
    // sequence at all.
    expect(byName.get('attribute_value')?.notNull).toBe(false);
    expect(byName.get('advancement_order')?.notNull).toBe(false);
  });

  it('carries a not-null free-extra flag that defaults to false', () => {
    const column = config.columns.find((c) => c.name === 'is_free_extra');
    expect(column).toBeDefined();
    expect(column!.notNull).toBe(true);
    expect(column!.hasDefault).toBe(true);
    expect(column!.default).toBe(false);
  });

  it('uses the shared domain-enums source list', () => {
    expect(playerAdvancementSourceEnum.enumValues).toEqual([
      'starting',
      'advancement',
      'chosen',
      'random',
      'characteristic',
    ]);
  });

  it('allows a row with no skill, for a characteristic increase', () => {
    const byName = new Map(config.columns.map((c) => [c.name, c]));
    expect(byName.get('skill_id')?.notNull).toBe(false);
    expect(byName.get('characteristic')?.notNull).toBe(false);
  });

  it('carries not-null order-confirmed and removed flags defaulting to false', () => {
    for (const name of ['order_confirmed', 'removed']) {
      const column = config.columns.find((c) => c.name === name);
      expect(column, name).toBeDefined();
      expect(column!.notNull).toBe(true);
      expect(column!.default).toBe(false);
    }
  });

  it('uses the shared characteristic enum', () => {
    expect(playerCharacteristicEnum.enumName).toBe('player_characteristic');
    expect(playerCharacteristicEnum.enumValues).toEqual([
      'MA',
      'ST',
      'AG',
      'PA',
      'AV',
    ]);
  });

  it('keeps skill rows unique through two partial unique indexes', () => {
    const names = config.indexes.map((index) => index.config.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'player_advancements_skill_with_attribute_unique',
        'player_advancements_skill_without_attribute_unique',
      ]),
    );
    expect(config.uniqueConstraints).toEqual([]);
  });

  it.each([
    'player_advancements_starting_has_no_order',
    'player_advancements_skill_or_characteristic',
    'player_advancements_characteristic_has_no_skill_fields',
    'player_advancements_confirmed_has_order',
    'player_advancements_removed_kinds',
  ])('declares the %s check', (name) => {
    expect(config.checks.map((c) => c.name)).toContain(name);
  });

  describe('generated SQL', () => {
    const render = (condition: SQL | undefined): string => {
      expect(condition).toBeDefined();
      return new PgDialect()
        .sqlToQuery(condition!)
        .sql.replaceAll('"game_data"."player_advancements".', '');
    };
    const checkSql = (name: string): string =>
      render(config.checks.find((c) => c.name === name)?.value);
    const indexWhere = (name: string): string =>
      render(config.indexes.find((i) => i.config.name === name)?.config.where);

    it('leaves advancementOrder unset on a starting row', () => {
      expect(checkSql('player_advancements_starting_has_no_order')).toBe(
        '"source" != \'starting\' OR "advancement_order" IS NULL',
      );
    });

    it('gives a characteristic row a characteristic and no skill, and every other row a skill and no characteristic', () => {
      expect(checkSql('player_advancements_skill_or_characteristic')).toBe(
        '("source" = \'characteristic\' AND "characteristic" IS NOT NULL AND "skill_id" IS NULL) OR ("source" <> \'characteristic\' AND "characteristic" IS NULL AND "skill_id" IS NOT NULL)',
      );
    });

    it('keeps a characteristic row free of skill variant and free-extra', () => {
      expect(
        checkSql('player_advancements_characteristic_has_no_skill_fields'),
      ).toBe(
        '"source" <> \'characteristic\' OR ("attribute_value" IS NULL AND "is_free_extra" = false)',
      );
    });

    it('requires an advancement order on a confirmed row', () => {
      expect(checkSql('player_advancements_confirmed_has_order')).toBe(
        '"order_confirmed" = false OR "advancement_order" IS NOT NULL',
      );
    });

    it('lets only characteristic and starting rows be removed', () => {
      expect(checkSql('player_advancements_removed_kinds')).toBe(
        '"removed" = false OR "source" = \'characteristic\' OR "source" = \'starting\'',
      );
    });

    it('limits the with-attribute unique index to skill rows that have a variant', () => {
      expect(
        indexWhere('player_advancements_skill_with_attribute_unique'),
      ).toBe('"skill_id" IS NOT NULL AND "attribute_value" IS NOT NULL');
    });

    it('limits the without-attribute unique index to skill rows that have no variant', () => {
      expect(
        indexWhere('player_advancements_skill_without_attribute_unique'),
      ).toBe('"skill_id" IS NOT NULL AND "attribute_value" IS NULL');
    });
  });
});
