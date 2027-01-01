import { ErrorLogService } from '@blood-bowl-tracker/logging';
import { Injectable, Logger } from '@nestjs/common';
import type { RepliableInteraction } from 'discord.js';
import { DiscordAPIError, MessageFlags, RESTJSONErrorCodes } from 'discord.js';

import { ReplyTimeLimitError } from './reply-time-limit-error';

/**
 * How long a handler may run before its reply is deferred. Discord rejects a
 * first answer that arrives more than about 3 seconds after the interaction,
 * and the deferral itself has to reach Discord within that time.
 */
export const AUTO_DEFER_AFTER_MS = 1_500;

/** How long a handler whose reply was auto-deferred may run in total. */
export const REPLY_TIME_LIMIT_MS = 15_000;

/** One interaction being watched while its handler runs. */
interface Watch {
  startedAt: number;
  deferTimer: NodeJS.Timeout | undefined;
  limitTimer: NodeJS.Timeout | undefined;
  /** The auto-deferral, once started. Never rejects. */
  deferral: Promise<void> | undefined;
  /** Whether the handler finished, or claimed the interaction. */
  ended: boolean;
  /** Whether the time limit passed, so the user is told to try again. */
  expired: boolean;
  /** Ends the wait for the handler. */
  expire: () => void;
}

/**
 * Keeps a slow handler's reply within Discord's window for a first answer.
 * While the handler runs, its reply is deferred once `AUTO_DEFER_AFTER_MS`
 * has passed, so Discord shows its "thinking" state until the caller edits the
 * result in. Once deferred, the handler has until `REPLY_TIME_LIMIT_MS` to
 * finish, so that state never lingers. A handler that finishes sooner is never
 * deferred, and one whose deferral failed has no time limit. A deferral that
 * fails because Discord had already accepted it counts as done.
 *
 * Code that acknowledges the interaction itself while the handler runs must
 * first `claim` it, since Discord accepts only one acknowledgement.
 */
@Injectable()
export class AutoDeferralService {
  private readonly logger = new Logger(AutoDeferralService.name);
  private readonly watches = new WeakMap<RepliableInteraction, Watch>();

  constructor(private readonly errorLog: ErrorLogService) {}

  /**
   * Runs `work`, the handler answering `interaction`, and settles as it does,
   * but never while a deferral is in flight: afterwards
   * `interaction.deferred` tells how to send the reply. Rejects with a
   * `ReplyTimeLimitError` when the time limit passes first; what `work` comes
   * to after that is only logged.
   */
  async run<T>(
    interaction: RepliableInteraction,
    work: () => Promise<T>,
  ): Promise<T> {
    const limit = Promise.withResolvers<undefined>();
    const watch: Watch = {
      startedAt: Date.now(),
      deferTimer: undefined,
      limitTimer: undefined,
      deferral: undefined,
      ended: false,
      expired: false,
      expire: () => {
        limit.resolve(undefined);
      },
    };
    watch.deferTimer = setTimeout(() => {
      watch.deferral = this.defer(interaction, watch);
    }, AUTO_DEFER_AFTER_MS);
    this.watches.set(interaction, watch);
    try {
      const running = work();
      const finished = await Promise.race([
        running.then((value) => ({ value })),
        limit.promise,
      ]);
      if (finished === undefined) {
        void this.discardLate(interaction, running);
        throw new ReplyTimeLimitError();
      }
      return finished.value;
    } finally {
      this.end(watch);
      await watch.deferral;
    }
  }

  /**
   * Hands the acknowledgement of `interaction` to the caller: no
   * auto-deferral starts after this, no time limit applies, and one in flight
   * has settled once this resolves. The caller must then check
   * `interaction.deferred`. Does nothing for an interaction that is not being
   * watched. Rejects with a `ReplyTimeLimitError` when the time limit has
   * already passed: the user was told to try again, so the work the caller is
   * about to start must not run unseen.
   */
  async claim(interaction: RepliableInteraction): Promise<void> {
    const watch = this.watches.get(interaction);
    if (watch === undefined) {
      return;
    }
    if (watch.expired) {
      throw new ReplyTimeLimitError();
    }
    this.end(watch);
    await watch.deferral;
  }

  private end(watch: Watch): void {
    watch.ended = true;
    clearTimeout(watch.deferTimer);
    clearTimeout(watch.limitTimer);
  }

  /** Defers the reply privately, then starts the time limit. */
  private async defer(
    interaction: RepliableInteraction,
    watch: Watch,
  ): Promise<void> {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        `Failed to defer the slow reply to interaction ${interaction.id}`,
        error,
      );
      if (!this.isAlreadyAcknowledged(error)) {
        return;
      }
      // A retried deferral that Discord had accepted the first time: the
      // reply must be edited in.
      interaction.deferred = true;
    }
    if (watch.ended) {
      return;
    }
    watch.limitTimer = setTimeout(
      () => {
        watch.expired = true;
        watch.expire();
      },
      watch.startedAt + REPLY_TIME_LIMIT_MS - Date.now(),
    );
  }

  private isAlreadyAcknowledged(error: unknown): boolean {
    return (
      error instanceof DiscordAPIError &&
      error.code === RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged
    );
  }

  /** Logs how a handler ended after its time limit had passed. */
  private async discardLate(
    interaction: RepliableInteraction,
    running: Promise<unknown>,
  ): Promise<void> {
    try {
      await running;
      this.logger.warn(
        `Discarded the late reply to interaction ${interaction.id}`,
      );
    } catch (error) {
      this.errorLog.logWarn(
        this.logger,
        `Discarded the late failure of interaction ${interaction.id}`,
        error,
      );
    }
  }
}
