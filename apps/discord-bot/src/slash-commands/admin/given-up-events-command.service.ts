import type { SlashCommandDefinition } from '@blood-bowl-tracker/discord-client';
import { GameEventGiveUpService } from '@blood-bowl-tracker/game-events';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type { APIEmbed, InteractionReplyOptions } from 'discord.js';
import { MessageFlags } from 'discord.js';

import { GIVEN_UP_EVENTS_NONE_MESSAGE } from '../../error-messages';
import { NumberFormatterService } from '../../shared/number-formatter.service';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { GivenUpEventsButtonsService } from './given-up-events-buttons.service';
import { GivenUpEventsFormatterService } from './given-up-events-formatter.service';

/**
 * The most open give-ups one reply lists. Two buttons each, five to a row,
 * gives four rows, inside Discord's 5-row limit. The reply is not paginated:
 * give-ups beyond those listed show only in its "not shown" count.
 * Fewer are listed when their rows would not fit the embed description whole;
 * the rows listed, their buttons and the "not shown" count always agree.
 */
export const MAX_LISTED_GIVE_UPS = 10;

const GIVEN_UP_EVENTS_TITLE = 'Given-up game event deliveries';

/**
 * The `/givenupevents` slash command: the game event deliveries subscribers
 * gave up on and nobody has resolved yet, oldest first, with a Replay and a
 * Dismiss button per row (handled by `GivenUpEventsButtonHandlerService`).
 *
 * `restrictedRole: 'admin'`, like `/importtp`. The reply is ephemeral: it
 * shows internal error messages. Button clicks answer with new messages and
 * never refresh this list; the admin re-runs the command for the current one.
 */
@Injectable()
export class GivenUpEventsCommandService implements OnModuleInit {
  constructor(
    private readonly giveUps: GameEventGiveUpService,
    private readonly formatter: GivenUpEventsFormatterService,
    private readonly buttons: GivenUpEventsButtonsService,
    private readonly registry: SlashCommandRegistryService,
    private readonly numbers: NumberFormatterService,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.buildCommand());
  }

  buildCommand(): SlashCommandDefinition {
    return {
      name: 'givenupevents',
      description: 'Admin: Review, replay or dismiss given-up game events',
      restrictedRole: 'admin',
      execute: () => this.execute(),
    };
  }

  async execute(): Promise<InteractionReplyOptions> {
    const open = await this.giveUps.listUnresolved();
    if (open.length === 0) {
      return {
        content: GIVEN_UP_EVENTS_NONE_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    const { shown, description } = this.formatter.select(
      open.slice(0, MAX_LISTED_GIVE_UPS),
    );
    const hidden = open.length - shown.length;
    const embed: APIEmbed = {
      title: GIVEN_UP_EVENTS_TITLE,
      description,
    };
    if (hidden > 0) {
      embed.footer = {
        text: `${this.numbers.count(hidden)} more not shown. Resolve some and run /givenupevents again.`,
      };
    }
    return {
      embeds: [embed],
      components: this.buttons.build(shown.map((giveUp) => giveUp.id)),
      flags: MessageFlags.Ephemeral,
    };
  }
}
