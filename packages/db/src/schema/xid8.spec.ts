import { getTableConfig, pgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { xid8 } from './xid8';

describe('xid8', () => {
  it('produces a column with SQL type xid8', () => {
    const table = pgTable('t', {
      txId: xid8('tx_id').notNull(),
    });
    const [column] = getTableConfig(table).columns;
    expect(column?.getSQLType()).toBe('xid8');
    expect(column?.notNull).toBe(true);
  });
});
