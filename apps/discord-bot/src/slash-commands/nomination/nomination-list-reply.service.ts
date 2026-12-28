import { NominationsQueriesService } from '@blood-bowl-tracker/game-data-queries';
import { Injectable } from '@nestjs/common';
import type { APIButtonComponent, InteractionReplyOptions } from 'discord.js';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord.js';

import { DatabaseTimeoutService } from '../../database-timeout.service';
import { NOMINATIONS_TIMEOUT_MESSAGE } from '../../error-messages';
import { PlayerContextService } from '../../insights/player-context.service';
import { NominationTextService } from '../../nominations/nomination-text.service';
import { NOMINATIONS_PAGE_CUSTOM_ID_PREFIX } from './nomination-custom-ids';
import type { ListedNomination } from './nomination-list-pages.service';
import { NominationListPagesService } from './nomination-list-pages.service';

/** Which page of which competition's list to answer with. */
export interface NominationListRequest {
  /** Undefined when what was picked is no id. */
  competitionId: number | undefined;
  page: number;
  /** What the reply says when there is nothing to list. */
  noneMessage: string;
}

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
    private readonly databaseTimeout: DatabaseTimeoutService,
    private readonly text: NominationTextService,
  ) {}

  async buildReply({
    competitionId,
    page,
    noneMessage,
  }: NominationListRequest): Promise<InteractionReplyOptions> {
    const nominations = await this.databaseTimeout.run(
      this.read(competitionId),
      null,
    );
    if (nominations === null) {
      return {
        content: NOMINATIONS_TIMEOUT_MESSAGE,
        flags: MessageFlags.Ephemeral,
      };
    }
    const pages = this.pages.buildPages(nominations);
    const current = Math.min(Math.max(page, 1), pages.length);
    const description = pages.at(current - 1);
    const [first] = nominations;
    if (description === undefined || first === undefined) {
      return {
        content: noneMessage,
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
          title: this.text.listTitle(first.competitionName),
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
  private async read(
    competitionId: number | undefined,
  ): Promise<ListedNomination[]> {
    const nominations =
      competitionId === undefined
        ? []
        : await this.nominations.listByCompetition(competitionId);
    return this.playerContext.attachSuffixes(
      nominations,
      (nomination) => nomination.playerId,
      {
        includePosition: true,
        includeTeam: true,
        includeRace: false,
        includeEra: false,
        includeCoach: false,
      },
    );
  }
}
