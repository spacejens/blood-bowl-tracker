import { describe, expect, it } from 'vitest';

import { ImportResultSchema } from './import-result';

describe('ImportResultSchema', () => {
  it('accepts a result carrying free-form error items', () => {
    expect(
      ImportResultSchema.safeParse({
        success: false,
        imported: 1,
        errors: [{ item: { rosterId: 7 }, message: 'boom' }],
      }).success,
    ).toBe(true);
  });

  it('rejects a result with a non-integer imported count', () => {
    expect(
      ImportResultSchema.safeParse({ success: true, imported: 1.5, errors: [] })
        .success,
    ).toBe(false);
  });

  it('rejects an error without a message', () => {
    expect(
      ImportResultSchema.safeParse({
        success: false,
        imported: 0,
        errors: [{ item: 1 }],
      }).success,
    ).toBe(false);
  });

  it('accepts an error without a kind, leaving the kind absent', () => {
    const parsed = ImportResultSchema.parse({
      success: false,
      imported: 0,
      errors: [{ item: 1, message: 'boom' }],
    });
    expect(parsed.errors[0]).toEqual({ item: 1, message: 'boom' });
  });

  it.each(['data', 'transport', 'warning'])(
    'accepts an error of kind %s and keeps it',
    (kind) => {
      const parsed = ImportResultSchema.parse({
        success: false,
        imported: 0,
        errors: [{ item: 1, message: 'boom', kind }],
      });
      expect(parsed.errors[0]?.kind).toBe(kind);
    },
  );

  it('rejects an error of an unknown kind', () => {
    expect(
      ImportResultSchema.safeParse({
        success: false,
        imported: 0,
        errors: [{ item: 1, message: 'boom', kind: 'fatal' }],
      }).success,
    ).toBe(false);
  });
});
