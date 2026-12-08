import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type {
  ChatInputCommandInteraction,
  Message,
  MessageCreateOptions,
  MessageEditOptions,
  RepliableInteraction,
  SendableChannels,
} from 'discord.js';

import type { CommandReply } from './interaction-reply-shape.service';
import { InteractionReplyShapeService } from './interaction-reply-shape.service';

/** Where one interaction's progress display stands. */
interface ProgressState {
  /** Set by the first failed update: no further update is attempted. */
  stopped: boolean;
  /** The channel message progress moved to once the interaction expired. */
  channelMessage?: Message;
  /** Set once the final reply was handed to `postToChannel`: later updates are ignored. */
  finalized: boolean;
  /** Runs this interaction's updates and final post strictly one after another. */
  chain: Promise<void>;
}

/**
 * Shows a long-running slash command's progress in its deferred reply while
 * `execute` still works, and delivers its reply to the channel once the
 * interaction's token has expired.
 *
 * Progress edits the deferred reply. Once Discord no longer lets the reply be
 * edited (the 15-minute token expired) and the command opts into
 * `postToChannelWhenReplyExpires` (registered through
 * `allowChannelFallback`), progress moves to one channel message mentioning
 * the invoking user, remembered per interaction and edited from then on. The
 * dispatcher's final channel post (`postToChannel`) edits that same message,
 * so no stale progress message stays behind. Progress is best-effort: a
 * failure is logged as a warning, never thrown, and stops further updates
 * for that interaction. Updates and the final post of one interaction run
 * strictly one after another, and updates after the final post are ignored.
 */
@Injectable()
export class ReplyProgressService {
  private readonly logger = new Logger(ReplyProgressService.name);
  private readonly channelFallbackCommands = new Set<string>();
  private readonly states = new WeakMap<RepliableInteraction, ProgressState>();

  constructor(
    private readonly replyShape: InteractionReplyShapeService,
    private readonly errorLog: ErrorLogService,
  ) {}

  /** Lets the named command's progress move to the channel once it expires. */
  allowChannelFallback(commandName: string): void {
    this.channelFallbackCommands.add(commandName);
  }

  /** Shows `content` as the interaction's progress. Never rejects. */
  async update(
    interaction: ChatInputCommandInteraction,
    content: string,
  ): Promise<void> {
    const state = this.stateOf(interaction);
    if (state.finalized) {
      return;
    }
    await this.enqueue(state, () =>
      this.applyUpdate({ interaction, content, state }),
    );
  }

  /**
   * Posts a reply whose interaction expired to the interaction's channel,
   * or, when its progress already moved there, edits that message into the
   * reply; if that message cannot be edited, posts the reply as a new
   * message. Waits for in-flight updates, and later updates are ignored.
   * Best-effort: a failure is logged rather than thrown, since the user can
   * no longer be answered any other way.
   */
  async postToChannel(
    interaction: RepliableInteraction,
    content: CommandReply,
    commandName: string,
  ): Promise<void> {
    const state = this.stateOf(interaction);
    state.finalized = true;
    await this.enqueue(state, () =>
      this.applyFinal({ interaction, content, commandName, state }),
    );
  }

  /** Appends `task` to the interaction's chain; `task` must not reject. */
  private enqueue(
    state: ProgressState,
    task: () => Promise<void>,
  ): Promise<void> {
    const run = state.chain.then(task);
    state.chain = run;
    return run;
  }

  private async applyUpdate({
    interaction,
    content,
    state,
  }: {
    interaction: ChatInputCommandInteraction;
    content: string;
    state: ProgressState;
  }): Promise<void> {
    if (state.stopped) {
      return;
    }
    try {
      if (state.channelMessage !== undefined) {
        await state.channelMessage.edit(
          this.replyShape.toChannelMessage(
            content,
            interaction.user.id,
          ) as MessageEditOptions,
        );
        return;
      }
      await this.editOrMove({ interaction, content, state });
    } catch (error) {
      state.stopped = true;
      this.errorLog.logWarn(
        this.logger,
        `Failed to update the /${interaction.commandName} progress`,
        error,
      );
    }
  }

  private async applyFinal({
    interaction,
    content,
    commandName,
    state,
  }: {
    interaction: RepliableInteraction;
    content: CommandReply;
    commandName: string;
    state: ProgressState;
  }): Promise<void> {
    const who = `${interaction.user.tag} (${interaction.user.id}) to channel ${interaction.channelId}`;
    try {
      const message = this.replyShape.toChannelMessage(
        content,
        interaction.user.id,
      );
      if (state.channelMessage !== undefined) {
        this.logger.log(
          `Editing the /${commandName} progress message for ${who} into the reply, as the interaction expired`,
        );
        try {
          await state.channelMessage.edit(message as MessageEditOptions);
          return;
        } catch (editError) {
          this.errorLog.logWarn(
            this.logger,
            `Failed to edit the /${commandName} progress message into the reply, posting a new message instead`,
            editError,
          );
        }
      }
      this.logger.log(
        `Posting the /${commandName} reply for ${who} instead, as the interaction expired`,
      );
      const channel = await this.channelOf(interaction);
      await channel.send(message as MessageCreateOptions);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to post the /${commandName} reply to its channel`,
        error,
      );
    }
  }

  /**
   * Edits the reply; when that fails because the token expired, for a
   * command allowed to, posts the progress to the channel instead and
   * remembers the message. Any other failure is rethrown.
   */
  private async editOrMove({
    interaction,
    content,
    state,
  }: {
    interaction: ChatInputCommandInteraction;
    content: string;
    state: ProgressState;
  }): Promise<void> {
    try {
      await interaction.editReply(content);
    } catch (error) {
      if (
        !this.channelFallbackCommands.has(interaction.commandName) ||
        !this.replyShape.isReplyExpired(error)
      ) {
        throw error;
      }
      this.logger.log(
        `Posting the /${interaction.commandName} progress for ${interaction.user.tag} (${interaction.user.id}) to channel ${interaction.channelId} instead, as the interaction expired`,
      );
      const channel = await this.channelOf(interaction);
      state.channelMessage = await channel.send(
        this.replyShape.toChannelMessage(
          content,
          interaction.user.id,
        ) as MessageCreateOptions,
      );
    }
  }

  private stateOf(interaction: RepliableInteraction): ProgressState {
    const existing = this.states.get(interaction);
    if (existing !== undefined) {
      return existing;
    }
    const created: ProgressState = {
      stopped: false,
      finalized: false,
      chain: Promise.resolve(),
    };
    this.states.set(interaction, created);
    return created;
  }

  /**
   * The interaction's channel. A command interaction always has one; were it
   * ever missing, the fetch of an empty id fails like any other failure.
   */
  private async channelOf(
    interaction: RepliableInteraction,
  ): Promise<SendableChannels> {
    const channelId = interaction.channelId ?? '';
    const channel = await interaction.client.channels.fetch(channelId);
    if (!channel) {
      throw new Error(`Discord channel not found: ${channelId}`);
    }
    if (!channel.isSendable()) {
      throw new Error(`Discord channel is not sendable: ${channelId}`);
    }
    return channel;
  }
}
