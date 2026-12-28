import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { defined } from '@blood-bowl-tracker/test-support';
import { Test } from '@nestjs/testing';
import type { ButtonInteraction } from 'discord.js';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MockProxy } from 'vitest-mock-extended';
import { mock } from 'vitest-mock-extended';

import { NOMINATIONS_NONE_LEFT_MESSAGE } from '../../error-messages';
import { OptionIdService } from '../option-id.service';
import { NominationListReplyService } from './nomination-list-reply.service';
import { NominationsPageHandlerService } from './nominations-page-handler.service';

const page = { content: 'a page' };

describe('NominationsPageHandlerService', () => {
  let discordClient: MockProxy<DiscordClientService>;
  let reply: MockProxy<NominationListReplyService>;

  beforeEach(async () => {
    discordClient = mock<DiscordClientService>();
    reply = mock<NominationListReplyService>();
    reply.buildReply.mockResolvedValue(page);
    const moduleRef = await Test.createTestingModule({
      providers: [
        NominationsPageHandlerService,
        OptionIdService,
        { provide: DiscordClientService, useValue: discordClient },
        { provide: NominationListReplyService, useValue: reply },
      ],
    }).compile();
    moduleRef.get(NominationsPageHandlerService).onModuleInit();
  });

  it.each([
    ['32:3', 32, 3],
    ['32:0', 32, 1],
    ['32', 32, 1],
    ['', undefined, 1],
  ])('answers a click on "%s"', async (remainder, competitionId, target) => {
    const [prefix, handler] = defined(
      discordClient.registerButtonHandler.mock.calls[0],
    );
    expect(prefix).toBe('nominations:page:');

    await expect(
      handler({
        customId: `${prefix}${remainder}`,
      } as unknown as ButtonInteraction),
    ).resolves.toEqual(page);
    expect(reply.buildReply).toHaveBeenCalledWith({
      competitionId,
      page: target,
      noneMessage: NOMINATIONS_NONE_LEFT_MESSAGE,
    });
  });
});
