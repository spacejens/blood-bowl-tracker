import type { CommandReplyOptions } from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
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
import { BOUNTY_REMOVE_DEFERRED_MESSAGE } from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { ActiveBountyLookupService } from './active-bounty-lookup.service';
import { BountyAutocompleteService } from './bounty-autocomplete.service';
import { BountyReplyService } from './bounty-reply.service';
import { RemoveBountyCommandService } from './remove-bounty-command.service';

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
  embeds: [{ title: 'Bounty removed' }],
};
const ERROR: InteractionReplyOptions = { content: 'error' };

function interaction(): DeepMockProxy<ChatInputCommandInteraction> {
  const mocked = mockDeep<ChatInputCommandInteraction>();
  mocked.options.getString.mockImplementation((name: string) =>
    name === 'bounty' ? '7' : null,
  );
  return mocked;
}

describe('RemoveBountyCommandService', () => {
  let service: RemoveBountyCommandService;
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
        RemoveBountyCommandService,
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
    service = moduleRef.get(RemoveBountyCommandService);
    lookup.find.mockResolvedValue({ bounty: BOUNTY });
    reply.removed.mockReturnValue(CONFIRMATION);
    announcements.refresh.mockResolvedValue('updated');
    reply.error.mockReturnValue(ERROR);
  });

  it('registers /removebounty as an admin command with an autocompleted bounty', () => {
    service.onModuleInit();

    const definition = defined(registry.register.mock.calls[0]?.[0]);
    expect(definition).toMatchObject({
      name: 'removebounty',
      restrictedRole: 'admin',
      options: [
        {
          name: 'bounty',
          type: ApplicationCommandOptionType.String,
          required: true,
          autocomplete: true,
        },
      ],
    });
    expect(definition.deferEphemeral).toBe(true);
    expect(definition.deferredMessage).toBe(BOUNTY_REMOVE_DEFERRED_MESSAGE);
    expect(definition.retriggerDeferredMessage).toBeUndefined();
    expect(definition.postToChannelWhenReplyExpires).toBeUndefined();
  });

  it('removes the active bounty and confirms what was removed', async () => {
    await expect(service.execute(interaction())).resolves.toBe(CONFIRMATION);

    expect(bounties.remove).toHaveBeenCalledWith(7);
    expect(announcements.refresh).toHaveBeenCalledWith(2);
    expect(reply.removed).toHaveBeenCalledWith(BOUNTY, 'updated');
  });

  it('passes a failed announcement on to the confirmation', async () => {
    announcements.refresh.mockResolvedValue('failed');

    await expect(service.execute(interaction())).resolves.toBe(CONFIRMATION);

    expect(reply.removed).toHaveBeenCalledWith(BOUNTY, 'failed');
  });

  it('refuses a bounty the lookup rejects, removing nothing', async () => {
    lookup.find.mockResolvedValue({ error: 'bountyNotFound' });

    await expect(service.execute(interaction())).resolves.toBe(ERROR);
    expect(reply.error).toHaveBeenCalledWith('bountyNotFound');
    expect(bounties.remove).not.toHaveBeenCalled();
    expect(announcements.refresh).not.toHaveBeenCalled();
  });

  it('refuses a bounty settled between lookup and removal', async () => {
    const raced = new Error('settled meanwhile');
    bounties.remove.mockRejectedValue(raced);
    lookup.errorKindOf.mockReturnValue('bountyNotActive');

    await expect(service.execute(interaction())).resolves.toBe(ERROR);
    expect(reply.error).toHaveBeenCalledWith('bountyNotActive');
    expect(reply.removed).not.toHaveBeenCalled();
    expect(announcements.refresh).not.toHaveBeenCalled();
  });

  it('lets an unexpected failure through to the dispatcher', async () => {
    const failure = new Error('db down');
    bounties.remove.mockRejectedValue(failure);
    lookup.errorKindOf.mockReturnValue(undefined);

    await expect(service.execute(interaction())).rejects.toBe(failure);
  });
});
