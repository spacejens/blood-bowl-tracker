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

const CLAIMANT = { teamId: 5, teamName: 'Crushers', player: undefined };
const SETTLED = { playerId: 2, settledAt: SETTLED_AT, silent: false };

describe('BountySettlementAnnouncerService corrections', () => {
  let h: AnnouncerHarness;
  /** Every Discord post, id store and delete, in the order they were made. */
  let calls: string[];

  beforeEach(async () => {
    h = await createAnnouncerHarness();
    calls = [];
    h.channelMessages.postMessage.mockImplementation((channelId) => {
      calls.push(`post ${channelId}`);
      return Promise.resolve('222');
    });
    h.bounties.setSettlementMessageId.mockImplementation(
      (bountyIds, messageId) => {
        calls.push(`store ${bountyIds.join(',')} ${messageId}`);
        return Promise.resolve();
      },
    );
    h.channelMessages.deleteMessage.mockImplementation(
      (channelId, messageId) => {
        calls.push(`delete ${channelId} ${messageId}`);
        return Promise.resolve();
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** One bounty corrected at the event's instant, from a message alone. */
  function correctOne(): void {
    const corrected = settledBounty({ id: 7, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([corrected]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([corrected]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
  }

  it('replaces the message: posts the whole group, stores the new id on it, then deletes the old one', async () => {
    const corrected = settledBounty({
      id: 7,
      claimingPlayerId: null,
      settlementMessageId: '111',
    });
    const group = [
      settledBounty({
        id: 6,
        claimingPlayerId: null,
        settlementMessageId: '111',
      }),
      corrected,
    ];
    h.bountiesQueries.findSettledAt.mockResolvedValue([corrected]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue(group);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.bountiesQueries.findBySettlementMessageId).toHaveBeenCalledWith(
      '111',
    );
    expect(h.bountiesQueries.findClaimant).toHaveBeenCalledWith({
      teamEraId: 30,
      playerId: null,
    });
    expect(h.message.build).toHaveBeenCalledWith({
      player: MESSAGE_PLAYER,
      outcome: 'claimed',
      bounties: group,
      claimant: CLAIMANT,
    });
    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
    expect(calls).toEqual(['post 900', 'store 6,7 222', 'delete 900 111']);
    expect(h.errorLog.logError).not.toHaveBeenCalled();
  });

  it('builds a killed group corrected to claimed with its current outcome and claimant', async () => {
    const group = [
      settledBounty({ id: 6, claimingPlayerId: 9, settlementMessageId: '111' }),
    ];
    h.bountiesQueries.findSettledAt.mockResolvedValue(group);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue(group);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findClaimant).toHaveBeenCalledWith({
      teamEraId: 30,
      playerId: 9,
    });
    expect(h.message.build).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'claimed', claimant: CLAIMANT }),
    );
    expect(calls).toEqual(['post 900', 'store 6 222', 'delete 900 111']);
  });

  it('takes the outcome from the group, not from the settled bounty', async () => {
    const corrected = settledBounty({ id: 7, settlementMessageId: '111' });
    const group = [
      settledBounty({
        id: 6,
        outcome: 'killed',
        claimingTeamEraId: null,
        claimingPlayerId: null,
        settlementMessageId: '111',
      }),
      corrected,
    ];
    h.bountiesQueries.findSettledAt.mockResolvedValue([corrected]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue(group);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findClaimant).not.toHaveBeenCalled();
    expect(h.message.build).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'killed', claimant: undefined }),
    );
  });

  it('replaces each distinct message once, storing each new id on its own group', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 6, settlementMessageId: '111' }),
      settledBounty({ id: 7, settlementMessageId: '111' }),
      settledBounty({ id: 8, settlementMessageId: '333' }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockImplementation((id) =>
      Promise.resolve(
        id === '111'
          ? [
              settledBounty({ id: 6, settlementMessageId: id }),
              settledBounty({ id: 7, settlementMessageId: id }),
            ]
          : [settledBounty({ id: 8, settlementMessageId: id })],
      ),
    );
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.postMessage
      .mockImplementationOnce(() => {
        calls.push('post 900');
        return Promise.resolve('444');
      })
      .mockImplementationOnce(() => {
        calls.push('post 900');
        return Promise.resolve('555');
      });

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findBySettlementMessageId).toHaveBeenCalledTimes(
      2,
    );
    expect(calls).toEqual([
      'post 900',
      'store 6,7 444',
      'delete 900 111',
      'post 900',
      'store 8 555',
      'delete 900 333',
    ]);
  });

  it('posts fresh bounties and replaces corrected ones in the same run', async () => {
    const corrected = settledBounty({ id: 6, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      corrected,
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([corrected]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.postMessage
      .mockImplementationOnce(() => {
        calls.push('post 900');
        return Promise.resolve('222');
      })
      .mockImplementationOnce(() => {
        calls.push('post 900');
        return Promise.resolve('444');
      });

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(calls).toEqual([
      'post 900',
      'store 7 222',
      'post 900',
      'store 6 444',
      'delete 900 111',
    ]);
  });

  it('does not replace the message it just posted', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findBySettlementMessageId).not.toHaveBeenCalled();
    expect(calls).toEqual(['post 900', 'store 7 222']);
  });

  it('replaces a message someone deleted by hand like any other', async () => {
    correctOne();
    // Deleting a message that no longer exists counts as deleted.
    h.channelMessages.deleteMessage.mockResolvedValue(undefined);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.channelMessages.postMessage).toHaveBeenCalledWith('900', BODY, {
      photo: undefined,
      title: TITLE,
    });
    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith([7], '222');
    expect(h.channelMessages.deleteMessage).toHaveBeenCalledWith('900', '111');
    expect(h.errorLog.logError).not.toHaveBeenCalled();
  });

  it('skips a message that no longer announces any bounty', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7, settlementMessageId: '111' }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([]);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.message.build).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('logs a failed delete of the old message and still resolves, keeping the new id', async () => {
    const failure = new Error('Discord is down');
    correctOne();
    h.channelMessages.deleteMessage.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith([7], '222');
    expect(h.errorLog.logError).toHaveBeenCalledTimes(1);
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to delete bounty settlement message 111 in channel 900 of player 2, replaced by message 222; it stays posted until deleted by hand',
      failure,
    );
  });

  it('deletes the new message, keeps the old one and rejects when the new id cannot be stored', async () => {
    const failure = new Error('database gone');
    correctOne();
    h.bounties.setSettlementMessageId.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.channelMessages.deleteMessage).toHaveBeenCalledTimes(1);
    expect(h.channelMessages.deleteMessage).toHaveBeenCalledWith('900', '222');
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (replacing message 111, posted message 222)',
      failure,
    );
  });

  it('rejects a failed post, storing nothing and keeping the old message', async () => {
    const failure = new Error('Discord is down');
    correctOne();
    h.channelMessages.postMessage.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.bounties.setSettlementMessageId).not.toHaveBeenCalled();
    expect(h.channelMessages.deleteMessage).not.toHaveBeenCalled();
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (replacing message 111)',
      failure,
    );
  });

  it('names the fresh message too when a replacement after it fails', async () => {
    const failure = new Error('Discord is down');
    const corrected = settledBounty({ id: 6, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      corrected,
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([corrected]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.postMessage
      .mockResolvedValueOnce('222')
      .mockRejectedValueOnce(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith([7], '222');
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (posted message 222, replacing message 111)',
      failure,
    );
  });

  it('rejects a group whose outcome is not a settlement', async () => {
    const corrected = settledBounty({ id: 7, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([corrected]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([
      settledBounty({ id: 7, outcome: 'removed', settlementMessageId: '111' }),
    ]);

    await expect(h.service.announce(SETTLED)).rejects.toThrow(
      'Bounty 7 is not settled (outcome removed)',
    );

    expect(calls).toEqual([]);
  });

  it('replaces posted bounties on a retry rather than posting them next to their message', async () => {
    const posted = settledBounty({ id: 7, settlementMessageId: '222' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.postMessage.mockImplementation(() => {
      calls.push('post 900');
      return Promise.resolve('444');
    });

    await h.service.announce(SETTLED);

    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
    expect(calls).toEqual(['post 900', 'store 7 444', 'delete 900 222']);
  });
});
