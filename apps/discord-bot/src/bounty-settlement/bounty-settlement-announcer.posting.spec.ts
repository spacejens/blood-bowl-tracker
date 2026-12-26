import { defined } from '@blood-bowl-tracker/test-support';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnnouncerHarness } from './bounty-settlement-announcer.test-helpers';
import {
  BODY,
  createAnnouncerHarness,
  MESSAGE_PLAYER,
  SETTLED_AT,
  settledBounty,
  TITLE,
} from './bounty-settlement-announcer.test-helpers';

const CLAIMANT = {
  teamId: 5,
  teamName: 'Crushers',
  player: {
    id: 9,
    name: 'Ork',
    positionId: 6,
    positionName: 'Blitzer',
    isStarPlayer: false,
  },
};
const SETTLED = { playerId: 2, settledAt: SETTLED_AT, silent: false };

describe('BountySettlementAnnouncerService posting', () => {
  let h: AnnouncerHarness;

  beforeEach(async () => {
    h = await createAnnouncerHarness();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does nothing when the event settled no bounty', async () => {
    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.bountiesQueries.findSettledAt).toHaveBeenCalledWith({
      playerId: 2,
      settledAt: SETTLED_AT,
    });
    expect(h.announcements.refresh).not.toHaveBeenCalled();
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('titles the post after the player and how the bounties were settled', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({
        id: 7,
        outcome: 'escaped_retired',
        claimingTeamEraId: null,
      }),
    ]);

    await h.service.announce(SETTLED);

    expect(h.message.postTitle).toHaveBeenCalledWith('Grim', 'escaped_retired');
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
  });

  it('takes down the wanted announcement after posting', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
    expect(h.announcements.refresh.mock.invocationCallOrder[0]).toBeGreaterThan(
      defined(h.bounties.setSettlementMessageId.mock.invocationCallOrder[0]),
    );
  });

  it('rejects after posting when the wanted announcement cannot be taken down', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.announcements.refresh.mockResolvedValue('failed');

    await expect(h.service.announce(SETTLED)).rejects.toThrow(
      'Failed to take down the wanted announcement of player 2',
    );

    expect(h.channelMessages.postMessage).toHaveBeenCalledTimes(1);
    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith([7], '222');
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (posted message 222)',
      expect.any(Error),
    );
  });

  it('only refreshes the wanted announcement for a silent settlement', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);

    await h.service.announce({ ...SETTLED, silent: true });

    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
    expect(h.players.findById).not.toHaveBeenCalled();
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
    expect(h.channelMessages.deleteMessage).not.toHaveBeenCalled();
  });

  it('posts nothing when no bounties channel is configured', async () => {
    h.config.getBountiesDiscordChannelId.mockReturnValue(undefined);
    h.announcements.refresh.mockResolvedValue('not-configured');
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
    expect(h.players.findById).not.toHaveBeenCalled();
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
  });

  it('warns and posts nothing when the player cannot be found', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.players.findById.mockResolvedValue(undefined);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.players.findById).toHaveBeenCalledWith(2);
    expect(Logger.prototype.warn).toHaveBeenCalledWith(
      'No player has id 2, so the settlement of their bounties is not announced',
    );
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
  });

  it('posts fresh claimed bounties with the claimant and stores the id on exactly those', async () => {
    const fresh = [
      settledBounty({ id: 7 }),
      settledBounty({ id: 8, payingTeamId: 6, payingTeamName: 'Gutters' }),
    ];
    const posted = settledBounty({ id: 3, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted, ...fresh]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findClaimant).toHaveBeenCalledWith({
      teamEraId: 30,
      playerId: 9,
    });
    expect(h.message.build).toHaveBeenCalledWith({
      player: MESSAGE_PLAYER,
      outcome: 'claimed',
      bounties: fresh,
      claimant: CLAIMANT,
    });
    expect(h.channelMessages.postMessage).toHaveBeenCalledTimes(1);
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledTimes(1);
    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith(
      [7, 8],
      '222',
    );
  });

  it('names no claimant when a claimed bounty holds no claiming team era', async () => {
    const fresh = [settledBounty({ id: 7, claimingTeamEraId: null })];
    h.bountiesQueries.findSettledAt.mockResolvedValue(fresh);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findClaimant).not.toHaveBeenCalled();
    expect(h.message.build).toHaveBeenCalledWith(
      expect.objectContaining({ claimant: undefined }),
    );
  });

  it('names no claimant when the claimant cannot be found', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findClaimant.mockResolvedValue(undefined);

    await h.service.announce(SETTLED);

    expect(h.message.build).toHaveBeenCalledWith(
      expect.objectContaining({ claimant: undefined }),
    );
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
  });

  it('looks up no claimant for an escape', async () => {
    const fresh = [
      settledBounty({
        id: 7,
        outcome: 'escaped_retired',
        claimingTeamEraId: null,
        claimingPlayerId: null,
      }),
    ];
    h.bountiesQueries.findSettledAt.mockResolvedValue(fresh);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findClaimant).not.toHaveBeenCalled();
    expect(h.message.build).toHaveBeenCalledWith({
      player: MESSAGE_PLAYER,
      outcome: 'escaped_retired',
      bounties: fresh,
      claimant: undefined,
    });
    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith([7], '222');
  });

  it('logs and rethrows a rejected post, storing nothing', async () => {
    const failure = new Error('Discord is down');
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.channelMessages.postMessage.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.bounties.setSettlementMessageId).not.toHaveBeenCalled();
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900',
      failure,
    );
  });

  it('deletes the posted message and rejects when its id cannot be stored', async () => {
    const failure = new Error('database gone');
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bounties.setSettlementMessageId.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.channelMessages.deleteMessage).toHaveBeenCalledWith('900', '222');
    expect(h.errorLog.logError).toHaveBeenCalledTimes(1);
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (posted message 222)',
      failure,
    );
  });

  it('logs a failed cleanup and still rejects with the store failure', async () => {
    const failure = new Error('database gone');
    const cleanupFailure = new Error('Discord is down');
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bounties.setSettlementMessageId.mockRejectedValue(failure);
    h.channelMessages.deleteMessage.mockRejectedValue(cleanupFailure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to delete bounty settlement message 222 in channel 900 of player 2, whose id could not be stored; it stays posted until deleted by hand',
      cleanupFailure,
    );
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (posted message 222)',
      failure,
    );
  });

  it('logs and rethrows a failed lookup of the settled bounties', async () => {
    const failure = new Error('database gone');
    h.bountiesQueries.findSettledAt.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900',
      failure,
    );
  });

  it('leaves the channel out of the failure log when none is configured', async () => {
    const failure = new Error('database gone');
    h.config.getBountiesDiscordChannelId.mockReturnValue(undefined);
    h.bountiesQueries.findSettledAt.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2',
      failure,
    );
  });
});
