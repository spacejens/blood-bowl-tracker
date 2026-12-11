import type { ActivePlayerBounty } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type {
  APIMessageTopLevelComponent,
  RESTPostAPIChannelMessageJSONBody,
} from 'discord.js';
import { ComponentType, MessageFlags } from 'discord.js';

import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../deepdive/button-custom-ids';
import type { EntityComponentEntry } from '../entity-components.service';
import { EntityComponentsService } from '../entity-components.service';
import { NumberFormatterService } from '../shared/number-formatter.service';

/** What one player's announcement shows. */
export interface BountyAnnouncement {
  player: { id: number; name: string; positionName: string; teamName: string };
  /** The player's active bounties, oldest first; never empty. */
  bounties: ActivePlayerBounty[];
}

/**
 * The most text the message's text displays hold together: below Discord's
 * 4000-character limit for a Components V2 message, with headroom.
 */
const MAX_TEXT_LENGTH = 3500;

/** The lengths reasons are cut to, in turn, until every bounty line fits. */
const REASON_LENGTHS = [1000, 500, 250, 125];

/**
 * The bounties-channel announcement of one player's active bounties, as a
 * Components V2 message: a container with a heading naming the player, their
 * position and team, one line per bounty (amount, paying team, reason) and a
 * total; below it, deepdive buttons for the player and each paying team,
 * built by `EntityComponentsService` like every other drill-down.
 *
 * Reasons are shortened to keep the text within Discord's limit; when even
 * short reasons do not fit, the last bounties collapse into one
 * "…and N more." line, while the total still counts them all. Nobody is
 * mentioned, whatever a reason says.
 *
 * Pure formatting whose collaborators are a pure chain, so specs pass them
 * real.
 */
@Injectable()
export class BountyAnnouncementMessageService {
  constructor(
    private readonly numbers: NumberFormatterService,
    private readonly entityComponents: EntityComponentsService,
  ) {}

  build(announcement: BountyAnnouncement): RESTPostAPIChannelMessageJSONBody {
    const { player, bounties } = announcement;
    const links = this.entityComponents.buildEntityComponents([
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(player.id),
        label: player.name,
      },
      ...bounties.map((bounty): EntityComponentEntry => ({
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(bounty.payingTeamId),
        label: bounty.payingTeamName,
      })),
    ]);
    const heading = `## Wanted: ${player.name}\n${player.positionName}, ${player.teamName}`;
    const total = this.total(bounties, links.overflowNote);
    const list = this.list(
      bounties,
      MAX_TEXT_LENGTH - heading.length - total.length,
    );
    return {
      flags: MessageFlags.IsComponentsV2,
      allowed_mentions: { parse: [] },
      components: [
        {
          type: ComponentType.Container,
          components: [
            { type: ComponentType.TextDisplay, content: heading },
            { type: ComponentType.Separator },
            { type: ComponentType.TextDisplay, content: list },
            { type: ComponentType.TextDisplay, content: total },
          ],
        },
        ...(links.components as APIMessageTopLevelComponent[]),
      ],
    };
  }

  private total(
    bounties: ActivePlayerBounty[],
    overflowNote: string | null,
  ): string {
    const sum = bounties.reduce((acc, bounty) => acc + bounty.amount, 0);
    const line = `**Total: ${this.numbers.gp(sum)}** from ${this.numbers.counted(bounties.length, 'bounty', 'bounties')}`;
    return overflowNote === null ? line : `${line}\n${overflowNote}`;
  }

  /** The bounty lines, fitted into `budget` characters. */
  private list(bounties: ActivePlayerBounty[], budget: number): string {
    for (const reasonLength of REASON_LENGTHS) {
      const text = this.lines(bounties, reasonLength).join('\n');
      if (text.length <= budget) {
        return text;
      }
    }
    const lines = this.lines(
      bounties,
      REASON_LENGTHS[REASON_LENGTHS.length - 1],
    );
    let kept = lines.length - 1;
    while (kept > 0 && this.collapsed(lines, kept).length > budget) {
      kept -= 1;
    }
    return this.collapsed(lines, kept);
  }

  private lines(
    bounties: ActivePlayerBounty[],
    reasonLength: number,
  ): string[] {
    return bounties.map(
      (bounty) =>
        `- **${this.numbers.gp(bounty.amount)}** from ${bounty.payingTeamName}: ${this.shorten(bounty.reason, reasonLength)}`,
    );
  }

  /** The first `kept` lines, then one line counting the rest. */
  private collapsed(lines: string[], kept: number): string {
    return [
      ...lines.slice(0, kept),
      `…and ${this.numbers.count(lines.length - kept)} more.`,
    ].join('\n');
  }

  private shorten(text: string, maxLength: number): string {
    return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
  }
}
