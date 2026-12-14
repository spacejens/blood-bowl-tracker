import type { ActivePlayerBounty } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type {
  APIMessageTopLevelComponent,
  RESTPostAPIChannelMessageJSONBody,
} from 'discord.js';
import { ComponentType, MessageFlags } from 'discord.js';

import { PLAYER_BUTTON_CUSTOM_ID_PREFIX } from '../deepdive/button-custom-ids';
import { EntityComponentsService } from '../entity-components.service';
import {
  BountyLinesService,
  MAX_BOUNTY_TEXT_LENGTH,
} from './bounty-lines.service';
import { BountyPayerService } from './bounty-payer.service';

/** Discord's limit on the length of a post's title. */
const MAX_POST_TITLE_LENGTH = 100;

/** What one player's announcement shows. */
export interface BountyAnnouncement {
  player: { id: number; name: string; positionName: string; teamName: string };
  /** The player's active bounties, oldest first; never empty. */
  bounties: ActivePlayerBounty[];
  /** The file name of the photo uploaded with the message, if any. */
  photoName?: string;
  /**
   * Whether the announcement starts a forum post, whose title already names
   * the team, so the heading leaves it out.
   */
  asPost: boolean;
}

/**
 * The bounties-channel announcement of one player's active bounties, as a
 * Components V2 message: a container with a heading naming the player, their
 * position and team, the player's photo when the message is uploaded with
 * one, one line per bounty (amount, paying team, reason) and a total; below
 * it, deepdive buttons for the player and each known paying team, built by `EntityComponentsService` like every other drill-down.
 *
 * The lines and total come from `BountyLinesService`, which fits them
 * within Discord's limit. Nobody is mentioned, whatever a reason says.
 *
 * Pure formatting whose collaborators are a pure chain, so specs pass them
 * real.
 */
@Injectable()
export class BountyAnnouncementMessageService {
  constructor(
    private readonly lines: BountyLinesService,
    private readonly payer: BountyPayerService,
    private readonly entityComponents: EntityComponentsService,
  ) {}

  /**
   * The title of the announcement when it is a forum post: the player and
   * their team. An over-long player name is shortened with `…` so the team
   * still fits Discord's limit; when not even one character of the name
   * would fit, the title is returned whole and the client cuts it.
   */
  postTitle(playerName: string, teamName: string): string {
    const title = `Wanted: ${playerName} (${teamName})`;
    const excess = Array.from(title).length - MAX_POST_TITLE_LENGTH;
    const name = Array.from(playerName);
    if (excess <= 0 || name.length - excess < 2) {
      return title;
    }
    const shortened = name.slice(0, name.length - excess - 1).join('');
    return `Wanted: ${shortened}… (${teamName})`;
  }

  build(announcement: BountyAnnouncement): RESTPostAPIChannelMessageJSONBody {
    const { player, bounties, photoName, asPost } = announcement;
    const links = this.entityComponents.buildEntityComponents([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(player.id),
        label: player.name,
      },
      ...bounties.flatMap((bounty) => {
        const button = this.payer.teamButton(bounty);
        return button === null ? [] : [button];
      }),
    ]);
    const subtitle = asPost
      ? player.positionName
      : `${player.positionName}, ${player.teamName}`;
    const heading = `## Wanted: ${player.name}\n${subtitle}`;
    const total = this.lines.total(bounties, links.overflowNote);
    const list = this.lines.list(
      bounties,
      MAX_BOUNTY_TEXT_LENGTH - heading.length - total.length,
    );
    return {
      flags: MessageFlags.IsComponentsV2,
      allowed_mentions: { parse: [] },
      components: [
        {
          type: ComponentType.Container,
          components: [
            { type: ComponentType.TextDisplay, content: heading },
            ...(photoName === undefined
              ? []
              : [
                  {
                    type: ComponentType.MediaGallery as const,
                    items: [{ media: { url: `attachment://${photoName}` } }],
                  },
                ]),
            { type: ComponentType.Separator },
            { type: ComponentType.TextDisplay, content: list },
            { type: ComponentType.TextDisplay, content: total },
          ],
        },
        ...(links.components as APIMessageTopLevelComponent[]),
      ],
    };
  }
}
