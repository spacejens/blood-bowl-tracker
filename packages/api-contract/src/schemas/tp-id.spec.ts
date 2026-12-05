import { describe, expect, it } from 'vitest';

import { TpIdSchema } from './tp-id';

describe('TpIdSchema', () => {
  it.each([['1'], ['163386'], ['bdc37d92-e867-4968-b3aa-ced1ff984414']])(
    'accepts %s',
    (id) => {
      expect(TpIdSchema.parse(id)).toBe(id);
    },
  );

  it.each([
    ['an empty string', ''],
    ['zero', '0'],
    ['a leading zero', '0163386'],
    ['surrounding whitespace', ' 163386 '],
    ['an upper-case UUID', 'BDC37D92-E867-4968-B3AA-CED1FF984414'],
    ['a hyphenless UUID', 'bdc37d92e8674968b3aaced1ff984414'],
    ['a UUID with whitespace', ' bdc37d92-e867-4968-b3aa-ced1ff984414'],
    ['a negative number', '-163386'],
    ['a word', 'abc'],
  ])('rejects %s', (_label, id) => {
    expect(TpIdSchema.safeParse(id).success).toBe(false);
  });

  it('rejects a number', () => {
    expect(TpIdSchema.safeParse(163386).success).toBe(false);
  });
});
