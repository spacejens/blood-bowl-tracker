import { BotIdentityService } from '@blood-bowl-tracker/discord-client';
import type { SeasonLeaderCategory } from '@blood-bowl-tracker/game-data';
import {
  LeaderNominationRecordsService,
  SeasonLeadersService,
} from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { BotNominationFailureReporterService } from './bot-nomination-failure-reporter.service';
import { NominationPostsService } from './nomination-posts.service';
import { NominationTextService } from './nomination-text.service';
import { SeasonLeaderNominationsService } from './season-leader-nominations.service';
import { SeasonLeaderReasonService } from './season-leader-reason.service';

const now = new Date('2026-12-29T12:00:00Z');
const failureReport =
  'The bot failed to nominate the season leaders of competition 5. It retries until it succeeds, and voting does not start before then; see the logs.';
const listingReport =
  'The bot failed to check which competitions need their season leaders nominated. It retries until it succeeds, and no competition moves to voting before then; see the logs.';
const touchdowns: SeasonLeaderCategory = {
  trophyName: 'Top Scorer',
  kind: 'max_count',
  types: { actionTypes: ['touchdown'], consequenceTypes: [] },
  excludedTypes: { actionTypes: [], consequenceTypes: [] },
  role: 'acting',
  restrictsPositions: false,
  figure: 7,
  playerIds: [21, 22],
};
const spp: SeasonLeaderCategory = {
  trophyName: 'Most SPP',
  kind: 'max_spp_sum',
  types: { actionTypes: [], consequenceTypes: [] },
  excludedTypes: { actionTypes: [], consequenceTypes: [] },
  role: 'acting',
  restrictsPositions: false,
  figure: 42,
  playerIds: [22],
};

describe('SeasonLeaderNominationsService', () => {
  let service: SeasonLeaderNominationsService;
  let records: MockProxy<LeaderNominationRecordsService>;
  let seasonLeaders: MockProxy<SeasonLeadersService>;
  let identity: MockProxy<BotIdentityService>;
  let posts: MockProxy<NominationPostsService>;
  let failures: MockProxy<BotNominationFailureReporterService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    records = mock<LeaderNominationRecordsService>();
    records.due.mockResolvedValue([5]);
    records.store.mockResolvedValue([50, 51]);
    seasonLeaders = mock<SeasonLeadersService>();
    seasonLeaders.find.mockResolvedValue([touchdowns, spp]);
    identity = mock<BotIdentityService>();
    identity.userId.mockReturnValue('999');
    posts = mock<NominationPostsService>();
    posts.post.mockResolvedValue('updated');
    failures = mock<BotNominationFailureReporterService>();
    errorLog = mock<ErrorLogService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SeasonLeaderNominationsService,
        SeasonLeaderReasonService,
        NominationTextService,
        { provide: LeaderNominationRecordsService, useValue: records },
        { provide: SeasonLeadersService, useValue: seasonLeaders },
        { provide: BotIdentityService, useValue: identity },
        { provide: NominationPostsService, useValue: posts },
        { provide: BotNominationFailureReporterService, useValue: failures },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(SeasonLeaderNominationsService);
  });

  describe('nominateDue', () => {
    it('stores one nomination per player with everything they lead', async () => {
      await expect(service.nominateDue(now)).resolves.toBe('done');

      expect(records.store).toHaveBeenCalledWith({
        competitionId: 5,
        leaders: [
          {
            playerId: 21,
            reason: 'Season leader: most touchdowns (7).',
            nominatorDiscordUserId: '999',
          },
          {
            playerId: 22,
            reason: 'Season leader: most touchdowns (7), most SPP (42).',
            nominatorDiscordUserId: '999',
          },
        ],
        at: now,
      });
      expect(posts.post).not.toHaveBeenCalled();
    });

    it('marks a competition without leaders, needing no user id', async () => {
      seasonLeaders.find.mockResolvedValue([]);
      records.store.mockResolvedValue([]);
      identity.userId.mockImplementation(() => {
        throw new Error('not connected');
      });

      await expect(service.nominateDue(now)).resolves.toBe('done');

      expect(records.store).toHaveBeenCalledWith({
        competitionId: 5,
        leaders: [],
        at: now,
      });
    });

    it('does nothing with no competition due', async () => {
      records.due.mockResolvedValue([]);

      await expect(service.nominateDue(now)).resolves.toBe('done');

      expect(seasonLeaders.find).not.toHaveBeenCalled();
    });

    it('goes on to the next competition after a failure, and reports it later', async () => {
      const error = new Error('db down');
      records.due.mockResolvedValue([5, 6]);
      seasonLeaders.find.mockRejectedValueOnce(error);

      await expect(service.nominateDue(now)).resolves.toBe('failed');

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to nominate the season leaders of competition 5',
        error,
      );
      expect(records.store.mock.calls.map(([o]) => o.competitionId)).toEqual([
        6,
      ]);
      expect(failures.report).not.toHaveBeenCalled();

      await service.sendPending();
      await service.sendPending();

      expect(failures.report.mock.calls).toEqual([[failureReport]]);
    });

    it('lets a failure to find due competitions fail the caller', async () => {
      const error = new Error('db down');
      records.due.mockRejectedValue(error);

      await expect(service.nominateDue(now)).rejects.toBe(error);
    });

    it('reports a lasting failure once, and again only after a success', async () => {
      const error = new Error('db down');
      seasonLeaders.find.mockRejectedValue(error);

      await service.nominateDue(now);
      await service.sendPending();
      await service.nominateDue(now);
      await service.sendPending();

      expect(errorLog.logError).toHaveBeenCalledTimes(2);
      expect(failures.report.mock.calls).toEqual([[failureReport]]);

      seasonLeaders.find.mockResolvedValueOnce([]);
      records.store.mockResolvedValueOnce([]);
      await service.nominateDue(now);
      await service.nominateDue(now);
      await service.sendPending();

      expect(failures.report.mock.calls).toEqual([
        [failureReport],
        [failureReport],
      ]);
    });

    it('reports a lasting failure to find due competitions once', async () => {
      const error = new Error('db down');
      records.due.mockRejectedValue(error);

      await expect(service.nominateDue(now)).rejects.toBe(error);
      await service.sendReports();
      await expect(service.nominateDue(now)).rejects.toBe(error);
      await service.sendReports();

      expect(failures.report.mock.calls).toEqual([[listingReport]]);

      records.due.mockResolvedValueOnce([]);
      await service.nominateDue(now);
      await expect(service.nominateDue(now)).rejects.toBe(error);
      await service.sendReports();

      expect(failures.report.mock.calls).toEqual([
        [listingReport],
        [listingReport],
      ]);
    });
  });

  describe('stopNominating', () => {
    it('stores nothing more once called, and calls that no failure', async () => {
      service.stopNominating();

      await expect(service.nominateDue(now)).resolves.toBe('done');
      await service.sendPending();

      expect(records.store).not.toHaveBeenCalled();
      expect(failures.report).not.toHaveBeenCalled();
    });

    it('stores nothing for leaders found after it was called', async () => {
      const finding: PromiseWithResolvers<SeasonLeaderCategory[]> =
        Promise.withResolvers();
      records.due.mockResolvedValue([5, 6]);
      seasonLeaders.find.mockReturnValue(finding.promise);
      const nominating = service.nominateDue(now);
      await new Promise((resolve) => setImmediate(resolve));

      service.stopNominating();
      finding.resolve([touchdowns]);

      await expect(nominating).resolves.toBe('done');
      expect(seasonLeaders.find).toHaveBeenCalledTimes(1);
      expect(records.store).not.toHaveBeenCalled();
      expect(errorLog.logError).not.toHaveBeenCalled();
    });
  });

  describe('settle', () => {
    it('waits for nominations being stored, and posts them', async () => {
      const storing: PromiseWithResolvers<number[]> = Promise.withResolvers();
      records.store.mockReturnValue(storing.promise);
      const nominating = service.nominateDue(now);
      await new Promise((resolve) => setImmediate(resolve));
      let settled = false;

      service.stopNominating();
      const settling = service.settle().then(() => {
        settled = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(settled).toBe(false);
      storing.resolve([50]);
      await Promise.all([nominating, settling]);

      expect(posts.post.mock.calls).toEqual([[50]]);
    });

    it('posts what is queued while a store hangs', async () => {
      records.due.mockResolvedValue([5, 6]);
      records.store
        .mockResolvedValueOnce([50])
        .mockReturnValue(new Promise(() => undefined));
      void service.nominateDue(now);
      await new Promise((resolve) => setImmediate(resolve));

      void service.settle();

      await vi.waitFor(() => {
        expect(posts.post.mock.calls).toEqual([[50]]);
      });
    });

    it('posts what was being stored without waiting for a hanging search', async () => {
      const storing: PromiseWithResolvers<number[]> = Promise.withResolvers();
      records.store.mockReturnValue(storing.promise);
      seasonLeaders.find
        .mockReturnValueOnce(new Promise(() => undefined))
        .mockResolvedValue([touchdowns]);
      // A check that timed out still searches while the next one stores.
      void service.nominateDue(now);
      void service.nominateDue(now);
      await new Promise((resolve) => setImmediate(resolve));

      service.stopNominating();
      const settling = service.settle();
      storing.resolve([50]);

      await expect(settling).resolves.toBeUndefined();
      expect(posts.post.mock.calls).toEqual([[50]]);
    });

    it('never rejects when a store under way fails, and reports it', async () => {
      const storing: PromiseWithResolvers<number[]> = Promise.withResolvers();
      records.store.mockReturnValue(storing.promise);
      const nominating = service.nominateDue(now);
      await new Promise((resolve) => setImmediate(resolve));
      const settling = service.settle();

      storing.reject(new Error('db down'));

      await expect(settling).resolves.toBeUndefined();
      await expect(nominating).resolves.toBe('failed');
      expect(failures.report).toHaveBeenCalledTimes(1);
    });

    it('waits for a post already under way', async () => {
      const posting: PromiseWithResolvers<'updated'> = Promise.withResolvers();
      records.store.mockResolvedValue([50]);
      posts.post.mockReturnValue(posting.promise);
      await service.nominateDue(now);
      const sending = service.sendPending();
      let settled = false;

      const settling = service.settle().then(() => {
        settled = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(settled).toBe(false);
      posting.resolve('updated');
      await Promise.all([sending, settling]);

      expect(settled).toBe(true);
    });

    it('posts what is still waiting', async () => {
      await service.nominateDue(now);

      await service.settle();

      expect(posts.post.mock.calls).toEqual([[50], [51]]);
    });

    it('never rejects', async () => {
      posts.post.mockRejectedValue(new Error('boom'));
      await service.nominateDue(now);

      await expect(service.settle()).resolves.toBeUndefined();
    });
  });

  describe('sendPending', () => {
    it('posts each stored nomination once, in order', async () => {
      await service.nominateDue(now);

      await service.sendPending();
      await service.sendPending();

      expect(posts.post.mock.calls).toEqual([[50], [51]]);
      expect(failures.report).not.toHaveBeenCalled();
    });

    it('posts nothing twice when two calls overlap', async () => {
      await service.nominateDue(now);

      await Promise.all([service.sendPending(), service.sendPending()]);

      expect(posts.post.mock.calls).toEqual([[50], [51]]);
    });

    it('reports a post that fails and goes on with the next', async () => {
      posts.post.mockResolvedValueOnce('failed');
      await service.nominateDue(now);

      await service.sendPending();

      expect(posts.post).toHaveBeenCalledTimes(2);
      expect(failures.report.mock.calls).toEqual([
        [
          'The bot stored nomination 50 of a season leader but could not post it. The post is not retried.',
        ],
      ]);
    });
  });
});
