import { DiscordRestService } from '@blood-bowl-tracker/production-access';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { ReadTpFeedHistoryService } from './read-tp-feed-history.service';
import { SnowflakeOrderService } from './snowflake-order.service';
import type { TpFeedHistoryIndex } from './tp-feed-history-index.service';
import { TpFeedHistoryIndexService } from './tp-feed-history-index.service';
import type { TpFeedHistoryState } from './tp-feed-history-store.service';
import { TpFeedHistoryStoreService } from './tp-feed-history-store.service';
import type { TpFeedMessage } from './tp-feed-message.schema';

const CHANNEL = '222';
const DATA_DIR = '/repo/tools/import-manual-planner-cli/data/tp-feed-222';
const EMPTY_INDEX: TpFeedHistoryIndex = {
  reports: {},
  fired: [],
  unparsed: [],
};

/** `count` messages, newest first as Discord returns them. */
function messages(newest: number, count: number): TpFeedMessage[] {
  return Array.from({ length: count }, (_, i) => ({
    id: String(newest - i),
    timestamp: '2026-01-01T00:00:00.000+00:00',
    embeds: [],
  }));
}

function state(overrides: Partial<TpFeedHistoryState>): TpFeedHistoryState {
  return {
    guildId: '111',
    newestId: null,
    oldestId: null,
    reachedStart: false,
    includesFired: true,
    ...overrides,
  };
}

describe('ReadTpFeedHistoryService', () => {
  let service: ReadTpFeedHistoryService;
  let discordRest: MockProxy<DiscordRestService>;
  let store: MockProxy<TpFeedHistoryStoreService>;
  let index: MockProxy<TpFeedHistoryIndexService>;

  beforeEach(async () => {
    discordRest = mock<DiscordRestService>();
    store = mock<TpFeedHistoryStoreService>();
    index = mock<TpFeedHistoryIndexService>();
    store.readState.mockResolvedValue(undefined);
    store.readMessages.mockResolvedValue([]);
    store.directory.mockResolvedValue(DATA_DIR);
    store.saveMessage.mockResolvedValue(true);
    index.isEvidence.mockReturnValue(false);
    index.build.mockReturnValue(EMPTY_INDEX);
    discordRest.getChannel.mockResolvedValue({ id: CHANNEL, guild_id: '111' });

    // SnowflakeOrderService is pure and dependency-free, so it is passed
    // real (CLAUDE.md's pure decision-service carve-out).
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReadTpFeedHistoryService,
        SnowflakeOrderService,
        { provide: DiscordRestService, useValue: discordRest },
        { provide: TpFeedHistoryStoreService, useValue: store },
        { provide: TpFeedHistoryIndexService, useValue: index },
      ],
    }).compile();
    service = moduleRef.get(ReadTpFeedHistoryService);
  });

  describe('input validation', () => {
    it('rejects a non-numeric channel id before touching Discord or the disk', async () => {
      await expect(service.run('abc')).rejects.toThrow(/snowflake/v);
      expect(store.readState).not.toHaveBeenCalled();
      expect(discordRest.getChannel).not.toHaveBeenCalled();
    });

    it.each(['123abc', 'abc123'])(
      'rejects the channel id %s that has digits only partly',
      async (channelId) => {
        await expect(service.run(channelId)).rejects.toThrow(/snowflake/v);
        expect(store.readState).not.toHaveBeenCalled();
      },
    );

    it.each([0, -1, 2.5, Number.NaN])(
      'rejects max pages %s before touching Discord or the disk',
      async (maxPages) => {
        await expect(service.run(CHANNEL, maxPages)).rejects.toThrow(
          /max pages must be a positive integer/v,
        );
        expect(store.readState).not.toHaveBeenCalled();
      },
    );
  });

  it('reads a channel from its newest message back to its start on a first run', async () => {
    discordRest.getRecentMessages
      .mockResolvedValueOnce(messages(1100, 100))
      .mockResolvedValueOnce(messages(1000, 50));

    const summary = await service.run(CHANNEL);

    expect(discordRest.getRecentMessages.mock.calls).toEqual([
      [CHANNEL, 100, undefined],
      [CHANNEL, 100, '1001'],
    ]);
    expect(discordRest.getMessagesAfter).not.toHaveBeenCalled();
    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ newestId: '1100', oldestId: '951', reachedStart: true }),
    );
    expect(summary).toEqual({
      channelId: CHANNEL,
      dataDir: DATA_DIR,
      pagesFetched: 2,
      messagesSeen: 150,
      newlySavedMessages: 0,
      fired: 0,
      unparsed: 0,
      reachedStart: true,
      stoppedByError: null,
    });
  });

  it('saves the state after every page', async () => {
    discordRest.getRecentMessages
      .mockResolvedValueOnce(messages(1100, 100))
      .mockResolvedValueOnce([]);

    await service.run(CHANNEL);

    expect(store.writeState.mock.calls).toEqual([
      [CHANNEL, state({ newestId: '1100', oldestId: '1001' })],
      [
        CHANNEL,
        state({ newestId: '1100', oldestId: '1001', reachedStart: true }),
      ],
    ]);
  });

  it('marks an empty channel as read to its start', async () => {
    discordRest.getRecentMessages.mockResolvedValueOnce([]);

    const summary = await service.run(CHANNEL);

    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ reachedStart: true }),
    );
    expect(summary.reachedStart).toBe(true);
  });

  it('refuses a channel outside a server, writing nothing', async () => {
    discordRest.getChannel.mockResolvedValue({ id: CHANNEL });

    await expect(service.run(CHANNEL)).rejects.toThrow(
      'Channel 222 is not a server channel (Discord returned no guild_id), ' +
        'so message links cannot be built.',
    );
    expect(store.writeState).not.toHaveBeenCalled();
    expect(store.writeIndex).not.toHaveBeenCalled();
  });

  it('resumes from saved state: catches up on newer messages, then continues backwards', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300' }),
    );
    discordRest.getMessagesAfter.mockResolvedValueOnce(messages(502, 2));
    discordRest.getRecentMessages.mockResolvedValueOnce([]);

    await service.run(CHANNEL);

    expect(discordRest.getChannel).not.toHaveBeenCalled();
    expect(discordRest.getMessagesAfter).toHaveBeenCalledWith(
      CHANNEL,
      100,
      '500',
    );
    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      CHANNEL,
      100,
      '300',
    );
    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ newestId: '502', oldestId: '300', reachedStart: true }),
    );
  });

  it('keeps catching up while pages of newer messages come back full', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '1', reachedStart: true }),
    );
    discordRest.getMessagesAfter
      .mockResolvedValueOnce(messages(600, 100))
      .mockResolvedValueOnce([]);

    await service.run(CHANNEL);

    expect(discordRest.getMessagesAfter.mock.calls).toEqual([
      [CHANNEL, 100, '500'],
      [CHANNEL, 100, '600'],
    ]);
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ newestId: '600', oldestId: '1', reachedStart: true }),
    );
  });

  it('starts over when the saved state has fetched nothing yet', async () => {
    store.readState.mockResolvedValue(state({ reachedStart: true }));
    discordRest.getRecentMessages.mockResolvedValueOnce([]);

    await service.run(CHANNEL);

    expect(discordRest.getChannel).toHaveBeenCalledWith(CHANNEL);
    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      CHANNEL,
      100,
      undefined,
    );
  });

  it('reads the channel again from its start when the saved history lacks fired players', async () => {
    store.readState.mockResolvedValue(
      state({
        newestId: '500',
        oldestId: '1',
        reachedStart: true,
        includesFired: false,
      }),
    );
    discordRest.getRecentMessages.mockResolvedValueOnce(messages(600, 2));

    await service.run(CHANNEL);

    expect(discordRest.getMessagesAfter).not.toHaveBeenCalled();
    expect(discordRest.getRecentMessages).toHaveBeenCalledWith(
      CHANNEL,
      100,
      undefined,
    );
    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ newestId: '600', oldestId: '599', reachedStart: true }),
    );
  });

  it('saves no state when reading again from the start fails on its first page', async () => {
    store.readState.mockResolvedValue(
      state({
        newestId: '500',
        oldestId: '1',
        reachedStart: true,
        includesFired: false,
      }),
    );
    discordRest.getRecentMessages.mockRejectedValueOnce(new Error('boom'));

    const summary = await service.run(CHANNEL);

    // The old state stays on disk, so the next run starts over again.
    expect(store.writeState).not.toHaveBeenCalled();
    expect(summary.stoppedByError).toBe('boom');
  });

  it('stops after max pages without reaching the start', async () => {
    discordRest.getRecentMessages.mockResolvedValue(messages(1100, 100));

    const summary = await service.run(CHANNEL, 1);

    expect(discordRest.getRecentMessages).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ pagesFetched: 1, reachedStart: false });
  });

  it('counts catch-up pages towards max pages', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300' }),
    );
    discordRest.getMessagesAfter
      .mockResolvedValueOnce(messages(600, 100))
      .mockResolvedValueOnce(messages(700, 100));

    const summary = await service.run(CHANNEL, 2);

    expect(discordRest.getMessagesAfter).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({ pagesFetched: 2, stoppedByError: null });
    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
  });

  describe('max pages budget for the catch-up phase', () => {
    it('does not spend the budget on an empty catch-up page, so one-page reruns advance backwards', async () => {
      const afterFirstRun = state({ newestId: '5000', oldestId: '3900' });
      const afterSecondRun = state({ newestId: '5000', oldestId: '3800' });
      store.readState
        .mockResolvedValueOnce(state({ newestId: '5000', oldestId: '4000' }))
        .mockResolvedValueOnce(afterFirstRun);
      discordRest.getMessagesAfter.mockResolvedValue([]);
      discordRest.getRecentMessages
        .mockResolvedValueOnce(messages(3999, 100))
        .mockResolvedValueOnce(messages(3899, 100));

      const first = await service.run(CHANNEL, 1);
      const second = await service.run(CHANNEL, 1);

      expect(first).toMatchObject({ pagesFetched: 2 });
      expect(second).toMatchObject({ pagesFetched: 2 });
      expect(store.writeState).toHaveBeenCalledWith(CHANNEL, afterFirstRun);
      expect(store.writeState).toHaveBeenLastCalledWith(
        CHANNEL,
        afterSecondRun,
      );
    });

    it('does not spend the budget on a short catch-up page', async () => {
      store.readState.mockResolvedValue(
        state({ newestId: '500', oldestId: '300' }),
      );
      discordRest.getMessagesAfter.mockResolvedValueOnce(messages(510, 10));
      discordRest.getRecentMessages.mockResolvedValueOnce(messages(299, 100));

      const summary = await service.run(CHANNEL, 1);

      expect(discordRest.getRecentMessages).toHaveBeenCalledTimes(1);
      expect(summary).toMatchObject({ pagesFetched: 2, stoppedByError: null });
    });

    it('spends the budget on a full catch-up page', async () => {
      store.readState.mockResolvedValue(
        state({ newestId: '500', oldestId: '300' }),
      );
      discordRest.getMessagesAfter.mockResolvedValueOnce(messages(600, 100));

      const summary = await service.run(CHANNEL, 1);

      expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
      expect(summary).toMatchObject({ pagesFetched: 1, stoppedByError: null });
    });
  });

  it('saves only evidence messages and counts only newly saved ones', async () => {
    const page = messages(3, 3);
    discordRest.getRecentMessages.mockResolvedValueOnce(page);
    index.isEvidence
      .mockReturnValueOnce(true)
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    store.saveMessage.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const summary = await service.run(CHANNEL);

    expect(store.saveMessage.mock.calls).toEqual([
      [CHANNEL, page[0]],
      [CHANNEL, page[2]],
    ]);
    expect(summary).toMatchObject({ messagesSeen: 3, newlySavedMessages: 1 });
  });

  it('stops cleanly when a page fails, keeping the state of the pages before it', async () => {
    discordRest.getRecentMessages
      .mockResolvedValueOnce(messages(1100, 100))
      .mockRejectedValueOnce(new Error('Discord API request failed: 429'));

    const summary = await service.run(CHANNEL);

    expect(store.writeState).toHaveBeenCalledTimes(1);
    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ newestId: '1100', oldestId: '1001' }),
    );
    expect(store.writeIndex).toHaveBeenCalled();
    expect(summary).toMatchObject({
      pagesFetched: 1,
      reachedStart: false,
      stoppedByError: 'Discord API request failed: 429',
    });
  });

  it('describes a failure that is not an Error', async () => {
    discordRest.getRecentMessages.mockRejectedValueOnce('socket hang up');

    const summary = await service.run(CHANNEL);

    expect(summary.stoppedByError).toBe('socket hang up');
  });

  it('stops cleanly on a page of an unexpected shape', async () => {
    discordRest.getRecentMessages.mockResolvedValueOnce([{ id: 'x' }]);

    const summary = await service.run(CHANNEL);

    expect(summary.stoppedByError).toMatch(/unexpected shape/v);
    expect(store.writeState).not.toHaveBeenCalled();
  });

  it('stops when a catch-up page does not advance the cursor', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300', reachedStart: true }),
    );
    discordRest.getMessagesAfter.mockResolvedValueOnce(messages(500, 100));

    const summary = await service.run(CHANNEL);

    expect(discordRest.getMessagesAfter).toHaveBeenCalledTimes(1);
    expect(store.writeState).not.toHaveBeenCalled();
    expect(summary.stoppedByError).toBe(
      'Discord returned a page that does not move past after=500, ' +
        'so paging stopped.',
    );
    expect(store.writeIndex).toHaveBeenCalled();
  });

  it('stops when a backwards page does not advance the cursor', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300' }),
    );
    discordRest.getMessagesAfter.mockResolvedValueOnce([]);
    discordRest.getRecentMessages.mockResolvedValueOnce(messages(400, 100));

    const summary = await service.run(CHANNEL);

    expect(discordRest.getRecentMessages).toHaveBeenCalledTimes(1);
    expect(store.writeState).not.toHaveBeenCalled();
    expect(summary.stoppedByError).toBe(
      'Discord returned a page that does not move past before=300, ' +
        'so paging stopped.',
    );
    expect(summary.reachedStart).toBe(false);
    expect(store.writeIndex).toHaveBeenCalled();
  });

  it('stops when a backwards page ends exactly at the cursor it started from', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300' }),
    );
    discordRest.getMessagesAfter.mockResolvedValueOnce([]);
    discordRest.getRecentMessages.mockResolvedValueOnce(messages(350, 51));

    const summary = await service.run(CHANNEL);

    expect(discordRest.getRecentMessages).toHaveBeenCalledTimes(1);
    expect(store.writeState).not.toHaveBeenCalled();
    expect(summary.stoppedByError).toMatch(/does not move past before=300/v);
  });

  it('advances both cursors correctly from a page in ascending order', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300' }),
    );
    discordRest.getMessagesAfter
      .mockResolvedValueOnce(messages(600, 100).reverse())
      .mockResolvedValueOnce([]);
    discordRest.getRecentMessages.mockResolvedValueOnce(
      messages(299, 2).reverse(),
    );

    await service.run(CHANNEL);

    expect(discordRest.getMessagesAfter).toHaveBeenLastCalledWith(
      CHANNEL,
      100,
      '600',
    );
    expect(store.writeState).toHaveBeenLastCalledWith(
      CHANNEL,
      state({ newestId: '600', oldestId: '298', reachedStart: true }),
    );
  });

  it('does not read backwards after a failed catch-up', async () => {
    store.readState.mockResolvedValue(
      state({ newestId: '500', oldestId: '300' }),
    );
    discordRest.getMessagesAfter.mockRejectedValueOnce(new Error('boom'));

    const summary = await service.run(CHANNEL);

    expect(discordRest.getRecentMessages).not.toHaveBeenCalled();
    expect(summary.stoppedByError).toBe('boom');
  });

  it('rebuilds the index from every saved message and reports the fired and unparsed counts', async () => {
    const saved = messages(7, 2);
    const built: TpFeedHistoryIndex = {
      reports: {},
      fired: [
        {
          messageId: '6',
          link: 'l',
          timestamp: new Date('2026-01-01T00:00:00.000Z'),
          teamName: 'T',
          playerNumber: '1',
          playerName: 'A',
          position: 'B',
          rosterLink: 'r',
        },
      ],
      unparsed: [{ reason: 'r', messageId: '7', link: 'l' }],
    };
    store.readMessages.mockResolvedValue(saved);
    index.build.mockReturnValue(built);
    discordRest.getRecentMessages.mockResolvedValueOnce([]);

    const summary = await service.run(CHANNEL);

    expect(index.build).toHaveBeenCalledWith({
      messages: saved,
      guildId: '111',
      channelId: CHANNEL,
    });
    expect(store.writeIndex).toHaveBeenCalledWith(CHANNEL, built);
    expect(summary.fired).toBe(1);
    expect(summary.unparsed).toBe(1);
  });

  it('feeds the index only what the store holds, so overlapping pages and reruns add no duplicates', async () => {
    const overlapping = messages(1100, 100);
    const stored = messages(1100, 100).reverse();
    store.readState.mockResolvedValue(
      state({ newestId: '1050', oldestId: '1001' }),
    );
    // The catch-up page re-delivers messages that are already saved.
    discordRest.getMessagesAfter.mockResolvedValueOnce(overlapping);
    discordRest.getMessagesAfter.mockResolvedValueOnce([]);
    discordRest.getRecentMessages.mockResolvedValueOnce([]);
    index.isEvidence.mockReturnValue(true);
    store.saveMessage.mockResolvedValue(false);
    store.readMessages.mockResolvedValue(stored);

    const summary = await service.run(CHANNEL);

    expect(summary.newlySavedMessages).toBe(0);
    expect(index.build).toHaveBeenCalledTimes(1);
    const input = defined(index.build.mock.calls[0]?.[0]);
    expect(input.messages).toBe(stored);
    expect(new Set(input.messages.map((m) => m.id)).size).toBe(
      input.messages.length,
    );
  });
});
