import type { CommandReplyOptions } from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import { Test } from '@nestjs/testing';
import type {
  ChatInputCommandInteraction,
  InteractionReplyOptions,
} from 'discord.js';
import { ApplicationCommandOptionType } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeepMockProxy, MockProxy } from 'vitest-mock-extended';
import { mock, mockDeep } from 'vitest-mock-extended';

import { BountyAnnouncementService } from '../../bounty-announcements/bounty-announcement.service';
import { BOUNTY_EDIT_DEFERRED_MESSAGE } from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { BountyReplyService } from './bounty-reply.service';
import { EditBountyCommandService } from './edit-bounty-command.service';

const BOUNTY: LabelledBounty = {
  id: 7,
  playerId: 2,
  playerName: 'Grim',
  payingTeamName: 'Reavers',
  amount: 50000,
  reason: 'Killed our thrower',
  outcome: 'active',
};
const CONFIRMATION: CommandReplyOptions = {
  embeds: [{ title: 'Bounty edited' }],
};
const ERROR: InteractionReplyOptions = { content: 'error' };

function interaction(options: {
  amount?: number | null;
  reason?: string | null;
}): DeepMockProxy<ChatInputCommandInteraction> {
  const mocked = mockDeep<ChatInputCommandInteraction>();
  mocked.options.getString.mockImplementation((name: string) => {
    if (name === 'bounty') return '7';
    if (name === 'reason') return options.reason ?? null;
    return null;
  });
  mocked.options.getInteger.mockImplementation((name: string) =>
    name === 'amount' ? (options.amount ?? null) : null,
  );
  return mocked;
}

describe('EditBountyCommandService', () => {
  let service: EditBountyCommandService;
  let registry: MockProxy<SlashCommandRegistryService>;
  let lookup: MockProxy<ActiveBountyLookupService>;
  let bounties: MockProxy<BountiesService>;
  let announcements: MockProxy<BountyAnnouncementService>;
  let reply: MockProxy<BountyReplyService>;

  beforeEach(async () => {
    registry = mock<SlashCommandRegistryService>();
    lookup = mock<ActiveBountyLookupService>();
    bounties = mock<BountiesService>();
    announcements = mock<BountyAnnouncementService>();
    reply = mock<BountyReplyService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        EditBountyCommandService,
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: ActiveBountyLookupService, useValue: lookup },
        { provide: BountiesService, useValue: bounties },
        { provide: BountyAnnouncementService, useValue: announcements },
        { provide: BountyReplyService, useValue: reply },
        {
          provide: BountyAutocompleteService,
          useValue: mock<BountyAutocompleteService>(),
        },
      ],
    }).compile();
    service = moduleRef.get(EditBountyCommandService);
    lookup.find.mockResolvedValue({ bounty: BOUNTY });
    reply.edited.mockReturnValue(CONFIRMATION);
    announcements.refresh.mockResolvedValue('updated');
    reply.error.mockReturnValue(ERROR);
  });

  it('registers /editbounty as an admin command with optional amount and reason', () => {
    service.onModuleInit();

    const definition = registry.register.mock.calls[0][0];
    expect(definition).toMatchObject({
      name: 'editbounty',
      restrictedRole: 'admin',
      options: [
        {
          name: 'bounty',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
        {
          name: 'amount',
          type: ApplicationCommandOptionType.Integer,
          minValue: 1,
        },
        {
          name: 'reason',
          type: ApplicationCommandOptionType.String,
          maxLength: 1000,
        },
      ],
    });
    expect(definition.deferEphemeral).toBe(true);
    expect(definition.deferredMessage).toBe(BOUNTY_EDIT_DEFERRED_MESSAGE);
    expect(definition.retriggerDeferredMessage).toBeUndefined();
    expect(definition.postToChannelWhenReplyExpires).toBeUndefined();
  });

  it('changes the amount, keeps the reason, and confirms old and new', async () => {
    bounties.updateDetails.mockResolvedValue({
      amount: 75000,
      reason: 'Killed our thrower',
    } as never);

    await expect(service.execute(interaction({ amount: 75000 }))).resolves.toBe(
      CONFIRMATION,
    );

    expect(lookup.find).toHaveBeenCalledWith('7');
    expect(bounties.updateDetails).toHaveBeenCalledWith(7, { amount: 75000 });
    expect(announcements.refresh).toHaveBeenCalledWith(2);
    expect(reply.edited).toHaveBeenCalledWith({
      before: BOUNTY,
      after: { ...BOUNTY, amount: 75000 },
      announcement: 'updated',
    });
  });

  it('passes a failed announcement on to the confirmation', async () => {
    announcements.refresh.mockResolvedValue('failed');
    bounties.updateDetails.mockResolvedValue({
      amount: 75000,
      reason: 'Killed our thrower',
    } as never);

    await expect(service.execute(interaction({ amount: 75000 }))).resolves.toBe(
      CONFIRMATION,
    );

    expect(reply.edited).toHaveBeenCalledWith(
      expect.objectContaining({ announcement: 'failed' }),
    );
  });

  it('changes a trimmed reason alone', async () => {
    bounties.updateDetails.mockResolvedValue({
      amount: 50000,
      reason: 'Killed two',
    } as never);

    await service.execute(interaction({ reason: ' Killed two ' }));

    expect(bounties.updateDetails).toHaveBeenCalledWith(7, {
      reason: 'Killed two',
    });
  });

  describe('refusals, which change nothing', () => {
    async function expectRefused(
      kind: string,
      invocation: DeepMockProxy<ChatInputCommandInteraction>,
    ): Promise<void> {
      await expect(service.execute(invocation)).resolves.toBe(ERROR);
      expect(reply.error).toHaveBeenCalledWith(kind);
      expect(announcements.refresh).not.toHaveBeenCalled();
    }

    it('refuses when neither amount nor reason is given', async () => {
      await expectRefused('nothingToEdit', interaction({}));
      expect(lookup.find).not.toHaveBeenCalled();
    });

    it('refuses a blank reason', async () => {
      await expectRefused('blankReason', interaction({ reason: '  ' }));
      expect(lookup.find).not.toHaveBeenCalled();
    });

    it('refuses a bounty the lookup rejects', async () => {
      lookup.find.mockResolvedValue({ error: 'bountyNotActive' });
      await expectRefused('bountyNotActive', interaction({ amount: 1 }));
      expect(bounties.updateDetails).not.toHaveBeenCalled();
    });

    it('refuses a bounty settled between lookup and update', async () => {
      const raced = new Error('settled meanwhile');
      bounties.updateDetails.mockRejectedValue(raced);
      lookup.errorKindOf.mockReturnValue('bountyNotActive');
      await expectRefused('bountyNotActive', interaction({ amount: 1 }));
      expect(lookup.errorKindOf).toHaveBeenCalledWith(raced);
      expect(reply.edited).not.toHaveBeenCalled();
    });
  });

  it('lets an unexpected failure through to the dispatcher', async () => {
    const failure = new Error('db down');
    bounties.updateDetails.mockRejectedValue(failure);
    lookup.errorKindOf.mockReturnValue(undefined);

    await expect(service.execute(interaction({ amount: 1 }))).rejects.toBe(
      failure,
    );
  });
});
