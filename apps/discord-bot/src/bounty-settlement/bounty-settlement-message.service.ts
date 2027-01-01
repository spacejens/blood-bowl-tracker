import type { SettledBountyOutcome } from '@blood-bowl-tracker/domain-enums';
import type {
  BountyClaimant,
  SettledPlayerBounty,
} from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type {
  APIMessageTopLevelComponent,
  RESTPostAPIChannelMessageJSONBody,
} from 'discord.js';
import { ComponentType, MessageFlags } from 'discord.js';

import {
  BountyLinesService,
  MAX_BOUNTY_TEXT_LENGTH,
} from '../bounty-announcements/bounty-lines.service';
import { BountyPayerService } from '../bounty-announcements/bounty-payer.service';
import {
  PLAYER_BUTTON_CUSTOM_ID_PREFIX,
  TEAM_BUTTON_CUSTOM_ID_PREFIX,
} from '../deepdive/button-custom-ids';
import { PlayerRowButtonService } from '../deepdive/player-row-button.service';
import type { EntityComponentEntry } from '../entity-components.service';
import { EntityComponentsService } from '../entity-components.service';

/** What one settlement message shows. */
export interface BountySettlement {
  player: { id: number; name: string; positionName: string; teamName: string };
  outcome: SettledBountyOutcome;
  /** The bounties settled together; never empty. */
  bounties: readonly SettledPlayerBounty[];
  /** Named when the outcome is `claimed` and the claimant was found. */
  claimant: BountyClaimant | undefined;
  /** The file name of the photo uploaded with the message, if any. */
  photoName: string | undefined;
}

/**
 * The bounties-channel message telling how a player's bounties were settled,
 * as a Components V2 message laid out like the wanted announcement: a
 * container with a heading and a line on the outcome, the player's photo
 * when the message is uploaded with one, the bounty lines and a total;
 * below it, deepdive buttons for the player, the claiming player and
 * team when known, and each known paying team.
 *
 * The lines and total come from `BountyLinesService`, which fits them
 * within Discord's limit. Nobody is mentioned, whatever a reason says.
 *
 * Formatting only. Specs mock `EntityComponentsService`, which builds the
 * links, and pass the other collaborators, which are pure, real.
 */
@Injectable()
export class BountySettlementMessageService {
  constructor(
    private readonly lines: BountyLinesService,
    private readonly payer: BountyPayerService,
    private readonly entityComponents: EntityComponentsService,
    private readonly playerRowButton: PlayerRowButtonService,
  ) {}

  async build(
    settlement: BountySettlement,
  ): Promise<RESTPostAPIChannelMessageJSONBody> {
    const { player, bounties, claimant, photoName } = settlement;
    const entries: EntityComponentEntry[] = [
      {
        customIdPrefix: PLAYER_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(player.id),
        label: player.name,
      },
    ];
    if (claimant?.player) {
      const { id, name, ...position } = claimant.player;
      entries.push(
        this.playerRowButton.buildPlayerRowButton({
          playerId: id,
          playerName: name,
          ...position,
        }),
      );
    }
    for (const bounty of bounties) {
      const button = this.payer.teamButton(bounty);
      if (button !== undefined) {
        entries.push(button);
      }
    }
    if (claimant) {
      entries.push({
        customIdPrefix: TEAM_BUTTON_CUSTOM_ID_PREFIX,
        entityId: String(claimant.teamId),
        label: claimant.teamName,
      });
    }
    const links = await this.entityComponents.buildEntityComponents(entries);
    const heading = `${this.heading(settlement)}\n${player.positionName}, ${player.teamName}\n${this.outcomeLine(settlement)}`;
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

  /** The title of the settlement message when it is a forum post. */
  postTitle(playerName: string, outcome: SettledBountyOutcome): string {
    switch (outcome) {
      case 'claimed':
      case 'killed':
        return `Bounties claimed: ${playerName}`;
      case 'escaped_retired':
      case 'escaped_era_ended':
        return `Escaped justice: ${playerName}`;
      default:
        return this.assertNever(outcome);
    }
  }

  private heading(settlement: BountySettlement): string {
    const { name } = settlement.player;
    switch (settlement.outcome) {
      case 'claimed':
      case 'killed':
        return `## Bounties claimed: ${name}`;
      case 'escaped_retired':
      case 'escaped_era_ended':
        return `## ${name} escaped justice and disappeared`;
      default:
        return this.assertNever(settlement.outcome);
    }
  }

  /**
   * The outcome line. The claiming team is bold on purpose, as part of the
   * bounties channel's poster styling; the killer stays plain.
   */
  private outcomeLine(settlement: BountySettlement): string {
    const { claimant, player } = settlement;
    switch (settlement.outcome) {
      case 'claimed':
        if (!claimant) {
          return 'The claimant could not be found.';
        }
        return claimant.player
          ? `Claimed by **${claimant.teamName}**, killed by ${claimant.player.name}.`
          : `Claimed by **${claimant.teamName}**.`;
      case 'killed':
        return `${player.name} is dead. The claimant is not yet known.`;
      case 'escaped_retired':
        return 'Retired before anyone could claim the bounty.';
      case 'escaped_era_ended':
        return 'Their era ended with the bounty unclaimed.';
      default:
        return this.assertNever(settlement.outcome);
    }
  }

  private assertNever(value: never): never {
    throw new Error(`Unexpected bounty outcome: ${String(value)}`);
  }
}
