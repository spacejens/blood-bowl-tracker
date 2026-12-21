import { RuleTester } from 'eslint';

import { noRawMatchesTable } from './no-raw-matches-table';

const ruleTester = new RuleTester();

const MESSAGE =
  'Read the matches table through isPlayed(matches) or isUpcoming(matches) from @blood-bowl-tracker/db in the same function: an upcoming match has no result yet, so a query without the filter counts it as played.';

const IMPORTS =
  "import { matches, isPlayed, isUpcoming, playedAtOf, eq, and } from '@blood-bowl-tracker/db';";

describe('no-raw-matches-table', () => {
  ruleTester.run('no-raw-matches-table', noRawMatchesTable, {
    valid: [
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
    ],
    invalid: [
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
    ],
  });
});
