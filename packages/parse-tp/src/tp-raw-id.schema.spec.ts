import { describe, expect, it } from 'vitest';

import { TpRawIdSchema } from './tp-raw-id.schema';

describe('TpRawIdSchema', () => {
  it.each([
    ['a positive integer', 163386],
    ['a numeric string', '163386'],
    ['a hyphenated UUID', 'bdc37d92-e867-4968-b3aa-ced1ff984414'],
    ['an upper-case UUID', 'BDC37D92-E867-4968-B3AA-CED1FF984414'],
    ['a UUID as 32 bare hex digits', 'bdc37d92e8674968b3aaced1ff984414'],
    ['32 upper-case bare hex digits', 'BDC37D92E8674968B3AACED1FF984414'],
  ])('accepts %s', (_label, id) => {
    expect(TpRawIdSchema.safeParse(id).success).toBe(true);
  });

  it.each([
    ['zero', 0],
    ['a negative integer', -1],
    ['a fraction', 1.5],
    ['an empty string', ''],
    ['whitespace', ' '],
    ['a padded numeric string', ' 163386'],
    ['a numeric string with a leading zero', '012'],
    ['a word', 'ABC'],
    ['a UUID missing a group', 'bdc37d92-e867-4968-b3aa'],
    ['31 hex digits', 'bdc37d92e8674968b3aaced1ff98441'],
    ['a UUID with a non-hex digit', 'gdc37d92-e867-4968-b3aa-ced1ff984414'],
  ])('rejects %s', (_label, id) => {
    expect(TpRawIdSchema.safeParse(id).success).toBe(false);
  });
});
