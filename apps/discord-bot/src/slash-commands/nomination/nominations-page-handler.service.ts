import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { ButtonInteraction, InteractionReplyOptions } from 'discord.js';

import { NOMINATIONS_NONE_LEFT_MESSAGE } from '../../error-messages';
import { OptionIdService } from '../option-id.service';
import { NOMINATIONS_PAGE_CUSTOM_ID_PREFIX } from './nomination-custom-ids';
import { NominationListReplyService } from './nomination-list-reply.service';

/**
 * Answers the `/nominations` Previous/Next buttons. Anyone may run the
 * command, so there is no permission to check.
 */
@Injectable()
export class NominationsPageHandlerService implements OnModuleInit {
  constructor(
    private readonly discordClient: DiscordClientService,
    private readonly optionId: OptionIdService,
    private readonly reply: NominationListReplyService,
  ) {}

  onModuleInit(): void {
    this.discordClient.registerButtonHandler(
      NOMINATIONS_PAGE_CUSTOM_ID_PREFIX,
      (interaction) => this.handle(interaction),
    );
  }

  handle(interaction: ButtonInteraction): Promise<InteractionReplyOptions> {
    const [competition = '', page = ''] = interaction.customId
      .slice(NOMINATIONS_PAGE_CUSTOM_ID_PREFIX.length)
      .split(':');
    // A button is only posted under a list, so an empty one has been emptied.
    return this.reply.buildReply({
      competitionId: this.optionId.parse(competition),
      page: this.optionId.parse(page) ?? 1,
      noneMessage: NOMINATIONS_NONE_LEFT_MESSAGE,
    });
  }
}
