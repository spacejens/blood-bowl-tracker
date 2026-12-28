import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { APIButtonComponent, InteractionReplyOptions } from 'discord.js';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js';

import { NOMINATIONS_NONE_MESSAGE } from '../../error-messages';
import { PlayerContextService } from '../../insights/player-context.service';
import { NOMINATIONS_PAGE_CUSTOM_ID_PREFIX } from './nomination-custom-ids';
import { NominationListPagesService } from './nomination-list-pages.service';

/**
 * Builds the `/nominations` reply for one page, for the command (page 1) and
 * its Previous/Next buttons. The nominations are read again every time, so a
 * page that no longer exists is answered with the nearest one that does.
 */
@Injectable()
export class NominationListReplyService {
  constructor(
    private readonly nominations: NominationsQueriesService,
    private readonly playerContext: PlayerContextService,
    private readonly pages: NominationListPagesService,
  ) {}

  /** `competitionId` is undefined when what was picked is no id. */
  async buildReply(
    competitionId: number | undefined,
    page: number,
  ): Promise<InteractionReplyOptions> {
    const nominations =
      competitionId === undefined
        ? []
        : await this.nominations.listByCompetition(competitionId);
    const pages = this.pages.buildPages(
      await this.playerContext.attachSuffixes(
        nominations,
        (nomination) => nomination.playerId,
        {
          includePosition: true,
          includeTeam: true,
          includeRace: false,
          includeEra: false,
          includeCoach: false,
        },
      ),
    );
    const current = Math.min(Math.max(page, 1), pages.length);
    const description = pages.at(current - 1);
    const [first] = nominations;
    if (description === undefined || first === undefined) {
      return {
        content: NOMINATIONS_NONE_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    // At page 1 and at the last page a button points past the end; it is
    // disabled, and the two ids still differ, as Discord requires.
    const button = (
      label: string,
      target: number,
      disabled: boolean,
    ): APIButtonComponent => ({
      type: ComponentType.Button,
      style: ButtonStyle.Secondary,
      label,
      custom_id: `${NOMINATIONS_PAGE_CUSTOM_ID_PREFIX}${first.competitionId}:${target}`,
      disabled,
    });
    return {
      embeds: [
        {
          title: `Nominations for ${first.competitionName}`,
          description,
          footer: { text: `Page ${current}/${pages.length}` },
        },
      ],
      components: [
        {
          type: ComponentType.ActionRow,
          components: [
            button('Previous', current - 1, current === 1),
            button('Next', current + 1, current === pages.length),
          ],
        },
      ],
      allowedMentions: { parse: [] },
      flags: MessageFlags.Ephemeral,
    };
  }
}
