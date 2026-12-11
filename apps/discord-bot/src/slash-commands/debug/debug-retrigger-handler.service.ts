import type { InteractionEventRow } from '@blood-bowl-tracker/discord-bot-usage';
import { InteractionEventsQueryService } from '@blood-bowl-tracker/discord-bot-usage';
import type { CommandReplyOptions } from '@blood-bowl-tracker/discord-client';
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
  User,
} from 'discord.js';
import { MessageFlags } from 'discord.js';

import {
  DEBUG_RETRIGGER_ACCESS_DENIED_MESSAGE,
  DEBUG_RETRIGGER_EVENT_NOT_FOUND_MESSAGE,
  DEBUG_RETRIGGER_HANDLER_NOT_FOUND_MESSAGE,
} from '../../error-messages';
import { SlashCommandRegistryService } from '../slash-command-registry.service';
import { DEBUG_RETRIGGER_CUSTOM_ID_PREFIX } from './debug-custom-ids';

/**
 * Re-runs an interaction listed by `/debuginteractions`, so a maintainer
 * diagnosing an "it failed for me" report can see for themselves whether it
 * still reproduces, without asking the original user to repeat what they did.
 *
 * The registered handler is invoked *directly*, not through
 * `DiscordClientService.handleInteraction`. That is safe because every real
 * slash command's `execute` reads only `interaction.options`, every button
 * handler `interaction.customId` (plus `member`, for role-checking handlers
 * such as the incomplete-import page buttons), and every select-menu handler
 * only `interaction.values` - replying, logging and notifying the
 * interaction-handled listeners that record usage are all dispatcher
 * concerns. So a minimal synthetic object exposing just those properties is
 * enough.
 *
 * It also means the retriggered invocation writes no `discord_bot_usage` row
 * of its own, which is deliberate: the write path hangs off the dispatcher's
 * interaction-handled hook, and fabricating guild/channel/member context for
 * a debug action would serve no purpose. (The retrigger button click itself is still recorded like any
 * other button, since this is a normally-registered button handler.)
 *
 * The retriggered reply is returned as-is, except that a command reply's
 * `publicReply` opt-in is dropped, so a replay stays private. The dispatcher sends it like any
 * other button reply, ephemerally, so a replay is visible only to the
 * maintainer who clicked retrigger, whichever command, button or select menu
 * it replays.
 *
 * Retriggering a restricted command also re-checks the clicking member
 * against the role `DiscordClientService.requiredRoleId` names for it, the
 * same check `DiscordClientService.handleInteraction` applies to a direct
 * invocation - necessary because this service bypasses that dispatcher
 * entirely, so without a check of its own here, a stale retrigger button
 * (e.g. held from before a role was configured, or after it was revoked)
 * would let anyone who can click it run the command regardless. This
 * service's own three error/denial replies are ephemeral.
 *
 * Retriggering a command whose `deferEphemeral` is set defers the real
 * button `interaction` through `CommandDeferralService`, exactly as
 * `DiscordClientService.handleInteraction` does for a direct invocation
 * (ephemerally, then showing the command's `retriggerDeferredMessage`, or
 * else its `deferredMessage`, if any),
 * before calling `execute`, so a retriggered import that outlasts Discord's
 * 3-second ack window still gets a reply. This deliberately defers the real
 * `interaction`, not the synthetic command object passed to `execute`: the
 * synthetic object only stubs `options`, and Discord tracks the ack window
 * against the real interaction the click delivered, not against anything
 * fabricated here. `replyWithHandler` (in `DiscordClientService`, which
 * dispatches this handler like any other button handler) picks up on this by
 * checking the real interaction's own acknowledgment state, so it edits the
 * deferred reply instead of trying to send a fresh one.
 *
 * The synthetic button/select-menu interactions built for `retriggerButton`
 * and `retriggerSelectMenu` also carry `member`, forwarded from the real
 * interaction that triggered the retrigger - read only by role-checking
 * handlers such as the incomplete-import page buttons, and needed for one
 * nested case:
 * this handler is itself a normally-registered button handler (on
 * `DEBUG_RETRIGGER_CUSTOM_ID_PREFIX`), so retriggering a past retrigger of a
 * restricted command routes back into `handle` via `retriggerButton`. Without
 * `member` forwarded, that second-order call's own role check would always
 * see `member` as `undefined` and deny even a role-holding maintainer.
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
    if (!Number.isInteger(eventId) || eventId <= 0) {
      return this.ephemeral(DEBUG_RETRIGGER_EVENT_NOT_FOUND_MESSAGE);
    }
    const event = await this.events.findById(eventId);
    if (event === undefined) {
      return this.ephemeral(DEBUG_RETRIGGER_EVENT_NOT_FOUND_MESSAGE);
    }
    if (event.kind === 'command') {
      return this.retriggerCommand(event, interaction);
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
    // The same deferral `DiscordClientService.handleInteraction` applies to
    // a direct invocation: on the real button `interaction`, not the
    // synthetic command object below, since Discord tracks the ack window
    // against the real interaction the click delivered, and the synthetic
    // object only stubs `options` for `execute` to read. The deferred reply
    // shows the command's `retriggerDeferredMessage` when it has one, since
    // this path never falls back to a channel message.
    await this.commandDeferral.defer(interaction, {
      ...definition,
      deferredMessage:
        definition.retriggerDeferredMessage ?? definition.deferredMessage,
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
          return id == null ? null : ({ id } as User);
        },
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
    const reply = await definition.execute(synthetic);
    // A replay is only ever shown to the maintainer who retriggered it, even
    // when the command's own reply would have been public.
    return typeof reply === 'string' ? reply : this.privately(reply);
  }

  private privately(reply: CommandReplyOptions): CommandReplyOptions {
    const { publicReply: _publicReply, ...rest } = reply;
    return rest;
  }

  private retriggerButton(
    event: InteractionEventRow,
    interaction: ButtonInteraction,
  ): Promise<string | InteractionReplyOptions> {
    const customId = this.componentCustomId(event);
    const handler = this.discordClient.findButtonHandler(customId);
    if (handler === undefined) {
      return Promise.resolve(
        this.ephemeral(DEBUG_RETRIGGER_HANDLER_NOT_FOUND_MESSAGE),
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
        this.ephemeral(DEBUG_RETRIGGER_HANDLER_NOT_FOUND_MESSAGE),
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
