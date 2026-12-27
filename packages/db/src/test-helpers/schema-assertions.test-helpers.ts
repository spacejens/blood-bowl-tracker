import type { SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { expect } from 'vitest';

import { PgDialect } from './drizzle.test-helpers.js';

export interface UniqueConstraintExpectation {
  name: string;
  columns: string[];
}

/**
 * Renders a check or index-predicate condition of `table` to Postgres SQL,
 * dropping the `"schema"."table".` qualifier drizzle puts in front of each
 * column and collapsing whitespace, so a spec can assert on the bare text.
 */
export function renderSql(table: PgTable, condition: SQL | undefined): string {
  if (condition === undefined) {
    throw new Error('Expected a SQL condition, but got undefined.');
  }
  const { schema, name } = getTableConfig(table);
  const qualifier = schema ? `"${schema}"."${name}".` : `"${name}".`;
  return new PgDialect()
    .sqlToQuery(condition)
    .sql.replaceAll(qualifier, '')
    .replace(/\s+/gv, ' ');
}

/** Renders the named check constraint of `table` via {@link renderSql}. */
export function checkSql(table: PgTable, checkName: string): string {
  const check = getTableConfig(table).checks.find((c) => c.name === checkName);
  if (check === undefined) {
    throw new Error(`Expected a check constraint named "${checkName}".`);
  }
  return renderSql(table, check.value);
}

/** Asserts `table` has exactly one unique constraint, with this name and columns. */
export function expectUniqueConstraint(
  table: PgTable,
  expected: UniqueConstraintExpectation,
): void {
  const { uniqueConstraints } = getTableConfig(table);
  expect(uniqueConstraints).toHaveLength(1);
  const constraint = uniqueConstraints[0];
  expect(constraint?.name).toBe(expected.name);
  expect(constraint?.columns.map((c) => c.name)).toEqual(expected.columns);
}
