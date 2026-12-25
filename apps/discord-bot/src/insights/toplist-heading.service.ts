import { Injectable } from '@nestjs/common';
import type { InteractionReplyOptions } from 'discord.js';

import type { ToplistCopy } from './fact-tree.types';

/**
 * Puts a toplist's fixed wording on its rendered reply: the headline, with
 * the scope phrase when there is one, as the embed title, and the descriptive
 * sentence above the ranked rows (or above the no-data message). A plain
 * string reply, such as a timeout message, has no embed and is left as it is.
 */
@Injectable()
export class ToplistHeadingService {
  apply(
    reply: string | InteractionReplyOptions,
    copy: ToplistCopy,
    scopePhrase?: string,
  ): string | InteractionReplyOptions {
    if (typeof reply === 'string' || reply.embeds === undefined) {
      return reply;
    }
    const title =
      scopePhrase === undefined
        ? copy.headline
        : `${copy.headline} ${scopePhrase}`;
    return {
      ...reply,
      embeds: reply.embeds.map((embed, index) => {
        if (index > 0) {
          return embed;
        }
        const body = (embed as { description?: string }).description;
        return {
          ...embed,
          title,
          description:
            body === undefined
              ? copy.description
              : `${copy.description}\n\n${body}`,
        };
      }),
    };
  }
}
