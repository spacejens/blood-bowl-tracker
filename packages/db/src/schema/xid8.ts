import { customType } from 'drizzle-orm/pg-core';

/**
 * A Postgres `xid8` (64-bit transaction id), which drizzle has no built-in
 * column for. The driver returns it as a decimal string, and values are
 * passed back as strings too; compare them in SQL, never as JavaScript
 * strings, because string order is not numeric order.
 */
export const xid8 = customType<{ data: string }>({
  dataType() {
    return 'xid8';
  },
});
