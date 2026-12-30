import type { ClosedVote } from '@blood-bowl-tracker/game-data';
import { NominationVoteClosingService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NominationDebugReporterService } from './nomination-debug-reporter.service';
import { NominationVoteCloserService } from './nomination-vote-closer.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const competitionName = 'Season 32';

describe('NominationVoteCloserService', () => {
  let service: NominationVoteCloserService;
  let closing: MockProxy<NominationVoteClosingService>;
  let reporter: MockProxy<NominationDebugReporterService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    closing = mock<NominationVoteClosingService>();
    closing.dueCompetitionIds.mockResolvedValue([32]);
    reporter = mock<NominationDebugReporterService>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationVoteCloserService,
        { provide: NominationVoteClosingService, useValue: closing },
        { provide: NominationDebugReporterService, useValue: reporter },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(NominationVoteCloserService);
    // Compiling the module logs too.
    vi.mocked(Logger.prototype.log).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('looks for the rounds due at the given time', async () => {
    closing.dueCompetitionIds.mockResolvedValue([]);

    await expect(service.closeDue(NOW)).resolves.toBe('done');

    expect(closing.dueCompetitionIds).toHaveBeenCalledWith(NOW);
    expect(closing.close).not.toHaveBeenCalled();
  });

  it.each<[ClosedVote, string]>([
    [
      { outcome: 'awarded', competitionName, playerNames: ['Griff', 'Zara'] },
      'Season MVP vote for competition 32 awarded to Griff, Zara',
    ],
    [
      { outcome: 'revote', competitionName, playerNames: ['Griff', 'Zara'] },
      'Season MVP vote for competition 32 tied between Griff, Zara; a re-vote follows',
    ],
  ])('logs $outcome and bothers nobody', async (closed, line) => {
    closing.close.mockResolvedValue(closed);

    await expect(service.closeDue(NOW)).resolves.toBe('done');

    expect(closing.close).toHaveBeenCalledWith(32, NOW);
    expect(Logger.prototype.log).toHaveBeenCalledWith(line);
    expect(reporter.report).not.toHaveBeenCalled();
  });

  it.each([
    [
      'no_votes',
      'Nobody voted for the Season MVP of Season 32, so nobody was awarded. A manual import batch can still award it.',
    ],
    [
      'no_candidates',
      'The Season MVP vote of Season 32 has no nominated players left, so nobody was awarded. A manual import batch can still award it.',
    ],
    [
      'already_awarded',
      'The Season MVP of Season 32 had already been awarded, so its vote ended without adding an award.',
    ],
  ] as const)('tells admins about %s', async (outcome, line) => {
    closing.close.mockResolvedValue({ outcome, competitionName });

    await expect(service.closeDue(NOW)).resolves.toBe('done');

    expect(reporter.report.mock.calls).toEqual([[line]]);
  });

  it('says nothing about a round left alone', async () => {
    closing.close.mockResolvedValue(undefined);

    await expect(service.closeDue(NOW)).resolves.toBe('done');

    expect(Logger.prototype.log).not.toHaveBeenCalled();
    expect(reporter.report).not.toHaveBeenCalled();
  });

  it('closes the others when one fails', async () => {
    const failure = new Error('db down');
    closing.dueCompetitionIds.mockResolvedValue([32, 33]);
    closing.close.mockRejectedValueOnce(failure).mockResolvedValueOnce({
      outcome: 'no_votes',
      competitionName: 'Season 33',
    });

    await expect(service.closeDue(NOW)).resolves.toBe('failed');

    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to close the Season MVP vote for competition 32',
      failure,
    );
    expect(closing.close).toHaveBeenLastCalledWith(33, NOW);
    expect(reporter.report).toHaveBeenCalledTimes(1);
  });

  it('rejects when the due rounds cannot be read', async () => {
    const failure = new Error('db down');
    closing.dueCompetitionIds.mockRejectedValue(failure);

    await expect(service.closeDue(NOW)).rejects.toBe(failure);
  });
});
