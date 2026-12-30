import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { OptionIdService } from '../slash-commands/option-id.service';
import {
  VOTE_OPEN_CUSTOM_ID_PREFIX,
  VOTE_PAGE_CUSTOM_ID_PREFIX,
  VOTE_PICK_CUSTOM_ID_PREFIX,
} from './nomination-vote-custom-ids';
import { NominationVoteIdsService } from './nomination-vote-ids.service';

describe('NominationVoteIdsService', () => {
  let ids: NominationVoteIdsService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [NominationVoteIdsService, OptionIdService],
    }).compile();
    ids = moduleRef.get(NominationVoteIdsService);
  });

  it('reads back what it writes', () => {
    const round = { competitionId: 32, round: 'revote' } as const;

    expect(ids.page(round, 2)).toBe('nomination-vote:page:32:revote:2');
    expect(ids.menu(round, 5)).toBe('nomination-vote:pick:32:revote:5');
    expect(ids.parse(ids.page(round, 2), VOTE_PAGE_CUSTOM_ID_PREFIX)).toEqual({
      round,
      number: 2,
    });
    expect(ids.parse(ids.menu(round, 5), VOTE_PICK_CUSTOM_ID_PREFIX)).toEqual({
      round,
      number: 5,
    });
  });

  it('reads the Vote button, which has no number', () => {
    expect(
      ids.parse('nomination-vote:open:32:voting', VOTE_OPEN_CUSTOM_ID_PREFIX),
    ).toEqual({
      round: { competitionId: 32, round: 'voting' },
      number: undefined,
    });
  });

  it.each(['x:voting', '32:awarded', '32', ''])(
    'reads nothing from %j',
    (rest) => {
      expect(
        ids.parse(
          `${VOTE_OPEN_CUSTOM_ID_PREFIX}${rest}`,
          VOTE_OPEN_CUSTOM_ID_PREFIX,
        ),
      ).toBeUndefined();
    },
  );
});
