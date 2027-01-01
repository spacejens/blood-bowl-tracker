import {
  ADMIN_COMMAND_ROLE_ID,
  CommandDeferralService,
  DiscordClientService,
  MemberRoleAccessService,
} from '@blood-bowl-tracker/discord-client';
import type { GameEventReplayOutcome } from '@blood-bowl-tracker/game-events';
import {
  GameEventGiveUpService,
  GameEventReplayService,
} from '@blood-bowl-tracker/game-events';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { ButtonInteraction, InteractionReplyOptions } from 'discord.js';
import { MessageFlags } from 'discord.js';

import {
  GIVE_UP_ACCESS_DENIED_MESSAGE,
  GIVE_UP_DISMISS_ALREADY_RESOLVED_MESSAGE,
  GIVE_UP_DISMISS_BUSY_MESSAGE,
  GIVE_UP_DISMISS_DEFERRED_MESSAGE,
  GIVE_UP_REPLAY_ALREADY_RESOLVED_MESSAGE,
  GIVE_UP_REPLAY_BUSY_MESSAGE,
  GIVE_UP_REPLAY_DEFERRED_MESSAGE,
  GIVE_UP_UNKNOWN_SUBSCRIBER_MESSAGE,
  GIVE_UP_UNPARSEABLE_EVENT_MESSAGE,
} from '../../error-messages';
import {
  GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
  GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
} from './admin-custom-ids';

/** The longest replay error a reply shows, in characters (Discord allows 2000). */
export const MAX_REPLAY_ERROR_LENGTH = 1500;

type ReportedOutcome = Exclude<
  GameEventReplayOutcome,
  { kind: 'already-resolved' }
>;

/**
 * Answers the `/givenupevents` Replay and Dismiss buttons. The custom id's
 * remainder is the give-up id; anything that is not a positive integer is
 * answered as a give-up that no longer exists.
 *
 * `DiscordClientService` role-checks slash commands but not buttons, so this
 * handler applies the `admin` restriction itself, against the same
 * `ADMIN_COMMAND_ROLE_ID` the command is gated by (an unset role means open),
 * as `DebugIncompleteImportPageHandlerService` does for `debug`.
 *
 * Replay can take a while (the subscriber may post to Discord) and Dismiss
 * can wait on the row lock a running replay holds, so a real click of either
 * is deferred first. A recorded click retriggered from
 * `/debuginteractions` arrives as a synthetic interaction without
 * `deferReply`, so this handler does not defer it. The real click on the
 * retrigger button is then auto-deferred like any slow click, and is subject
 * to the reply time limit while the replay goes on. Every reply is a new
 * ephemeral message; the listed embed is never updated.
 */
@Injectable()
export class GivenUpEventsButtonHandlerService implements OnModuleInit {
  constructor(
    private readonly giveUps: GameEventGiveUpService,
    private readonly replays: GameEventReplayService,
    private readonly discordClient: DiscordClientService,
    private readonly memberRoleAccess: MemberRoleAccessService,
    private readonly commandDeferral: CommandDeferralService,
    @Inject(ADMIN_COMMAND_ROLE_ID)
    private readonly adminRoleId: string | undefined,
  ) {}

  onModuleInit(): void {
    this.discordClient.registerButtonHandler(
      GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
      (interaction) => this.replay(interaction),
    );
    this.discordClient.registerButtonHandler(
      GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
      (interaction) => this.dismiss(interaction),
    );
  }

  async dismiss(
    interaction: ButtonInteraction,
  ): Promise<InteractionReplyOptions> {
    const refusal = this.refusal(interaction);
    if (refusal !== undefined) {
      return refusal;
    }
    const giveUpId = this.giveUpId(
      interaction,
      GIVE_UP_DISMISS_CUSTOM_ID_PREFIX,
    );
    if (giveUpId !== undefined) {
      // Resolving waits, for a bounded time, on the give-up's row lock while
      // a replay holds it, which can outlast Discord's acknowledgement window.
      if (typeof interaction.deferReply === 'function') {
        await this.commandDeferral.defer(interaction, {
          name: 'givenupevents',
          deferEphemeral: true,
          deferredMessage: GIVE_UP_DISMISS_DEFERRED_MESSAGE,
        });
      }
      const outcome = await this.giveUps.resolveBounded(giveUpId, 'dismissed');
      switch (outcome.kind) {
        case 'busy':
          return this.ephemeral(GIVE_UP_DISMISS_BUSY_MESSAGE);
        case 'resolved':
          return this.ephemeral(
            `Dismissed give-up for \`${outcome.giveUp.subscriber}\` on event ${outcome.giveUp.eventId}.`,
          );
        case 'not-open':
          break;
      }
    }
    // An id that is not a give-up id names no open give-up either.
    return this.ephemeral(GIVE_UP_DISMISS_ALREADY_RESOLVED_MESSAGE);
  }

  async replay(
    interaction: ButtonInteraction,
  ): Promise<InteractionReplyOptions> {
    const refusal = this.refusal(interaction);
    if (refusal !== undefined) {
      return refusal;
    }
    const giveUpId = this.giveUpId(
      interaction,
      GIVE_UP_REPLAY_CUSTOM_ID_PREFIX,
    );
    if (giveUpId !== undefined) {
      if (typeof interaction.deferReply === 'function') {
        await this.commandDeferral.defer(interaction, {
          name: 'givenupevents',
          deferEphemeral: true,
          deferredMessage: GIVE_UP_REPLAY_DEFERRED_MESSAGE,
        });
      }
      const outcome = await this.replays.replay(giveUpId);
      if (outcome.kind !== 'already-resolved') {
        return this.ephemeral(this.describe(outcome));
      }
    }
    return this.ephemeral(GIVE_UP_REPLAY_ALREADY_RESOLVED_MESSAGE);
  }

  private describe(outcome: ReportedOutcome): string {
    switch (outcome.kind) {
      case 'replayed':
        return `Replayed event ${outcome.eventId} to \`${outcome.subscriber}\`; give-up resolved as retried.`;
      case 'failed':
        return `Replaying event ${outcome.eventId} to \`${outcome.subscriber}\` failed, so the give-up is still open:\n${this.shorten(outcome.errorMessage)}`;
      case 'busy':
        return GIVE_UP_REPLAY_BUSY_MESSAGE;
      case 'unknown-subscriber':
        return GIVE_UP_UNKNOWN_SUBSCRIBER_MESSAGE;
      case 'unparseable-event':
        return GIVE_UP_UNPARSEABLE_EVENT_MESSAGE;
    }
  }

  /** The refusal for a member without the admin role, or undefined. */
  private refusal(
    interaction: ButtonInteraction,
  ): InteractionReplyOptions | undefined {
    if (
      this.adminRoleId === undefined ||
      this.memberRoleAccess.hasRole(interaction.member, this.adminRoleId)
    ) {
      return undefined;
    }
    return this.ephemeral(GIVE_UP_ACCESS_DENIED_MESSAGE);
  }

  private giveUpId(
    interaction: ButtonInteraction,
    prefix: string,
  ): number | undefined {
    const segment = interaction.customId.slice(prefix.length);
    return /^[1-9]\d*$/v.test(segment) ? Number(segment) : undefined;
  }

  /** The error cut to the limit without splitting a character. */
  private shorten(message: string): string {
    const characters = Array.from(message);
    if (characters.length <= MAX_REPLAY_ERROR_LENGTH) {
      return message;
    }
    return `${characters.slice(0, MAX_REPLAY_ERROR_LENGTH - 1).join('')}…`;
  }

  private ephemeral(content: string): InteractionReplyOptions {
    return { content, flags: MessageFlags.Ephemeral };
  }
}
