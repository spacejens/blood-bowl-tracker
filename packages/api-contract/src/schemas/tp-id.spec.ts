import { describe, expect, it } from 'vitest';

import { TpIdSchema } from './tp-id';

describe('TpIdSchema', () => {
  it.each([['163386'], ['bdc37d92-e867-4968-b3aa-ced1ff984414']])(
    'accepts %s',
    (id) => {
      expect(TpIdSchema.parse(id)).toBe(id);
    },
  );

  it('rejects an empty string and a number', () => {
    expect(TpIdSchema.safeParse('').success).toBe(false);
    expect(TpIdSchema.safeParse(163386).success).toBe(false);
  });
});
