import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type { Ballot, BallotMessage } from '@blood-bowl-tracker/game-data';
import { NominationBallotRecordsService } from '@blood-bowl-tracker/game-data';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { ClockService } from '../shared/clock.service';
import type { BallotReading } from './nomination-ballot-content.service';
import { NominationBallotContentService } from './nomination-ballot-content.service';
import { NominationBallotMessageService } from './nomination-ballot-message.service';
import { NominationBallotsService } from './nomination-ballots.service';
import { NominationDebugReporterService } from './nomination-debug-reporter.service';

const NOW = new Date('2026-12-28T12:00:00Z');
const END = new Date('2026-12-29T12:00:00Z');
const failure = new Error('Discord is down');
const round = {
  competitionId: 32,
  round: 'voting',
  competitionName: 'Season 32',
} as const;
const pending: Ballot = { ...round, status: 'pending', messages: [] };
const body = (content: string) => ({ content });
const message = (position: number, contentHash = 'old'): BallotMessage => ({
  id: position + 1,
  position,
  discordMessageId: `90${position}`,
  contentHash,
});
const never = () => false;
const reading = (tpLookupFailed = false): BallotReading => ({
  content: {
    ...round,
    candidates: [
      {
        playerName: 'Griff',
        context: undefined,
        rosterUrls: [],
        nominations: [],
      },
    ],
  },
  tpLookupFailed,
});

describe('NominationBallotsService', () => {
  let service: NominationBallotsService;
  let config: MockProxy<DiscordBotConfigService>;
  let records: MockProxy<NominationBallotRecordsService>;
  let content: MockProxy<NominationBallotContentService>;
  let messages: MockProxy<NominationBallotMessageService>;
  let channelMessages: MockProxy<ChannelMessageService>;
  let reporter: MockProxy<NominationDebugReporterService>;
  let errorLog: MockProxy<ErrorLogService>;

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    config = mock<DiscordBotConfigService>();
    config.getNominationsDiscordChannelId.mockReturnValue('700');
    config.getNominationVotingPeriodHours.mockReturnValue(24);
    config.getNominationRevotePeriodHours.mockReturnValue(12);
    records = mock<NominationBallotRecordsService>();
    records.list.mockResolvedValue([pending]);
    records.start.mockResolvedValue(true);
    records.addMessage
      .mockResolvedValueOnce(message(0))
      .mockResolvedValueOnce(message(1));
    content = mock<NominationBallotContentService>();
    content.read.mockResolvedValue(reading());
    messages = mock<NominationBallotMessageService>();
    messages.title.mockReturnValue('Season MVP vote: Season 32');
    messages.build.mockReturnValue([body('one'), body('two')]);
    channelMessages = mock<ChannelMessageService>();
    channelMessages.postMessage
      .mockResolvedValueOnce('900')
      .mockResolvedValueOnce('901');
    channelMessages.editMessage.mockResolvedValue(true);
    reporter = mock<NominationDebugReporterService>();
    errorLog = mock<ErrorLogService>();
    const clock = mock<ClockService>();
    clock.now.mockReturnValue(NOW);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationBallotsService,
        { provide: DiscordBotConfigService, useValue: config },
        { provide: NominationBallotRecordsService, useValue: records },
        { provide: NominationBallotContentService, useValue: content },
        { provide: NominationBallotMessageService, useValue: messages },
        { provide: ChannelMessageService, useValue: channelMessages },
        { provide: ClockService, useValue: clock },
        { provide: NominationDebugReporterService, useValue: reporter },
        { provide: ErrorLogService, useValue: errorLog },
      ],
    }).compile();
    service = moduleRef.get(NominationBallotsService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Posts the ballot, then returns its messages as they would be stored. */
  const storedAfterPosting = async (): Promise<BallotMessage[]> => {
    await service.sync(never);
    const stored = records.addMessage.mock.calls.map(([added], index) => ({
      ...message(index),
      contentHash: added.contentHash,
    }));
    channelMessages.postMessage.mockClear();
    records.addMessage.mockClear();
    return stored;
  };

  describe('a ballot not posted yet', () => {
    it('is posted in parts, and only then starts the round', async () => {
      await expect(service.sync(never)).resolves.toBe('done');

      const title = 'Season MVP vote: Season 32';
      expect(channelMessages.postMessage.mock.calls).toEqual([
        ['700', body('one'), { title }],
        ['700', body('two'), { title, postId: '900' }],
      ]);
      expect(messages.build).toHaveBeenLastCalledWith(expect.anything(), {
        status: 'running',
        endsAt: END,
      });
      expect(records.addMessage).toHaveBeenLastCalledWith({
        competitionId: 32,
        round: 'voting',
        position: 1,
        discordMessageId: '901',
        contentHash: expect.stringMatching(/^[0-9a-f]{64}$/v) as string,
      });
      expect(records.start.mock.calls).toEqual([
        [expect.objectContaining({ competitionId: 32, round: 'voting' }), END],
      ]);
      expect(records.addMessage).toHaveBeenCalledBefore(records.start);
    });

    it('lasts the re-vote period in a re-vote', async () => {
      records.list.mockResolvedValue([{ ...pending, round: 'revote' }]);

      await service.sync(never);

      expect(records.start.mock.calls[0]?.[1]).toEqual(
        new Date('2026-12-29T00:00:00Z'),
      );
    });

    it('starts its round without a link that could not be looked up, to be tried again', async () => {
      content.read.mockResolvedValue(reading(true));

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(channelMessages.postMessage).toHaveBeenCalledTimes(2);
      expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
      expect(records.start).toHaveBeenCalledTimes(1);
      // The lookup has logged it already.
      expect(errorLog.logError).not.toHaveBeenCalled();
    });

    it('is taken down when it cannot be posted in full', async () => {
      channelMessages.postMessage.mockReset();
      channelMessages.postMessage
        .mockResolvedValueOnce('900')
        .mockRejectedValueOnce(failure);

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(channelMessages.deleteMessage.mock.calls).toEqual([
        ['700', '900', '900'],
      ]);
      expect(records.markRemoved).toHaveBeenCalledWith(1, NOW);
      expect(records.start).not.toHaveBeenCalled();
      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to update the voting ballot for competition 32 in channel 700',
        failure,
      );
    });

    it('deletes a message it could not record', async () => {
      records.addMessage.mockReset();
      records.addMessage.mockRejectedValue(failure);

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(channelMessages.deleteMessage.mock.calls).toEqual([
        ['700', '900', '900'],
      ]);
    });

    it('starts over from the leftovers of an earlier attempt', async () => {
      records.list.mockResolvedValue([{ ...pending, messages: [message(0)] }]);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.deleteMessage).toHaveBeenCalledBefore(
        channelMessages.postMessage,
      );
      expect(records.start).toHaveBeenCalledTimes(1);
    });

    it('says when a failed attempt could not be taken down', async () => {
      channelMessages.postMessage.mockReset();
      channelMessages.postMessage
        .mockResolvedValueOnce('900')
        .mockRejectedValueOnce(failure);
      channelMessages.deleteMessage.mockRejectedValue(failure);

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(errorLog.logError).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to take down the unfinished voting ballot for competition 32; the next check tries again',
        failure,
      );
      expect(records.markRemoved).not.toHaveBeenCalled();
    });

    it('is neither posted nor started without candidates', async () => {
      content.read.mockResolvedValue({
        content: { ...round, candidates: [] },
        tpLookupFailed: false,
      });
      records.list.mockResolvedValue([{ ...pending, messages: [message(0)] }]);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.deleteMessage.mock.calls).toEqual([
        ['700', '900', '900'],
      ]);
      expect(records.markRemoved).toHaveBeenCalledWith(1, NOW);
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(records.start).not.toHaveBeenCalled();
    });

    it('is left to the next machine once shutdown begins', async () => {
      const stop = vi
        .fn<() => boolean>()
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(false)
        .mockReturnValue(true);

      await expect(service.sync(stop)).resolves.toBe('done');

      expect(channelMessages.postMessage).toHaveBeenCalledTimes(1);
      expect(records.start).not.toHaveBeenCalled();
    });
  });

  it('has a ballot looked at again when its round could not start', async () => {
    records.start.mockResolvedValue(false);

    await expect(service.sync(never)).resolves.toBe('failed');
  });

  describe('a running ballot', () => {
    const running = (standing: BallotMessage[]): Ballot => ({
      ...round,
      status: 'running',
      endsAt: END,
      messages: standing,
    });

    it('is left alone when it shows what is stored', async () => {
      records.list.mockResolvedValueOnce([pending]);
      const stored = await storedAfterPosting();
      records.list.mockResolvedValueOnce([running(stored)]);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.editMessage).not.toHaveBeenCalled();
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(records.start).toHaveBeenCalledTimes(1);
    });

    it('is edited where it differs, deleting parts no longer needed', async () => {
      records.list.mockResolvedValue([
        running([message(0), message(1), message(2)]),
      ]);

      await service.sync(never);

      expect(channelMessages.editMessage.mock.calls).toEqual([
        [{ channelId: '700', messageId: '900', postId: '900' }, body('one')],
        [{ channelId: '700', messageId: '901', postId: '900' }, body('two')],
      ]);
      expect(records.setContentHash).toHaveBeenCalledTimes(2);
      expect(channelMessages.deleteMessage.mock.calls).toEqual([
        ['700', '902', '900'],
      ]);
      expect(records.markRemoved).toHaveBeenCalledWith(3, NOW);
    });

    it('is edited, and tried again, when a link could not be looked up', async () => {
      content.read.mockResolvedValue(reading(true));
      records.list.mockResolvedValue([running([message(0), message(1)])]);

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(channelMessages.editMessage).toHaveBeenCalledTimes(2);
      expect(errorLog.logError).not.toHaveBeenCalled();
    });

    it('gets a further part when it needs one', async () => {
      records.list.mockResolvedValue([running([message(0)])]);

      await service.sync(never);

      expect(channelMessages.postMessage.mock.calls).toEqual([
        ['700', body('two'), expect.objectContaining({ postId: '900' })],
      ]);
      expect(records.start).not.toHaveBeenCalled();
    });

    it('is posted again with the same deadline when somebody deleted a part', async () => {
      records.list.mockResolvedValue([running([message(0), message(1)])]);
      channelMessages.editMessage.mockResolvedValue(false);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(records.markRemoved.mock.calls.map(([id]) => id)).toEqual([2, 1]);
      expect(channelMessages.postMessage).toHaveBeenCalledTimes(2);
      expect(messages.build).toHaveBeenLastCalledWith(expect.anything(), {
        status: 'running',
        endsAt: END,
      });
      expect(records.start).not.toHaveBeenCalled();
    });

    it('loses its surplus parts from the end, leaving no gap', async () => {
      messages.build.mockReturnValue([body('one')]);
      records.list.mockResolvedValue([
        running([message(0), message(1), message(2)]),
      ]);

      await service.sync(never);

      expect(records.markRemoved.mock.calls.map(([id]) => id)).toEqual([3, 2]);
    });

    it('is posted again when an earlier part is missing', async () => {
      records.list.mockResolvedValue([running([message(1)])]);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.editMessage).not.toHaveBeenCalled();
      expect(records.markRemoved.mock.calls.map(([id]) => id)).toEqual([2]);
      expect(
        records.addMessage.mock.calls.map(([added]) => added.position),
      ).toEqual([0, 1]);
      expect(records.start).not.toHaveBeenCalled();
    });

    it('is not taken down to be posted again once shutdown begins', async () => {
      records.list.mockResolvedValue([running([message(0), message(1)])]);
      channelMessages.editMessage.mockResolvedValue(false);
      const stop = vi
        .fn<() => boolean>()
        .mockReturnValueOnce(false)
        .mockReturnValue(true);

      await expect(service.sync(stop)).resolves.toBe('done');

      expect(channelMessages.deleteMessage).not.toHaveBeenCalled();
      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('is tried again after a failed edit', async () => {
      records.list.mockResolvedValue([running([message(0)])]);
      channelMessages.editMessage.mockRejectedValue(failure);

      await expect(service.sync(never)).resolves.toBe('failed');
      expect(records.setContentHash).not.toHaveBeenCalled();
    });
  });

  it('still edits a running ballot whose candidates are all gone', async () => {
    content.read.mockResolvedValue({
      content: { ...round, candidates: [] },
      tpLookupFailed: false,
    });
    messages.build.mockReturnValue([body('none')]);
    records.list.mockResolvedValue([
      { ...round, status: 'running', endsAt: END, messages: [message(0)] },
    ]);

    await expect(service.sync(never)).resolves.toBe('done');

    expect(channelMessages.editMessage).toHaveBeenCalledWith(
      { channelId: '700', messageId: '900', postId: '900' },
      body('none'),
    );
  });

  describe('the ballot of a round that is over', () => {
    beforeEach(() => {
      records.list.mockResolvedValue([
        { ...round, status: 'over', messages: [message(0), message(1)] },
      ]);
    });

    it('says so, and is not touched again', async () => {
      await expect(service.sync(never)).resolves.toBe('done');

      expect(messages.build).toHaveBeenCalledWith(expect.anything(), {
        status: 'over',
      });
      expect(channelMessages.editMessage).toHaveBeenCalledTimes(2);
      expect(records.markClosed).toHaveBeenCalledWith(
        expect.objectContaining({ competitionId: 32, round: 'voting' }),
        NOW,
      );
    });

    it('posts a part the ballot newly needs before closing it', async () => {
      messages.build.mockReturnValue([body('one'), body('two'), body('three')]);
      records.addMessage.mockReset().mockResolvedValue(message(2));
      channelMessages.postMessage.mockReset().mockResolvedValue('902');

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.postMessage.mock.calls).toEqual([
        ['700', body('three'), expect.objectContaining({ postId: '900' })],
      ]);
      expect(records.addMessage).toHaveBeenCalledWith(
        expect.objectContaining({ position: 2, discordMessageId: '902' }),
      );
      expect(records.markClosed).toHaveBeenCalledTimes(1);
    });

    it('stays open when a newly needed part cannot be posted', async () => {
      messages.build.mockReturnValue([body('one'), body('two'), body('three')]);
      channelMessages.postMessage.mockReset().mockRejectedValue(failure);

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(records.markClosed).not.toHaveBeenCalled();
    });

    it('stays open when shutdown begins before a newly needed part', async () => {
      messages.build.mockReturnValue([body('one'), body('two'), body('three')]);
      const stop = vi
        .fn<() => boolean>()
        .mockReturnValueOnce(false)
        .mockReturnValue(true);

      await service.sync(stop);

      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(records.markClosed).not.toHaveBeenCalled();
    });

    it('gets no new part when one of its own was deleted', async () => {
      messages.build.mockReturnValue([body('one'), body('two'), body('three')]);
      channelMessages.editMessage.mockResolvedValueOnce(false);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(records.markClosed).toHaveBeenCalledTimes(1);
    });

    it('finds a deleted post before adding a part to unchanged ones', async () => {
      await service.sync(never);
      records.list.mockResolvedValue([
        {
          ...round,
          status: 'over',
          messages: records.setContentHash.mock.calls.map(
            ([, contentHash], index) => message(index, contentHash),
          ),
        },
      ]);
      messages.build.mockReturnValue([body('one'), body('two'), body('three')]);
      channelMessages.editMessage.mockResolvedValue(false);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.postMessage).not.toHaveBeenCalled();
    });

    it('says so but stays open until every link could be looked up', async () => {
      content.read
        .mockResolvedValueOnce(reading(true))
        .mockResolvedValueOnce(reading());

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(channelMessages.editMessage).toHaveBeenCalledTimes(2);
      expect(records.markClosed).not.toHaveBeenCalled();
      expect(errorLog.logError).not.toHaveBeenCalled();

      await expect(service.sync(never)).resolves.toBe('done');

      expect(records.markClosed).toHaveBeenCalledTimes(1);
    });

    it('keeps a deleted first part on record while a link is missing', async () => {
      content.read.mockResolvedValue(reading(true));
      channelMessages.editMessage.mockResolvedValueOnce(false);

      await expect(service.sync(never)).resolves.toBe('failed');

      // The next check needs its id to find the second part in a forum post.
      expect(records.markRemoved).not.toHaveBeenCalled();
    });

    it('is not posted again when somebody deleted it', async () => {
      channelMessages.editMessage.mockResolvedValue(false);

      await expect(service.sync(never)).resolves.toBe('done');

      expect(channelMessages.postMessage).not.toHaveBeenCalled();
      expect(records.markRemoved).toHaveBeenCalledTimes(2);
    });

    it('is tried again after a failed edit', async () => {
      channelMessages.editMessage.mockRejectedValue(failure);

      await expect(service.sync(never)).resolves.toBe('failed');
      expect(records.markClosed).not.toHaveBeenCalled();
    });

    it('keeps a deleted first part on record until the rest is edited', async () => {
      channelMessages.editMessage
        .mockResolvedValueOnce(false)
        .mockRejectedValueOnce(failure);

      await expect(service.sync(never)).resolves.toBe('failed');

      expect(records.markRemoved).not.toHaveBeenCalled();
    });
  });

  it('goes on with the next ballot after a failure', async () => {
    records.list.mockResolvedValue([
      pending,
      { ...pending, competitionId: 33 },
    ]);
    channelMessages.postMessage.mockReset();
    channelMessages.postMessage
      .mockRejectedValueOnce(failure)
      .mockResolvedValue('950');

    await expect(service.sync(never)).resolves.toBe('failed');
    expect(defined(records.start.mock.calls[0])[0]).toMatchObject({
      competitionId: 33,
    });
  });

  it('reports a failure to read the ballots', async () => {
    records.list.mockRejectedValue(failure);

    await expect(service.sync(never)).resolves.toBe('failed');
    expect(errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to read the voting ballots',
      failure,
    );
  });

  it('tells admins once that there is no channel to vote in', async () => {
    config.getNominationsDiscordChannelId.mockReturnValue(undefined);

    await expect(service.sync(never)).resolves.toBe('done');
    await service.sync(never);

    expect(reporter.report.mock.calls).toEqual([
      [
        'Season MVP voting cannot start for Season 32: NOMINATIONS_DISCORD_CHANNEL_ID is not set. Set it and restart the bot to post the ballot.',
      ],
    ]);
    expect(records.start).not.toHaveBeenCalled();
  });

  it('says nothing about the channel while no ballot waits for it', async () => {
    config.getNominationsDiscordChannelId.mockReturnValue(undefined);
    records.list.mockResolvedValue([]);

    await service.sync(never);

    expect(reporter.report).not.toHaveBeenCalled();
  });
});
