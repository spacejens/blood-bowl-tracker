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
  channelMessage: Message | undefined;
  /**
   * Set once the final reply was handed to `postToChannel` or `replace`:
   * later updates and final posts are ignored. Cleared again when a
   * `replace` failed in a way that a retry cannot duplicate, so a later
   * update, `replace` or `postToChannel` goes ahead.
   */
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
 * dispatcher's final channel post (`postToChannel`) deletes that message and
 * posts the result as a new message mentioning the user, which notifies them
 * (an edit would not), so no stale progress message stays behind. Progress is
 * best-effort: a failure is logged as a warning, never thrown, and stops
 * further updates for that interaction. Updates and the final post of one
 * interaction run strictly one after another, and updates after the final
 * post are ignored. A command that must answer before `execute` returns (an
 * import interrupted by a shutdown) replaces the reply through `replace`;
 * whichever of `replace` and `postToChannel` comes first is the interaction's
 * final reply, and later ones post nothing, unless that `replace` failed
 * in a way a retry cannot duplicate. Progress edits are shaped like any edit
 * of a deferred reply, so they carry the share button too.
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
    if (typeof interaction.editReply !== 'function') {
      return;
    }
    const state = this.stateOf(interaction);
    if (state.finalized) {
      return;
    }
    await this.enqueue(state, () =>
      this.applyUpdate({ interaction, content, state }),
    );
  }

  /**
   * Posts a reply whose interaction expired to the interaction's channel as
   * a new message mentioning the user. When its progress already moved to a
   * channel message, that message is deleted first (best-effort: a failed
   * delete is a warning and the reply is posted regardless). Waits for
   * in-flight updates, and later updates are ignored. Posts at most one final
   * reply per interaction: once a reply was posted or `replace`d, it posts
   * nothing, unless that `replace` failed without sending a channel message
   * (see `replace`).
   * Best-effort: a failure is logged rather than thrown, since the user can
   * no longer be answered any other way.
   */
  async postToChannel(
    interaction: RepliableInteraction,
    content: CommandReply,
    commandName: string,
  ): Promise<void> {
    const state = this.stateOf(interaction);
    if (state.finalized) {
      this.logger.log(
        `Not posting the /${commandName} reply to its channel: the interaction already has its final reply`,
      );
      return;
    }
    state.finalized = true;
    await this.enqueue(state, async () => {
      await this.applyFinal({ interaction, content, commandName, state });
    });
  }

  /**
   * Replaces the interaction's reply with `content` while the command's
   * `execute` is still running, for a command that must answer before it
   * returns (such as an import interrupted by a shutdown). Edits the reply.
   * When Discord no longer lets it be edited and the command opted into the
   * channel fallback, posts `content` to the channel as `postToChannel`
   * does. This is the interaction's final reply: later progress updates
   * are ignored, a later `postToChannel` posts nothing, and a second
   * `replace` does nothing. Waits for in-flight updates first. Does nothing
   * for an interaction that cannot be edited (the `/debuginteractions`
   * retrigger's stand-in). Best-effort: a failure is logged, never thrown.
   * A failure a retry cannot duplicate leaves the reply not final, so a
   * later progress update, another `replace` or a `postToChannel` still goes
   * ahead: the edit failing other than by expiry (it may in fact have been
   * applied, but a retry only edits the same reply again) or the channel
   * not being found before posting. A failed channel send stays final: the
   * message may have arrived, and posting again could duplicate it.
   */
  async replace(
    interaction: ChatInputCommandInteraction,
    content: CommandReply,
  ): Promise<void> {
    if (typeof interaction.editReply !== 'function') {
      return;
    }
    const state = this.stateOf(interaction);
    if (state.finalized) {
      return;
    }
    state.finalized = true;
    await this.enqueue(state, () =>
      this.applyReplace({ interaction, content, state }),
    );
  }

  private async applyReplace({
    interaction,
    content,
    state,
  }: {
    interaction: ChatInputCommandInteraction;
    content: CommandReply;
    state: ProgressState;
  }): Promise<void> {
    try {
      await interaction.editReply(
        this.replyShape.toEditReply(content, interaction),
      );
    } catch (error) {
      if (
        !this.channelFallbackCommands.has(interaction.commandName) ||
        !this.replyShape.isReplyExpired(error)
      ) {
        this.errorLog.logError(
          this.logger,
          `Failed to replace the /${interaction.commandName} reply`,
          error,
        );
        state.finalized = false;
        return;
      }
      const delivery = await this.applyFinal({
        interaction,
        content,
        commandName: interaction.commandName,
        state,
      });
      if (delivery === 'notSent') {
        state.finalized = false;
      }
    }
  }

  /**
   * Appends `task` to the interaction's chain. A task that throws is logged
   * and neither rejects the returned promise nor blocks later tasks.
   */
  private enqueue(
    state: ProgressState,
    task: () => Promise<void>,
  ): Promise<void> {
    const run = state.chain
      .then(task)
      .catch((error: unknown) =>
        this.errorLog.logWarn(
          this.logger,
          'A reply progress task failed',
          error,
        ),
      );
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
  }): Promise<'sent' | 'notSent' | 'uncertain'> {
    let sending = false;
    try {
      const who = `${interaction.user.tag} (${interaction.user.id}) to channel ${interaction.channelId}`;
      const message = this.replyShape.toChannelMessage(
        content,
        interaction.user.id,
      );
      if (state.channelMessage !== undefined) {
        await this.deleteProgressMessage(state.channelMessage, commandName);
        state.channelMessage = undefined;
      }
      this.logger.log(
        `Posting the /${commandName} reply for ${who} instead, as the interaction expired`,
      );
      const channel = await this.channelOf(interaction);
      sending = true;
      await channel.send(message as MessageCreateOptions);
      return 'sent';
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to post the /${commandName} reply to channel ${interaction.channelId ?? 'unknown'}`,
        error,
      );
      return sending ? 'uncertain' : 'notSent';
    }
  }

  private async deleteProgressMessage(
    message: Message,
    commandName: string,
  ): Promise<void> {
    try {
      await message.delete();
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        `Failed to delete the /${commandName} progress message before posting the reply`,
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
      await interaction.editReply(
        this.replyShape.toEditReply(content, interaction),
      );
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
      channelMessage: undefined,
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
