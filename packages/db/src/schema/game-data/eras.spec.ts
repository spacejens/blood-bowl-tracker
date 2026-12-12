import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { eras } from './eras';

describe('eras end event flag', () => {
  const column = getTableConfig(eras).columns.find(
    (c) => c.name === 'end_event_published',
  );

  it('defaults to not published', () => {
    expect(column?.getSQLType()).toBe('boolean');
    expect(column?.notNull).toBe(true);
    expect(column?.default).toBe(false);
  });
});
