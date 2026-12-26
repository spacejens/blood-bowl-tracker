import { defined } from '@blood-bowl-tracker/test-support';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnnouncerHarness } from './bounty-settlement-announcer.test-helpers';
import {
  BODY,
  createAnnouncerHarness,
  PHOTO,
  SETTLED_AT,
  settledBounty,
  TITLE,
} from './bounty-settlement-announcer.test-helpers';

const SETTLED = { playerId: 2, settledAt: SETTLED_AT, silent: false };
const OLD_PHOTO = { name: 'wanted.jpg', data: Buffer.from('jpg') };

describe('BountySettlementAnnouncerService photos', () => {
  let h: AnnouncerHarness;

  beforeEach(async () => {
    h = await createAnnouncerHarness();
    h.bountiesQueries.findClaimant.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('copies the wanted photo into the fresh settlement message', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findAnnouncementMessageId.mockResolvedValue('500');
    h.channelMessages.readPhoto.mockResolvedValue(PHOTO);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findAnnouncementMessageId).toHaveBeenCalledWith(2);
    expect(h.channelMessages.readPhoto).toHaveBeenCalledWith('900', '500');
    expect(h.message.build).toHaveBeenCalledWith(
      expect.objectContaining({ photoName: 'wanted.png' }),
    );
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: PHOTO,
      title: TITLE,
    });
  });

  it('reads the wanted photo before posting and takes the wanted post down last', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findAnnouncementMessageId.mockResolvedValue('500');
    h.channelMessages.readPhoto.mockResolvedValue(PHOTO);

    await h.service.announce(SETTLED);

    const order = [
      h.channelMessages.readPhoto,
      h.channelMessages.postMessage,
      h.announcements.refresh,
    ].map((fn) => defined(fn.mock.invocationCallOrder[0]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('keeps the old settlement photo when a correction finds both it and a wanted photo', async () => {
    const posted = settledBounty({ id: 3, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.bountiesQueries.findAnnouncementMessageId.mockResolvedValue('500');
    h.channelMessages.readPhoto.mockImplementation((_channel, messageId) =>
      Promise.resolve(messageId === '111' ? OLD_PHOTO : PHOTO),
    );

    await h.service.announce(SETTLED);

    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: OLD_PHOTO,
      title: TITLE,
    });
  });

  it('falls back to the wanted photo when the old settlement message has none', async () => {
    const posted = settledBounty({ id: 3, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.bountiesQueries.findAnnouncementMessageId.mockResolvedValue('500');
    h.channelMessages.readPhoto.mockImplementation((_channel, messageId) =>
      Promise.resolve(messageId === '111' ? undefined : PHOTO),
    );

    await h.service.announce(SETTLED);

    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: PHOTO,
      title: TITLE,
    });
  });

  it('takes a replaced message’s photo from the old message when there is no wanted photo', async () => {
    const posted = settledBounty({ id: 3, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.channelMessages.readPhoto.mockResolvedValue(OLD_PHOTO);

    await h.service.announce(SETTLED);

    expect(h.channelMessages.readPhoto).toHaveBeenCalledWith('900', '111');
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: OLD_PHOTO,
      title: TITLE,
    });
    expect(
      h.channelMessages.readPhoto.mock.invocationCallOrder[0],
    ).toBeLessThan(
      defined(h.channelMessages.deleteMessage.mock.invocationCallOrder[0]),
    );
  });

  it('logs a failed read of the wanted photo and posts without one', async () => {
    const error = new Error('Missing Access');
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findAnnouncementMessageId.mockResolvedValue('500');
    h.channelMessages.readPhoto.mockRejectedValue(error);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to read the photo of message 500 in channel 900 of player 2; the settlement message is posted without it',
      error,
    );
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
  });

  it('logs a failed read of the old settlement photo and posts without one', async () => {
    const error = new Error('Missing Access');
    const posted = settledBounty({ id: 3, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.channelMessages.readPhoto.mockRejectedValue(error);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to read the photo of message 111 in channel 900 of player 2; the settlement message is posted without it',
      error,
    );
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
  });

  it('copies nothing for a silent settlement', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);

    await h.service.announce({ ...SETTLED, silent: true });

    expect(h.bountiesQueries.findAnnouncementMessageId).not.toHaveBeenCalled();
    expect(h.channelMessages.readPhoto).not.toHaveBeenCalled();
    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
  });

  it('copies nothing without a bounties channel', async () => {
    h.config.getBountiesDiscordChannelId.mockReturnValue(undefined);
    h.announcements.refresh.mockResolvedValue('not-configured');
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);

    await h.service.announce(SETTLED);

    expect(h.channelMessages.readPhoto).not.toHaveBeenCalled();
    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
  });

  it('finds the wanted photo still in place when retried after a failed takedown', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValueOnce([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findAnnouncementMessageId.mockResolvedValue('500');
    h.channelMessages.readPhoto.mockResolvedValue(PHOTO);
    h.announcements.refresh.mockResolvedValueOnce('failed');

    await expect(h.service.announce(SETTLED)).rejects.toThrow(
      'Failed to take down the wanted announcement of player 2',
    );

    const posted = settledBounty({ id: 7, settlementMessageId: '222' });
    h.bountiesQueries.findSettledAt.mockResolvedValueOnce([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.channelMessages.postMessage.mockResolvedValue('333');

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.channelMessages.postMessage).toHaveBeenLastCalledWith(
      '900',
      BODY,
      { photo: PHOTO, title: TITLE },
    );
    expect(h.channelMessages.deleteMessage).toHaveBeenCalledWith('900', '222');
    expect(h.announcements.refresh).toHaveBeenCalledTimes(2);
  });
});
