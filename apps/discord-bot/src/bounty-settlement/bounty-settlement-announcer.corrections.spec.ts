import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnnouncerHarness } from './bounty-settlement-announcer.test-helpers';
import {
  BODY,
  createAnnouncerHarness,
  MESSAGE_PLAYER,
  SETTLED_AT,
  settledBounty,
} from './bounty-settlement-announcer.test-helpers';

const CLAIMANT = { teamId: 5, teamName: 'Crushers', player: null };
const SETTLED = { playerId: 2, settledAt: SETTLED_AT, silent: false };

describe('BountySettlementAnnouncerService corrections', () => {
  let h: AnnouncerHarness;

  beforeEach(async () => {
    h = await createAnnouncerHarness();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('edits the existing message with the whole group, never re-posting it', async () => {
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
    expect(h.channelMessages.editMessage).toHaveBeenCalledWith(
      { channelId: '900', messageId: '111' },
      BODY,
    );
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
    expect(h.bounties.setSettlementMessageId).not.toHaveBeenCalled();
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

  it('edits each distinct message once', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 6, settlementMessageId: '111' }),
      settledBounty({ id: 7, settlementMessageId: '111' }),
      settledBounty({ id: 8, settlementMessageId: '333' }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockImplementation((id) =>
      Promise.resolve([settledBounty({ id: 1, settlementMessageId: id })]),
    );
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.bountiesQueries.findBySettlementMessageId).toHaveBeenCalledTimes(
      2,
    );
    expect(h.channelMessages.editMessage).toHaveBeenCalledTimes(2);
    expect(h.channelMessages.editMessage).toHaveBeenCalledWith(
      { channelId: '900', messageId: '111' },
      BODY,
    );
    expect(h.channelMessages.editMessage).toHaveBeenCalledWith(
      { channelId: '900', messageId: '333' },
      BODY,
    );
  });

  it('does not edit the message it just posted', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.channelMessages.postMessage).toHaveBeenCalledTimes(1);
    expect(h.channelMessages.editMessage).not.toHaveBeenCalled();
  });

  it('logs and resolves without re-posting when the message was deleted by hand', async () => {
    const corrected = settledBounty({ id: 7, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([corrected]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([corrected]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.editMessage.mockResolvedValue('missing');

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(Logger.prototype.log).toHaveBeenCalledWith(
      'Bounty settlement message 111 in channel 900 of player 2 was deleted by hand, so its correction is not posted',
    );
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
    expect(h.errorLog.logError).not.toHaveBeenCalled();
  });

  it('skips a message that no longer announces any bounty', async () => {
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      settledBounty({ id: 7, settlementMessageId: '111' }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([]);

    await expect(h.service.announce(SETTLED)).resolves.toBeUndefined();

    expect(h.message.build).not.toHaveBeenCalled();
    expect(h.channelMessages.editMessage).not.toHaveBeenCalled();
  });

  it('logs a rejected edit with the channel, player and message ids, and rethrows it', async () => {
    const failure = new Error('Discord is down');
    const corrected = settledBounty({ id: 7, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([corrected]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([corrected]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.editMessage.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (edited message 111)',
      failure,
    );
  });

  it('names both the posted and the edited message when an edit after a post fails', async () => {
    const failure = new Error('Discord is down');
    const corrected = settledBounty({ id: 6, settlementMessageId: '111' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([
      corrected,
      settledBounty({ id: 7 }),
    ]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([corrected]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);
    h.channelMessages.editMessage.mockRejectedValue(failure);

    await expect(h.service.announce(SETTLED)).rejects.toBe(failure);

    expect(h.bounties.setSettlementMessageId).toHaveBeenCalledWith([7], '222');
    expect(h.errorLog.logError).toHaveBeenCalledWith(
      expect.anything(),
      'Failed to announce the bounty settlement of player 2 in channel 900 (posted message 222, edited message 111)',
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

    expect(h.channelMessages.editMessage).not.toHaveBeenCalled();
  });

  it('finishes the job on a retry: posted bounties are edited, not posted again', async () => {
    const posted = settledBounty({ id: 7, settlementMessageId: '222' });
    h.bountiesQueries.findSettledAt.mockResolvedValue([posted]);
    h.bountiesQueries.findBySettlementMessageId.mockResolvedValue([posted]);
    h.bountiesQueries.findClaimant.mockResolvedValue(CLAIMANT);

    await h.service.announce(SETTLED);

    expect(h.announcements.refresh).toHaveBeenCalledWith(2);
    expect(h.channelMessages.postMessage).not.toHaveBeenCalled();
    expect(h.channelMessages.editMessage).toHaveBeenCalledWith(
      { channelId: '900', messageId: '222' },
      BODY,
    );
  });
});
