import type { PgColumn } from '@blood-bowl-tracker/db';

/**
 * A not-null column holding numbers, such as an external-id join table's owner
 * id or external system id.
 *
 * The bare `PgColumn` leaves the column's data type open, so a select of it
 * yields no usable row type. Stating the data type lets the compiler both
 * reject a column of the wrong kind and infer the selected rows exactly.
 */
export type NumberIdColumn = PgColumn & { _: { data: number; notNull: true } };

/** As `NumberIdColumn`, for a not-null column holding strings. */
export type StringIdColumn = PgColumn & { _: { data: string; notNull: true } };
