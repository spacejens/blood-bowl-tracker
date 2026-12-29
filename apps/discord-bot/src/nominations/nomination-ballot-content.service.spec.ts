import { NominationVoteTallyService } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { mock } from 'vitest-mock-extended';

import { GRIFF_CONTEXT, nominationDetail } from './nomination.test-helpers';
import { NominationBallotContentService } from './nomination-ballot-content.service';
import { NominationTextService } from './nomination-text.service';

describe('NominationBallotContentService', () => {
  it('gives each candidate their own nominations, in candidate order', async () => {
    const tally = mock<NominationVoteTallyService>();
    tally.candidates.mockResolvedValue([
      { playerId: 7, playerName: 'Griff' },
      { playerId: 8, playerName: 'Zara' },
    ]);
    const nominations = mock<NominationsQueriesService>();
    const zaras = nominationDetail({ id: 1, playerId: 8 });
    const first = nominationDetail({ id: 2 });
    const second = nominationDetail({ id: 3 });
    // Player 9 did not tie, so is no candidate in this re-vote.
    const other = nominationDetail({ id: 4, playerId: 9 });
    nominations.listByCompetition.mockResolvedValue([
      zaras,
      first,
      other,
      second,
    ]);
    const playerContext = mock<PlayerContextNamesService>();
    playerContext.getPlayerContextNamesByIds.mockResolvedValue(
      new Map([[7, GRIFF_CONTEXT]]),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationBallotContentService,
        NominationTextService,
        { provide: NominationVoteTallyService, useValue: tally },
        { provide: NominationsQueriesService, useValue: nominations },
        { provide: PlayerContextNamesService, useValue: playerContext },
      ],
    }).compile();
    const round = {
      competitionId: 32,
      round: 'revote',
      competitionName: 'Season 32',
    } as const;

    await expect(
      moduleRef.get(NominationBallotContentService).read(round),
    ).resolves.toEqual({
      ...round,
      candidates: [
        {
          playerName: 'Griff',
          context: 'Blitzer, Reikland Reavers',
          nominations: [first, second],
        },
        { playerName: 'Zara', context: undefined, nominations: [zaras] },
      ],
    });
    expect(tally.candidates).toHaveBeenCalledWith(32, 'revote');
    expect(playerContext.getPlayerContextNamesByIds).toHaveBeenCalledWith([
      7, 8,
    ]);
  });
});
