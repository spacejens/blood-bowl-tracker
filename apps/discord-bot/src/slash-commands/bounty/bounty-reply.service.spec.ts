import { Test } from '@nestjs/testing';
import { MessageFlags } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  BOUNTY_BLANK_REASON_MESSAGE,
  BOUNTY_NO_TEAM_ERA_MESSAGE,
  BOUNTY_NOT_ACTIVE_MESSAGE,
  BOUNTY_NOT_FOUND_MESSAGE,
  BOUNTY_NOTHING_TO_EDIT_MESSAGE,
  BOUNTY_PLAYER_GONE_MESSAGE,
  BOUNTY_PLAYER_NOT_FOUND_MESSAGE,
  BOUNTY_SAME_TEAM_MESSAGE,
  BOUNTY_TEAM_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import type { BountyErrorKind } from './bounty-reply.service';
import { BountyReplyService } from './bounty-reply.service';

const BOUNTY = {
  playerName: 'Grim',
  payingTeamName: 'Reavers',
  amount: 50000,
  reason: 'Killed our thrower',
};

describe('BountyReplyService', () => {
  let service: BountyReplyService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [BountyReplyService, NumberFormatterService],
    }).compile();
    service = moduleRef.get(BountyReplyService);
  });

  it('confirms an added bounty publicly', () => {
    expect(service.added(BOUNTY)).toEqual({
      embeds: [
        {
          title: 'Bounty added',
          fields: [
            { name: 'Player', value: 'Grim' },
            { name: 'Paid by', value: 'Reavers' },
            { name: 'Amount', value: '50,000 gp' },
            { name: 'Reason', value: 'Killed our thrower' },
          ],
        },
      ],
      publicReply: true,
    });
  });

  it('confirms a removed bounty publicly', () => {
    const reply = service.removed(BOUNTY);
    expect(reply.publicReply).toBe(true);
    expect(reply.embeds?.[0]).toMatchObject({ title: 'Bounty removed' });
  });

  it('shows a changed amount as old → new and an unchanged reason once', () => {
    const reply = service.edited({
      before: BOUNTY,
      after: { ...BOUNTY, amount: 75000 },
    });
    expect(reply).toEqual({
      embeds: [
        {
          title: 'Bounty edited',
          fields: [
            { name: 'Player', value: 'Grim' },
            { name: 'Paid by', value: 'Reavers' },
            { name: 'Amount', value: '50,000 gp → 75,000 gp' },
            { name: 'Reason', value: 'Killed our thrower' },
          ],
        },
      ],
      publicReply: true,
    });
  });

  it('shows a changed reason as old and new fields', () => {
    const reply = service.edited({
      before: BOUNTY,
      after: { ...BOUNTY, reason: 'Killed two' },
    });
    expect(reply.embeds?.[0]).toMatchObject({
      fields: [
        { name: 'Player', value: 'Grim' },
        { name: 'Paid by', value: 'Reavers' },
        { name: 'Amount', value: '50,000 gp' },
        { name: 'Old reason', value: 'Killed our thrower' },
        { name: 'New reason', value: 'Killed two' },
      ],
    });
  });

  it.each<[BountyErrorKind, string]>([
    ['playerNotFound', BOUNTY_PLAYER_NOT_FOUND_MESSAGE],
    ['playerGone', BOUNTY_PLAYER_GONE_MESSAGE],
    ['teamNotFound', BOUNTY_TEAM_NOT_FOUND_MESSAGE],
    ['sameTeam', BOUNTY_SAME_TEAM_MESSAGE],
    ['noTeamEra', BOUNTY_NO_TEAM_ERA_MESSAGE],
    ['blankReason', BOUNTY_BLANK_REASON_MESSAGE],
    ['bountyNotFound', BOUNTY_NOT_FOUND_MESSAGE],
    ['bountyNotActive', BOUNTY_NOT_ACTIVE_MESSAGE],
    ['nothingToEdit', BOUNTY_NOTHING_TO_EDIT_MESSAGE],
  ])('answers %s privately', (kind, message) => {
    expect(service.error(kind)).toEqual({
      content: message,
      flags: MessageFlags.Ephemeral,
    });
  });
});
