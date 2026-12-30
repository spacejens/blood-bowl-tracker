import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { DueNominationAnnouncement } from '@blood-bowl-tracker/game-data';
import { NominationAnnouncementRecordsService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mock, type MockProxy } from 'vitest-mock-extended';

import { DatabaseTimeoutService } from '../database-timeout.service';
import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import { NominationAnnouncementMessageService } from './nomination-announcement-message.service';
import { NominationAnnouncementsService } from './nomination-announcements.service';
import { NominationBallotsService } from './nomination-ballots.service';
import { NominationTextService } from './nomination-text.service';

const now = new Date('2026-12-28T12:00:00Z');
const failure = new Error('Discord is down');
const first: DueNominationAnnouncement = {
  kind: 'opening',
  competitionId: 32,
  competitionName: 'Major Season 32',
};
const second: DueNominationAnnouncement = {
  kind: 'opening',
  competitionId: 33,
  competitionName: 'Minor Season 33',
};

describe('NominationAnnouncementsService', () => {
  let config: MockProxy<DiscordBotConfigService>;
  let records: MockProxy<NominationAnnouncementRecordsService>;
  let channelMessages: MockProxy<ChannelMessageService>;
  let errorLog: MockProxy<ErrorLogService>;
  let service: NominationAnnouncementsService;
  let timeLimit: MockProxy<DatabaseTimeoutService>;
  let ballots: MockProxy<NominationBallotsService>;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    config = mock<DiscordBotConfigService>();
    config.getNominationsDiscordChannelId.mockReturnValue('700');
    records = mock<NominationAnnouncementRecordsService>();
    records.due.mockResolvedValue([first]);
    records.claim.mockResolvedValue(true);
    records.release.mockResolvedValue(undefined);
    channelMessages = mock<ChannelMessageService>();
    channelMessages.postMessage.mockResolvedValue('900');
    errorLog = mock<ErrorLogService>();
    ballots = mock<NominationBallotsService>();
    ballots.sync.mockResolvedValue('done');
    timeLimit = mock<DatabaseTimeoutService>();
    timeLimit.run.mockImplementation((work) => work);
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(now);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationAnnouncementsService,
        NominationAnnouncementMessageService,
        NominationTextService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: NominationAnnouncementRecordsService, useValue: records },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: ClockService, useValue: clock },
        { provide: ErrorLogService, useValue: errorLog },
        { provide: DatabaseTimeoutService, useValue: timeLimit },
        { provide: NominationBallotsService, useValue: ballots },
      ],
    }).compile();
    service = moduleRef.get(NominationAnnouncementsService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('claims a due message, then posts it', async () => {
    await expect(service.announceDue()).resolves.toBe('done');

    expect(records.due).toHaveBeenCalledWith(now);
    expect(records.claim).toHaveBeenCalledWith(first, now);
    expect(channelMessages.postMessage).toHaveBeenCalledWith(
      '700',
      {
        content:
          'Nominations for **Major Season 32** are now open. Nominate a player with `/nominate`.',
        allowed_mentions: { parse: [] },
      },
      { title: 'Nominations open: Major Season 32' },
    );
    expect(records.claim).toHaveBeenCalledBefore(channelMessages.postMessage);
    expect(records.release).not.toHaveBeenCalled();
  });

  it('brings the ballots in line before it announces', async () => {
    await service.announceDue();

    expect(ballots.sync).toHaveBeenCalledTimes(1);
    expect(ballots.sync).toHaveBeenCalledBefore(records.due);
  });

  it('asks to be run again when a ballot failed, and still announces', async () => {
    ballots.sync.mockResolvedValue('failed');

    await expect(service.announceDue()).resolves.toBe('failed');
    expect(channelMessages.postMessage).toHaveBeenCalledTimes(1);
  });

  it('tells the ballots when shutdown begins', async () => {
    ballots.sync.mockImplementation((shouldStop) => {
      expect(shouldStop()).toBe(false);
      service.stopClaiming();
      expect(shouldStop()).toBe(true);
      return Promise.resolve('done');
    });

    await service.announceDue();

    expect(records.claim).not.toHaveBeenCalled();
  });

  it('posts nothing it could not claim', async () => {
    records.claim.mockResolvedValue(false);

    await expect(service.announceDue()).resolves.toBe('done');
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('claims without posting when no channel is configured', async () => {
    config.getNominationsDiscordChannelId.mockReturnValue(undefined);

    await expect(service.announceDue()).resolves.toBe('done');
    expect(records.claim).toHaveBeenCalledWith(first, now);
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
    expect(records.release).not.toHaveBeenCalled();
    expect(Logger.prototype.log).toHaveBeenCalledWith(
      'Nomination announcement for competition 32 (opening) recorded as sent without posting: no nominations channel is configured',
    );
  });

  it('releases a message it could not post, and still posts the next', async () => {
    records.due.mockResolvedValue([first, second]);
    channelMessages.postMessage.mockRejectedValueOnce(failure);

    await expect(service.announceDue()).resolves.toBe('failed');

    expect(records.release.mock.calls).toEqual([[first]]);
    expect(errorLog.logError.mock.calls).toEqual([
      [
        service['logger'],
        'Failed to announce nominations for competition 32 in channel 700',
        failure,
      ],
    ]);
    expect(channelMessages.postMessage).toHaveBeenCalledTimes(2);
  });

  it('says that it could not release a message', async () => {
    const releaseFailure = new Error('db down');
    channelMessages.postMessage.mockRejectedValue(failure);
    records.release.mockRejectedValue(releaseFailure);

    await expect(service.announceDue()).resolves.toBe('failed');

    expect(errorLog.logError.mock.calls).toEqual([
      [
        service['logger'],
        'Failed to release the nomination announcement for competition 32; the next run tries again',
        releaseFailure,
      ],
      [
        service['logger'],
        'Failed to announce nominations for competition 32 in channel 700',
        failure,
      ],
    ]);
  });

  it('releases a message it could not release before looking for due ones', async () => {
    channelMessages.postMessage.mockRejectedValueOnce(failure);
    records.release.mockRejectedValueOnce(new Error('db down'));
    await service.announceDue();

    await expect(service.announceDue()).resolves.toBe('done');

    expect(records.release.mock.calls).toEqual([[first], [first]]);
    expect(records.release.mock.invocationCallOrder[1]).toBeLessThan(
      defined(records.due.mock.invocationCallOrder[1]),
    );
    await service.announceDue();
    expect(records.release).toHaveBeenCalledTimes(2);
  });

  it('asks to be run again while a message stays unreleased', async () => {
    channelMessages.postMessage.mockRejectedValueOnce(failure);
    records.release.mockRejectedValue(new Error('db down'));
    await service.announceDue();
    records.due.mockResolvedValue([]);

    await expect(service.announceDue()).resolves.toBe('failed');
  });

  it('starts a run only once the one before it has ended', async () => {
    const sending = Promise.withResolvers<string>();
    channelMessages.postMessage.mockReturnValueOnce(sending.promise);
    const runs = [service.announceDue()];
    await new Promise((resolve) => setImmediate(resolve));
    runs.push(service.announceDue());
    await new Promise((resolve) => setImmediate(resolve));
    expect(records.due).toHaveBeenCalledTimes(1);

    sending.resolve('900');
    await Promise.all(runs);

    expect(records.due).toHaveBeenCalledTimes(2);
  });

  it('lets later requests share the one run still waiting its turn', async () => {
    const sending = Promise.withResolvers<string>();
    channelMessages.postMessage.mockReturnValueOnce(sending.promise);
    const first_ = service.announceDue();
    await new Promise((resolve) => setImmediate(resolve));
    const waiting = service.announceDue();

    expect(service.announceDue()).toBe(waiting);
    expect(waiting).not.toBe(first_);

    sending.resolve('900');
    await Promise.all([first_, waiting]);
    expect(records.due).toHaveBeenCalledTimes(2);
  });

  it('stops waiting its turn for a run that stays stalled', async () => {
    channelMessages.postMessage.mockReturnValueOnce(
      Promise.withResolvers<never>().promise,
    );
    void service.announceDue();
    await new Promise((resolve) => setImmediate(resolve));
    timeLimit.run.mockImplementationOnce((_work, fallback) =>
      Promise.resolve(fallback),
    );

    await expect(service.announceDue()).resolves.toBe('done');

    expect(timeLimit.run).toHaveBeenLastCalledWith(
      expect.any(Promise),
      undefined,
      600_000,
    );
  });

  it('posts nothing when claiming fails', async () => {
    records.claim.mockRejectedValue(failure);

    await expect(service.announceDue()).resolves.toBe('failed');
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to claim the nomination announcement for competition 32',
      failure,
    );
    expect(channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('reports a failure to find due messages', async () => {
    records.due.mockRejectedValue(failure);

    await expect(service.announceDue()).resolves.toBe('failed');
    expect(errorLog.logError).toHaveBeenCalledWith(
      service['logger'],
      'Failed to find due nomination announcements',
      failure,
    );
  });

  describe('at shutdown', () => {
    it('claims nothing once shutdown has begun', async () => {
      service.stopClaiming();

      await expect(service.announceDue()).resolves.toBe('done');

      expect(records.claim).not.toHaveBeenCalled();
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(errorLog.logError).not.toHaveBeenCalled();
    });

    it('claims no further message once shutdown begins during a send', async () => {
      records.due.mockResolvedValue([first, second]);
      channelMessages.postMessage.mockImplementationOnce(() => {
        service.stopClaiming();
        return Promise.resolve('900');
      });

      await expect(service.announceDue()).resolves.toBe('done');

      expect(records.claim.mock.calls).toEqual([[first, now]]);
      expect(records.release).not.toHaveBeenCalled();
    });

    it('releases a message claimed while shutdown began', async () => {
      records.claim.mockImplementationOnce(() => {
        service.stopClaiming();
        return Promise.resolve(true);
      });

      await expect(service.announceDue()).resolves.toBe('done');

      expect(records.release.mock.calls).toEqual([[first]]);
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(errorLog.logError).not.toHaveBeenCalled();
    });

    it('settles only once the runs in flight have ended', async () => {
      const sending = Promise.withResolvers<string>();
      channelMessages.postMessage.mockReturnValue(sending.promise);
      const runs = [service.announceDue()];
      await new Promise((resolve) => setImmediate(resolve));
      runs.push(service.announceDue());
      let settled = false;
      const settling = service.settle().then(() => {
        settled = true;
      });
      await new Promise((resolve) => setImmediate(resolve));
      expect(settled).toBe(false);

      sending.resolve('900');
      await settling;

      await expect(Promise.all(runs)).resolves.toEqual(['done', 'done']);
    });

    it('settles without rejecting when a run rejects', async () => {
      const error = new Error('log down');
      records.due.mockRejectedValue(failure);
      errorLog.logError.mockImplementation(() => {
        throw error;
      });
      const run = service.announceDue();

      await expect(service.settle()).resolves.toBeUndefined();
      await expect(run).rejects.toBe(error);
    });
  });
});
