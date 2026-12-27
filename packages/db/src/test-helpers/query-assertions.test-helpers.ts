import type { Table } from 'drizzle-orm';

import { getColumnTable, getTableName } from '../index.js';
import {
  Column,
  is,
  Param,
  PgDialect,
  SQL,
  StringChunk,
} from './drizzle.test-helpers.js';

/**
 * Shared introspection helpers for specs of services that query through drizzle. The service methods
 * build real drizzle-orm condition objects (eq/and/inArray) and pass them to a
 * mocked `.where()` / `.innerJoin()`. These helpers reach into those captured
 * objects so tests assert the exact filter values and join columns, not merely
 * that a method was called. Test-only; excluded from coverage.
 */

/** Recover the literal value drizzle stored inside a `Param`. */
function paramValue(param: Param): string | number {
  return (param as unknown as { value: string | number }).value;
}

/**
 * Retrieve one recorded argument from a `vi.fn()` mock. `firstCallArg(builder.where)`
 * recovers the first `.where()` condition a query builder mock was called with.
 */
export function firstCallArg(
  mockFn: unknown,
  callIndex = 0,
  argIndex = 0,
): unknown {
  const fn = mockFn as { mock: { calls: unknown[][] } };
  const call = fn.mock.calls[callIndex];
  if (call === undefined) {
    throw new Error(`The mock has no recorded call ${callIndex}.`);
  }
  return call[argIndex];
}

/**
 * Recover the literal value(s) passed to `eq()` / `inArray()` from a captured
 * `SQL` condition, so tests assert the exact filter list rather than just that
 * `where()` was called.
 */
export function extractFilterValues(
  condition: unknown,
): string | number | (string | number)[] | undefined {
  if (!is(condition, SQL)) return undefined;
  for (const chunk of condition.queryChunks) {
    if (is(chunk, SQL)) {
      const nested = extractFilterValues(chunk);
      if (nested !== undefined) return nested;
    } else if (is(chunk, Param)) {
      return paramValue(chunk);
    } else if (Array.isArray(chunk)) {
      const values = chunk
        .filter((c): c is Param => is(c, Param))
        .map(paramValue);
      if (values.length > 0) return values;
    }
  }
  return undefined;
}

/**
 * Recover every literal value(s) passed to `eq()` / `inArray()` anywhere in a
 * captured `SQL` condition tree, in encounter order. Unlike `extractFilterValues`
 * (which stops at the first `Param`-bearing chunk it finds — the right choice for
 * a single-clause `where()`), this walks the whole tree, so it's the one to reach
 * a value buried inside an `and(...)` of several clauses — e.g. a type-list
 * `inArray()` combined with an optional `eq(teamEras.eraId, eraId)`. Mirrors how
 * `extractJoinColumns` walks the whole tree for `Column`s rather than stopping
 * at the first one.
 */
export function extractAllFilterValues(condition: unknown): unknown[] {
  const values: unknown[] = [];
  const walk = (node: unknown): void => {
    if (is(node, Param)) {
      values.push(paramValue(node));
    } else if (is(node, SQL)) {
      for (const chunk of node.queryChunks) walk(chunk);
    } else if (Array.isArray(node)) {
      for (const chunk of node) walk(chunk);
    } else if (typeof node === 'number') {
      // A bare numeric literal drizzle did not wrap in a `Param` — e.g. a
      // `.having(sql\`${aggregate} >= ${threshold}\`)` threshold, which lands
      // in `queryChunks` unwrapped. Deliberately narrower than "any
      // primitive": a raw `string`/`boolean` chunk is common SQL-text
      // scaffolding (keywords, operators, an `ilike()` pattern embedded as a
      // string rather than a `Param`) that this helper must not mistake for
      // a filter value.
      values.push(node);
    }
  };
  walk(condition);
  return values;
}

/**
 * Recover the fully-qualified `"table.column"` names a join/filter condition
 * references, in encounter order. Given `eq(teamEras.id, players.teamEraId)`
 * returns `['team_eras.id', 'players.team_era_id']`. Walks the SQL queryChunks
 * for `Column` instances, mirroring how extractFilterValues walks for `Param`s.
 *
 * Uses drizzle's `is()` type guard rather than `instanceof` because the table
 * objects imported from `@blood-bowl-tracker/db` come from that package's
 * compiled CommonJS main entry point, while these primitives come from its
 * ESM `test-helpers` build. Those are two distinct copies of the `Column`
 * class in Node's dual-package hazard sense, so `instanceof Column` silently
 * fails to match real columns. `is()` instead compares a
 * `Symbol.for('drizzle:entityKind')` tag, which is shared across module
 * instances via Node's global symbol registry.
 */
export function extractJoinColumns(condition: unknown): string[] {
  const columns: string[] = [];
  const walk = (node: unknown): void => {
    if (is(node, Column)) {
      // `node` narrows to the ESM `test-helpers` copy of `Column`, but
      // `getColumnTable`/`getTableName` are typed against the CJS copy
      // re-exported from the main entry (see the doc comment above) — a
      // structural-typing artifact of the dual-package split, not a real
      // type mismatch, since both copies describe the same runtime shape.
      const column = node as unknown as Parameters<typeof getColumnTable>[0];
      columns.push(
        `${getTableName(getColumnTable<Table>(column))}.${column.name}`,
      );
    } else if (is(node, SQL)) {
      for (const chunk of node.queryChunks) walk(chunk);
    } else if (Array.isArray(node)) {
      for (const chunk of node) walk(chunk);
    }
  };
  walk(condition);
  return columns;
}

/**
 * Flatten a captured drizzle expression back to its static SQL text, so specs
 * can assert on the parts of a hand-written `sql` template that matter
 * (`lag(`, `over (partition by`, `max(`, `avg(`, `round(`, ` asc` / ` desc`).
 * Interpolated values are omitted — under mockDb they are mock objects, not
 * real columns. Accepts a bare `SQL` or an aliased one (`sql`...`.as('x')`).
 */
export function sqlText(expr: unknown): string {
  const node = is(expr, SQL) ? expr : (expr as { sql?: unknown } | null)?.sql;
  if (!is(node, SQL)) return '';
  // `[value].flat()` accepts `StringChunk.value` whether drizzle-orm types it
  // as a string or as an array of strings.
  return node.queryChunks
    .map((chunk) =>
      is(chunk, StringChunk) ? [chunk.value].flat().join('') : sqlText(chunk),
    )
    .join('');
}

/**
 * Whether any SQL node in `haystack` (a captured `.where()` or join ON
 * condition) renders to the same SQL text as `needle`. Lets a reader's spec
 * assert that it applied a shared condition such as `isPlayed(matches)`,
 * wherever in an `and(...)` it sits. Nodes that cannot render on their own
 * (e.g. ones holding mock objects) are skipped and searched inside.
 */
export function containsCondition(haystack: unknown, needle: SQL): boolean {
  const dialect = new PgDialect();
  const expected = dialect.sqlToQuery(needle).sql;
  const renders = (node: SQL): string | undefined => {
    try {
      return dialect.sqlToQuery(node).sql;
    } catch {
      return undefined;
    }
  };
  const walk = (node: unknown): boolean => {
    if (is(node, SQL)) {
      return renders(node) === expected || node.queryChunks.some(walk);
    }
    return Array.isArray(node) && node.some(walk);
  };
  return walk(haystack);
}
