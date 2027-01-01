import type {
  NominationDetail,
  PlayerContextNames,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type {
  APIMessageTopLevelComponent,
  RESTPostAPIChannelMessageJSONBody,
} from 'discord.js';
import { ComponentType, MessageFlags, userMention } from 'discord.js';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import type { TpRosterAndMatchUrls } from '../tp-links/tp-link-line.service';
import { TpLinkLineService } from '../tp-links/tp-link-line.service';
import { NominationTextService } from './nomination-text.service';

/**
 * The nominations-channel post of one nomination, as a Components V2 message:
 * the player with their context, the competition, the match if any, the
 * reason, who nominated them and links to TP if any; below it, a button
 * opening the player's deepdive. Nobody is notified, whatever a reason says.
 *
 * Formatting only. Specs mock `EntityComponentsService`, which builds the
 * links, and pass the other collaborators, which are pure, real.
 */
@Injectable()
export class NominationMessageService {
  constructor(
    private readonly text: NominationTextService,
    private readonly entityComponents: EntityComponentsService,
    private readonly tpLinkLine: TpLinkLineService,
  ) {}

  async build(
    nomination: NominationDetail,
    context: PlayerContextNames | undefined,
    tpUrls: TpRosterAndMatchUrls,
  ): Promise<RESTPostAPIChannelMessageJSONBody> {
    const { matchName, matchPlayedAt } = nomination;
    const tpLine = this.tpLinkLine.rosterAndMatch(tpUrls);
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
      ...(tpLine === undefined ? [] : ['', tpLine]),
    ];
    const links = await this.entityComponents.buildEntityComponents([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(nomination.playerId),
        label: nomination.playerName,
      },
    ]);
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
        ...(links.components as APIMessageTopLevelComponent[]),
      ],
    };
  }
}
