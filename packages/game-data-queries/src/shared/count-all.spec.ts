import type { Db, PgTable } from '@blood-bowl-tracker/db';
import { describe, expect, it, vi } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { countRows } from './count-all';
import { selectedKeys } from './select-assertions.test-helpers';

describe('countRows', () => {
  it('returns the count from the first row of the count query', async () => {
    const from = vi.fn().mockResolvedValue([{ count: 42 }]);
    const select = vi.fn(() => ({ from }));
    const db = { select } as unknown as Db;
    await expect(countRows(db, mock<PgTable>())).resolves.toBe(42);
    expect(selectedKeys(select)).toEqual(['count']);
    expect(from).toHaveBeenCalledTimes(1);
  });
});
