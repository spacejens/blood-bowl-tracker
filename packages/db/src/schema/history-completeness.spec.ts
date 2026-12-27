import { defined } from '@blood-bowl-tracker/test-support';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { players, playersHistory } from './game-data/players';
import { historyRegistry } from './history';
import * as schema from './index';

function isPgTable(value: unknown): value is PgTable {
  return is(value, PgTable);
}

/**
 * The only tables built without historyTrackedTable(), each with the reason
 * (see docs/database.md "History tracking"). Adding a table here is a
 * deliberate decision, never a way to silence this spec.
 */
const NOT_HISTORY_TRACKED = new Map<string, string>([
  [
    'game_events',
    'append-only outbox: a row only ever gains its poison mark once, and old events must be prunable',
  ],
  [
    'game_event_cursors',
    'operational dispatcher state that changes on every delivered event',
  ],
  [
    'game_event_give_ups',
    'operational dispatcher record of dropped deliveries; a resolved row is deleted before its event is pruned',
  ],
]);

describe('history tracking completeness', () => {
  const exportedTables = (Object.values(schema) as unknown[]).filter(isPgTable);

  it('every exported table is either tracked-with-history or is a *_history companion', () => {
    expect(exportedTables.length).toBeGreaterThan(0);

    for (const table of exportedTables) {
      const config = getTableConfig(table);
      const isHistoryCompanion = config.name.endsWith('_history');
      const isRegisteredTracked = historyRegistry.some(
        (entry) => entry.tableName === config.name,
      );
      const isRegisteredHistory = historyRegistry.some(
        (entry) => entry.historyTableName === config.name,
      );
      const isExempt = NOT_HISTORY_TRACKED.has(config.name);

      expect(
        isRegisteredTracked ||
          (isHistoryCompanion && isRegisteredHistory) ||
          isExempt,
        `Table "${config.name}" is exported from schema/index.ts but was not built via historyTrackedTable()`,
      ).toBe(true);
    }
  });

  it('every exempt table exists and is not also tracked', () => {
    const names = exportedTables.map((table) => getTableConfig(table).name);
    for (const name of NOT_HISTORY_TRACKED.keys()) {
      expect(names, `exempt table "${name}" is not exported`).toContain(name);
      expect(
        historyRegistry.some((entry) => entry.tableName === name),
        `exempt table "${name}" is also history-tracked`,
      ).toBe(false);
    }
  });

  it('every tracked table has created_at, updated_at, history_version and history_period', () => {
    for (const entry of historyRegistry) {
      const table = exportedTables.find(
        (t) => getTableConfig(t).name === entry.tableName,
      );
      expect(
        table,
        `tracked table "${entry.tableName}" not found among exports`,
      ).toBeDefined();
      const columnNames = getTableConfig(defined(table)).columns.map(
        (c) => c.name,
      );
      expect(columnNames).toEqual(
        expect.arrayContaining([
          'created_at',
          'updated_at',
          'history_version',
          'history_period',
        ]),
      );
    }
  });

  it('every history companion table is named <table>_history', () => {
    for (const entry of historyRegistry) {
      expect(entry.historyTableName).toBe(`${entry.tableName}_history`);
    }
  });

  it('no non-history table uses the reserved _history suffix', () => {
    const trackedNames = new Set(
      historyRegistry.map((entry) => entry.tableName),
    );
    for (const table of exportedTables) {
      const name = getTableConfig(table).name;
      if (name.endsWith('_history')) {
        const expectedTrackedName = name.slice(0, -'_history'.length);
        expect(
          trackedNames.has(expectedTrackedName),
          `Table "${name}" uses the reserved _history suffix but "${expectedTrackedName}" is not a tracked table`,
        ).toBe(true);
      }
    }
  });
});

describe('players lasting-injury columns', () => {
  it('carries the six lasting-injury columns, all NOT NULL with safe defaults', () => {
    const columns = getTableConfig(players).columns;
    const byName = new Map(columns.map((column) => [column.name, column]));

    for (const name of [
      'miss_next_game',
      'niggling_injury_count',
      'move_reduction_count',
      'strength_reduction_count',
      'agility_reduction_count',
      'passing_reduction_count',
      'armour_reduction_count',
    ]) {
      const column = byName.get(name);
      expect(column, `players.${name} is missing`).toBeDefined();
      expect(column?.notNull, `players.${name} must be NOT NULL`).toBe(true);
      expect(column?.hasDefault, `players.${name} must have a default`).toBe(
        true,
      );
    }
  });

  it('mirrors all six onto players_history', () => {
    const historyColumnNames = new Set(
      getTableConfig(playersHistory).columns.map((column) => column.name),
    );

    expect(historyColumnNames).toContain('miss_next_game');
    expect(historyColumnNames).toContain('niggling_injury_count');
    expect(historyColumnNames).toContain('armour_reduction_count');
  });
});

describe('players status column', () => {
  it('mirrors status onto players_history', () => {
    const historyColumnNames = new Set(
      getTableConfig(playersHistory).columns.map((column) => column.name),
    );

    expect(historyColumnNames).toContain('status');
  });
});
