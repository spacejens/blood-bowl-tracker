import { describe, expect, it } from 'vitest';

import { isoDateSchema } from './iso-date';

const schema = isoDateSchema('bad date');

describe('isoDateSchema', () => {
  it.each(['2024-03-09', '2024-02-29'])('accepts %s', (value) => {
    expect(schema.parse(value)).toBe(value);
  });

  it.each([
    ['another format', '09-03-2024'],
    ['a trailing time', '2024-03-09T00:00'],
    ['a leading character', 'x2024-03-09'],
    ['a month no calendar has', '2020-13-01'],
    ['a day the month does not have', '2021-02-30'],
    ['29 February outside a leap year', '2023-02-29'],
    ['a non-string', 20240309],
  ])('rejects %s, with the given message once', (_name, value) => {
    const issues = schema.safeParse(value).error?.issues;

    expect(issues?.map((issue) => issue.message)).toEqual(['bad date']);
  });
});
