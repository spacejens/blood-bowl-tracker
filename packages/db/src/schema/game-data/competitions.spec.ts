import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { competitions, competitionsHistory } from './competitions';

describe('competitions', () => {
  const column = (name: string) =>
    getTableConfig(competitions).columns.find((c) => c.name === name);

  it.each(['name', 'type', 'era_id', 'competition_group_id'])(
    'requires %s',
    (name) => {
      expect(column(name)?.notNull).toBe(true);
    },
  );

  it.each(['start_date', 'end_date', 'playoff_places'])(
    'leaves %s nullable',
    (name) => {
      expect(column(name)?.notNull).toBe(false);
    },
  );

  it('leaves start_date nullable in the history table too', () => {
    const historyColumn = getTableConfig(competitionsHistory).columns.find(
      (c) => c.name === 'start_date',
    );
    expect(historyColumn?.notNull).toBe(false);
  });
});
