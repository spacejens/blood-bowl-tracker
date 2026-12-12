import { ChannelMessageService } from '@blood-bowl-tracker/discord-client';
import type {
  PoisonGameEvent,
  PoisonGameEventReporter,
} from '@blood-bowl-tracker/game-events';
import { Injectable } from '@nestjs/common';

import { DiscordBotConfigService } from '../discord-bot-config.service';

const MAX_CONTENT_LENGTH = 2000;
const MAX_REASON_LENGTH = 1000;
const CODE_BLOCK_OVERHEAD = '\n```json\n\n```'.length;

/**
 * Posts each poison game event, once, to the game events debug channel, so
 * a maintainer sees a producer bug without reading logs. Posts nothing when
 * no debug channel is configured; a failed post rejects, which the
 * dispatcher logs.
 */
@Injectable()
export class GameEventsDebugReporterService implements PoisonGameEventReporter {
  constructor(
    private readonly config: DiscordBotConfigService,
    private readonly channelMessages: ChannelMessageService,
  ) {}

  async report(event: PoisonGameEvent): Promise<void> {
    const channelId = this.config.getGameEventsDebugDiscordChannelId();
    if (channelId === undefined) {
      return;
    }
    const reason = event.reason.slice(0, MAX_REASON_LENGTH);
    const heading = `Poison game event ${event.id} (${event.type} from ${event.origin}) was skipped: ${reason}`;
    const payload = JSON.stringify(event.payload, null, 2);
    const room = MAX_CONTENT_LENGTH - heading.length - CODE_BLOCK_OVERHEAD;
    const shown =
      payload.length <= room
        ? payload
        : `${payload.slice(0, Math.max(0, room - 1))}…`;
    await this.channelMessages.postMessage(channelId, {
      content: `${heading}\n\`\`\`json\n${shown}\n\`\`\``,
      allowed_mentions: { parse: [] },
    });
  }
}
