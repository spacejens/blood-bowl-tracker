import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';

import { noRawMatchesTable } from './no-raw-matches-table';

const ruleTester = new RuleTester({
  languageOptions: { parser: tseslint.parser },
});

const MESSAGE =
  'Read the matches table through isPlayed(matches), isUpcoming(matches) or isUnplayed(matches) from @blood-bowl-tracker/db in the same function: a match not played yet has no result, so a query without the filter counts it as played.';

const IMPORTS =
  "import { matches, isPlayed, isUpcoming, isUnplayed, playedAtOf, eq, and } from '@blood-bowl-tracker/db';";

describe('no-raw-matches-table', () => {
  ruleTester.run('no-raw-matches-table', noRawMatchesTable, {
    valid: [
      // A type parameter named like the import is not a table read.
      {
        code: `${IMPORTS} function identity<matches>(value: matches) { return value; }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // from(matches) with isPlayed in the same method.
      {
        code: `${IMPORTS} class S { q() { return db.select().from(matches).where(and(isPlayed(matches), eq(matches.id, 1))); } }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // An inner join with isUpcoming in the same arrow function.
      {
        code: `${IMPORTS} const q = () => db.select().from(t).innerJoin(matches, eq(matches.id, t.matchId)).where(isUpcoming(matches));`,
        filename: 'packages/x/src/s.service.ts',
      },
      // isUnplayed, which includes removed matches, is a filter too.
      {
        code: `${IMPORTS} function q() { return db.select().from(matches).where(isUnplayed(matches)); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // The filter may sit in the ON clause of a left join.
      {
        code: `${IMPORTS} function q() { return db.select().from(c).leftJoin(matches, and(eq(matches.competitionId, c.id), isPlayed(matches))); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // The filter built in a local variable of the same function.
      {
        code: `${IMPORTS} function q() { const played = isPlayed(matches); return db.select().from(matches).where(played); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // Renamed import of matches.
      {
        code: "import { matches as m, isPlayed } from '@blood-bowl-tracker/db'; function q() { return db.select().from(m).where(isPlayed(m)); }",
        filename: 'packages/x/src/s.service.ts',
      },
      // Writes are not reads.
      {
        code: `${IMPORTS} function w() { db.insert(matches).values({}); db.update(matches).set({}); db.delete(matches); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // playedAtOf takes the table but reads nothing by itself.
      {
        code: `${IMPORTS} function q() { return db.select({ p: playedAtOf(matches) }).from(matches).where(isPlayed(matches)); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // A matches binding from somewhere else is not the table.
      {
        code: "import { matches } from './fixtures'; function q() { return db.select().from(matches); }",
        filename: 'packages/x/src/s.service.ts',
      },
      // A parameter that shadows the imported name is not the table.
      {
        code: `${IMPORTS} function q(matches) { return matches.length + count(matches); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // A local namespace that shadows the import is not the db package.
      {
        code: "import * as db from '@blood-bowl-tracker/db'; function q(db) { return db.select().from(db.matches); }",
        filename: 'packages/x/src/s.service.ts',
      },
      // The right side of a qualified type name is not a value reference.
      {
        code: `${IMPORTS} type T = typeof schema.matches;`,
        filename: 'packages/x/src/s.service.ts',
      },
      // Allow-listed writer service.
      {
        code: `${IMPORTS} function q() { return db.select().from(matches); }`,
        filename: '/repo/packages/game-data/src/matches/matches.service.ts',
        options: [
          { allow: ['packages/game-data/src/matches/matches.service.ts'] },
        ],
      },
      // Windows separators are normalized before matching the allow-list.
      {
        code: `${IMPORTS} function q() { return db.select().from(matches); }`,
        filename:
          'C:\\repo\\packages\\game-data\\src\\matches\\matches.service.ts',
        options: [
          { allow: ['packages/game-data/src/matches/matches.service.ts'] },
        ],
      },
      // Namespace import is tracked like named imports.
      {
        code: "import * as db from '@blood-bowl-tracker/db'; function q(x) { return x.select().from(db.matches).where(db.isPlayed(db.matches)); }",
        filename: 'packages/x/src/s.service.ts',
      },
      // A renamed isPlayed import still counts as the filter.
      {
        code: "import { matches, isPlayed as played } from '@blood-bowl-tracker/db'; function q() { return db.select().from(matches).where(played(matches)); }",
        filename: 'packages/x/src/s.service.ts',
      },
      // Relational query with the filter in the same function.
      {
        code: `${IMPORTS} function q() { return db.query.matches.findMany({ where: isPlayed(matches) }); }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // Type-only reference to the table.
      {
        code: `${IMPORTS} type T = typeof matches;`,
        filename: 'packages/x/src/s.service.ts',
      },
      // A local type alias reusing the name is not a read of the table.
      {
        code: `${IMPORTS} function q() { type matches = unknown; const x: matches = 1; return x; }`,
        filename: 'packages/x/src/s.service.ts',
      },
      // A TS wrapper around a column access or filter argument is fine.
      {
        code: `${IMPORTS} function q() { return db.select().from(matches).where(and(isPlayed(matches as never), eq(matches!.id, 1))); }`,
        filename: 'packages/x/src/s.service.ts',
      },
    ],
    invalid: [
      // A type-only declaration of the same name does not hide the runtime import.
      {
        code: `${IMPORTS} function q() { type matches = unknown; return db.select().from(matches); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} function q() { interface matches { id: number } return db.select().from(matches); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // from(matches) without any filter.
      {
        code: `${IMPORTS} function q() { return db.select().from(matches).where(eq(matches.id, 1)); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // innerJoin without a filter.
      {
        code: `${IMPORTS} function q() { return db.select().from(t).innerJoin(matches, eq(matches.id, t.matchId)); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // The filter in a different function does not count.
      {
        code: `${IMPORTS} function f() { return isPlayed(matches); } function q() { return db.select().from(matches).where(f()); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // isPlayed on something other than matches does not count.
      {
        code: `${IMPORTS} function q(other) { return db.select().from(matches).where(isPlayed(other)); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Passing the table to a generic helper (e.g. countRows) is a raw read.
      {
        code: `${IMPORTS} function q() { return countRows(db, matches); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Renamed import without a filter.
      {
        code: "import { matches as m } from '@blood-bowl-tracker/db'; function q() { return db.select().from(m); }",
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Top-level query (no enclosing function) without a filter.
      {
        code: `${IMPORTS} export const q = db.select().from(matches);`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Not on the allow-list.
      {
        code: `${IMPORTS} function q() { return db.select().from(matches); }`,
        filename: 'packages/game-data/src/teams/teams.service.ts',
        options: [
          { allow: ['packages/game-data/src/matches/matches.service.ts'] },
        ],
        errors: [{ message: MESSAGE }],
      },
      // Namespace import without a filter.
      {
        code: "import * as db from '@blood-bowl-tracker/db'; function q(x) { return x.select().from(db.matches); }",
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Relational query without a filter.
      {
        code: `${IMPORTS} function q() { return db.query.matches.findMany(); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} class S { q() { return this.db.query.matches.findFirst(); } }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Non-call references to the table.
      {
        code: `${IMPORTS} const tables = [matches];`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} const o = { table: matches };`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} const o = { matches };`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} const r = new Repo(matches);`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} const a = [...matches];`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} const m = matches;`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      {
        code: `${IMPORTS} const m = matches as unknown as X; const n = matches!; const o = matches satisfies X;`,
        filename: 'packages/x/src/s.service.ts',
        errors: [
          { message: MESSAGE },
          { message: MESSAGE },
          { message: MESSAGE },
        ],
      },
      {
        code: `${IMPORTS} function q() { return db.select().from(alias(matches, 'm')); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // A filter in a nested function does not count for the outer one.
      {
        code: `${IMPORTS} function q() { const f = () => isPlayed(matches); return db.select().from(matches).where(f()); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // A parameter named isPlayed is not the db helper, so it filters nothing.
      {
        code: `${IMPORTS} function q(isPlayed) { isPlayed(matches); return db.select().from(matches); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }, { message: MESSAGE }],
      },
      // Nor does an outer function's filter cover a read in a nested function.
      {
        code: `${IMPORTS} function q() { const played = isPlayed(matches); const f = () => db.select().from(matches); return f(); }`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
      // Nor does a top-level filter inside a function for a top-level read.
      {
        code: `${IMPORTS} const f = () => isPlayed(matches); export const q = db.select().from(matches).where(f());`,
        filename: 'packages/x/src/s.service.ts',
        errors: [{ message: MESSAGE }],
      },
    ],
  });
});
