import { defined } from '@blood-bowl-tracker/test-support';
import {
  getTableConfig,
  integer,
  type PgColumn,
  pgSchema,
  type PgTable,
  varchar,
} from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it } from 'vitest';

import { PgDialect, type SQL } from '../test-helpers/drizzle.test-helpers';
import { historyRegistry, historyTrackedTable } from './history';

describe('historyTrackedTable', () => {
  const testSchema = pgSchema('history_test_schema');

  beforeEach(() => {
    historyRegistry.length = 0;
  });

  function columnsByName(table: PgTable): Record<string, PgColumn> {
    return Object.fromEntries(
      getTableConfig(table).columns.map((c) => [c.name, c]),
    );
  }

  it('appends created_at, updated_at, history_version and history_period to the tracked table', () => {
    const { table } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: {
        id: integer('id').primaryKey(),
        name: varchar('name', { length: 255 }).notNull(),
      },
    });

    const columnNames = getTableConfig(table).columns.map((c) => c.name);
    expect(columnNames).toEqual(
      expect.arrayContaining([
        'id',
        'name',
        'created_at',
        'updated_at',
        'history_version',
        'history_period',
      ]),
    );

    const byName = Object.fromEntries(
      getTableConfig(table).columns.map((c) => [c.name, c]),
    );
    expect(byName.created_at?.notNull).toBe(true);
    expect(byName.updated_at?.notNull).toBe(true);
    expect(byName.history_version?.notNull).toBe(true);
    expect(byName.history_version?.getSQLType()).toBe('integer');
    expect(byName.history_period?.notNull).toBe(true);
    expect(byName.history_period?.getSQLType()).toBe('tstzrange');
  });

  it('names the companion history table with the reserved suffix', () => {
    const { historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: {
        id: integer('id').primaryKey(),
        name: varchar('name', { length: 255 }).notNull(),
      },
    });
    expect(getTableConfig(historyTable).name).toBe('widgets_history');
  });

  it('mirrors tracked column nullability onto the history table (not uniformly nullable)', () => {
    const { historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: {
        id: integer('id').primaryKey(),
        name: varchar('name', { length: 255 }).notNull(),
        nickname: varchar('nickname', { length: 100 }),
      },
    });
    const byName = Object.fromEntries(
      getTableConfig(historyTable).columns.map((c) => [c.name, c]),
    );
    expect(byName.name?.notNull).toBe(true);
    expect(byName.nickname?.notNull).toBe(false);
  });

  it('history table mirrors exactly the current tracked columns plus id/history bookkeeping', () => {
    const { historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: {
        id: integer('id').primaryKey(),
        name: varchar('name', { length: 255 }).notNull(),
        nickname: varchar('nickname', { length: 100 }),
      },
    });
    const columnNames = getTableConfig(historyTable)
      .columns.map((c) => c.name)
      .sort();
    expect(columnNames).toEqual(
      [
        'created_at',
        'history_period',
        'history_version',
        'id',
        'name',
        'nickname',
        'updated_at',
      ].sort(),
    );
  });

  it('gives the history table an id column (FK, not primary key) and PK on (id, history_version)', () => {
    const { historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: {
        id: integer('id').primaryKey(),
        name: varchar('name', { length: 255 }).notNull(),
      },
    });
    const config = getTableConfig(historyTable);
    expect(config.primaryKeys).toHaveLength(1);
    const pkColumnNames = config.primaryKeys[0]?.columns.map((c) => c.name);
    expect(pkColumnNames).toEqual(['id', 'history_version']);
  });

  it('registers the table in the history registry', () => {
    historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: {
        id: integer('id').primaryKey(),
        name: varchar('name', { length: 255 }).notNull(),
      },
    });
    expect(historyRegistry).toEqual([
      {
        schemaName: 'history_test_schema',
        tableName: 'widgets',
        historyTableName: 'widgets_history',
      },
    ]);
  });

  it('makes created_at and updated_at timezone-aware timestamps', () => {
    const { table, historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: { id: integer('id').primaryKey() },
    });
    for (const columns of [columnsByName(table), columnsByName(historyTable)]) {
      expect(columns.created_at?.getSQLType()).toBe('timestamp with time zone');
      expect(columns.updated_at?.getSQLType()).toBe('timestamp with time zone');
    }
  });

  it('defaults history_period to an open-ended range starting now', () => {
    const { table } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: { id: integer('id').primaryKey() },
    });
    const defaultSql = defined(columnsByName(table).history_period)
      .default as SQL;
    expect(new PgDialect().sqlToQuery(defaultSql).sql).toBe(
      'tstzrange(now(), null)',
    );
  });

  it('makes the history id column an integer foreign key to the tracked id', () => {
    const { table, historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: { id: integer('id').primaryKey() },
    });
    const idColumn = defined(columnsByName(historyTable).id);
    expect(idColumn.getSQLType()).toBe('integer');
    const foreignKeys = getTableConfig(historyTable).foreignKeys;
    expect(foreignKeys).toHaveLength(1);
    const reference = defined(foreignKeys[0]).reference();
    expect(reference.columns.map((c) => c.name)).toEqual(['id']);
    expect(reference.foreignColumns).toEqual([columnsByName(table).id]);
  });

  it('qualifies schema-scoped enum types in the mirrored history column', () => {
    const kind = testSchema.enum('widget_kind', ['small', 'large']);
    const { historyTable } = historyTrackedTable({
      schema: testSchema,
      name: 'widgets',
      columns: { id: integer('id').primaryKey(), kind: kind('kind').notNull() },
    });
    expect(columnsByName(historyTable).kind?.getSQLType()).toBe(
      '"history_test_schema"."widget_kind"',
    );
  });
});
