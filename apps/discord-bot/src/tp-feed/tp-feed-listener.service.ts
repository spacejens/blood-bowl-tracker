import { DiscordClientService } from '@blood-bowl-tracker/discord-client';
import { ErrorLogService } from '@blood-bowl-tracker/logging';
import type { TpFeedMessageInput } from '@blood-bowl-tracker/parse-tp-feed';
import { TpFeedParserService } from '@blood-bowl-tracker/parse-tp-feed';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Message } from 'discord.js';
import { MessageFlags } from 'discord.js';

import { DiscordBotConfigService } from '../discord-bot-config.service';
import { TpFeedFormatterService } from './tp-feed-formatter.service';
import { TpFeedImportService } from './tp-feed-import.service';

/** Discord's `:heavy_check_mark:`, marking a source message as handled. */
const PROCESSED_REACTION = '✔️';

/**
 * Discord's `:heavy_multiplication_x:`, marking a source message the parser
 * recognised but deliberately ignores: nothing was done with it.
 */
const IGNORED_REACTION = '✖️';

/**
 * Discord's `:grey_question:`, marking a source message that is not a TP
 * notification at all, such as a human post.
 */
const NOT_A_NOTIFICATION_REACTION = '❔';

/**
 * Wires the TP notification feed to Discord: watches the configured source
 * channel, parses each message, echoes a one-line interpretation to the
 * configured debug channel and imports what the notification is about through
 * `TpFeedImportService` — or, for a message that looks like a TP
 * notification but does not parse, a one-line notice linking back to it.
 *
 * The two channels are independently optional. With no source channel the
 * handler is never registered at all, so the feature costs nothing; with a
 * source but no debug channel the parsing (and its drift warnings) and the
 * imports still run, and import failures are only logged, which is useful
 * for watching the logs before committing to a channel.
 *
 * The source channel id is read once, at registration, and closed over: the
 * configuration cannot change while the process runs, so re-reading it per
 * message would buy nothing. The TP scraping switch is a cheap getter and is
 * simply read per message, after the debug echo.
 *
 * Every source message that is fully, successfully handled also gets a ✔️
 * reaction, and a notification the parser deliberately ignores gets a ✖️ and
 * one that is not a notification at all gets a ❔, so the source channel itself
 * shows at a glance which messages were handled, which were skipped on
 * purpose, which were never notifications and, by omission, which were not: missed entirely (downtime,
 * a crash, or a message that arrived before the bot was listening), not
 * understood (an unrecognized notification), not fully processed (a
 * failed debug-channel post), not imported (a real import failure), or not
 * imported at all because `TP_SCRAPING_ENABLED` is false.
 *
 * Each message's handling is tracked while it runs, so a shutdown can
 * `settle` it: once the TP imports have drained, the failure lines and
 * reactions still owed are posted before Discord disconnects.
 */
@Injectable()
export class TpFeedListenerService implements OnModuleInit {
  private readonly logger = new Logger(TpFeedListenerService.name);
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    private readonly discordClient: DiscordClientService,
    private readonly config: DiscordBotConfigService,
    private readonly parser: TpFeedParserService,
    private readonly formatter: TpFeedFormatterService,
    private readonly feedImport: TpFeedImportService,
    private readonly errorLog: ErrorLogService,
  ) {}

  onModuleInit(): void {
    const sourceChannelId = this.config.getTpFeedSourceDiscordChannelId();
    if (!sourceChannelId) {
      this.logger.log(
        'No TP feed source channel configured; not listening for TP notifications',
      );
      return;
    }
    this.logger.log(
      `Listening for TP notifications in channel ${sourceChannelId}`,
    );
    this.discordClient.registerMessageHandler((message) =>
      this.track(this.handleMessage(message, sourceChannelId)),
    );
  }

  /**
   * Resolves once every message handling in flight now has finished, its
   * import's failure line and reaction included. Never rejects: a failed
   * handling is the Discord client's to log.
   */
  async settle(): Promise<void> {
    await Promise.allSettled([...this.inFlight]);
  }

  /**
   * Counts a handling as in flight until it settles. Called with the
   * promise `handleMessage` returns synchronously, so a handling still
   * waiting for its import is always counted.
   */
  private track(handling: Promise<void>): Promise<void> {
    this.inFlight.add(handling);
    const forget = () => {
      this.inFlight.delete(handling);
    };
    handling.then(forget, forget);
    return handling;
  }

  /**
   * Every message the bot can see reaches here, so the channel check comes
   * first and before any parsing work.
   *
   * The ✔️ reaction means the message was fully, successfully handled, so it
   * is added only when processing actually finished: the message parsed as an
   * event, its description was posted (or there is no debug channel), and its
   * import had no real failure. A TP notification the parser recognises but
   * deliberately ignores gets ✖️ instead, since nothing was done with it. A
   * message that is not a TP notification at all, such as a human post, gets
   * ❔ instead. A failed
   * import is posted to the debug channel when there is one — once per
   * import, so a trophy announcement merged into an already-queued import
   * does not post that import's failure again; either way it withholds the
   * reaction.
   *
   * When `TP_SCRAPING_ENABLED` is false a parsed event is still described in
   * the debug channel, but never enqueued for import — so nothing reaches TP —
   * and the reaction is withheld, since the notification was not imported.
   *
   * An unrecognized message is never reacted to: classifying it as
   * unrecognized is not handling it. It is still reported to the debug
   * channel when one is configured, but the reaction is withheld whether
   * that post succeeds, fails, or is skipped for lack of a debug channel.
   *
   * A failed post is logged and dropped rather than retried or queued,
   * like the standby's startup message (see `startup-notifier.service.ts`):
   * this output is diagnostic, and a missed line is not worth the machinery.
   */
  private async handleMessage(
    message: Message,
    sourceChannelId: string,
  ): Promise<void> {
    if (message.channelId !== sourceChannelId) {
      return;
    }
    const result = this.parser.parse(this.toFeedInput(message));
    if (result.status === 'ignored') {
      await this.react(message, IGNORED_REACTION);
      return;
    }
    if (result.status === 'not-a-notification') {
      await this.react(message, NOT_A_NOTIFICATION_REACTION);
      return;
    }
    const debugChannelId = this.config.getTpFeedDebugDiscordChannelId();
    if (result.status === 'unrecognized') {
      if (debugChannelId) {
        // `message.url` is discord.js's own jump-link getter
        // (https://discord.com/channels/<guild>/<channel>/<message>), so a
        // maintainer can open the message that did not parse.
        await this.postToDebugChannel(
          debugChannelId,
          this.formatter.formatUnrecognized(message.url),
        );
      }
      return;
    }
    if (!this.config.getTpScrapingEnabled()) {
      // TP scraping is switched off: the notification is still interpreted
      // and echoed, but nothing is imported, so it was not fully handled and
      // gets no reaction.
      if (debugChannelId) {
        await this.postToDebugChannel(
          debugChannelId,
          this.formatter.format(result.event),
        );
      }
      return;
    }
    // Enqueued before the first await, so imports queue in arrival order.
    const imported = this.feedImport.enqueue(result.event);
    const described =
      !debugChannelId ||
      (await this.postToDebugChannel(
        debugChannelId,
        this.formatter.format(result.event),
      ));
    const importResult = await imported;
    if (
      importResult.failed &&
      !importResult.alreadyReported &&
      debugChannelId
    ) {
      await this.postToDebugChannel(
        debugChannelId,
        this.formatter.formatImportFailure(importResult, result.event.link),
      );
    }
    if (described && !importResult.failed) {
      await this.react(message, PROCESSED_REACTION);
    }
  }

  /**
   * Posts one line to the debug channel. Returns whether the post succeeded;
   * a failure is logged and swallowed so the caller only has to decide
   * whether to mark the source message processed.
   */
  private async postToDebugChannel(
    channelId: string,
    content: string,
  ): Promise<boolean> {
    try {
      await this.discordClient.sendMessage(channelId, {
        content,
        // TP notification text is free-form and could contain something
        // that reads as a mention (e.g. a player or coach name starting
        // with @); nothing in this feed should ever ping anyone.
        allowedMentions: { parse: [] },
        // The debug channel is a quick, scannable log; the tourplay.net and
        // Discord jump links stay clickable, but Discord renders no preview
        // card under them.
        flags: [MessageFlags.SuppressEmbeds],
      });
      return true;
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to post TP feed message to channel ${channelId}`,
        error,
      );
      return false;
    }
  }

  /** The parts of a Discord message the TP feed parser reads. */
  private toFeedInput(message: Message): TpFeedMessageInput {
    return {
      id: message.id,
      fromWebhook: Boolean(message.webhookId),
      embed: message.embeds.at(0),
    };
  }

  /**
   * Reacts directly on the message object already in hand — no channel
   * fetch is needed. A failure (missing permission, message already
   * deleted, API error) is logged and dropped, like a failed post.
   */
  private async react(message: Message, emoji: string): Promise<void> {
    try {
      await message.react(emoji);
    } catch (error) {
      this.errorLog.logError(
        this.logger,
        `Failed to react to TP feed message ${message.id} in channel ${message.channelId}`,
        error,
      );
    }
  }
}
