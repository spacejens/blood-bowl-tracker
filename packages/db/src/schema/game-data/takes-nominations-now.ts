import type { SQL } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import type { BuildAliasTable } from 'drizzle-orm/pg-core';

import type { competitionNominations } from './competition-nominations';

/** The `competition_nominations` table, or an `alias()` of it. */
type CompetitionNominationsTable = Pick<
  | typeof competitionNominations
  | BuildAliasTable<typeof competitionNominations, string>,
  'stage' | 'graceEndsAt'
>;

/**
 * Whether a competition takes nominations at this moment: it is open, or in a
 * grace period whose deadline has not passed. The deadline is compared here
 * because the stage only moves on to voting when the next stage check runs. A
 * loose function because it only states what this table's own columns mean
 * (CLAUDE.md "Service vs. loose function", case 6).
 */
export function takesNominationsNow(
  table: CompetitionNominationsTable,
): SQL<boolean> {
  return sql<boolean>`(${table.stage} = 'open' or (${table.stage} = 'grace' and ${table.graceEndsAt} > now()))`;
}
