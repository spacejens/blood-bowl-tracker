import type { InteractionEventRow } from '@blood-bowl-tracker/discord-bot-usage';
import { InteractionEventsQueryService } from '@blood-bowl-tracker/discord-bot-usage';
import {
  CommandDeferralService,
  DiscordClientService,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import { Injectable, OnModuleInit } from '@nestjs/common';
import type {
  ButtonInteraction,
  ChatInputCommandInteraction,
  InteractionReplyOptions,
  StringSelectMenuInteraction,
} from 'discord.js';
import { MessageFlags } from 'discord.js';

import {
  DEBUG_RETRIGGER_ACCESS_DENIED_MESSAGE,
  DEBUG_RETRIGGER_ACTS_AS_INVOKER_MESSAGE,
  DEBUG_RETRIGGER_BUTTON_NOT_FOUND_MESSAGE,
  DEBUG_RETRIGGER_EVENT_NOT_FOUND_MESSAGE,
  DEBUG_RETRIGGER_HANDLER_NOT_FOUND_MESSAGE,
  DEBUG_RETRIGGER_PRIVATE_MESSAGE,
  DEBUG_RETRIGGER_SELECT_MENU_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { DEBUG_RETRIGGER_CUSTOM_ID_PREFIX } from './debug-custom-ids';

/**
 * Re-runs an interaction listed by `/debuginteractions`, so a maintainer
 * diagnosing an "it failed for me" report can see whether it still
 * reproduces, without asking the original user to repeat what they did.
 *
 * The registered handler is invoked directly, not through
 * `DiscordClientService.handleInteraction`. That is safe because handlers
 * read only `options` (commands), `customId` (buttons) or `values` (select
 * menus), plus `member` for role-checking ones, so a minimal synthetic
 * object suffices. It also means the replay writes no `discord_bot_usage`
 * row; the retrigger button click itself is still recorded.
 *
 * Bypassing the dispatcher is why this service re-checks
 * `DiscordClientService.requiredRoleId` itself: otherwise a stale retrigger
 * button would let anyone who can click it run a restricted command.
 *
 * A command with `actsAsInvoker` is refused: the recorded user is not here to
 * act for, and the maintainer who clicked must not act instead. A private
 * component (see `DiscordClientService.isPrivateComponent`) is refused for the
 * same reason.
 *
 * A command with `deferEphemeral` defers the real button interaction through
 * `CommandDeferralService`, not the synthetic object passed to `execute`,
 * because Discord tracks the 3-second ack window on the real interaction.
 * `replyWithHandler` then edits that deferred reply.
 *
 * The synthetic button and select-menu interactions forward `member`, since
 * this handler is itself a button handler: retriggering a past retrigger of
 * a restricted command routes back into `handle`, and without `member` its
 * role check would deny even a role-holding maintainer.
 */
@Injectable()
export class DebugRetriggerHandlerService implements OnModuleInit {
  constructor(
    private readonly events: InteractionEventsQueryService,
    private readonly registry: SlashCommandRegistryService,
    private readonly discordClient: DiscordClientService,
    private readonly memberRoleAccess: MemberRoleAccessService,
    private readonly commandDeferral: CommandDeferralService,
  ) {}

  onModuleInit(): void {
    this.discordClient.registerButtonHandler(
      DEBUG_RETRIGGER_CUSTOM_ID_PREFIX,
      (interaction) => this.handle(interaction),
    );
  }

  async handle(
    interaction: ButtonInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const eventId = Number(
      interaction.customId.slice(DEBUG_RETRIGGER_CUSTOM_ID_PREFIX.length),
    );
    // An id that cannot be a row is treated as a missing row, unqueried.
    const event =
      Number.isInteger(eventId) && eventId > 0
        ? await this.events.findById(eventId)
        : undefined;
    if (event === undefined) {
      return this.ephemeral(DEBUG_RETRIGGER_EVENT_NOT_FOUND_MESSAGE);
    }
    if (event.kind === 'command') {
      return this.retriggerCommand(event, interaction);
    }
    if (this.discordClient.isPrivateComponent(this.componentCustomId(event))) {
      return this.ephemeral(DEBUG_RETRIGGER_PRIVATE_MESSAGE);
    }
    if (event.kind === 'button') {
      return this.retriggerButton(event, interaction);
    }
    return this.retriggerSelectMenu(event, interaction);
  }

  private async retriggerCommand(
    event: InteractionEventRow,
    interaction: ButtonInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const definition = this.registry.findByName(event.name);
    if (definition === undefined) {
      return this.ephemeral(DEBUG_RETRIGGER_HANDLER_NOT_FOUND_MESSAGE);
    }
    const requiredRoleId = this.discordClient.requiredRoleId(definition);
    if (
      requiredRoleId !== undefined &&
      !this.memberRoleAccess.hasRole(interaction.member, requiredRoleId)
    ) {
      return this.ephemeral(DEBUG_RETRIGGER_ACCESS_DENIED_MESSAGE);
    }
    if (definition.actsAsInvoker) {
      return this.ephemeral(DEBUG_RETRIGGER_ACTS_AS_INVOKER_MESSAGE);
    }
    // The same deferral `DiscordClientService.handleInteraction` applies to
    // a direct invocation: on the real button `interaction`, not the
    // synthetic command object below, since Discord tracks the ack window
    // against the real interaction the click delivered, and the synthetic
    // object only stubs `options` for `execute` to read. The deferred reply
    // shows the command's `retriggerDeferredMessage` when it has one, since
    // this path never falls back to a channel message.
    const deferredMessage =
      definition.retriggerDeferredMessage ?? definition.deferredMessage;
    await this.commandDeferral.defer(interaction, {
      ...definition,
      ...(deferredMessage !== undefined && { deferredMessage }),
    });
    const optionsByName = new Map(
      event.parameters.map((parameter) => [parameter.key, parameter.value]),
    );
    // `getUser` and `getInteger` are stubbed as well as `getString`: every
    // recorded value is text (the write side stringifies each option value),
    // so a snowflake is resolved into a minimal `User` stand-in and a numeric
    // option parsed back into a number rather than dropped - a recorded
    // filter must survive retriggering unchanged. A recorded value that is
    // not an integer reads as "not given" rather than producing NaN.
    const synthetic = {
      options: {
        getString: (name: string) => optionsByName.get(name) ?? null,
        getUser: (name: string) => {
          const id = optionsByName.get(name);
          return id == null ? null : { id };
        },
        // An attachment's file is not recorded, so a retrigger never has one.
        getAttachment: () => null,
        getInteger: (name: string) => {
          const value = optionsByName.get(name);
          if (value == null) {
            return null;
          }
          const parsed = Number(value);
          return Number.isInteger(parsed) ? parsed : null;
        },
      },
    } as unknown as ChatInputCommandInteraction;
    return definition.execute(synthetic);
  }

  private retriggerButton(
    event: InteractionEventRow,
    interaction: ButtonInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const customId = this.componentCustomId(event);
    const handler = this.discordClient.findButtonHandler(customId);
    if (handler === undefined) {
      return Promise.resolve(
        this.ephemeral(DEBUG_RETRIGGER_BUTTON_NOT_FOUND_MESSAGE),
      );
    }
    return handler({
      customId,
      member: interaction.member,
    } as unknown as ButtonInteraction);
  }

  private retriggerSelectMenu(
    event: InteractionEventRow,
    interaction: ButtonInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const customId = this.componentCustomId(event);
    const handler = this.discordClient.findSelectMenuHandler(customId);
    if (handler === undefined) {
      return Promise.resolve(
        this.ephemeral(DEBUG_RETRIGGER_SELECT_MENU_NOT_FOUND_MESSAGE),
      );
    }
    const selectedValues = event.parameters
      .filter((parameter) => parameter.key === 'value')
      .map((parameter) => parameter.value ?? '');
    return handler({
      customId,
      values: selectedValues,
      member: interaction.member,
    } as unknown as StringSelectMenuInteraction);
  }

  /**
   * The component's original customId: the recorded interaction type name is
   * the matched prefix, and the `id` parameter is the dynamic remainder the
   * dispatcher split off. A component whose customId was exactly the prefix
   * recorded no `id` parameter at all.
   */
  private componentCustomId(event: InteractionEventRow): string {
    const id = event.parameters.find((parameter) => parameter.key === 'id');
    return `${event.name}${id?.value ?? ''}`;
  }

  private ephemeral(content: string): InteractionReplyOptions {
    return { content, flags: MessageFlags.Ephemeral };
  }
}
