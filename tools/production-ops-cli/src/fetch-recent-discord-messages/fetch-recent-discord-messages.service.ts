import { DiscordRestService } from '@blood-bowl-tracker/production-access';
import { Injectable } from '@nestjs/common';

/** Discord's own bounds on the `limit` query parameter for this endpoint. */
export const MIN_COUNT = 1;
export const MAX_COUNT = 100;

/**
 * Fetches the most recent messages of one Discord channel, or the ones before
 * a given message when paging back, and returns
 * Discord's response verbatim, so embeds, attachments and every other field
 * survive intact for a human to inspect. `runCli` pretty-prints whatever
 * this returns.
 */
@Injectable()
export class FetchRecentDiscordMessagesService {
  constructor(private readonly discordRest: DiscordRestService) {}

  async run(
    channelId: string,
    count: number,
    before?: string,
  ): Promise<unknown> {
    // Runs before any Discord call, so before the token is read: this is about the input itself,
    // independent of any credential or connection.
    if (!Number.isInteger(count) || count < MIN_COUNT || count > MAX_COUNT) {
      throw new Error(
        `count must be an integer between ${MIN_COUNT} and ${MAX_COUNT} ` +
          `(Discord's own limit for this endpoint), got ${String(count)}.`,
      );
    }
    if (!/^\d+$/v.test(channelId)) {
      throw new Error(
        `channel id must be a Discord snowflake (digits only), got '${channelId}'.`,
      );
    }
    if (before !== undefined && !/^\d+$/v.test(before)) {
      throw new Error(
        `before must be a Discord message id (digits only), got '${before}'.`,
      );
    }
    return await this.discordRest.getRecentMessages(channelId, count, before);
  }
}
