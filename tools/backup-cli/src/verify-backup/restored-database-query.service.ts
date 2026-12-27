import { PgClientService } from '@blood-bowl-tracker/production-access';
import { Injectable } from '@nestjs/common';

import { TableRowCounts } from './backup-checks.service';
import { KEY_TABLES } from './key-tables';

/** Ceiling on one sanity-check query against the restored database. */
export const PSQL_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Plain output: no psqlrc, no headers or footers, `|`-separated columns,
 * and a failing statement exits non-zero.
 */
export const PSQL_FLAGS = [
  '--no-psqlrc',
  '--tuples-only',
  '--no-align',
  '--set=ON_ERROR_STOP=1',
] as const;

const ROW_COUNT_LINE = /^([a-z_]+)\|(\d+)$/v;

/** The sanity-check queries run against a freshly restored backup. */
@Injectable()
export class RestoredDatabaseQueryService {
  constructor(private readonly pgClient: PgClientService) {}

  /** Migration names drizzle recorded as applied in the restored backup. */
  async appliedMigrations(databaseUrl: string): Promise<string[]> {
    const stdout = await this.query(
      databaseUrl,
      'SELECT name FROM drizzle.__drizzle_migrations WHERE name IS NOT NULL ORDER BY id;',
    );
    return this.lines(stdout);
  }

  /**
   * The key tables present in `game_data`, in `KEY_TABLES` order. Reading
   * the catalog never fails on a missing schema or table, so this also
   * proves the connection against a database whose schema is damaged.
   * `pg_tables` lists every table regardless of the role's privileges,
   * unlike `information_schema.tables`.
   */
  async existingKeyTables(databaseUrl: string): Promise<string[]> {
    const names = KEY_TABLES.map((table) => `'${table}'`).join(', ');
    const present = new Set(
      this.lines(
        await this.query(
          databaseUrl,
          'SELECT tablename FROM pg_catalog.pg_tables ' +
            `WHERE schemaname = 'game_data' AND tablename IN (${names});`,
        ),
      ),
    );
    return KEY_TABLES.filter((table) => present.has(table));
  }

  /** Row count of each given key table (all of them by default), keyed by bare table name. */
  async keyTableRowCounts(
    databaseUrl: string,
    tables: readonly string[] = KEY_TABLES,
  ): Promise<TableRowCounts> {
    if (tables.length === 0) {
      return {};
    }
    const sql =
      tables
        .map((table) => `SELECT '${table}', count(*) FROM game_data.${table}`)
        .join(' UNION ALL ') + ';';
    const counts: Record<string, number> = {};
    for (const line of this.lines(await this.query(databaseUrl, sql))) {
      const match = ROW_COUNT_LINE.exec(line);
      const table = match?.at(1);
      const count = match?.at(2);
      if (table === undefined || count === undefined) {
        throw new Error(`Unexpected psql output line: ${line}`);
      }
      counts[table] = Number(count);
    }
    return counts;
  }

  private query(databaseUrl: string, sql: string): Promise<string> {
    return this.pgClient.run({
      program: 'psql',
      args: [...PSQL_FLAGS, `--command=${sql}`],
      databaseUrl,
      timeoutMs: PSQL_TIMEOUT_MS,
    });
  }

  private lines(stdout: string): string[] {
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  }
}
