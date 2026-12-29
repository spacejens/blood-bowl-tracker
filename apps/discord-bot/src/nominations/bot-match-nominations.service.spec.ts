import { BotIdentityService } from '@blood-bowl-tracker/discord-client';
import { MatchesService } from '@blood-bowl-tracker/game-data';
import type { PlayerMatchFeats } from '@blood-bowl-tracker/game-data-queries';
import { MatchFeatsService } from '@blood-bowl-tracker/game-data-queries';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BotMatchNominationsService } from './bot-match-nominations.service';
import { BotNominationFailureReporterService } from './bot-nomination-failure-reporter.service';
import { BotNominationReasonService } from './bot-nomination-reason.service';
import { NominationPostsService } from './nomination-posts.service';
import { NominationTextService } from './nomination-text.service';

const GRIFF: PlayerMatchFeats = {
  playerId: 21,
  feats: [{ kind: 'touchdowns', count: 4 }],
};
const VARAG: PlayerMatchFeats = {
  playerId: 22,
  feats: [
    { kind: 'kills', count: 2 },
    { kind: 'star_slayer', victimName: 'Morg' },
  ],
};

const SETTLED = { keepMarkWhenClosed: false };

describe('BotMatchNominationsService', () => {
  let service: BotMatchNominationsService;
  let feats: MockProxy<MatchFeatsService>;
  let matches: MockProxy<MatchesService>;
  let posts: MockProxy<NominationPostsService>;
  let identity: MockProxy<BotIdentityService>;
  let errorLog: MockProxy<ErrorLogService>;
  let failures: MockProxy<BotNominationFailureReporterService>;
  let steps: string[];

  beforeEach(async () => {
    steps = [];
    feats = mock<MatchFeatsService>();
    feats.findByMatch.mockResolvedValue({
      competitionId: 5,
      players: [GRIFF, VARAG],
    });
    matches = mock<MatchesService>();
    matches.clearAwaitsBotNominations.mockImplementation(async (matchId) => {
      await Promise.resolve();
      steps.push(`clear ${matchId}`);
    });
    posts = mock<NominationPostsService>();
    posts.nominate.mockImplementation(async ({ matchId, playerId }) => {
      await Promise.resolve();
      steps.push(`nominate ${playerId} for ${String(matchId)}`);
      return { outcome: 'created', nominationId: 1, channel: 'updated' };
    });
    identity = mock<BotIdentityService>();
    identity.userId.mockReturnValue('999');
    errorLog = mock<ErrorLogService>();
    failures = mock<BotNominationFailureReporterService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        BotMatchNominationsService,
        BotNominationReasonService,
        NominationTextService,
        { provide: MatchFeatsService, useValue: feats },
        { provide: MatchesService, useValue: matches },
        { provide: NominationPostsService, useValue: posts },
        { provide: BotIdentityService, useValue: identity },
        { provide: ErrorLogService, useValue: errorLog },
        { provide: BotNominationFailureReporterService, useValue: failures },
      ],
    }).compile();
    service = moduleRef.get(BotMatchNominationsService);
  });

  it('nominates each player in its own name, then clears the mark', async () => {
    await service.nominateFrom([7], SETTLED);

    expect(feats.findByMatch).toHaveBeenCalledWith(7);
    expect(posts.nominate.mock.calls).toEqual([
      [
        {
          competitionId: 5,
          playerId: 21,
          matchId: 7,
          reason: 'Scored 4 touchdowns.',
          nominatorDiscordUserId: '999',
          byBot: true,
        },
      ],
      [
        {
          competitionId: 5,
          playerId: 22,
          matchId: 7,
          reason: 'Killed 2 opponents; killed star player Morg.',
          nominatorDiscordUserId: '999',
          byBot: true,
        },
      ],
    ]);
    expect(steps).toEqual([
      'nominate 21 for 7',
      'nominate 22 for 7',
      'clear 7',
    ]);
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(failures.report).not.toHaveBeenCalled();
  });

  it('finishes each match before the next, in the given order', async () => {
    feats.findByMatch.mockImplementation((matchId) => {
      steps.push(`read ${matchId}`);
      return Promise.resolve({ competitionId: 5, players: [GRIFF] });
    });

    await service.nominateFrom([8, 7], SETTLED);

    expect(steps).toEqual([
      'read 8',
      'nominate 21 for 8',
      'clear 8',
      'read 7',
      'nominate 21 for 7',
      'clear 7',
    ]);
  });

  it('nominates nobody else of a match whose competition is closed, and clears the mark', async () => {
    posts.nominate.mockResolvedValue({ outcome: 'closed' });

    await service.nominateFrom([7], SETTLED);

    expect(posts.nominate).toHaveBeenCalledTimes(1);
    expect(steps).toEqual(['clear 7']);
  });

  it('reports a match whose nominations closed partway through', async () => {
    posts.nominate.mockResolvedValueOnce({
      outcome: 'created',
      nominationId: 1,
      channel: 'updated',
    });
    posts.nominate.mockResolvedValueOnce({ outcome: 'closed' });

    await service.nominateFrom([7], SETTLED);

    expect(steps).toEqual(['clear 7']);
    expect(failures.report.mock.calls).toEqual([
      [
        'Nominations closed while the bot was nominating from match 7, so some of its players were not nominated.',
      ],
    ]);
  });

  it('reports nothing for a match of a competition that takes no nominations', async () => {
    posts.nominate.mockResolvedValue({ outcome: 'closed' });

    await service.nominateFrom([7], SETTLED);

    expect(failures.report).not.toHaveBeenCalled();
  });

  it('keeps the mark of a closed match when asked to', async () => {
    posts.nominate.mockResolvedValue({ outcome: 'closed' });

    await service.nominateFrom([7], { keepMarkWhenClosed: true });

    expect(posts.nominate).toHaveBeenCalledTimes(1);
    expect(steps).toEqual([]);
    expect(errorLog.logError).not.toHaveBeenCalled();
    expect(failures.report.mock.calls).toEqual([
      [
        'The bot could not nominate from match 7: opening its competition failed. It is tried again when the match is imported live again.',
      ],
    ]);
  });

  it('clears the mark of a match that is not closed, also when asked to keep closed ones', async () => {
    await service.nominateFrom([7], { keepMarkWhenClosed: true });

    expect(steps).toEqual([
      'nominate 21 for 7',
      'nominate 22 for 7',
      'clear 7',
    ]);
  });

  it('goes on with the next player when one was nominated already', async () => {
    posts.nominate.mockResolvedValueOnce({ outcome: 'duplicate' });

    await service.nominateFrom([7], SETTLED);

    expect(steps).toEqual(['nominate 22 for 7', 'clear 7']);
  });

  it('clears the mark when a nomination could not be posted', async () => {
    posts.nominate.mockResolvedValue({
      outcome: 'created',
      nominationId: 1,
      channel: 'failed',
    });

    await service.nominateFrom([7], SETTLED);

    expect(posts.nominate).toHaveBeenCalledTimes(2);
    expect(steps).toEqual(['clear 7']);
    expect(failures.report.mock.calls).toEqual(
      [1, 1].map((id) => [
        `The bot stored nomination ${id} for match 7 but could not post it. The post is not retried.`,
      ]),
    );
  });

  it.each([
    ['nobody did anything rare', { competitionId: 5, players: [] }],
    ['the match is not played', undefined],
  ])('only clears the mark when %s', async (_, found) => {
    feats.findByMatch.mockResolvedValue(found);

    await service.nominateFrom([7], SETTLED);

    expect(posts.nominate).not.toHaveBeenCalled();
    expect(steps).toEqual(['clear 7']);
  });

  it.each([
    {
      step: 'reading the feats',
      fail: (error: Error) => feats.findByMatch.mockRejectedValueOnce(error),
      cleared: [8],
    },
    {
      step: 'nominating',
      fail: (error: Error) => posts.nominate.mockRejectedValueOnce(error),
      cleared: [8],
    },
    {
      step: "finding the bot's user id",
      fail: (error: Error) =>
        identity.userId.mockImplementationOnce(() => {
          throw error;
        }),
      cleared: [8],
    },
    {
      step: 'clearing the mark',
      fail: (error: Error) =>
        matches.clearAwaitsBotNominations.mockRejectedValueOnce(error),
      cleared: [7, 8],
    },
  ])(
    'logs a failure at $step, handles the next match and resolves',
    async ({ fail, cleared }) => {
      const error = new Error('down');
      fail(error);

      await expect(
        service.nominateFrom([7, 8], SETTLED),
      ).resolves.toBeUndefined();

      expect(errorLog.logError.mock.calls).toEqual([
        [expect.anything(), 'Failed to nominate players for match 7', error],
      ]);
      expect(failures.report.mock.calls).toEqual([
        [
          'The bot failed to nominate players for match 7. It is tried again when the match is imported live again; see the logs.',
        ],
      ]);
      // The one failure to clear is itself a call; it is not tried again.
      expect(matches.clearAwaitsBotNominations.mock.calls).toEqual(
        cleared.map((matchId) => [matchId]),
      );
      expect(steps.slice(-3)).toEqual([
        'nominate 21 for 8',
        'nominate 22 for 8',
        'clear 8',
      ]);
    },
  );

  it('does nothing without matches', async () => {
    await service.nominateFrom([], SETTLED);

    expect(feats.findByMatch).not.toHaveBeenCalled();
    expect(steps).toEqual([]);
  });
});
