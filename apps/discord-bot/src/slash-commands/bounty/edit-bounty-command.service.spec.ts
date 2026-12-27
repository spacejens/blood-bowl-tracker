import type {
  CommandReplyOptions,
  MessagePhoto,
} from '@blood-bowl-tracker/discord-client';
import { BountiesService } from '@blood-bowl-tracker/game-data';
import type { LabelledBounty } from '@blood-bowl-tracker/game-data-queries';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type {
  Attachment,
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
import { BountyPhotoService } from './bounty-photo.service';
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
const PHOTO: MessagePhoto = { name: 'wanted.png', data: Buffer.from('png') };
const ERROR: InteractionReplyOptions = { content: 'error' };

function interaction(options: {
  amount?: number | null;
  reason?: string | null;
  photo?: Attachment | null;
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
  mocked.options.getAttachment.mockReturnValue(options.photo ?? null);
  return mocked;
}

describe('EditBountyCommandService', () => {
  let service: EditBountyCommandService;
  let registry: MockProxy<SlashCommandRegistryService>;
  let lookup: MockProxy<ActiveBountyLookupService>;
  let bounties: MockProxy<BountiesService>;
  let announcements: MockProxy<BountyAnnouncementService>;
  let reply: MockProxy<BountyReplyService>;
  let photos: MockProxy<BountyPhotoService>;

  let attachment: MockProxy<Attachment>;

  beforeEach(async () => {
    attachment = mock<Attachment>({
      name: 'grim.png',
      contentType: 'image/png',
    });
    registry = mock<SlashCommandRegistryService>();
    lookup = mock<ActiveBountyLookupService>();
    bounties = mock<BountiesService>();
    announcements = mock<BountyAnnouncementService>();
    reply = mock<BountyReplyService>();
    photos = mock<BountyPhotoService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        EditBountyCommandService,
        { provide: SlashCommandRegistryService, useValue: registry },
        { provide: ActiveBountyLookupService, useValue: lookup },
        { provide: BountiesService, useValue: bounties },
        { provide: BountyAnnouncementService, useValue: announcements },
        { provide: BountyReplyService, useValue: reply },
        { provide: BountyPhotoService, useValue: photos },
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
    photos.download.mockResolvedValue({ photo: PHOTO });
  });

  it('registers /editbounty as an admin command with optional amount, reason and photo', () => {
    service.onModuleInit();

    const definition = defined(registry.register.mock.calls[0]?.[0]);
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
        {
          name: 'photo',
          type: ApplicationCommandOptionType.Attachment,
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
    expect(announcements.refresh).toHaveBeenCalledWith(2, undefined);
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

    it('refuses when none of amount, reason and photo is given', async () => {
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

  describe('photo', () => {
    it('replaces the photo along with a changed amount', async () => {
      bounties.updateDetails.mockResolvedValue({
        amount: 75000,
        reason: 'Killed our thrower',
      } as never);

      await service.execute(interaction({ amount: 75000, photo: attachment }));

      expect(photos.download).toHaveBeenCalledWith(attachment);
      expect(photos.download.mock.invocationCallOrder[0]).toBeLessThan(
        defined(bounties.updateDetails.mock.invocationCallOrder[0]),
      );
      expect(announcements.refresh).toHaveBeenCalledWith(2, PHOTO);
    });

    it('replaces only the photo, changing no detail', async () => {
      await expect(
        service.execute(interaction({ photo: attachment })),
      ).resolves.toBe(CONFIRMATION);

      expect(lookup.find).toHaveBeenCalledWith('7');
      expect(bounties.updateDetails).not.toHaveBeenCalled();
      expect(announcements.refresh).toHaveBeenCalledWith(2, PHOTO);
      expect(reply.edited).toHaveBeenCalledWith({
        before: BOUNTY,
        after: BOUNTY,
        announcement: 'updated',
      });
    });

    it('rechecks a photo-only edit after the download and refreshes while the bounty is active', async () => {
      await service.execute(interaction({ photo: attachment }));

      expect(lookup.find).toHaveBeenCalledTimes(2);
      expect(photos.download.mock.invocationCallOrder[0]).toBeLessThan(
        defined(lookup.find.mock.invocationCallOrder[1]),
      );
      expect(announcements.refresh).toHaveBeenCalledTimes(1);
    });

    it('refuses a photo-only edit of a bounty that settled during the download', async () => {
      lookup.find
        .mockResolvedValueOnce({ bounty: BOUNTY })
        .mockResolvedValueOnce({ error: 'bountyNotActive' });

      await expect(
        service.execute(interaction({ photo: attachment })),
      ).resolves.toBe(ERROR);

      expect(reply.error).toHaveBeenCalledWith('bountyNotActive');
      expect(announcements.refresh).not.toHaveBeenCalled();
      expect(reply.edited).not.toHaveBeenCalled();
    });

    it.each(['photoNotImage', 'photoDownloadFailed'] as const)(
      'refuses an unusable photo (%s), changing nothing',
      async (kind) => {
        photos.download.mockResolvedValue({ error: kind });

        await expect(
          service.execute(interaction({ amount: 1, photo: attachment })),
        ).resolves.toBe(ERROR);

        expect(reply.error).toHaveBeenCalledWith(kind);
        expect(bounties.updateDetails).not.toHaveBeenCalled();
        expect(announcements.refresh).not.toHaveBeenCalled();
      },
    );

    it('downloads no photo for a bounty the lookup rejects', async () => {
      lookup.find.mockResolvedValue({ error: 'bountyNotActive' });

      await service.execute(interaction({ photo: attachment }));

      expect(reply.error).toHaveBeenCalledWith('bountyNotActive');
      expect(photos.download).not.toHaveBeenCalled();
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
