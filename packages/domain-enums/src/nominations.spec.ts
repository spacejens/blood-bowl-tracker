import { describe, expect, it } from 'vitest';

import { NOMINATION_STAGES, NOMINATION_VOTE_ROUNDS } from './nominations';

describe('NOMINATION_STAGES', () => {
  it('lists the stages in the order a competition goes through them', () => {
    expect(NOMINATION_STAGES).toEqual([
      'open',
      'grace',
      'voting',
      'revote',
      'awarded',
      'unawarded',
    ]);
  });
});

describe('NOMINATION_VOTE_ROUNDS', () => {
  it('names the rounds after the stages they are held in', () => {
    expect(NOMINATION_VOTE_ROUNDS).toEqual(['voting', 'revote']);
    expect(NOMINATION_STAGES).toEqual(
      expect.arrayContaining([...NOMINATION_VOTE_ROUNDS]),
    );
  });
});
