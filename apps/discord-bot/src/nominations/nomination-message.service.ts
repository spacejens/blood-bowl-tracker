import type {
  NominationDetail,
  PlayerContextNames,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { RESTPostAPIChannelMessageJSONBody } from 'discord.js';
import { ComponentType, MessageFlags, userMention } from 'discord.js';

import { NominationTextService } from './nomination-text.service';

/**
 * The nominations-channel post of one nomination, as a Components V2 message:
 * the player with their context, the competition, the match if any, the
 * reason and who nominated them. Nobody is notified, whatever a reason says.
 *
 * Pure formatting over the pure `NominationTextService`, so specs pass both
 * real.
 */
@Injectable()
export class NominationMessageService {
  constructor(private readonly text: NominationTextService) {}

  build(
    nomination: NominationDetail,
    context: PlayerContextNames | undefined,
  ): RESTPostAPIChannelMessageJSONBody {
    const { matchName, matchPlayedAt } = nomination;
    const heading = [
      `## Nominated: ${nomination.playerName}`,
      ...(context === undefined
        ? []
        : [
            [
              context.positionName,
              context.teamName,
              context.raceName,
              context.eraName,
              context.coachName,
            ].join(', '),
          ]),
    ];
    const details = [
      `Competition: ${nomination.competitionName}`,
      ...(matchName === null || matchPlayedAt === null
        ? []
        : [`Match: ${this.text.match(matchName, matchPlayedAt)}`]),
      `Reason: ${this.text.markdownReason(nomination.reason)}`,
      `Nominated by: ${userMention(nomination.nominatorDiscordUserId)}`,
    ];
    return {
      flags: MessageFlags.IsComponentsV2,
      allowed_mentions: { parse: [] },
      components: [
        {
          type: ComponentType.Container,
          components: [
            { type: ComponentType.TextDisplay, content: heading.join('\n') },
            { type: ComponentType.Separator },
            { type: ComponentType.TextDisplay, content: details.join('\n') },
          ],
        },
      ],
    };
  }
}
