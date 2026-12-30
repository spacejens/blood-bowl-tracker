import { NominationVoteTallyService } from '@blood-bowl-tracker/game-data';
import {
  NominationsQueriesService,
  PlayerContextNamesService,
} from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { TpLinksService } from '../tp-links/tp-links.service';
import { makeTpLinks } from '../tp-links/tp-links-mock.test-helpers';
import { GRIFF_CONTEXT, nominationDetail } from './nomination.test-helpers';
import { NominationBallotContentService } from './nomination-ballot-content.service';
import { NominationTextService } from './nomination-text.service';
import { PlayerRosterUrlsService } from './player-roster-urls.service';

const round = {
  competitionId: 32,
  round: 'revote',
  competitionName: 'Season 32',
} as const;

describe('NominationBallotContentService', () => {
  let service: NominationBallotContentService;
  let tally: MockProxy<NominationVoteTallyService>;
  let nominations: MockProxy<NominationsQueriesService>;
  let playerContext: MockProxy<PlayerContextNamesService>;
  let playerRosterUrls: MockProxy<PlayerRosterUrlsService>;
  let tpLinks: MockProxy<TpLinksService>;

  beforeEach(async () => {
    tally = mock<NominationVoteTallyService>();
    tally.candidates.mockResolvedValue([
      { playerId: 7, playerName: 'Griff' },
      { playerId: 8, playerName: 'Zara' },
    ]);
    nominations = mock<NominationsQueriesService>();
    nominations.listByCompetition.mockResolvedValue([]);
    playerContext = mock<PlayerContextNamesService>();
    playerContext.getPlayerContextNamesByIds.mockResolvedValue(
      new Map([[7, GRIFF_CONTEXT]]),
    );
    playerRosterUrls = mock<PlayerRosterUrlsService>();
    playerRosterUrls.forPlayer.mockResolvedValue([]);
    tpLinks = makeTpLinks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationBallotContentService,
        NominationTextService,
        { provide: NominationVoteTallyService, useValue: tally },
        { provide: NominationsQueriesService, useValue: nominations },
        { provide: PlayerContextNamesService, useValue: playerContext },
        { provide: PlayerRosterUrlsService, useValue: playerRosterUrls },
        { provide: TpLinksService, useValue: tpLinks },
      ],
    }).compile();
    service = moduleRef.get(NominationBallotContentService);
  });

  it('gives each candidate their own nominations, in candidate order', async () => {
    const zaras = nominationDetail({ id: 1, playerId: 8 });
    const first = nominationDetail({ id: 2 });
    const second = nominationDetail({ id: 3 });
    // Player 9 did not tie, so is no candidate in this re-vote.
    const other = nominationDetail({ id: 4, playerId: 9, matchId: 99 });
    nominations.listByCompetition.mockResolvedValue([
      zaras,
      first,
      other,
      second,
    ]);

    await expect(service.read(round)).resolves.toEqual({
      ...round,
      candidates: [
        {
          playerName: 'Griff',
          context: 'Blitzer, Reikland Reavers',
          rosterUrls: [],
          nominations: [first, second],
        },
        {
          playerName: 'Zara',
          context: undefined,
          rosterUrls: [],
          nominations: [zaras],
        },
      ],
    });
    expect(tally.candidates).toHaveBeenCalledWith(32, 'revote');
    expect(playerContext.getPlayerContextNamesByIds).toHaveBeenCalledWith([
      7, 8,
    ]);
    expect(tpLinks.matchLink).not.toHaveBeenCalled();
  });

  it("adds each candidate's rosters and each nomination's match", async () => {
    nominations.listByCompetition.mockResolvedValue([
      nominationDetail({ id: 1, matchId: 9 }),
      nominationDetail({ id: 2 }),
      nominationDetail({ id: 3, playerId: 8, matchId: 10 }),
    ]);
    playerRosterUrls.forPlayer
      .mockResolvedValueOnce(['griff-a', 'griff-b'])
      .mockResolvedValueOnce(['zara']);
    tpLinks.matchLink
      .mockResolvedValueOnce('match-9')
      .mockResolvedValueOnce('match-10');

    const { candidates } = await service.read(round);

    expect(candidates.map((candidate) => candidate.rosterUrls)).toEqual([
      ['griff-a', 'griff-b'],
      ['zara'],
    ]);
    expect(
      candidates.map((candidate) =>
        candidate.nominations.map((nomination) => nomination.matchUrl),
      ),
    ).toEqual([['match-9', undefined], ['match-10']]);
    expect(playerRosterUrls.forPlayer.mock.calls).toEqual([[7], [8]]);
    expect(tpLinks.matchLink.mock.calls).toEqual([
      [9, 32],
      [10, 32],
    ]);
  });

  it.each(['match-9', undefined])(
    'looks up a match once for all its nominations (%s)',
    async (url) => {
      nominations.listByCompetition.mockResolvedValue([
        nominationDetail({ id: 1, matchId: 9 }),
        nominationDetail({ id: 2, matchId: 9 }),
        nominationDetail({ id: 3, playerId: 8, matchId: 9 }),
      ]);
      tpLinks.matchLink.mockResolvedValue(url);

      const { candidates } = await service.read(round);

      expect(
        candidates
          .flatMap((candidate) => candidate.nominations)
          .map((nomination) => nomination.matchUrl),
      ).toEqual([url, url, url]);
      expect(tpLinks.matchLink).toHaveBeenCalledTimes(1);
    },
  );

  it('looks links up one at a time', async () => {
    nominations.listByCompetition.mockResolvedValue([
      nominationDetail({ id: 1, matchId: 9 }),
      nominationDetail({ id: 2, playerId: 8, matchId: 10 }),
    ]);
    let running = 0;
    let mostAtOnce = 0;
    const lookup = async (): Promise<void> => {
      running += 1;
      mostAtOnce = Math.max(mostAtOnce, running);
      await Promise.resolve();
      running -= 1;
    };
    playerRosterUrls.forPlayer.mockImplementation(async () => {
      await lookup();
      return [];
    });
    tpLinks.matchLink.mockImplementation(async () => {
      await lookup();
      return undefined;
    });

    await service.read(round);

    expect(playerRosterUrls.forPlayer).toHaveBeenCalledTimes(2);
    expect(tpLinks.matchLink).toHaveBeenCalledTimes(2);
    expect(mostAtOnce).toBe(1);
  });
});
