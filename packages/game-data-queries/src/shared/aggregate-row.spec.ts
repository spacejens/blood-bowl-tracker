import { describe, expect, it } from 'vitest';

import { aggregateRow } from './aggregate-row';

describe('aggregateRow', () => {
  it('returns the row of the query', () => {
    expect(aggregateRow([{ count: 0 }])).toEqual({ count: 0 });
  });

  it('throws when the query returned no row', () => {
    expect(() => aggregateRow([])).toThrow(
      'An aggregate query returned no row.',
    );
  });
});
