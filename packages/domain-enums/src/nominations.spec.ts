import { describe, expect, it } from 'vitest';

import { NOMINATION_STAGES } from './nominations';

describe('NOMINATION_STAGES', () => {
  it('lists the stages in the order a competition goes through them', () => {
    expect(NOMINATION_STAGES).toEqual([
      'open',
      'grace',
      'voting',
      'revote',
      'awarded',
    ]);
  });
});
