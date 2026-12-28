import { alias, PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { renderSql } from '../../test-helpers/schema-assertions.test-helpers.js';
import { competitionNominations } from './competition-nominations';
import { takesNominationsNow } from './takes-nominations-now';

describe('takesNominationsNow', () => {
  it('accepts an open competition and one in an unexpired grace period', () => {
    expect(
      renderSql(
        competitionNominations,
        takesNominationsNow(competitionNominations),
      ),
    ).toBe(
      `("stage" = 'open' or ("stage" = 'grace' and "grace_ends_at" > now()))`,
    );
  });

  it('works on an alias of the table', () => {
    const other = alias(competitionNominations, 'other');
    expect(new PgDialect().sqlToQuery(takesNominationsNow(other)).sql).toBe(
      `("other"."stage" = 'open' or ("other"."stage" = 'grace' and "other"."grace_ends_at" > now()))`,
    );
  });
});
