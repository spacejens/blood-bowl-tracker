import { describe, expect, it } from 'vitest';

import { ExternalSystemSchema } from './external-system';

describe('ExternalSystemSchema', () => {
  it('keeps every field and coerces createdAt', () => {
    expect(
      ExternalSystemSchema.parse({
        id: 1,
        name: 'BBL',
        category: 'imported_data_source',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    ).toEqual({
      id: 1,
      name: 'BBL',
      category: 'imported_data_source',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
  });
});
